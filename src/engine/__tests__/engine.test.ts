import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModelFromGrid,
  buildModelFromRecipe,
  computeBrickPlasticVolumeMm3,
  detectOverhangs,
  ensureConnectivityAndGrounding,
  getBrickPhysicalDims,
  hollowVoxels,
  mergeVoxelsToBricks,
  normalizeVoxelGrid,
  parseVoxelKey,
  rasterizeRecipe,
  resampleVoxelGrid,
  voxelKey,
} from '../voxelEngine';
import { PLA_PALETTE, findNearestColor, quantizeGridColors } from '../palette';
import { PRESET_TEMPLATES } from '../presets';
import {
  computeColorPlateLayouts,
  computeColorPlateSummaries,
  computeMonolithicPrintMetrics,
  generateColorPlateStls,
  generateMonolithicStl,
  parseStlBuffer,
} from '../stlEngine';
import { generateBomCsv, generatePrintableBookletHtml } from '../exporters';
import {
  autoEnhancePhotoImageData,
  convertImageDataTo2DMosaicGrid,
  convertImageDataTo3DSculptureGrid,
  project3DGridTo2DMosaicGrid,
} from '../localImageTo3d';
import { generateLocal3DModelFromPrompt } from '../local3dGenerator';
import { sanitizeAndEnhanceAiRecipe } from '../aiRecipeSanitizer';
import { parseProjectFromJson, serializeProjectToJson } from '../projectStorage';
import { slugifyTurkish } from '../utils';
import {
  detectInitialLanguage,
  getLocalizedColorName,
  getLocalizedModelMeta,
  PALETTE_EN_NAMES,
  PRESET_EN_META,
} from '../../i18n/catalog';
import type { ModelRecipe, VoxelGrid } from '../types';
import {
  handleGenerateBrickModelRequest,
  handleHealthRequest,
  resolveEffectiveApiKey,
} from '../../server/brickAiHandler.ts';

test('PLA palette contains 36-40 realistic colors and nearest color matching works', () => {
  assert.ok(PLA_PALETTE.length >= 36 && PLA_PALETTE.length <= 40);
  const red = findNearestColor(215, 45, 35);
  assert.equal(red.id, 'red');
  const white = findNearestColor(250, 250, 248);
  assert.equal(white.id, 'white');
});

test('color quantization respects maxColors economy limit', () => {
  const voxels = new Map<string, string>();
  const colors = ['red', 'blue', 'yellow', 'green', 'orange', 'purple', 'pink', 'cyan', 'brown', 'black'];
  colors.forEach((c, idx) => {
    for (let k = 0; k < (10 - idx); k++) {
      voxels.set(voxelKey(idx, 0, k), c);
    }
  });
  const grid: VoxelGrid = { width: 10, height: 1, depth: 10, voxels };
  const quantized = quantizeGridColors(grid, 5);
  const uniqueColors = new Set(quantized.voxels.values());
  assert.ok(uniqueColors.size <= 5, `Expected <= 5 colors, got ${uniqueColors.size}`);
  assert.ok(uniqueColors.has('black'), 'High-contrast black accent should be preserved');
});

test('rasterizeRecipe supports add/carve operations and grounds model to y=0', () => {
  const recipe: ModelRecipe = {
    title: 'Test Küp',
    description: 'Test',
    style: 'voxel',
    scale: 'compact',
    parts: [
      { x0: 5, x1: 8, y0: 4, y1: 7, z0: 3, z1: 6, colorId: 'blue', operation: 'add' },
      { x0: 6, x1: 7, y0: 5, y1: 6, z0: 4, z1: 5, colorId: 'blue', operation: 'carve' },
    ],
    details: [{ x: 5, y: 7, z: 6, colorId: 'yellow' }],
  };
  const grid = rasterizeRecipe(recipe, 6);
  // 4x4x4 = 64 minus 2x2x2 = 8 -> 56 voxels
  assert.equal(grid.voxels.size, 56);
  assert.equal(grid.width, 4);
  assert.equal(grid.height, 4);
  assert.equal(grid.depth, 4);
  assert.equal(grid.voxels.get(voxelKey(0, 3, 3)), 'yellow');
});

test('ensureConnectivityAndGrounding bridges detached floating clusters', () => {
  const voxels = new Map<string, string>();
  // Grounded block at y = 0..1
  voxels.set(voxelKey(0, 0, 0), 'red');
  voxels.set(voxelKey(0, 1, 0), 'red');
  // Floating island at y = 4
  voxels.set(voxelKey(0, 4, 0), 'yellow');
  voxels.set(voxelKey(1, 4, 0), 'yellow');

  const grid = normalizeVoxelGrid(voxels);
  const fixed = ensureConnectivityAndGrounding(grid);

  // Bridge voxels should fill y=2 and y=3 at (0, *, 0)
  assert.ok(fixed.voxels.has(voxelKey(0, 2, 0)));
  assert.ok(fixed.voxels.has(voxelKey(0, 3, 0)));
  assert.ok(fixed.voxels.size >= 6);
});

test('hollowVoxels significantly reduces solid interior voxels while keeping outer shell', () => {
  // 8x8x8 solid cube = 512 voxels
  const voxels = new Map<string, string>();
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      for (let z = 0; z < 8; z++) {
        voxels.set(voxelKey(x, y, z), 'white');
      }
    }
  }
  const solid: VoxelGrid = { width: 8, height: 8, depth: 8, voxels };
  const hollowed = hollowVoxels(solid);

  assert.ok(hollowed.voxels.size < solid.voxels.size * 0.65, `Expected significant hollow savings, got ${hollowed.voxels.size} / ${solid.voxels.size}`);
  // Outer corner must still exist
  assert.ok(hollowed.voxels.has(voxelKey(0, 0, 0)));
  assert.ok(hollowed.voxels.has(voxelKey(7, 7, 7)));
  // Deep interior center should be removed
  assert.equal(hollowed.voxels.has(voxelKey(4, 3, 4)), false);
});

test('mergeVoxelsToBricks covers every voxel exactly once and alternates orientation per layer', () => {
  // 4x2x4 solid block (2 layers)
  const voxels = new Map<string, string>();
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 4; x++) {
      for (let z = 0; z < 4; z++) {
        voxels.set(voxelKey(x, y, z), 'red');
      }
    }
  }
  const grid: VoxelGrid = { width: 4, height: 2, depth: 4, voxels };
  const { bricks, layers } = mergeVoxelsToBricks(grid);

  // Layer 0 (even) -> two 4x2 bricks along X
  assert.equal(layers[0].length, 2);
  assert.equal(layers[0][0].sizeX, 4);
  assert.equal(layers[0][0].sizeZ, 2);

  // Layer 1 (odd) -> two 2x4 bricks along Z (cross-interlocking!)
  assert.equal(layers[1].length, 2);
  assert.equal(layers[1][0].sizeX, 2);
  assert.equal(layers[1][0].sizeZ, 4);

  // Verify exact 1:1 voxel coverage with zero overlap
  const covered = new Set<string>();
  for (const b of bricks) {
    for (let dx = 0; dx < b.sizeX; dx++) {
      for (let dz = 0; dz < b.sizeZ; dz++) {
        const k = voxelKey(b.x + dx, b.y, b.z + dz);
        assert.equal(covered.has(k), false, `Overlap at ${k}`);
        assert.equal(grid.voxels.get(k), b.colorId);
        covered.add(k);
      }
    }
  }
  assert.equal(covered.size, grid.voxels.size);
});

test('all 14 preset templates build cleanly and hollowing strictly saves PLA without ever increasing brick count', () => {
  assert.equal(PRESET_TEMPLATES.length, 14);
  for (const preset of PRESET_TEMPLATES) {
    assert.ok(preset.category.trim().length > 0, `${preset.name} should have a category`);
    const builtHollow = buildModelFromRecipe(preset.recipe, {
      hollowEnabled: true,
      pitchMm: 8,
      toleranceMm: 0.15,
      maxColors: 6,
    });
    const builtSolid = buildModelFromRecipe(preset.recipe, {
      hollowEnabled: false,
      pitchMm: 8,
      toleranceMm: 0.15,
      maxColors: 6,
    });
    assert.ok(builtHollow.bricks.length > 10, `${preset.name} should have bricks`);
    assert.ok(builtHollow.stats.layerCount >= 10, `${preset.name} should have real 3D height`);
    assert.ok(
      builtHollow.stats.voxelCount < builtSolid.stats.voxelCount,
      `${preset.name}: hollowing should remove interior voxels`,
    );
    assert.ok(
      builtHollow.stats.brickCount <= builtSolid.stats.brickCount,
      `${preset.name}: hollowing must NEVER increase brick count (hollow=${builtHollow.stats.brickCount} vs solid=${builtSolid.stats.brickCount})`,
    );
    assert.ok(
      builtHollow.stats.estimatedGramsPla < builtSolid.stats.estimatedGramsPla,
      `${preset.name}: hollowing must strictly reduce PLA grams (hollow=${builtHollow.stats.estimatedGramsPla}g vs solid=${builtSolid.stats.estimatedGramsPla}g)`,
    );

    // Verify hollowed shell stays 100% 6-connected (no floating upper shells or mid-air orphans)
    const visited = new Set<string>();
    const firstKey = builtHollow.finalGrid.voxels.keys().next().value!;
    const queue = [firstKey];
    visited.add(firstKey);
    while (queue.length > 0) {
      const curr = queue.pop()!;
      const [x, y, z] = parseVoxelKey(curr);
      for (const [dx, dy, dz] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ]) {
        const nk = voxelKey(x + dx, y + dy, z + dz);
        if (builtHollow.finalGrid.voxels.has(nk) && !visited.has(nk)) {
          visited.add(nk);
          queue.push(nk);
        }
      }
    }
    assert.equal(
      visited.size,
      builtHollow.finalGrid.voxels.size,
      `${preset.name}: hollowed shell must remain a single 6-connected structure`,
    );
  }
});

test('Mode A color plates never include auto-supports and produce valid binary STL', () => {
  const model = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, { hollowEnabled: true, pitchMm: 8 });
  const platesWithoutOpt = generateColorPlateStls(model, { pitchMm: 8, toleranceMm: 0.15 });
  const platesEvenIfFlagPassed = generateColorPlateStls(model, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: true, // Mode A MUST ignore this!
  });

  assert.equal(platesWithoutOpt.length, model.stats.colorCount);
  assert.equal(platesWithoutOpt[0].triangleCount, platesEvenIfFlagPassed[0].triangleCount);

  // Validate binary STL byte size = 84 + 50 * triangleCount
  const firstPlate = platesWithoutOpt[0];
  assert.equal(firstPlate.buffer.byteLength, 84 + firstPlate.triangleCount * 50);

  // Round-trip parse via parseStlBuffer
  const parsed = parseStlBuffer(firstPlate.buffer, 'test-plate.stl');
  assert.equal(parsed.triangleCount, firstPlate.triangleCount);
  assert.ok(parsed.sizeXMm > 0 && parsed.sizeYMm > 0 && parsed.sizeZMm > 0);
});

test('Mode B monolithic STL detects overhangs and adds support pillars only when enabled', () => {
  // Build an overhanging L-shape
  const voxels = new Map<string, string>();
  voxels.set(voxelKey(0, 0, 0), 'gray');
  voxels.set(voxelKey(0, 1, 0), 'gray');
  voxels.set(voxelKey(0, 2, 0), 'gray');
  voxels.set(voxelKey(1, 2, 0), 'gray'); // Overhang at (1, 2, 0)
  voxels.set(voxelKey(2, 2, 0), 'gray'); // Overhang at (2, 2, 0)

  const grid = normalizeVoxelGrid(voxels);
  const overhangs = detectOverhangs(grid);
  assert.equal(overhangs.length, 2);

  const model = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, { hollowEnabled: true, pitchMm: 8 });
  assert.ok(model.overhangs.length > 0, 'Minecraft chicken has wing/beak/body overhangs');

  const monoNoSupport = generateMonolithicStl(model, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: false,
  });
  const monoWithSupport = generateMonolithicStl(model, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: true,
  });

  assert.equal(monoNoSupport.supportPillarCount, 0);
  assert.ok(monoWithSupport.supportPillarCount > 0);
  assert.ok(monoWithSupport.triangleCount > monoNoSupport.triangleCount);
  assert.equal(monoWithSupport.buffer.byteLength, 84 + monoWithSupport.triangleCount * 50);
});

