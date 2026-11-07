import { PHYSICAL_SPECS } from "@/constants/brickSpecs";
import type { BuildLayer } from "@/types/brick";

export interface BrickIntegrity {
    uid: string;
    totalStuds: number;
    supportedStuds: number;
    supportRatio: number; // 0..1
    isFloating: boolean;
    isOverhang: boolean;
    isInterlocked: boolean; // spans across 2+ lower bricks
    lowerSupportingBrickUids: string[];
}

export interface LayerIntegrityReport {
    layerIndex: number;
    heightMm: number;
    brickCount: number;
    totalStuds: number;
    supportedStuds: number;
    supportPercentage: number;
    floatingBricksCount: number;
    overhangBricksCount: number;
    interlockedBricksCount: number;
    interlockPercentage: number;
    status: "EXCELLENT" | "WARNING" | "CRITICAL";
    statusLabel: string;
    brickDetails: Map<string, BrickIntegrity>;
}

export function analyzeLayerIntegrity(
    currentLayer?: BuildLayer,
    previousLayer?: BuildLayer,
): LayerIntegrityReport {
    if (!currentLayer || currentLayer.bricks.length === 0) {
        const layerIdx = currentLayer?.layerIndex ?? 0;
        return {
            layerIndex: layerIdx,
            heightMm: (layerIdx + 1) * PHYSICAL_SPECS.BRICK_HEIGHT_MM,
            brickCount: 0,
            totalStuds: 0,
            supportedStuds: 0,
            supportPercentage: 100,
            floatingBricksCount: 0,
            overhangBricksCount: 0,
            interlockedBricksCount: 0,
            interlockPercentage: 100,
            status: "EXCELLENT",
            statusLabel: "Boş Katman",
            brickDetails: new Map(),
        };
    }

    const isBaseLayer = currentLayer.layerIndex === 0 || !previousLayer;
    const lowerGrid = new Map<string, string>(); // "x:z" -> brickUid

    if (previousLayer) {
        for (const brick of previousLayer.bricks) {
            for (let dx = 0; dx < brick.widthStuds; dx += 1) {
                for (let dz = 0; dz < brick.depthStuds; dz += 1) {
                    lowerGrid.set(`${brick.x + dx}:${brick.z + dz}`, brick.uid);
                }
            }
        }
    }

    let totalStuds = 0;
    let supportedStuds = 0;
    let floatingBricksCount = 0;
    let overhangBricksCount = 0;
    let interlockedBricksCount = 0;
    const brickDetails = new Map<string, BrickIntegrity>();

    for (const brick of currentLayer.bricks) {
        const brickTotalStuds = brick.widthStuds * brick.depthStuds;
        totalStuds += brickTotalStuds;

        if (isBaseLayer) {
            supportedStuds += brickTotalStuds;
            brickDetails.set(brick.uid, {
                uid: brick.uid,
                totalStuds: brickTotalStuds,
                supportedStuds: brickTotalStuds,
                supportRatio: 1,
                isFloating: false,
                isOverhang: false,
                isInterlocked: true,
                lowerSupportingBrickUids: [],
            });
            continue;
        }

        let brickSupportedStuds = 0;
        const lowerUids = new Set<string>();

        for (let dx = 0; dx < brick.widthStuds; dx += 1) {
            for (let dz = 0; dz < brick.depthStuds; dz += 1) {
                const key = `${brick.x + dx}:${brick.z + dz}`;
                const lowerUid = lowerGrid.get(key);
                if (lowerUid) {
                    brickSupportedStuds += 1;
                    lowerUids.add(lowerUid);
                }
            }
        }

        supportedStuds += brickSupportedStuds;
        const isFloating = brickSupportedStuds === 0;
        const isOverhang =
            brickSupportedStuds > 0 && brickSupportedStuds < brickTotalStuds;
        const isInterlocked = lowerUids.size >= 2;

        if (isFloating) floatingBricksCount += 1;
        if (isOverhang) overhangBricksCount += 1;
        if (isInterlocked) interlockedBricksCount += 1;

        brickDetails.set(brick.uid, {
            uid: brick.uid,
            totalStuds: brickTotalStuds,
            supportedStuds: brickSupportedStuds,
            supportRatio:
                brickTotalStuds > 0 ? brickSupportedStuds / brickTotalStuds : 0,
            isFloating,
            isOverhang,
            isInterlocked,
            lowerSupportingBrickUids: [...lowerUids],
        });
    }

    const supportPercentage =
        totalStuds > 0 ? Math.round((supportedStuds / totalStuds) * 100) : 100;
    const interlockPercentage =
        currentLayer.bricks.length > 0
            ? Math.round(
                  (interlockedBricksCount / currentLayer.bricks.length) * 100,
              )
            : 100;

    let status: "EXCELLENT" | "WARNING" | "CRITICAL" = "EXCELLENT";
    let statusLabel = "%100 Destekli & Sağlam Kenetlenme";

    if (floatingBricksCount > 0) {
        status = "CRITICAL";
        statusLabel = `${floatingBricksCount} Desteksiz / Havada Kalan Parça`;
    } else if (overhangBricksCount > 0 || supportPercentage < 90) {
        status = "WARNING";
        statusLabel = `%${supportPercentage} Taban Desteği (${overhangBricksCount} Çıkıntılı Parça)`;
    }

    return {
        layerIndex: currentLayer.layerIndex,
        heightMm:
            (currentLayer.layerIndex + 1) * PHYSICAL_SPECS.BRICK_HEIGHT_MM,
        brickCount: currentLayer.bricks.length,
        totalStuds,
        supportedStuds,
        supportPercentage,
        floatingBricksCount,
        overhangBricksCount,
        interlockedBricksCount,
        interlockPercentage,
        status,
        statusLabel,
        brickDetails,
    };
}
