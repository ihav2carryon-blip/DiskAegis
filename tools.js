// ==========================================================================
// Sift - Shared Real Tool Layer (Used by Express API, MCP Server & AI Agent)
// Read-only / Plan-only — NEVER executes deletions directly
// ==========================================================================

const fs = require('fs');
const { exec } = require('child_process');
const { scanLocalDisks, inspectDirectory, findLargeFiles, measureDirectory } = require('./scanner');
const { findDuplicates, findOrphanAppData } = require('./analyzer');
const { validateInspectPath, validateCleanPath, assessPathRisk } = require('./safety');

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

function runPowershellSilent(command) {
    return new Promise((resolve, reject) => {
        const encoded = Buffer.from(command, 'utf16le').toString('base64');
        const fullCmd = `pwsh -NoProfile -NonInteractive -EncodedCommand ${encoded}`;
        exec(fullCmd, { maxBuffer: 1024 * 1024 * 20, windowsHide: true }, (error, stdout) => {
            if (error) {
                const fallbackCmd = `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`;
                exec(fallbackCmd, { maxBuffer: 1024 * 1024 * 20, windowsHide: true }, (err2, out2) => {
                    if (err2) return reject(err2);
                    resolve(out2 ? out2.trim() : '');
                });
            } else {
                resolve(stdout ? stdout.trim() : '');
            }
        });
    });
}

async function getDiskStatus() {
    const psCmd = `
        Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Name -in 'C','D' } | ForEach-Object {
            $total = $_.Used + $_.Free
            [PSCustomObject]@{
                Name = $_.Name
                TotalGB = [math]::Round($total / 1GB, 2)
                UsedGB = [math]::Round($_.Used / 1GB, 2)
                FreeGB = [math]::Round($_.Free / 1GB, 2)
                UsedPercent = if ($total -gt 0) { [math]::Round(($_.Used / $total) * 100, 1) } else { 0 }
            }
        } | ConvertTo-Json
    `;
    const output = await runPowershellSilent(psCmd);
    let disks = [];
    if (output) {
        const parsed = JSON.parse(output);
        disks = Array.isArray(parsed) ? parsed : [parsed];
    }
    return { disks };
}

async function getRamStatus() {
    const psCmd = `
        $os = Get-CimInstance Win32_OperatingSystem
        $total = [math]::Round($os.TotalVisibleMemorySize / 1MB, 2)
        $free = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
        $used = [math]::Round($total - $free, 2)
        $percent = if ($total -gt 0) { [math]::Round(($used / $total) * 100, 1) } else { 0 }
        $top = Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 Id, ProcessName, @{Name='MemMB';Expression={[math]::Round($_.WorkingSet64/1MB, 1)}}
        [PSCustomObject]@{
            TotalGB = $total
            UsedGB = $used
            FreeGB = $free
            UsedPercent = $percent
            TopProcesses = $top
        } | ConvertTo-Json -Depth 3
    `;
    const output = await runPowershellSilent(psCmd);
    return { ram: JSON.parse(output) };
}

async function createCleanupPlan(paths = [], reason = '') {
    if (!Array.isArray(paths) || paths.length === 0) {
        throw new Error('paths 必须为非空数组');
    }

    const items = [];
    let totalBytes = 0;
    let blockedCount = 0;

    for (const rawPath of paths.slice(0, 100)) {
        const check = validateCleanPath(rawPath);
        if (!check.ok) {
            items.push({ path: rawPath, allowed: false, risk: 'BLOCKED', note: check.reason, sizeBytes: 0, sizeGB: 0 });
            blockedCount++;
            continue;
        }
        const target = check.normalized;
        if (!fs.existsSync(target)) {
            items.push({ path: target, allowed: false, risk: 'MISSING', note: '路径不存在', sizeBytes: 0, sizeGB: 0 });
            blockedCount++;
            continue;
        }
        const m = await measureDirectory(target, { maxTimeMs: 2500 });
        const riskInfo = assessPathRisk(target);
        totalBytes += m.bytes;
        items.push({
            path: target,
            allowed: true,
            risk: riskInfo.risk,
            note: riskInfo.note,
            sizeBytes: m.bytes,
            sizeMB: Math.round((m.bytes / MB) * 100) / 100,
            sizeGB: Math.round((m.bytes / GB) * 100) / 100,
            fileCount: m.fileCount
        });
    }

    return {
        reason: reason || '等待用户在 Sift 桌面端确认后执行（默认移入隔离区，可一键还原）',
        totalCount: items.length,
        allowedCount: items.length - blockedCount,
        blockedCount,
        estimatedReclaimBytes: totalBytes,
        estimatedReclaimGB: Math.round((totalBytes / GB) * 100) / 100,
        items,
        executionNote: '此工具只生成待确认计划，不执行任何文件删除操作。'
    };
}

/**
 * 标准工具定义（同时兼容 MCP inputSchema 与 OpenAI / Anthropic tool schema）
 */