test('CSV BOM and printable HTML booklet exporters produce valid Turkish outputs with PLA totals', () => {
  const model = buildModelFromRecipe(PRESET_TEMPLATES[1].recipe, {
    hollowEnabled: true,
    pitchMm: 8,
    toleranceMm: 0.15,
  });
  const csv = generateBomCsv(model);
  assert.ok(
    csv.startsWith('\uFEFFRenk;Renk Kodu;Parça Ölçüsü;Adet;Parça Başına Çivi;Toplam Çivi;Tahmini PLA (g)'),
  );
  const lines = csv.split('\n');
  assert.equal(lines.length, model.bom.length + 2, 'CSV should include header, BOM rows, and TOPLAM footer');
  assert.ok(lines[lines.length - 1].startsWith('"TOPLAM";'));

  const html = generatePrintableBookletHtml(model);
  assert.ok(html.includes('<!doctype html>'));
  assert.ok(html.includes(model.title));
  assert.ok(html.includes('Katman 1 /'));
  assert.ok(html.includes('TOPLAM'));
  assert.ok(html.includes('<svg'));
});

test('convertImageDataTo2DMosaicGrid builds strictly flat 1-layer brick mosaic preserving image colors', () => {
  // 40x40 RGBA image with 4 distinct color quadrants: Red, Blue, Yellow, Green
  const w = 40;
  const h = 40;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      let rgb: [number, number, number];
      if (y < 20 && x < 20) rgb = [215, 40, 30]; // Red (top-left)
      else if (y < 20 && x >= 20) rgb = [25, 95, 200]; // Blue (top-right)
      else if (y >= 20 && x < 20) rgb = [245, 205, 30]; // Yellow (bottom-left)
      else rgb = [35, 145, 55]; // Green (bottom-right)
      data[idx] = rgb[0];
      data[idx + 1] = rgb[1];
      data[idx + 2] = rgb[2];
      data[idx + 3] = 255;
    }
  }

  const grid = convertImageDataTo2DMosaicGrid({ width: w, height: h, data }, 'compact', 6);
  assert.equal(grid.height, 1, 'Mosaic must be strictly 2D (height === 1)');
  assert.equal(grid.width, 18);
  assert.equal(grid.depth, 18);
  assert.equal(grid.voxels.size, 18 * 18);

  // Every voxel must lie on y = 0
  for (const key of grid.voxels.keys()) {
    const [, y] = parseVoxelKey(key);
    assert.equal(y, 0);
  }

  // Distinct quadrant colors preserved
  const topLeft = grid.voxels.get(voxelKey(2, 0, 2));
  const topRight = grid.voxels.get(voxelKey(15, 0, 2));
  const bottomLeft = grid.voxels.get(voxelKey(2, 0, 15));
  const bottomRight = grid.voxels.get(voxelKey(15, 0, 15));
  assert.equal(new Set([topLeft, topRight, bottomLeft, bottomRight]).size, 4);

  // Full brick build produces 1 layer, merges into larger bricks, and has zero overhangs
  const built = buildModelFromGrid(
    grid,
    { title: 'Test Mozaik', description: '2B test' },
    { hollowEnabled: true, pitchMm: 8 },
  );
  assert.equal(built.stats.layerCount, 1);
  assert.equal(built.overhangs.length, 0);
  assert.ok(built.stats.brickCount < built.stats.voxelCount, 'Adjacent same-color studs should merge into bricks');
});

test('convertImageDataTo2DMosaicGrid skips transparent pixels on transparent PNGs', () => {
  const w = 36;
  const h = 36;
  const data = new Uint8ClampedArray(w * h * 4); // starts all transparent (a = 0)
  // Draw an opaque orange square in the center (12..24)
  for (let y = 12; y < 24; y++) {
    for (let x = 12; x < 24; x++) {
      const idx = (y * w + x) * 4;
      data[idx] = 240;
      data[idx + 1] = 125;
      data[idx + 2] = 25;
      data[idx + 3] = 255;
    }
  }

  const grid = convertImageDataTo2DMosaicGrid({ width: w, height: h, data }, 'compact', 6);
  assert.equal(grid.height, 1);
  assert.ok(grid.width <= 8 && grid.depth <= 8, 'Transparent margin should be trimmed cleanly');
  assert.ok(grid.voxels.size > 0);
});

test('BOM, Color Plates, and Model Stats reconcile 100% on brick count, studs, colors, and PLA grams across all 14 presets', () => {
  const opts = { hollowEnabled: true, pitchMm: 8, toleranceMm: 0.15, maxColors: 6 };
  for (const preset of PRESET_TEMPLATES) {
    const model = buildModelFromRecipe(preset.recipe, opts);
    const plateSummaries = computeColorPlateSummaries(model, {
      pitchMm: opts.pitchMm,
      toleranceMm: opts.toleranceMm,
    });

    const bomBricks = model.bom.reduce((s, r) => s + r.count, 0);
    const bomStuds = model.bom.reduce((s, r) => s + r.count * r.studsPerBrick, 0);
    const bomGrams = model.bom.reduce((s, r) => s + r.estimatedGramsPla, 0);

    const plateBricks = plateSummaries.reduce((s, p) => s + p.brickCount, 0);
    const plateStuds = plateSummaries.reduce((s, p) => s + p.totalStuds, 0);
    const plateGrams = plateSummaries.reduce((s, p) => s + p.estimatedGramsPla, 0);

    assert.equal(bomBricks, model.stats.brickCount, `${preset.name}: BOM bricks !== model brickCount`);
    assert.equal(plateBricks, model.stats.brickCount, `${preset.name}: Plate bricks !== model brickCount`);
    assert.equal(bomStuds, model.stats.voxelCount, `${preset.name}: BOM studs !== model voxelCount`);
    assert.equal(plateStuds, model.stats.voxelCount, `${preset.name}: Plate studs !== model voxelCount`);
    assert.equal(plateSummaries.length, model.stats.colorCount, `${preset.name}: Plate count !== colorCount`);
    assert.ok(model.stats.colorCount <= opts.maxColors, `${preset.name}: exceeded maxColors`);
    assert.ok(
      Math.abs(bomGrams - model.stats.estimatedGramsPla) <= 0.6,
      `${preset.name}: BOM grams (${bomGrams}) drifted from model grams (${model.stats.estimatedGramsPla})`,
    );
    assert.ok(
      Math.abs(plateGrams - model.stats.estimatedGramsPla) <= 0.6,
      `${preset.name}: Plate grams (${plateGrams}) drifted from model grams (${model.stats.estimatedGramsPla})`,
    );

    // Every plate's breakdown must sum to its brickCount
    for (const plate of plateSummaries) {
      const breakdownCount = plate.breakdown.reduce((s, b) => s + b.count, 0);
      assert.equal(breakdownCount, plate.brickCount, `${preset.name} ${plate.colorName}: breakdown mismatch`);
    }
  }
});

test('Analytical PLA brick volume matches actual binary STL signed-tetrahedron mesh volume within 3%', () => {
  const model = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, {
    hollowEnabled: true,
    pitchMm: 8,
    toleranceMm: 0.15,
    maxColors: 6,
  });
  const plates = generateColorPlateStls(model, { pitchMm: 8, toleranceMm: 0.15 });
  assert.ok(plates.length > 0);

  let totalParsedGrams = 0;
  for (const plate of plates) {
    const parsed = parseStlBuffer(plate.buffer, `${plate.colorId}.stl`);
    // Analytical volume vs actual STL mesh signed volume
    const relDiff = Math.abs(parsed.volumeCm3 - plate.estimatedVolumeCm3) / plate.estimatedVolumeCm3;
    assert.ok(
      relDiff < 0.03,
      `Plate ${plate.colorName}: analytical ${plate.estimatedVolumeCm3} cm3 vs STL mesh ${parsed.volumeCm3} cm3 (diff ${(relDiff * 100).toFixed(2)}%)`,
    );
    // Parsed Mode A plate must not be under-estimated by monolithic infill multiplier
    const gramsDiff = Math.abs(parsed.estimatedGramsPla - plate.estimatedGramsPla) / plate.estimatedGramsPla;
    assert.ok(
      gramsDiff < 0.04,
      `Plate ${plate.colorName}: parsed PLA ${parsed.estimatedGramsPla}g vs plate PLA ${plate.estimatedGramsPla}g`,
    );
    totalParsedGrams += parsed.estimatedGramsPla;
  }

  assert.ok(
    Math.abs(totalParsedGrams - model.stats.estimatedGramsPla) / model.stats.estimatedGramsPla < 0.04,
    `Total parsed STL PLA (${totalParsedGrams.toFixed(1)}g) should match model PLA (${model.stats.estimatedGramsPla}g)`,
  );

  // Sanity check single 2x4 standard brick weight at 8mm pitch (~2.7–3.2 g in thin-walled printable PLA)
  const brick2x4Cm3 = computeBrickPlasticVolumeMm3(2, 4, 8, 0.15) / 1000;
  const brick2x4Grams = brick2x4Cm3 * 1.24;
  assert.ok(brick2x4Grams >= 2.3 && brick2x4Grams <= 3.5, `Expected realistic 2x4 PLA weight, got ${brick2x4Grams.toFixed(2)}g`);
});

test('Hollowing a solid cube does not create false exterior overhangs', () => {
  const voxels = new Map<string, string>();
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      for (let z = 0; z < 8; z++) {
        voxels.set(voxelKey(x, y, z), 'white');
      }
    }
  }
  const solidGrid: VoxelGrid = { width: 8, height: 8, depth: 8, voxels };
  const built = buildModelFromGrid(
    solidGrid,
    { title: 'Dolu Küp', description: 'Küp testi' },
    { hollowEnabled: true, pitchMm: 8, toleranceMm: 0.15 },
  );
  const hollowSavedPct = (built.stats.hollowedSavedCount / built.stats.rawVoxelCount) * 100;
  assert.ok(hollowSavedPct > 30, 'Hollowing should still save >30% on 8x8x8 cube');
  assert.equal(built.overhangs.length, 0, 'Hollowed interior ceiling must NOT be reported as exterior overhang');
});

test('parseStlBuffer rejects corrupt NUL-containing buffers cleanly', () => {
  const corrupt = new Uint8Array(200);
  corrupt.set(new TextEncoder().encode('solid fake\n'));
  // Embed NUL bytes so it is neither valid binary length nor valid ASCII text
  corrupt[20] = 0;
  corrupt[21] = 0;
  assert.throws(
    () => parseStlBuffer(corrupt.buffer, 'corrupt.stl'),
    /okunamadı|Geçersiz/i,
  );
});

test('generatePrintableBookletHtml escapes HTML entities including single quotes', () => {
  const voxels = new Map<string, string>();
  voxels.set(voxelKey(0, 0, 0), 'red');
  const model = buildModelFromGrid(
    { width: 1, height: 1, depth: 1, voxels },
    {
      title: `Brick'kitchen <script>alert("x")</script>`,
      description: `O'Brien & Co <test>`,
    },
    { hollowEnabled: false, pitchMm: 8, toleranceMm: 0.15 },
  );
  const html = generatePrintableBookletHtml(model);
  assert.equal(html.includes('<script>alert'), false);
  assert.ok(html.includes('Brick&#39;kitchen &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'));
  assert.ok(html.includes('O&#39;Brien &amp; Co &lt;test&gt;'));
});

test('ensureConnectivityAndGrounding unifies multiple floating islands into one 6-connected structure', () => {
  const voxels = new Map<string, string>();
  // Grounded 6x6x2 base
  for (let x = 0; x < 6; x++) {
    for (let z = 0; z < 6; z++) {
      voxels.set(voxelKey(x, 0, z), 'gray');
      voxels.set(voxelKey(x, 1, z), 'gray');
    }
  }
  // Floating island 1
  for (let x = 0; x < 3; x++) {
    for (let z = 0; z < 3; z++) {
      voxels.set(voxelKey(x, 5, z), 'red');
    }
  }
  // Floating island 2
  for (let x = 4; x < 7; x++) {
    for (let z = 4; z < 7; z++) {
      voxels.set(voxelKey(x, 7, z), 'blue');
    }
  }

  const fixed = ensureConnectivityAndGrounding(normalizeVoxelGrid(voxels));
  const visited = new Set<string>();
  const firstKey = fixed.voxels.keys().next().value!;
  const stack = [firstKey];
  visited.add(firstKey);
  while (stack.length > 0) {
    const curr = stack.pop()!;
    const [x, y, z] = parseVoxelKey(curr);
    for (const [dx, dy, dz] of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ]) {
      const nk = voxelKey(x + dx, y + dy, z + dz);
      if (fixed.voxels.has(nk) && !visited.has(nk)) {
        visited.add(nk);
        stack.push(nk);
      }
    }
  }
  assert.equal(visited.size, fixed.voxels.size, 'All islands should be merged into a single connected component');
});

