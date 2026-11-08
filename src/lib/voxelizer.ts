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

    const mode: VolumeGenerationMode = options?.mode ?? "CHARACTER_VOXEL";
    const isHollow = mode === "CUP_REVOLVE" && (options?.isHollow ?? true);
    const wallThickness = Math.max(1, options?.wallThicknessStuds ?? 1.5);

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

    // For CHARACTER_VOXEL: apply anatomical shoulder slope smoothing so foreshortened/diagonal shoulders don't have sudden 2-3 stud notches
    const workingGrid2D: (string | null)[][] =
        mode === "CHARACTER_VOXEL"
            ? grid2D.map((row) => [...row])
            : grid2D;

    if (mode === "CHARACTER_VOXEL") {
        for (let y = 1; y < height - 1; y += 1) {
            let leftRow = -1;
            let rightRow = -1;
            let leftBelow = -1;
            let rightBelow = -1;
            for (let x = 0; x < width; x += 1) {
                if (workingGrid2D[y][x] !== null) {
                    if (leftRow === -1) leftRow = x;
                    rightRow = x;
                }
                if (workingGrid2D[y - 1][x] !== null) {
                    if (leftBelow === -1) leftBelow = x;
                    rightBelow = x;
                }
            }
            // In the shoulder zone (50% to 85% of character height)
            if (y >= Math.floor(height * 0.50) && y <= Math.floor(height * 0.85)) {
                // Right shoulder smoothing (e.g. Steve's left shoulder on viewer's right)
                if (rightBelow > rightRow + 1 && rightRow >= 0) {
                    const fillTo = Math.min(rightBelow - 1, rightRow + 2);
                    const fillCol = workingGrid2D[y - 1][fillTo] ?? workingGrid2D[y][rightRow];
                    for (let x = rightRow + 1; x <= fillTo; x += 1) {
                        workingGrid2D[y][x] = fillCol;
                    }
                }
                // Left shoulder smoothing (e.g. Steve's right shoulder on viewer's left)
                if (leftBelow < leftRow - 1 && leftRow >= 0 && leftBelow >= 0) {
                    const fillTo = Math.max(leftBelow + 1, leftRow - 2);
                    const fillCol = workingGrid2D[y - 1][fillTo] ?? workingGrid2D[y][leftRow];
                    for (let x = fillTo; x < leftRow; x += 1) {
                        workingGrid2D[y][x] = fillCol;
                    }
                }
            }
        }
    }

    // Precompute 2D Distance Transform for organic and character sculpted inflation
    const { dist: dist2D, maxDist } =
        mode === "CHARACTER_VOXEL" || mode === "SCULPTED_ROUND" || mode === "BAS_RELIEF"
            ? compute2DDistanceTransform(workingGrid2D)
            : { dist: [], maxDist: 1 };

    // Global body and handle detection across the entire model for CUP_REVOLVE
    let globalBodyStart = 0;
    let globalBodyEnd = width - 1;
    let handleOnRight = true;
    let hasSideHandle = false;

    if (mode === "CUP_REVOLVE") {
        // Find rows with multiple runs to identify the distinct cup body column
        const multiRunRows: Array<{ bodyRun: Run; handleRuns: Run[] }> = [];
        for (let y = 0; y < height; y += 1) {
            const runs = findRowRuns(grid2D[y]);
            if (runs.length >= 2) {
                const sorted = [...runs].sort((a, b) => b.width - a.width);
                multiRunRows.push({
                    bodyRun: sorted[0],
                    handleRuns: sorted.slice(1),
                });
            }
        }

        if (multiRunRows.length > 0) {
            hasSideHandle = true;
            // Compute median body start and end to avoid distortions on handle attachment rows
            const bodyStarts = multiRunRows.map((r) => r.bodyRun.start).sort((a, b) => a - b);
            const bodyEnds = multiRunRows.map((r) => r.bodyRun.end).sort((a, b) => a - b);
            globalBodyStart = bodyStarts[Math.floor(bodyStarts.length / 2)];
            globalBodyEnd = bodyEnds[Math.floor(bodyEnds.length / 2)];

            // Determine if handle is predominantly on the right or left
            const handleXSum = multiRunRows.reduce((sum, r) => {
                const hCenterX = (r.handleRuns[0].start + r.handleRuns[0].end) / 2;
                return sum + hCenterX;
            }, 0);
            const avgHandleX = handleXSum / multiRunRows.length;
            const avgBodyX = (globalBodyStart + globalBodyEnd) / 2;
            handleOnRight = avgHandleX > avgBodyX;
        } else {
            // Single body cylinder / vase / bottle (no separate handle)
            let minX = width;
            let maxX = 0;
            for (let y = 0; y < height; y += 1) {
                const runs = findRowRuns(grid2D[y]);
                for (const r of runs) {
                    if (r.start < minX) minX = r.start;
                    if (r.end > maxX) maxX = r.end;
                }
            }
            if (minX <= maxX) {
                globalBodyStart = minX;
                globalBodyEnd = maxX;
            }
        }
    }

    for (let y = 0; y < height; y += 1) {
        const row = workingGrid2D[y];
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
            // 1. Separate body and handle on this row using global bounds
            let rowBodyRun: Run | null = null;
            const rowHandleRuns: Run[] = [];

            if (hasSideHandle) {
                for (const run of runs) {
                    const runCenter = (run.start + run.end) / 2;
                    const isHandlePosition = handleOnRight
                        ? runCenter > globalBodyEnd
                        : runCenter < globalBodyStart;

                    if (isHandlePosition) {
                        rowHandleRuns.push(run);
                    } else if (
                        run.start <= globalBodyStart + 2 &&
                        run.end >= globalBodyEnd - 2 &&
                        run.width > (globalBodyEnd - globalBodyStart + 1) * 1.15
                    ) {
                        // Merged row where body and handle connect seamlessly without a gap
                        if (handleOnRight) {
                            rowBodyRun = {
                                start: run.start,
                                end: globalBodyEnd,
                                width: globalBodyEnd - run.start + 1,
                            };
                            rowHandleRuns.push({
                                start: globalBodyEnd,
                                end: run.end,
                                width: run.end - globalBodyEnd + 1,
                            });
                        } else {
                            rowBodyRun = {
                                start: globalBodyStart,
                                end: run.end,
                                width: run.end - globalBodyStart + 1,
                            };
                            rowHandleRuns.push({
                                start: run.start,
                                end: globalBodyStart,
                                width: globalBodyStart - run.start + 1,
                            });
                        }
                    } else if (!rowBodyRun || run.width > rowBodyRun.width) {
                        rowBodyRun = run;
                    }
                }
            } else {
                rowBodyRun = [...runs].sort((a, b) => b.width - a.width)[0];
            }

            // 2. Generate pristine circular/elliptical cup body
            if (rowBodyRun) {
                const bodyCenterX = (rowBodyRun.start + rowBodyRun.end) / 2;
                const bodyRadiusX = Math.max(1, rowBodyRun.width / 2);
                const bodyRadiusZ = Math.max(1, Math.min(bodyRadiusX, midZ));

                // Bottom base layers are solid to form the liquid basin (lower 12-15% of height)
                const baseHeight = Math.max(1, Math.floor(height * 0.12));
                const isBaseLayer = y < baseHeight;

                const minX = Math.floor(bodyCenterX - bodyRadiusX);
                const maxX = Math.ceil(bodyCenterX + bodyRadiusX);

                for (let x = Math.max(0, minX); x <= Math.min(width - 1, maxX); x += 1) {
                    const normX = (x - bodyCenterX) / bodyRadiusX;
                    if (Math.abs(normX) > 1.0) continue;

                    const sampleX = Math.min(
                        rowBodyRun.end,
                        Math.max(rowBodyRun.start, Math.round(x)),
                    );
                    const color = row[sampleX] ?? row[rowBodyRun.start];
                    if (!color) continue;

                    for (let z = 0; z < depthStuds; z += 1) {
                        const normZ = (z - midZ) / bodyRadiusZ;
                        const distSq = normX * normX + normZ * normZ;

                        if (distSq <= 1.05) {
                            // Check if inside hollow cavity
                            if (isHollow && !isBaseLayer) {
                                const innerRadiusX = Math.max(0.8, bodyRadiusX - wallThickness);
                                const innerRadiusZ = Math.max(0.8, bodyRadiusZ - wallThickness);
                                const innerDistSq =
                                    ((x - bodyCenterX) / innerRadiusX) ** 2 +
                                    ((z - midZ) / innerRadiusZ) ** 2;

                                if (innerDistSq < 0.96) {
                                    // Empty hollow interior of the cup
                                    continue;
                                }
                            }

                            setVoxel(x, y, z, color);
                        }
                    }
                }
            }

            // 3. Generate side handle with realistic arched/rounded 3D cross-section
            // Handle depth in Z is centered around midZ and has solid anchoring into the cup body
            const maxHandleHalf = Math.max(
                1.0,
                Math.min(2.5, depthStuds * 0.22),
            );

            for (const handleRun of rowHandleRuns) {
                const handleCenterX = (handleRun.start + handleRun.end) / 2;
                const handleRadiusX = Math.max(0.5, handleRun.width / 2);

                // Anchor handle by extending 1 stud towards the cup body for seamless mechanical connection
                const anchorStart = handleOnRight
                    ? Math.max(0, handleRun.start - 1)
                    : handleRun.start;
                const anchorEnd = handleOnRight
                    ? handleRun.end
                    : Math.min(width - 1, handleRun.end + 1);

                for (let x = anchorStart; x <= anchorEnd; x += 1) {
                    const sampleX = Math.min(
                        handleRun.end,
                        Math.max(handleRun.start, x),
                    );
                    const color = row[sampleX] ?? row[handleRun.start];
                    if (!color) continue;

                    const u =
                        handleRadiusX > 0
                            ? Math.min(1, Math.abs((x - handleCenterX) / handleRadiusX))
                            : 0;
                    const zHalf = Math.max(
                        0.8,
                        Math.round(maxHandleHalf * Math.sqrt(Math.max(0, 1 - u * u))),
                    );

                    const minZ = Math.max(0, Math.round(midZ - zHalf));
                    const maxZ = Math.min(depthStuds - 1, Math.round(midZ + zHalf));

                    for (let z = minZ; z <= maxZ; z += 1) {
                        setVoxel(x, y, z, color);
                    }
                }
            }
            continue;
        }

        if (mode === "CHARACTER_VOXEL") {
            // 3B Karakter & Figür Hacimlendirmesi (Oyun karakterleri, figürler, maskotlar):
            // 1. Gövde, kafa ve her iki omuz derin ve %100 DOLU iç hacme sahip olur.
            // 2. Kollar, bacaklar ve omuzlar kesinlikle kağıt gibi inceltilmez; her iki omuz da tam kalınlıkta (en az %85 Z-derinliğinde) üretilir.
            // 3. Kesinlikle kupa gibi delinmez, içi boşaltılmaz; her piksel zMin'den zMax'a kadar kesintisiz tuğla ile doldurulur.
            for (let x = 0; x < width; x += 1) {
                const color = row[x];
                if (color === null) continue;

                const d = dist2D[y][x];
                const normD = Math.min(1, d / (maxDist * 0.7 + 0.5));
                // High structural baseline: ensures limbs, shoulders & accessories maintain 85-100% depth
                const depthFraction = 0.85 + 0.15 * Math.sin(normD * Math.PI * 0.5);
                const zExtent = Math.max(1, Math.round(midZ * depthFraction));

                const zMin = Math.max(0, Math.round(midZ - zExtent));
                const zMax = Math.min(depthStuds - 1, Math.round(midZ + zExtent));

                for (let z = zMin; z <= zMax; z += 1) {
                    setVoxel(x, y, z, color);
                }
            }
            continue;
        }

        if (mode === "SCULPTED_ROUND") {
            // Full 2D Distance-Transform bilateral organic sculpting:
            // Every pixel curves smoothly away from its boundary in X and Y, with minimum 1-stud presence
            for (let x = 0; x < width; x += 1) {
                const color = row[x];
                if (color === null) continue;

                const d = dist2D[y][x];
                const normD = Math.min(1, d / (maxDist * 0.75 + 0.5));
                const depthFactor = Math.max(0.18, Math.sqrt(Math.max(0, 1 - (1 - normD) ** 2)));
                const zExtent = Math.max(1, Math.round(midZ * depthFactor));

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
                    1,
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
