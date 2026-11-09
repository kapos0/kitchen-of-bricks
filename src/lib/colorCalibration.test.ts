import test from "node:test";
import assert from "node:assert/strict";
import { applyColorCalibration } from "./imageProcessor.js";

test("Color Calibration: Brightness adjustments", () => {
    const baseColor: [number, number, number] = [100, 100, 100];

    // Neutral calibration
    const neutral = applyColorCalibration(...baseColor, { brightness: 0 });
    assert.deepEqual(neutral, [100, 100, 100]);

    // Positive brightness (+20)
    const brighter = applyColorCalibration(...baseColor, { brightness: 20 });
    assert.ok(brighter[0] > baseColor[0]);
    assert.equal(brighter[0], brighter[1]);
    assert.equal(brighter[1], brighter[2]);

    // Negative brightness (-20)
    const darker = applyColorCalibration(...baseColor, { brightness: -20 });
    assert.ok(darker[0] < baseColor[0]);

    // Extreme clamp check
    const maxClamped = applyColorCalibration(240, 240, 240, { brightness: 50 });
    assert.deepEqual(maxClamped, [255, 255, 255]);

    const minClamped = applyColorCalibration(20, 20, 20, { brightness: -50 });
    assert.deepEqual(minClamped, [0, 0, 0]);
});

test("Color Calibration: Contrast adjustments", () => {
    // Value below 128 should become lower with increased contrast
    // Value above 128 should become higher with increased contrast
    const darkVal = 64;
    const lightVal = 192;

    const [cDark] = applyColorCalibration(darkVal, darkVal, darkVal, { contrast: 30 });
    const [cLight] = applyColorCalibration(lightVal, lightVal, lightVal, { contrast: 30 });

    assert.ok(cDark < darkVal, "Contrast increase should darken values below 128");
    assert.ok(cLight > lightVal, "Contrast increase should brighten values above 128");

    // Decreased contrast compresses towards 128
    const [dDark] = applyColorCalibration(darkVal, darkVal, darkVal, { contrast: -30 });
    const [dLight] = applyColorCalibration(lightVal, lightVal, lightVal, { contrast: -30 });

    assert.ok(dDark > darkVal, "Contrast decrease should push values below 128 towards 128");
    assert.ok(dLight < lightVal, "Contrast decrease should push values above 128 towards 128");
});

test("Color Calibration: Saturation adjustments", () => {
    // Pure red [200, 50, 50]
    const red = 200;
    const green = 50;
    const blue = 50;

    // Full desaturation (-50) should produce grayscale (all channels equal or almost equal)
    const [grayR, grayG, grayB] = applyColorCalibration(red, green, blue, { saturation: -50 });
    assert.equal(grayR, grayG);
    assert.equal(grayG, grayB);

    // Boosted saturation (+30) increases difference between max and min channel
    const [satR, satG] = applyColorCalibration(red, green, blue, { saturation: 30 });
    assert.ok(satR - satG > red - green, "Saturation boost should widen channel difference");
});

test("Color Calibration: Color Temperature (Warmth)", () => {
    const neutral: [number, number, number] = [128, 128, 128];

    // Warm (+30): Red increases, Blue decreases
    const [warmR, , warmB] = applyColorCalibration(...neutral, { temperature: 30 });
    assert.ok(warmR > 128, "Warm temp increases red");
    assert.ok(warmB < 128, "Warm temp decreases blue");

    // Cool (-30): Red decreases, Blue increases
    const [coolR, , coolB] = applyColorCalibration(...neutral, { temperature: -30 });
    assert.ok(coolR < 128, "Cool temp decreases red");
    assert.ok(coolB > 128, "Cool temp increases blue");
});

test("Dynamic Edge Smoothing: Removes noise specks and fills single-cell contour notches", async () => {
    const { applyDynamicEdgeSmoothing } = await import("./imageProcessor.js");

    // 5x5 grid with:
    // - an isolated speck at (0, 0)
    // - a 3x3 solid block from x: 1..3, y: 1..3 with a notch at (2, 2)
    const grid: (string | null)[][] = [
        ["blue", null, null, null, null],
        [null, "red", "red", "red", null],
        [null, "red", null, "red", null],
        [null, "red", "red", "red", null],
        [null, null, null, null, null],
    ];

    const smoothed = applyDynamicEdgeSmoothing(grid, 5, 5);

    // Isolated speck at (0, 0) should be removed
    assert.equal(smoothed[0][0], null, "Single floating speck should be pruned");

    // Single notch at (2, 2) surrounded by red on all 4 sides should be filled with red
    assert.equal(smoothed[2][2], "red", "Contour notch surrounded by red should be smoothed");

    // Solid blocks should remain intact
    assert.equal(smoothed[1][1], "red");
    assert.equal(smoothed[3][3], "red");
});