test('Mode B monolithic STL with ground-level supports parses cleanly with finite bounds', () => {
  const model = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, { hollowEnabled: true, pitchMm: 8 });
  const mono = generateMonolithicStl(model, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: true,
  });
  const parsed = parseStlBuffer(mono.buffer, 'mono-supported.stl');
  assert.equal(parsed.triangleCount, mono.triangleCount);
  assert.ok(Number.isFinite(parsed.sizeXMm) && parsed.sizeXMm > 0);
  assert.ok(Number.isFinite(parsed.sizeYMm) && parsed.sizeYMm > 0);
  assert.ok(Number.isFinite(parsed.sizeZMm) && parsed.sizeZMm > 0);
  assert.ok(parsed.volumeCm3 > 0);
});

test('3D modular brick models omit dovetail side-locks while preserving vertically grounded layer ordering', () => {
  const chicken = PRESET_TEMPLATES[0];
  const withLocks = buildModelFromRecipe(chicken.recipe, {
    hollowEnabled: true,
    sideLocksEnabled: true,
    pitchMm: 8,
    toleranceMm: 0.15,
    maxColors: 6,
  });

  assert.equal(withLocks.stats.needsSideLocks, false, '3D models must not require dovetail side-locks');
  assert.equal(withLocks.stats.sideLockPairCount, 0, '3D models must attach zero dovetail side-locks');
  for (const b of withLocks.bricks) {
    assert.equal(b.sideLocks.length, 0);
  }

  // Layer 5 (index 4): vertically supported cantilever belly bricks must be ordered first
  const layer5 = withLocks.layers[4] ?? [];
  assert.ok(layer5.length >= 4);
  assert.equal(layer5[0].hasVerticalSupport, true);
});

test('2D projected mosaics attach 1:1 reciprocal dovetail side-locks strictly ordered slots before tabs across all 14 presets', () => {
  const OPPOSITE: Record<string, string> = { 'x-': 'x+', 'x+': 'x-', 'z-': 'z+', 'z+': 'z-' };

  for (const preset of PRESET_TEMPLATES) {
    const raw3d = rasterizeRecipe(preset.recipe, 6);
    const mosaic2d = project3DGridTo2DMosaicGrid(raw3d, 6);
    const model = buildModelFromGrid(
      mosaic2d,
      { title: `${preset.name} (2B)`, description: '2B test' },
      {
        hollowEnabled: false,
        sideLocksEnabled: true,
        pitchMm: 8,
        toleranceMm: 0.15,
      },
    );

    assert.equal(model.stats.layerCount, 1);
    assert.equal(model.stats.needsSideLocks, model.bricks.length > 1);

    const byId = new Map(model.bricks.map((b) => [b.id, b]));
    let totalSlots = 0;
    let totalTabs = 0;

    for (const brick of model.bricks) {
      for (const lock of brick.sideLocks) {
        const partner = byId.get(lock.partnerBrickId);
        assert.ok(partner, `${preset.name}: missing sideLock partner ${lock.partnerBrickId}`);
        assert.equal(partner.y, 0);

        const expectedKind = lock.kind === 'slot' ? 'tab' : 'slot';
        const expectedDir = OPPOSITE[lock.dir];
        const reciprocal = partner.sideLocks.find(
          (pl) => pl.partnerBrickId === brick.id && pl.kind === expectedKind && pl.dir === expectedDir,
        );
        assert.ok(
          reciprocal,
          `${preset.name}: lock ${lock.kind} on ${brick.id} lacks reciprocal ${expectedKind} on ${partner.id}`,
        );

        if (lock.kind === 'slot') {
          totalSlots++;
          assert.ok(
            brick.indexInLayer < partner.indexInLayer,
            `${preset.name} 2B: anchor slot brick #${brick.indexInLayer} must precede tab brick #${partner.indexInLayer}`,
          );
        } else {
          totalTabs++;
        }
      }
    }

    assert.equal(totalSlots, totalTabs, `${preset.name}: slot count must equal tab count`);
    assert.equal(totalSlots, model.stats.sideLockPairCount, `${preset.name}: sideLockPairCount mismatch`);
  }
});

test('2D dovetail STL adds printable lock geometry and reconciles signed-tetrahedron mesh volume within 3%', () => {
  const mosaicGrid = project3DGridTo2DMosaicGrid(rasterizeRecipe(PRESET_TEMPLATES[0].recipe, 6), 6);
  const withLocks = buildModelFromGrid(
    mosaicGrid,
    { title: '2B Kilit Testi', description: '2B' },
    {
      hollowEnabled: false,
      sideLocksEnabled: true,
      pitchMm: 8,
      toleranceMm: 0.15,
    },
  );
  const withoutLocks = buildModelFromGrid(
    mosaicGrid,
    { title: '2B Kilitsiz Testi', description: '2B' },
    {
      hollowEnabled: false,
      sideLocksEnabled: false,
      pitchMm: 8,
      toleranceMm: 0.15,
    },
  );

  const platesWith = generateColorPlateStls(withLocks, { pitchMm: 8, toleranceMm: 0.15 });
  const platesWithout = generateColorPlateStls(withoutLocks, { pitchMm: 8, toleranceMm: 0.15 });

  const trisWith = platesWith.reduce((s, p) => s + p.triangleCount, 0);
  const trisWithout = platesWithout.reduce((s, p) => s + p.triangleCount, 0);
  assert.ok(
    trisWith > trisWithout,
    `Expected 2D dovetail STL (${trisWith} tris) to have more triangles than plain STL (${trisWithout} tris)`,
  );

  for (const plate of platesWith) {
    const parsed = parseStlBuffer(plate.buffer, `${plate.colorId}.stl`);
    assert.equal(parsed.triangleCount, plate.triangleCount);
    const relDiff = Math.abs(parsed.volumeCm3 - plate.estimatedVolumeCm3) / plate.estimatedVolumeCm3;
    assert.ok(
      relDiff < 0.03,
      `Locked 2D plate ${plate.colorName}: analytical ${plate.estimatedVolumeCm3}cm3 vs STL ${parsed.volumeCm3}cm3 (diff ${(relDiff * 100).toFixed(2)}%)`,
    );
  }
});

test('rasterizeRecipe ignores malformed non-finite part and detail coordinates cleanly', () => {
  const recipe: ModelRecipe = {
    title: 'Bozuk Tarif Testi',
    description: 'NaN koruma testi',
    style: 'voxel',
    scale: 'compact',
    parts: [
      { x0: 0, x1: 2, y0: 0, y1: 1, z0: 0, z1: 2, colorId: 'red', operation: 'add' },
      { x0: Number.NaN, x1: 4, y0: 0, y1: 2, z0: 0, z1: 2, colorId: 'blue', operation: 'add' },
      { x0: 0, x1: Number.POSITIVE_INFINITY, y0: 0, y1: 1, z0: 0, z1: 1, colorId: 'green', operation: 'add' },
    ],
    details: [
      { x: 1, y: 1, z: 2, colorId: 'black' },
      { x: Number.NaN, y: 1, z: 2, colorId: 'yellow' },
    ],
  };

  const grid = rasterizeRecipe(recipe, 6);
  assert.equal(grid.width, 3);
  assert.equal(grid.height, 2);
  assert.equal(grid.depth, 3);
  assert.equal(grid.voxels.size, 18);
  assert.equal(grid.voxels.get(voxelKey(1, 1, 2)), 'black');
  for (const key of grid.voxels.keys()) {
    assert.equal(key.includes('NaN'), false, `Unexpected NaN key: ${key}`);
  }
});

test('parseStlBuffer parses valid ASCII STL cube with accurate bounding box and volume', () => {
  // 10mm x 10mm x 10mm cube (12 triangles, 1.0 cm³)
  const tris: Array<[[number, number, number], [number, number, number], [number, number, number]]> = [
    [[0, 0, 10], [10, 0, 10], [10, 10, 10]],
    [[0, 0, 10], [10, 10, 10], [0, 10, 10]],
    [[0, 10, 0], [10, 10, 0], [10, 0, 0]],
    [[0, 10, 0], [10, 0, 0], [0, 0, 0]],
    [[0, 0, 0], [10, 0, 0], [10, 0, 10]],
    [[0, 0, 0], [10, 0, 10], [0, 0, 10]],
    [[10, 10, 0], [0, 10, 0], [0, 10, 10]],
    [[10, 10, 0], [0, 10, 10], [10, 10, 10]],
    [[0, 10, 0], [0, 0, 0], [0, 0, 10]],
    [[0, 10, 0], [0, 0, 10], [0, 10, 10]],
    [[10, 0, 0], [10, 10, 0], [10, 10, 10]],
    [[10, 0, 0], [10, 10, 10], [10, 0, 10]],
  ];
  const ascii = [
    'solid cube',
    ...tris.map(
      ([a, b, c]) =>
        `facet normal 0 0 0\n  outer loop\n    vertex ${a.join(' ')}\n    vertex ${b.join(' ')}\n    vertex ${c.join(' ')}\n  endloop\nendfacet`,
    ),
    'endsolid cube',
  ].join('\n');

  const bytes = new TextEncoder().encode(ascii);
  const parsed = parseStlBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), 'cube.stl');
  assert.equal(parsed.triangleCount, 12);
  assert.equal(parsed.sizeXMm, 10);
  assert.equal(parsed.sizeYMm, 10);
  assert.equal(parsed.sizeZMm, 10);
  assert.ok(Math.abs(parsed.volumeCm3 - 1.0) < 0.01, `Expected 1.0 cm3, got ${parsed.volumeCm3}`);
});

test('buildModelFromGrid with skipConnectivity matches full pipeline on already-connected grids', () => {
  const raw = rasterizeRecipe(PRESET_TEMPLATES[2].recipe, 6);
  const connected = ensureConnectivityAndGrounding(raw);
  const full = buildModelFromGrid(raw, { title: 'Test', description: 'Desc' }, { hollowEnabled: true, sideLocksEnabled: true });
  const fast = buildModelFromGrid(
    connected,
    { title: 'Test', description: 'Desc' },
    { hollowEnabled: true, sideLocksEnabled: true, skipConnectivity: true },
  );
  assert.equal(fast.stats.brickCount, full.stats.brickCount);
  assert.equal(fast.stats.voxelCount, full.stats.voxelCount);
  assert.equal(fast.stats.estimatedGramsPla, full.stats.estimatedGramsPla);
  assert.equal(fast.stats.sideLockPairCount, full.stats.sideLockPairCount);
});

test('2D mosaic separates every color onto its own Mode A STL plate and interlocks all pieces via acyclic dovetail side-locks', () => {
  // 2-color flag-like 2D mosaic: left half red, right half white (12x8)
  const voxels = new Map<string, string>();
  for (let z = 0; z < 8; z++) {
    for (let x = 0; x < 12; x++) {
      voxels.set(voxelKey(x, 0, z), x < 6 ? 'red' : 'white');
    }
  }
  const grid: VoxelGrid = { width: 12, height: 1, depth: 8, voxels };
  const locked = buildModelFromGrid(
    grid,
    { title: 'Kırmızı Beyaz 2B Bayrak', description: '2B kilit testi' },
    { hollowEnabled: true, sideLocksEnabled: true, pitchMm: 8, toleranceMm: 0.15 },
  );
  const unlocked = buildModelFromGrid(
    grid,
    { title: 'Kırmızı Beyaz 2B Bayrak', description: '2B kilitsiz testi' },
    { hollowEnabled: true, sideLocksEnabled: false, pitchMm: 8, toleranceMm: 0.15 },
  );

  assert.equal(locked.stats.layerCount, 1);
  assert.equal(unlocked.stats.sideLockPairCount, 0);
  assert.ok(locked.stats.sideLockPairCount >= locked.bricks.length - 1, 'Every 2D brick after anchor must be side-locked');

  const OPPOSITE: Record<string, string> = { 'x-': 'x+', 'x+': 'x-', 'z-': 'z+', 'z+': 'z-' };
  const byId = new Map(locked.bricks.map((b) => [b.id, b]));
  let crossColorPairs = 0;

  for (const brick of locked.bricks) {
    assert.ok(brick.sideLocks.length > 0, `2D brick ${brick.id} should be connected by at least one side-lock`);
    for (const lock of brick.sideLocks) {
      const partner = byId.get(lock.partnerBrickId);
      assert.ok(partner, `Missing partner ${lock.partnerBrickId}`);
      const expectedKind = lock.kind === 'slot' ? 'tab' : 'slot';
      const reciprocal = partner.sideLocks.find(
        (pl) => pl.partnerBrickId === brick.id && pl.kind === expectedKind && pl.dir === OPPOSITE[lock.dir],
      );
      assert.ok(reciprocal, `Lock ${lock.kind} on ${brick.id} missing reciprocal on ${partner.id}`);
      if (lock.kind === 'slot') {
        assert.ok(
          brick.indexInLayer < partner.indexInLayer,
          `2D slot brick #${brick.indexInLayer} must precede tab brick #${partner.indexInLayer}`,
        );
        if (brick.colorId !== partner.colorId) crossColorPairs++;
      }
    }
  }
  assert.ok(crossColorPairs >= 2, `Expected cross-color red<->white dovetail locks, got ${crossColorPairs}`);

  // Mode A STL plates must separate red and white cleanly and parse with accurate mesh volume
  const plates = generateColorPlateStls(locked, { pitchMm: 8, toleranceMm: 0.15 });
  assert.equal(plates.length, 2, 'Red and white must export as 2 separate color plates');
  const plateColors = new Set(plates.map((p) => p.colorId));
  assert.ok(plateColors.has('red') && plateColors.has('white'));

  for (const plate of plates) {
    const parsed = parseStlBuffer(plate.buffer, `${plate.colorId}.stl`);
    assert.equal(parsed.triangleCount, plate.triangleCount);
    const relDiff = Math.abs(parsed.volumeCm3 - plate.estimatedVolumeCm3) / plate.estimatedVolumeCm3;
    assert.ok(
      relDiff < 0.04,
      `2D locked plate ${plate.colorId}: analytical ${plate.estimatedVolumeCm3}cm3 vs STL ${parsed.volumeCm3}cm3 (${(relDiff * 100).toFixed(2)}%)`,
    );
  }
});

