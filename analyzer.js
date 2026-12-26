// ==========================================================================
// Sift - Real Duplicate File Detector (3-Stage Hash) & Orphan AppData Finder
// Zero Mock Data
// ==========================================================================

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { exec } = require('child_process');
const { measureDirectory } = require('./scanner');

const MB = 1024 * 1024;
const GB = 1024 * 1024 * 1024;
const EDGE_CHUNK_BYTES = 64 * 1024;

const SKIP_DIRS = new Set([
    '$recycle.bin',
    'system volume information',
    'config.msi',
    'recovery',
    'windows',
    'node_modules',
    '.git',
    '.sift-quarantine',
    'application data',
    'local settings',
    'all users',
    'default user',
    'cookies'
]);

// AppData 下永远不应标记为“疑似卸载残留”的系统/常见基础目录
const APPDATA_SAFE_WHITELIST = new Set([
    'microsoft',
    'windows',
    'packages',
    'temp',
    'connecteddevicesplatform',
    'd3dscache',
    'fontcache',
    'publishers',
    'programs',
    'virtualstore',
    'comms',
    'speech',
    'google',
    'mozilla',
    'apple computer',
    'nvidia',
    'nvidia corporation',
    'amd',
    'intel',
    'realtek',
    'cache',
    'crashdumps',
    'squirreltemp',
    'pip',
    'npm-cache',
    'pnpm',
    'yarn',
    'nuget',
    'iconcache',
    'cef',
    'electron',
    'gtk',
    'fontconfig',
    'low'
]);

function roundNum(n, d = 2) {
    const f = 10 ** d;
    return Math.round(n * f) / f;
}

function runPowershellSilent(command) {
    return new Promise((resolve, reject) => {
        const encoded = Buffer.from(command, 'utf16le').toString('base64');
        const cmd = `pwsh -NoProfile -NonInteractive -EncodedCommand ${encoded}`;
        exec(cmd, { maxBuffer: 1024 * 1024 * 10, windowsHide: true }, (err, stdout) => {
            if (err) {
                const fallback = `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`;
                exec(fallback, { maxBuffer: 1024 * 1024 * 10, windowsHide: true }, (err2, out2) => {
                    if (err2) return reject(err2);
                    resolve(out2 ? out2.trim() : '');
                });
            } else {
                resolve(stdout ? stdout.trim() : '');
            }
        });
    });
}

async function computeEdgeHash(filePath, fileSize) {
    const hash = crypto.createHash('sha256');
    const fh = await fsp.open(filePath, 'r');
    try {
        const bufHead = Buffer.alloc(Math.min(EDGE_CHUNK_BYTES, fileSize));
        await fh.read(bufHead, 0, bufHead.length, 0);
        hash.update(bufHead);

        if (fileSize > EDGE_CHUNK_BYTES) {
            const tailStart = Math.max(EDGE_CHUNK_BYTES, fileSize - EDGE_CHUNK_BYTES);
            const tailLen = fileSize - tailStart;
            const bufTail = Buffer.alloc(tailLen);
            await fh.read(bufTail, 0, tailLen, tailStart);
            hash.update(bufTail);
        }
        return hash.digest('hex');
    } finally {
        await fh.close();
    }
}

function computeFullHash(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', reject);
    });
}

/**
 * 三阶段极速重复文件检测：
 * 1) 文件大小分组
 * 2) 头尾各 64KB 快速 SHA-256 指纹分组
 * 3) 完整文件 SHA-256 精确校验
 */
