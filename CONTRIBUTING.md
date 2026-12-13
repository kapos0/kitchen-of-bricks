# Contributing to Brick'kitchen

Thank you for your interest in contributing to **Brick'kitchen**! Every bug report, new offline 3D archetype, slicer compatibility tweak, translation, and print-test photo helps make 3D-printable brick design better for everyone.

## Ways to Contribute

- **Share real 3D print results:** Open a GitHub Issue or Discussion with photos of your printed figures, slicer settings (Bambu Studio, OrcaSlicer, PrusaSlicer, Cura), and fit tolerance notes.
- **Add offline 3D archetypes:** Expand `src/engine/local3dGenerator.ts` or `src/engine/presets.ts` with new grounded, multi-layer 3D models.
- **Improve geometry & STL tolerances:** Enhance `src/engine/stlEngine.ts` and `src/engine/voxelEngine.ts` with unit tests in `src/engine/__tests__/engine.test.ts`.
- **Report bugs & suggest features:** Include your OS, browser/Electron version, printer profile, and (if relevant) an exported `.brickkitchen.json` project file.

## Local Development Workflow

```bash
pnpm install
pnpm dev          # Runs Express + Vite dev server on http://localhost:3000
pnpm test         # Runs the 45+ pure-logic engine unit tests
pnpm check        # TypeScript lint + unit tests + web build + Electron build
```

## Pull Request Guidelines

1. Fork `kapos0/kitchen-of-bricks` and create a descriptive feature branch (`git checkout -b feat/new-archetype`).
2. Keep engine logic (`src/engine/*`) decoupled from React/DOM so it stays testable via `pnpm test`.
3. Add or update unit tests in `src/engine/__tests__/engine.test.ts` for any engine or STL changes.
4. Ensure `pnpm check` passes cleanly before opening your pull request.

## License

By contributing to Brick'kitchen, you agree that your contributions will be licensed under the **GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)** — see [LICENSE](./LICENSE) for full details.
