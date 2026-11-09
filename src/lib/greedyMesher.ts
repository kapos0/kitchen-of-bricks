import { BRICK_CATALOG } from "@/constants/brickSpecs";
import type { BuildLayer, PlacedBrick } from "@/types/brick";

type VoxelGrid = (string | null)[][][];

interface Candidate {
    partId: string;
    widthStuds: number;
    depthStuds: number;
    score: number;
    orientationPriority: number;
    area: number;
    bridgedBricksCount: number;
    supported: boolean;
}

function getPartVariants(): Array<{
    partId: string;
    widthStuds: number;
    depthStuds: number;
}> {
    const variants = BRICK_CATALOG.flatMap((part) => {
        const list = [
            {
                partId: part.id,
                widthStuds: part.widthStuds,
                depthStuds: part.depthStuds,
            },
        ];

        if (part.widthStuds !== part.depthStuds) {
            list.push({
                partId: part.id,
                widthStuds: part.depthStuds,
                depthStuds: part.widthStuds,
            });
        }

        return list;
    });

    // Sort by descending area so greedy mesher evaluates largest bricks (2x4, 2x3, 2x2, 1x4) first
    return variants.sort(
        (a, b) => b.widthStuds * b.depthStuds - a.widthStuds * a.depthStuds,
    );
}

function validateGrid(voxelGrid: VoxelGrid): {
    height: number;
    depth: number;
    width: number;
} {
    const height = voxelGrid.length;
    const depth = voxelGrid[0]?.length ?? 0;
    const width = voxelGrid[0]?.[0]?.length ?? 0;

    if (
        voxelGrid.some(
            (layer) =>
                layer.length !== depth ||
                layer.some((row) => row.length !== width),
        )
    ) {
        throw new Error("voxelGrid must have consistent dimensions.");
    }

    return { height, depth, width };
}

function createPreviousLayerUidMap(
    previousLayer: BuildLayer | undefined,
    depth: number,
    width: number,
): (string | null)[][] {
    const uidMap = Array.from({ length: depth }, () =>
        Array<string | null>(width).fill(null),
    );

    for (const brick of previousLayer?.bricks ?? []) {
        for (let z = brick.z; z < brick.z + brick.depthStuds; z += 1) {
            for (let x = brick.x; x < brick.x + brick.widthStuds; x += 1) {
                if (z >= 0 && z < depth && x >= 0 && x < width) {
                    uidMap[z][x] = brick.uid;
                }
            }
        }
    }

    return uidMap;
}

