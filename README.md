# kitchen-of-bricks

With an online brick application, you can create your own bricks based on the designs you choose, and then build models either digitally online or physically using a 3D printer. Created With Next.JS

## Interactive online building

The 3D builder includes a layer-by-layer assembly mode. Parts for the active
layer appear in the right-hand tray; click a part or drag it into the model
area to place it. Newly placed bricks animate into position, while completed
layers remain visible as you move through the build guide.

## Desktop app

The project also runs as an Electron desktop app:

```bash
pnpm electron:dev
```

The Linux development command does not require changing ownership or
permissions inside `node_modules`; it uses Electron's development-only
no-sandbox/software-rendering fallback. Production packages keep sandboxing
enabled.

Build installers on the current platform with:

```bash
pnpm electron:build
```

Platform-specific commands are also available:

```bash
pnpm electron:build:linux
pnpm electron:build:win
```

### ideas

- integration of ai for better models like imrpove with ai button, for images
