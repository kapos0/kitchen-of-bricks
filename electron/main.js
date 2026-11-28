import { app, BrowserWindow, Menu } from "electron";
import { fork } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDevelopment = !app.isPackaged;
const isLinux = process.platform === "linux";

// Linux dev environments often lack SUID sandbox permissions inside node_modules.
// Keep WebGL hardware acceleration enabled by default so 3D canvases never white-screen.
if (isDevelopment && isLinux) {
    app.commandLine.appendSwitch("no-sandbox");
}
if (process.env.ELECTRON_DISABLE_GPU === "1") {
    app.disableHardwareAcceleration();
    app.commandLine.appendSwitch("enable-unsafe-swiftshader");
} else {
    app.commandLine.appendSwitch("ignore-gpu-blocklist");
}

let serverProcess = null;
let activeOrigin = "http://127.0.0.1:3000";

function findFreePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.unref();
        srv.on("error", reject);
        srv.listen(0, "127.0.0.1", () => {
            const addr = srv.address();
            const port =
                typeof addr === "object" && addr ? addr.port : 3000;
            srv.close(() => resolve(port));
        });
    });
}

function probeHttp(url) {
    return new Promise((resolve) => {
        const req = http.get(url, { timeout: 2000 }, (res) => {
            res.resume();
            resolve(
                typeof res.statusCode === "number" && res.statusCode < 500,
            );
        });
        req.on("error", () => resolve(false));
        req.on("timeout", () => {
            req.destroy();
            resolve(false);
        });
    });
}

async function waitForServer(url, timeoutMs = 45000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (await probeHttp(url)) {
            return true;
        }
        await new Promise((r) => setTimeout(r, 350));
    }
    return false;
}

async function startPackagedNextServer() {
    const standaloneDir = path.join(process.resourcesPath, "standalone");
    const serverScript = path.join(standaloneDir, "server.js");

    if (!fs.existsSync(serverScript)) {
        throw new Error(
            `Next.js standalone sunucusu bulunamadi: ${serverScript}`,
        );
    }

    const port = await findFreePort();
    const url = `http://127.0.0.1:${port}`;

    serverProcess = fork(serverScript, [], {
        cwd: standaloneDir,
        env: {
            ...process.env,
            PORT: String(port),
            HOSTNAME: "127.0.0.1",
            NODE_ENV: "production",
        },
        silent: true,
    });

    serverProcess.stdout?.on("data", (chunk) => {
        process.stdout.write(`[next-server] ${chunk}`);
    });
    serverProcess.stderr?.on("data", (chunk) => {
        process.stderr.write(`[next-server] ${chunk}`);
    });
    serverProcess.on("exit", (code) => {
        if (code !== null && code !== 0) {
            console.error(`[electron] Next.js sunucusu beklenmedik sekilde kapandi (kod: ${code}).`);
        }
        serverProcess = null;
    });

    const ready = await waitForServer(url, 45000);
    if (!ready) {
        throw new Error(`Next.js sunucusu ${url} adresinde zamaninda yanit vermedi.`);
    }

    return url;
}

function stopPackagedServer() {
    if (serverProcess && !serverProcess.killed) {
        serverProcess.kill("SIGTERM");
        serverProcess = null;
    }
}

async function resolveAppUrl() {
    if (!app.isPackaged) {
        const devUrl = process.env.ELECTRON_START_URL || "http://127.0.0.1:3000";
        const ready = await waitForServer(devUrl, 45000);
        if (!ready) {
            // Fallback to localhost in case dev server bound exclusively to IPv6 ::1
            const fallback = "http://localhost:3000";
            if (await waitForServer(fallback, 5000)) {
                return fallback;
            }
        }
        return devUrl;
    }

    return startPackagedNextServer();
}

function createErrorHtml(message) {
    const escaped = String(message)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    return `data:text/html;charset=utf-8,${encodeURIComponent(
        `<!doctype html><html lang="tr"><body style="margin:0;height:100vh;display:grid;place-items:center;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;"><div style="max-width:520px;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:24px;background:#1e293b;"><h2 style="margin:0 0 8px;font-size:18px;color:#fbbf24;">Uygulama yuklenemedi</h2><p style="margin:0;font-size:13px;line-height:1.5;color:#cbd5e1;">${escaped}</p></div></body></html>`,
    )}`;
}

async function createWindow() {
    const win = new BrowserWindow({
        width: 1320,
        height: 840,
        backgroundColor: "#0f172a",
        show: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            nodeIntegration: false,
            autoHideMenuBar: true,
            contextIsolation: true,
            sandbox: !isDevelopment || !isLinux,
            webgl: true,
        },
    });

    Menu.setApplicationMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

    win.once("ready-to-show", () => {
        win.show();
    });

    win.webContents.on("will-navigate", (event, url) => {
        let allowed = false;
        try {
            const parsed = new URL(url);
            const active = new URL(activeOrigin);
            const isSamePort = parsed.port === active.port;
            const isLocalHost =
                parsed.hostname === "localhost" ||
                parsed.hostname === "127.0.0.1";
            allowed = parsed.protocol === "http:" && isLocalHost && isSamePort;
        } catch {
            allowed = false;
        }
        if (!allowed) {
            event.preventDefault();
        }
    });

    let retryCount = 0;
    const maxRetries = 12;

    win.webContents.on(
        "did-fail-load",
        (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
            if (!isMainFrame || errorCode === -3) return;
            console.error(
                `[electron] Sayfa yukleme hatasi (${errorCode}): ${errorDescription} -> ${validatedURL}`,
            );
            if (retryCount < maxRetries) {
                retryCount += 1;
                setTimeout(() => {
                    if (!win.isDestroyed()) {
                        void win.loadURL(activeOrigin);
                    }
                }, 750);
            } else if (!win.isDestroyed()) {
                win.show();
                void win.loadURL(
                    createErrorHtml(
                        `Sunucu yanit vermedi (${errorDescription}). Lutfen uygulamayi yeniden baslatin.`,
                    ),
                );
            }
        },
    );

    win.webContents.on("render-process-gone", (_event, details) => {
        console.error("[electron] Renderer sureci sonlandi:", details.reason);
        if (!win.isDestroyed() && details.reason !== "clean-exit") {
            void win.loadURL(activeOrigin);
        }
    });

    try {
        activeOrigin = await resolveAppUrl();
        await win.loadURL(activeOrigin);
        if (!win.isDestroyed() && !win.isVisible()) {
            win.show();
        }
    } catch (error) {
        console.error("[electron] Baslatma hatasi:", error);
        if (!win.isDestroyed()) {
            win.show();
            void win.loadURL(
                createErrorHtml(
                    error instanceof Error ? error.message : String(error),
                ),
            );
        }
    }
}

app.whenReady().then(() => {
    void createWindow();

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            void createWindow();
        }
    });
});

app.on("before-quit", () => {
    stopPackagedServer();
});

app.on("window-all-closed", () => {
    stopPackagedServer();
    if (process.platform !== "darwin") app.quit();
});
