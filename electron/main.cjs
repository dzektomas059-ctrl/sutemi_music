const { app, BrowserWindow, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { pathToFileURL } = require('url');

let mainWindow = null;

if (process.platform === 'win32') {
  app.setAppUserModelId('com.sutemi.music');
}

function resolveAppIconPath() {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, 'build', iconFile),
        path.join(__dirname, '..', 'build', iconFile),
        path.join(process.resourcesPath, 'dist', 'icon.png'),
      ]
    : [
        path.join(__dirname, '..', 'build', iconFile),
        path.join(__dirname, '..', 'public', 'icon.png'),
      ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function tryBindPort(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => {
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

async function findFreePort(startPort = 45731, endPort = 45750) {
  for (let port = startPort; port <= endPort; port += 1) {
    try {
      return await tryBindPort(port);
    } catch (err) {
      if (err && err.code === 'EADDRINUSE') {
        continue;
      }
      throw err;
    }
  }
  throw new Error(`No free port available in range ${startPort}-${endPort}`);
}

async function waitForServer(port, timeoutMs = 15000) {
  const start = Date.now();
  const url = `http://127.0.0.1:${port}/api/sources/status`;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function startBackendAndOpenWindow() {
  const port = await findFreePort();
  const distDir = app.isPackaged
    ? path.join(process.resourcesPath, 'dist')
    : path.join(__dirname, '..', 'dist');
  const dataDir = path.join(app.getPath('userData'), 'data');

  process.env.NODE_ENV = 'production';
  process.env.PORT = String(port);
  process.env.APP_HOST = '127.0.0.1';
  process.env.APP_DATA_DIR = dataDir;
  process.env.APP_DIST_DIR = distDir;

  const serverBundlePath = path.join(__dirname, '..', 'dist-electron', 'server.mjs');
  await import(pathToFileURL(serverBundlePath).href);
  await waitForServer(port);

  const localOrigin = `http://127.0.0.1:${port}`;
  const iconPath = resolveAppIconPath();

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Sutemi Музыка',
    icon: iconPath,
    backgroundColor: '#000000',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#000000',
      symbolColor: '#ffffff',
      height: 36,
    },
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (iconPath) {
    try {
      mainWindow.setIcon(iconPath);
    } catch {
      // ignore if platform does not support runtime setIcon
    }
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      shell.openExternal(url).catch(() => undefined);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(localOrigin)) {
      event.preventDefault();
      if (isAllowedExternalUrl(url)) {
        shell.openExternal(url).catch(() => undefined);
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(localOrigin);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    startBackendAndOpenWindow().catch((err) => {
      console.error('Failed to start Sutemi Music desktop app:', err);
      app.quit();
    });
  });

  app.on('before-quit', () => {
    try {
      globalThis.__sutemiCleanupProcesses?.();
    } catch {
      // ignore cleanup error on quit
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      startBackendAndOpenWindow().catch(() => app.quit());
    }
  });
}