const TOOL_DEFINITIONS = [
    {
        name: 'get_disk_status',
        description: '获取本机 C 盘和 D 盘的真实总容量、已用空间、可用空间和使用率。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
        name: 'get_ram_status',
        description: '获取本机实时物理内存负荷及占用最高的前 8 个进程。',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
        name: 'scan_storage',
        description: '真实并发扫描本机存储大项，重点覆盖 C:\\Users、AppData (Local/Roaming/LocalLow)、系统缓存；mode=c_focus 仅扫 C 盘更快（约 5s），mode=all 同时扫描 D 盘。',
        inputSchema: {
            type: 'object',
            properties: {
                mode: { type: 'string', enum: ['c_focus', 'all'], description: '扫描范围：c_focus 仅 C 盘，all 为 C 盘 + D 盘' }
            }
        }
    },
    {
        name: 'inspect_directory',
        description: '对指定本地目录执行真实二级钻取，返回下一级子目录和文件的真实大小、占比、文件数和修改时间。',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: '本地磁盘绝对路径，例如 C:\\Users\\Name\\AppData\\Local\\JetBrains' },
                limit: { type: 'number', description: '最多返回前多少项，默认 40，上限 100' }
            },
            required: ['path']
        }
    },
    {
        name: 'find_large_files',
        description: '递归查找本机单一超大文件排行榜（如 .iso / .mp4 / .zip / .vhdx / .exe 等）。',
        inputSchema: {
            type: 'object',
            properties: {
                scope: { type: 'string', enum: ['c_focus', 'all'], description: 'c_focus 仅扫 C 盘用户与 AppData；all 包含 D 盘' },
                minSizeMB: { type: 'number', description: '最小文件体积（MB），默认 100' },
                limit: { type: 'number', description: '最多返回条数，默认 30' }
            }
        }
    },
    {
        name: 'find_duplicates',
        description: '使用三阶段 SHA-256（大小 → 头尾指纹 → 完整哈希）检测真实重复文件组。',
        inputSchema: {
            type: 'object',
            properties: {
                scope: { type: 'string', enum: ['c_focus', 'all'], description: '扫描范围' },
                minSizeMB: { type: 'number', description: '最小文件大小（MB），默认 5' },
                includeAppData: { type: 'boolean', description: '是否包含 AppData，默认 true' }
            }
        }
    },
    {
        name: 'find_orphan_appdata',
        description: '比对 Windows 已安装软件注册表、Program Files 与运行进程，找出 AppData 中疑似已卸载软件的残留目录（需人工确认）。',
        inputSchema: {
            type: 'object',
            properties: {
                minSizeMB: { type: 'number', description: '最小目录体积（MB），默认 20' }
            }
        }
    },
    {
        name: 'create_cleanup_plan',
        description: '对一组候选路径做安全校验、体积测算与风险分级，生成待人工确认的清理计划。注意：此工具只读，绝不执行删除。',
        inputSchema: {
            type: 'object',
            properties: {
                paths: { type: 'array', items: { type: 'string' }, description: '候选清理路径列表' },
                reason: { type: 'string', description: '本次计划的简要说明' }
            },
            required: ['paths']
        }
    }
];

async function executeTool(name, args = {}) {
    switch (name) {
        case 'get_disk_status':
            return await getDiskStatus();
        case 'get_ram_status':
            return await getRamStatus();
        case 'scan_storage': {
            const mode = args.mode === 'c_focus' ? 'c_focus' : 'all';
            const res = await scanLocalDisks({ mode });
            // 控制回传上下文体积，保留真实汇总与前 60 大项
            return {
                mode: res.mode,
                count: res.count,
                totalGB: res.totalGB,
                scanDurationMs: res.scanDurationMs,
                skippedDirs: res.skippedDirs,
                userHome: res.userHome,
                driveSummaryGB: res.driveSummaryGB,
                scopeSummaryGB: res.scopeSummaryGB,
                items: res.items.slice(0, 60)
            };
        }
        case 'inspect_directory': {
            const check = validateInspectPath(args.path);
            if (!check.ok) throw new Error(check.reason);
            const limit = Math.max(10, Math.min(100, Number(args.limit) || 40));
            return await inspectDirectory(check.normalized, { limit });
        }
        case 'find_large_files':
            return await findLargeFiles({
                scope: args.scope === 'c_focus' ? 'c_focus' : 'all',
                minSizeMB: Number(args.minSizeMB) || 100,
                limit: Math.max(5, Math.min(100, Number(args.limit) || 30))
            });
        case 'find_duplicates':
            return await findDuplicates({
                scope: args.scope === 'c_focus' ? 'c_focus' : 'all',
                minSizeMB: Number(args.minSizeMB) || 5,
                includeAppData: args.includeAppData !== undefined ? Boolean(args.includeAppData) : true
            });
        case 'find_orphan_appdata':
            return await findOrphanAppData({
                minSizeMB: Number(args.minSizeMB) || 20
            });
        case 'create_cleanup_plan':
            return await createCleanupPlan(args.paths, args.reason);
        default:
            throw new Error(`未知工具：${name}`);
    }
}

module.exports = {
    TOOL_DEFINITIONS,
    executeTool,
    getDiskStatus,
    getRamStatus,
    createCleanupPlan,
    runPowershellSilent
};
