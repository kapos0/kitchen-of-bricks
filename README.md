<div align="center">

# Brick'kitchen

**Turn any photo or text prompt into a 3D-printable, eco-filament modular brick figure — complete with color-separated STL plates, an animated step-by-step assembly guide, and a printable PDF booklet.**

*Works 100% offline with built-in procedural 3D & photo-to-brick engines — or supercharge with Gemini AI.*

[![Live Demo](https://img.shields.io/badge/Live%20Demo-kitchenofbricks.netlify.app-D9381E.svg)](https://kitchenofbricks.netlify.app/)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-1E2022.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-React%2019%20%2B%20Three.js-3B4252.svg)](./package.json)
[![Offline Ready](https://img.shields.io/badge/Offline%203D%20Engine-Zero%20API%20Key%20Needed-2E7D32.svg)](#quick-start)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Support%20Creator-FFDD00.svg?logo=buy-me-a-coffee&logoColor=1E2022)](https://buymeacoffee.com/kapos0)
[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-@kapos0-EA4AAA.svg?logo=github-sponsors&logoColor=white)](https://github.com/sponsors/kapos0)

**[Try Live Web App](https://kitchenofbricks.netlify.app/)** · **[Download Desktop App (Releases)](https://github.com/kapos0/kitchen-of-bricks/releases)** · **[Türkçe (README.tr.md)](./README.tr.md)** · **[Contributing](./CONTRIBUTING.md)**

<br />

![Brick'kitchen 3D Studio](./docs/assets/studio-hero.png)

</div>

---

## Why Brick'kitchen?

Most voxel or brick generators stop at a screen render. **Brick'kitchen** was engineered from the ground up for **real-world 3D printing** on Bambu Lab, Prusa, Ender, and any FDM printer:

- **Up to ~45% Less PLA (Eco Shell & Hollowing):** Automatically hollows interior bricks while keeping exterior walls structurally grounded and 6-connected — saving hours of print time and spools of filament.
- **No Multi-Color AMS Required (Color-Separated STL Plates):** Mode A automatically sorts every brick by filament color onto flat, support-free build plates with tunable fit tolerance (`0.10–0.25 mm`) and stud pitch (`5–10 mm`). Print one color per plate, then snap everything together like a real brick set.
- **3 Export Modes in One Workbench:**
  - **Mode A — Modular 3D Bricks:** Hollow snap-fit bricks grouped by color plate + one-click ZIP bundle (STLs + CSV BOM + printable HTML/PDF assembly manual).
  - **Mode B — Monolithic Shell STL:** Single watertight shell with top studs, overhang detection, and optional breakaway conical support pillars.
  - **Mode C — 2D Side-Locked Mosaic:** Single-layer color-separated wall art interlocked with vertical dovetail joints (`<= 45°` support-free lead-in bevel and ramp).
- **100% Offline Engine + Optional BYOK Gemini AI:** Works right out of the box without any API key using a built-in Oklab photo-to-3D sculpture engine, 14 handcrafted preset templates, and 30+ procedural 3D archetypes. Users can optionally paste **their own Gemini API key** directly inside the **Web UI** (powered by Netlify Functions / Express) or **Electron Desktop App** (`gemini-key.txt` / in-app key settings) — so self-hosters never have to pay for visitors' API usage.
- **Animated Step-by-Step Assembly & Layer Editor:** Interactive 3D brick-by-brick build playback (`0.5× / 1× / 2×`), exploded layer inspection, synchronized 2D layer blueprints, 40-color PLA voxel editor with X-symmetry, and `.brickkitchen.json` project save/load.
- **Bilingual UI (English & Turkish):** Built-in `TR | EN` header switcher with automatic browser language detection (`?lang=en` / `?lang=tr`), localized 40-color PLA names, USD/TRY filament cost calculator, and localized HTML/PDF assembly booklets & CSV BOMs.

---

## Visual Tour

### Exploded Layer Inspection & Offline 3D Generation
Type any prompt (e.g., *"birthday cake"*, *"retro camera"*, *"pirate ship"*, *"wizard with cape & staff"*) or upload a photo — inspect layers with smooth exploded separation, 360° turntable, and bottom-to-top build replay.

![Exploded View in Brick'kitchen Studio](./docs/assets/exploded-view.png)

### Interactive Step-by-Step Assembly Guide & Printable Booklet
Follow spring-animated brick placement synchronized with a top-down 2D layer blueprint and export a clean print-ready HTML/PDF instruction manual with a full Bill of Materials (BOM).

![Step-by-Step Assembly Guide](./docs/assets/assembly-guide.png)

### Live 2D/3D Voxel Layer Editor
Edit any layer pixel-by-pixel with a 40-color PLA palette, brush/eraser/fill/eyedropper tools, X-axis mirror symmetry, undo/redo, and a live 3D slice highlight frame.

![Layer Editor with Live 3D Highlight](./docs/assets/layer-editor.png)

### Integrated 3D Printer Build Plate & STL Workbench
Preview color-separated plates directly on Bambu A1 Mini, Bambu P1S/X1C, Prusa MK4, Ender 3, or custom bed sizes with real-time filament weight, print time, fit checks, and external `.STL` inspection.

![3D Printer Build Plate & STL Workbench](./docs/assets/print-workbench.png)

---

## Quick Start

### Option 1: Portable Desktop App (No Node.js Required)
Download the latest Windows (`.exe`) or Linux (`.AppImage` / `.tar.gz`) package from [GitHub Releases](https://github.com/kapos0/kitchen-of-bricks/releases) and run immediately — offline engines, editor, assembly guide, and STL export work with zero setup.

### Option 2: Run from Source (Web or Electron)

**Requirements:** Node.js `22.18+` (or `22.14–22.17` with `--experimental-strip-types`) and `pnpm` `10+` (or `npm`).

```bash
git clone https://github.com/kapos0/kitchen-of-bricks.git
cd kitchen-of-bricks
pnpm install
```

Start the web studio locally:

```bash
pnpm dev
```

Open **`http://localhost:3000`** in your browser.

#### Optional: Enable Gemini AI Generation (Bring Your Own Key)
Brick'kitchen runs 100% locally by default. To enable optional AI prompt/image synthesis and *"Refine Current Model with AI"*:

- **Directly in the UI (Web & Electron):** Click **AI / API Key** in the header and paste your own Google AI Studio key. On the web, it stays in `sessionStorage` by default (opt-in `localStorage`) and is sent via `X-Gemini-Api-Key` header without ever being stored or logged on the server. On Electron, keys are saved locally to `gemini-key.txt` (`0600` permissions).
- **Netlify Serverless Backend (`netlify/functions/*`):** Deploying to Netlify automatically enables `/api/health`, `/api/verify-ai-key`, and `/api/generate-brick-model` using Netlify Functions v2 (`src/server/brickAiHandler.ts`). Set `REQUIRE_USER_API_KEY=true` in Netlify environment variables to guarantee zero host billing.
- **Self-Hosted Server (`.env`):**

```bash
cp .env.example .env
# Optional host key (leave empty for pure BYOK / offline mode):
# GEMINI_API_KEY=your_api_key_here
# REQUIRE_USER_API_KEY=true
```

Server-configured `GEMINI_API_KEY` stays strictly server-side (`server.ts` / Netlify Functions) and is never exposed to the browser. The AI pipeline uses `gemini-4-hydrogen` with automatic fallback to `gemini-3.5-flash-lite` and a deterministic spatial sanitizer that grounds models, rescues flat depth, and snaps surface details.

---

## Scripts & Desktop Packaging

```bash
pnpm dev             # Express + Vite development server on port 3000
pnpm test            # Run all 53 pure-logic engine, i18n, and BYOK backend unit tests (node:test)
pnpm lint            # TypeScript strict type checking (tsc --noEmit)
pnpm build           # Production web bundle
pnpm check           # Full verification: lint + unit tests + web & Electron builds
pnpm start           # Production server (NODE_ENV=production node server.ts)
pnpm electron:start  # Launch native Electron desktop window
pnpm pack:win        # Build portable Windows x64 .exe
pnpm pack:linux      # Build Linux x64 AppImage + FUSE-free .tar.gz
```

---

## Architecture Overview

| Module | Responsibility |
| --- | --- |
| `src/engine/voxelEngine.ts` | Grounding, 6-connectivity bridging, eco hollowing, greedy brick packing, layer ordering, and 2D acyclic dovetail side-locks |
| `src/engine/stlEngine.ts` | Watertight binary STL synthesis (Mode A modular bricks, Mode B monolithic + supports, Mode C 2D mosaics), volume reconciliation, and STL parser |
| `src/engine/localImageTo3d.ts` | Offline photo/PNG-to-3D sculpture & 2D mosaic converter with background removal and Oklab color matching |
| `src/engine/local3dGenerator.ts` | Offline procedural 3D prompt generator (14 presets + 30+ dedicated archetypes + character accessories + longest-match color extraction) |
| `src/engine/aiRecipeSanitizer.ts` | Deterministic spatial sanitizer for AI recipes (origin grounding, depth rescue, +Z detail snapping) |
| `src/engine/projectStorage.ts` | Validated `.brickkitchen.json` serialization & debounced `localStorage` autosave |
| `src/server/brickAiHandler.ts` | Platform-agnostic BYOK Gemini API handler shared by Express (`server.ts`), Electron, and Netlify Functions (`netlify/functions/*`) |
| `src/components/BrickViewport3D.tsx` | Instanced Three.js WebGL viewport with spring animations, exploded layers, build cascade, and printer beds |

---

## Support the Project

Brick'kitchen is free and open-source software created by **Mehmet Enes Turhan** ([@kapos0](https://github.com/kapos0)).

If Brick'kitchen saved you filament, inspired a print, or helped your workshop:
- ⭐ **Star this repository** so other 3D printing makers can discover it.
- ☕ **[Buy Me a Coffee](https://buymeacoffee.com/kapos0)** to help fund filament spools and printer testing.
- 💖 **[Sponsor on GitHub](https://github.com/sponsors/kapos0)** to support ongoing open-source development.

---

## License & Attribution

Copyright © 2026 **Mehmet Enes Turhan** ([@kapos0](https://github.com/kapos0)).

Licensed under the **GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)**. See [LICENSE](./LICENSE) for the complete license text. Under AGPLv3, you are free to use, study, share, and modify Brick'kitchen — and if you redistribute or deploy a modified version as a network service, you must preserve attribution and share your source code under the same license.
