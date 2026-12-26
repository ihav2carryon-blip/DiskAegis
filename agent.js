// ==========================================================================
// Sift - Multi-Turn Tool Calling AI Copilot (Zero Mock Data)
// Reuses tools.js (read-only) + propose_selection (UI highlight only)
// ==========================================================================

const { callAiWithToolsStream } = require('./ai_client');
const { TOOL_DEFINITIONS, executeTool } = require('./tools');
const { validateCleanPath } = require('./safety');

const MAX_TURNS = 6;

const TOOL_LABELS = {
    get_disk_status: '读取磁盘空间',
    get_ram_status: '读取内存状态',
    scan_storage: '扫描本地存储',
    inspect_directory: '下钻目录明细',
    find_large_files: '查找超大单文件',
    find_duplicates: '查重 SHA-256',
    find_orphan_appdata: '比对 AppData 残留',
    create_cleanup_plan: '校验清理风险',
    propose_selection: '推送候选清单'
};

const PROPOSE_SELECTION_TOOL = {
    name: 'propose_selection',
    description: '将经过核实的建议清理路径推送给 Sift 前端「清理清单」并高亮勾选，等待用户亲自审核确认。不会直接删除任何文件。',
    inputSchema: {
        type: 'object',
        properties: {
            paths: { type: 'array', items: { type: 'string' }, description: '建议用户勾选清理的真实本地路径列表' },
            reason: { type: 'string', description: '向用户解释为什么推荐清理这些路径' }
        },
        required: ['paths']
    }
};

const AGENT_TOOLS = [...TOOL_DEFINITIONS, PROPOSE_SELECTION_TOOL];

function summarizeToolResult(name, result) {
    try {
        if (!result || typeof result !== 'object') return '完成';
        if (name === 'get_disk_status' && Array.isArray(result.disks)) {
            return result.disks.map(d => `${d.Name}: 可用 ${d.FreeGB} GB (${d.UsedPercent}%)`).join(' / ');
        }
        if (name === 'get_ram_status' && result.ram) {
            return `空闲 ${result.ram.FreeGB} GB (${result.ram.UsedPercent}%)`;
        }
        if (name === 'scan_storage') {
            return `发现 ${result.count} 项 · 总计 ${result.totalGB} GB · ${(result.scanDurationMs / 1000).toFixed(1)}s`;
        }
        if (name === 'inspect_directory') {
            return `${result.totalChildren} 个子项 · ${result.totalGB} GB`;
        }
        if (name === 'find_large_files') {
            return `Top ${result.count} 大文件 · 共 ${result.totalGB} GB`;
        }
        if (name === 'find_duplicates') {
            return `${result.groupCount} 组重复 · 可释放 ${result.totalReclaimGB} GB`;
        }
        if (name === 'find_orphan_appdata') {
            return `${result.count} 个疑似残留 · ${result.totalGB} GB`;
        }
        if (name === 'create_cleanup_plan') {
            return `通过校验 ${result.allowedCount}/${result.totalCount} 项 · 预计 ${result.estimatedReclaimGB} GB`;
        }
        if (name === 'propose_selection') {
            return `已推送 ${result.count} 项待勾选`;
        }
        return '完成';
    } catch {
        return '完成';
    }
}

function truncateJsonForModel(data, maxLen = 14000) {
    const str = JSON.stringify(data);
    if (str.length <= maxLen) return str;
    return `${str.slice(0, maxLen)}...(已截断，其余省略)`;
}

/**
 * 运行多轮 Tool Calling 对话（支持流式推送思考过程 reasoning_content、正文、工具轨迹与中止信号）
 */
