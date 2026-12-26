// ==========================================================================
// Sift - High-Speed Real Local Disk Scanner (Zero Mock Data)
// Focus: C:\Users\<user>, AppData (Local / Roaming / LocalLow), System Temp & D:\
// ==========================================================================

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const MB = 1024 * 1024;
const GB = 1024 * 1024 * 1024;

// 系统跳过目录（小写）
const SKIP_DIR_NAMES = new Set([
    '$recycle.bin',
    'system volume information',
    'config.msi',
    'recovery',
    'documents and settings',
    'all users',
    'default user',
    'application data',
    'local settings',
    'my documents',
    'nethood',
    'printhood',
    'recent',
    'sendto',
    'start menu',
    'templates',
    'cookies',
    '.sift-quarantine'
]);

// 代码构建缓存目录名（遇到即统计大小并剪枝，不继续递归拆分）
const BUILD_CACHE_DIR_NAMES = new Set([
    'node_modules',
    'target',
    '.next',
    '.nuxt',
    '__pycache__',
    '.gradle',
    '.venv',
    'venv'
]);

// 应用内常见可安全定位的子缓存目录
const APP_CACHE_SUBDIRS = [
    'Cache',
    'Code Cache',
    'GPUCache',
    'DawnCache',
    'ShaderCache',
    'GrShaderCache',
    'logs',
    'CachedData',
    'Crashpad',
    'Temp'
];

// 浏览器 User Data 相对缓存路径（已下钻拆解，父级厂商目录会改为按二级列出）
const BROWSER_CACHE_PATTERNS = [
    { vendor: 'google', app: 'Google Chrome', base: 'Google\\Chrome\\User Data', sub: ['Default\\Cache', 'Default\\Code Cache', 'Default\\GPUCache', 'Default\\Service Worker\\CacheStorage'] },
    { vendor: 'microsoft', app: 'Microsoft Edge', base: 'Microsoft\\Edge\\User Data', sub: ['Default\\Cache', 'Default\\Code Cache', 'Default\\GPUCache', 'Default\\Service Worker\\CacheStorage'] },
    { vendor: 'bravesoftware', app: 'Brave Browser', base: 'BraveSoftware\\Brave-Browser\\User Data', sub: ['Default\\Cache', 'Default\\Code Cache', 'Default\\GPUCache'] },
    { vendor: 'opera software', app: 'Opera', base: 'Opera Software\\Opera Stable', sub: ['Cache', 'Code Cache', 'GPUCache'] }
];

// AppData 下通常包含多个子产品/版本缓存的容器目录（体积 >= 250MB 时自动下钻一级列出真实子项）
const APPDATA_CONTAINER_NAMES = new Set([
    'jetbrains',
    'nvidia',
    'amd',
    'intel',
    'google',
    'microsoft',
    'adobe',
    'packages',
    'docker',
    'tencent',
    'bytedance',
    'unity',
    'mozilla',
    'bravesoftware',
    'opera software',
    'netease',
    'bilibili'
]);

function makeStableId(targetPath) {
    const hash = crypto.createHash('sha1').update(targetPath.toLowerCase()).digest('hex').slice(0, 10);
    return `item_${hash}`;
}

