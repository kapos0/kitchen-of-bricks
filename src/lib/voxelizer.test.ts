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

test("CHARACTER_VOXEL mode preserves crisp true silhouette and maintains solid 80-100% Z-depth", () => {
    // 20 high x 20 wide grid: Torso in center (x: 5..14, y: 5..14), Head at top (x: 7..12, y: 15..18)
    const height = 20;
    const width = 20;
    const grid2D: (string | null)[][] = Array.from({ length: height }, () => Array<string | null>(width).fill(null));

    // Torso: rows 5..13, columns 5..14
    for (let y = 5; y <= 13; y++) {
        for (let x = 5; x <= 14; x++) {
            grid2D[y][x] = "cyan";
        }
    }
    // Arm/shoulder on row 14: extends to x=17
    for (let x = 5; x <= 17; x++) {
        grid2D[14][x] = "cyan";
    }
    // Head: rows 15..18, columns 7..12 (x: 13..17 should stay untouched/null to prevent melting)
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

    // Outside pixels must remain untouched (no synthetic horizontal dilation or melting)
    assert.equal(
        voxelGrid[15][midZ][16],
        null,
        "Pixels outside silhouette must stay null, no synthetic infill melting",
    );

    // Measure character Z-depth at row 14, x = 16:
    // Should have at least 80% depth (>= 8 studs out of 10)
    let shoulderZCount = 0;
    for (let z = 0; z < depth; z++) {
        if (voxelGrid[14][z][16] !== null) {
            shoulderZCount++;
        }
    }
    assert.ok(
        shoulderZCount >= 8,
        `Character at x=16 must have solid Z-depth (got ${shoulderZCount} out of ${depth})`,
    );
});

test("findNearestFilament correctly distinguishes achromatic neutrals from chromatic colors", () => {
    // 1. Sword blade (155, 155, 156) must map to Klasik Açık Gri, NEVER Turkuaz/Cyan
    const swordBlade = findNearestFilament(155, 155, 156, CLASSIC_BRICK_PALETTE);
    assert.equal(
        swordBlade.id,
        "brick-light-gray",
        `Sword blade must map to brick-light-gray, got ${swordBlade.id}`,
    );

    // 2. Eye white (238, 238, 239) must map to Klasik Beyaz, NEVER Turkuaz/Cyan
    const eyeWhite = findNearestFilament(238, 238, 239, CLASSIC_BRICK_PALETTE);
    assert.equal(
        eyeWhite.id,
        "brick-white",
        `Eye white must map to brick-white, got ${eyeWhite.id}`,
    );

    // 3. Boot soles (114, 115, 116) must map to Klasik Koyu Gri or Açık Gri, NEVER Turkuaz
    const boots = findNearestFilament(114, 115, 116, CLASSIC_BRICK_PALETTE);
    assert.ok(
        boots.id === "brick-dark-gray" || boots.id === "brick-light-gray",
        `Boots must map to gray, got ${boots.id}`,
    );

    // 4. Dark outline / sword border (20, 20, 20) must map to Klasik Siyah
    const border = findNearestFilament(20, 20, 20, CLASSIC_BRICK_PALETTE);
    assert.equal(border.id, "brick-black");

    // 5. Cyan shirt (0, 118, 117) and bright cyan (50, 195, 210) must map to Klasik Turkuaz
    const cyanShirt1 = findNearestFilament(0, 118, 117, CLASSIC_BRICK_PALETTE);
    assert.equal(cyanShirt1.id, "brick-medium-azure");

    const cyanShirt2 = findNearestFilament(50, 195, 210, CLASSIC_BRICK_PALETTE);
    assert.equal(cyanShirt2.id, "brick-medium-azure");

    // 6. Navy pants (25, 45, 120) must map to Klasik Lacivert
    const pants = findNearestFilament(25, 45, 120, CLASSIC_BRICK_PALETTE);
    assert.equal(pants.id, "brick-dark-blue");

    // 7. Face skin tone (170, 125, 85) must map to Klasik Orta Nuga
    const skin = findNearestFilament(170, 125, 85, CLASSIC_BRICK_PALETTE);
    assert.equal(skin.id, "brick-medium-nougat");

    // 8. Shaded arm (118, 74, 49) and (106, 66, 44) must map to Klasik Orta Nuga, NEVER Klasik Kızıl Kahve!
    const shadedArm1 = findNearestFilament(118, 74, 49, CLASSIC_BRICK_PALETTE);
    assert.equal(
        shadedArm1.id,
        "brick-medium-nougat",
        `Shaded arm (118, 74, 49) must map to brick-medium-nougat, got ${shadedArm1.id}`,
    );

    const shadedArm2 = findNearestFilament(106, 66, 44, CLASSIC_BRICK_PALETTE);
    assert.equal(
        shadedArm2.id,
        "brick-medium-nougat",
        `Deep shaded arm (106, 66, 44) must map to brick-medium-nougat, got ${shadedArm2.id}`,
    );

    // 9. True dark brown hair (44, 27, 13) must map to Klasik Kızıl Kahve
    const hair = findNearestFilament(44, 27, 13, CLASSIC_BRICK_PALETTE);
    assert.equal(hair.id, "brick-brown");

    // 10. Eye pupil (75, 55, 127) must map to Klasik Lacivert
    const pupil = findNearestFilament(75, 55, 127, CLASSIC_BRICK_PALETTE);
    assert.equal(pupil.id, "brick-dark-blue");

    // 11. Left arm holding sword (71, 50, 38) must map to Klasik Orta Nuga, NEVER Klasik Kızıl Kahve!
    const leftArm = findNearestFilament(71, 50, 38, CLASSIC_BRICK_PALETTE);
    assert.equal(
        leftArm.id,
        "brick-medium-nougat",
        `Left arm (71, 50, 38) must map to brick-medium-nougat, got ${leftArm.id}`,
    );

    // 12. Chest V-neck skin (55, 33, 20) must map to Klasik Orta Nuga
    const vneck = findNearestFilament(55, 33, 20, CLASSIC_BRICK_PALETTE);
    assert.equal(
        vneck.id,
        "brick-medium-nougat",
        `Chest V-neck (55, 33, 20) must map to brick-medium-nougat, got ${vneck.id}`,
    );

    // 13. Mid sword blade (118, 119, 120) must map to Klasik Açık Gri (crisp silver blade)
    const swordMid = findNearestFilament(118, 119, 120, CLASSIC_BRICK_PALETTE);
    assert.equal(
        swordMid.id,
        "brick-light-gray",
        `Mid sword blade (118, 119, 120) must map to brick-light-gray, got ${swordMid.id}`,
    );
});