test('convertImageDataTo3DSculptureGrid generates grounded volumetric 3D brick sculpture from image without AI', () => {
  // 48x48 opaque image with white studio backdrop and a centered orange character with black eyes
  const w = 48;
  const h = 48;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inSubject = x >= 12 && x < 36 && y >= 8 && y < 42;
      const isEye = (y >= 16 && y <= 19) && ((x >= 17 && x <= 19) || (x >= 28 && x <= 30));
      let rgb: [number, number, number] = [250, 250, 248]; // white backdrop
      if (inSubject) rgb = [240, 120, 30]; // orange body
      if (isEye) rgb = [20, 20, 22]; // black eyes
      data[idx] = rgb[0];
      data[idx + 1] = rgb[1];
      data[idx + 2] = rgb[2];
      data[idx + 3] = 255;
    }
  }

  const grid3d = convertImageDataTo3DSculptureGrid({ width: w, height: h, data }, 'chibi', 'balanced', 6);
  assert.ok(grid3d.height >= 10, `Expected real 3D height >= 10, got ${grid3d.height}`);
  assert.ok(grid3d.depth >= 4, `Expected real 3D depth >= 4, got ${grid3d.depth}`);
  assert.ok(grid3d.width >= 8, `Expected width >= 8, got ${grid3d.width}`);

  const built = buildModelFromGrid(
    grid3d,
    { title: 'Yerel 3B Test', description: 'Görselden 3B' },
    { hollowEnabled: true, sideLocksEnabled: true, pitchMm: 8, toleranceMm: 0.15 },
  );
  assert.ok(built.stats.layerCount >= 10);
  assert.ok(built.stats.brickCount >= 20);
  assert.ok(built.stats.colorCount <= 6);
});

test('project3DGridTo2DMosaicGrid converts any 3D model into a color-separated side-locked 2D mosaic', () => {
  const raw3d = rasterizeRecipe(PRESET_TEMPLATES[0].recipe, 6);
  const mosaic2d = project3DGridTo2DMosaicGrid(raw3d, 6);
  assert.equal(mosaic2d.height, 1);
  assert.equal(mosaic2d.width, raw3d.width);
  assert.equal(mosaic2d.depth, raw3d.height);

  const built2d = buildModelFromGrid(
    mosaic2d,
    { title: 'Tavuk 2B', description: '2B projeksiyon' },
    { hollowEnabled: true, sideLocksEnabled: true, pitchMm: 8, toleranceMm: 0.15 },
  );
  assert.equal(built2d.stats.layerCount, 1);
  assert.ok(built2d.stats.colorCount >= 3);
  assert.ok(built2d.stats.sideLockPairCount >= built2d.bricks.length - 1);
});

test('generateLocal3DModelFromPrompt creates valid grounded 3D models offline for matched, extra, and arbitrary Turkish prompts', () => {
  const prompts = [
    { prompt: 'mavi kedi', expectColor: 'blue' },
    { prompt: 'kırmızı yarış arabası', expectColor: 'red' },
    { prompt: 'sevimli yavru köpek', expectColor: 'tan' },
    { prompt: 'mor gitar çalan kahraman', expectColor: 'purple' },
  ];

  for (const tc of prompts) {
    const recipe = generateLocal3DModelFromPrompt({
      prompt: tc.prompt,
      style: 'blockfig',
      scale: 'balanced',
      maxColors: 6,
    });
    const model = buildModelFromRecipe(recipe, {
      hollowEnabled: true,
      sideLocksEnabled: true,
      pitchMm: 8,
      toleranceMm: 0.15,
      maxColors: 6,
    });
    assert.ok(model.stats.layerCount >= 7, `${tc.prompt}: expected multi-layer 3D height, got ${model.stats.layerCount}`);
    assert.ok(model.stats.depthStuds >= 4, `${tc.prompt}: expected real 3D depth, got ${model.stats.depthStuds}`);
    assert.ok(model.bricks.length >= 15, `${tc.prompt}: expected >= 15 bricks`);
    assert.ok(
      model.bom.some((b) => b.colorId === tc.expectColor),
      `${tc.prompt}: expected color ${tc.expectColor} in BOM`,
    );
  }
});

test('perceptual Oklab matching preserves true hues under 3D shading and separates dark hair/indigo/silver', () => {
  // Shaded teal shirt pixel must stay teal instead of shifting to dark_green or anthracite
  assert.equal(findNearestColor(0, 116, 116).id, 'teal');
  assert.equal(findNearestColor(0, 82, 82).id, 'teal');
  // Dark brown hair stays warm dark_brown instead of charcoal black
  assert.equal(findNearestColor(42, 28, 12).id, 'dark_brown');
  // Indigo pants stay indigo
  assert.equal(findNearestColor(45, 37, 110).id, 'indigo');
  // Silver sword blade stays neutral silver_gray
  assert.equal(findNearestColor(155, 155, 155).id, 'silver_gray');
});

test('smart perceptual quantization collapses near-duplicate shades before dropping distinct hues or white eyes', () => {
  const voxels = new Map<string, string>();
  const addBlock = (colorId: string, count: number, offset: number) => {
    for (let i = 0; i < count; i++) {
      voxels.set(voxelKey(offset + (i % 10), Math.floor(i / 10), 0), colorId);
    }
  };
  // Near-duplicate darks & browns + distinct teal, indigo, skin, and small white eyes
  addBlock('black', 60, 0);
  addBlock('anthracite', 55, 10);
  addBlock('dark_brown', 50, 20);
  addBlock('brown', 52, 30);
  addBlock('teal', 48, 40);
  addBlock('indigo', 46, 50);
  addBlock('light_brown', 38, 60);
  addBlock('white', 4, 70);

  const quantized = quantizeGridColors({ width: 80, height: 10, depth: 1, voxels }, 6);
  const kept = new Set(quantized.voxels.values());
  assert.equal(kept.size, 6);
  assert.ok(kept.has('teal'), 'Distinct teal hue must survive 6-color reduction');
  assert.ok(kept.has('indigo'), 'Distinct indigo hue must survive 6-color reduction');
  assert.ok(kept.has('light_brown'), 'Light skin must stay distinct from dark hair');
  assert.ok(kept.has('white'), 'High-contrast white eyes must survive 6-color reduction');
  assert.ok(!(kept.has('black') && kept.has('anthracite')), 'Near-duplicate black+anthracite should merge first');
});

test('local 3D sculpture keeps thin held props (sword) thin while giving character head/body cubic depth', () => {
  // Synthetic 64x64 transparent PNG: blocky character on right (x=30..54, y=6..58) holding thin horizontal sword on left (x=4..29, y=30..36)
  const w = 64;
  const h = 64;
  const data = new Uint8ClampedArray(w * h * 4);
  const paint = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const o = (y * w + x) * 4;
        data[o] = rgb[0];
        data[o + 1] = rgb[1];
        data[o + 2] = rgb[2];
        data[o + 3] = 255;
      }
    }
  };
  // Head (hair + skin + crisp white eyes)
  paint(32, 6, 52, 22, [170, 127, 100]); // skin
  paint(32, 6, 52, 10, [42, 28, 12]); // dark brown hair
  paint(34, 13, 38, 16, [245, 245, 245]); // left eye white
  paint(46, 13, 50, 16, [245, 245, 245]); // right eye white
  // Teal torso
  paint(30, 23, 54, 42, [0, 116, 116]);
  // Indigo legs
  paint(32, 43, 52, 58, [45, 37, 110]);
  // Thin sword blade sticking out left
  paint(4, 31, 29, 35, [30, 32, 35]);
  paint(6, 32, 27, 34, [160, 165, 170]);

  const grid3d = convertImageDataTo3DSculptureGrid({ width: w, height: h, data }, 'voxel', 'balanced', 7);
  const depthByXY = new Map<string, number>();
  for (const key of grid3d.voxels.keys()) {
    const [x, y] = parseVoxelKey(key);
    const k = `${x},${y}`;
    depthByXY.set(k, (depthByXY.get(k) ?? 0) + 1);
  }

  let maxSwordDepth = 0;
  let maxBodyDepth = 0;
  for (const [k, d] of depthByXY.entries()) {
    const [x] = k.split(',').map(Number);
    if (x <= 4) maxSwordDepth = Math.max(maxSwordDepth, d);
    if (x >= 10) maxBodyDepth = Math.max(maxBodyDepth, d);
  }

  assert.ok(maxSwordDepth >= 1 && maxSwordDepth <= 2, `Expected thin sword depth 1-2 studs, got ${maxSwordDepth}`);
  assert.ok(maxBodyDepth >= 4 && maxBodyDepth <= 8, `Expected cubic body depth 4-8 studs, got ${maxBodyDepth}`);
  assert.ok(
    Array.from(grid3d.voxels.values()).includes('teal'),
    'Teal shirt should be preserved in 3D sculpture',
  );
  assert.ok(
    Array.from(grid3d.voxels.values()).includes('white'),
    'White eyes should survive salience-preserving downsampling',
  );
});

test('computeColorPlateLayouts and computeMonolithicPrintMetrics stay synced with exported STL geometry', () => {
  const model = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, {
    hollowEnabled: true,
    sideLocksEnabled: true,
    pitchMm: 8,
    toleranceMm: 0.15,
    maxColors: 6,
  });

  const layoutsGap3 = computeColorPlateLayouts(model, { pitchMm: 8, toleranceMm: 0.15, bedGapMm: 3 });
  const layoutsGap6 = computeColorPlateLayouts(model, { pitchMm: 8, toleranceMm: 0.15, bedGapMm: 6 });
  assert.equal(layoutsGap3.length, model.stats.colorCount);
  assert.ok(layoutsGap3[0].placements.length === layoutsGap3[0].summary.brickCount);
  assert.ok(
    layoutsGap6[0].summary.plateWidthMm >= layoutsGap3[0].summary.plateWidthMm ||
      layoutsGap6[0].summary.plateDepthMm >= layoutsGap3[0].summary.plateDepthMm,
    'Larger bedGapMm should expand plate footprint cleanly',
  );

  // Scale 6mm must shrink Mode A plate & Mode B monolithic dimensions compared to 8mm
  const model6mm = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, {
    hollowEnabled: true,
    sideLocksEnabled: true,
    pitchMm: 6,
    toleranceMm: 0.15,
    maxColors: 6,
  });
  const mono8NoSup = computeMonolithicPrintMetrics(model, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: false,
  });
  const mono8Sup = computeMonolithicPrintMetrics(model, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: true,
  });
  const mono6Sup = computeMonolithicPrintMetrics(model6mm, {
    pitchMm: 6,
    toleranceMm: 0.15,
    includeAutoSupports: true,
  });
  const stl8Sup = generateMonolithicStl(model, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: true,
  });

  assert.equal(mono8NoSup.supportPillarCount, 0);
  assert.equal(mono8Sup.supportPillarCount, stl8Sup.supportPillarCount);
  assert.ok(mono8Sup.estimatedGramsPla > mono8NoSup.estimatedGramsPla, 'Auto supports must increase Mode B PLA grams');
  assert.ok(mono6Sup.widthMm < mono8Sup.widthMm && mono6Sup.estimatedGramsPla < mono8Sup.estimatedGramsPla);
});

test('local 3D prompt generator includes dedicated Minecraft Steve archetype', () => {
  const recipe = generateLocal3DModelFromPrompt({
    prompt: 'Minecraft Steve',
    style: 'voxel',
    scale: 'balanced',
    maxColors: 6,
  });
  const model = buildModelFromRecipe(recipe, { hollowEnabled: true, sideLocksEnabled: true, maxColors: 6 });
  assert.ok(model.stats.layerCount >= 16);
  assert.ok(model.bom.some((b) => b.colorId === 'teal'));
  assert.ok(model.bom.some((b) => b.colorId === 'indigo'));
});

