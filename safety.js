// ==========================================================================
// Sift - Path Safety Guard & Data Directory Utilities
// ==========================================================================

const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_DIR = path.join(__dirname, 'data');
const HISTORY_FILE = path.join(DATA_DIR, 'cleanup_history.json');

function ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    return DATA_DIR;
}

function normalizeWinPath(inputPath) {
    if (!inputPath || typeof inputPath !== 'string') return '';
    const trimmed = inputPath.trim().replace(/\//g, '\\');
    if (!trimmed) return '';
    try {
        return path.win32.resolve(trimmed);
    } catch {
        return trimmed;
    }
}

function isLocalDrivePath(normalized) {
    return /^[a-zA-Z]:\\/.test(normalized);
}

/**
 * 不可删除的核心系统根目录集合（小写，无尾斜杠）
 */
function getProtectedExactPaths() {
    const userHome = normalizeWinPath(os.homedir()).toLowerCase().replace(/\\+$/, '');
    const sysRoot = normalizeWinPath(process.env.SystemRoot || 'C:\\Windows').toLowerCase().replace(/\\+$/, '');
    const localAppData = normalizeWinPath(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')).toLowerCase().replace(/\\+$/, '');
    const roamingAppData = normalizeWinPath(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')).toLowerCase().replace(/\\+$/, '');
    const appDataRoot = normalizeWinPath(path.join(os.homedir(), 'AppData')).toLowerCase().replace(/\\+$/, '');

    return new Set([
        'c:',
        'd:',
        'e:',
        'f:',
        'c:\\users',
        'c:\\program files',
        'c:\\program files (x86)',
        'c:\\programdata',
        sysRoot,
        userHome,
        appDataRoot,
        localAppData,
        roamingAppData,
        path.win32.join(appDataRoot, 'locallow')
    ]);
}

/**
 * 禁止清理的系统路径前缀（小写）
 */
function getBlockedCleanPrefixes() {
    const sysRoot = normalizeWinPath(process.env.SystemRoot || 'C:\\Windows').toLowerCase().replace(/\\+$/, '');
    return [
        `${sysRoot}\\system32`,
        `${sysRoot}\\syswow64`,
        `${sysRoot}\\winsxs`,
        `${sysRoot}\\servicing`,
        `${sysRoot}\\boot`,
        `${sysRoot}\\fonts`,
        `${sysRoot}\\installer`
    ];
}

/**
 * 判断路径是否允许用于只读检查 / 目录钻取
 */
function validateInspectPath(inputPath) {
    const normalized = normalizeWinPath(inputPath);
    if (!normalized || !isLocalDrivePath(normalized)) {
        return { ok: false, normalized, reason: '仅支持访问本地磁盘绝对路径（如 C:\\... 或 D:\\...）' };
    }
    if (normalized.includes('\0')) {
        return { ok: false, normalized, reason: '路径包含非法空字符' };
    }
    try {
        if (!fs.existsSync(normalized)) {
            return { ok: false, normalized, reason: '路径不存在' };
        }
        const stat = fs.lstatSync(normalized);
        if (stat.isSymbolicLink()) {
            return { ok: false, normalized, reason: '跳过符号链接 / Junction 重解析点' };
        }
        return { ok: true, normalized, stat };
    } catch (e) {
        return { ok: false, normalized, reason: `无法访问路径：${e.message}` };
    }
}

/**
 * 判断路径是否允许执行清理/隔离操作
 */
function validateCleanPath(inputPath) {
    const normalized = normalizeWinPath(inputPath);
    if (!normalized || !isLocalDrivePath(normalized)) {
        return { ok: false, normalized, reason: '无效的本地磁盘路径' };
    }
    if (normalized.length <= 3) {
        return { ok: false, normalized, reason: '禁止操作磁盘根目录' };
    }

    const lowerNoSlash = normalized.toLowerCase().replace(/\\+$/, '');
    const protectedSet = getProtectedExactPaths();
    if (protectedSet.has(lowerNoSlash)) {
        return { ok: false, normalized, reason: '属于系统或用户核心根目录，已安全拦截' };
    }

    const blockedPrefixes = getBlockedCleanPrefixes();
    for (const prefix of blockedPrefixes) {
        if (lowerNoSlash === prefix || lowerNoSlash.startsWith(`${prefix}\\`)) {
            return { ok: false, normalized, reason: '属于 Windows 系统核心受保护目录，已安全拦截' };
        }
    }

    try {
        if (fs.existsSync(normalized)) {
            const stat = fs.lstatSync(normalized);
            if (stat.isSymbolicLink()) {
                return { ok: false, normalized, reason: '禁止直接删除符号链接 / Junction' };
            }
        }
    } catch (e) {
        return { ok: false, normalized, reason: `无法校验目标属性：${e.message}` };
    }

    return { ok: true, normalized };
}

/**
 * 评估路径的静态安全风险等级（仅用于真实风险提示，不代替 AI 裁决）
 */
function assessPathRisk(inputPath) {
    const lower = normalizeWinPath(inputPath).toLowerCase();
    if (/\\temp(\\|$)|\\cache(\\|$)|\\code cache(\\|$)|\\gpucache(\\|$)|\\dxcache(\\|$)|\\glcache(\\|$)|\\crashdumps(\\|$)|\\softwaredistribution\\download|\\prefetch(\\|$)|\\logs(\\|$)/.test(lower)) {
        return { risk: 'LOW', note: '临时或缓存目录，清理后通常可自动重建' };
    }
    if (/node_modules|target(\\|$)|\.next(\\|$)|__pycache__|pip\\cache|npm-cache|pnpm|yarn\\cache/.test(lower)) {
        return { risk: 'LOW', note: '开发构建产物或包缓存，可通过构建/安装命令重建' };
    }
    if (/appdata\\roaming|appdata\\local\\packages|onedrive|documents|desktop|\.ssh|\.gnupg/.test(lower)) {
        return { risk: 'HIGH', note: '可能包含应用配置、登录态或个人资料，请仔细核对后再操作' };
    }
    return { risk: 'MEDIUM', note: '请核对路径内容确认无重要资料后再清理' };
}

module.exports = {
    DATA_DIR,
    HISTORY_FILE,
    ensureDataDir,
    normalizeWinPath,
    isLocalDrivePath,
    validateInspectPath,
    validateCleanPath,
    assessPathRisk
};
