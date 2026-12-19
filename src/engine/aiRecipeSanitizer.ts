import { isValidColorId } from './palette.ts';
import type {
  BrickPrimitive,
  DesignStyle,
  DetailPoint,
  ModelRecipe,
  ScalePreset,
} from './types.ts';

export interface RawAiRecipePayload {
  title?: unknown;
  description?: unknown;
  parts?: unknown;
  details?: unknown;
}

export interface SanitizedRecipeResult {
  recipe: ModelRecipe;
  repairsApplied: {
    originShifted: boolean;
    depthRescued: boolean;
    detailsSnapped: number;
    plinthAdded: boolean;
  };
}

function toFiniteInt(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? Math.round(val) : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  return null;
}

function clampCoord(n: number, maxCoord = 28): number {
  return Math.max(0, Math.min(maxCoord, n));
}

function sanitizeColor(raw: unknown): string {
  const c = typeof raw === 'string' ? raw.trim() : '';
  return isValidColorId(c) ? c : 'light_gray';
}

function vKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function parseVKey(key: string): [number, number, number] {
  const c1 = key.indexOf(',');
  const c2 = key.indexOf(',', c1 + 1);
  return [Number(key.slice(0, c1)), Number(key.slice(c1 + 1, c2)), Number(key.slice(c2 + 1))];
}

/**
 * Deterministic spatial sanitizer & quality booster for Gemini-generated 3D brick recipes:
 * 1. Validates and clamps all coordinates, operations, and PLA palette colors.
 * 2. Shifts coordinates so minX=0, minY=0 (grounded on print bed), minZ=0.
 * 3. Rescues accidentally flat 1–2 stud wall outputs into true volumetric 3D depth.
 * 4. Snaps surface details (eyes, mouth, emblems) onto the exact outermost visible +Z solid voxel
 *    so facial details never float in midair or vanish buried inside the head/body.
 */
