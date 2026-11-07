import type { VolumeGenerationMode } from "@/types/brick";

export interface VoxelizerOptions {
    mode?: VolumeGenerationMode;
    isHollow?: boolean;
    wallThicknessStuds?: number;
}

interface Run {
    start: number;
    end: number;
    width: number;
}

function findRowRuns(row: (string | null)[]): Run[] {
    const runs: Run[] = [];
    let start = -1;

    for (let x = 0; x <= row.length; x += 1) {
        const val = x < row.length ? row[x] : null;
        if (val !== null && start === -1) {
            start = x;
        } else if ((val === null || x === row.length) && start !== -1) {
            runs.push({
                start,
                end: x - 1,
                width: x - start,
            });
            start = -1;
        }
    }
    return runs;
}

/**
 * Computes exact 2D distance to closest boundary (null pixel or canvas edge).
 * Provides smooth 2D distance transform for organic volumetric inflation.
 */
function compute2DDistanceTransform(
    grid2D: (string | null)[][],
): { dist: number[][]; maxDist: number } {
    const height = grid2D.length;
    const width = grid2D[0]?.length ?? 0;
    const INF = 9999;
    const dist: number[][] = Array.from({ length: height }, () =>
        Array<number>(width).fill(INF),
    );

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (grid2D[y][x] === null) {
                dist[y][x] = 0;
            }
        }
    }

    // Forward pass
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (grid2D[y][x] === null) continue;
            let d = dist[y][x];
            if (x > 0) d = Math.min(d, dist[y][x - 1] + 1);
            if (y > 0) d = Math.min(d, dist[y - 1][x] + 1);
            if (x > 0 && y > 0) d = Math.min(d, dist[y - 1][x - 1] + 1.414);
            if (x < width - 1 && y > 0) d = Math.min(d, dist[y - 1][x + 1] + 1.414);
            if (x === 0 || y === 0) d = Math.min(d, 1);
            dist[y][x] = d;
        }
    }

    // Backward pass
    let maxDist = 0;
    for (let y = height - 1; y >= 0; y -= 1) {
        for (let x = width - 1; x >= 0; x -= 1) {
            if (grid2D[y][x] === null) continue;
            let d = dist[y][x];
            if (x < width - 1) d = Math.min(d, dist[y][x + 1] + 1);
            if (y < height - 1) d = Math.min(d, dist[y + 1][x] + 1);
            if (x < width - 1 && y < height - 1) d = Math.min(d, dist[y + 1][x + 1] + 1.414);
            if (x > 0 && y < height - 1) d = Math.min(d, dist[y + 1][x - 1] + 1.414);
            if (x === width - 1 || y === height - 1) d = Math.min(d, 1);
            dist[y][x] = d;
            if (d > maxDist) maxDist = d;
        }
    }

    return { dist, maxDist: Math.max(1, maxDist) };
}

