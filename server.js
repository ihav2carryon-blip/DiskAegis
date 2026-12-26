const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const { callAiModel } = require('./ai_client');
const { scanLocalDisks, inspectDirectory, findLargeFiles } = require('./scanner');
const { findDuplicates, findOrphanAppData } = require('./analyzer');
const { executeCleanup, getHistory, restoreEntries, purgeQuarantine } = require('./cleaner');
const { runCopilotChat, runCopilotChatStream } = require('./agent');
const { validateInspectPath } = require('./safety');

const app = express();
const PORT = process.env.PORT || 3928;
const CONFIG_FILE = path.join(__dirname, 'config.json');

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// --------------------------- 辅助工具函数 ---------------------------

function runPowershell(command) {
    return new Promise((resolve, reject) => {
        const buffer = Buffer.from(command, 'utf16le');
        const base64Script = buffer.toString('base64');
        const fullCmd = `pwsh -NoProfile -NonInteractive -EncodedCommand ${base64Script}`;
        exec(fullCmd, { maxBuffer: 1024 * 1024 * 30, windowsHide: true }, (error, stdout, stderr) => {
            if (error) {
                // 回退到普通 powershell
                const fallbackCmd = `powershell -NoProfile -NonInteractive -EncodedCommand ${base64Script}`;
                exec(fallbackCmd, { maxBuffer: 1024 * 1024 * 30, windowsHide: true }, (err2, out2, errOut2) => {
                    if (err2) {
                        return reject(err2);
                    }
                    resolve(out2 ? out2.trim() : '');
                });
            } else {
                resolve(stdout ? stdout.trim() : '');
            }
        });
    });
}

function loadConfig() {
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
        }
    } catch (e) {
        console.error('Failed to load config:', e);
    }
    const defaultConfig = {
        protocol: 'openai',
        provider: 'deepseek',
        apiKey: '',
        model: 'deepseek-v4-flash',
        baseUrl: 'https://api.deepseek.com',
        userProfession: '通用职场办公 / 电脑使用者',
        customPrompt: '请绝对保留我的核心工作文档、业务聊天通信数据与不可再生工程资产；各类应用产生的临时缓存日志、过期的安装包镜像、闲置的娱乐大游戏可以放心清理。'
    };
    try {
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(defaultConfig, null, 2), 'utf8');
    } catch (_) {}
    return defaultConfig;
}

