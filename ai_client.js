// ==========================================================================
// AI Client - 支持 OpenAI 兼容协议与 Anthropic Messages 协议
// ==========================================================================

/**
 * 规范化 OpenAI 接口完整地址
 */
function resolveOpenAIUrl(baseUrl) {
    if (!baseUrl) return 'https://api.deepseek.com/chat/completions';
    let url = baseUrl.trim().replace(/\/+$/, '');
    if (url.endsWith('/chat/completions')) {
        return url;
    }
    if (url.endsWith('/v1')) {
        return `${url}/chat/completions`;
    }
    // DeepSeek 官方支持直接 https://api.deepseek.com/chat/completions
    if (url.includes('deepseek.com') || url.includes('moonshot.cn') || url.includes('bigmodel.cn')) {
        return `${url}/chat/completions`;
    }
    // 其他一般如 api.openai.com 补全 /v1/chat/completions
    return `${url}/v1/chat/completions`;
}

/**
 * 规范化 Anthropic 接口完整地址
 */
function resolveAnthropicUrl(baseUrl) {
    if (!baseUrl) return 'https://api.anthropic.com/v1/messages';
    let url = baseUrl.trim().replace(/\/+$/, '');
    if (url.endsWith('/messages')) {
        return url;
    }
    if (url.endsWith('/v1')) {
        return `${url}/messages`;
    }
    return `${url}/v1/messages`;
}

/**
 * 通用统一 AI 模型调用函数
 * @param {Object} options
 * @param {string} options.protocol - 'openai' | 'anthropic'
 * @param {string} options.baseUrl - 用户输入的 Base URL
 * @param {string} options.apiKey - API Key
 * @param {string} options.model - 模型名
 * @param {string} options.systemPrompt - 系统级提示词
 * @param {string|Array} options.userContent - 用户输入内容
 * @param {number} [options.maxTokens] - 最大 token
 */
async function callAiModel({ protocol = 'openai', baseUrl, apiKey, model, systemPrompt, userContent, maxTokens = 3500 }) {
    const isAnthropic = (protocol || '').toLowerCase() === 'anthropic';
    const startTime = Date.now();

    let targetUrl;
    let headers = {
        'Content-Type': 'application/json'
    };
    let requestBody;

    if (isAnthropic) {
        // ================== Anthropic Messages API 协议 ==================
        targetUrl = resolveAnthropicUrl(baseUrl);
        headers['x-api-key'] = (apiKey || '').trim();
        // 兼容支持同时校验 Authorization 头的中转平台
        if (apiKey) {
            headers['Authorization'] = `Bearer ${apiKey.trim()}`;
        }
        headers['anthropic-version'] = '2023-06-01';

        const textContent = typeof userContent === 'string' ? userContent : JSON.stringify(userContent);
        requestBody = {
            model: model || 'claude-3-5-sonnet-20241022',
            max_tokens: maxTokens,
            system: systemPrompt,
            messages: [
                { role: 'user', content: textContent }
            ]
        };
    } else {
        // ================== OpenAI 兼容 API 协议 ==================
        targetUrl = resolveOpenAIUrl(baseUrl);
        if (apiKey) {
            headers['Authorization'] = `Bearer ${apiKey.trim()}`;
        }

        const textContent = typeof userContent === 'string' ? userContent : JSON.stringify(userContent);
        const messages = [];
        if (systemPrompt) {
            messages.push({ role: 'system', content: systemPrompt });
        }
        messages.push({ role: 'user', content: textContent });

        requestBody = {
            model: model || 'deepseek-chat',
            messages: messages,
            temperature: 0.2
        };
    }

    console.log(`\n================== [AI 调用发起] ==================`);
    console.log(`[协议类型]: ${isAnthropic ? 'Anthropic Messages' : 'OpenAI 兼容'}`);
    console.log(`[目标接口]: ${targetUrl}`);
    console.log(`[使用模型]: ${requestBody.model}`);
    console.log(`[API Key 状态]: ${apiKey ? `已提供 (长度: ${apiKey.length}, 前缀: ${apiKey.slice(0, 5)}...)` : '未提供'}`);
    console.log(`====================================================\n`);

    let response = await fetch(targetUrl, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(requestBody)
    });

    // 针对 Anthropic 路由自适应：如果 /v1/messages 返回 404，自适应尝试 /messages
    if (response.status === 404 && isAnthropic && targetUrl.endsWith('/v1/messages')) {
        const fallbackUrl = targetUrl.replace('/v1/messages', '/messages');
        console.warn(`[路由自适应] ${targetUrl} 返回 404，尝试回退至: ${fallbackUrl}`);
        const fallbackRes = await fetch(fallbackUrl, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(requestBody)
        });
        if (fallbackRes.ok || fallbackRes.status !== 404) {
            response = fallbackRes;
            targetUrl = fallbackUrl;
        }
    }

    const latencyMs = Date.now() - startTime;

    if (!response.ok) {
        const errorText = await response.text();
        console.error(`[AI 调用失败] HTTP ${response.status}: ${errorText}`);
        throw new Error(`[${isAnthropic ? 'Anthropic' : 'OpenAI'} 接口返回错误 HTTP ${response.status}]: ${errorText.slice(0, 300)}`);
    }

    const data = await response.json();
    let replyText = '';

    if (isAnthropic) {
        if (data.content && Array.isArray(data.content)) {
            // 优先提取 type === 'text' 或具有 text 字段的 block（兼容带 thinking 块的模型）
            const textBlocks = data.content.filter(c => c && (c.type === 'text' || c.text));
            if (textBlocks.length > 0) {
                replyText = textBlocks.map(c => c.text || '').join('\n').trim();
            } else if (data.content[0]) {
                replyText = data.content[0].text || data.content[0].thinking || '';
            }
        } else if (typeof data.content === 'string') {
            replyText = data.content;
        } else if (data.completion) {
            replyText = data.completion;
        } else if (data.choices && Array.isArray(data.choices) && data.choices[0] && data.choices[0].message) {
            replyText = data.choices[0].message.content || '';
        } else if (data.text) {
            replyText = data.text;
        }
    } else {
        if (data.choices && Array.isArray(data.choices) && data.choices[0] && data.choices[0].message) {
            replyText = data.choices[0].message.content || '';
        } else if (data.content) {
            replyText = typeof data.content === 'string' ? data.content : JSON.stringify(data.content);
        } else if (data.text) {
            replyText = data.text;
        }
    }

    if (!replyText) {
        console.warn('[AI 响应解析警告] replyText 为空，原始数据结构:', JSON.stringify(data).slice(0, 500));
    }

    console.log(`[AI 调用成功] 耗时: ${latencyMs}ms, 返回长度: ${replyText.length} 字符\n`);

    return {
        text: replyText,
        latencyMs,
        targetUrl,
        protocol: isAnthropic ? 'anthropic' : 'openai',
        model: requestBody.model
    };
}