test('eco print profile saves >= 30% PLA over standard and reconciles STL mesh volume within 3%', () => {
  const stdModel = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, {
    hollowEnabled: true,
    sideLocksEnabled: true,
    pitchMm: 8,
    toleranceMm: 0.15,
    maxColors: 6,
    printProfile: 'standard',
  });
  const ecoModel = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, {
    hollowEnabled: true,
    sideLocksEnabled: true,
    pitchMm: 8,
    toleranceMm: 0.15,
    maxColors: 6,
    printProfile: 'eco',
  });

  const savingsRatio = (stdModel.stats.estimatedGramsPla - ecoModel.stats.estimatedGramsPla) / stdModel.stats.estimatedGramsPla;
  assert.ok(
    savingsRatio >= 0.3,
    `Expected Eco profile to save >= 30% PLA, got ${(savingsRatio * 100).toFixed(1)}% (${stdModel.stats.estimatedGramsPla}g -> ${ecoModel.stats.estimatedGramsPla}g)`,
  );
  assert.ok(ecoModel.stats.heightMm < stdModel.stats.heightMm, 'Eco profile uses lower 0.9x brick height');

  const ecoDims = getBrickPhysicalDims(8, 0.15, 'eco');
  assert.ok(ecoDims.tubeInnerRadius > 0, 'Hollow underside coupling rings must be active');

  // Reconcile Mode A Eco STL signed-tetrahedron mesh volume with analytical volume
  const ecoPlates = generateColorPlateStls(ecoModel, {
    pitchMm: 8,
    toleranceMm: 0.15,
    bedGapMm: 3,
    printProfile: 'eco',
  });
  assert.equal(ecoPlates.length, ecoModel.stats.colorCount);
  for (const plate of ecoPlates) {
    const parsed = parseStlBuffer(plate.buffer, `${plate.colorId}-eco.stl`);
    const relDiff = Math.abs(parsed.volumeCm3 - plate.estimatedVolumeCm3) / plate.estimatedVolumeCm3;
    assert.ok(
      relDiff < 0.03,
      `Eco STL plate ${plate.colorId}: analytical ${plate.estimatedVolumeCm3}cm3 vs mesh ${parsed.volumeCm3}cm3 (${(relDiff * 100).toFixed(2)}%)`,
    );
  }

  // Mode B monolithic eco must also save significant PLA over standard
  const stdMono = computeMonolithicPrintMetrics(stdModel, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: true,
    printProfile: 'standard',
  });
  const ecoMono = computeMonolithicPrintMetrics(ecoModel, {
    pitchMm: 8,
    toleranceMm: 0.15,
    includeAutoSupports: true,
    printProfile: 'eco',
  });
  assert.ok(
    ecoMono.estimatedGramsPla < stdMono.estimatedGramsPla * 0.7,
    `Expected Eco monolithic PLA < 70% of standard (${ecoMono.estimatedGramsPla}g vs ${stdMono.estimatedGramsPla}g)`,
  );
});

test('resampleVoxelGrid cleanly scales 3D and 2D models to target stud resolution while staying grounded', () => {
  const src3d = rasterizeRecipe(PRESET_TEMPLATES[0].recipe, 8);
  const compact = resampleVoxelGrid(src3d, 10);
  const detailed = resampleVoxelGrid(src3d, 22);

  const compactMax = Math.max(compact.width, compact.height, compact.depth);
  const detailedMax = Math.max(detailed.width, detailed.height, detailed.depth);
  assert.ok(compactMax >= 9 && compactMax <= 10, `Expected compact max ~10 studs, got ${compactMax}`);
  assert.ok(detailedMax >= 21 && detailedMax <= 22, `Expected detailed max ~22 studs, got ${detailedMax}`);
  assert.ok(compact.voxels.size < src3d.voxels.size && detailed.voxels.size > src3d.voxels.size);

  // Grounding check (at least one voxel at y=0)
  assert.ok(Array.from(compact.voxels.keys()).some((k) => parseVoxelKey(k)[1] === 0));
  assert.ok(Array.from(detailed.voxels.keys()).some((k) => parseVoxelKey(k)[1] === 0));

  // 2D flat mosaic stays strictly 1 layer high
  const src2d = project3DGridTo2DMosaicGrid(src3d, 6);
  const scaled2d = resampleVoxelGrid(src2d, 24);
  assert.equal(scaled2d.height, 1);
  assert.ok(Math.max(scaled2d.width, scaled2d.depth) >= 22 && Math.max(scaled2d.width, scaled2d.depth) <= 24);
});

test('needsSideLocks is strictly 2D-only: false on all 3D models and true (invariant to toggle) on multi-brick 2D mosaics', () => {
  // Grounded solid 6x6x6 cube has zero overhangs and needs zero side-locks
  const cubeVoxels = new Map<string, string>();
  for (let x = 0; x < 6; x++) {
    for (let y = 0; y < 6; y++) {
      for (let z = 0; z < 6; z++) {
        cubeVoxels.set(voxelKey(x, y, z), 'red');
      }
    }
  }
  const cubeGrid = normalizeVoxelGrid(cubeVoxels);
  const cubeModel = buildModelFromGrid(
    cubeGrid,
    { title: 'Küp', description: 'Desteksiz sağlam küp' },
    { hollowEnabled: true, sideLocksEnabled: true, pitchMm: 8, toleranceMm: 0.15 },
  );
  assert.equal(cubeModel.stats.overhangCount, 0);
  assert.equal(cubeModel.stats.needsSideLocks, false);
  assert.equal(cubeModel.stats.sideLockPairCount, 0);

  // 3D modular models (even with overhangs like wings/beak) rely on vertical studs, NOT dovetail side-locks
  const chickenOn = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, {
    hollowEnabled: true,
    sideLocksEnabled: true,
    maxColors: 6,
  });
  const chickenOff = buildModelFromRecipe(PRESET_TEMPLATES[0].recipe, {
    hollowEnabled: true,
    sideLocksEnabled: false,
    maxColors: 6,
  });
  assert.equal(chickenOn.stats.needsSideLocks, false);
  assert.equal(chickenOff.stats.needsSideLocks, false);
  assert.equal(chickenOn.stats.sideLockPairCount, 0);
  assert.equal(chickenOff.stats.sideLockPairCount, 0);

  // Multi-brick 2D mosaic needs side-locks regardless of toggle, and attaches them only when enabled
  const mosaicGrid = project3DGridTo2DMosaicGrid(rasterizeRecipe(PRESET_TEMPLATES[0].recipe, 6), 6);
  const mosaicOn = buildModelFromGrid(
    mosaicGrid,
    { title: '2B Mozaik', description: 'Test' },
    { hollowEnabled: true, sideLocksEnabled: true },
  );
  const mosaicOff = buildModelFromGrid(
    mosaicGrid,
    { title: '2B Mozaik', description: 'Test' },
    { hollowEnabled: true, sideLocksEnabled: false },
  );
  assert.equal(mosaicOn.stats.needsSideLocks, true);
  assert.ok(mosaicOn.stats.sideLockPairCount > 0);
  assert.equal(mosaicOff.stats.needsSideLocks, true);
  assert.equal(mosaicOff.stats.sideLockPairCount, 0);
});

test('localImageTo3d removes checkerboard backgrounds, prunes stray flecks, caps full-frame bas-relief, and honors targetMaxStuds', () => {
  // 1) Baked-in PNG checkerboard background (white/light-grey 8x8 tiles) with centered red heart/square
  const w = 48;
  const h = 48;
  const checkerData = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const inSubject = x >= 14 && x < 34 && y >= 12 && y < 38;
      if (inSubject) {
        checkerData[o] = 215;
        checkerData[o + 1] = 40;
        checkerData[o + 2] = 35;
      } else {
        const isDarkTile = ((x >> 3) + (y >> 3)) % 2 === 1;
        const v = isDarkTile ? 204 : 255;
        checkerData[o] = v;
        checkerData[o + 1] = v;
        checkerData[o + 2] = v;
      }
      checkerData[o + 3] = 255;
    }
  }
  const checker3d = convertImageDataTo3DSculptureGrid({ width: w, height: h, data: checkerData }, 'voxel', 'balanced', 6, 14);
  const checkerColors = new Set(checker3d.voxels.values());
  assert.ok(checkerColors.has('red'), 'Subject color should survive checkerboard removal');
  assert.ok(!checkerColors.has('white') && !checkerColors.has('light_gray'), 'Checkerboard backdrop must be completely stripped');
  assert.ok(Math.max(checker3d.width, checker3d.height) <= 14, `Expected custom targetMaxStuds <= 14, got ${checker3d.width}x${checker3d.height}`);

  // 2) Transparent PNG with a stray 2x2 alpha fleck in the top-left corner must prune the fleck instead of bridging
  const fleckData = new Uint8ClampedArray(w * h * 4);
  for (let y = 16; y < 44; y++) {
    for (let x = 18; x < 38; x++) {
      const o = (y * w + x) * 4;
      fleckData[o] = 30;
      fleckData[o + 1] = 130;
      fleckData[o + 2] = 220;
      fleckData[o + 3] = 255;
    }
  }
  for (let y = 1; y <= 2; y++) {
    for (let x = 1; x <= 2; x++) {
      const o = (y * w + x) * 4;
      fleckData[o] = 220;
      fleckData[o + 1] = 200;
      fleckData[o + 2] = 20;
      fleckData[o + 3] = 255;
    }
  }
  const fleck3d = convertImageDataTo3DSculptureGrid({ width: w, height: h, data: fleckData }, 'chibi', 'balanced', 6, 14);
  assert.ok(!Array.from(fleck3d.voxels.values()).includes('yellow'), 'Isolated stray 2x2 corner noise must be pruned');
  assert.ok(fleck3d.width <= 12, `Cropped subject width should stay tight without corner fleck, got ${fleck3d.width}`);

  // 3) Full-frame colorful photo (no transparent or uniform border) caps 3D thickness to bas-relief (<= 4)
  const photoData = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      photoData[o] = y < 24 ? 60 : 50;
      photoData[o + 1] = y < 24 ? 150 : 165;
      photoData[o + 2] = y < 24 ? 230 : 65;
      photoData[o + 3] = 255;
    }
  }
  const photo3d = convertImageDataTo3DSculptureGrid({ width: w, height: h, data: photoData }, 'blockfig', 'detailed', 6, 16);
  assert.ok(photo3d.depth <= 4, `Full-frame photo must stay shallow bas-relief (depth <= 4), got ${photo3d.depth}`);

  // 4) 2D mosaic respects explicit targetMaxStuds
  const mosaic20 = convertImageDataTo2DMosaicGrid({ width: w, height: h, data: checkerData }, 'balanced', 6, 20);
  assert.equal(mosaic20.height, 1);
  assert.ok(Math.max(mosaic20.width, mosaic20.depth) <= 20);
});

test('local3dGenerator uses Turkish word boundaries to avoid false substring matches', () => {
  // "cam göbeği kedi" must NOT match Christmas tree ("cam ") and MUST use teal on a cat
  const tealCat = generateLocal3DModelFromPrompt({
    prompt: 'cam göbeği kedi',
    style: 'chibi',
    scale: 'balanced',
    maxColors: 6,
  });
  const catModel = buildModelFromRecipe(tealCat, { hollowEnabled: true, sideLocksEnabled: true, maxColors: 6 });
  assert.ok(
    !tealCat.title.toLocaleLowerCase('tr-TR').includes('ağac'),
    `Expected cat archetype, not tree: ${tealCat.title}`,
  );
  assert.ok(catModel.bom.some((b) => b.colorId === 'teal'), 'Expected teal color from "cam göbeği"');

  // "metal kartal" must NOT falsely trigger red ("al") inside "kartal"
  const eagle = generateLocal3DModelFromPrompt({
    prompt: 'metal kartal',
    style: 'blockfig',
    scale: 'balanced',
    maxColors: 6,
  });
  const eagleModel = buildModelFromRecipe(eagle, { hollowEnabled: true, sideLocksEnabled: true, maxColors: 6 });
  assert.ok(
    !eagleModel.bom.some((b) => b.colorId === 'red'),
    '"kartal" should not trigger false red color match from substring "al"',
  );
});

