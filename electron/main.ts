import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { loadEnvFromDirs, startServer } from '../server.ts';
import type { StartedServer } from '../server.ts';
import { sanitizeCandidateApiKey } from '../src/server/brickAiHandler.ts';

app.setName("Brick'kitchen");

const initialShellGeminiKey = sanitizeCandidateApiKey(process.env.GEMINI_API_KEY);
let mainWindow: BrowserWindow | null = null;
let startedServer: StartedServer | null = null;
let currentAppOrigin = '';
let currentLang: 'tr' | 'en' = 'tr';

function collectEnvDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    dirs.push(process.env.PORTABLE_EXECUTABLE_DIR);
  }
  if (process.env.APPIMAGE) {
    dirs.push(path.dirname(process.env.APPIMAGE));
  }
  dirs.push(app.getPath('userData'));
  dirs.push(path.dirname(app.getPath('exe')));
  dirs.push(process.cwd());
  return dirs;
}

function resolveWritableConfigDir(): string {
  const candidates: string[] = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) candidates.push(process.env.PORTABLE_EXECUTABLE_DIR);
  if (process.env.APPIMAGE) candidates.push(path.dirname(process.env.APPIMAGE));
  candidates.push(app.getPath('userData'));

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // try next writable fallback (e.g. AppImage mounted in read-only directory)
    }
  }
  return app.getPath('userData');
}

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    path.join(app.getAppPath(), 'electron', 'icons', 'icon.png'),
    path.join(process.resourcesPath, 'icon.png'),
    path.join(__dirname, '..', 'electron', 'icons', 'icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function buildKeyFileTemplate(keyValue = ''): string {
  return [
    "# Brick'kitchen — AI Mode Config / Yapay Zeka Yapılandırma Dosyası",
    '# 1. Get your free Gemini API key at https://aistudio.google.com/apikey',
    '# 2. Paste it after "=" below and save this file.',
    '',
    `GEMINI_API_KEY=${keyValue}`,
    '',
  ].join('\n');
}

function getKeyFilePath(): string {
  return path.join(resolveWritableConfigDir(), 'gemini-key.txt');
}

function ensureAndOpenAiConfigFile(): string {
  const keyFilePath = getKeyFilePath();
  if (!fs.existsSync(keyFilePath)) {
    fs.writeFileSync(keyFilePath, buildKeyFileTemplate(), { encoding: 'utf8', mode: 0o600 });
  }
  void shell.openPath(keyFilePath);
  return keyFilePath;
}

function readSavedFileKey(): { key: string | null; filePath: string } {
  for (const dir of collectEnvDirs()) {
    const filePath = path.join(dir, 'gemini-key.txt');
    if (!fs.existsSync(filePath)) continue;
    try {
      const lines = fs
        .readFileSync(filePath, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#'));
      for (const line of lines) {
        const kvMatch = line.match(/^GEMINI_API_KEY\s*=\s*(.+)$/i);
        const candidate = sanitizeCandidateApiKey(kvMatch ? kvMatch[1] : line);
        if (candidate) {
          return { key: candidate, filePath };
        }
      }
    } catch {
      // ignore unreadable file
    }
  }
  return { key: null, filePath: getKeyFilePath() };
}

function maskApiKey(key: string | null): string | null {
  if (!key) return null;
  if (key.length <= 8) return '••••';
  return `••••${key.slice(-4)}`;
}

function reloadDesktopAiEnv(): boolean {
  if (initialShellGeminiKey) {
    process.env.GEMINI_API_KEY = initialShellGeminiKey;
  } else {
    delete process.env.GEMINI_API_KEY;
  }
  loadEnvFromDirs(collectEnvDirs(), true);
  return Boolean(sanitizeCandidateApiKey(process.env.GEMINI_API_KEY));
}

function getDesktopAiStatus(): {
  aiConfigured: boolean;
  fileKeySaved: boolean;
  maskedKey: string | null;
  keySource: 'file' | 'env' | 'none';
  configPath: string;
} {
  const saved = readSavedFileKey();
  const activeKey = sanitizeCandidateApiKey(process.env.GEMINI_API_KEY);
  const keySource: 'file' | 'env' | 'none' = saved.key
    ? 'file'
    : activeKey
      ? 'env'
      : 'none';
  return {
    aiConfigured: Boolean(activeKey),
    fileKeySaved: Boolean(saved.key),
    maskedKey: maskApiKey(activeKey),
    keySource,
    configPath: saved.filePath,
  };
}

function saveDesktopAiKey(rawKey: string): { ok: boolean; error?: string } {
  const cleaned = sanitizeCandidateApiKey(rawKey);
  if (!cleaned) {
    return {
      ok: false,
      error:
        currentLang === 'en'
          ? 'Please enter a valid Gemini API key (at least 16 characters, no spaces).'
          : 'Lütfen geçerli bir Gemini API anahtarı girin (en az 16 karakter, boşluksuz).',
    };
  }
  try {
    const keyFilePath = getKeyFilePath();
    fs.writeFileSync(keyFilePath, buildKeyFileTemplate(cleaned), { encoding: 'utf8', mode: 0o600 });
    reloadDesktopAiEnv();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to write config file.',
    };
  }
}

