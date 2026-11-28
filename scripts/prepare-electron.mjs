import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const standaloneDir = path.join(rootDir, ".next", "standalone");
const standaloneServer = path.join(standaloneDir, "server.js");
const staticSrc = path.join(rootDir, ".next", "static");
const staticDest = path.join(standaloneDir, ".next", "static");
const publicSrc = path.join(rootDir, "public");
const publicDest = path.join(standaloneDir, "public");

if (!fs.existsSync(standaloneServer)) {
    console.error(
        "[prepare-electron] .next/standalone/server.js bulunamadi. Once `next build` calistirin.",
    );
    process.exit(1);
}

if (fs.existsSync(staticSrc)) {
    fs.mkdirSync(path.dirname(staticDest), { recursive: true });
    fs.cpSync(staticSrc, staticDest, { recursive: true, force: true });
    console.log("[prepare-electron] .next/static kopyalandi.");
} else {
    console.warn("[prepare-electron] .next/static bulunamadi.");
}

if (fs.existsSync(publicSrc)) {
    fs.cpSync(publicSrc, publicDest, { recursive: true, force: true });
    console.log("[prepare-electron] public/ klasoru kopyalandi.");
}

console.log("[prepare-electron] Electron standalone paketi hazir.");