test('pixel-art character sprites preserve all 6 colors (including pastel pink cheeks), clean outer-shell back face, and eco aspect ratio', () => {
  // Build an upscaled 160x176 (20x22 @ 8px per pixel-art block) penguin-like character sprite:
  // Navy outer hood/flippers, white enclosed face & belly, 2x2 black eyes, 2x1 pink cheeks,
  // centered orange beak, full-width red scarf with hanging right tail, and two orange feet.
  const rows = [
    '      NNNNNNNN      ',
    '    NNNNNNNNNNNN    ',
    '   NNNNNNNNNNNNNN   ',
    '  NNNN........NNNN  ',
    '  NNN..........NNN  ',
    ' NNN............NNN ',
    ' NNN.BB......BB.NNN ',
    ' NNN.BB......BB.NNN ',
    ' NNN..PP.OOO.PP.NNN ',
    ' NNN....OOOOO...NNN ',
    '  NNN....OOO...NNN  ',
    '  RRRRRRRRRRRRRRRR  ',
    ' NRRRRRRRRRRRRRRRRN ',
    'NNN...........RR..NN',
    'NNN...........RR..NN',
    'NNN...........RR..NN',
    'NNN..............NNN',
    ' NN..............NN ',
    ' NNN............NNN ',
    '  NNNN........NNNN  ',
    '  OOOOO      OOOOO  ',
    ' OOOOOO      OOOOOO ',
  ];
  const paletteRgb: Record<string, [number, number, number, number]> = {
    ' ': [0, 0, 0, 0],
    N: [10, 52, 99, 255],
    '.': [255, 255, 255, 255],
    B: [5, 19, 29, 255],
    P: [228, 173, 200, 255],
    O: [254, 138, 24, 255],
    R: [201, 26, 9, 255],
  };

  const block = 8;
  const w = 20 * block;
  const h = 22 * block;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let ry = 0; ry < 22; ry++) {
    for (let rx = 0; rx < 20; rx++) {
      const rgba = paletteRgb[rows[ry][rx]] ?? [0, 0, 0, 0];
      for (let dy = 0; dy < block; dy++) {
        for (let dx = 0; dx < block; dx++) {
          const o = ((ry * block + dy) * w + (rx * block + dx)) * 4;
          data[o] = rgba[0];
          data[o + 1] = rgba[1];
          data[o + 2] = rgba[2];
          data[o + 3] = rgba[3];
        }
      }
    }
  }

  // 1) 3D Eco sculpture at 17 studs must keep ALL 6 colors (including pink!) and accurate physical aspect ratio
  const eco3d = convertImageDataTo3DSculptureGrid({ width: w, height: h, data }, 'blockfig', 'balanced', 6, 17, 'eco');
  const ecoModel = buildModelFromGrid(
    eco3d,
    { title: 'Penguen', description: 'Test' },
    { hollowEnabled: true, sideLocksEnabled: true, pitchMm: 8, toleranceMm: 0.15, printProfile: 'eco' },
  );
  const colors = new Set(ecoModel.bom.map((b) => b.colorId));
  assert.equal(colors.size, 6, `Expected all 6 colors preserved, got [${Array.from(colors).join(',')}]`);
  assert.ok(colors.has('pink'), 'Pastel pink cheeks must survive 3D conversion');
  assert.ok(colors.has('black'), 'Black eyes must survive 3D conversion');
  assert.ok(colors.has('orange'), 'Orange beak and feet must survive 3D conversion');

  // Physical aspect ratio in Eco mode (0.9x height) must stay taller than wide matching 20/22 (~0.91)
  const physRatio = ecoModel.stats.widthMm / ecoModel.stats.heightMm;
  assert.ok(
    physRatio >= 0.8 && physRatio <= 1.0,
    `Expected physical width/height near 0.91 in Eco mode, got ${physRatio.toFixed(3)} (${ecoModel.stats.widthMm}x${ecoModel.stats.heightMm}mm)`,
  );

  // Back face (-Z) above the feet (y >= 2) must NEVER contain facial beak/eyes/pink cheeks or white belly leaks
  for (let y = 2; y < eco3d.height; y++) {
    for (let x = 0; x < eco3d.width; x++) {
      let backCol: string | undefined;
      for (let z = 0; z < eco3d.depth; z++) {
        const c = eco3d.voxels.get(voxelKey(x, y, z));
        if (c) {
          backCol = c;
          break;
        }
      }
      if (!backCol) continue;
      assert.ok(
        backCol === 'navy' || backCol === 'red',
        `Back face at (${x},${y}) should only have clean shell navy or wrapping red scarf, got "${backCol}"`,
      );
    }
  }

  // 2) 2D Mosaic at 22 studs must decode exact 20x22 1:1 native pixel-art grid
  const mosaic = convertImageDataTo2DMosaicGrid({ width: w, height: h, data }, 'balanced', 6, 22);
  assert.equal(mosaic.height, 1);
  assert.equal(mosaic.width, 20);
  assert.equal(mosaic.depth, 22);
  assert.ok(new Set(mosaic.voxels.values()).has('pink'), '2D mosaic must preserve pink cheeks');
});

test('local3dGenerator builds dedicated grounded 3D models for kalpli kupa, zombi, hayalet, ördek, ayıcık, ev, and kılıç', () => {
  // 1) "kalpli kupa" must build a hollow mug with handle + red heart (not a standalone flat heart!)
  const mugRecipe = generateLocal3DModelFromPrompt({
    prompt: 'kalpli kupa',
    style: 'blockfig',
    scale: 'balanced',
    maxColors: 6,
  });
  assert.ok(
    mugRecipe.title.toLocaleLowerCase('tr-TR').includes('kupa'),
    `Expected "Kupa" in title for "kalpli kupa", got "${mugRecipe.title}"`,
  );
  assert.ok(mugRecipe.parts.some((p) => p.operation === 'carve'), 'Mug recipe must carve a hollow top cavity');
  const mugModel = buildModelFromRecipe(mugRecipe, { hollowEnabled: true, sideLocksEnabled: true, maxColors: 6 });
  assert.ok(mugModel.bom.some((b) => b.colorId === 'red'), 'Kalpli kupa must include red heart bricks');
  assert.equal(mugModel.stats.sideLockPairCount, 0, '3D mug must not use 2D dovetail side-locks');

  // 2) "zombi" must build the dedicated zombie archetype (green skin, teal shirt, indigo pants)
  const zombieRecipe = generateLocal3DModelFromPrompt({
    prompt: 'zombi',
    style: 'voxel',
    scale: 'balanced',
    maxColors: 6,
  });
  assert.ok(
    zombieRecipe.title.toLocaleLowerCase('tr-TR').includes('zombi'),
    `Expected "Zombi" in title, got "${zombieRecipe.title}"`,
  );
  const zombieModel = buildModelFromRecipe(zombieRecipe, { hollowEnabled: true, sideLocksEnabled: true, maxColors: 6 });
  const zombieColors = new Set(zombieModel.bom.map((b) => b.colorId));
  assert.ok(zombieColors.has('green') || zombieColors.has('lime'), 'Zombie must have green skin');
  assert.ok(zombieColors.has('teal'), 'Zombie must have teal shirt');

  // 3) Remaining new archetypes all build valid grounded 3D models with zero LEGO terms
  for (const prompt of ['hayalet', 'sarı ördek', 'sevimli ayıcık', 'kırmızı çatılı ev', 'elmas kılıç']) {
    const recipe = generateLocal3DModelFromPrompt({ prompt, style: 'chibi', scale: 'balanced', maxColors: 6 });
    const model = buildModelFromRecipe(recipe, { hollowEnabled: true, sideLocksEnabled: true, maxColors: 6 });
    assert.ok(model.stats.brickCount >= 8, `Expected valid multi-brick model for "${prompt}"`);
    assert.ok(model.finalGrid.height >= 3, `Expected 3D height >= 3 for "${prompt}"`);
    assert.ok(!/lego|brickhead/i.test(recipe.title + ' ' + recipe.description), `Trademark term found in "${prompt}"`);
  }

  // 4) Switching models from Kalpli Kupa -> Zombi updates HTML booklet title/H1 cleanly with zero stale text or LEGO wording
  const mugHtml = generatePrintableBookletHtml(mugModel);
  const zombieHtml = generatePrintableBookletHtml(zombieModel);
  assert.ok(mugHtml.includes(mugModel.title));
  assert.ok(zombieHtml.includes(zombieModel.title));
  assert.ok(!zombieHtml.includes(mugModel.title), 'Zombie HTML booklet must NEVER retain previous Kalpli Kupa title');
  assert.ok(!/lego|brickhead/i.test(mugHtml + zombieHtml), 'HTML booklets must contain zero trademark terms');
});

test('2D mosaic export mode from 3D model produces single-layer STL plates with reciprocal 2D dovetails', () => {
  const mugRecipe = generateLocal3DModelFromPrompt({
    prompt: 'kalpli kupa',
    style: 'blockfig',
    scale: 'compact',
    maxColors: 5,
  });
  const mug3d = buildModelFromRecipe(mugRecipe, { hollowEnabled: true, sideLocksEnabled: true, maxColors: 5 });
  const mosaicGrid = project3DGridTo2DMosaicGrid(mug3d.rawGrid, 5);
  const mosaicModel = buildModelFromGrid(
    mosaicGrid,
    { title: `${mug3d.title} (2B Mozaik)`, description: mug3d.description },
    { hollowEnabled: false, sideLocksEnabled: true, pitchMm: 8, toleranceMm: 0.15, printProfile: 'eco' },
  );
  assert.equal(mosaicModel.finalGrid.height, 1);
  assert.equal(mosaicModel.stats.needsSideLocks, true);
  assert.ok(mosaicModel.stats.sideLockPairCount > 0, '2D mosaic export should include dovetail side-locks');
  const plates = generateColorPlateStls(mosaicModel, { pitchMm: 8, toleranceMm: 0.15, printProfile: 'eco' });
  assert.ok(plates.length >= 2, '2D mosaic should export per-color STL plates');
  for (const plate of plates) {
    assert.ok(plate.buffer.byteLength > 84, `STL plate ${plate.colorName} should be non-empty`);
    const parsed = parseStlBuffer(plate.buffer, `${plate.colorId}.stl`);
    assert.ok(parsed.triangleCount > 0 && parsed.volumeCm3 > 0, `2D mosaic STL plate ${plate.colorName} must have valid manifold geometry`);
  }
});

test('sanitizeAndEnhanceAiRecipe grounds floating recipes, rescues flat depth, and snaps buried/floating +Z details', () => {
  const rawAiResponse = {
    title: '  Uçan Test Figürü  ',
    description: 'AI yanıt testi',
    parts: [
      // Elevated at y=4..10 and overly flat Z (z=5..5, depth=1)
      { name: 'Gövde', x0: 6, x1: 11, y0: 4, y1: 10, z0: 5, z1: 5, colorId: 'red', operation: 'add' },
      // Malformed part should be dropped cleanly
      { name: 'Bozuk', x0: 'nan', x1: 5, y0: 0, y1: 2, z0: 0, z1: 2, colorId: 'blue', operation: 'add' },
      // Invalid color falls back to light_gray
      { name: 'Taç', x0: 7, x1: 10, y0: 11, y1: 12, z0: 5, z1: 5, colorId: 'neon_invalid', operation: 'add' },
    ],
    details: [
      // Buried/floating detail in Z (z=0 instead of front +Z face)
      { name: 'Sol Göz', x: 7, y: 8, z: 0, colorId: 'black' },
      { name: 'Sağ Göz', x: 10, y: 8, z: 20, colorId: 'black' },
    ],
  };

  const enhanced = sanitizeAndEnhanceAiRecipe(rawAiResponse, {
    style: 'blockfig',
    scale: 'balanced',
    maxCoord: 28,
  });
  assert.ok(enhanced, 'Valid AI recipe must be sanitized');
  assert.equal(enhanced.recipe.title, 'Uçan Test Figürü');

  // Grounded to origin (minY === 0, minX === 0, minZ === 0)
  const addParts = enhanced.recipe.parts.filter((p) => p.operation === 'add');
  const minY = Math.min(...addParts.map((p) => p.y0));
  const maxZ = Math.max(...addParts.map((p) => p.z1));
  const minZ = Math.min(...addParts.map((p) => p.z0));
  assert.equal(minY, 0, 'Recipe must be grounded at y0=0');
  assert.ok(maxZ - minZ + 1 >= 4, `Flat Z depth should be rescued to volumetric 3D, got ${maxZ - minZ + 1}`);
  assert.equal(enhanced.repairsApplied.originShifted, true);
  assert.equal(enhanced.repairsApplied.depthRescued, true);
  assert.ok(enhanced.repairsApplied.detailsSnapped >= 1);

  // Both eyes must be snapped onto the outermost front +Z surface (z === maxZ)
  for (const d of enhanced.recipe.details) {
    assert.equal(d.z, maxZ, `Detail ${d.name} should snap to front face z=${maxZ}, got z=${d.z}`);
  }

  // Rasterizing the sanitized recipe yields a valid grounded 3D model
  const built = buildModelFromRecipe(enhanced.recipe, { hollowEnabled: true, maxColors: 6 });
  assert.ok(built.stats.brickCount >= 10);
  assert.ok(built.stats.depthStuds >= 4);

  // Reject recipes with no valid add parts
  assert.equal(
    sanitizeAndEnhanceAiRecipe({ title: 'Boş', parts: [{ x0: 0, x1: 2, y0: 0, y1: 2, z0: 0, z1: 2, colorId: 'red', operation: 'carve' }] }, {
      style: 'voxel',
      scale: 'compact',
    }),
    null,
  );
});