/**
 * 支持双协议 Tool Calling 的大模型调用（OpenAI tools / Anthropic tool_use）
 * 严格不做任何模拟兜底：上游失败直接抛错。
 */
async function callAiWithTools({ protocol = 'openai', baseUrl, apiKey, model, systemPrompt, messages = [], tools = [], maxTokens = 2500 }) {
    const isAnthropic = (protocol || '').toLowerCase() === 'anthropic';
    const startTime = Date.now();

    let targetUrl;
    const headers = { 'Content-Type': 'application/json' };
    let requestBody;

    if (isAnthropic) {
        targetUrl = resolveAnthropicUrl(baseUrl);
        if (apiKey) {
            headers['x-api-key'] = apiKey.trim();
            headers['Authorization'] = `Bearer ${apiKey.trim()}`;
        }
        headers['anthropic-version'] = '2023-06-01';

        requestBody = {
            model: model || 'claude-3-5-sonnet-20241022',
            max_tokens: maxTokens,
            system: systemPrompt || '',
            messages,
            tools: tools.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.inputSchema
            }))
        };
    } else {
        targetUrl = resolveOpenAIUrl(baseUrl);
        if (apiKey) {
            headers['Authorization'] = `Bearer ${apiKey.trim()}`;
        }

        const fullMessages = [];
        if (systemPrompt) fullMessages.push({ role: 'system', content: systemPrompt });
        fullMessages.push(...messages);

        requestBody = {
            model: model || 'deepseek-chat',
            messages: fullMessages,
            temperature: 0.2,
            tools: tools.map((t) => ({
                type: 'function',
                function: {
                    name: t.name,
                    description: t.description,
                    parameters: t.inputSchema
                }
            })),
            tool_choice: 'auto'
        };
    }

    let response = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody)
    });

    if (response.status === 404 && isAnthropic && targetUrl.endsWith('/v1/messages')) {
        const fallbackUrl = targetUrl.replace('/v1/messages', '/messages');
        const fallbackRes = await fetch(fallbackUrl, { method: 'POST', headers, body: JSON.stringify(requestBody) });
        if (fallbackRes.ok || fallbackRes.status !== 404) {
            response = fallbackRes;
            targetUrl = fallbackUrl;
        }
    }

    const latencyMs = Date.now() - startTime;
    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`[${isAnthropic ? 'Anthropic' : 'OpenAI'} 接口返回错误 HTTP ${response.status}]: ${errorText.slice(0, 320)}`);
    }

    const data = await response.json();
    let text = '';
    const toolCalls = [];
    let rawAssistantContent = null;

    if (isAnthropic) {
        const blocks = Array.isArray(data.content) ? data.content : [];
        rawAssistantContent = blocks;
        for (const block of blocks) {
            if (block.type === 'text' && block.text) {
                text += (text ? '\n' : '') + block.text;
            } else if (block.type === 'tool_use') {
                toolCalls.push({
                    id: block.id || `call_${Date.now()}_${toolCalls.length}`,
                    name: block.name,
                    arguments: block.input || {}
                });
            }
        }
    } else {
        const msg = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message : {};
        text = msg.content || '';
        rawAssistantContent = msg;
        if (Array.isArray(msg.tool_calls)) {
            for (const tc of msg.tool_calls) {
                let parsedArgs = {};
                try {
                    parsedArgs = tc.function && tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
                } catch {
                    parsedArgs = {};
                }
                toolCalls.push({
                    id: tc.id || `call_${Date.now()}_${toolCalls.length}`,
                    name: tc.function ? tc.function.name : '',
                    arguments: parsedArgs
                });
            }
        }
    }

    return {
        text: text.trim(),
        toolCalls,
        rawAssistantContent,
        latencyMs,
        targetUrl,
        protocol: isAnthropic ? 'anthropic' : 'openai',
        model: requestBody.model
    };
}

