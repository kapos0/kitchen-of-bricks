import test from "node:test";
import assert from "node:assert/strict";
import {
    PRINTER_BED_PRESETS,
    analyzeStlGeometry,
    formatFileSize,
    formatPrintDuration,
    validateStlFile,
} from "./stlAnalyzer";

/**
 * Generates an axis-aligned box triangle soup (12 triangles, 36 vertices) with
 * outward-facing normals for exact volume & dimension tests.
 */
function makeBoxPositions(
    width: number,
    height: number,
    depth: number,
): Float32Array {
    const x0 = 0;
    const x1 = width;
    const y0 = 0;
    const y1 = height;
    const z0 = 0;
    const z1 = depth;

    const faces: number[][] = [
        // +Z front
        [x0, y0, z1, x1, y0, z1, x1, y1, z1],
        [x0, y0, z1, x1, y1, z1, x0, y1, z1],
        // -Z back
        [x1, y0, z0, x0, y0, z0, x0, y1, z0],
        [x1, y0, z0, x0, y1, z0, x1, y1, z0],
        // +X right
        [x1, y0, z1, x1, y0, z0, x1, y1, z0],
        [x1, y0, z1, x1, y1, z0, x1, y1, z1],
        // -X left
        [x0, y0, z0, x0, y0, z1, x0, y1, z1],
        [x0, y0, z0, x0, y1, z1, x0, y1, z0],
        // +Y top
        [x0, y1, z1, x1, y1, z1, x1, y1, z0],
        [x0, y1, z1, x1, y1, z0, x0, y1, z0],
        // -Y bottom
        [x0, y0, z0, x1, y0, z0, x1, y0, z1],
        [x0, y0, z0, x1, y0, z1, x0, y0, z1],
    ];

    return new Float32Array(faces.flat());
}

test("validateStlFile accepts valid .stl filenames and rejects invalid files", () => {
    assert.deepEqual(validateStlFile("plate-1.stl", 1024), { valid: true });
    assert.deepEqual(validateStlFile("CALIBRATION.STL", 5120), { valid: true });

    const wrongExt = validateStlFile("model.obj", 1024);
    assert.equal(wrongExt.valid, false);

    const emptyFile = validateStlFile("empty.stl", 0);
    assert.equal(emptyFile.valid, false);

    const hugeFile = validateStlFile("huge.stl", 60 * 1024 * 1024);
    assert.equal(hugeFile.valid, false);
});

test("analyzeStlGeometry computes exact dimensions, signed volume, and layer count for a 10mm cube", () => {
    const cube = makeBoxPositions(10, 10, 10);
    const bambuBed = PRINTER_BED_PRESETS[0];
    const metrics = analyzeStlGeometry(cube, bambuBed, 0.2);

    assert.equal(metrics.triangleCount, 12);
    assert.ok(Math.abs(metrics.widthMm - 10) < 1e-4);
    assert.ok(Math.abs(metrics.heightMm - 10) < 1e-4);
    assert.ok(Math.abs(metrics.depthMm - 10) < 1e-4);
    assert.ok(Math.abs(metrics.volumeCm3 - 1.0) < 1e-4);
    assert.equal(metrics.layerCount, 50);
    assert.equal(metrics.fitsOnBed, true);
    assert.deepEqual(metrics.overflowAxes, []);
    assert.ok(metrics.estimatedWeightGrams > 0.8 && metrics.estimatedWeightGrams < 1.5);
    assert.ok(metrics.estimatedPrintMinutes >= 1);
});

test("analyzeStlGeometry detects bed overflow axes accurately across printer presets", () => {
    const widePlate = makeBoxPositions(240, 12, 190);
    const enderBed = PRINTER_BED_PRESETS.find((b) => b.id === "ender-220")!;
    const bambuBed = PRINTER_BED_PRESETS.find((b) => b.id === "bambu-256")!;
    const miniBed = PRINTER_BED_PRESETS.find((b) => b.id === "a1-mini")!;

    const onEnder = analyzeStlGeometry(widePlate, enderBed, 0.2);
    assert.equal(onEnder.fitsOnBed, false);
    assert.deepEqual(onEnder.overflowAxes, ["X"]);

    const onMini = analyzeStlGeometry(widePlate, miniBed, 0.2);
    assert.equal(onMini.fitsOnBed, false);
    assert.deepEqual(onMini.overflowAxes, ["X", "Y"]);

    const onBambu = analyzeStlGeometry(widePlate, bambuBed, 0.2);
    assert.equal(onBambu.fitsOnBed, true);
    assert.deepEqual(onBambu.overflowAxes, []);
});

test("analyzeStlGeometry safely handles empty vertex buffers", () => {
    const metrics = analyzeStlGeometry(new Float32Array(0), PRINTER_BED_PRESETS[0], 0.2);
    assert.equal(metrics.triangleCount, 0);
    assert.equal(metrics.volumeCm3, 0);
    assert.equal(metrics.layerCount, 0);
    assert.equal(metrics.fitsOnBed, true);
});

test("formatPrintDuration and formatFileSize format values cleanly", () => {
    assert.equal(formatPrintDuration(42), "42 dk");
    assert.equal(formatPrintDuration(60), "1 sa");
    assert.equal(formatPrintDuration(95), "1 sa 35 dk");

    assert.equal(formatFileSize(512), "512 B");
    assert.equal(formatFileSize(2048), "2.0 KB");
    assert.equal(formatFileSize(2.5 * 1024 * 1024), "2.50 MB");
});
