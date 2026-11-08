import test from "node:test";
import assert from "node:assert/strict";
import { extrudeGridTo3DVoxels } from "./voxelizer";
import { deltaE2000, rgbToLab, findNearestFilament } from "./imageProcessor";
import { DEFAULT_FILAMENT_PALETTE, CLASSIC_BRICK_PALETTE } from "@/constants/brickSpecs";

test("CUP_REVOLVE mode creates a true 3D hollow cup with a handle", () => {
    // 10 layers high, 12 studs wide
    // Body is in x: 2..8, handle is in x: 10..11
    const height = 10;
    const width = 12;
    const grid2D: (string | null)[][] = Array.from({ length: height }, (_, y) => {
        const row = Array<string | null>(width).fill(null);
        // Cup body
        for (let x = 2; x <= 8; x++) {
            row[x] = "blue";
        }
        // Handle in mid-height
        if (y >= 3 && y <= 7) {
            row[10] = "blue";
            row[11] = "blue";
        }
        return row;
    });

    const depth = 12;
    const voxelGrid = extrudeGridTo3DVoxels(grid2D, depth, false, "white", {
        mode: "CUP_REVOLVE",
        isHollow: true,
        wallThicknessStuds: 1,
    });

    assert.equal(voxelGrid.length, height);
    assert.equal(voxelGrid[0].length, depth);
    assert.equal(voxelGrid[0][0].length, width);

    // Mid-depth in Z is ~5-6
    const midZ = Math.round((depth - 1) / 2);
    const bodyCenterX = Math.round((2 + 8) / 2); // 5

    // Base layer (y = 0): should be solid at center (not hollow)
    assert.equal(
        voxelGrid[0][midZ][bodyCenterX],
        "blue",
        "Base layer center must be solid",
    );

    // Top layer (y = 9): center should be HOLLOW (null)
    assert.equal(
        voxelGrid[9][midZ][bodyCenterX],
        null,
        "Top layer center must be hollow",
    );

    // Top layer wall (x = 2 or x = 8 at midZ): should be solid rim
    assert.equal(
        voxelGrid[9][midZ][2],
        "blue",
        "Top layer outer wall must be solid",
    );

    // Handle (x = 10, y = 5):
    // Should exist at mid-depth Z
    assert.equal(
        voxelGrid[5][midZ][10],
        "blue",
        "Handle should exist at mid-depth Z",
    );
    // Should NOT extend to extreme front/back Z (handle is not a solid wall across entire Z)
    assert.equal(
        voxelGrid[5][0][10],
        null,
        "Handle should not be an extruded flat slab across full depth",
    );
});

test("SCULPTED_ROUND mode creates curved 3D volume where center is deeper than edges", () => {
    const height = 6;
    const width = 10;
    // Row with width 8 (x: 1..8)
    const grid2D: (string | null)[][] = Array.from({ length: height }, () => {
        const row = Array<string | null>(width).fill(null);
        for (let x = 1; x <= 8; x++) {
            row[x] = "red";
        }
        return row;
    });

    const depth = 10;
    const voxelGrid = extrudeGridTo3DVoxels(grid2D, depth, false, "white", {
        mode: "SCULPTED_ROUND",
    });

    const midZ = Math.round((depth - 1) / 2);
    const centerX = 4; // near center of 1..8
    const edgeX = 1; // edge of 1..8

    // Center x=4 at y=3 should have depth spanning multiple Z levels
    assert.equal(voxelGrid[3][midZ][centerX], "red");
    assert.equal(voxelGrid[3][midZ - 2][centerX], "red");
    assert.equal(voxelGrid[3][midZ + 2][centerX], "red");

    // Edge x=1 at y=3 should be thinner in Z
    assert.equal(voxelGrid[3][midZ][edgeX], "red");
    assert.equal(
        voxelGrid[3][0][edgeX],
        null,
        "Edge should not reach extreme Z",
    );
});

test("deltaE2000 accurately calculates perceptual distance", () => {
    const labRed = rgbToLab(220, 20, 60);
    const labRedSimilar = rgbToLab(215, 25, 55);
    const labBlue = rgbToLab(30, 90, 200);

    const distRed = deltaE2000(labRed, labRedSimilar);
    const distBlue = deltaE2000(labRed, labBlue);

    assert.ok(distRed < 5, "Similar reds should have low DeltaE2000");
    assert.ok(distBlue > 40, "Red and blue should have high DeltaE2000");

    const match = findNearestFilament(215, 25, 55, DEFAULT_FILAMENT_PALETTE);
    assert.equal(match.id, "red", "Should accurately match red filament");
});

test("CUP_REVOLVE maintains circular body radius even on merged handle rows", () => {
    const height = 8;
    const width = 14;
    const grid2D: (string | null)[][] = Array.from({ length: height }, (_, y) => {
        const row = Array<string | null>(width).fill(null);
        // Body is in x: 2..8
        for (let x = 2; x <= 8; x++) {
            row[x] = "blue";
        }
        // At y=3, handle has a gap: x: 11..12
        if (y === 3) {
            row[11] = "blue";
            row[12] = "blue";
        }
        // At y=6, handle connects directly to body without gap: x: 2..12
        if (y === 6) {
            for (let x = 9; x <= 12; x++) {
                row[x] = "blue";
            }
        }
        return row;
    });

    const depth = 12;
    const voxelGrid = extrudeGridTo3DVoxels(grid2D, depth, false, "white", {
        mode: "CUP_REVOLVE",
        isHollow: true,
    });

    const midZ = Math.round((depth - 1) / 2);
    // On the merged row (y=6), the body center x=5 should be hollow at the top
    assert.equal(voxelGrid[6][midZ][5], null, "Center must remain hollow");
    // Outer body wall at x=2 and x=8 should be present
    assert.equal(voxelGrid[6][midZ][2], "blue");
    assert.equal(voxelGrid[6][midZ][8], "blue");
    // Handle should be present at x=12 at midZ
    assert.equal(voxelGrid[6][midZ][12], "blue");
});