async function runCopilotChatStream({
    protocol = 'openai',
    baseUrl,
    apiKey,
    model,
    profession,
    customPrompt,
    history = [],
    userMessage,
    signal,
    onEvent
}) {
    if (!userMessage || !String(userMessage).trim()) {
        throw new Error('请输入对话内容');
    }

    const emit = (type, payload) => {
        if (typeof onEvent === 'function') {
            try { onEvent(type, payload); } catch {}
        }
    };

    const isAnthropic = (protocol || '').toLowerCase() === 'anthropic';
    const systemPrompt = [
        '你是 Sift 本地磁盘与内存清理副驾，擅长通过真实工具排查 Windows C 盘（尤其是 C:\\Users 与 AppData）和 D 盘空间占用。',
        `使用者职业身份：${profession || '通用电脑使用者'}`,
        `用户最高优先级保护规则：${customPrompt || '优先保留个人重要文档、工作工程与聊天记录，谨慎对待 AppData\\Roaming。'}`,
        '工作准则：',
        '1. 必须先调用工具获取真实本机数据，严禁凭空猜测路径或编造大小。',
        '2. 若需要进一步看清某个大目录（如 AppData\\Roaming\\Tencent 或 JetBrains），主动调用 inspect_directory 下钻核实。',
        '3. 永远不要宣称已替用户删除文件；你只能调用 create_cleanup_plan 评估风险，或调用 propose_selection 将路径推送给前端供用户亲自确认。',
        '4. 用简洁清晰的简体中文 Markdown 回答，先给结论，再列具体路径、体积（GB/MB）与风险建议。'
    ].join('\n');

    const messages = [];
    for (const h of (Array.isArray(history) ? history.slice(-10) : [])) {
        if (!h || !h.content) continue;
        if (h.role === 'user' || h.role === 'assistant') {
            messages.push({ role: h.role, content: String(h.content) });
        }
    }
    messages.push({ role: 'user', content: String(userMessage).trim() });

    const toolTraces = [];
    const proposedPaths = new Set();
    let proposedReason = '';
    let finalText = '';
    let allReasoning = '';
    let totalLatencyMs = 0;
    let totalReasoningMs = 0;

    for (let turn = 0; turn < MAX_TURNS; turn++) {
        if (signal && signal.aborted) {
            const abortErr = new Error('已停止生成');
            abortErr.name = 'AbortError';
            throw abortErr;
        }

        emit('turn_start', { turn });
        let turnReasoning = '';
        let turnReasoningStart = 0;
        let turnReasoningEnded = false;
        let turnText = '';

        const res = await callAiWithToolsStream({
            protocol,
            baseUrl,
            apiKey,
            model,
            systemPrompt,
            messages,
            tools: AGENT_TOOLS,
            maxTokens: 4096,
            signal,
            onReasoningDelta: (delta) => {
                if (!turnReasoningStart) {
                    turnReasoningStart = Date.now();
                    emit('reasoning_start', { turn });
                }
                turnReasoning += delta;
                emit('reasoning_delta', { turn, delta });
            },
            onContentDelta: (delta) => {
                if (turnReasoningStart && !turnReasoningEnded) {
                    turnReasoningEnded = true;
                    const dur = Date.now() - turnReasoningStart;
                    totalReasoningMs += dur;
                    emit('reasoning_done', { turn, durationMs: dur });
                }
                turnText += delta;
                emit('content_delta', { turn, delta });
            }
        });

        if (turnReasoningStart && !turnReasoningEnded) {
            turnReasoningEnded = true;
            const dur = Date.now() - turnReasoningStart;
            totalReasoningMs += dur;
            emit('reasoning_done', { turn, durationMs: dur });
        }

        if (res.reasoning) {
            allReasoning += (allReasoning ? '\n\n' : '') + res.reasoning;
        }
        totalLatencyMs += res.latencyMs;

        if (!res.toolCalls || res.toolCalls.length === 0) {
            finalText = (res.text || turnText || '分析完成。').trim();
            break;
        }

        // 将 assistant 的 tool_calls / tool_use（连同 reasoning_content / thinking 块）完整回传
        if (isAnthropic) {
            messages.push({ role: 'assistant', content: res.rawAssistantContent });
        } else {
            const assistantMsg = {
                role: 'assistant',
                content: res.text || null,
                tool_calls: (res.rawAssistantContent && res.rawAssistantContent.tool_calls) || res.toolCalls.map(tc => ({
                    id: tc.id,
                    type: 'function',
                    function: { name: tc.name, arguments: JSON.stringify(tc.arguments || {}) }
                }))
            };
            if (res.reasoning) {
                assistantMsg.reasoning_content = res.reasoning;
            }
            messages.push(assistantMsg);
        }

        // 如果这一轮同时吐出了过渡性正文且随后又要调用工具，告知前端分隔
        if (turnText.trim()) {
            emit('content_reset_turn', { turn });
        }

        const anthropicToolResults = [];

        for (const call of res.toolCalls) {
            if (signal && signal.aborted) {
                const abortErr = new Error('已停止生成');
                abortErr.name = 'AbortError';
                throw abortErr;
            }

            const label = TOOL_LABELS[call.name] || call.name;
            emit('tool_start', { id: call.id, name: call.name, label, args: call.arguments || {} });
            const t0 = Date.now();
            let resultObj;
            let isError = false;

            try {
                if (call.name === 'propose_selection') {
                    const rawPaths = Array.isArray(call.arguments.paths) ? call.arguments.paths : [];
                    const validPaths = [];
                    const rejected = [];
                    for (const p of rawPaths) {
                        const check = validateCleanPath(p);
                        if (check.ok) {
                            validPaths.push(check.normalized);
                            proposedPaths.add(check.normalized);
                        } else {
                            rejected.push({ path: p, reason: check.reason });
                        }
                    }
                    if (call.arguments.reason) proposedReason = String(call.arguments.reason);
                    resultObj = {
                        count: validPaths.length,
                        acceptedPaths: validPaths,
                        rejectedPaths: rejected,
                        note: '已推送至 Sift 前端「清理清单」，用户需亲自点击清理确认。'
                    };
                    if (validPaths.length > 0) {
                        emit('proposed', {
                            paths: Array.from(proposedPaths),
                            reason: proposedReason
                        });
                    }
                } else {
                    resultObj = await executeTool(call.name, call.arguments || {});
                }
            } catch (err) {
                isError = true;
                resultObj = { error: err.message };
            }

            const trace = {
                id: call.id,
                name: call.name,
                label,
                args: call.arguments || {},
                durationMs: Date.now() - t0,
                isError,
                summary: isError ? resultObj.error : summarizeToolResult(call.name, resultObj)
            };
            toolTraces.push(trace);
            emit('tool_done', trace);

            const serialized = truncateJsonForModel(resultObj);
            if (isAnthropic) {
                anthropicToolResults.push({
                    type: 'tool_result',
                    tool_use_id: call.id,
                    content: serialized,
                    is_error: isError
                });
            } else {
                messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    content: serialized
                });
            }
        }

        if (isAnthropic) {
            messages.push({ role: 'user', content: anthropicToolResults });
        }
    }

    if (!finalText) {
        finalText = '已达到单轮工具调用上限，请继续提问以查看进一步明细。';
    }

    const donePayload = {
        reply: finalText,
        reasoning: allReasoning,
        toolTraces,
        proposedPaths: Array.from(proposedPaths),
        proposedReason,
        latencyMs: totalLatencyMs,
        reasoningDurationMs: totalReasoningMs,
        model,
        protocol: isAnthropic ? 'anthropic' : 'openai'
    };
    emit('done', donePayload);
    return donePayload;
}

/**
 * 兼容旧版非流式接口
 */
async function runCopilotChat(options) {
    return runCopilotChatStream(options);
}

module.exports = {
    runCopilotChat,
    runCopilotChatStream,
    AGENT_TOOLS
};
