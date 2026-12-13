import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { loadEnvFromDirs, startServer } from '../server.ts';
import type { StartedServer } from '../server.ts';

app.setName("Brick'kitchen");

// Ensure single instance so re-launching the portable binary focuses the existing window
const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let startedServer: StartedServer | null = null;

function resolvePortableConfigDir(): string {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (process.env.APPIMAGE) {
    return path.dirname(process.env.APPIMAGE);
  }
  return app.getPath('userData');
}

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

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    path.join(app.getAppPath(), 'electron', 'icons', 'icon.png'),
    path.join(process.resourcesPath, 'icon.png'),
    path.join(__dirname, '..', 'electron', 'icons', 'icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function ensureAndOpenAiConfigFile(): string {
  const configDir = resolvePortableConfigDir();
  fs.mkdirSync(configDir, { recursive: true });
  const keyFilePath = path.join(configDir, 'gemini-key.txt');
  if (!fs.existsSync(keyFilePath)) {
    const template = [
      "# Brick'kitchen — AI Modu Yapılandırma Dosyası / AI Mode Config",
      '# 1. Google AI Studio (https://aistudio.google.com/apikey) üzerinden ücretsiz Gemini API anahtarınızı alın.',
      '# 2. Aşağıdaki satırda "=" işaretinin hemen sağına yapıştırın ve kaydedin (Ctrl+S).',
      '# 3. Brick\'kitchen penceresinde "Kaydettim, AI Modunu Etkinleştir" butonuna tıklayın.',
      '',
      'GEMINI_API_KEY=',
      '',
    ].join('\n');
    fs.writeFileSync(keyFilePath, template, 'utf8');
  }
  void shell.openPath(keyFilePath);
  return keyFilePath;
}

function reloadDesktopAiEnv(): boolean {
  delete process.env.GEMINI_API_KEY;
  loadEnvFromDirs(collectEnvDirs(), true);
  const envMap: NodeJS.ProcessEnv = process.env;
  const key = (envMap.GEMINI_API_KEY ?? '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

function buildAppMenu(): void {
  const configDir = resolvePortableConfigDir();
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Dosya',
      submenu: [
        {
          label: 'AI Ayar Dosyasını Aç (gemini-key.txt)',
          click: () => {
            ensureAndOpenAiConfigFile();
          },
        },
        {
          label: 'AI Yapılandırmasını Yenile',
          click: () => {
            reloadDesktopAiEnv();
            mainWindow?.webContents.reload();
          },
        },
        {
          label: 'Yapılandırma Klasörünü Aç',
          click: () => {
            void shell.openPath(configDir);
          },
        },
        { type: 'separator' },
        {
          label: 'Yeniden Yükle',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.webContents.reload(),
        },
        { type: 'separator' },
        { label: 'Çıkış', role: 'quit' },
      ],
    },
    {
      label: 'Düzenle',
      submenu: [
        { label: 'Geri Al', role: 'undo' },
        { label: 'Yinele', role: 'redo' },
        { type: 'separator' },
        { label: 'Kes', role: 'cut' },
        { label: 'Kopyala', role: 'copy' },
        { label: 'Yapıştır', role: 'paste' },
        { label: 'Tümünü Seç', role: 'selectAll' },
      ],
    },
    {
      label: 'Görünüm',
      submenu: [
        { label: 'Yakınlaştır', role: 'zoomIn' },
        { label: 'Uzaklaştır', role: 'zoomOut' },
        { label: 'Gerçek Boyut', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Tam Ekran', role: 'togglefullscreen' },
        { type: 'separator' },
        {
          label: 'Geliştirici Araçları',
          accelerator: 'F12',
          click: () => mainWindow?.webContents.toggleDevTools(),
        },
      ],
    },
    {
      label: 'Yardım',
      submenu: [
        {
          label: "Brick'kitchen Hakkında",
          click: () => {
            if (!mainWindow) return;
            void dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: "Brick'kitchen",
              message: `Brick'kitchen v${app.getVersion()}`,
              detail:
                'Taşınabilir 3B Brick Tasarım ve 3B Yazıcı STL Atölyesi.\n\n' +
                '• Tüm yerel 3B/2B motorlar, hazır modeller, editör ve STL dışa aktarım tamamen çevrimdışı çalışır.\n' +
                `• İsteğe bağlı Gemini AI için Dosya menüsünden "AI Ayar Dosyasını Aç (gemini-key.txt)" seçeneğini kullanabilirsiniz (${configDir}).`,
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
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
    title: "Brick'kitchen — 3B Brick Tasarım & STL Atölyesi",
    backgroundColor: '#F7F7F5',
    show: false,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow = win;
  const appOrigin = `http://127.0.0.1:${startedServer.port}`;

  // Open external links in system browser safely
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(appOrigin)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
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

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  ipcMain.handle('bk:open-ai-config-file', () => {
    const filePath = ensureAndOpenAiConfigFile();
    return { opened: true, filePath };
  });
  ipcMain.handle('bk:reload-ai-config', () => {
    const aiConfigured = reloadDesktopAiEnv();
    return { aiConfigured };
  });

  buildAppMenu();
  try {
    await createMainWindow();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox("Brick'kitchen Başlatılamadı", message);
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
