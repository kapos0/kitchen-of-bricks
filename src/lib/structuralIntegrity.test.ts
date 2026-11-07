import test from "node:test";
import assert from "node:assert/strict";
import { analyzeLayerIntegrity } from "./structuralIntegrity.js";
import type { BuildLayer } from "@/types/brick.js";

test("analyzeLayerIntegrity: Base layer is 100% supported", () => {
    const baseLayer: BuildLayer = {
        layerIndex: 0,
        requiredPartsSummary: { "2x4": 1 },
        bricks: [
            {
                uid: "b1",
                partId: "2x4",
                colorId: "blue",
                x: 0,
                y: 0,
                z: 0,
                widthStuds: 4,
                depthStuds: 2,
                isSupported: true,
            },
        ],
    };

    const report = analyzeLayerIntegrity(baseLayer);
    assert.equal(report.layerIndex, 0);
    assert.equal(report.supportPercentage, 100);
    assert.equal(report.floatingBricksCount, 0);
    assert.equal(report.overhangBricksCount, 0);
    assert.equal(report.status, "EXCELLENT");
});

test("analyzeLayerIntegrity: Overhang and Floating detection", () => {
    const layer0: BuildLayer = {
        layerIndex: 0,
        requiredPartsSummary: { "2x4": 1 },
        bricks: [
            {
                uid: "b0",
                partId: "2x4",
                colorId: "red",
                x: 0,
                y: 0,
                z: 0,
                widthStuds: 4,
                depthStuds: 2,
                isSupported: true,
            },
        ],
    };

    // Layer 1 with 1 cantilever/overhang brick and 1 completely floating brick
    const layer1: BuildLayer = {
        layerIndex: 1,
        requiredPartsSummary: { "2x4": 2 },
        bricks: [
            // Overhang: overlaps x:2..3, overhangs x:4..5
            {
                uid: "b_overhang",
                partId: "2x4",
                colorId: "blue",
                x: 2,
                y: 1,
                z: 0,
                widthStuds: 4,
                depthStuds: 2,
                isSupported: true,
            },
            // Completely floating at x:10
            {
                uid: "b_floating",
                partId: "2x2",
                colorId: "yellow",
                x: 10,
                y: 1,
                z: 0,
                widthStuds: 2,
                depthStuds: 2,
                isSupported: false,
            },
        ],
    };

    const report = analyzeLayerIntegrity(layer1, layer0);
    assert.equal(report.layerIndex, 1);
    assert.equal(report.floatingBricksCount, 1);
    assert.equal(report.overhangBricksCount, 1);
    assert.equal(report.status, "CRITICAL");
    assert.ok(report.supportPercentage < 100);

    const overhangDetails = report.brickDetails.get("b_overhang");
    assert.ok(overhangDetails);
    assert.equal(overhangDetails?.isOverhang, true);
    assert.equal(overhangDetails?.isFloating, false);
    assert.equal(overhangDetails?.supportedStuds, 4); // 2 studs wide * 2 studs deep
    assert.equal(overhangDetails?.totalStuds, 8);

    const floatingDetails = report.brickDetails.get("b_floating");
    assert.ok(floatingDetails);
    assert.equal(floatingDetails?.isFloating, true);
    assert.equal(floatingDetails?.supportedStuds, 0);
});

test("analyzeLayerIntegrity: Interlocking across multiple lower bricks", () => {
    // 2 side-by-side 2x2 bricks in layer 0
    const layer0: BuildLayer = {
        layerIndex: 0,
        requiredPartsSummary: { "2x2": 2 },
        bricks: [
            {
                uid: "b0_left",
                partId: "2x2",
                colorId: "white",
                x: 0,
                y: 0,
                z: 0,
                widthStuds: 2,
                depthStuds: 2,
                isSupported: true,
            },
            {
                uid: "b0_right",
                partId: "2x2",
                colorId: "white",
                x: 2,
                y: 0,
                z: 0,
                widthStuds: 2,
                depthStuds: 2,
                isSupported: true,
            },
        ],
    };

    // Layer 1 has a 2x4 spanning across both lower bricks (running bond / staggered seam)
    const layer1: BuildLayer = {
        layerIndex: 1,
        requiredPartsSummary: { "2x4": 1 },
        bricks: [
            {
                uid: "b1_span",
                partId: "2x4",
                colorId: "blue",
                x: 0,
                y: 1,
                z: 0,
                widthStuds: 4,
                depthStuds: 2,
                isSupported: true,
            },
        ],
    };

    const report = analyzeLayerIntegrity(layer1, layer0);
    assert.equal(report.status, "EXCELLENT");
    assert.equal(report.interlockedBricksCount, 1);
    assert.equal(report.interlockPercentage, 100);
    const spanDetails = report.brickDetails.get("b1_span");
    assert.equal(spanDetails?.isInterlocked, true);
    assert.equal(spanDetails?.lowerSupportingBrickUids.length, 2);
});
