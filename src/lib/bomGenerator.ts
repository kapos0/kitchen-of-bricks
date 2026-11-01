import type {
    BOMItem,
    BuildLayer,
    FilamentColor,
    PlacedBrick,
} from "@/types/brick";

interface OccupiedCell {
    brick: PlacedBrick;
    x: number;
    z: number;
}

function cloneLayer(layer: BuildLayer): BuildLayer {
    return {
        layerIndex: layer.layerIndex,
        bricks: layer.bricks.map((brick) => ({ ...brick })),
        requiredPartsSummary: { ...layer.requiredPartsSummary },
    };
}

function brickCoversCell(brick: PlacedBrick, x: number, z: number): boolean {
    return (
        x >= brick.x &&
        x < brick.x + brick.widthStuds &&
        z >= brick.z &&
        z < brick.z + brick.depthStuds
    );
}

function findBrickAt(
    layers: BuildLayer[],
    y: number,
    x: number,
    z: number,
): OccupiedCell | null {
    const layer = layers[y];
    if (!layer) {
        return null;
    }

    const brick = layer.bricks.find((candidate) =>
        brickCoversCell(candidate, x, z),
    );
    return brick ? { brick, x, z } : null;
}

function addSupportBrick(
    layer: BuildLayer,
    y: number,
    x: number,
    z: number,
    supportColorId: string,
): void {
    const uid = `support_${y}_${z}_${x}_1x1`;
    const supportBrick: PlacedBrick = {
        uid,
        partId: "1x1",
        colorId: supportColorId,
        x,
        y,
        z,
        widthStuds: 1,
        depthStuds: 1,
        isSupported: y <= 1,
    };
    layer.bricks.push(supportBrick);

    const summaryKey = `1x1_${supportColorId}`;
    layer.requiredPartsSummary[summaryKey] =
        (layer.requiredPartsSummary[summaryKey] ?? 0) + 1;
}

export function resolveFloatingBricks(
    layers: BuildLayer[],
    supportColorId: string,
): BuildLayer[] {
    const resolvedLayers = layers.map(cloneLayer);

    for (let y = resolvedLayers.length - 1; y >= 1; y -= 1) {
        const layer = resolvedLayers[y];
        const floatingBricks = layer.bricks.filter(
            (brick) => !brick.isSupported,
        );

        for (const brick of floatingBricks) {
            for (
                let supportX = brick.x;
                supportX < brick.x + brick.widthStuds;
                supportX += 1
            ) {
                for (
                    let supportZ = brick.z;
                    supportZ < brick.z + brick.depthStuds;
                    supportZ += 1
                ) {
                    let supportY = y - 1;

                    while (supportY >= 0) {
                        const occupied = findBrickAt(
                            resolvedLayers,
                            supportY,
                            supportX,
                            supportZ,
                        );
                        if (occupied) {
                            break;
                        }

                        addSupportBrick(
                            resolvedLayers[supportY],
                            supportY,
                            supportX,
                            supportZ,
                            supportColorId,
                        );
                        supportY -= 1;
                    }
                }
            }

            brick.isSupported = true;
        }
    }

    return resolvedLayers;
}

function normalizedPartId(brick: PlacedBrick): string {
    const shortSide = Math.min(brick.widthStuds, brick.depthStuds);
    const longSide = Math.max(brick.widthStuds, brick.depthStuds);
    return `${shortSide}x${longSide}`;
}

export function generateBOM(
    layers: BuildLayer[],
    palette: FilamentColor[],
): BOMItem[] {
    const paletteById = new Map(palette.map((color) => [color.id, color]));
    const grouped = new Map<string, BOMItem>();

    for (const layer of layers) {
        for (const brick of layer.bricks) {
            const color = paletteById.get(brick.colorId);
            if (!color) {
                throw new Error(
                    `No filament palette entry found for color "${brick.colorId}".`,
                );
            }

            const partId = normalizedPartId(brick);
            const key = `${partId}_${brick.colorId}`;
            const existing = grouped.get(key);
            if (existing) {
                existing.count += 1;
                continue;
            }

            grouped.set(key, {
                partId,
                partLabel: partId,
                colorId: brick.colorId,
                colorName: color.name,
                colorHex: color.hex,
                count: 1,
                widthStuds: Math.min(brick.widthStuds, brick.depthStuds),
                depthStuds: Math.max(brick.widthStuds, brick.depthStuds),
            });
        }
    }

    return [...grouped.values()].sort((first, second) => {
        const colorComparison = first.colorName.localeCompare(
            second.colorName,
            "tr",
        );
        if (colorComparison !== 0) {
            return colorComparison;
        }

        const firstArea = first.widthStuds * first.depthStuds;
        const secondArea = second.widthStuds * second.depthStuds;
        if (firstArea !== secondArea) {
            return secondArea - firstArea;
        }

        return first.partId.localeCompare(second.partId, "en");
    });
}
