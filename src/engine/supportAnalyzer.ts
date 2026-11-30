import type { Brick, SupportReport, Voxel, VoxelModel } from './types';
import { voxelKey } from './voxelizer';

/**
 * Analyzes structural stability of a brick/voxel assembly.
 * Detects:
 * 1. Floating bricks/islands that are not transitively anchored to y = 0 (build plate) via vertical stacking.
 * 2. Unsupported overhangs (bricks on y > 0 that have zero solid support directly beneath them).
 */
export function analyzeSupports(model: VoxelModel, bricks: Brick[]): SupportReport {
  const occupied = new Set<string>();
  for (const v of model.voxels) {
    occupied.add(voxelKey(v.x, v.y, v.z));
  }

  // Group bricks by layer and map cell -> brick
  const cellToBrick = new Map<string, Brick>();
  for (const b of bricks) {
    for (let dz = 0; dz < b.spanZ; dz++) {
      for (let dx = 0; dx < b.spanX; dx++) {
        cellToBrick.set(voxelKey(b.x + dx, b.y, b.z + dz), b);
      }
    }
  }

  // BFS from all ground-level bricks (y === 0) upward/sideways through interlocking brick contact
  const groundedBrickIds = new Set<string>();
  const queue: Brick[] = [];

  for (const b of bricks) {
    if (b.y === 0) {
      groundedBrickIds.add(b.id);
      queue.push(b);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    // Any brick resting directly on top of `cur` OR sitting underneath `cur` connected via shared stud column
    for (let dz = 0; dz < cur.spanZ; dz++) {
      for (let dx = 0; dx < cur.spanX; dx++) {
        const cx = cur.x + dx;
        const cz = cur.z + dz;
        const above = cellToBrick.get(voxelKey(cx, cur.y + 1, cz));
        if (above && !groundedBrickIds.has(above.id)) {
          groundedBrickIds.add(above.id);
          queue.push(above);
        }
        if (cur.y > 0) {
          const below = cellToBrick.get(voxelKey(cx, cur.y - 1, cz));
          if (below && !groundedBrickIds.has(below.id)) {
            groundedBrickIds.add(below.id);
            queue.push(below);
          }
        }
      }
    }
  }

  const unsupportedBrickIds: string[] = [];
  const unsupportedVoxelKeys = new Set<string>();
  let floatingCount = 0;
  let overhangCount = 0;

  for (const b of bricks) {
    if (b.y === 0) continue;

    // Count how many cells of this brick rest directly on a solid voxel below
    let supportedCells = 0;
    for (let dz = 0; dz < b.spanZ; dz++) {
      for (let dx = 0; dx < b.spanX; dx++) {
        if (occupied.has(voxelKey(b.x + dx, b.y - 1, b.z + dz))) {
          supportedCells++;
        }
      }
    }

    const isGrounded = groundedBrickIds.has(b.id);

    if (!isGrounded) {
      floatingCount++;
      unsupportedBrickIds.push(b.id);
      for (let dz = 0; dz < b.spanZ; dz++) {
        for (let dx = 0; dx < b.spanX; dx++) {
          unsupportedVoxelKeys.add(voxelKey(b.x + dx, b.y, b.z + dz));
        }
      }
    } else if (supportedCells === 0) {
      overhangCount++;
      unsupportedBrickIds.push(b.id);
      for (let dz = 0; dz < b.spanZ; dz++) {
        for (let dx = 0; dx < b.spanX; dx++) {
          unsupportedVoxelKeys.add(voxelKey(b.x + dx, b.y, b.z + dz));
        }
      }
    }
  }

  return {
    unsupportedBrickIds,
    unsupportedVoxelKeys: [...unsupportedVoxelKeys],
    floatingCount,
    overhangCount,
    hasIssues: unsupportedBrickIds.length > 0,
  };
}

/**
 * Adds clean vertical support pillars beneath every floating/unsupported brick
 * down to the nearest solid layer below or y = 0 build plate.
 */
export function addAutoSupports(model: VoxelModel, bricks: Brick[]): VoxelModel {
  const report = analyzeSupports(model, bricks);
  if (!report.hasIssues) return model;

  const brickById = new Map<string, Brick>(bricks.map((b) => [b.id, b]));
  const occupied = new Map<string, Voxel>();
  for (const v of model.voxels) {
    occupied.set(voxelKey(v.x, v.y, v.z), v);
  }

  // Sort unsupported bricks from lowest to highest so lower supports can carry upper parts
  const unsupportedBricks = report.unsupportedBrickIds
    .map((id) => brickById.get(id))
    .filter((b): b is Brick => Boolean(b))
    .sort((a, b) => a.y - b.y);

  for (const b of unsupportedBricks) {
    // Support anchor columns at the center/corners of the unsupported brick
    const anchorCols: [number, number][] = [];
    if (b.spanX === 1 && b.spanZ === 1) {
      anchorCols.push([b.x, b.z]);
    } else {
      // Pick first unsupported cell(s) to guarantee full grounding & overhang stability
      const cx = b.x + Math.floor(b.spanX / 2);
      const cz = b.z + Math.floor(b.spanZ / 2);
      anchorCols.push([cx, cz]);
      if (b.spanX * b.spanZ >= 4) {
        anchorCols.push([b.x, b.z]);
      }
    }

    for (const [ax, az] of anchorCols) {
      for (let sy = b.y - 1; sy >= 0; sy--) {
        const key = voxelKey(ax, sy, az);
        if (occupied.has(key)) break;
        occupied.set(key, {
          x: ax,
          y: sy,
          z: az,
          colorId: 'light_gray',
          isSupport: true,
        });
      }
    }
  }

  return {
    ...model,
    voxels: [...occupied.values()],
  };
}