function clearDesktopAiKey(): void {
  const seen = new Set<string>();
  for (const dir of collectEnvDirs()) {
    const keyFilePath = path.resolve(dir, 'gemini-key.txt');
    if (seen.has(keyFilePath) || !fs.existsSync(keyFilePath)) continue;
    seen.add(keyFilePath);
    try {
      fs.writeFileSync(keyFilePath, buildKeyFileTemplate(''), { encoding: 'utf8', mode: 0o600 });
    } catch {
      // ignore read-only dirs
    }
  }
  reloadDesktopAiEnv();
}

function isTrustedIpcSender(event: Electron.IpcMainInvokeEvent): boolean {
  if (!currentAppOrigin) return false;
  const senderUrl = event.senderFrame?.url ?? '';
  return senderUrl.startsWith(`${currentAppOrigin}/`) || senderUrl === currentAppOrigin;
}

function getWindowTitle(): string {
  return currentLang === 'en'
    ? "Brick'kitchen — 3D Brick Design & STL Studio"
    : "Brick'kitchen — 3B Brick Tasarım & STL Atölyesi";
}

async function createMainWindow(): Promise<void> {
  if (!startedServer) {
    const distDir = path.join(app.getAppPath(), 'dist');
    startedServer = await startServer({
      host: '127.0.0.1',
      port: 0,
      isProd: true,
      distDir,
      envDirs: collectEnvDirs(),
      registerSignalHandlers: false,
    });
  }

  const iconPath = resolveWindowIconPath();
  const win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: getWindowTitle(),
    backgroundColor: '#F7F7F5',
    autoHideMenuBar: true,
    show: false,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  win.setMenuBarVisibility(false);

  mainWindow = win;
  const appOrigin = `http://127.0.0.1:${startedServer.port}`;
  currentAppOrigin = appOrigin;

  // Open only external http(s) links in system browser; deny all other schemes
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(appOrigin)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Prevent accidental drag-and-drop or link navigation away from local app origin
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(`${appOrigin}/`) || url === appOrigin) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  await win.loadURL(appOrigin);
}

// Ensure single instance; exit immediately without binding servers or IPC handlers in secondary instances
const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    ipcMain.handle('bk:open-ai-config-file', (event) => {
      if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC sender');
      const filePath = ensureAndOpenAiConfigFile();
      return { opened: true, filePath };
    });
    ipcMain.handle('bk:reload-ai-config', (event) => {
      if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC sender');
      reloadDesktopAiEnv();
      return getDesktopAiStatus();
    });
    ipcMain.handle('bk:get-ai-status', (event) => {
      if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC sender');
      return getDesktopAiStatus();
    });
    ipcMain.handle('bk:save-ai-key', (event, rawKey: unknown) => {
      if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC sender');
      if (typeof rawKey !== 'string') {
        return { ok: false, error: 'Invalid key payload', ...getDesktopAiStatus() };
      }
      const res = saveDesktopAiKey(rawKey);
      return { ...res, ...getDesktopAiStatus() };
    });
    ipcMain.handle('bk:clear-ai-key', (event) => {
      if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC sender');
      clearDesktopAiKey();
      return { ok: true, ...getDesktopAiStatus() };
    });
    ipcMain.handle('bk:set-language', (event, lang: unknown) => {
      if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC sender');
      if (lang === 'tr' || lang === 'en') {
        currentLang = lang;
        mainWindow?.setTitle(getWindowTitle());
      }
      return { lang: currentLang };
    });

    Menu.setApplicationMenu(null);
    try {
      await createMainWindow();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      dialog.showErrorBox(
        currentLang === 'en' ? "Brick'kitchen Failed to Start" : "Brick'kitchen Başlatılamadı",
        message,
      );
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });

  let quitting = false;
  app.on('before-quit', (event) => {
    if (quitting || !startedServer) return;
    quitting = true;
    event.preventDefault();
    void startedServer.close().finally(() => {
      startedServer = null;
      app.exit(0);
    });
  });
}