test('projectStorage round-trips project JSON cleanly and rejects corrupt or unsafe payloads', () => {
  const sourceGrid = rasterizeRecipe(PRESET_TEMPLATES[0].recipe, 16);
  const rawGrid = quantizeGridColors(sourceGrid, 6);

  const json = serializeProjectToJson({
    title: 'Özel Tavuk Projem',
    description: 'Kaydedilmiş proje testi',
    activePresetId: PRESET_TEMPLATES[0].id,
    promptText: 'sevimli sarı civciv',
    rawGrid,
    sourceUnquantizedGrid: sourceGrid,
    style: 'chibi',
    scale: 'detailed',
    targetStuds: 19,
    maxColors: 7,
    hollowEnabled: false,
    sideLocksEnabled: true,
    exportMode: 'monolithic',
    printProfile: 'standard',
    pitchMm: 6,
    toleranceMm: 0.2,
    bedGapMm: 4.5,
    includeAutoSupports: true,
  });

  const hydrated = parseProjectFromJson(json);
  assert.ok(hydrated, 'Valid project JSON must parse');
  assert.equal(hydrated.title, 'Özel Tavuk Projem');
  assert.equal(hydrated.style, 'chibi');
  assert.equal(hydrated.scale, 'detailed');
  assert.equal(hydrated.targetStuds, 19);
  assert.equal(hydrated.maxColors, 7);
  assert.equal(hydrated.hollowEnabled, false);
  assert.equal(hydrated.exportMode, 'monolithic');
  assert.equal(hydrated.printProfile, 'standard');
  assert.equal(hydrated.pitchMm, 6);
  assert.equal(hydrated.rawGrid.voxels.size, rawGrid.voxels.size);
  assert.equal(hydrated.sourceUnquantizedGrid?.voxels.size, sourceGrid.voxels.size);

  // Reject corrupt JSON and wrong schema version
  assert.equal(parseProjectFromJson('{not valid json'), null);
  assert.equal(parseProjectFromJson(JSON.stringify({ app: 'other', version: 1 })), null);
  assert.equal(
    parseProjectFromJson(
      JSON.stringify({
        app: 'brick-kitchen',
        version: 1,
        rawGrid: { width: 10, height: 10, depth: 10, voxels: [] },
      }),
    ),
    null,
  );

  // Turkish slug utility produces clean ASCII file slugs
  assert.equal(slugifyTurkish('Doğum Günü Pastası (Şampiyon!)'), 'dogum-gunu-pastasi-sampiyon');
});

test('expanded local 3D generator builds 10 new archetypes and prompt-detected character accessories', () => {
  const newArchetypes = [
    { prompt: 'kırmızı uçak', expectColor: 'red' },
    { prompt: 'korsan gemisi', expectColor: 'brown' },
    { prompt: 'doğum günü pastası', expectColor: 'pink' },
    { prompt: 'lezzetli hamburger', expectColor: 'tan' },
    { prompt: 'retro fotoğraf makinesi', expectColor: 'anthracite' },
    { prompt: 'kırmızı elektro gitar', expectColor: 'red' },
    { prompt: 'mavi kelebek', expectColor: 'blue' },
    { prompt: 'yeşil kurbağa', expectColor: 'green' },
    { prompt: 'altın şampiyonluk kupası', expectColor: 'gold' },
    { prompt: 'kraliyet tacı', expectColor: 'gold' },
  ];

  for (const tc of newArchetypes) {
    const recipe = generateLocal3DModelFromPrompt({
      prompt: tc.prompt,
      style: 'blockfig',
      scale: 'balanced',
      maxColors: 6,
    });
    const model = buildModelFromRecipe(recipe, { hollowEnabled: true, sideLocksEnabled: true, maxColors: 6 });
    assert.ok(model.stats.brickCount >= 12, `"${tc.prompt}": expected >= 12 bricks, got ${model.stats.brickCount}`);
    assert.ok(model.stats.layerCount >= 5, `"${tc.prompt}": expected >= 5 layers, got ${model.stats.layerCount}`);
    assert.ok(model.stats.depthStuds >= 4, `"${tc.prompt}": expected 3D depth >= 4, got ${model.stats.depthStuds}`);
    assert.ok(
      model.bom.some((b) => b.colorId === tc.expectColor),
      `"${tc.prompt}": expected color ${tc.expectColor} in BOM`,
    );
  }

  // Character accessory modifiers: wizard hat + cape + glasses + staff
  const wizardRecipe = generateLocal3DModelFromPrompt({
    prompt: 'mor büyücü şapkalı pelerinli gözlüklü asalı kahraman',
    style: 'blockfig',
    scale: 'balanced',
    maxColors: 6,
  });
  const allFeatureNames = [
    ...wizardRecipe.parts.map((p) => p.name ?? ''),
    ...(wizardRecipe.details ?? []).map((d) => d.name ?? ''),
  ].join(' ');
  assert.ok(allFeatureNames.includes('Büyücü şapka'), 'Expected wizard hat parts');
  assert.ok(allFeatureNames.toLocaleLowerCase('tr-TR').includes('pelerin'), 'Expected cape part');
  assert.ok(allFeatureNames.includes('Gözlük'), 'Expected glasses details');
  assert.ok(allFeatureNames.includes('Asa'), 'Expected staff part');
});

test('i18n language detection, full TR/EN catalog coverage, and English booklet/CSV exports work cleanly', () => {
  // Priority: URL ?lang > localStorage > navigator.language > default 'tr'
  assert.equal(detectInitialLanguage('?lang=en', 'tr', 'tr-TR'), 'en');
  assert.equal(detectInitialLanguage('?lang=tr', 'en', 'en-US'), 'tr');
  assert.equal(detectInitialLanguage('', 'en', 'tr-TR'), 'en');
  assert.equal(detectInitialLanguage('', 'tr', 'en-US'), 'tr');
  assert.equal(detectInitialLanguage('', null, 'tr-TR'), 'tr');
  assert.equal(detectInitialLanguage('', null, 'en-US'), 'en');
  assert.equal(detectInitialLanguage('', null, 'de-DE'), 'en');
  assert.equal(detectInitialLanguage('', null, null), 'tr');

  // Every PLA palette color has an English translation
  for (const color of PLA_PALETTE) {
    assert.ok(
      typeof PALETTE_EN_NAMES[color.id] === 'string' && PALETTE_EN_NAMES[color.id].trim().length > 0,
      `Missing English name for PLA color "${color.id}"`,
    );
    assert.equal(getLocalizedColorName(color.id, color.name, 'en'), PALETTE_EN_NAMES[color.id]);
    assert.equal(getLocalizedColorName(color.id, color.name, 'tr'), color.name);
  }

  // Every preset template has complete English metadata
  for (const preset of PRESET_TEMPLATES) {
    const enMeta = PRESET_EN_META[preset.id];
    assert.ok(enMeta, `Missing PRESET_EN_META entry for preset "${preset.id}"`);
    assert.ok(enMeta.title.trim().length > 0, `Empty English title for "${preset.id}"`);
    assert.ok(enMeta.description.trim().length > 0, `Empty English description for "${preset.id}"`);
    const localized = getLocalizedModelMeta(
      preset.id,
      { title: preset.recipe.title, description: preset.recipe.description },
      'en',
    );
    assert.equal(localized.title, enMeta.title);
    assert.equal(localized.description, enMeta.description);
  }

  // English CSV BOM and English printable HTML booklet
  const chickenPreset = PRESET_TEMPLATES.find((p) => p.id === 'minecraft-tavuk');
  assert.ok(chickenPreset);
  const enModel = buildModelFromRecipe(
    {
      ...chickenPreset.recipe,
      title: PRESET_EN_META['minecraft-tavuk'].title,
      description: PRESET_EN_META['minecraft-tavuk'].description,
    },
    { hollowEnabled: true, sideLocksEnabled: true, maxColors: 6 },
  );

  const enCsv = generateBomCsv(enModel, 'en');
  assert.ok(enCsv.includes('Color;Hex Code;Brick Size'), 'English CSV header expected');
  assert.ok(enCsv.includes('"TOTAL"'), 'English TOTAL row expected');
  assert.ok(enCsv.includes('Snow White'), 'English color name expected in CSV');
  assert.ok(!enCsv.includes('TOPLAM'), 'Turkish TOTAL label should not appear in English CSV');

  const enHtml = generatePrintableBookletHtml(enModel, 'en');
  assert.ok(enHtml.includes('<html lang="en">'), 'English html lang attribute expected');
  assert.ok(enHtml.includes('Assembly Booklet'), 'English Assembly Booklet heading expected');
  assert.ok(enHtml.includes('Print / Save PDF'), 'English print button label expected');
  assert.ok(enHtml.includes('Full Bill of Materials (BOM)'), 'English BOM heading expected');
  assert.ok(enHtml.includes('Layer 1 /'), 'English Layer label expected');
  assert.ok(!enHtml.includes('Montaj Kitapçığı'), 'No Turkish booklet title in English HTML');
  assert.ok(!enHtml.includes('Tam Parça Listesi'), 'No Turkish BOM heading in English HTML');
});

test('eco and standard dovetail dimensions stay within wall thickness and <=45° ramp angle for pitch 5..10mm', () => {
  for (const profile of ['standard', 'eco'] as const) {
    for (let pitch = 5; pitch <= 10; pitch++) {
      const d = getBrickPhysicalDims(pitch, 0.15, profile);
      assert.ok(
        d.wall - d.slotDepth >= 0.159,
        `${profile} pitch=${pitch}: slotDepth (${d.slotDepth}) leaves insufficient wall backing (${d.wall})`,
      );
      const bossExtra = Math.max(0, d.bossTotalDepth - d.wall);
      const rampH = d.slotBottomZ - Math.max(d.studHeight + 0.08, d.slotBottomZ - bossExtra);
      const angleDeg = (Math.atan2(bossExtra, rampH) * 180) / Math.PI;
      assert.ok(
        angleDeg <= 45.1,
        `${profile} pitch=${pitch}: internal boss ramp exceeds 45° (${angleDeg.toFixed(1)}°)`,
      );
    }
  }
});

test('findNearestColor resists NaN LUT poisoning and empty allowedIds', () => {
  findNearestColor(NaN, NaN, NaN);
  assert.equal(findNearestColor(0, 0, 0).id, 'black');
  assert.equal(findNearestColor(4, 4, 4).id, 'black');
  assert.equal(findNearestColor(0, 0, 0, new Set()).id, 'black');
  assert.equal(findNearestColor(255, 255, 255, ['nonexistent_color']).id, 'white');
});

test('projectStorage and getLocalizedModelMeta defend against prototype keys and coerced primitives', () => {
  const safeMeta = getLocalizedModelMeta(
    'toString',
    { title: 'Fallback Title', description: 'Fallback Desc' },
    'en',
  );
  assert.equal(safeMeta.title, 'Fallback Title');
  assert.equal(safeMeta.description, 'Fallback Desc');

  const evilPayload = JSON.stringify({
    version: 1,
    savedAt: 'x'.repeat(200),
    activePresetId: 'constructor',
    rawGrid: {
      width: 4,
      height: 1,
      depth: 4,
      voxels: [
        [null, '', false, 'red'],
        [1, 0, 1, 'blue'],
      ],
    },
  });
  const parsed = parseProjectFromJson(evilPayload);
  assert.ok(parsed);
  assert.equal(parsed.activePresetId, null);
  assert.equal(parsed.rawGrid.voxels.size, 1, 'Coerced null/empty/boolean coords must be rejected');
  assert.ok(parsed.savedAt.length <= 64);

  const badVersion = JSON.stringify({
    version: 99,
    rawGrid: { width: 1, height: 1, depth: 1, voxels: [[0, 0, 0, 'red']] },
  });
  assert.equal(parseProjectFromJson(badVersion), null);
});

