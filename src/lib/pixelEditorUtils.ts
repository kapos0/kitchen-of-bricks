import type { FilamentColor } from "@/types/brick";

export type PixelGrid = (string | null)[][];
export type PixelTool = "pencil" | "eraser" | "bucket" | "eyedropper";

export interface GridPoint {
    x: number;
    viewY: number;
}

/**
 * Converts a 2D editor visual row index (0 = top) to the canonical grid2D row index (0 = bottom).
 */
export function viewYToGridY(viewY: number, height: number): number {
    return height - 1 - viewY;
}

/**
 * Converts a canonical grid2D row index (0 = bottom) to the 2D editor visual row index (0 = top).
 */
export function gridYToViewY(gridY: number, height: number): number {
    return height - 1 - gridY;
}

export function createEmptyGrid(width: number, height: number): PixelGrid {
    const safeW = Math.max(4, Math.min(64, Math.round(width)));
    const safeH = Math.max(4, Math.min(64, Math.round(height)));
    return Array.from({ length: safeH }, () => Array<string | null>(safeW).fill(null));
}

export function cloneGrid(grid: PixelGrid): PixelGrid {
    return grid.map((row) => [...row]);
}

export function countFilledPixels(grid: PixelGrid): number {
    let count = 0;
    for (const row of grid) {
        for (const cell of row) {
            if (cell !== null) count += 1;
        }
    }
    return count;
}

/**
 * Bresenham integer line interpolation between two editor cells so fast strokes never leave gaps.
 */
export function interpolateLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
): GridPoint[] {
    const points: GridPoint[] = [];
    let cx = x0;
    let cy = y0;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
        points.push({ x: cx, viewY: cy });
        if (cx === x1 && cy === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) {
            err -= dy;
            cx += sx;
        }
        if (e2 < dx) {
            err += dx;
            cy += sy;
        }
    }
    return points;
}

/**
 * Paints a stroke of points onto a cloned grid, optionally mirroring horizontally around the center axis.
 */
export function applyStrokeToGrid(
    grid: PixelGrid,
    points: readonly GridPoint[],
    colorId: string | null,
    mirrorX = false,
): { grid: PixelGrid; changed: boolean } {
    const height = grid.length;
    const width = grid[0]?.length ?? 0;
    if (height === 0 || width === 0 || points.length === 0) {
        return { grid, changed: false };
    }

    let nextGrid: PixelGrid | null = null;
    let changed = false;

    const writeCell = (x: number, viewY: number) => {
        if (x < 0 || x >= width || viewY < 0 || viewY >= height) return;
        const gridY = viewYToGridY(viewY, height);
        const current = (nextGrid ?? grid)[gridY][x];
        if (current === colorId) return;
        if (!nextGrid) nextGrid = cloneGrid(grid);
        nextGrid[gridY][x] = colorId;
        changed = true;
    };

    for (const pt of points) {
        writeCell(pt.x, pt.viewY);
        if (mirrorX) {
            const mirroredX = width - 1 - pt.x;
            writeCell(mirroredX, pt.viewY);
        }
    }

    return { grid: nextGrid ?? grid, changed };
}

/**
 * 4-directional connected flood fill at visual coordinates (x, viewY).
 */
export function floodFillGrid(
    grid: PixelGrid,
    startX: number,
    startViewY: number,
    fillColorId: string | null,
): { grid: PixelGrid; changed: boolean } {
    const height = grid.length;
    const width = grid[0]?.length ?? 0;
    if (
        height === 0 ||
        width === 0 ||
        startX < 0 ||
        startX >= width ||
        startViewY < 0 ||
        startViewY >= height
    ) {
        return { grid, changed: false };
    }

    const startGridY = viewYToGridY(startViewY, height);
    const targetColor = grid[startGridY][startX];
    if (targetColor === fillColorId) {
        return { grid, changed: false };
    }

    const nextGrid = cloneGrid(grid);
    const visited = new Uint8Array(width * height);
    const queueX: number[] = [startX];
    const queueY: number[] = [startGridY];
    visited[startGridY * width + startX] = 1;

    let head = 0;
    while (head < queueX.length) {
        const cx = queueX[head];
        const cy = queueY[head];
        head += 1;

        nextGrid[cy][cx] = fillColorId;

        const neighbors: [number, number][] = [
            [cx - 1, cy],
            [cx + 1, cy],
            [cx, cy - 1],
            [cx, cy + 1],
        ];
        for (const [nx, ny] of neighbors) {
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const idx = ny * width + nx;
            if (visited[idx]) continue;
            if (nextGrid[ny][nx] !== targetColor) continue;
            visited[idx] = 1;
            queueX.push(nx);
            queueY.push(ny);
        }
    }

    return { grid: nextGrid, changed: true };
}