async function findDuplicates(options = {}) {
    const startTime = Date.now();
    const minSizeMB = Math.max(0.01, Number(options.minSizeMB) || 5);
    const minBytes = Math.floor(minSizeMB * MB);
    const maxFiles = Math.max(100, Number(options.maxFiles) || 40000);
    const maxTimeMs = options.maxTimeMs || 20000;
    const includeAppData = options.includeAppData !== undefined ? Boolean(options.includeAppData) : true;

    let roots = [];
    if (Array.isArray(options.roots) && options.roots.length > 0) {
        roots = options.roots;
    } else {
        const userHome = os.homedir();
        roots = [userHome];
        if (options.scope !== 'c_focus' && fs.existsSync('D:\\')) {
            roots.push('D:\\');
        }
    }

    // Stage 1: 按真实文件大小分组
    const sizeMap = new Map();
    const visitedDirs = new Set();
    let scannedFiles = 0;
    let truncated = false;
    const stack = [...roots.filter(r => fs.existsSync(r))];

    while (stack.length > 0) {
        if (Date.now() - startTime > maxTimeMs || scannedFiles >= maxFiles) {
            truncated = true;
            break;
        }
        const dir = stack.pop();
        const norm = path.normalize(dir).toLowerCase();
        if (visitedDirs.has(norm)) continue;
        visitedDirs.add(norm);

        let entries;
        try {
            entries = await fsp.readdir(dir, { withFileTypes: true });
        } catch {
            continue;
        }

        for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;
            const lower = entry.name.toLowerCase();
            const fullPath = path.join(dir, entry.name);

            if (entry.isDirectory()) {
                if (SKIP_DIRS.has(lower)) continue;
                if (!includeAppData && lower === 'appdata') continue;
                stack.push(fullPath);
            } else if (entry.isFile()) {
                scannedFiles++;
                if (scannedFiles >= maxFiles) {
                    truncated = true;
                    break;
                }
                let st;
                try {
                    st = await fsp.lstat(fullPath);
                } catch {
                    continue;
                }
                if (st.isSymbolicLink() || st.size < minBytes) continue;
                if (!sizeMap.has(st.size)) sizeMap.set(st.size, []);
                sizeMap.get(st.size).push({
                    path: fullPath,
                    name: entry.name,
                    sizeBytes: st.size,
                    mtimeMs: st.mtimeMs || 0
                });
            }
        }
    }

    // 筛出同体积候选组
    const sizeCandidates = Array.from(sizeMap.values()).filter(list => list.length > 1);

    // Stage 2: 头尾各 64KB 指纹
    const edgeMap = new Map();
    for (const group of sizeCandidates) {
        if (Date.now() - startTime > maxTimeMs) {
            truncated = true;
            break;
        }
        for (const file of group) {
            try {
                const eh = await computeEdgeHash(file.path, file.sizeBytes);
                const key = `${file.sizeBytes}_${eh}`;
                if (!edgeMap.has(key)) edgeMap.set(key, []);
                edgeMap.get(key).push(file);
            } catch {
                // 跳过读权限异常文件
            }
        }
    }

    const edgeCandidates = Array.from(edgeMap.values()).filter(list => list.length > 1);

    // Stage 3: 完整 SHA-256 精确哈希验证
    const fullMap = new Map();
    for (const group of edgeCandidates) {
        if (Date.now() - startTime > maxTimeMs) {
            truncated = true;
            break;
        }
        for (const file of group) {
            try {
                const fh = await computeFullHash(file.path);
                const key = `${file.sizeBytes}_${fh}`;
                if (!fullMap.has(key)) fullMap.set(key, { hash: fh, sizeBytes: file.sizeBytes, files: [] });
                fullMap.get(key).files.push(file);
            } catch {
                // 跳过读权限异常文件
            }
        }
    }

    const groups = Array.from(fullMap.values())
        .filter(g => g.files.length > 1)
        .map((g) => {
            g.files.sort((a, b) => a.mtimeMs - b.mtimeMs);
            const reclaimBytes = g.sizeBytes * (g.files.length - 1);
            return {
                hash: g.hash,
                hashShort: g.hash.slice(0, 12),
                sizeBytes: g.sizeBytes,
                sizeMB: roundNum(g.sizeBytes / MB, 2),
                sizeGB: roundNum(g.sizeBytes / GB, 2),
                reclaimBytes,
                reclaimMB: roundNum(reclaimBytes / MB, 2),
                reclaimGB: roundNum(reclaimBytes / GB, 2),
                files: g.files.map((f, idx) => ({
                    path: f.path,
                    name: f.name,
                    sizeMB: roundNum(f.sizeBytes / MB, 2),
                    lastModified: f.mtimeMs ? new Date(f.mtimeMs).toISOString().slice(0, 16).replace('T', ' ') : '',
                    keepSuggested: idx === 0
                }))
            };
        })
        .sort((a, b) => b.reclaimBytes - a.reclaimBytes);

    const totalReclaimBytes = groups.reduce((acc, g) => acc + g.reclaimBytes, 0);

    return {
        groups,
        groupCount: groups.length,
        duplicateFileCount: groups.reduce((acc, g) => acc + (g.files.length - 1), 0),
        totalReclaimBytes,
        totalReclaimMB: roundNum(totalReclaimBytes / MB, 2),
        totalReclaimGB: roundNum(totalReclaimBytes / GB, 2),
        scannedFiles,
        minSizeMB,
        includeAppData,
        truncated,
        durationMs: Date.now() - startTime
    };
}

function tokenizeName(str) {
    return String(str || '')
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(t => t.length >= 3);
}

/**
 * 读取 Windows 已安装软件与运行进程真实清单，对比 AppData 识别疑似卸载残留
 */