test('local3dGenerator fixes compound colors, morphology, routing, contrast, and adds 6 new archetypes', () => {
  const darkGreenFrog = generateLocal3DModelFromPrompt({
    prompt: 'koyu yeşil kurbağa',
    style: 'blockfig',
    scale: 'balanced',
    maxColors: 6,
  });
  assert.ok(darkGreenFrog.parts.some((p) => p.colorId === 'dark_green'));
  assert.ok(!darkGreenFrog.parts.some((p) => p.name?.includes('Karın') && p.colorId === 'green'));

  const wizardTr = generateLocal3DModelFromPrompt({ prompt: 'sihirbaz', style: 'blockfig', scale: 'balanced', maxColors: 6 });
  assert.ok(wizardTr.parts.some((p) => p.name?.includes('Büyücü şapka')));

  const mageEn = generateLocal3DModelFromPrompt({ prompt: 'blue mage', style: 'blockfig', scale: 'balanced', maxColors: 6, language: 'en' });
  assert.ok(mageEn.parts.some((p) => p.name?.includes('Büyücü şapka')));

  const hero = generateLocal3DModelFromPrompt({ prompt: 'süper kahraman', style: 'blockfig', scale: 'balanced', maxColors: 6 });
  assert.ok(hero.parts.some((p) => p.name?.includes('pelerin')));

  const boot = generateLocal3DModelFromPrompt({ prompt: 'siyah bot', style: 'blockfig', scale: 'balanced', maxColors: 6 });
  assert.ok(!boot.description.toLowerCase().includes('robot'));

  const arcticFox = generateLocal3DModelFromPrompt({ prompt: 'kutup tilkisi', style: 'blockfig', scale: 'balanced', maxColors: 6 });
  assert.ok(arcticFox.description.toLowerCase().includes('tilki') || arcticFox.parts.some((p) => p.colorId === 'ice_blue'));

  const askCup = generateLocal3DModelFromPrompt({ prompt: 'ask for a cup', style: 'blockfig', scale: 'balanced', maxColors: 6 });
  assert.ok(!askCup.parts.some((p) => p.name?.toLowerCase().includes('kalp')));

  const redHeartMug = generateLocal3DModelFromPrompt({ prompt: 'kırmızı kalpli kupa', style: 'blockfig', scale: 'balanced', maxColors: 6 });
  assert.ok(new Set(redHeartMug.parts.filter((p) => p.operation !== 'carve').map((p) => p.colorId)).size >= 3);

  const cats = generateLocal3DModelFromPrompt({ prompt: 'two blue cats', style: 'blockfig', scale: 'balanced', maxColors: 6 });
  assert.ok(cats.description.toLowerCase().includes('kedi'));

  const sword = generateLocal3DModelFromPrompt({ prompt: 'yeşil kılıcı', style: 'blockfig', scale: 'balanced', maxColors: 6 });
  assert.ok(sword.parts.some((p) => p.colorId === 'green'));

  for (const prompt of ['zırhlı şövalye', 'sarı denizaltı', 'deniz feneri', 'kırmızı kamyon', 'köpekbalığı', 'mavi balina']) {
    const r = generateLocal3DModelFromPrompt({ prompt, style: 'blockfig', scale: 'balanced', maxColors: 6 });
    const built = buildModelFromRecipe(r, { hollowEnabled: true, maxColors: 6 });
    assert.ok(built.stats.brickCount > 15 && built.stats.layerCount >= 7, `Expected rich grounded model for ${prompt}`);
  }
});

test('localImageTo3d rejects truncated buffers, caps panoramic bas-relief, and preserves tiny subjects', () => {
  const trunc2d = convertImageDataTo2DMosaicGrid({ width: 10, height: 10, data: new Uint8ClampedArray(8) }, 'compact', 6);
  const trunc3d = convertImageDataTo3DSculptureGrid({ width: 10, height: 10, data: new Uint8ClampedArray(8) }, 'blockfig', 'compact', 6);
  assert.equal(trunc2d.voxels.size, 0);
  assert.equal(trunc3d.voxels.size, 0);

  const pano = new Uint8ClampedArray(60 * 20 * 4);
  for (let i = 0; i < 60 * 20; i++) {
    pano[i * 4] = 80;
    pano[i * 4 + 1] = 150;
    pano[i * 4 + 2] = 220;
    pano[i * 4 + 3] = 255;
  }
  const pGrid = convertImageDataTo3DSculptureGrid({ width: 60, height: 20, data: pano }, 'blockfig', 'compact', 6);
  assert.ok(pGrid.depth <= 4, `Expected panoramic bas-relief depth <= 4, got ${pGrid.depth}`);

  const tiny = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  for (let y = 42; y < 58; y++) {
    for (let x = 42; x < 58; x++) {
      const o = (y * 100 + x) * 4;
      tiny[o] = 210;
      tiny[o + 1] = 35;
      tiny[o + 2] = 30;
      tiny[o + 3] = 255;
    }
  }
  const tGrid = convertImageDataTo3DSculptureGrid({ width: 100, height: 100, data: tiny }, 'blockfig', 'compact', 6);
  assert.deepEqual([...new Set(tGrid.voxels.values())], ['red']);
});

test('brickAiHandler supports BYOK header priority, host-key blocking, and safe error handling', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevReqUser = process.env.REQUIRE_USER_API_KEY;
  try {
    process.env.GEMINI_API_KEY = 'host-test-key-1234567890';
    delete process.env.REQUIRE_USER_API_KEY;

    // User key takes strict priority over host key
    const userResolved = resolveEffectiveApiKey('user-test-key-abcdef123456');
    assert.equal(userResolved.source, 'user');
    assert.equal(userResolved.apiKey, 'user-test-key-abcdef123456');

    // Malformed user header MUST NOT silently fall back to host key
    const invalidResolved = resolveEffectiveApiKey('short');
    assert.equal(invalidResolved.invalidUserKey, true);
    assert.equal(invalidResolved.apiKey, null);

    // REQUIRE_USER_API_KEY=true guarantees zero host billing
    process.env.REQUIRE_USER_API_KEY = 'true';
    const health = handleHealthRequest({ runtime: 'netlify' });
    assert.equal(health.body.serverAiConfigured, false);
    assert.equal(health.body.requiresUserKey, true);
    assert.equal(health.body.byokSupported, true);

    const missingKeyRes = await handleGenerateBrickModelRequest({
      body: { prompt: 'red cat', language: 'en' },
      clientIp: '127.0.0.100',
    });
    assert.equal(missingKeyRes.status, 503);
    assert.ok(String(missingKeyRes.body.error).includes('API key'));
    assert.ok(!String(missingKeyRes.body.error).includes('Settings > Secrets'));

    const invalidKeyRes = await handleGenerateBrickModelRequest({
      body: { prompt: 'red cat', language: 'en' },
      userKeyHeader: 'bad key',
      clientIp: '127.0.0.101',
    });
    assert.equal(invalidKeyRes.status, 400);
    assert.ok(!String(invalidKeyRes.body.error).includes('bad key'));
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevReqUser === undefined) delete process.env.REQUIRE_USER_API_KEY;
    else process.env.REQUIRE_USER_API_KEY = prevReqUser;
  }
});

test('exporters localize locked labels to English and sanitize CSV formula prefixes', () => {
  const g = new Map([
    [voxelKey(0, 0, 0), 'red'],
    [voxelKey(1, 0, 0), 'blue'],
  ]);
  const mosaic = buildModelFromGrid(
    { width: 2, height: 1, depth: 1, voxels: g },
    { title: '=SUM(A1)', description: 'Test <desc>' },
    { sideLocksEnabled: true, hollowEnabled: false },
  );
  const enCsv = generateBomCsv(mosaic, 'en');
  assert.ok(enCsv.includes('(Locked)'));
  assert.ok(!enCsv.includes('(Kilitli)'));

  const enHtml = generatePrintableBookletHtml(mosaic, 'en');
  assert.ok(enHtml.includes('(Locked)'));
  assert.ok(!enHtml.includes('(Kilitli)'));

  // Verify layoutColorPlate bounding box accounts for male dovetail tab protrusions
  const layouts = computeColorPlateLayouts(mosaic, { pitchMm: 8, toleranceMm: 0.15, printProfile: 'eco' });
  for (const layout of layouts) {
    assert.ok(layout.placements.every((p) => p.xMm >= 0 && p.yMm >= 0));
  }
  const stlPlates = generateColorPlateStls(mosaic, { pitchMm: 8, toleranceMm: 0.15, printProfile: 'eco' });
  for (const plate of stlPlates) {
    const parsed = parseStlBuffer(plate.buffer, `${plate.colorId}.stl`);
    assert.ok(parsed.sizeXMm <= plate.plateWidthMm + 0.2, `STL width ${parsed.sizeXMm} exceeds reported plateWidthMm ${plate.plateWidthMm}`);
    assert.ok(parsed.sizeYMm <= plate.plateDepthMm + 0.2, `STL depth ${parsed.sizeYMm} exceeds reported plateDepthMm ${plate.plateDepthMm}`);
  }
});

test('couple/wedding dioramas, portrait modifiers, diorama plinth rescue, and selfie auto-enhance work cleanly', () => {
  // 1. Offline couple & wedding dioramas
  for (const prompt of ['sevgili çift', 'düğün gelin ve damat', 'best friends', 'mavi ve kırmızı çift']) {
    const r = generateLocal3DModelFromPrompt({ prompt, style: 'chibi', scale: 'balanced', maxColors: 8 });
    const built = buildModelFromRecipe(r, { hollowEnabled: true, maxColors: 8 });
    assert.ok(built.stats.widthStuds >= 18, `Expected wide 2-figure diorama for "${prompt}", got width=${built.stats.widthStuds}`);
    assert.ok(built.stats.layerCount >= 12);
    assert.ok(r.details.some((d) => d.name?.includes('Sol figür')));
    assert.ok(r.details.some((d) => d.name?.includes('Sağ figür')));
  }

  // 2. Single-person portrait modifiers (long hair, beard, blush cheeks)
  const bearded = generateLocal3DModelFromPrompt({ prompt: 'sakallı gözlüklü adam', style: 'chibi', scale: 'balanced', maxColors: 8 });
  assert.ok(bearded.details.some((d) => d.name?.includes('Sakal')));
  assert.ok(bearded.details.some((d) => d.name?.includes('yanak')));

  const longHairGirl = generateLocal3DModelFromPrompt({ prompt: 'uzun saçlı kız', style: 'blockfig', scale: 'balanced', maxColors: 8 });
  assert.ok(longHairGirl.parts.some((p) => p.name?.includes('Uzun saç')));

  // 3. AI sanitizer adds a shared plinth when 2 grounded figures have a gap between them
  const twoPeople = sanitizeAndEnhanceAiRecipe(
    {
      title: 'Test Couple',
      description: 'Two people standing apart',
      parts: [
        { name: 'Left', x0: 1, x1: 5, y0: 0, y1: 8, z0: 2, z1: 5, colorId: 'coral', operation: 'add' },
        { name: 'Right', x0: 9, x1: 13, y0: 0, y1: 8, z0: 2, z1: 5, colorId: 'blue', operation: 'add' },
      ],
      details: [
        { name: 'Eye L', x: 3, y: 6, z: 5, colorId: 'black' },
        { name: 'Eye R', x: 11, y: 6, z: 5, colorId: 'black' },
      ],
    },
    { style: 'chibi', scale: 'balanced' },
  );
  assert.ok(twoPeople);
  assert.equal(twoPeople.repairsApplied.plinthAdded, true);
  // After origin normalization (minX=1 -> 0), the shared plinth spans x=0..12 at y=0
  assert.ok(twoPeople.recipe.parts.some((p) => p.y0 === 0 && p.x0 === 0 && p.x1 === 12));

  // 4. Adaptive photo enhancer brightens dark low-contrast selfies and leaves well-lit images untouched
  const darkData = new Uint8ClampedArray(20 * 20 * 4);
  for (let i = 0; i < 400; i++) {
    const shade = 25 + (i % 40);
    darkData[i * 4] = shade + 6;
    darkData[i * 4 + 1] = shade;
    darkData[i * 4 + 2] = Math.max(0, shade - 4);
    darkData[i * 4 + 3] = 255;
  }
  const darkImg = { width: 20, height: 20, data: darkData };
  const enhanced = autoEnhancePhotoImageData(darkImg);
  assert.notEqual(enhanced, darkImg);
  assert.ok(enhanced.data[0] > darkData[0], 'Dark selfie should be lifted');

  // Well-lit full-range balanced image stays completely untouched
  const balancedData = new Uint8ClampedArray(20 * 20 * 4);
  for (let i = 0; i < 400; i++) {
    const v = Math.round((i / 399) * 255);
    balancedData[i * 4] = v;
    balancedData[i * 4 + 1] = v;
    balancedData[i * 4 + 2] = v;
    balancedData[i * 4 + 3] = 255;
  }
  const balancedImg = { width: 20, height: 20, data: balancedData };
  assert.equal(autoEnhancePhotoImageData(balancedImg), balancedImg);
});


