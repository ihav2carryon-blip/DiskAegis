// ==========================================================================
// Sift - Safe Cleaner with Quarantine Manifest, Windows Recycle Bin & Restore
// ==========================================================================

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { exec } = require('child_process');
const { ensureDataDir, HISTORY_FILE, validateCleanPath, normalizeWinPath } = require('./safety');
const { measureDirectory } = require('./scanner');

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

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

function readHistory() {
    ensureDataDir();
    try {
        if (!fs.existsSync(HISTORY_FILE)) return [];
        const raw = fs.readFileSync(HISTORY_FILE, 'utf8').trim();
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeHistory(entries) {
    ensureDataDir();
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(entries, null, 2), 'utf8');
}

function getQuarantineRootForPath(targetPath) {
    const drive = targetPath.slice(0, 1).toUpperCase();
    if (drive === 'C') {
        return path.join(os.homedir(), '.sift-quarantine');
    }
    return `${drive}:\\.sift-quarantine`;
}

function makeOperationId() {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    return `op_${ts}_${crypto.randomBytes(3).toString('hex')}`;
}

function roundNum(n, d = 2) {
    const f = 10 ** d;
    return Math.round(n * f) / f;
}

async function moveEntry(src, dest) {
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    try {
        await fsp.rename(src, dest);
        return;
    } catch (err) {
        // 跨卷或临时锁回退到 cp + rm
        if (err.code === 'EXDEV') {
            await fsp.cp(src, dest, { recursive: true, force: true, preserveTimestamps: true });
            await fsp.rm(src, { recursive: true, force: true });
            return;
        }
        throw err;
    }
}

async function moveToWindowsRecycleBin(targetPath) {
    const escaped = targetPath.replace(/'/g, "''");
    const ps = `
        $ErrorActionPreference = 'Stop'
        Add-Type -AssemblyName Microsoft.VisualBasic
        if (Test-Path -LiteralPath '${escaped}' -PathType Container) {
            [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory('${escaped}', 'OnlyErrorDialogs', 'SendToRecycleBin')
            Write-Output 'RECYCLED_DIR'
        } elseif (Test-Path -LiteralPath '${escaped}' -PathType Leaf) {
            [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('${escaped}', 'OnlyErrorDialogs', 'SendToRecycleBin')
            Write-Output 'RECYCLED_FILE'
        } else {
            Write-Output 'NOT_FOUND'
        }
    `;
    const out = await runPowershellSilent(ps);
    if (out.includes('NOT_FOUND')) {
        throw new Error('路径不存在或已被移除');
    }
}

async function permanentRemove(targetPath) {
    try {
        await fsp.rm(targetPath, { recursive: true, force: true });
        return;
    } catch {
        const escaped = targetPath.replace(/'/g, "''");
        const ps = `
            $ErrorActionPreference = 'Stop'
            if (Test-Path -LiteralPath '${escaped}') {
                Remove-Item -LiteralPath '${escaped}' -Recurse -Force
            }
        `;
        await runPowershellSilent(ps);
    }
}

/**
 * 执行安全清理操作
 * @param {string[]} paths
 * @param {'quarantine'|'recycle'|'permanent'} [mode='quarantine']
 * @param {Object} [options]
 * @param {string} [options.quarantineRoot]
 */
async function executeCleanup(paths, mode = 'recycle', options = {}) {
    const validMode = ['quarantine', 'recycle', 'permanent'].includes(mode) ? mode : 'recycle';
    const opId = makeOperationId();
    const nowIso = new Date().toISOString();
    const history = readHistory();
    const log = [];
    const newEntries = [];

    let successCount = 0;
    let failCount = 0;
    let totalBytes = 0;

    for (const rawPath of paths) {
        const check = validateCleanPath(rawPath);
        if (!check.ok) {
            log.push({ path: rawPath, status: 'SKIPPED', message: check.reason });
            failCount++;
            continue;
        }

        const targetPath = check.normalized;
        if (!fs.existsSync(targetPath)) {
            log.push({ path: targetPath, status: 'SKIPPED', message: '路径不存在' });
            failCount++;
            continue;
        }

        let stat;
        try {
            stat = await fsp.lstat(targetPath);
        } catch (e) {
            log.push({ path: targetPath, status: 'FAILED', message: e.message });
            failCount++;
            continue;
        }

        // 真实测量体积用于 Manifest
        let bytes = 0;
        let isDir = stat.isDirectory();
        if (isDir) {
            const m = await measureDirectory(targetPath, { maxTimeMs: 3000 });
            bytes = m.bytes;
        } else {
            bytes = stat.size || 0;
        }

        const entryId = `${opId}_${crypto.randomBytes(3).toString('hex')}`;

        try {
            if (validMode === 'quarantine') {
                const qRoot = (options && options.quarantineRoot) ? options.quarantineRoot : getQuarantineRootForPath(targetPath);
                const safeBase = path.basename(targetPath);
                const backupPath = path.join(qRoot, opId, `${entryId}_${safeBase}`);
                await moveEntry(targetPath, backupPath);

                const record = {
                    id: entryId,
                    operationId: opId,
                    timestamp: nowIso,
                    mode: 'quarantine',
                    sourcePath: targetPath,
                    backupPath,
                    isDirectory: isDir,
                    sizeBytes: bytes,
                    sizeMB: roundNum(bytes / MB, 2),
                    sizeGB: roundNum(bytes / GB, 2),
                    status: 'moved'
                };
                newEntries.push(record);
                log.push({ path: targetPath, status: 'SUCCESS', message: '已移入隔离区，可随时还原', id: entryId });
            } else if (validMode === 'recycle') {
                await moveToWindowsRecycleBin(targetPath);
                const record = {
                    id: entryId,
                    operationId: opId,
                    timestamp: nowIso,
                    mode: 'recycle',
                    sourcePath: targetPath,
                    backupPath: null,
                    isDirectory: isDir,
                    sizeBytes: bytes,
                    sizeMB: roundNum(bytes / MB, 2),
                    sizeGB: roundNum(bytes / GB, 2),
                    status: 'recycled'
                };
                newEntries.push(record);
                log.push({ path: targetPath, status: 'SUCCESS', message: '已移入 Windows 回收站', id: entryId });
            } else {
                await permanentRemove(targetPath);
                const record = {
                    id: entryId,
                    operationId: opId,
                    timestamp: nowIso,
                    mode: 'permanent',
                    sourcePath: targetPath,
                    backupPath: null,
                    isDirectory: isDir,
                    sizeBytes: bytes,
                    sizeMB: roundNum(bytes / MB, 2),
                    sizeGB: roundNum(bytes / GB, 2),
                    status: 'deleted'
                };
                newEntries.push(record);
                log.push({ path: targetPath, status: 'SUCCESS', message: '已永久删除', id: entryId });
            }

            totalBytes += bytes;
            successCount++;
        } catch (e) {
            log.push({ path: targetPath, status: 'FAILED', message: e.message });
            failCount++;
        }
    }

    if (newEntries.length > 0) {
        const merged = [...newEntries, ...history].slice(0, 500);
        writeHistory(merged);
    }

    const modeLabel = validMode === 'quarantine' ? '移入隔离区（可还原）' : validMode === 'recycle' ? '移入回收站' : '永久删除';
    return {
        operationId: opId,
        mode: validMode,
        summary: `${modeLabel}完成：成功 ${successCount} 项，失败/跳过 ${failCount} 项（约 ${roundNum(totalBytes / GB, 2)} GB）`,
        successCount,
        failCount,
        totalBytes,
        totalGB: roundNum(totalBytes / GB, 2),
        log,
        entries: newEntries
    };
}

/**
 * 读取清理历史与隔离区统计
 */
function getHistory() {
    const entries = readHistory();
    let quarantineBytes = 0;
    let quarantineCount = 0;

    const enriched = entries.map((it) => {
        let backupExists = false;
        if (it.mode === 'quarantine' && it.status === 'moved' && it.backupPath) {
            backupExists = fs.existsSync(it.backupPath);
            if (backupExists) {
                quarantineBytes += Number(it.sizeBytes) || 0;
                quarantineCount++;
            }
        }
        return { ...it, backupExists };
    });

    return {
        entries: enriched,
        count: enriched.length,
        quarantineCount,
        quarantineBytes,
        quarantineGB: roundNum(quarantineBytes / GB, 2)
    };
}

/**
 * 从隔离区一键还原指定条目
 */
async function restoreEntries(ids) {
    const targetIds = new Set(Array.isArray(ids) ? ids : []);
    const history = readHistory();
    const results = [];
    let restoredCount = 0;
    let failCount = 0;

    for (const item of history) {
        if (!targetIds.has(item.id)) continue;
        if (item.mode !== 'quarantine' || item.status !== 'moved' || !item.backupPath) {
            results.push({ id: item.id, sourcePath: item.sourcePath, status: 'SKIPPED', message: '该记录不在可还原的隔离区中' });
            failCount++;
            continue;
        }
        if (!fs.existsSync(item.backupPath)) {
            item.status = 'missing';
            results.push({ id: item.id, sourcePath: item.sourcePath, status: 'FAILED', message: '隔离区备份文件已不存在' });
            failCount++;
            continue;
        }

        let restoreTarget = normalizeWinPath(item.sourcePath);
        if (fs.existsSync(restoreTarget)) {
            const ext = path.extname(restoreTarget);
            const base = path.basename(restoreTarget, ext);
            restoreTarget = path.join(path.dirname(restoreTarget), `${base}_restored_${Date.now()}${ext}`);
        }

        try {
            await moveEntry(item.backupPath, restoreTarget);
            item.status = 'restored';
            item.restoredAt = new Date().toISOString();
            item.restoredPath = restoreTarget;
            // 若父 opId 隔离目录空了顺手清理
            try {
                const parent = path.dirname(item.backupPath);
                const left = await fsp.readdir(parent);
                if (left.length === 0) await fsp.rmdir(parent);
            } catch {}
            results.push({ id: item.id, sourcePath: item.sourcePath, restoredPath: restoreTarget, status: 'SUCCESS', message: `已还原至 ${restoreTarget}` });
            restoredCount++;
        } catch (e) {
            results.push({ id: item.id, sourcePath: item.sourcePath, status: 'FAILED', message: e.message });
            failCount++;
        }
    }

    writeHistory(history);
    return {
        restoredCount,
        failCount,
        results,
        summary: `还原完成：成功 ${restoredCount} 项，失败/跳过 ${failCount} 项`
    };
}

/**
 * 彻底清空指定隔离项或全部隔离区，真正释放磁盘空间
 */
async function purgeQuarantine(ids = null) {
    const history = readHistory();
    const filterAll = !Array.isArray(ids) || ids.length === 0;
    const idSet = filterAll ? null : new Set(ids);

    let purgedCount = 0;
    let purgedBytes = 0;
    let failCount = 0;
    const results = [];

    for (const item of history) {
        if (item.mode !== 'quarantine' || item.status !== 'moved' || !item.backupPath) continue;
        if (!filterAll && !idSet.has(item.id)) continue;

        try {
            if (fs.existsSync(item.backupPath)) {
                await permanentRemove(item.backupPath);
                try {
                    const parent = path.dirname(item.backupPath);
                    const left = await fsp.readdir(parent);
                    if (left.length === 0) await fsp.rmdir(parent);
                } catch {}
            }
            item.status = 'purged';
            item.purgedAt = new Date().toISOString();
            purgedCount++;
            purgedBytes += Number(item.sizeBytes) || 0;
            results.push({ id: item.id, sourcePath: item.sourcePath, status: 'SUCCESS', message: '已彻底清空' });
        } catch (e) {
            failCount++;
            results.push({ id: item.id, sourcePath: item.sourcePath, status: 'FAILED', message: e.message });
        }
    }

    writeHistory(history);
    return {
        purgedCount,
        failCount,
        purgedBytes,
        purgedGB: roundNum(purgedBytes / GB, 2),
        results,
        summary: `已彻底清空 ${purgedCount} 项隔离内容，释放约 ${roundNum(purgedBytes / GB, 2)} GB`
    };
}

module.exports = {
    executeCleanup,
    getHistory,
    restoreEntries,
    purgeQuarantine,
    getQuarantineRootForPath
};