async function findOrphanAppData(options = {}) {
    const startTime = Date.now();
    const minBytes = Math.max(10, Number(options.minSizeMB) || 20) * MB;
    const userHome = os.homedir();
    const localAppData = process.env.LOCALAPPDATA || path.join(userHome, 'AppData', 'Local');
    const roamingAppData = process.env.APPDATA || path.join(userHome, 'AppData', 'Roaming');

    // 通过注册表与运行进程提取真实已安装名称与发布者
    const installedTokens = new Set();
    let installedCount = 0;

    try {
        const psCmd = `
            $ErrorActionPreference = 'SilentlyContinue'
            $paths = @(
                'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
                'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
                'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
            )
            $apps = foreach ($p in $paths) {
                Get-ItemProperty $p | Where-Object { $_.DisplayName } | ForEach-Object {
                    [PSCustomObject]@{ n = $_.DisplayName; pub = $_.Publisher; loc = $_.InstallLocation }
                }
            }
            $procs = Get-Process | Select-Object -ExpandProperty ProcessName -Unique
            [PSCustomObject]@{ apps = @($apps); procs = @($procs) } | ConvertTo-Json -Depth 3 -Compress
        `;
        const out = await runPowershellSilent(psCmd);
        if (out) {
            const parsed = JSON.parse(out);
            const apps = Array.isArray(parsed.apps) ? parsed.apps : [];
            installedCount = apps.length;
            for (const a of apps) {
                tokenizeName(a.n).forEach(t => installedTokens.add(t));
                tokenizeName(a.pub).forEach(t => installedTokens.add(t));
                if (a.loc) {
                    tokenizeName(path.basename(String(a.loc))).forEach(t => installedTokens.add(t));
                }
            }
            const procs = Array.isArray(parsed.procs) ? parsed.procs : [];
            for (const p of procs) {
                tokenizeName(p).forEach(t => installedTokens.add(t));
            }
        }
    } catch {
        // 如果读取注册表失败，明确报错而非返回假数据
        throw new Error('无法读取 Windows 已安装程序注册表清单，无法执行残留比对');
    }

    // 合并 Program Files 下的真实目录名
    for (const pf of ['C:\\Program Files', 'C:\\Program Files (x86)']) {
        try {
            const entries = await fsp.readdir(pf, { withFileTypes: true });
            for (const e of entries) {
                if (e.isDirectory()) {
                    tokenizeName(e.name).forEach(t => installedTokens.add(t));
                }
            }
        } catch {}
    }

    const candidates = [];
    const scanScopes = [
        { dir: localAppData, scope: 'appdata_local', label: 'AppData\\Local' },
        { dir: roamingAppData, scope: 'appdata_roaming', label: 'AppData\\Roaming' }
    ];

    for (const s of scanScopes) {
        if (!s.dir || !fs.existsSync(s.dir)) continue;
        let entries;
        try {
            entries = await fsp.readdir(s.dir, { withFileTypes: true });
        } catch {
            continue;
        }

        for (const entry of entries) {
            if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
            const lower = entry.name.toLowerCase();
            if (APPDATA_SAFE_WHITELIST.has(lower) || lower.startsWith('.')) continue;

            const dirTokens = tokenizeName(entry.name);
            if (dirTokens.length === 0) continue;

            const matched = dirTokens.some(t => installedTokens.has(t));
            if (matched) continue;

            // 进一步检查无分隔符子串匹配（例如 WeChatApp vs wechat）
            const compactLower = lower.replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');
            let fuzzyMatched = false;
            if (compactLower.length >= 4) {
                for (const tk of installedTokens) {
                    if (tk.length >= 4 && (compactLower.includes(tk) || tk.includes(compactLower))) {
                        fuzzyMatched = true;
                        break;
                    }
                }
            }
            if (fuzzyMatched) continue;

            const fullPath = path.join(s.dir, entry.name);
            const m = await measureDirectory(fullPath, { maxTimeMs: 2500 });
            if (m.bytes < minBytes) continue;

            candidates.push({
                id: `orphan_${crypto.createHash('sha1').update(fullPath.toLowerCase()).digest('hex').slice(0, 10)}`,
                name: entry.name,
                path: fullPath,
                scope: s.scope,
                scopeLabel: s.label,
                sizeBytes: m.bytes,
                sizeMB: roundNum(m.bytes / MB, 2),
                sizeGB: roundNum(m.bytes / GB, 2),
                fileCount: m.fileCount,
                lastModified: m.lastModified || '',
                confidence: 'low',
                reason: `未在当前已安装软件注册表（共 ${installedCount} 项）、Program Files 或运行进程中找到对应名称，请人工确认是否为已卸载软件残留。`
            });
        }
    }

    candidates.sort((a, b) => b.sizeBytes - a.sizeBytes);
    const totalBytes = candidates.reduce((acc, c) => acc + c.sizeBytes, 0);

    return {
        items: candidates,
        count: candidates.length,
        installedCount,
        totalBytes,
        totalMB: roundNum(totalBytes / MB, 2),
        totalGB: roundNum(totalBytes / GB, 2),
        durationMs: Date.now() - startTime
    };
}

module.exports = {
    findDuplicates,
    findOrphanAppData
};