function saveConfig(config) {
    try {
        const tmpFile = `${CONFIG_FILE}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(config, null, 2), 'utf8');
        fs.renameSync(tmpFile, CONFIG_FILE);
        return true;
    } catch (e) {
        console.error('Failed to save config:', e);
        return false;
    }
}

function buildPublicConfig(cfg) {
    const key = typeof cfg.apiKey === 'string' ? cfg.apiKey : '';
    const maskedKey = key
        ? (key.length > 8 ? key.slice(0, 4) + '••••••••' + key.slice(-4) : '••••••••')
        : '';
    const { apiKey: _omit, ...rest } = cfg;
    return {
        ...rest,
        hasApiKey: Boolean(key),
        maskedApiKey: maskedKey,
        apiKeyLength: key.length,
        apiKeySuffix: key.length > 4 ? key.slice(-4) : '',
        configFile: CONFIG_FILE
    };
}

function isLoopbackRequest(req) {
    const addr = (req.socket && req.socket.remoteAddress) || '';
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function persistIfNewKey(config, reqKey, extra = {}) {
    const trimmed = typeof reqKey === 'string' ? reqKey.trim() : '';
    if (trimmed && !trimmed.includes('••••') && trimmed !== config.apiKey) {
        const updated = { ...config, ...extra, apiKey: trimmed };
        saveConfig(updated);
        return updated;
    }
    return config;
}

// --------------------------- API 路由 ---------------------------

// 1. 获取/保存配置（默认脱敏返回，原子落盘保护密钥不丢失）
app.get('/api/config', (req, res) => {
    res.json(buildPublicConfig(loadConfig()));
});

// 1.1 仅允许本机回环地址按用户主动操作查看真实已保存密钥
app.get('/api/config/reveal-key', (req, res) => {
    if (!isLoopbackRequest(req)) {
        return res.status(403).json({ success: false, message: '仅允许本机访问' });
    }
    const cfg = loadConfig();
    res.json({ success: true, apiKey: cfg.apiKey || '' });
});

app.post('/api/config', (req, res) => {
    const current = loadConfig();
    const { protocol, provider, apiKey, clearApiKey, model, baseUrl, userProfession, customPrompt } = req.body || {};

    const newConfig = {
        ...current,
        protocol: protocol || current.protocol || 'openai',
        provider: provider || current.provider,
        model: model !== undefined ? String(model).trim() : current.model,
        baseUrl: baseUrl !== undefined ? String(baseUrl).trim() : current.baseUrl,
        userProfession: userProfession !== undefined ? userProfession : current.userProfession,
        customPrompt: customPrompt !== undefined ? customPrompt : current.customPrompt
    };

    if (clearApiKey === true) {
        newConfig.apiKey = '';
    } else if (typeof apiKey === 'string') {
        const trimmedKey = apiKey.trim();
        if (trimmedKey && !trimmedKey.includes('••••')) {
            newConfig.apiKey = trimmedKey;
        }
    }

    if (saveConfig(newConfig)) {
        res.json({ success: true, message: '配置保存成功', config: buildPublicConfig(newConfig) });
    } else {
        res.status(500).json({ success: false, message: '保存配置失败' });
    }
});

// 2. 获取 C 盘和 D 盘容量数据
app.get('/api/system/disks', async (req, res) => {
    try {
        const psCmd = `
            Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Name -in 'C','D' } | ForEach-Object {
                [PSCustomObject]@{
                    Name = $_.Name
                    TotalGB = [math]::Round(($_.Used + $_.Free) / 1GB, 2)
                    UsedGB = [math]::Round($_.Used / 1GB, 2)
                    FreeGB = [math]::Round($_.Free / 1GB, 2)
                    UsedPercent = [math]::Round(($_.Used / ($_.Used + $_.Free)) * 100, 1)
                }
            } | ConvertTo-Json
        `;
        const output = await runPowershell(psCmd);
        let disks = [];
        if (output) {
            const parsed = JSON.parse(output);
            disks = Array.isArray(parsed) ? parsed : [parsed];
        }
        res.json({ success: true, disks });
    } catch (e) {
        console.error('Error getting disks:', e);
        res.status(500).json({ success: false, error: e.message });
    }
});

// 3. 获取系统运行内存 (RAM) 及 TOP 进程
app.get('/api/system/ram', async (req, res) => {
    try {
        const psCmd = `
            $os = Get-CimInstance Win32_OperatingSystem
            $total = [math]::Round($os.TotalVisibleMemorySize / 1MB, 2)
            $free = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
            $used = [math]::Round($total - $free, 2)
            $percent = [math]::Round(($used / $total) * 100, 1)

            $top = Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 Id, ProcessName, @{Name='MemMB';Expression={[math]::Round($_.WorkingSet64/1MB, 1)}}

            [PSCustomObject]@{
                TotalGB = $total
                UsedGB = $used
                FreeGB = $free
                UsedPercent = $percent
                TopProcesses = $top
            } | ConvertTo-Json -Depth 3
        `;
        const output = await runPowershell(psCmd);
        const data = JSON.parse(output);
        res.json({ success: true, ram: data });
    } catch (e) {
        console.error('Error getting RAM:', e);
        res.status(500).json({ success: false, error: e.message });
    }
});

// 4. 一键优化运行内存 (RAM Boost)
app.post('/api/system/ram/optimize', async (req, res) => {
    try {
        const psCmd = `
            $beforeFree = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory
            Get-Process | ForEach-Object { try { [void]$_.EmptyWorkingSet() } catch {} }
            Start-Sleep -Milliseconds 400
            $afterOs = Get-CimInstance Win32_OperatingSystem
            $afterFree = $afterOs.FreePhysicalMemory
            $total = [math]::Round($afterOs.TotalVisibleMemorySize / 1MB, 2)
            $used = [math]::Round($total - ($afterFree / 1MB), 2)
            $freedMB = [math]::Round(($afterFree - $beforeFree) / 1024, 1)

            [PSCustomObject]@{
                FreedMB = [math]::Max(0, $freedMB)
                TotalGB = $total
                UsedGB = $used
                FreeGB = [math]::Round($afterFree / 1MB, 2)
                UsedPercent = [math]::Round(($used / $total) * 100, 1)
            } | ConvertTo-Json
        `;
        const output = await runPowershell(psCmd);
        const data = JSON.parse(output);
        res.json({ success: true, result: data });
    } catch (e) {
        console.error('Error optimizing RAM:', e);
        res.status(500).json({ success: false, error: e.message });
    }
});

// 5. 高速真实扫描（聚焦 C:\Users、AppData 全量、系统缓存与 D 盘）
app.get('/api/scan/start', async (req, res) => {
    try {
        const mode = req.query.mode === 'c_focus' ? 'c_focus' : 'all';
        const result = await scanLocalDisks({ mode });
        res.json({
            success: true,
            ...result
        });
    } catch (e) {
        console.error('Error scanning disks:', e);
        res.status(500).json({ success: false, error: e.message, message: e.message });
    }
});

// 5.0 实时进度流扫描（SSE）
app.get('/api/scan/stream', async (req, res) => {
    const mode = req.query.mode === 'c_focus' ? 'c_focus' : 'all';
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
    });

    let closed = false;
    req.on('close', () => { closed = true; });

    const sendEvent = (event, data) => {
        if (closed) return;
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    try {
        sendEvent('progress', { phase: mode === 'c_focus' ? 'C 盘扫描' : '全盘扫描', currentPath: '正在初始化真实扫描...', foundCount: 0, foundGB: 0 });
        const result = await scanLocalDisks({
            mode,
            onProgress: (info) => sendEvent('progress', info)
        });
        sendEvent('complete', { success: true, ...result });
    } catch (e) {
        console.error('SSE scan error:', e);
        sendEvent('scan_error', { success: false, message: e.message });
    } finally {
        if (!closed) res.end();
    }
});

// 5.1 目录二级钻取
app.get('/api/fs/inspect', async (req, res) => {
    const rawPath = req.query.path ? String(req.query.path) : '';
    const check = validateInspectPath(rawPath);
    if (!check.ok) {
        return res.status(400).json({ success: false, message: check.reason });
    }
    try {
        const limit = Math.max(10, Math.min(200, Number(req.query.limit) || 100));
        const result = await inspectDirectory(check.normalized, { limit });
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 5.2 单一超大文件 Top 50
app.get('/api/scan/large-files', async (req, res) => {
    try {
        const scope = req.query.scope === 'c_focus' ? 'c_focus' : 'all';
        const minSizeMB = Math.max(10, Number(req.query.minSizeMB) || 100);
        const limit = Math.max(5, Math.min(100, Number(req.query.limit) || 50));
        const result = await findLargeFiles({ scope, minSizeMB, limit });
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 5.3 三阶段重复文件检测
app.get('/api/scan/duplicates', async (req, res) => {
    try {
        const scope = req.query.scope === 'c_focus' ? 'c_focus' : 'all';
        const minSizeMB = Math.max(1, Number(req.query.minSizeMB) || 5);
        const includeAppData = req.query.includeAppData !== 'false';
        const result = await findDuplicates({ scope, minSizeMB, includeAppData });
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 5.4 AppData 疑似卸载残留分析
app.get('/api/scan/orphans', async (req, res) => {
    try {
        const minSizeMB = Math.max(10, Number(req.query.minSizeMB) || 20);
        const result = await findOrphanAppData({ minSizeMB });
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 5.5 在资源管理器中定位真实文件/目录
app.post('/api/system/reveal', (req, res) => {
    const targetPath = (req.body && req.body.path ? String(req.body.path) : '').trim();
    if (!targetPath || !/^[a-zA-Z]:\\/.test(targetPath) || !fs.existsSync(targetPath)) {
        return res.status(400).json({ success: false, message: '路径不存在或无效' });
    }
    try {
        const stat = fs.lstatSync(targetPath);
        const safePath = targetPath.replace(/"/g, '');
        const cmd = stat.isDirectory() ? `explorer.exe "${safePath}"` : `explorer.exe /select,"${safePath}"`;
        exec(cmd, { windowsHide: true }, () => {});
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 5.6 获取本机真实路径的 MCP Server 配置片段
app.get('/api/mcp/config', (req, res) => {
    const scriptPath = path.join(__dirname, 'mcp_server.js');
    const configSnippet = {
        mcpServers: {
            'sift-storage': {
                command: 'node',
                args: [scriptPath]
            }
        }
    };
    res.json({
        success: true,
        scriptPath,
        command: `node "${scriptPath}"`,
        configJson: JSON.stringify(configSnippet, null, 2),
        readOnly: true
    });
});

// 6. 测试 AI 连通性 (支持 OpenAI 和 Anthropic 双协议)
app.post('/api/ai/test', async (req, res) => {
    const config = loadConfig();
    const protocol = req.body.protocol || config.protocol || 'openai';
    const provider = req.body.provider || config.provider;
    const apiKey = (req.body.apiKey && !req.body.apiKey.includes('••••')) ? req.body.apiKey.trim() : config.apiKey;
    const model = req.body.model ? req.body.model.trim() : config.model;
    const baseUrl = req.body.baseUrl ? req.body.baseUrl.trim() : config.baseUrl;

    if (!apiKey && provider !== 'ollama') {
        return res.status(400).json({ success: false, message: '请先在输入框中填入有效的 API Key' });
    }

    // 自动持久化当前配置
    saveConfig({ ...config, protocol, provider, apiKey, model, baseUrl });

    try {
        const result = await callAiModel({
            protocol,
            baseUrl,
            apiKey,
            model,
            systemPrompt: 'You are a system connection test agent. Respond concisely.',
            userContent: 'Hello, please reply "OK"',
            maxTokens: 20
        });

        res.json({
            success: true,
            message: `连通性测试通过！[${result.protocol.toUpperCase()}协议] 模型返回: "${result.text.trim()}"`,
            targetUrl: result.targetUrl,
            protocol: result.protocol,
            model: result.model,
            latency: result.latencyMs
        });
    } catch (e) {
        console.error('AI Test error:', e.message);
        res.status(500).json({
            success: false,
            message: e.message,
            protocol,
            baseUrl,
            model
        });
    }
});

// 7. AI 深度智能裁决分析 (支持使用者职业 + 自定义 Prompt 规则最高约束)
app.post('/api/ai/analyze', async (req, res) => {
    const config = loadConfig();
    const { items, userProfession, customPrompt, protocol: reqProto, provider: reqProv, apiKey: reqKey, model: reqModel, baseUrl: reqUrl } = req.body;

    const protocol = reqProto || config.protocol || 'openai';
    const provider = reqProv || config.provider || 'custom';
    const apiKey = (reqKey && !reqKey.includes('••••')) ? reqKey.trim() : config.apiKey;
    const model = (reqModel && reqModel.trim()) ? reqModel.trim() : config.model;
    const baseUrl = (reqUrl && reqUrl.trim()) ? reqUrl.trim() : config.baseUrl;
    const profession = userProfession || config.userProfession || '程序员';
    const userRules = customPrompt !== undefined ? customPrompt : config.customPrompt;

    if (!items || !items.length) {
        return res.status(400).json({ success: false, message: '请先执行扫描以获取文件清单' });
    }

    // 自动更新保存最新输入
    saveConfig({ ...config, protocol, provider, apiKey, model, baseUrl, userProfession: profession, customPrompt: userRules });

    // 未配置 API Key 时直接报错，不使用任何本地模拟/兜底结果
    if (!apiKey && provider !== 'ollama') {
        return res.status(400).json({
            success: false,
            requiresApiKey: true,
            message: '未配置 API 密钥，请先在「模型与MCP配置」中填写有效密钥后再执行 AI 裁决。'
        });
    }

    const promptItems = items.map(it => ({
        id: it.id,
        name: it.name,
        path: it.path,
        drive: it.drive,
        sizeGB: it.sizeGB,
        category: it.category
    }));

    const systemPrompt = `你是一位精通各行各业数字化工作流的【系统存储治理与资产安全研判专家 AI】。
请根据使用者的【职业身份】以及用户特别下达的【最高优先级自定义准则】，对扫描出来的每一个目录与文件进行高度专业、客观、安全的裁决。

【使用者职业身份】：${profession || '通用日常办公/电脑使用者'}
【用户最高约束准则（具有一票否决权与最高优先级，必须100%严格遵从）】：
${userRules || '优先保留重要个人工作资料与核心资产，安全清理各类无用临时缓存与冗余垃圾。'}

【核心裁决原则与全行业适配机制】：
1. 【最高铁律 - 规则严格遵从】：
   - 凡是用户最高准则中明确指示“不能删/不要动/保留/排除/忽略”的任何内容或关键词，必须一票否决裁决为 KEEP，打上标签 [用户规则保护 - 严禁删除]，并简述遵从用户准则的原因。
   - 凡是用户最高准则中明确指定“可以删/允许清理/放心清理/随便删”的内容，必须优先裁决为 DELETE，打上标签 [用户指定清理]。
2. 【全行业自适应生产力价值研判】：
   - 根据使用者的具体行业特征，深入分析资产属性：
     * 设计/创意制作（UI/平面/3D建模/插画/摄影等）：核心保护设计工程原文件（PSD/C4D/Blend等）、手绘素材与 RAW 底片；优先清理渲染预览缓存 (Render Cache) 与临时暂存盘；
     * 影视剪辑/自媒体博主/摄像：核心保护拍摄素材与工程文件；优先清理剪辑代理缓存 (Proxy Cache)、自动字幕音频波形缓存与无用历史废片；
     * 软件研发/技术工程师/运维：核心保护源码仓库、数据库与核心配置；优先清理可随时重新下载构建的编译中间依赖（如 node_modules, target, build, bin/obj 等）；
     * 财务/法务/行政/日常商务办公：核心保护各类业务文档、电子表格、账套凭证与沟通记录；优先清理大型闲置娱乐游戏、流媒体离线视频与重复安装包；
     * 科研学者/研究生/教育：核心保护论文源码、实验数据集与文献库；优先清理跑批生成的历史临时大文件。
3. 【全行业通用垃圾安全分级】：
   - 系统运行产生的临时网络日志 (system_temp)、浏览器临时缓存、已安装完成的旧安装镜像 (iso_installer) 等，对任何职业均属于通用垃圾，推荐安全清理；
   - 包含个人可能尚未归档的业务目录判定为 CAUTION（谨慎核对）。
4. 【输出规范】：
   - recommend 必须且仅能为: "DELETE" | "KEEP" | "CAUTION"
   - risk 必须且仅能为: "NONE" | "LOW" | "MEDIUM" | "HIGH"
   - 必须直接返回纯合法的 JSON 格式，严禁返回任何多余的前言或问候语，结构如下：
   {
     "summary": "一句简明精辟、契合使用者职业日常的分析总括（50字内）",
     "decisions": [
       {
         "id": "项的id",
         "path": "项的path",
         "recommend": "DELETE" | "KEEP" | "CAUTION",
         "badge": "简明醒目标签，如 [安全清理 - 系统临时垃圾] 或 [用户规则保护]",
         "reason": "结合具体职业日常与文件特征的客观分析（40字内）",
         "risk": "NONE" | "LOW" | "MEDIUM" | "HIGH"
       }
     ]
   }`;

    try {
        const result = await callAiModel({
            protocol,
            baseUrl,
            apiKey,
            model,
            systemPrompt,
            userContent: JSON.stringify(promptItems),
            maxTokens: 4000
        });

        // 严格解析真实模型返回的 JSON，不使用任何本地兜底结果
        let parsedResult;
        try {
            const cleanContent = result.text.replace(/```json/gi, '').replace(/```/g, '').trim();
            parsedResult = JSON.parse(cleanContent);
        } catch (err) {
            console.error('AI JSON parse failed:', err, result.text);
            return res.status(502).json({
                success: false,
                message: 'AI 响应无法解析为合法 JSON，请重试或切换其他模型。',
                rawPreview: String(result.text || '').slice(0, 300)
            });
        }

        if (!parsedResult || !Array.isArray(parsedResult.decisions)) {
            return res.status(502).json({
                success: false,
                message: 'AI 返回结果缺少 decisions 数组，请重试或更换模型。'
            });
        }

        res.json({
            success: true,
            source: 'ai_model',
            protocol: result.protocol,
            targetUrl: result.targetUrl,
            model: result.model,
            latency: result.latencyMs,
            summary: parsedResult.summary || `已由 ${result.model} 完成分析`,
            decisions: parsedResult.decisions
        });

    } catch (e) {
        console.error('Real AI call failed:', e.message);
        return res.status(502).json({
            success: false,
            message: e.message,
            targetUrl: baseUrl,
            protocol,
            model
        });
    }
});

// 7.5 AI 对话副驾（多轮 Tool Calling，零模拟兜底）
app.post('/api/ai/chat', async (req, res) => {
    const config = loadConfig();
    const {
        message,
        history,
        protocol: reqProto,
        provider: reqProv,
        apiKey: reqKey,
        model: reqModel,
        baseUrl: reqUrl,
        userProfession,
        customPrompt
    } = req.body || {};

    const protocol = reqProto || config.protocol || 'openai';
    const provider = reqProv || config.provider || 'custom';
    const apiKey = (reqKey && !reqKey.includes('••••')) ? reqKey.trim() : config.apiKey;
    const model = (reqModel && reqModel.trim()) ? reqModel.trim() : config.model;
    const baseUrl = (reqUrl && reqUrl.trim()) ? reqUrl.trim() : config.baseUrl;
    const profession = userProfession || config.userProfession || '通用电脑使用者';
    const userRules = customPrompt !== undefined ? customPrompt : config.customPrompt;

    // 收到新密钥时自动持久化到本地 config.json，避免重启丢失
    persistIfNewKey(config, reqKey, { protocol, provider, model, baseUrl });

    if (!apiKey && provider !== 'ollama') {
        return res.status(400).json({
            success: false,
            requiresApiKey: true,
            message: '未配置 API 密钥，请先在「模型与MCP配置」中填写有效密钥后再使用 AI 清理。'
        });
    }

    try {
        const result = await runCopilotChat({
            protocol,
            baseUrl,
            apiKey,
            model,
            profession,
            customPrompt: userRules,
            history: Array.isArray(history) ? history : [],
            userMessage: message
        });
        res.json({ success: true, ...result });
    } catch (e) {
        console.error('AI Copilot error:', e.message);
        res.status(502).json({ success: false, message: e.message, protocol, model, targetUrl: baseUrl });
    }
});

// 7.6 AI 对话副驾流式 SSE 接口（实时推送思考过程、工具轨迹与 Markdown 正文）
app.post('/api/ai/chat/stream', async (req, res) => {
    const config = loadConfig();
    const {
        message,
        history,
        protocol: reqProto,
        provider: reqProv,
        apiKey: reqKey,
        model: reqModel,
        baseUrl: reqUrl,
        userProfession,
        customPrompt
    } = req.body || {};

    const protocol = reqProto || config.protocol || 'openai';
    const provider = reqProv || config.provider || 'custom';
    const apiKey = (reqKey && !reqKey.includes('••••')) ? reqKey.trim() : config.apiKey;
    const model = (reqModel && reqModel.trim()) ? reqModel.trim() : config.model;
    const baseUrl = (reqUrl && reqUrl.trim()) ? reqUrl.trim() : config.baseUrl;
    const profession = userProfession || config.userProfession || '通用电脑使用者';
    const userRules = customPrompt !== undefined ? customPrompt : config.customPrompt;

    // 收到新密钥时自动持久化到本地 config.json，避免重启丢失
    persistIfNewKey(config, reqKey, { protocol, provider, model, baseUrl });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    let closed = false;
    const abortController = new AbortController();
    res.on('close', () => {
        if (!res.writableEnded) {
            closed = true;
            abortController.abort();
        }
    });

    const sendEvent = (eventName, payload) => {
        if (closed || res.writableEnded) return;
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    if (!apiKey && provider !== 'ollama') {
        sendEvent('error', {
            requiresApiKey: true,
            message: '未配置 API 密钥，请先在「模型与MCP配置」中填写有效密钥后再使用 AI 清理。'
        });
        return res.end();
    }

    try {
        await runCopilotChatStream({
            protocol,
            baseUrl,
            apiKey,
            model,
            profession,
            customPrompt: userRules,
            history: Array.isArray(history) ? history : [],
            userMessage: message,
            signal: abortController.signal,
            onEvent: sendEvent
        });
    } catch (e) {
        if (e && e.name === 'AbortError') {
            sendEvent('aborted', { message: '已停止生成' });
        } else {
            console.error('AI Copilot stream error:', e.message);
            sendEvent('error', { message: e.message, protocol, model, targetUrl: baseUrl });
        }
    } finally {
        if (!res.writableEnded) res.end();
    }
});

// 8. 安全清理执行 API（默认移入同盘隔离区可还原，支持回收站 / 永久删除）
app.post('/api/clean/execute', async (req, res) => {
    const { paths, mode } = req.body || {};
    if (!paths || !Array.isArray(paths) || paths.length === 0) {
        return res.status(400).json({ success: false, message: '请选择至少一个待清理项' });
    }

    try {
        const cleanResult = await executeCleanup(paths, mode || 'recycle');

        // 重新获取 C/D 盘实时空间
        let updatedDisks = [];
        try {
            const psDisksCmd = `
                Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Name -in 'C','D' } | ForEach-Object {
                    [PSCustomObject]@{
                        Name = $_.Name
                        TotalGB = [math]::Round(($_.Used + $_.Free) / 1GB, 2)
                        UsedGB = [math]::Round($_.Used / 1GB, 2)
                        FreeGB = [math]::Round($_.Free / 1GB, 2)
                        UsedPercent = [math]::Round(($_.Used / ($_.Used + $_.Free)) * 100, 1)
                    }
                } | ConvertTo-Json
            `;
            const outDisks = await runPowershell(psDisksCmd);
            if (outDisks) {
                const parsed = JSON.parse(outDisks);
                updatedDisks = Array.isArray(parsed) ? parsed : [parsed];
            }
        } catch {}

        res.json({
            success: true,
            ...cleanResult,
            updatedDisks
        });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 8.1 清理历史与隔离区统计
app.get('/api/clean/history', (req, res) => {
    try {
        res.json({ success: true, ...getHistory() });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 8.2 从隔离区一键还原
app.post('/api/clean/restore', async (req, res) => {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ success: false, message: '请选择至少一条需要还原的记录' });
    }
    try {
        const result = await restoreEntries(ids);
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 8.3 清空指定或全部隔离区
app.post('/api/clean/purge', async (req, res) => {
    try {
        const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids : null;
        const result = await purgeQuarantine(ids);
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// 启动服务器
app.listen(PORT, async () => {
    console.log(`===================================================`);
    console.log(` AI Disk & RAM Cleaner Desktop Server is running!  `);
    console.log(` Local URL: http://localhost:${PORT}             `);
    console.log(`===================================================`);

    if (process.argv.includes('--open')) {
        try {
            const open = (await import('open')).default;
            await open(`http://localhost:${PORT}`);
        } catch (e) {
            console.log(`提示：请在浏览器中打开 http://localhost:${PORT}`);
        }
    }
});