function findBestCandidate(
    voxelGrid: VoxelGrid,
    y: number,
    x: number,
    z: number,
    colorId: string,
    visited: boolean[][],
    previousLayerUidMap: (string | null)[][],
    previousLayer: VoxelGrid[number] | undefined,
    variants: Array<{
        partId: string;
        widthStuds: number;
        depthStuds: number;
    }>,
): Candidate | null {
    const depth = voxelGrid[y].length;
    const width = voxelGrid[y][0]?.length ?? 0;
    const prefersHorizontal = y % 2 === 0;
    let bestCandidate: Candidate | null = null;

    for (const variant of variants) {
        const endX = x + variant.widthStuds;
        const endZ = z + variant.depthStuds;
        if (endX > width || endZ > depth) {
            continue;
        }

        let fits = true;
        const lowerUids = new Set<string>();
        let supportedStudCount = 0;

        for (let candidateZ = z; candidateZ < endZ && fits; candidateZ += 1) {
            for (let candidateX = x; candidateX < endX; candidateX += 1) {
                if (
                    visited[candidateZ][candidateX] ||
                    voxelGrid[y][candidateZ][candidateX] !== colorId
                ) {
                    fits = false;
                    break;
                }

                if (y > 0) {
                    const lowerUid = previousLayerUidMap[candidateZ][candidateX];
                    if (lowerUid !== null) {
                        lowerUids.add(lowerUid);
                    }
                    if (previousLayer?.[candidateZ][candidateX] !== null) {
                        supportedStudCount += 1;
                    }
                }
            }
        }

        if (!fits) {
            continue;
        }

        const area = variant.widthStuds * variant.depthStuds;
        const bridgedBricksCount = lowerUids.size;

        // Structural consolidation:
        // Base score scales heavily with area (* 100) to ensure large structural bricks
        // (2x4, 2x3, 2x2, 1x4) are always favored over fragmenting into tiny 1x2 or 1x1 pieces.
        const baseScore = area * 100;
        const bridgeBonus =
            bridgedBricksCount > 1 ? bridgedBricksCount * 15 : 0;
        const depthBonus = variant.depthStuds > 1 ? 25 : 0;
        const orientationPriority =
            prefersHorizontal === variant.widthStuds > variant.depthStuds
                ? 10
                : 0;
        const supported = y === 0 || supportedStudCount > 0;
        const candidate: Candidate = {
            ...variant,
            score: baseScore + bridgeBonus + depthBonus + orientationPriority,
            orientationPriority,
            area,
            bridgedBricksCount,
            supported,
        };

        if (
            bestCandidate === null ||
            candidate.score > bestCandidate.score ||
            (candidate.score === bestCandidate.score &&
                candidate.area > bestCandidate.area) ||
            (candidate.score === bestCandidate.score &&
                candidate.orientationPriority >
                    bestCandidate.orientationPriority)
        ) {
            bestCandidate = candidate;
        }
    }

    return bestCandidate;
}

export function voxelGridToBuildLayers(voxelGrid: VoxelGrid): BuildLayer[] {
    const { height, depth, width } = validateGrid(voxelGrid);
    const variants = getPartVariants();
    const layers: BuildLayer[] = [];

    for (let y = 0; y < height; y += 1) {
        const visited = Array.from({ length: depth }, () =>
            Array<boolean>(width).fill(false),
        );
        const previousLayer = voxelGrid[y - 1];
        const previousLayerUidMap = createPreviousLayerUidMap(
            layers[y - 1],
            depth,
            width,
        );
        const bricks: PlacedBrick[] = [];
        const requiredPartsSummary: Record<string, number> = {};

        for (let z = 0; z < depth; z += 1) {
            for (let x = 0; x < width; x += 1) {
                if (visited[z][x] || voxelGrid[y][z][x] === null) {
                    continue;
                }

                const colorId = voxelGrid[y][z][x];
                if (colorId === null) {
                    continue;
                }

                const candidate = findBestCandidate(
                    voxelGrid,
                    y,
                    x,
                    z,
                    colorId,
                    visited,
                    previousLayerUidMap,
                    previousLayer,
                    variants,
                );
                if (candidate === null) {
                    throw new Error(
                        `Unable to mesh occupied voxel at y=${y}, z=${z}, x=${x}.`,
                    );
                }

                for (
                    let candidateZ = z;
                    candidateZ < z + candidate.depthStuds;
                    candidateZ += 1
                ) {
                    for (
                        let candidateX = x;
                        candidateX < x + candidate.widthStuds;
                        candidateX += 1
                    ) {
                        visited[candidateZ][candidateX] = true;
                    }
                }

                const uid = `${y}_${z}_${x}_${candidate.partId}`;
                const brick: PlacedBrick = {
                    uid,
                    partId: candidate.partId,
                    colorId,
                    x,
                    y,
                    z,
                    widthStuds: candidate.widthStuds,
                    depthStuds: candidate.depthStuds,
                    isSupported: candidate.supported,
                };
                bricks.push(brick);

                const summaryKey = `${candidate.partId}_${colorId}`;
                requiredPartsSummary[summaryKey] =
                    (requiredPartsSummary[summaryKey] ?? 0) + 1;
            }
        }

        layers.push({
            layerIndex: y,
            bricks,
            requiredPartsSummary,
        });
    }

    return layers;
}

export const greedyMesh = voxelGridToBuildLayers;