test("CHARACTER_VOXEL mode generates solid, non-hollow anatomical character volume with weapon support", () => {
    // Model of Steve: Head (top), Torso (middle), Legs (bottom), and Sword extending to the left
    const height = 14;
    const width = 16;
    const grid2D: (string | null)[][] = Array.from({ length: height }, () => Array<string | null>(width).fill(null));

    // Head (y: 10..13, x: 6..11)
    for (let y = 10; y <= 13; y++) {
        for (let x = 6; x <= 11; x++) {
            grid2D[y][x] = "tan";
        }
    }

    // Torso (y: 5..9, x: 6..11)
    for (let y = 5; y <= 9; y++) {
        for (let x = 6; x <= 11; x++) {
            grid2D[y][x] = "cyan";
        }
    }

    // Sword in hand (y: 4..8, x: 1..5)
    for (let y = 4; y <= 8; y++) {
        for (let x = 1; x <= 5; x++) {
            if (x === y - 3) {
                grid2D[y][x] = "gray";
            }
        }
    }

    const depth = 8;
    const voxelGrid = extrudeGridTo3DVoxels(grid2D, depth, false, "white", {
        mode: "CHARACTER_VOXEL",
        // even if someone accidentally passes isHollow: true, it must stay solid
        isHollow: true,
    });

    const midZ = Math.round((depth - 1) / 2);
    const headCenterX = 8;
    const torsoCenterX = 8;

    // Head must be 100% solid inside - NO hollow cavity or missing brain!
    assert.equal(
        voxelGrid[12][midZ][headCenterX],
        "tan",
        "Head interior must be solid, not hollowed out like a cup",
    );
    assert.equal(
        voxelGrid[12][midZ - 1][headCenterX],
        "tan",
        "Head depth must extend solidly across multiple Z layers",
    );
    assert.equal(
        voxelGrid[12][midZ + 1][headCenterX],
        "tan",
        "Head depth must extend solidly across multiple Z layers",
    );

    // Torso must also be solid
    assert.equal(
        voxelGrid[7][midZ][torsoCenterX],
        "cyan",
        "Torso center must be solid",
    );

    // Sword (at x: 3, y: 6) should exist at mid-depth and have thickness
    assert.equal(
        voxelGrid[6][midZ][3],
        "gray",
        "Sword pixel must exist at midZ",
    );
    assert.equal(
        voxelGrid[6][midZ + 1][3],
        "gray",
        "Sword pixel must have solid 3D depth to be structurally 3D printable",
    );

    // Empty space outside silhouette must be null
    assert.equal(voxelGrid[12][midZ][0], null, "Background should be null");
    assert.equal(voxelGrid[0][midZ][0], null, "Background should be null");
});

test("CHARACTER_VOXEL mode balances foreshortened shoulders with anatomical smoothing and robust Z-depth", () => {
    // 20 high x 20 wide grid: Torso in center (x: 5..14, y: 5..14), Head at top (x: 7..12, y: 15..18)
    // Left shoulder on row 14 extends out to x: 17, but on row 15 it was cut to x: 12
    const height = 20;
    const width = 20;
    const grid2D: (string | null)[][] = Array.from({ length: height }, () => Array<string | null>(width).fill(null));

    // Torso: rows 5..13, columns 5..14
    for (let y = 5; y <= 13; y++) {
        for (let x = 5; x <= 14; x++) {
            grid2D[y][x] = "cyan";
        }
    }
    // Shoulder row 14: extends on right side to x=17
    for (let x = 5; x <= 17; x++) {
        grid2D[14][x] = "cyan";
    }
    // Head / neck: rows 15..18, columns 7..12
    for (let y = 15; y <= 18; y++) {
        for (let x = 7; x <= 12; x++) {
            grid2D[y][x] = "tan";
        }
    }

    const depth = 10;
    const voxelGrid = extrudeGridTo3DVoxels(grid2D, depth, false, "white", {
        mode: "CHARACTER_VOXEL",
    });

    const midZ = Math.round((depth - 1) / 2);

    // Shoulder smoothing should ensure row 15 has smoothed collar/shoulder infill (e.g. x = 13..15)
    assert.ok(
        voxelGrid[15][midZ][13] !== null,
        "Row 15 should have smoothed shoulder transition instead of abrupt cut",
    );

    // Measure shoulder Z-depth at row 14, x = 16:
    // Should have at least 80% depth (>= 8 studs out of 10)
    let shoulderZCount = 0;
    for (let z = 0; z < depth; z++) {
        if (voxelGrid[14][z][16] !== null) {
            shoulderZCount++;
        }
    }
    assert.ok(
        shoulderZCount >= 8,
        `Shoulder at x=16 must have solid Z-depth (got ${shoulderZCount} out of ${depth})`,
    );
});

test("findNearestFilament with DeltaE 2:1:1 correctly maps shaded teal/cyan to Turkuaz instead of Green", () => {
    // Shaded cyan shirt pixels from Steve (0, 112, 112)
    const match = findNearestFilament(0, 112, 112, CLASSIC_BRICK_PALETTE);
    assert.equal(
        match.id,
        "brick-medium-azure",
        "Shaded cyan must map to Klasik Turkuaz, never Klasik Yeşil",
    );
});



