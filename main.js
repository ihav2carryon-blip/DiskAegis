const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

let mainWindow;
let serverProcess;
const PORT = 3928;
const APP_ICON_PATH = path.join(
    __dirname,
    'public',
    'images',
    process.platform === 'win32' ? 'sift.ico' : 'sift-icon.png'
);

if (process.platform === 'win32') {
    app.setAppUserModelId('com.sift.storage');
}

const TITLEBAR_THEME = {
    light: { color: '#f5f5f7', symbolColor: '#1d1d1f', bg: '#f5f5f7' },
    dark: { color: '#141416', symbolColor: '#f5f5f7', bg: '#141416' }
};

function applyWindowTheme(theme) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const palette = theme === 'light' ? TITLEBAR_THEME.light : TITLEBAR_THEME.dark;
    mainWindow.setBackgroundColor(palette.bg);
    if (typeof mainWindow.setTitleBarOverlay === 'function') {
        mainWindow.setTitleBarOverlay({
            color: palette.color,
            symbolColor: palette.symbolColor,
            height: 36
        });
    }
}

ipcMain.on('sift:set-theme', (_event, theme) => {
    applyWindowTheme(theme);
});

function waitForServer(url, timeoutMs = 10000) {
    const start = Date.now();
    return new Promise((resolve, reject) => {
        const check = () => {
            const req = http.get(url, (res) => {
                res.resume();
                resolve();
            });
            req.on('error', () => {
                if (Date.now() - start >= timeoutMs) {
                    reject(new Error(`Server did not respond within ${timeoutMs}ms`));
                } else {
                    setTimeout(check, 150);
                }
            });
            req.setTimeout(500, () => req.destroy());
        };
        check();
    });
}

function startServer() {
    // 启动本地后台服务（隐藏 Windows 控制台窗口，避免弹出空的 node.exe 黑框）
    serverProcess = spawn('node', [path.join(__dirname, 'server.js')], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
    });
    if (serverProcess.stdout) {
        serverProcess.stdout.on('data', (chunk) => process.stdout.write(chunk));
    }
    if (serverProcess.stderr) {
        serverProcess.stderr.on('data', (chunk) => process.stderr.write(chunk));
    }
    serverProcess.on('error', (err) => {
        console.error('Failed to start backend server:', err);
    });
    serverProcess.on('exit', (code) => {
        if (code !== null && code !== 0) {
            console.error(`Backend server exited with code ${code}`);
        }
    });
    return waitForServer(`http://localhost:${PORT}`);
}

async function createWindow() {
    try {
        await startServer();
    } catch (err) {
        console.error('Server startup error:', err.message);
    }

    const appIcon = fs.existsSync(APP_ICON_PATH)
        ? nativeImage.createFromPath(APP_ICON_PATH)
        : undefined;

    mainWindow = new BrowserWindow({
        width: 1320,
        height: 860,
        minWidth: 1080,
        minHeight: 700,
        title: "Sift · Storage & Memory",
        icon: APP_ICON_PATH,
        backgroundColor: '#141416',
        autoHideMenuBar: true,
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: '#141416',
            symbolColor: '#f5f5f7',
            height: 36
        },
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    if (appIcon && !appIcon.isEmpty()) {
        mainWindow.setIcon(appIcon);
    }

    mainWindow.loadURL(`http://localhost:${PORT}`);

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
    if (serverProcess) {
        serverProcess.kill();
    }
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});
