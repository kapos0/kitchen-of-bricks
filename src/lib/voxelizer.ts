export function extrudeGridTo3DVoxels(
    grid2D: (string | null)[][],
    depthStuds: number,
    addBaseplate: boolean,
    baseplateColorId: string,
): (string | null)[][][] {
    if (!Number.isInteger(depthStuds) || depthStuds < 1) {
        throw new RangeError("depthStuds must be a positive integer.");
    }

    const height = grid2D.length;
    const width = grid2D[0]?.length ?? 0;

    if (grid2D.some((row) => row.length !== width)) {
        throw new Error("grid2D must contain rows with equal lengths.");
    }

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

    for (let y = 0; y < height; y += 1) {
        for (let z = 0; z < depthStuds; z += 1) {
            for (let x = 0; x < width; x += 1) {
                voxelGrid[y + offsetY][z + offsetZ][x + offsetX] =
                    grid2D[y][x];
            }
        }
    }

    return voxelGrid;
}