export function sanitizeAndEnhanceAiRecipe(
  raw: RawAiRecipePayload,
  options: {
    style: DesignStyle;
    scale: ScalePreset;
    maxCoord?: number;
  },
): SanitizedRecipeResult | null {
  const maxCoord = Math.max(8, Math.min(36, Math.round(options.maxCoord ?? 28)));

  const rawParts = Array.isArray(raw.parts)
    ? raw.parts
        .slice(0, 180)
        .map((rawPart) => {
          if (!rawPart || typeof rawPart !== 'object') return null;
          const p = rawPart as Record<string, unknown>;
          const rx0 = toFiniteInt(p.x0);
          const rx1 = toFiniteInt(p.x1);
          const ry0 = toFiniteInt(p.y0);
          const ry1 = toFiniteInt(p.y1);
          const rz0 = toFiniteInt(p.z0);
          const rz1 = toFiniteInt(p.z1);
          if (
            rx0 === null ||
            rx1 === null ||
            ry0 === null ||
            ry1 === null ||
            rz0 === null ||
            rz1 === null
          ) {
            return null;
          }
          const x0 = clampCoord(Math.min(rx0, rx1), maxCoord);
          const x1 = clampCoord(Math.max(rx0, rx1), maxCoord);
          const y0 = clampCoord(Math.min(ry0, ry1), maxCoord);
          const y1 = clampCoord(Math.max(ry0, ry1), maxCoord);
          const z0 = clampCoord(Math.min(rz0, rz1), maxCoord);
          const z1 = clampCoord(Math.max(rz0, rz1), maxCoord);
          const part: BrickPrimitive = {
            name: typeof p.name === 'string' ? p.name.trim().slice(0, 80) : undefined,
            x0,
            x1,
            y0,
            y1,
            z0,
            z1,
            colorId: sanitizeColor(p.colorId),
            operation: p.operation === 'carve' ? 'carve' : 'add',
          };
          return part;
        })
        .filter((p): p is BrickPrimitive => p !== null)
    : [];

  const addParts = rawParts.filter((p) => p.operation !== 'carve');
  if (addParts.length === 0) {
    return null;
  }

  const rawDetails: DetailPoint[] = Array.isArray(raw.details)
    ? raw.details
        .slice(0, 180)
        .map((rawDetail) => {
          if (!rawDetail || typeof rawDetail !== 'object') return null;
          const d = rawDetail as Record<string, unknown>;
          const x = toFiniteInt(d.x);
          const y = toFiniteInt(d.y);
          const z = toFiniteInt(d.z);
          if (x === null || y === null || z === null) return null;
          const detail: DetailPoint = {
            name: typeof d.name === 'string' ? d.name.trim().slice(0, 80) : undefined,
            x: clampCoord(x, maxCoord),
            y: clampCoord(y, maxCoord),
            z: clampCoord(z, maxCoord),
            colorId: sanitizeColor(d.colorId),
          };
          return detail;
        })
        .filter((d): d is DetailPoint => d !== null)
    : [];

  // 1. Normalize bounding box so lowest add-part rests cleanly on y=0 and starts at x=0, z=0
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const p of addParts) {
    if (p.x0 < minX) minX = p.x0;
    if (p.y0 < minY) minY = p.y0;
    if (p.z0 < minZ) minZ = p.z0;
    if (p.x1 > maxX) maxX = p.x1;
    if (p.y1 > maxY) maxY = p.y1;
    if (p.z1 > maxZ) maxZ = p.z1;
  }

  const originShifted = minX > 0 || minY > 0 || minZ > 0;
  let parts: BrickPrimitive[] = rawParts
    .map((p) => {
      const sx0 = p.x0 - minX;
      const sx1 = p.x1 - minX;
      const sy0 = p.y0 - minY;
      const sy1 = p.y1 - minY;
      const sz0 = p.z0 - minZ;
      const sz1 = p.z1 - minZ;
      if (p.operation === 'carve' && (sx1 < 0 || sy1 < 0 || sz1 < 0)) {
        return null;
      }
      return {
        ...p,
        x0: Math.max(0, sx0),
        x1: Math.max(0, sx1),
        y0: Math.max(0, sy0),
        y1: Math.max(0, sy1),
        z0: Math.max(0, sz0),
        z1: Math.max(0, sz1),
      };
    })
    .filter((p): p is BrickPrimitive => p !== null);

  let details: DetailPoint[] = rawDetails
    .map((d) => {
      const sx = d.x - minX;
      const sy = d.y - minY;
      const sz = d.z - minZ;
      if (sx < -1 || sy < -1 || sz < -1) return null;
      return {
        ...d,
        x: Math.max(0, sx),
        y: Math.max(0, sy),
        z: Math.max(0, sz),
      };
    })
    .filter((d): d is DetailPoint => d !== null);

  // 2. Depth Rescue: if AI accidentally returned a paper-thin 1-2 stud flat relief for a tall 3D subject,
  // expand structural Z backing cleanly while shifting front (+Z) face forward so details remain exposed.
  const spanX = maxX - minX + 1;
  const spanY = maxY - minY + 1;
  const spanZ = maxZ - minZ + 1;
  const origFrontZ = maxZ - minZ;
  let depthRescued = false;
  if (spanZ <= 2 && Math.max(spanX, spanY) >= 6) {
    const targetDepth = Math.min(6, Math.max(4, Math.round(Math.min(spanX, spanY) * 0.55)));
    const extraDepth = Math.max(0, targetDepth - spanZ);
    if (extraDepth > 0) {
      depthRescued = true;
      parts = parts.map((p) => {
        if (p.operation === 'carve') {
          // Shift front-face carves forward without turning shallow notches into full-thickness cuts
          const isFrontCarve = p.z1 >= origFrontZ;
          return isFrontCarve
            ? {
                ...p,
                z0: Math.min(maxCoord, p.z0 + extraDepth),
                z1: Math.min(maxCoord, p.z1 + extraDepth),
              }
            : p;
        }
        return {
          ...p,
          z1: Math.min(maxCoord, p.z1 + extraDepth),
        };
      });
      details = details.map((d) =>
        d.z >= origFrontZ ? { ...d, z: Math.min(maxCoord, d.z + extraDepth) } : d,
      );
    }
  }

  // 3. Build lightweight occupancy map of parts to snap details onto visible outer surfaces
  const solid = new Set<string>();
  const maxZAtXY = new Map<string, number>();
  const minZAtXY = new Map<string, number>();

  for (const p of parts) {
    for (let x = p.x0; x <= p.x1; x++) {
      for (let y = p.y0; y <= p.y1; y++) {
        for (let z = p.z0; z <= p.z1; z++) {
          const key = vKey(x, y, z);
          if (p.operation === 'carve') {
            solid.delete(key);
          } else {
            solid.add(key);
          }
        }
      }
    }
  }

  if (solid.size === 0) {
    return null;
  }

  for (const key of solid) {
    const [sx, sy, sz] = parseVKey(key);
    const xyKey = `${sx},${sy}`;
    const prevMax = maxZAtXY.get(xyKey);
    if (prevMax === undefined || sz > prevMax) maxZAtXY.set(xyKey, sz);
    const prevMin = minZAtXY.get(xyKey);
    if (prevMin === undefined || sz < prevMin) minZAtXY.set(xyKey, sz);
  }

  // 3b. Diorama Plinth Rescue: if the AI emitted 2+ separate grounded figures (e.g. a couple or group
  // standing side-by-side with a gap between them), unify them cleanly on a sleek shared 1-layer
  // display base instead of forcing an awkward floating connector bridge.
  let plinthAdded = false;
  const countGroundedClusters = (occ: Set<string>): number => {
    const visited = new Set<string>();
    let groundedClusters = 0;
    const dirs: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (const startKey of occ) {
      if (visited.has(startKey)) continue;
      let touchesGround = false;
      visited.add(startKey);
      const q: string[] = [startKey];
      while (q.length > 0) {
        const cur = q.pop()!;
        const [cx, cy, cz] = parseVKey(cur);
        if (cy <= 1) touchesGround = true;
        for (const [dx, dy, dz] of dirs) {
          const nk = vKey(cx + dx, cy + dy, cz + dz);
          if (occ.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            q.push(nk);
          }
        }
      }
      if (touchesGround) {
        groundedClusters++;
        if (groundedClusters >= 2) return groundedClusters;
      }
    }
    return groundedClusters;
  };

  if (countGroundedClusters(solid) >= 2) {
    let px0 = Infinity;
    let px1 = -Infinity;
    let py1 = -Infinity;
    let pz0 = Infinity;
    let pz1 = -Infinity;
    for (const k of solid) {
      const [sx, sy, sz] = parseVKey(k);
      if (sx < px0) px0 = sx;
      if (sx > px1) px1 = sx;
      if (sy > py1) py1 = sy;
      if (sz < pz0) pz0 = sz;
      if (sz > pz1) pz1 = sz;
    }
    if (Number.isFinite(px0) && py1 + 1 <= maxCoord) {
      const padX0 = Math.max(0, px0);
      const padX1 = Math.min(maxCoord, px1);
      const padZ0 = Math.max(0, pz0);
      const padZ1 = Math.min(maxCoord, pz1);
      const hasWarmAccent = parts.some(
        (p) => p.operation !== 'carve' && (p.colorId === 'red' || p.colorId === 'pink' || p.colorId === 'coral'),
      );
      const plinthColor = hasWarmAccent ? 'cream' : 'anthracite';
      const plinthPart: BrickPrimitive = {
        name: 'Ortak sergi tabanı',
        x0: padX0,
        x1: padX1,
        y0: 0,
        y1: 0,
        z0: padZ0,
        z1: padZ1,
        colorId: plinthColor,
        operation: 'add',
      };
      parts = [
        plinthPart,
        ...parts.map((p) => ({
          ...p,
          y0: Math.min(maxCoord, p.y0 + 1),
          y1: Math.min(maxCoord, p.y1 + 1),
        })),
      ];
      details = details.map((d) => ({ ...d, y: Math.min(maxCoord, d.y + 1) }));
      plinthAdded = true;

      // Rebuild solid/Z maps after shifting upward onto the shared plinth
      solid.clear();
      maxZAtXY.clear();
      minZAtXY.clear();
      for (const p of parts) {
        for (let x = p.x0; x <= p.x1; x++) {
          for (let y = p.y0; y <= p.y1; y++) {
            for (let z = p.z0; z <= p.z1; z++) {
              const key = vKey(x, y, z);
              if (p.operation === 'carve') solid.delete(key);
              else solid.add(key);
            }
          }
        }
      }
      for (const key of solid) {
        const [sx, sy, sz] = parseVKey(key);
        const xyKey = `${sx},${sy}`;
        const prevMax = maxZAtXY.get(xyKey);
        if (prevMax === undefined || sz > prevMax) maxZAtXY.set(xyKey, sz);
        const prevMin = minZAtXY.get(xyKey);
        if (prevMin === undefined || sz < prevMin) minZAtXY.set(xyKey, sz);
      }
    }
  }

  let detailsSnapped = 0;
  const snappedDetails: DetailPoint[] = [];

  for (const d of details) {
    const xyKey = `${d.x},${d.y}`;
    const frontZ = maxZAtXY.get(xyKey);
    const backZ = minZAtXY.get(xyKey);

    if (frontZ !== undefined) {
      const isOccupied = solid.has(vKey(d.x, d.y, d.z));
      const isExposedFront = isOccupied && !solid.has(vKey(d.x, d.y, d.z + 1));
      const isExposedBack = isOccupied && !solid.has(vKey(d.x, d.y, d.z - 1));
      const isExposedSide =
        isOccupied &&
        (!solid.has(vKey(d.x + 1, d.y, d.z)) ||
          !solid.has(vKey(d.x - 1, d.y, d.z)) ||
          !solid.has(vKey(d.x, d.y + 1, d.z)) ||
          !solid.has(vKey(d.x, d.y - 1, d.z)));

      if (isExposedFront || isExposedBack || isExposedSide) {
        // Already sits on a visible outer surface
        snappedDetails.push(d);
      } else {
        // Snap buried or floating detail onto the nearest exposed face along Z (preferring +Z front)
        const distFront = Math.abs(d.z - frontZ);
        const distBack = backZ !== undefined ? Math.abs(d.z - backZ) : Infinity;
        const targetZ =
          backZ !== undefined && d.z <= backZ && distBack < distFront ? backZ : frontZ;
        detailsSnapped++;
        snappedDetails.push({ ...d, z: targetZ });
      }
    } else {
      // No voxel directly at (x, y); check if adjacent 1 stud in X/Y has a solid front face
      let snapped = false;
      const neighbors: Array<[number, number]> = [
        [d.x - 1, d.y],
        [d.x + 1, d.y],
        [d.x, d.y - 1],
        [d.x, d.y + 1],
      ];
      for (const [nx, ny] of neighbors) {
        const nFront = maxZAtXY.get(`${nx},${ny}`);
        if (nFront !== undefined && Math.abs(d.z - nFront) <= 2) {
          detailsSnapped++;
          snappedDetails.push({ ...d, x: nx, y: ny, z: nFront });
          snapped = true;
          break;
        }
      }
      if (!snapped) {
        // Keep only if touching at least one solid voxel in 6-neighborhood so we don't spawn floating dust
        const touchesSolid =
          solid.has(vKey(d.x + 1, d.y, d.z)) ||
          solid.has(vKey(d.x - 1, d.y, d.z)) ||
          solid.has(vKey(d.x, d.y + 1, d.z)) ||
          solid.has(vKey(d.x, d.y - 1, d.z)) ||
          solid.has(vKey(d.x, d.y, d.z + 1)) ||
          solid.has(vKey(d.x, d.y, d.z - 1));
        if (touchesSolid) {
          snappedDetails.push(d);
        }
      }
    }
  }

  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, 120)
      : 'Özel 3B Brick Modeli';
  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 320)
      : 'Yapay zeka ile tasarlanan 3B brick modeli.';

  return {
    recipe: {
      title,
      description,
      style: options.style,
      scale: options.scale,
      parts,
      details: snappedDetails,
    },
    repairsApplied: {
      originShifted,
      depthRescued,
      detailsSnapped,
      plinthAdded,
    },
  };
}
