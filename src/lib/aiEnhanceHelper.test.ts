import test from "node:test";
import assert from "node:assert/strict";
import {
    buildBrickRedrawPrompt,
    detectImageMimeFromBytes,
    normalizeAiAspectRatio,
    normalizeAiEnhanceStyle,
    pickAspectRatioForDimensions,
    validateUploadedImageBuffer,
} from "./aiEnhanceHelper";

test("detectImageMimeFromBytes identifies valid PNG, JPEG, and WEBP magic bytes", () => {
    const png = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const jpeg = new Uint8Array([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const webp = new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const invalid = new Uint8Array([
        0x3c, 0x73, 0x76, 0x67, 0x3e, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]);

    assert.equal(detectImageMimeFromBytes(png), "image/png");
    assert.equal(detectImageMimeFromBytes(jpeg), "image/jpeg");
    assert.equal(detectImageMimeFromBytes(webp), "image/webp");
    assert.equal(detectImageMimeFromBytes(invalid), null);
});

test("validateUploadedImageBuffer enforces size, magic bytes, and MIME allowlist", () => {
    const validPng = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const ok = validateUploadedImageBuffer(validPng, "image/png", 1024);
    assert.equal(ok.valid, true);
    if (ok.valid) {
        assert.equal(ok.mimeType, "image/png");
    }

    const empty = validateUploadedImageBuffer(new Uint8Array(), "image/png", 1024);
    assert.equal(empty.valid, false);

    const tooLarge = validateUploadedImageBuffer(validPng, "image/png", 8);
    assert.equal(tooLarge.valid, false);

    const svgSpoof = validateUploadedImageBuffer(
        validPng,
        "image/svg+xml",
        1024,
    );
    assert.equal(svgSpoof.valid, false);
});

test("normalizeAiEnhanceStyle and normalizeAiAspectRatio fall back safely", () => {
    assert.equal(normalizeAiEnhanceStyle("minecraft"), "minecraft");
    assert.equal(normalizeAiEnhanceStyle("lego"), "lego");
    assert.equal(normalizeAiEnhanceStyle("chibi-voxel"), "chibi-voxel");
    assert.equal(normalizeAiEnhanceStyle("unknown-injection"), "minecraft");

    assert.equal(normalizeAiAspectRatio("3:4"), "3:4");
    assert.equal(normalizeAiAspectRatio("4:3"), "4:3");
    assert.equal(normalizeAiAspectRatio("16:9"), "1:1");
});

test("pickAspectRatioForDimensions selects portrait, square, or landscape ratios", () => {
    assert.equal(pickAspectRatioForDimensions(600, 900), "3:4");
    assert.equal(pickAspectRatioForDimensions(800, 800), "1:1");
    assert.equal(pickAspectRatioForDimensions(1200, 800), "4:3");
});

test("buildBrickRedrawPrompt produces simplified flat-color instructions for minecraft, lego, and chibi-voxel styles", () => {
    const minecraftPrompt = buildBrickRedrawPrompt("minecraft");
    assert.ok(minecraftPrompt.includes("Minecraft-style blocky voxel"));
    assert.ok(minecraftPrompt.includes("5 TO 7 FLAT"));
    assert.ok(minecraftPrompt.includes("#FFFFFF"));

    const legoPrompt = buildBrickRedrawPrompt("lego");
    assert.ok(legoPrompt.includes("LEGO"));
    assert.ok(legoPrompt.includes("5 TO 7 FLAT"));
    assert.ok(legoPrompt.includes("#FFFFFF"));

    const chibiPrompt = buildBrickRedrawPrompt("chibi-voxel");
    assert.ok(chibiPrompt.includes("voxel toy figurine"));
    assert.ok(chibiPrompt.includes("5 TO 7 FLAT"));
});
