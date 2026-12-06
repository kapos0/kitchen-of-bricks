import { app, BrowserWindow, dialog, Menu, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { startServer } from '../server.ts';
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

function buildAppMenu(): void {
  const configDir = resolvePortableConfigDir();
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Dosya',
      submenu: [
        {
          label: 'API Anahtarı (.env) Klasörünü Aç',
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
                `• İsteğe bağlı Gemini AI için "${configDir}" klasörüne GEMINI_API_KEY içeren bir .env dosyası bırakabilirsiniz.`,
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