/**
 * Flips the pixel grid horizontally (left <-> right).
 */
export function flipGridHorizontal(grid: PixelGrid): PixelGrid {
    return grid.map((row) => [...row].reverse());
}

/**
 * Resizes a grid canvas centered horizontally and anchored at the bottom (baseplate-friendly).
 */
export function resizeGridCanvas(
    grid: PixelGrid,
    newWidth: number,
    newHeight: number,
): PixelGrid {
    const oldHeight = grid.length;
    const oldWidth = grid[0]?.length ?? 0;
    const target = createEmptyGrid(newWidth, newHeight);
    const targetH = target.length;
    const targetW = target[0]?.length ?? 0;

    if (oldHeight === 0 || oldWidth === 0) {
        return target;
    }

    const offsetX = Math.floor((targetW - oldWidth) / 2);

    for (let oldY = 0; oldY < oldHeight; oldY += 1) {
        const newY = oldY; // Anchor bottom row (gridY = 0) so model stays grounded
        if (newY < 0 || newY >= targetH) continue;
        for (let oldX = 0; oldX < oldWidth; oldX += 1) {
            const newX = oldX + offsetX;
            if (newX < 0 || newX >= targetW) continue;
            target[newY][newX] = grid[oldY][oldX];
        }
    }

    return target;
}

/**
 * Shifts all pixels by (dx, dViewY) where +dViewY moves downward visually.
 */
export function shiftGrid(
    grid: PixelGrid,
    dx: number,
    dViewY: number,
): PixelGrid {
    const height = grid.length;
    const width = grid[0]?.length ?? 0;
    if (height === 0 || width === 0) return grid;

    const next = createEmptyGrid(width, height);
    for (let viewY = 0; viewY < height; viewY += 1) {
        const srcGridY = viewYToGridY(viewY, height);
        const dstViewY = viewY + dViewY;
        if (dstViewY < 0 || dstViewY >= height) continue;
        const dstGridY = viewYToGridY(dstViewY, height);

        for (let x = 0; x < width; x += 1) {
            const dstX = x + dx;
            if (dstX < 0 || dstX >= width) continue;
            next[dstGridY][dstX] = grid[srcGridY][x];
        }
    }
    return next;
}

/**
 * Renders a PixelGrid to a crisp upscaled transparent PNG Blob in browser environments.
 */
export async function exportPixelGridToPngBlob(
    grid: PixelGrid,
    palette: readonly FilamentColor[],
    pixelScale = 20,
    paddingCells = 2,
): Promise<Blob> {
    const height = grid.length;
    const width = grid[0]?.length ?? 0;
    if (height === 0 || width === 0) {
        throw new Error("Boş tuval PNG olarak dışa aktarılamaz.");
    }

    const colorMap = new Map(palette.map((c) => [c.id, c.hex]));
    const outW = (width + paddingCells * 2) * pixelScale;
    const outH = (height + paddingCells * 2) * pixelScale;

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
        throw new Error("PNG dışa aktarma bağlamı oluşturulamadı.");
    }

    ctx.clearRect(0, 0, outW, outH);

    for (let viewY = 0; viewY < height; viewY += 1) {
        const gridY = viewYToGridY(viewY, height);
        for (let x = 0; x < width; x += 1) {
            const colorId = grid[gridY][x];
            if (!colorId) continue;
            ctx.fillStyle = colorMap.get(colorId) ?? "#808080";
            ctx.fillRect(
                (x + paddingCells) * pixelScale,
                (viewY + paddingCells) * pixelScale,
                pixelScale,
                pixelScale,
            );
        }
    }

    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) {
        throw new Error("PNG dosyası oluşturulamadı.");
    }
    return blob;
}
