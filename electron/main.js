import { app, BrowserWindow, Menu } from "electron";
import path from "path";
import serve from "electron-serve";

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
            webgl: true, // Three.js / React Three Fiber
        },
    });
    Menu.setApplicationMenu(null);

    if (app.isPackaged) {
        loadURL(win);
    } else {
        win.loadURL("http://localhost:3000");
        //win.webContents.openDevTools();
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
