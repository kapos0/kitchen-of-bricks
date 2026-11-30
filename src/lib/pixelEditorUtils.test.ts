import test from "node:test";
import assert from "node:assert/strict";
import {
    applyStrokeToGrid,
    countFilledPixels,
    createEmptyGrid,
    flipGridHorizontal,
    floodFillGrid,
    gridYToViewY,
    interpolateLine,
    resizeGridCanvas,
    shiftGrid,
    viewYToGridY,
} from "./pixelEditorUtils";

test("viewYToGridY and gridYToViewY invert top/bottom coordinates consistently", () => {
    const height = 16;
    assert.equal(viewYToGridY(0, height), 15);
    assert.equal(viewYToGridY(15, height), 0);
    assert.equal(gridYToViewY(viewYToGridY(4, height), height), 4);
});

test("applyStrokeToGrid paints cells and respects mirrorX symmetry", () => {
    const empty = createEmptyGrid(8, 8);
    const res = applyStrokeToGrid(
        empty,
        [{ x: 1, viewY: 2 }],
        "brick-red",
        true,
    );

    assert.equal(res.changed, true);
    assert.equal(countFilledPixels(res.grid), 2);
    const gridY = viewYToGridY(2, 8);
    assert.equal(res.grid[gridY][1], "brick-red");
    assert.equal(res.grid[gridY][6], "brick-red");
    // Original grid remains immutable
    assert.equal(countFilledPixels(empty), 0);
});

test("interpolateLine produces continuous diagonal steps with no gaps", () => {
    const pts = interpolateLine(0, 0, 3, 3);
    assert.deepEqual(pts, [
        { x: 0, viewY: 0 },
        { x: 1, viewY: 1 },
        { x: 2, viewY: 2 },
        { x: 3, viewY: 3 },
    ]);
});

test("floodFillGrid fills contiguous region and stops at color boundary", () => {
    let grid = createEmptyGrid(6, 6);
    // Draw vertical wall at x=2
    const wallPts = interpolateLine(2, 0, 2, 5);
    grid = applyStrokeToGrid(grid, wallPts, "brick-black").grid;

    const filled = floodFillGrid(grid, 0, 0, "brick-blue");
    assert.equal(filled.changed, true);
    // Left region (2 columns x 6 rows = 12) + wall (6) = 18 filled
    assert.equal(countFilledPixels(filled.grid), 18);
    assert.equal(filled.grid[viewYToGridY(0, 6)][0], "brick-blue");
    assert.equal(filled.grid[viewYToGridY(0, 6)][1], "brick-blue");
    assert.equal(filled.grid[viewYToGridY(0, 6)][3], null);
});

test("flipGridHorizontal and shiftGrid preserve pixels without mutating input", () => {
    const empty = createEmptyGrid(6, 6);
    const painted = applyStrokeToGrid(empty, [{ x: 0, viewY: 1 }], "brick-yellow").grid;

    const flipped = flipGridHorizontal(painted);
    assert.equal(flipped[viewYToGridY(1, 6)][5], "brick-yellow");
    assert.equal(flipped[viewYToGridY(1, 6)][0], null);

    const shifted = shiftGrid(painted, 2, 1);
    assert.equal(shifted[viewYToGridY(2, 6)][2], "brick-yellow");
    assert.equal(shifted[viewYToGridY(1, 6)][0], null);
});

test("resizeGridCanvas centers horizontally and keeps bottom-row grounding", () => {
    const small = createEmptyGrid(4, 4);
    const painted = applyStrokeToGrid(small, [{ x: 1, viewY: 3 }], "brick-green").grid;
    // viewY 3 in height 4 is gridY 0 (bottom row)
    assert.equal(painted[0][1], "brick-green");

    const larger = resizeGridCanvas(painted, 8, 8);
    assert.equal(larger.length, 8);
    assert.equal(larger[0].length, 8);
    // offsetX = (8 - 4)/2 = 2 -> x=1 moves to x=3 on gridY=0
    assert.equal(larger[0][3], "brick-green");
});
