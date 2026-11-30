import test from 'node:test';
import assert from 'node:assert/strict';
import { matchBrickColor } from './palette';
import { PRESET_MODELS } from './presets';
import {
  createBlankGrid,
  setPixel,
  floodFill,
  flipHorizontal,
  countFilledPixels,
  quantizeRgbaToGrid,
} from './pixelTools';
import { buildVoxelModel } from './voxelizer';
import { mergeVoxelsIntoBricks, buildBom } from './brickMerger';
import { analyzeSupports, addAutoSupports } from './supportAnalyzer';
import {
  DEFAULT_PRINT_SETTINGS,
  PRINTER_BEDS,
  generateBrickPlateStl,
  generateMonolithicStl,
  parseAndAnalyzeStl,
} from './stlGenerator';

test('color matching protects pure white, gray, and black from chromatic drift', () => {
  assert.equal(matchBrickColor(255, 255, 255).id, 'white');
  assert.equal(matchBrickColor(242, 240, 238).id, 'white');
  assert.equal(matchBrickColor(180, 182, 185).id, 'light_gray');
  assert.equal(matchBrickColor(95, 97, 100).id, 'dark_gray');
  assert.equal(matchBrickColor(15, 16, 18).id, 'black');
  assert.equal(matchBrickColor(220, 40, 35).id, 'red');
  assert.equal(matchBrickColor(245, 200, 30).id, 'yellow');
  assert.equal(matchBrickColor(30, 90, 180).id, 'blue');
});

test('hollow mode removes interior voxels while keeping solid outer shell', () => {
  const cat = PRESET_MODELS[0];
  const solid = buildVoxelModel(cat.grid, 'sculpture', false);
  const hollow = buildVoxelModel(cat.grid, 'sculpture', true);

  assert.ok(solid.voxels.length > 0, 'Solid model should contain voxels');
  assert.equal(hollow.solidVoxelCount, solid.voxels.length);
  assert.ok(
    hollow.voxels.length < solid.voxels.length,
    `Hollow (${hollow.voxels.length}) should have fewer voxels than solid (${solid.voxels.length})`
  );
  // Bottom layer should remain intact for print stability
  const solidBottom = solid.voxels.filter((v) => v.y === 0).length;
  const hollowBottom = hollow.voxels.filter((v) => v.y === 0).length;
  assert.equal(hollowBottom, solidBottom);
});

test('mug style builds open-top hollow cylindrical vessel with handle', () => {
  const mugPreset = PRESET_MODELS.find((p) => p.id === 'kupa-bardak')!;
  const solidMug = buildVoxelModel(mugPreset.grid, 'mug', false);
  const hollowMug = buildVoxelModel(mugPreset.grid, 'mug', true);

  assert.equal(hollowMug.style, 'mug');
  assert.ok(hollowMug.voxels.length < solidMug.voxels.length);
  // Center of top rim should be open when hollow
  const topY = hollowMug.height - 1;
  const centerX = Math.floor((hollowMug.depth - 1) / 2);
  const centerZ = Math.floor((hollowMug.depth - 1) / 2);
  const topCenterFilled = hollowMug.voxels.some(
    (v) => v.x === centerX && v.y === topY && v.z === centerZ
  );
  assert.equal(topCenterFilled, false, 'Hollow mug top center must be open');
});

test('interlocking brick merger produces multi-stud standard bricks instead of all 1x1', () => {
  const cat = PRESET_MODELS[0];
  const model = buildVoxelModel(cat.grid, 'figure', false);
  const bricks = mergeVoxelsIntoBricks(model);
  const bom = buildBom(bricks);

  // Total voxel area covered by bricks must exactly match model voxel count
  const coveredCells = bricks.reduce((acc, b) => acc + b.spanX * b.spanZ, 0);
  assert.equal(coveredCells, model.voxels.length);

  // Significant brick consolidation: fewer bricks than voxels
  assert.ok(
    bricks.length < model.voxels.length * 0.55,
    `Expected strong brick consolidation, got ${bricks.length} bricks for ${model.voxels.length} voxels`
  );

  // Must contain multi-stud bricks (e.g. 2x4, 2x2, 1x4, etc.)
  const multiStudCount = bricks.filter((b) => b.spanX * b.spanZ > 1).length;
  assert.ok(multiStudCount > 0, 'Should merge adjacent voxels into multi-stud bricks');

  // BOM total count matches bricks length
  const bomTotal = bom.reduce((acc, e) => acc + e.count, 0);
  assert.equal(bomTotal, bricks.length);
});