/**
 * 解析 SSE 流：支持 OpenAI 兼容协议（含 reasoning_content / tool_calls 分片）
 * 与 Anthropic Messages 协议（含 thinking / text / tool_use 分片）。
 * 若上游无视 stream:true 直接返回普通 JSON，也能无缝解析，不做任何模拟兜底。
 */
async function callAiWithToolsStream({
    protocol = 'openai',
    baseUrl,
    apiKey,
    model,
    systemPrompt,
    messages = [],
    tools = [],
    maxTokens = 4096,
    signal,
    onReasoningDelta,
    onContentDelta
}) {
    const isAnthropic = (protocol || '').toLowerCase() === 'anthropic';
    const startTime = Date.now();

    let targetUrl;
    const headers = {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream, application/json'
    };
    let requestBody;

    if (isAnthropic) {
        targetUrl = resolveAnthropicUrl(baseUrl);
        if (apiKey) {
            headers['x-api-key'] = apiKey.trim();
            headers['Authorization'] = `Bearer ${apiKey.trim()}`;
        }
        headers['anthropic-version'] = '2023-06-01';

        requestBody = {
            model: model || 'claude-3-5-sonnet-20241022',
            max_tokens: maxTokens,
            stream: true,
            system: systemPrompt || '',
            messages,
            tools: tools.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.inputSchema
            }))
        };
    } else {
        targetUrl = resolveOpenAIUrl(baseUrl);
        if (apiKey) {
            headers['Authorization'] = `Bearer ${apiKey.trim()}`;
        }

        const fullMessages = [];
        if (systemPrompt) fullMessages.push({ role: 'system', content: systemPrompt });
        fullMessages.push(...messages);

        requestBody = {
            model: model || 'deepseek-chat',
            messages: fullMessages,
            stream: true,
            tools: tools.map((t) => ({
                type: 'function',
                function: {
                    name: t.name,
                    description: t.description,
                    parameters: t.inputSchema
                }
            })),
            tool_choice: 'auto'
        };
    }

    let response = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
        signal
    });

    if (response.status === 404 && isAnthropic && targetUrl.endsWith('/v1/messages')) {
        const fallbackUrl = targetUrl.replace('/v1/messages', '/messages');
        const fallbackRes = await fetch(fallbackUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(requestBody),
            signal
        });
        if (fallbackRes.ok || fallbackRes.status !== 404) {
            response = fallbackRes;
            targetUrl = fallbackUrl;
        }
    }

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`[${isAnthropic ? 'Anthropic' : 'OpenAI'} 接口返回错误 HTTP ${response.status}]: ${errorText.slice(0, 320)}`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isSse = contentType.includes('text/event-stream') && response.body;

    // 某些兼容网关会忽略 stream:true 直接返回 JSON，完整兼容解析
    if (!isSse) {
        const data = await response.json();
        let text = '';
        let reasoning = '';
        const toolCalls = [];
        let rawAssistantContent = null;

        if (isAnthropic) {
            const blocks = Array.isArray(data.content) ? data.content : [];
            rawAssistantContent = blocks;
            for (const block of blocks) {
                if (block.type === 'thinking' && block.thinking) {
                    reasoning += (reasoning ? '\n' : '') + block.thinking;
                    if (onReasoningDelta) onReasoningDelta(block.thinking);
                } else if (block.type === 'text' && block.text) {
                    text += (text ? '\n' : '') + block.text;
                    if (onContentDelta) onContentDelta(block.text);
                } else if (block.type === 'tool_use') {
                    toolCalls.push({
                        id: block.id || `call_${Date.now()}_${toolCalls.length}`,
                        name: block.name,
                        arguments: block.input || {}
                    });
                }
            }
        } else {
            const msg = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message : {};
            reasoning = msg.reasoning_content || msg.reasoning || '';
            if (reasoning && onReasoningDelta) onReasoningDelta(reasoning);
            text = msg.content || '';
            if (text && onContentDelta) onContentDelta(text);
            rawAssistantContent = msg;
            if (Array.isArray(msg.tool_calls)) {
                for (const tc of msg.tool_calls) {
                    let parsedArgs = {};
                    try {
                        parsedArgs = tc.function && tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
                    } catch {
                        parsedArgs = {};
                    }
                    toolCalls.push({
                        id: tc.id || `call_${Date.now()}_${toolCalls.length}`,
                        name: tc.function ? tc.function.name : '',
                        arguments: parsedArgs
                    });
                }
            }
        }

        return {
            text,
            reasoning,
            toolCalls,
            rawAssistantContent,
            latencyMs: Date.now() - startTime,
            targetUrl,
            protocol: isAnthropic ? 'anthropic' : 'openai',
            model: requestBody.model
        };
    }

    // 标准 SSE 流式解析
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    let text = '';
    let reasoning = '';

    // OpenAI tool_calls 按 index 累积
    const oaiToolMap = new Map();
    // Anthropic content blocks 按 index 累积
    const anthBlocks = [];
    const anthInputBuffers = new Map();

    const processEventBlock = (rawBlock) => {
        const lines = rawBlock.split(/\r?\n/);
        let eventName = '';
        const dataLines = [];
        for (const line of lines) {
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trimStart());
            }
        }
        if (dataLines.length === 0) return;
        const payloadStr = dataLines.join('\n').trim();
        if (!payloadStr || payloadStr === '[DONE]') return;

        let payload;
        try {
            payload = JSON.parse(payloadStr);
        } catch {
            return;
        }

        if (isAnthropic) {
            const type = payload.type || eventName;
            if (type === 'error' && payload.error) {
                throw new Error(`[Anthropic 流式错误]: ${payload.error.message || JSON.stringify(payload.error)}`);
            }
            if (type === 'content_block_start') {
                const idx = typeof payload.index === 'number' ? payload.index : anthBlocks.length;
                const block = payload.content_block ? { ...payload.content_block } : {};
                if (block.type === 'thinking') {
                    block.thinking = block.thinking || '';
                    if (block.thinking) {
                        reasoning += block.thinking;
                        if (onReasoningDelta) onReasoningDelta(block.thinking);
                    }
                } else if (block.type === 'text') {
                    block.text = block.text || '';
                    if (block.text) {
                        text += block.text;
                        if (onContentDelta) onContentDelta(block.text);
                    }
                } else if (block.type === 'tool_use') {
                    anthInputBuffers.set(idx, '');
                }
                anthBlocks[idx] = block;
            } else if (type === 'content_block_delta') {
                const idx = typeof payload.index === 'number' ? payload.index : anthBlocks.length - 1;
                const delta = payload.delta || {};
                const block = anthBlocks[idx] || {};
                if (delta.type === 'thinking_delta' && delta.thinking) {
                    block.thinking = (block.thinking || '') + delta.thinking;
                    reasoning += delta.thinking;
                    if (onReasoningDelta) onReasoningDelta(delta.thinking);
                } else if (delta.type === 'signature_delta' && delta.signature) {
                    block.signature = (block.signature || '') + delta.signature;
                } else if (delta.type === 'text_delta' && delta.text) {
                    block.text = (block.text || '') + delta.text;
                    text += delta.text;
                    if (onContentDelta) onContentDelta(delta.text);
                } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
                    anthInputBuffers.set(idx, (anthInputBuffers.get(idx) || '') + delta.partial_json);
                }
                anthBlocks[idx] = block;
            } else if (type === 'content_block_stop') {
                const idx = typeof payload.index === 'number' ? payload.index : -1;
                if (idx >= 0 && anthBlocks[idx] && anthBlocks[idx].type === 'tool_use') {
                    const rawJson = (anthInputBuffers.get(idx) || '').trim();
                    if (rawJson) {
                        try {
                            anthBlocks[idx].input = JSON.parse(rawJson);
                        } catch {
                            anthBlocks[idx].input = {};
                        }
                    } else if (!anthBlocks[idx].input) {
                        anthBlocks[idx].input = {};
                    }
                }
            }
        } else {
            if (payload.error) {
                throw new Error(`[OpenAI 流式错误]: ${payload.error.message || JSON.stringify(payload.error)}`);
            }
            const choice = payload.choices && payload.choices[0];
            if (!choice) return;
            const delta = choice.delta || {};

            const rChunk = typeof delta.reasoning_content === 'string'
                ? delta.reasoning_content
                : (typeof delta.reasoning === 'string' ? delta.reasoning : '');
            if (rChunk) {
                reasoning += rChunk;
                if (onReasoningDelta) onReasoningDelta(rChunk);
            }

            if (typeof delta.content === 'string' && delta.content.length > 0) {
                text += delta.content;
                if (onContentDelta) onContentDelta(delta.content);
            }

            if (Array.isArray(delta.tool_calls)) {
                for (const tc of delta.tool_calls) {
                    const idx = typeof tc.index === 'number' ? tc.index : oaiToolMap.size;
                    const entry = oaiToolMap.get(idx) || { id: '', name: '', argumentsStr: '' };
                    if (tc.id) entry.id = tc.id;
                    if (tc.function) {
                        if (tc.function.name) entry.name += tc.function.name;
                        if (typeof tc.function.arguments === 'string') {
                            entry.argumentsStr += tc.function.arguments;
                        }
                    }
                    oaiToolMap.set(idx, entry);
                }
            }
        }
    };

    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let sepIdx;
            while ((sepIdx = buffer.search(/\r?\n\r?\n/)) !== -1) {
                const match = buffer.match(/\r?\n\r?\n/);
                const sepLen = match ? match[0].length : 2;
                const block = buffer.slice(0, sepIdx);
                buffer = buffer.slice(sepIdx + sepLen);
                if (block.trim()) processEventBlock(block);
            }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
            processEventBlock(buffer);
        }
    } finally {
        reader.releaseLock();
    }

    const toolCalls = [];
    let rawAssistantContent = null;

    if (isAnthropic) {
        const cleanBlocks = anthBlocks.filter(Boolean);
        rawAssistantContent = cleanBlocks;
        for (const b of cleanBlocks) {
            if (b.type === 'tool_use') {
                toolCalls.push({
                    id: b.id || `call_${Date.now()}_${toolCalls.length}`,
                    name: b.name,
                    arguments: b.input || {}
                });
            }
        }
    } else {
        const sortedEntries = Array.from(oaiToolMap.entries()).sort((a, b) => a[0] - b[0]);
        const oaiToolCallsRaw = [];
        for (const [, entry] of sortedEntries) {
            let parsedArgs = {};
            try {
                parsedArgs = entry.argumentsStr ? JSON.parse(entry.argumentsStr) : {};
            } catch {
                parsedArgs = {};
            }
            const id = entry.id || `call_${Date.now()}_${toolCalls.length}`;
            toolCalls.push({ id, name: entry.name, arguments: parsedArgs });
            oaiToolCallsRaw.push({
                id,
                type: 'function',
                function: {
                    name: entry.name,
                    arguments: entry.argumentsStr || '{}'
                }
            });
        }
        rawAssistantContent = {
            role: 'assistant',
            content: text || null
        };
        if (reasoning) rawAssistantContent.reasoning_content = reasoning;
        if (oaiToolCallsRaw.length > 0) rawAssistantContent.tool_calls = oaiToolCallsRaw;
    }

    return {
        text,
        reasoning,
        toolCalls,
        rawAssistantContent,
        latencyMs: Date.now() - startTime,
        targetUrl,
        protocol: isAnthropic ? 'anthropic' : 'openai',
        model: requestBody.model
    };
}

module.exports = {
    callAiModel,
    callAiWithTools,
    callAiWithToolsStream,
    resolveOpenAIUrl,
    resolveAnthropicUrl
};
