import test from "node:test";
import assert from "node:assert/strict";
import { voxelGridToBuildLayers } from "./greedyMesher.js";

test("greedyMesher: Consolidates coplanar voxels into large 2x4 bricks instead of fragmenting into tiny pieces", () => {
    // Create an 8x2 single-layer voxel grid of solid blue color
    // Dimensions: height=1, depth=2, width=8
    const voxelGrid: (string | null)[][][] = [
        [
            ["blue", "blue", "blue", "blue", "blue", "blue", "blue", "blue"],
            ["blue", "blue", "blue", "blue", "blue", "blue", "blue", "blue"],
        ],
    ];

    const layers = voxelGridToBuildLayers(voxelGrid);
    assert.equal(layers.length, 1);
    const layer = layers[0];

    // An 8x2 area should be covered by exactly TWO 2x4 bricks (width 4, depth 2 each)
    // rather than sixteen 1x1 or eight 1x2 bricks!
    assert.equal(layer.bricks.length, 2);
    for (const brick of layer.bricks) {
        assert.equal(brick.partId, "2x4");
        assert.equal(brick.widthStuds, 4);
        assert.equal(brick.depthStuds, 2);
    }
});

test("greedyMesher: Consolidates square 4x4 area into four 2x2 or two 2x4 bricks", () => {
    // 4x4 grid: height=1, depth=4, width=4
    const voxelGrid: (string | null)[][][] = [
        [
            ["red", "red", "red", "red"],
            ["red", "red", "red", "red"],
            ["red", "red", "red", "red"],
            ["red", "red", "red", "red"],
        ],
    ];

    const layers = voxelGridToBuildLayers(voxelGrid);
    assert.equal(layers.length, 1);
    const layer = layers[0];

    // Total area 16: Should consist of two 2x4 bricks
    assert.equal(layer.bricks.length, 2);
    assert.equal(layer.bricks[0].partId, "2x4");
    assert.equal(layer.bricks[1].partId, "2x4");
});