test('support analyzer detects floating parts and auto-supports resolve all issues', () => {
  // Construct a model with an intentionally floating piece at y = 4
  const model = {
    width: 6,
    height: 5,
    depth: 4,
    solidVoxelCount: 8,
    isHollow: false,
    style: 'figure' as const,
    voxels: [
      // Ground base at y=0
      { x: 0, y: 0, z: 0, colorId: 'red' },
      { x: 1, y: 0, z: 0, colorId: 'red' },
      { x: 0, y: 0, z: 1, colorId: 'red' },
      { x: 1, y: 0, z: 1, colorId: 'red' },
      // Floating brick at y=3, x=4
      { x: 4, y: 3, z: 1, colorId: 'yellow' },
      { x: 5, y: 3, z: 1, colorId: 'yellow' },
    ],
  };

  const bricks = mergeVoxelsIntoBricks(model);
  const reportBefore = analyzeSupports(model, bricks);
  assert.equal(reportBefore.hasIssues, true);
  assert.ok(reportBefore.floatingCount >= 1);

  const supportedModel = addAutoSupports(model, bricks);
  const supportedBricks = mergeVoxelsIntoBricks(supportedModel);
  const reportAfter = analyzeSupports(supportedModel, supportedBricks);

  assert.equal(reportAfter.hasIssues, false, 'Auto-supports must resolve floating parts');
  assert.ok(supportedModel.voxels.some((v) => v.isSupport), 'Support voxels should be tagged');
});

test('pixel editor tools: setPixel with mirror, floodFill, flipHorizontal, quantizer background removal', () => {
  let grid = createBlankGrid(8);
  grid = setPixel(grid, 1, 2, 'red', true);
  assert.equal(countFilledPixels(grid), 2);
  assert.equal(grid.cells[2 * 8 + 1], 'red');
  assert.equal(grid.cells[2 * 8 + 6], 'red');

  // Flood fill background null -> blue
  const filled = floodFill(grid, 0, 0, 'blue');
  assert.equal(countFilledPixels(filled), 64);

  // Horizontal flip
  let asym = createBlankGrid(4);
  asym = setPixel(asym, 0, 0, 'yellow', false);
  const flipped = flipHorizontal(asym);
  assert.equal(flipped.cells[0], null);
  assert.equal(flipped.cells[3], 'yellow');

  // Quantize synthetic RGBA image with solid white background and red center square
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inSquare = x >= 4 && x < 12 && y >= 4 && y < 12;
      rgba[idx] = inSquare ? 215 : 250;
      rgba[idx + 1] = inSquare ? 38 : 250;
      rgba[idx + 2] = inSquare ? 35 : 250;
      rgba[idx + 3] = 255;
    }
  }
  const quantized = quantizeRgbaToGrid(rgba, w, h, 16, {
    removeBackground: true,
    bgTolerance: 22,
    maxColors: 8,
    contrastBoost: 0.1,
  });
  const redCount = quantized.cells.filter((c) => c === 'red').length;
  const emptyCount = quantized.cells.filter((c) => c === null).length;
  assert.ok(redCount > 40, 'Foreground red square should survive background removal');
  assert.ok(emptyCount > 10, 'Uniform border background should be stripped to transparent');
});

