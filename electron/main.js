import { app, BrowserWindow, Menu } from "electron";
import path from "path";
import { fileURLToPath } from "url";
import serve from "electron-serve";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDevelopment = !app.isPackaged;
const isLinux = process.platform === "linux";

// Linux development environments frequently cannot use Electron's SUID helper
// from a pnpm-managed node_modules tree. Production packages keep sandboxing.
if (isDevelopment && isLinux) {
    app.commandLine.appendSwitch("no-sandbox");
    app.disableHardwareAcceleration();
    app.commandLine.appendSwitch("enable-unsafe-swiftshader");
}

const loadURL = app.isPackaged ? serve({ directory: "out" }) : null;

function createWindow() {
    const win = new BrowserWindow({
        width: 1280,
        height: 800,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            nodeIntegration: false,
            autoHideMenuBar: true,
            contextIsolation: true,
            sandbox: !isDevelopment || !isLinux,
            webgl: true, // Three.js / React Three Fiber
        },
    });
    Menu.setApplicationMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event, url) => {
        let allowed = false;
        try {
            const parsedURL = new URL(url);
            allowed =
                (!app.isPackaged &&
                    parsedURL.protocol === "http:" &&
                    parsedURL.hostname === "localhost" &&
                    parsedURL.port === "3000") ||
                (app.isPackaged &&
                    parsedURL.protocol === "app:" &&
                    parsedURL.hostname === "-");
        } catch {
            allowed = false;
        }
        if (!allowed) {
            event.preventDefault();
        }
    });

    if (app.isPackaged) {
        loadURL(win);
    } else {
        win.loadURL("http://localhost:3000");
    }
}

app.whenReady().then(() => {
    createWindow();

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