export function extrudeGridTo3DVoxels(
    grid2D: (string | null)[][],
    depthStuds: number,
    addBaseplate: boolean,
    baseplateColorId: string,
    options?: VoxelizerOptions,
): (string | null)[][][] {
    if (!Number.isInteger(depthStuds) || depthStuds < 1) {
        throw new RangeError("depthStuds must be a positive integer.");
    }

    const height = grid2D.length;
    const width = grid2D[0]?.length ?? 0;

    if (height === 0 || width === 0) {
        return [];
    }

    if (grid2D.some((row) => row.length !== width)) {
        throw new Error("grid2D must contain rows with equal lengths.");
    }

    const mode: VolumeGenerationMode = options?.mode ?? "CUP_REVOLVE";
    const isHollow = options?.isHollow ?? true;
    const wallThickness = Math.max(1, options?.wallThicknessStuds ?? 1);

    const voxelWidth = addBaseplate ? width + 2 : width;
    const voxelDepth = addBaseplate ? depthStuds + 2 : depthStuds;
    const voxelHeight = addBaseplate ? height + 1 : height;

    const voxelGrid: (string | null)[][][] = Array.from(
        { length: voxelHeight },
        () =>
            Array.from({ length: voxelDepth }, () =>
                Array<string | null>(voxelWidth).fill(null),
            ),
    );

    if (addBaseplate) {
        for (let z = 0; z < voxelDepth; z += 1) {
            voxelGrid[0][z].fill(baseplateColorId);
        }
    }

    const offsetX = addBaseplate ? 1 : 0;
    const offsetZ = addBaseplate ? 1 : 0;
    const offsetY = addBaseplate ? 1 : 0;

    const setVoxel = (
        x: number,
        y: number,
        z: number,
        colorId: string | null,
    ) => {
        const targetX = x + offsetX;
        const targetY = y + offsetY;
        const targetZ = z + offsetZ;
        if (
            targetY >= 0 &&
            targetY < voxelHeight &&
            targetZ >= 0 &&
            targetZ < voxelDepth &&
            targetX >= 0 &&
            targetX < voxelWidth
        ) {
            voxelGrid[targetY][targetZ][targetX] = colorId;
        }
    };

    const midZ = (depthStuds - 1) / 2;

    // Precompute 2D Distance Transform for organic sculpted inflation
    const { dist: dist2D, maxDist } =
        mode === "SCULPTED_ROUND" || mode === "BAS_RELIEF"
            ? compute2DDistanceTransform(grid2D)
            : { dist: [], maxDist: 1 };

    for (let y = 0; y < height; y += 1) {
        const row = grid2D[y];
        const runs = findRowRuns(row);

        if (runs.length === 0) {
            continue;
        }

        if (mode === "FLAT_EXTRUDE") {
            for (let z = 0; z < depthStuds; z += 1) {
                for (let x = 0; x < width; x += 1) {
                    if (row[x] !== null) {
                        setVoxel(x, y, z, row[x]);
                    }
                }
            }
            continue;
        }

        if (mode === "CUP_REVOLVE") {
            // Revolve/Cup mode:
            // Widest run represents the cylindrical / conical cup body.
            // Other runs represent the side handle.
            const bodyRun = [...runs].sort((a, b) => b.width - a.width)[0];
            const otherRuns = runs.filter((r) => r !== bodyRun);

            const bodyCenterX = (bodyRun.start + bodyRun.end) / 2;
            const bodyRadiusX = Math.max(1, bodyRun.width / 2);
            const bodyRadiusZ = Math.max(1, Math.min(bodyRadiusX, midZ));

            // Bottom base layers are solid to form the liquid basin
            const baseHeight = Math.max(1, Math.floor(height * 0.1));
            const isBaseLayer = y < baseHeight;

            // Generate circular / elliptical cup body
            const minX = Math.floor(bodyCenterX - bodyRadiusX);
            const maxX = Math.ceil(bodyCenterX + bodyRadiusX);

            for (let x = Math.max(0, minX); x <= Math.min(width - 1, maxX); x += 1) {
                const normX = (x - bodyCenterX) / bodyRadiusX;
                if (Math.abs(normX) > 1.0) continue;

                const sampleX = Math.min(
                    bodyRun.end,
                    Math.max(bodyRun.start, Math.round(x)),
                );
                const color = row[sampleX] ?? row[bodyRun.start];
                if (!color) continue;

                for (let z = 0; z < depthStuds; z += 1) {
                    const normZ = (z - midZ) / bodyRadiusZ;
                    const distSq = normX * normX + normZ * normZ;

                    if (distSq <= 1.05) {
                        // Check if inside hollow cavity
                        if (isHollow && !isBaseLayer) {
                            const innerRadiusX = Math.max(1, bodyRadiusX - wallThickness);
                            const innerRadiusZ = Math.max(1, bodyRadiusZ - wallThickness);
                            const innerDistSq =
                                ((x - bodyCenterX) / innerRadiusX) ** 2 +
                                ((z - midZ) / innerRadiusZ) ** 2;

                            if (innerDistSq < 0.98) {
                                // Empty hollow interior of the cup
                                continue;
                            }
                        }

                        setVoxel(x, y, z, color);
                    }
                }
            }

            // Generate handle with realistic arched/rounded 3D cross-section
            const maxHandleHalf = Math.max(
                0.5,
                Math.min(2.5, depthStuds * 0.25),
            );

            for (const handleRun of otherRuns) {
                const handleCenterX = (handleRun.start + handleRun.end) / 2;
                const handleRadiusX = Math.max(0.5, handleRun.width / 2);

                for (let x = handleRun.start; x <= handleRun.end; x += 1) {
                    const color = row[x];
                    if (!color) continue;

                    const u =
                        handleRadiusX > 0
                            ? Math.min(1, Math.abs((x - handleCenterX) / handleRadiusX))
                            : 0;
                    const zHalf = Math.max(
                        0,
                        Math.round(maxHandleHalf * Math.sqrt(Math.max(0, 1 - u * u))),
                    );

                    for (
                        let z = Math.max(0, Math.round(midZ - zHalf));
                        z <= Math.min(depthStuds - 1, Math.round(midZ + zHalf));
                        z += 1
                    ) {
                        setVoxel(x, y, z, color);
                    }
                }
            }
            continue;
        }

        if (mode === "SCULPTED_ROUND") {
            // Full 2D Distance-Transform inflation:
            // Every pixel curves smoothly away from its closest boundary in BOTH X and Y!
            for (let x = 0; x < width; x += 1) {
                const color = row[x];
                if (color === null) continue;

                const d = dist2D[y][x];
                // Smooth dome curve from boundary:
                const normD = Math.min(1, d / (maxDist * 0.85));
                const depthFactor = Math.sqrt(Math.max(0, 1 - (1 - normD) ** 2));
                const zExtent = Math.max(0, Math.round(midZ * depthFactor));

                const zMin = Math.max(0, Math.round(midZ - zExtent));
                const zMax = Math.min(depthStuds - 1, Math.round(midZ + zExtent));

                for (let z = zMin; z <= zMax; z += 1) {
                    setVoxel(x, y, z, color);
                }
            }
            continue;
        }

        if (mode === "BAS_RELIEF") {
            // Bas-relief: flat back at z = 0, contoured front based on 2D edge distance
            for (let x = 0; x < width; x += 1) {
                const color = row[x];
                if (color === null) continue;

                const d = dist2D[y][x];
                const normD = Math.min(1, d / (maxDist * 0.85));
                const depthHeight = Math.max(
                    0,
                    Math.round(
                        (depthStuds - 1) * Math.sqrt(Math.max(0, 1 - (1 - normD) ** 2)),
                    ),
                );

                for (let z = 0; z <= depthHeight; z += 1) {
                    setVoxel(x, y, z, color);
                }
            }
            continue;
        }
    }

    return voxelGrid;
}