test('Mode A brick plate STL and Mode B monolithic STL generate valid binary STLs with accurate analysis', () => {
  const cat = PRESET_MODELS[0];
  const solidModel = buildVoxelModel(cat.grid, 'figure', false);
  const hollowModel = buildVoxelModel(cat.grid, 'figure', true);
  const bricks = mergeVoxelsIntoBricks(solidModel);

  const orangeBricks = bricks.filter((b) => b.colorId === 'orange');
  assert.ok(orangeBricks.length > 0);

  // Mode A: Brick plate STL
  const plateBuf = generateBrickPlateStl(orangeBricks, DEFAULT_PRINT_SETTINGS, 'Turuncu Tabla');
  const plateAnalysis = parseAndAnalyzeStl(plateBuf, 'turuncu_tabla.stl', PRINTER_BEDS[1]);
  assert.ok(plateAnalysis.triangleCount > 100);
  assert.ok(plateAnalysis.widthMm > 10);
  assert.ok(plateAnalysis.heightMm > DEFAULT_PRINT_SETTINGS.brickHeightMm); // includes studs!
  assert.ok(plateAnalysis.volumeCm3 > 0.5);
  assert.ok(plateAnalysis.filamentGrams > 0.5);

  // Mode B: Monolithic STL (solid vs hollow)
  const monoSolidBuf = generateMonolithicStl(solidModel, 6.0, 'Solid Mono');
  const monoHollowBuf = generateMonolithicStl(hollowModel, 6.0, 'Hollow Mono');
  const solidAnalysis = parseAndAnalyzeStl(monoSolidBuf, 'solid.stl', PRINTER_BEDS[1]);
  const hollowAnalysis = parseAndAnalyzeStl(monoHollowBuf, 'hollow.stl', PRINTER_BEDS[1]);

  assert.ok(solidAnalysis.triangleCount > 100);
  assert.ok(solidAnalysis.fitsBed);
  assert.ok(
    hollowAnalysis.volumeCm3 < solidAnalysis.volumeCm3,
    `Hollow monolithic STL volume (${hollowAnalysis.volumeCm3.toFixed(2)}) must be smaller than solid (${solidAnalysis.volumeCm3.toFixed(2)})`
  );

  // Bed overflow detection on tiny bed
  const tinyBed = { id: 'tiny', name: 'Tiny', widthMm: 30, depthMm: 30, heightMm: 30 };
  const overflowCheck = parseAndAnalyzeStl(monoSolidBuf, 'solid.stl', tinyBed);
  assert.equal(overflowCheck.fitsBed, false);
  assert.ok(overflowCheck.overflowAxes.length > 0);
});