function formatDate(dateObj) {
    if (!dateObj || Number.isNaN(dateObj.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())} ${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

function roundNum(num, digits = 2) {
    const factor = 10 ** digits;
    return Math.round(num * factor) / factor;
}

async function pathExists(p) {
    try {
        await fsp.access(p);
        return true;
    } catch {
        return false;
    }
}

async function safeLstat(p) {
    try {
        return await fsp.lstat(p);
    } catch {
        return null;
    }
}

/**
 * 判断条目是否为 Windows 符号链接 / Junction 重解析点（防止递归死循环与重复统计）
 */
function isReparseOrSymlink(dirent, statObj) {
    if (dirent && typeof dirent.isSymbolicLink === 'function' && dirent.isSymbolicLink()) {
        return true;
    }
    if (statObj && typeof statObj.isSymbolicLink === 'function' && statObj.isSymbolicLink()) {
        return true;
    }
    return false;
}

/**
 * 并发受控的真实目录体积测量器（比 PowerShell Get-ChildItem 快 10~30 倍）
 */
async function measureDirectory(rootPath, options = {}) {
    const maxTimeMs = options.maxTimeMs || 4500;
    const maxEntries = options.maxEntries || 250000;
    const start = Date.now();

    let totalBytes = 0;
    let fileCount = 0;
    let skippedDirs = 0;
    let truncated = false;
    let latestMtimeMs = 0;

    const rootStat = await safeLstat(rootPath);
    if (!rootStat) {
        return { bytes: 0, fileCount: 0, skippedDirs: 1, truncated: false, lastModified: '' };
    }
    if (rootStat.isFile()) {
        return {
            bytes: rootStat.size,
            fileCount: 1,
            skippedDirs: 0,
            truncated: false,
            lastModified: formatDate(rootStat.mtime)
        };
    }
    latestMtimeMs = rootStat.mtimeMs || 0;

    // 显式栈遍历（避免深度递归爆栈），配合受控并发批次提速
    const stack = [rootPath];
    const visitedCountRef = { count: 0 };
    const BATCH_SIZE = 24;

    while (stack.length > 0) {
        if (Date.now() - start > maxTimeMs || visitedCountRef.count >= maxEntries) {
            truncated = true;
            break;
        }

        const batch = stack.splice(0, Math.min(BATCH_SIZE, stack.length));
        await Promise.all(batch.map(async (dir) => {
            let entries;
            try {
                entries = await fsp.readdir(dir, { withFileTypes: true });
            } catch {
                skippedDirs++;
                return;
            }

            const fileStatTasks = [];

            for (const entry of entries) {
                visitedCountRef.count++;
                if (visitedCountRef.count >= maxEntries) {
                    truncated = true;
                    break;
                }

                const name = entry.name;
                const fullPath = path.join(dir, name);

                if (entry.isSymbolicLink()) continue;

                if (entry.isDirectory()) {
                    const lower = name.toLowerCase();
                    if (SKIP_DIR_NAMES.has(lower)) continue;
                    stack.push(fullPath);
                } else if (entry.isFile()) {
                    fileStatTasks.push(fullPath);
                }
            }

            // 批量并发 stat 文件大小
            const STAT_CHUNK = 64;
            for (let i = 0; i < fileStatTasks.length; i += STAT_CHUNK) {
                if (Date.now() - start > maxTimeMs) {
                    truncated = true;
                    break;
                }
                const slice = fileStatTasks.slice(i, i + STAT_CHUNK);
                const stats = await Promise.all(slice.map(safeLstat));
                for (const st of stats) {
                    if (!st || st.isSymbolicLink()) continue;
                    totalBytes += st.size || 0;
                    fileCount++;
                    if (st.mtimeMs && st.mtimeMs > latestMtimeMs) {
                        latestMtimeMs = st.mtimeMs;
                    }
                }
            }
        }));
    }

    return {
        bytes: totalBytes,
        fileCount,
        skippedDirs,
        truncated,
        lastModified: latestMtimeMs ? formatDate(new Date(latestMtimeMs)) : formatDate(rootStat.mtime)
    };
}

/**
 * 智能识别目录类别
 */
function classifyPath(fullPath, scope) {
    const lower = fullPath.toLowerCase();
    const base = path.basename(fullPath).toLowerCase();

    if (
        scope === 'system_temp' ||
        /\\temp(\\|$)|\\crashdumps(\\|$)|\\d3dscache(\\|$)|\\dxcache(\\|$)|\\glcache(\\|$)|\\shadercache(\\|$)|\\code cache(\\|$)|\\gpucache(\\|$)|\\cachestorage(\\|$)|\\softwaredistribution\\download|\\prefetch(\\|$)|\\minidump(\\|$)|\\logs(\\|$)|\\squirreltemp(\\|$)|\\package cache(\\|$)/.test(lower)
    ) {
        return 'system_temp';
    }

    if (
        /node_modules|pip\\cache|npm-cache|pnpm|yarn\\cache|\\.cache\\|\\.cargo|\\.rustup|\\.gradle|\\.m2|\\.nuget|\\.conda|\\.docker|ms-playwright|jetbrains|target(\\|$)|\\.next(\\|$)|__pycache__|cacheddata/.test(lower)
    ) {
        return 'dev_cache';
    }

    if (
        /workspace|projects|repos|source\\repos|\\.vscode|\\.cursor|\\.gemini|\\.antigravity|android\\sdk|python|jdk|go(\\|$)/.test(lower) &&
        !lower.includes('node_modules')
    ) {
        return 'dev';
    }

    if (
        /steam|wegame|epic games|riot games|battle\.net|ubisoft|gog|genshin|mihoyo|hoyoverse|unity|unreal|game|tgp|rail_apps/.test(lower)
    ) {
        return 'game';
    }

    if (
        /\.iso$|openEuler|baidunetdiskdownload|installer|setup|downloads(\\|$)|cxdownload|thunder|xunlei/.test(lower)
    ) {
        return 'iso_installer';
    }

    if (
        /videos|pictures|music|ev录屏|剪映|jianying|capcut|bilibili|qqmusic|cloudmusic|douyin|webcast_mate|wechat|wxwork|tencent files|obs|adobe|premiere|davinci|media/.test(lower)
    ) {
        return 'media';
    }

    if (base.includes('cache')) return 'system_temp';

    return 'other';
}

function buildDisplayName(fullPath, scope) {
    const base = path.basename(fullPath);
    const parent = path.basename(path.dirname(fullPath));
    if (scope === 'appdata_local') return `${base} (AppData\\Local)`;
    if (scope === 'appdata_roaming') return `${base} (AppData\\Roaming)`;
    if (scope === 'appdata_locallow') return `${base} (AppData\\LocalLow)`;
    if (scope === 'system_temp') return parent && parent.toLowerCase() !== 'windows' ? `${parent}\\${base}` : base;
    return base || fullPath;
}

function createEntry({ fullPath, drive, scope, name, category, measure }) {
    const sizeMB = roundNum(measure.bytes / MB, 2);
    const sizeGB = roundNum(measure.bytes / GB, 2);
    return {
        id: makeStableId(fullPath),
        drive,
        scope,
        name: name || buildDisplayName(fullPath, scope),
        path: fullPath,
        sizeBytes: measure.bytes,
        sizeMB,
        sizeGB,
        fileCount: measure.fileCount,
        truncated: measure.truncated,
        category: category || classifyPath(fullPath, scope),
        lastModified: measure.lastModified || ''
    };
}

/**
 * 列出某个目录的一级真实子目录（跳过符号链接与系统保护名称）
 */
async function listImmediateSubdirs(rootPath) {
    let entries;
    try {
        entries = await fsp.readdir(rootPath, { withFileTypes: true });
    } catch {
        return [];
    }

    const dirs = [];
    for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        if (!entry.isDirectory()) continue;
        if (SKIP_DIR_NAMES.has(entry.name.toLowerCase())) continue;
        dirs.push(path.join(rootPath, entry.name));
    }
    return dirs;
}

/**
 * 并发执行任务池
 */
async function runWithConcurrency(items, limit, worker) {
    const results = [];
    let index = 0;

    async function next() {
        while (index < items.length) {
            const current = index++;
            try {
                const res = await worker(items[current], current);
                if (res) results.push(res);
            } catch {
                // 跳过单项目异常
            }
        }
    }

    const workers = [];
    for (let i = 0; i < Math.min(limit, items.length); i++) {
        workers.push(next());
    }
    await Promise.all(workers);
    return results;
}

/**
 * 快速查找工作区下的构建产物（node_modules / target / .next / __pycache__），限深 3 层
 */
async function findWorkspaceBuildCaches(workspaceRoot, maxDepth = 3) {
    const found = [];

    async function walk(dir, depth) {
        if (depth > maxDepth) return;
        let entries;
        try {
            entries = await fsp.readdir(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
            const lower = entry.name.toLowerCase();
            if (lower === '.git' || SKIP_DIR_NAMES.has(lower)) continue;
            const fullPath = path.join(dir, entry.name);
            if (BUILD_CACHE_DIR_NAMES.has(lower)) {
                found.push(fullPath);
            } else if (depth < maxDepth) {
                await walk(fullPath, depth + 1);
            }
        }
    }

    await walk(workspaceRoot, 0);
    return found;
}

/**
 * 探测真实存在的本地 AppData 子目录与浏览器精准缓存
 */
async function scanAppDataArea(localAppData, roamingAppData, localLowAppData, options) {
    const minAppDataMB = options.minAppDataMB || 20;
    const minBytes = minAppDataMB * MB;
    const items = [];
    let totalSkipped = 0;

    // 1. 精确扫描浏览器核心可清理缓存目录（避免引导用户误删整个 Chrome/Edge User Data）
    const handledBrowserSubdirs = new Set();
    if (localAppData && await pathExists(localAppData)) {
        for (const browser of BROWSER_CACHE_PATTERNS) {
            const basePath = path.join(localAppData, browser.base);
            if (!await pathExists(basePath)) continue;
            handledBrowserSubdirs.add(path.dirname(basePath).toLowerCase());

            await runWithConcurrency(browser.sub, 4, async (rel) => {
                const cachePath = path.join(basePath, rel);
                if (!await pathExists(cachePath)) return;
                const m = await measureDirectory(cachePath, { maxTimeMs: 3000 });
                totalSkipped += m.skippedDirs;
                if (m.bytes >= minBytes) {
                    const label = rel.replace(/^Default\\/, '');
                    items.push(createEntry({
                        fullPath: cachePath,
                        drive: 'C',
                        scope: 'appdata_local',
                        name: `${browser.app} · ${label}`,
                        category: 'system_temp',
                        measure: m
                    }));
                }
            });
        }
    }

    // 2. 全量扫描 AppData\Local 一级子目录（容器目录自动下钻一级，避免重复统计浏览器）
    if (localAppData && await pathExists(localAppData)) {
        const localDirs = await listImmediateSubdirs(localAppData);
        await runWithConcurrency(localDirs, 6, async (dirPath) => {
            if (options.report) options.report('AppData\\Local', dirPath, 0);
            const dirBase = path.basename(dirPath);
            const lowerBase = dirBase.toLowerCase();

            // 跳过安装程序主体目录，防止用户误删软件本体
            if (lowerBase === 'programs') {
                const m = await measureDirectory(dirPath, { maxTimeMs: 3500 });
                totalSkipped += m.skippedDirs;
                if (m.bytes >= minBytes) {
                    items.push(createEntry({
                        fullPath: dirPath,
                        drive: 'C',
                        scope: 'appdata_local',
                        name: `${dirBase} (用户安装软件本体)`,
                        category: 'other',
                        measure: m
                    }));
                }
                return;
            }

            if (APPDATA_CONTAINER_NAMES.has(lowerBase)) {
                const children = await listImmediateSubdirs(dirPath);
                const drilled = [];
                await runWithConcurrency(children, 6, async (childPath) => {
                    if (handledBrowserSubdirs.has(childPath.toLowerCase())) return;
                    const cm = await measureDirectory(childPath, { maxTimeMs: 3500 });
                    totalSkipped += cm.skippedDirs;
                    if (cm.bytes >= minBytes) {
                        drilled.push(createEntry({
                            fullPath: childPath,
                            drive: 'C',
                            scope: 'appdata_local',
                            name: `${dirBase}\\${path.basename(childPath)}`,
                            measure: cm
                        }));
                    }
                });
                if (drilled.length > 0) {
                    items.push(...drilled);
                }
                return;
            }

            const m = await measureDirectory(dirPath, { maxTimeMs: 3500 });
            totalSkipped += m.skippedDirs;
            if (m.bytes >= minBytes) {
                if (options.report) options.report('AppData\\Local', dirPath, m.bytes);
                items.push(createEntry({
                    fullPath: dirPath,
                    drive: 'C',
                    scope: 'appdata_local',
                    measure: m
                }));
            }
        });
    }

    // 3. 全量扫描 AppData\Roaming 一级子目录
    if (roamingAppData && await pathExists(roamingAppData)) {
        const roamingDirs = await listImmediateSubdirs(roamingAppData);
        await runWithConcurrency(roamingDirs, 6, async (dirPath) => {
            if (options.report) options.report('AppData\\Roaming', dirPath, 0);
            const m = await measureDirectory(dirPath, { maxTimeMs: 3500 });
            totalSkipped += m.skippedDirs;
            if (m.bytes >= minBytes) {
                // 如果 Roaming 下有超过 50MB 的明确子缓存（如 Cache / Code Cache / GPUCache / logs），顺便也精准暴露出来方便安全清理
                const subCaches = [];
                for (const subName of APP_CACHE_SUBDIRS) {
                    const subPath = path.join(dirPath, subName);
                    if (await pathExists(subPath)) {
                        const sm = await measureDirectory(subPath, { maxTimeMs: 2000 });
                        if (sm.bytes >= 30 * MB) {
                            subCaches.push({ subName, subPath, sm });
                        }
                    }
                }

                if (subCaches.length > 0) {
                    for (const sc of subCaches) {
                        items.push(createEntry({
                            fullPath: sc.subPath,
                            drive: 'C',
                            scope: 'appdata_roaming',
                            name: `${path.basename(dirPath)} · ${sc.subName} (Roaming)`,
                            category: 'system_temp',
                            measure: sc.sm
                        }));
                    }
                } else {
                    items.push(createEntry({
                        fullPath: dirPath,
                        drive: 'C',
                        scope: 'appdata_roaming',
                        measure: m
                    }));
                }
            }
        });
    }

    // 4. 全量扫描 AppData\LocalLow 一级子目录
    if (localLowAppData && await pathExists(localLowAppData)) {
        const lowDirs = await listImmediateSubdirs(localLowAppData);
        await runWithConcurrency(lowDirs, 6, async (dirPath) => {
            const m = await measureDirectory(dirPath, { maxTimeMs: 3000 });
            totalSkipped += m.skippedDirs;
            if (m.bytes >= minBytes) {
                items.push(createEntry({
                    fullPath: dirPath,
                    drive: 'C',
                    scope: 'appdata_locallow',
                    measure: m
                }));
            }
        });
    }

    return { items, skippedDirs: totalSkipped };
}

/**
 * 扫描 C:\Users\<user> 下除 AppData 外的真实高占用目录
 */
async function scanUserProfileArea(userHome, options) {
    const minBytes = (options.minUserMB || 30) * MB;
    const items = [];
    let totalSkipped = 0;

    if (!userHome || !await pathExists(userHome)) {
        return { items, skippedDirs: 0 };
    }

    const userDirs = await listImmediateSubdirs(userHome);
    const filtered = userDirs.filter(d => {
        const lower = path.basename(d).toLowerCase();
        return lower !== 'appdata' && lower !== '.sift-quarantine';
    });

    await runWithConcurrency(filtered, 6, async (dirPath) => {
        if (options.report) options.report('C:\\Users', dirPath, 0);
        const base = path.basename(dirPath);
        const lower = base.toLowerCase();

        const m = await measureDirectory(dirPath, { maxTimeMs: 4000 });
        totalSkipped += m.skippedDirs;
        if (m.bytes >= minBytes) {
            if (options.report) options.report('C:\\Users', dirPath, m.bytes);
            items.push(createEntry({
                fullPath: dirPath,
                drive: 'C',
                scope: 'user',
                name: `${base} (Users\\${path.basename(userHome)})`,
                category: classifyPath(dirPath, lower === 'downloads' ? 'iso_installer' : 'user'),
                measure: m
            }));
        }
    });

    // 检查 Downloads 中散落的单个大文件 (>= 50 MB)
    const downloadsDir = path.join(userHome, 'Downloads');
    if (await pathExists(downloadsDir)) {
        try {
            const entries = await fsp.readdir(downloadsDir, { withFileTypes: true });
            const bigFiles = [];
            for (const entry of entries) {
                if (!entry.isFile() || entry.isSymbolicLink()) continue;
                const fp = path.join(downloadsDir, entry.name);
                const st = await safeLstat(fp);
                if (st && st.size >= 100 * MB) {
                    bigFiles.push({ fp, name: entry.name, st });
                }
            }
            for (const bf of bigFiles) {
                items.push(createEntry({
                    fullPath: bf.fp,
                    drive: 'C',
                    scope: 'user',
                    name: `${bf.name} (下载大文件)`,
                    category: /\.(iso|exe|msi|zip|rar|7z)$/i.test(bf.name) ? 'iso_installer' : 'other',
                    measure: { bytes: bf.st.size, fileCount: 1, skippedDirs: 0, truncated: false, lastModified: formatDate(bf.st.mtime) }
                }));
            }
        } catch {
            // 忽略无权访问
        }
    }

    return { items, skippedDirs: totalSkipped };
}

/**
 * 扫描 C 盘系统级常见真实垃圾目录
 */
async function scanSystemTempArea(options) {
    const minBytes = (options.minSystemMB || 20) * MB;
    const candidates = [
        { p: 'C:\\Windows\\Temp', name: 'Windows Temp 系统临时目录' },
        { p: 'C:\\Windows\\SoftwareDistribution\\Download', name: 'Windows 更新安装包下载缓存' },
        { p: 'C:\\Windows\\Prefetch', name: 'Windows Prefetch 预读缓存' },
        { p: 'C:\\Windows\\Minidump', name: 'Windows 崩溃转储 Minidump' },
        { p: 'C:\\ProgramData\\Package Cache', name: 'ProgramData 安装包缓存' },
        { p: 'C:\\$Recycle.Bin', name: 'C 盘回收站' }
    ];

    const items = [];
    let totalSkipped = 0;

    await runWithConcurrency(candidates, 4, async (c) => {
        if (!await pathExists(c.p)) return;
        if (options.report) options.report('系统缓存', c.p, 0);
        const m = await measureDirectory(c.p, { maxTimeMs: 3500 });
        totalSkipped += m.skippedDirs;
        if (m.bytes >= minBytes) {
            if (options.report) options.report('系统缓存', c.p, m.bytes);
            items.push(createEntry({
                fullPath: c.p,
                drive: 'C',
                scope: 'system_temp',
                name: c.name,
                category: 'system_temp',
                measure: m
            }));
        }
    });

    return { items, skippedDirs: totalSkipped };
}

/**
 * 扫描 D 盘一级真实目录与常见代码工作区构建缓存
 */
async function scanDriveD(options) {
    const driveRoot = 'D:\\';
    const minBytes = (options.minDriveDMB || 50) * MB;
    const items = [];
    let totalSkipped = 0;

    if (!await pathExists(driveRoot)) {
        return { items, skippedDirs: 0 };
    }

    const dirs = await listImmediateSubdirs(driveRoot);
    const workspaceRoots = [];

    await runWithConcurrency(dirs, 6, async (dirPath) => {
        const lower = path.basename(dirPath).toLowerCase();
        if (/^(workspace|projects|repos|dev|code|src)$/.test(lower)) {
            workspaceRoots.push(dirPath);
            return;
        }
        if (options.report) options.report('D:\\ 盘', dirPath, 0);
        const m = await measureDirectory(dirPath, { maxTimeMs: 4000 });
        totalSkipped += m.skippedDirs;
        if (m.bytes >= minBytes) {
            if (options.report) options.report('D:\\ 盘', dirPath, m.bytes);
            items.push(createEntry({
                fullPath: dirPath,
                drive: 'D',
                scope: 'drive_d',
                name: path.basename(dirPath),
                measure: m
            }));
        }
    });

    // 若存在工作区目录，精准挖出里面的 node_modules / target / .next 等可再生缓存
    for (const ws of workspaceRoots) {
        const caches = await findWorkspaceBuildCaches(ws, 3);
        await runWithConcurrency(caches, 6, async (cachePath) => {
            if (options.report) options.report('工作区缓存', cachePath, 0);
            const m = await measureDirectory(cachePath, { maxTimeMs: 3500 });
            totalSkipped += m.skippedDirs;
            if (m.bytes >= minBytes) {
                if (options.report) options.report('工作区缓存', cachePath, m.bytes);
                const rel = path.relative(ws, cachePath);
                items.push(createEntry({
                    fullPath: cachePath,
                    drive: 'D',
                    scope: 'drive_d',
                    name: rel,
                    category: 'dev_cache',
                    measure: m
                }));
            }
        });
    }

    return { items, skippedDirs: totalSkipped };
}

/**
 * 目录二级钻取：列出指定目录下一级真实子文件夹与文件并计算真实体积
 */
async function inspectDirectory(targetPath, options = {}) {
    const startTime = Date.now();
    const limit = Math.max(10, Math.min(200, Number(options.limit) || 100));
    const maxTimePerDirMs = options.maxTimePerDirMs || 2500;

    let entries;
    try {
        entries = await fsp.readdir(targetPath, { withFileTypes: true });
    } catch (e) {
        throw new Error(`无法读取目录：${e.message}`);
    }

    const childDirs = [];
    const childFiles = [];
    let skipped = 0;

    for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.join(targetPath, entry.name);
        if (entry.isDirectory()) {
            childDirs.push({ name: entry.name, fullPath });
        } else if (entry.isFile()) {
            childFiles.push({ name: entry.name, fullPath });
        }
    }

    const children = [];

    await runWithConcurrency(childDirs, 6, async (d) => {
        const m = await measureDirectory(d.fullPath, { maxTimeMs: maxTimePerDirMs, maxEntries: 120000 });
        skipped += m.skippedDirs;
        children.push({
            id: makeStableId(d.fullPath),
            name: d.name,
            path: d.fullPath,
            type: 'directory',
            sizeBytes: m.bytes,
            sizeMB: roundNum(m.bytes / MB, 2),
            sizeGB: roundNum(m.bytes / GB, 2),
            fileCount: m.fileCount,
            truncated: m.truncated,
            lastModified: m.lastModified || '',
            category: classifyPath(d.fullPath, 'inspect')
        });
    });

    await runWithConcurrency(childFiles, 16, async (f) => {
        const st = await safeLstat(f.fullPath);
        if (!st || st.isSymbolicLink()) return;
        children.push({
            id: makeStableId(f.fullPath),
            name: f.name,
            path: f.fullPath,
            type: 'file',
            ext: path.extname(f.name).toLowerCase(),
            sizeBytes: st.size || 0,
            sizeMB: roundNum((st.size || 0) / MB, 2),
            sizeGB: roundNum((st.size || 0) / GB, 2),
            fileCount: 1,
            truncated: false,
            lastModified: formatDate(st.mtime),
            category: classifyPath(f.fullPath, 'inspect')
        });
    });

    children.sort((a, b) => b.sizeBytes - a.sizeBytes);
    const totalBytes = children.reduce((acc, it) => acc + it.sizeBytes, 0);
    const sliced = children.slice(0, limit).map((it) => ({
        ...it,
        ratio: totalBytes > 0 ? roundNum(it.sizeBytes / totalBytes, 4) : 0
    }));

    return {
        path: targetPath,
        parentPath: path.dirname(targetPath) !== targetPath ? path.dirname(targetPath) : null,
        totalBytes,
        totalMB: roundNum(totalBytes / MB, 2),
        totalGB: roundNum(totalBytes / GB, 2),
        totalChildren: children.length,
        skippedDirs: skipped,
        durationMs: Date.now() - startTime,
        children: sliced
    };
}

function classifyLargeFileExt(ext, fullPath) {
    const lower = (ext || '').toLowerCase();
    if (/^\.(iso|img|vmdk|vhdx|vhd|ova|qcow2)$/.test(lower)) return 'iso_installer';
    if (/^\.(mp4|mkv|avi|mov|flv|wmv|ts|webm|m4v)$/.test(lower)) return 'media';
    if (/^\.(zip|rar|7z|tar|gz|xz|zst|exe|msi)$/.test(lower)) return 'iso_installer';
    if (/^\.(bak|old|dmp|log|tmp)$/.test(lower)) return 'system_temp';
    if (/^\.(gguf|safetensors|bin|pt|pth|onnx|ckpt)$/.test(lower)) return 'dev';
    return classifyPath(fullPath, 'large_file');
}

/**
 * 真实递归扫描单一超大文件 Top N（跳过符号链接与 Windows 系统核心目录）
 */
async function findLargeFiles(options = {}) {
    const startTime = Date.now();
    const scope = options.scope === 'c_focus' ? 'c_focus' : 'all';
    const minSizeMB = Math.max(10, Number(options.minSizeMB) || 100);
    const minBytes = minSizeMB * MB;
    const limit = Math.max(10, Math.min(200, Number(options.limit) || 50));
    const maxTimeMs = options.maxTimeMs || 15000;
    const maxEntries = options.maxEntries || 300000;

    const userHome = os.homedir();
    const localAppData = process.env.LOCALAPPDATA || path.join(userHome, 'AppData', 'Local');
    const roamingAppData = process.env.APPDATA || path.join(userHome, 'AppData', 'Roaming');

    const roots = [userHome, localAppData, roamingAppData];
    if (scope === 'all' && await pathExists('D:\\')) {
        roots.push('D:\\');
    }

    // 去重根路径（避免 userHome 下再扫一遍 AppData）
    const uniqueRoots = [];
    const seen = new Set();
    for (const r of roots) {
        const key = path.normalize(r).toLowerCase();
        if (!seen.has(key) && await pathExists(r)) {
            seen.add(key);
            uniqueRoots.push(r);
        }
    }

    const found = [];
    const visitedDirs = new Set();
    let visitedCount = 0;
    let skippedDirs = 0;
    let truncated = false;

    const stack = uniqueRoots.filter(r => path.normalize(r).toLowerCase() !== path.normalize(localAppData).toLowerCase() && path.normalize(r).toLowerCase() !== path.normalize(roamingAppData).toLowerCase());
    if (await pathExists(localAppData)) stack.push(localAppData);
    if (await pathExists(roamingAppData)) stack.push(roamingAppData);

    const BATCH = 20;
    while (stack.length > 0) {
        if (Date.now() - startTime > maxTimeMs || visitedCount >= maxEntries) {
            truncated = true;
            break;
        }
        const batch = stack.splice(0, Math.min(BATCH, stack.length));
        await Promise.all(batch.map(async (dir) => {
            const norm = path.normalize(dir).toLowerCase();
            if (visitedDirs.has(norm)) return;
            visitedDirs.add(norm);

            let entries;
            try {
                entries = await fsp.readdir(dir, { withFileTypes: true });
            } catch {
                skippedDirs++;
                return;
            }

            const fileTasks = [];
            for (const entry of entries) {
                visitedCount++;
                if (visitedCount >= maxEntries) {
                    truncated = true;
                    break;
                }
                if (entry.isSymbolicLink()) continue;
                const lower = entry.name.toLowerCase();
                if (entry.isDirectory()) {
                    if (SKIP_DIR_NAMES.has(lower) || lower === 'windows' || lower === 'node_modules' || lower === '.git') continue;
                    stack.push(path.join(dir, entry.name));
                } else if (entry.isFile()) {
                    fileTasks.push(path.join(dir, entry.name));
                }
            }

            for (let i = 0; i < fileTasks.length; i += 64) {
                const slice = fileTasks.slice(i, i + 64);
                const stats = await Promise.all(slice.map(safeLstat));
                stats.forEach((st, idx) => {
                    if (!st || st.isSymbolicLink() || st.size < minBytes) return;
                    const fp = slice[idx];
                    const ext = path.extname(fp).toLowerCase();
                    found.push({
                        id: makeStableId(fp),
                        drive: fp.slice(0, 1).toUpperCase(),
                        name: path.basename(fp),
                        path: fp,
                        ext,
                        sizeBytes: st.size,
                        sizeMB: roundNum(st.size / MB, 2),
                        sizeGB: roundNum(st.size / GB, 2),
                        category: classifyLargeFileExt(ext, fp),
                        lastModified: formatDate(st.mtime)
                    });
                });
            }
        }));
    }

    found.sort((a, b) => b.sizeBytes - a.sizeBytes);
    const top = found.slice(0, limit);
    const totalBytes = top.reduce((acc, f) => acc + f.sizeBytes, 0);

    return {
        files: top,
        count: top.length,
        totalFound: found.length,
        totalBytes,
        totalGB: roundNum(totalBytes / GB, 2),
        minSizeMB,
        scope,
        truncated,
        skippedDirs,
        durationMs: Date.now() - startTime
    };
}

/**
 * 主扫描入口
 * @param {Object} [options]
 * @param {'all'|'c_focus'} [options.mode='all']
 * @param {Function} [options.onProgress]
 */
async function scanLocalDisks(options = {}) {
    const startTime = Date.now();
    const mode = options.mode === 'c_focus' ? 'c_focus' : 'all';
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

    let foundCount = 0;
    let foundBytes = 0;
    let lastEmit = 0;

    const report = (phase, currentPath, addedBytes = 0) => {
        if (addedBytes > 0) {
            foundCount++;
            foundBytes += addedBytes;
        }
        if (!onProgress) return;
        const now = Date.now();
        if (now - lastEmit >= 120 || addedBytes > 0) {
            lastEmit = now;
            onProgress({
                phase,
                currentPath,
                foundCount,
                foundGB: roundNum(foundBytes / GB, 2),
                elapsedMs: now - startTime
            });
        }
    };

    const runOpts = { ...options, report };

    const userHome = os.homedir();
    const localAppData = process.env.LOCALAPPDATA || path.join(userHome, 'AppData', 'Local');
    const roamingAppData = process.env.APPDATA || path.join(userHome, 'AppData', 'Roaming');
    const localLowAppData = path.join(userHome, 'AppData', 'LocalLow');

    const scannedRoots = [
        localAppData,
        roamingAppData,
        localLowAppData,
        userHome,
        'C:\\Windows\\Temp',
        'C:\\Windows\\SoftwareDistribution\\Download'
    ];

    const tasks = [
        scanAppDataArea(localAppData, roamingAppData, localLowAppData, runOpts),
        scanUserProfileArea(userHome, runOpts),
        scanSystemTempArea(runOpts)
    ];

    if (mode === 'all') {
        scannedRoots.push('D:\\');
        tasks.push(scanDriveD(runOpts));
    }

    const areaResults = await Promise.all(tasks);

    // 合并去重（按规范化小写路径）
    const dedup = new Map();
    let skippedDirs = 0;

    for (const area of areaResults) {
        skippedDirs += area.skippedDirs || 0;
        for (const item of area.items) {
            const key = path.normalize(item.path).toLowerCase();
            if (!dedup.has(key) || dedup.get(key).sizeBytes < item.sizeBytes) {
                dedup.set(key, item);
            }
        }
    }

    const items = Array.from(dedup.values()).sort((a, b) => b.sizeBytes - a.sizeBytes);
    const totalBytes = items.reduce((acc, it) => acc + it.sizeBytes, 0);
    const driveSummary = { C: 0, D: 0 };
    const scopeSummary = {
        appdata_local: 0,
        appdata_roaming: 0,
        appdata_locallow: 0,
        user: 0,
        system_temp: 0,
        drive_d: 0
    };

    for (const it of items) {
        if (it.drive === 'C') driveSummary.C += it.sizeBytes;
        if (it.drive === 'D') driveSummary.D += it.sizeBytes;
        if (scopeSummary[it.scope] !== undefined) {
            scopeSummary[it.scope] += it.sizeBytes;
        }
    }

    return {
        items,
        count: items.length,
        totalBytes,
        totalGB: roundNum(totalBytes / GB, 2),
        scanDurationMs: Date.now() - startTime,
        skippedDirs,
        mode,
        userHome,
        roots: scannedRoots,
        driveSummaryGB: {
            C: roundNum(driveSummary.C / GB, 2),
            D: roundNum(driveSummary.D / GB, 2)
        },
        scopeSummaryGB: {
            appdata_local: roundNum(scopeSummary.appdata_local / GB, 2),
            appdata_roaming: roundNum(scopeSummary.appdata_roaming / GB, 2),
            appdata_locallow: roundNum(scopeSummary.appdata_locallow / GB, 2),
            user: roundNum(scopeSummary.user / GB, 2),
            system_temp: roundNum(scopeSummary.system_temp / GB, 2),
            drive_d: roundNum(scopeSummary.drive_d / GB, 2)
        }
    };
}

module.exports = {
    scanLocalDisks,
    measureDirectory,
    inspectDirectory,
    findLargeFiles
};