test('photo quantizer cleanly removes multi-tone gradient backdrop and stray corner clutter without leaking into subject', () => {
  const w = 64;
  const h = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      // Top half sky-blue gradient, bottom half tan floor backdrop
      let r = y < 34 ? 175 + Math.round((y / 34) * 20) : 210;
      let g = y < 34 ? 210 + Math.round((y / 34) * 15) : 190;
      let b = y < 34 ? 245 : 165;

      // Stray small corner clutter blob (top-left 3x3 green speck)
      if (x >= 2 && x <= 4 && y >= 2 && y <= 4) {
        r = 40;
        g = 150;
        b = 60;
      }

      // Main centered orange subject with subtle internal shading & black eyes
      const dx = x - 32;
      const dy = y - 34;
      const inBody = (dx * dx) / (15 * 15) + (dy * dy) / (18 * 18) <= 1.0;
      if (inBody) {
        // Gentle shading inside body should NOT cause background leak
        const shade = Math.round((dx / 15) * 14);
        r = Math.max(0, Math.min(255, 238 + shade));
        g = Math.max(0, Math.min(255, 112 + shade));
        b = Math.max(0, Math.min(255, 38 + shade));
        // Two black eyes
        const leftEye = Math.hypot(x - 26, y - 28) <= 2.3;
        const rightEye = Math.hypot(x - 38, y - 28) <= 2.3;
        if (leftEye || rightEye) {
          r = 18;
          g = 18;
          b = 20;
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  const grid = quantizeRgbaToGrid(rgba, w, h, 16, {
    removeBackground: true,
    bgTolerance: 22,
    maxColors: 8,
    contrastBoost: 0.15,
  });

  const orangeCount = grid.cells.filter((c) => c === 'orange').length;
  const greenCount = grid.cells.filter((c) => c === 'green').length;
  const skyCount = grid.cells.filter((c) => c === 'sky').length;
  const blackCount = grid.cells.filter((c) => c === 'black').length;

  assert.ok(orangeCount >= 70, `Expected solid orange subject (>=70 cells), got ${orangeCount}`);
  assert.equal(greenCount, 0, 'Stray corner clutter blob must be discarded');
  assert.equal(skyCount, 0, 'Sky background must be removed');
  assert.ok(blackCount >= 2, `Expected dark eyes to be preserved, got ${blackCount} black cells`);
});

test('voxelizer keeps grounded base solid and smooths Z depth cleanly', () => {
  const penguin = PRESET_MODELS[1];
  const model = buildVoxelModel(penguin.grid, 'figure', false);
  const baseVoxels = model.voxels.filter((v) => v.y === 0);
  const layer1Voxels = model.voxels.filter((v) => v.y === 1);
  assert.ok(baseVoxels.length > 0);
  // Check that every base column has at least 3 voxels of Z thickness for print stability
  const zCountsByX = new Map<number, number>();
  for (const v of baseVoxels) {
    zCountsByX.set(v.x, (zCountsByX.get(v.x) ?? 0) + 1);
  }
  for (const count of zCountsByX.values()) {
    assert.ok(count >= 3, `Expected grounded base thickness >= 3, got ${count}`);
  }
  assert.ok(layer1Voxels.length > 0);
});

test('transition thresholding smooths noisy color ripples while keeping crisp edges and clean 3D back face', () => {
  const w = 64;
  const h = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      // Clean white background
      let r = 252;
      let g = 252;
      let b = 252;

      const inHead = Math.hypot(x - 32, y - 32) <= 22;
      if (inHead) {
        // Checkerboard subtle JPEG/lighting ripple around orange boundary
        const ripple = ((x + y) % 2 === 0 ? 10 : -10);
        r = 225 + ripple;
        g = 112 + ripple;
        b = 42;
        // High-contrast black eye in interior
        if (Math.hypot(x - 25, y - 28) <= 2.4 || Math.hypot(x - 39, y - 28) <= 2.4) {
          r = 16;
          g = 16;
          b = 18;
        }
      }
      rgba[idx] = Math.max(0, Math.min(255, r));
      rgba[idx + 1] = Math.max(0, Math.min(255, g));
      rgba[idx + 2] = Math.max(0, Math.min(255, b));
      rgba[idx + 3] = 255;
    }
  }

  const grid = quantizeRgbaToGrid(rgba, w, h, 16, {
    removeBackground: true,
    bgTolerance: 22,
    maxColors: 8,
    contrastBoost: 0.15,
  });

  const uniqueColors = new Set(grid.cells.filter((c): c is string => c !== null));
  assert.ok(uniqueColors.has('black'), 'High-contrast eyes must survive transition thresholding');
  assert.ok(uniqueColors.size <= 3, `Noisy ripples should collapse into <=3 clean colors, got ${[...uniqueColors].join(',')}`);

  // Verify 3D model puts eyes on front face (z >= centerZ) and keeps back of head clean
  const model = buildVoxelModel(grid, 'figure', false);
  const centerZ = Math.floor(model.depth / 2);
  const frontBlack = model.voxels.filter((v) => v.colorId === 'black' && v.z >= centerZ).length;
  const backBlack = model.voxels.filter((v) => v.colorId === 'black' && v.z < centerZ).length;
  assert.ok(frontBlack > 0, 'Front face should display black eyes');
  assert.equal(backBlack, 0, 'Back of figurine head should not duplicate small isolated eyes');
});


