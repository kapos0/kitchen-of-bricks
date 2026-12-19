import { getColorById } from './palette';
import {
  PLA_DENSITY_G_PER_CM3,
  computeBrickPlasticVolumeMm3,
  getBomTypeLabel,
  getBrickPhysicalDims,
  parseVoxelKey,
  voxelKey,
} from './voxelEngine';
import type {
  Brick,
  BuiltModel,
  ColorPlateBreakdownItem,
  ColorPlateLayout,
  ColorPlateResult,
  ColorPlateSummary,
  ExternalStlAnalysis,
  MonolithicPrintMetrics,
  PackedPlatePlacement,
  PrintProfile,
  SideLockConnector,
  SideLockDirection,
  StlExportOptions,
} from './types';

const CIRCLE_TRIG_CACHE = new Map<number, { cos: Float64Array; sin: Float64Array }>();

function getCircleTrig(segments: number): { cos: Float64Array; sin: Float64Array } {
  let cached = CIRCLE_TRIG_CACHE.get(segments);
  if (cached) return cached;
  const cos = new Float64Array(segments + 1);
  const sin = new Float64Array(segments + 1);
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    cos[i] = Math.cos(a);
    sin[i] = Math.sin(a);
  }
  cached = { cos, sin };
  CIRCLE_TRIG_CACHE.set(segments, cached);
  return cached;
}

class MeshBuilder {
  private coords: Float32Array;
  private floatCount = 0;

  constructor(initialTriangles = 256) {
    this.coords = new Float32Array(Math.max(64, initialTriangles) * 9);
  }

  get triangleCount(): number {
    return this.floatCount / 9;
  }

  private ensureCapacity(extraFloats: number) {
    const needed = this.floatCount + extraFloats;
    if (needed <= this.coords.length) return;
    let nextLen = this.coords.length * 2;
    while (nextLen < needed) nextLen *= 2;
    const next = new Float32Array(nextLen);
    next.set(this.coords.subarray(0, this.floatCount));
    this.coords = next;
  }

  pushTri(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
  ) {
    this.ensureCapacity(9);
    const o = this.floatCount;
    const c = this.coords;
    c[o] = ax;
    c[o + 1] = ay;
    c[o + 2] = az;
    c[o + 3] = bx;
    c[o + 4] = by;
    c[o + 5] = bz;
    c[o + 6] = cx;
    c[o + 7] = cy;
    c[o + 8] = cz;
    this.floatCount = o + 9;
  }

  /**
   * Adds a quad (a -> b -> c -> d CCW from outside) split into 2 triangles without tuple allocations.
   */
  pushQuadCoords(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    dx: number,
    dy: number,
    dz: number,
  ) {
    this.ensureCapacity(18);
    const o = this.floatCount;
    const arr = this.coords;
    arr[o] = ax;
    arr[o + 1] = ay;
    arr[o + 2] = az;
    arr[o + 3] = bx;
    arr[o + 4] = by;
    arr[o + 5] = bz;
    arr[o + 6] = cx;
    arr[o + 7] = cy;
    arr[o + 8] = cz;
    arr[o + 9] = ax;
    arr[o + 10] = ay;
    arr[o + 11] = az;
    arr[o + 12] = cx;
    arr[o + 13] = cy;
    arr[o + 14] = cz;
    arr[o + 15] = dx;
    arr[o + 16] = dy;
    arr[o + 17] = dz;
    this.floatCount = o + 18;
  }

  pushQuad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
  ) {
    this.pushQuadCoords(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  }

  /**
   * Axis-aligned solid box in 3D printer coordinates (X right, Y depth, Z up).
   */
  addBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) return;
    // Top (+Z)
    this.pushQuadCoords(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
    // Bottom (-Z)
    this.pushQuadCoords(x0, y1, z0, x1, y1, z0, x1, y0, z0, x0, y0, z0);
    // Front (-Y)
    this.pushQuadCoords(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
    // Back (+Y)
    this.pushQuadCoords(x1, y1, z0, x0, y1, z0, x0, y1, z1, x1, y1, z1);
    // Left (-X)
    this.pushQuadCoords(x0, y1, z0, x0, y0, z0, x0, y0, z1, x0, y1, z1);
    // Right (+X)
    this.pushQuadCoords(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1);
  }

  /**
   * Vertical cylinder centered at (cx, cy), from z0 to z1 (Z-up).
   */
  addCylinder(
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    radiusBottom: number,
    radiusTop = radiusBottom,
    segments = 12,
  ) {
    if (z1 <= z0) return;
    const { cos, sin } = getCircleTrig(segments);
    this.ensureCapacity(segments * 36);
    for (let i = 0; i < segments; i++) {
      const c0 = cos[i];
      const s0 = sin[i];
      const c1 = cos[i + 1];
      const s1 = sin[i + 1];

      const bx0 = cx + c0 * radiusBottom;
      const by0 = cy + s0 * radiusBottom;
      const bx1 = cx + c1 * radiusBottom;
      const by1 = cy + s1 * radiusBottom;

      const tx0 = cx + c0 * radiusTop;
      const ty0 = cy + s0 * radiusTop;
      const tx1 = cx + c1 * radiusTop;
      const ty1 = cy + s1 * radiusTop;

      // Side quad
      this.pushQuadCoords(bx0, by0, z0, bx1, by1, z0, tx1, ty1, z1, tx0, ty0, z1);
      // Top cap
      this.pushTri(cx, cy, z1, tx0, ty0, z1, tx1, ty1, z1);
      // Bottom cap
      this.pushTri(cx, cy, z0, bx1, by1, z0, bx0, by0, z0);
    }
  }

  /**
   * Watertight vertical hollow annular tube (underside coupling ring) from z0 to z1 (Z-up).
   * Cuts underside coupling plastic by ~45-55% while preserving genuine stud friction clutch.
   */
  addHollowCylinder(
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    outerR: number,
    innerR: number,
    segments = 12,
  ) {
    if (z1 <= z0 || outerR <= 0) return;
    if (innerR <= 0.25 || innerR >= outerR - 0.25) {
      this.addCylinder(cx, cy, z0, z1, outerR, outerR, segments);
      return;
    }
    const { cos, sin } = getCircleTrig(segments);
    this.ensureCapacity(segments * 72);
    for (let i = 0; i < segments; i++) {
      const c0 = cos[i];
      const s0 = sin[i];
      const c1 = cos[i + 1];
      const s1 = sin[i + 1];

      const ox0 = cx + c0 * outerR;
      const oy0 = cy + s0 * outerR;
      const ox1 = cx + c1 * outerR;
      const oy1 = cy + s1 * outerR;

      const ix0 = cx + c0 * innerR;
      const iy0 = cy + s0 * innerR;
      const ix1 = cx + c1 * innerR;
      const iy1 = cy + s1 * innerR;

      // Outer vertical wall (outward normal)
      this.pushQuadCoords(ox0, oy0, z0, ox1, oy1, z0, ox1, oy1, z1, ox0, oy0, z1);
      // Inner vertical wall (inward normal toward bore center)
      this.pushQuadCoords(ix1, iy1, z0, ix0, iy0, z0, ix0, iy0, z1, ix1, iy1, z1);
      // Top annular ring (+Z)
      this.pushQuadCoords(ox0, oy0, z1, ox1, oy1, z1, ix1, iy1, z1, ix0, iy0, z1);
      // Bottom annular ring (-Z)
      this.pushQuadCoords(ox1, oy1, z0, ox0, oy0, z0, ix0, iy0, z0, ix1, iy1, z0);
    }
  }

  /**
   * Extrudes a convex 2D polygon (auto-oriented CCW in XY) vertically from z0 to z1 with outward normals.
   */
  addExtrudedConvexPolygon(pts: Array<[number, number]>, z0: number, z1: number) {
    if (z1 <= z0 || pts.length < 3) return;
    // Compute signed 2D area to enforce CCW winding
    let area2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      area2 += ax * by - bx * ay;
    }
    const ccw = area2 >= 0 ? pts : [...pts].reverse();
    const n = ccw.length;

    // Top cap (+Z) & bottom cap (-Z) via triangle fan from vertex 0
    const [p0x, p0y] = ccw[0];
    for (let i = 1; i < n - 1; i++) {
      const [p1x, p1y] = ccw[i];
      const [p2x, p2y] = ccw[i + 1];
      this.pushTri(p0x, p0y, z1, p1x, p1y, z1, p2x, p2y, z1);
      this.pushTri(p0x, p0y, z0, p2x, p2y, z0, p1x, p1y, z0);
    }

    // Vertical side quads
    for (let i = 0; i < n; i++) {
      const [ax, ay] = ccw[i];
      const [bx, by] = ccw[(i + 1) % n];
      this.pushQuadCoords(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z1);
    }
  }

  /**
   * Connects two matching convex 2D polygons (bottom at z0, top at z1) into a closed frustum/bevel prism.
   */
  addFrustum(botPts: Array<[number, number]>, topPts: Array<[number, number]>, z0: number, z1: number) {
    if (z1 <= z0 || botPts.length < 3 || botPts.length !== topPts.length) return;
    let area2 = 0;
    for (let i = 0; i < topPts.length; i++) {
      const [ax, ay] = topPts[i];
      const [bx, by] = topPts[(i + 1) % topPts.length];
      area2 += ax * by - bx * ay;
    }
    const bPts = area2 >= 0 ? botPts : [...botPts].reverse();
    const tPts = area2 >= 0 ? topPts : [...topPts].reverse();
    const n = tPts.length;

    for (let i = 1; i < n - 1; i++) {
      this.pushTri(tPts[0][0], tPts[0][1], z1, tPts[i][0], tPts[i][1], z1, tPts[i + 1][0], tPts[i + 1][1], z1);
      this.pushTri(bPts[0][0], bPts[0][1], z0, bPts[i + 1][0], bPts[i + 1][1], z0, bPts[i][0], bPts[i][1], z0);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.pushQuadCoords(
        bPts[i][0],
        bPts[i][1],
        z0,
        bPts[j][0],
        bPts[j][1],
        z0,
        tPts[j][0],
        tPts[j][1],
        z1,
        tPts[i][0],
        tPts[i][1],
        z1,
      );
    }
  }

  /**
   * Generates a real, 3D-printable hollow-underside interlocking brick with:
   * - Outer shell inset by toleranceMm/2
   * - 4 perimeter walls + solid ceiling deck (genuine underside socket cavity for stud interlocking)
   * - Optional vertical sliding dovetail slots ('slot') and support-free 45-deg beveled male tenons ('tab')
   *   on hidden internal shared faces for overhanging/side-hung bricks
   * - Inner coupling tubes for 2xN bricks
   * - Top cylindrical studs with tolerance press-fit clearance
   */
  addPrintableBrick(
    ox: number,
    oy: number,
    sizeX: number,
    sizeY: number,
    pitchMm: number,
    toleranceMm: number,
    sideLocks: SideLockConnector[] = [],
    printProfile: PrintProfile = 'standard',
  ) {
    const dims = getBrickPhysicalDims(pitchMm, toleranceMm, printProfile);
    const {
      tol,
      heightMm,
      wall,
      cavityH: cavityTopZ,
      studRadius,
      studHeight,
      tubeOuterRadius,
      tubeInnerRadius,
      ribRadius,
      slotDepth,
      slotBottomZ,
      neckHalf,
      headHalf,
      bossSpanHalf,
      bossTotalDepth,
    } = dims;

    const outerW = sizeX * pitchMm - tol;
    const outerD = sizeY * pitchMm - tol;

    const x0 = ox + tol * 0.5;
    const y0 = oy + tol * 0.5;
    const x1 = x0 + outerW;
    const y1 = y0 + outerD;

    const slotsByDir: Record<SideLockDirection, number[]> = {
      'x-': [],
      'x+': [],
      'z-': [],
      'z+': [],
    };
    const tabs: SideLockConnector[] = [];

    for (const lock of sideLocks) {
      if (lock.kind === 'slot') {
        slotsByDir[lock.dir].push(lock.offset);
      } else {
        tabs.push(lock);
      }
    }
    for (const dir of ['x-', 'x+', 'z-', 'z+'] as SideLockDirection[]) {
      slotsByDir[dir].sort((a, b) => a - b);
    }

    const insetXNeg = slotsByDir['x-'].length > 0 ? slotDepth : 0;
    const insetXPos = slotsByDir['x+'].length > 0 ? slotDepth : 0;
    const insetYNeg = slotsByDir['z-'].length > 0 ? slotDepth : 0;
    const insetYPos = slotsByDir['z+'].length > 0 ? slotDepth : 0;

    // 1. Solid top ceiling slab (inset along any slotted edge so vertical dovetail channel stays open at top)
    this.addBox(
      x0 + insetXNeg,
      y0 + insetYNeg,
      cavityTopZ,
      x1 - insetXPos,
      y1 - insetYPos,
      heightMm,
    );

    // Helper: maps local (u = tangent along wall, d = inward depth from outer face) to printer (X, Y)
    const buildPerimeterWall = (dir: SideLockDirection) => {
      const slotOffsets = slotsByDir[dir];
      const isHorizontal = dir === 'z-' || dir === 'z+';
      const uStart = isHorizontal ? x0 : y0 + wall;
      const uEnd = isHorizontal ? x1 : y1 - wall;
      const originBase = isHorizontal ? ox : oy;

      const toXY = (u: number, d: number): [number, number] => {
        if (dir === 'z-') return [u, y0 + d];
        if (dir === 'z+') return [u, y1 - d];
        if (dir === 'x-') return [x0 + d, u];
        return [x1 - d, u];
      };

      const addWallBox = (u0: number, u1: number, d0: number, d1: number, z0: number, z1: number) => {
        if (u1 <= u0 + 0.01 || d1 <= d0 + 0.01 || z1 <= z0 + 0.01) return;
        const pA = toXY(u0, d0);
        const pB = toXY(u1, d0);
        const pC = toXY(u1, d1);
        const pD = toXY(u0, d1);
        this.addBox(
          Math.min(pA[0], pB[0], pC[0], pD[0]),
          Math.min(pA[1], pB[1], pC[1], pD[1]),
          z0,
          Math.max(pA[0], pB[0], pC[0], pD[0]),
          Math.max(pA[1], pB[1], pC[1], pD[1]),
          z1,
        );
      };

      if (slotOffsets.length === 0) {
        addWallBox(uStart, uEnd, 0, wall, 0, cavityTopZ);
        return;
      }

      // Full-length lower flat wall (z = 0 .. slotBottomZ): clears underside stud & forms vertical stop ledge!
      addWallBox(uStart, uEnd, 0, wall, 0, slotBottomZ);

      // Build upper wall (z = slotBottomZ .. heightMm) segmented around each trapezoidal dovetail cutout.
      // Top rim (cavityTopZ .. heightMm) tiles disjointly around the inset ceiling slab;
      // lower wall (slotBottomZ .. cavityTopZ) stays strictly within [uStart, uEnd] so corners never overlap.
      const rimStart = isHorizontal ? x0 : y0 + insetYNeg;
      const rimEnd = isHorizontal ? x1 : y1 - insetYPos;
      let cursor = rimStart;

      for (const offset of slotOffsets) {
        const uCenter = originBase + (offset + 0.5) * pitchMm;
        const cutL = Math.max(uStart + 0.2, uCenter - headHalf);
        const cutR = Math.min(uEnd - 0.2, uCenter + headHalf);
        const neckL = Math.max(cutL + 0.15, uCenter - neckHalf);
        const neckR = Math.min(cutR - 0.15, uCenter + neckHalf);

        // Solid outer rim & wall segment before this slot
        if (cutL > cursor + 0.02) {
          addWallBox(cursor, cutL, 0, slotDepth, cavityTopZ, heightMm);
          const bodyL = Math.max(cursor, uStart);
          const bodyR = Math.min(cutL, uEnd);
          if (bodyR > bodyL + 0.02) {
            addWallBox(bodyL, bodyR, 0, wall, slotBottomZ, cavityTopZ);
          }
        }

        // Left angled dovetail cheek (trapezoid narrowing inward so male tab locks horizontally)
        this.addExtrudedConvexPolygon(
          [toXY(cutL, 0), toXY(neckL, 0), toXY(cutL, slotDepth)],
          slotBottomZ,
          heightMm,
        );

        // Right angled dovetail cheek
        this.addExtrudedConvexPolygon(
          [toXY(neckR, 0), toXY(cutR, 0), toXY(cutR, slotDepth)],
          slotBottomZ,
          heightMm,
        );

        // Thin remaining perimeter wall strip directly behind the slot cutout (slotDepth .. wall)
        if (wall > slotDepth + 0.01) {
          addWallBox(cutL, cutR, slotDepth, wall, slotBottomZ, cavityTopZ);
        }

        // Internal backing reinforcement boss strictly inside d >= wall (zero overlap with perimeter wall or orthogonal bosses!)
        const bossExtraDepth = Math.max(0, bossTotalDepth - wall);
        const minBossU =
          !isHorizontal && slotsByDir['z-'].length > 0 ? uStart + bossExtraDepth : uStart;
        const maxBossU =
          !isHorizontal && slotsByDir['z+'].length > 0 ? uEnd - bossExtraDepth : uEnd;
        const bossL = Math.max(minBossU, uCenter - bossSpanHalf);
        const bossR = Math.min(maxBossU, uCenter + bossSpanHalf);
        if (bossR > bossL + 0.02 && bossTotalDepth > wall + 0.05) {
          addWallBox(bossL, bossR, wall, bossTotalDepth, slotBottomZ, cavityTopZ);
          const rampZ0 = Math.max(studHeight + 0.08, slotBottomZ - (bossTotalDepth - wall));
          if (slotBottomZ > rampZ0 + 0.05) {
            this.addFrustum(
              [
                toXY(bossL, wall),
                toXY(bossR, wall),
                toXY(bossR, wall + 0.02),
                toXY(bossL, wall + 0.02),
              ],
              [
                toXY(bossL, wall),
                toXY(bossR, wall),
                toXY(bossR, bossTotalDepth),
                toXY(bossL, bossTotalDepth),
              ],
              rampZ0,
              slotBottomZ,
            );
          }
        }

        cursor = cutR;
      }

      // Trailing solid outer rim & wall after the last slot
      if (rimEnd > cursor + 0.02) {
        addWallBox(cursor, rimEnd, 0, slotDepth, cavityTopZ, heightMm);
        const bodyL = Math.max(cursor, uStart);
        const bodyR = Math.min(rimEnd, uEnd);
        if (bodyR > bodyL + 0.02) {
          addWallBox(bodyL, bodyR, 0, wall, slotBottomZ, cavityTopZ);
        }
      }
    };

    // 2. Four perimeter walls (standard or dovetail-slotted)
    buildPerimeterWall('z-');
    buildPerimeterWall('z+');
    buildPerimeterWall('x-');
    buildPerimeterWall('x+');

    // 2b. Protruding male vertical dovetail tenons ('tab') with true 45-degree support-free bottom bevel
    if (tabs.length > 0) {
      const tabNeckHalf = Math.max(0.55, neckHalf - tol * 0.75);
      const tabHeadHalf = Math.max(tabNeckHalf + 0.3, headHalf - tol * 0.75);
      const tabZ0 = slotBottomZ + tol;
      // Start nearly flush against the outer wall so there is zero unsupported horizontal ledge
      const tabBaseProtrusion = 0.02;
      const tabRampTopZ = Math.min(heightMm - 0.6, tabZ0 + Math.max(0.25, slotDepth - tabBaseProtrusion));
      const tabTopZ = heightMm - 0.08;

      for (const tab of tabs) {
        const isHorizontal = tab.dir === 'z-' || tab.dir === 'z+';
        const uCenter = (isHorizontal ? ox : oy) + (tab.offset + 0.5) * pitchMm;

        // outD > 0 protrudes OUTWARD from the brick's outer wall
        const toOutXY = (u: number, outD: number): [number, number] => {
          if (tab.dir === 'z-') return [u, y0 - outD];
          if (tab.dir === 'z+') return [u, y1 + outD];
          if (tab.dir === 'x-') return [x0 - outD, u];
          return [x1 + outD, u];
        };

        const botQuad: Array<[number, number]> = [
          toOutXY(uCenter - tabNeckHalf, 0),
          toOutXY(uCenter + tabNeckHalf, 0),
          toOutXY(uCenter + tabNeckHalf + (tabHeadHalf - tabNeckHalf) * 0.35, tabBaseProtrusion),
          toOutXY(uCenter - tabNeckHalf - (tabHeadHalf - tabNeckHalf) * 0.35, tabBaseProtrusion),
        ];
        const fullQuad: Array<[number, number]> = [
          toOutXY(uCenter - tabNeckHalf, 0),
          toOutXY(uCenter + tabNeckHalf, 0),
          toOutXY(uCenter + tabHeadHalf, slotDepth),
          toOutXY(uCenter - tabHeadHalf, slotDepth),
        ];

        // 45-degree support-free lead-in bevel (also seats squarely onto receiver's bottom stop!)
        this.addFrustum(botQuad, fullQuad, tabZ0, tabRampTopZ);
        // Full-depth vertical trapezoidal dovetail prism
        this.addExtrudedConvexPolygon(fullQuad, tabRampTopZ, tabTopZ);
      }
    }

    // 3. Underside hollow coupling rings (saves ~45-55% tube PLA!)
    if (sizeX >= 2 && sizeY >= 2) {
      for (let ix = 1; ix < sizeX; ix++) {
        for (let iy = 1; iy < sizeY; iy++) {
          const cx = ox + ix * pitchMm;
          const cy = oy + iy * pitchMm;
          this.addHollowCylinder(cx, cy, 0, cavityTopZ, tubeOuterRadius, tubeInnerRadius, 12);
        }
      }
    } else if (sizeX > 1 && sizeY === 1) {
      for (let ix = 1; ix < sizeX; ix++) {
        const cx = ox + ix * pitchMm;
        const cy = oy + 0.5 * pitchMm;
        this.addCylinder(cx, cy, 0, cavityTopZ, ribRadius, ribRadius, 8);
      }
    } else if (sizeY > 1 && sizeX === 1) {
      for (let iy = 1; iy < sizeY; iy++) {
        const cx = ox + 0.5 * pitchMm;
        const cy = oy + iy * pitchMm;
        this.addCylinder(cx, cy, 0, cavityTopZ, ribRadius, ribRadius, 8);
      }
    }

    // 4. Top cylindrical studs
    for (let ix = 0; ix < sizeX; ix++) {
      for (let iy = 0; iy < sizeY; iy++) {
        const cx = ox + (ix + 0.5) * pitchMm;
        const cy = oy + (iy + 0.5) * pitchMm;
        this.addCylinder(cx, cy, heightMm, heightMm + studHeight, studRadius, studRadius, 12);
      }
    }
  }

  toBinaryStl(headerText = "Brick'kitchen Binary STL"): ArrayBuffer {
    const count = this.triangleCount;
    const buffer = new ArrayBuffer(84 + count * 50);
    const view = new DataView(buffer);

    // 80-byte ASCII header
    for (let i = 0; i < Math.min(80, headerText.length); i++) {
      view.setUint8(i, headerText.charCodeAt(i) & 0x7f);
    }

    view.setUint32(80, count, true);

    const arr = this.coords;
    let offset = 84;
    for (let i = 0; i < count; i++) {
      const b = i * 9;
      const ax = arr[b];
      const ay = arr[b + 1];
      const az = arr[b + 2];
      const bx = arr[b + 3];
      const by = arr[b + 4];
      const bz = arr[b + 5];
      const cx = arr[b + 6];
      const cy = arr[b + 7];
      const cz = arr[b + 8];

      const ux = bx - ax;
      const uy = by - ay;
      const uz = bz - az;
      const vx = cx - ax;
      const vy = cy - ay;
      const vz = cz - az;

      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      view.setFloat32(offset, nx, true);
      view.setFloat32(offset + 4, ny, true);
      view.setFloat32(offset + 8, nz, true);

      view.setFloat32(offset + 12, ax, true);
      view.setFloat32(offset + 16, ay, true);
      view.setFloat32(offset + 20, az, true);

      view.setFloat32(offset + 24, bx, true);
      view.setFloat32(offset + 28, by, true);
      view.setFloat32(offset + 32, bz, true);

      view.setFloat32(offset + 36, cx, true);
      view.setFloat32(offset + 40, cy, true);
      view.setFloat32(offset + 44, cz, true);

      view.setUint16(offset + 48, 0, true);
      offset += 50;
    }

    return buffer;
  }
}

function estimatePrintableBrickTriangles(
  sx: number,
  sy: number,
  sideLocks: SideLockConnector[] = [],
): number {
  // Base ceiling slab (12) + 4 perimeter walls (48), each slot splits walls/adds cheeks+boss frustum (~72-84 tris)
  let tris = 5 * 12;
  if (sx >= 2 && sy >= 2) {
    tris += (sx - 1) * (sy - 1) * 96; // 12-segment hollow coupling rings (8 tris/seg)
  } else if (sx > 1 || sy > 1) {
    tris += (Math.max(sx, sy) - 1) * 32; // 8-segment cylinders (4 tris/seg)
  }
  tris += sx * sy * 48; // 12-segment studs (4 tris/seg)
  for (const lock of sideLocks) {
    tris += lock.kind === 'tab' ? 28 : 80;
  }
  return tris;
}

interface SupportPillarGeometrySpec {
  zBottom: number;
  zTop: number;
  footTop: number | null;
  shaftBottom: number;
  shaftTop: number;
  pillarRadius: number;
  tipRadius: number;
}

function computeSupportPillarSpec(
  oh: BuiltModel['overhangs'][number],
  h: number,
  studHeight: number,
  pitch: number,
  profile: PrintProfile,
): SupportPillarGeometrySpec | null {
  const pillarRadius = Math.max(0.8, pitch * (profile === 'eco' ? 0.13 : 0.16));
  const tipRadius = Math.max(0.4, pitch * 0.08);
  const tipHeight = Math.min(1.5, h * 0.22);
  // Start above lower stud top when resting on a voxel so pillars never embed into lower studs
  const zBottom = oh.supportBottomY > 0 ? oh.supportBottomY * h + studHeight : 0;
  const zTop = oh.y * h;
  if (zTop - zBottom <= 0.5) return null;

  const shaftTop = Math.max(zBottom + 0.4, zTop - tipHeight);
  let footTop: number | null = null;
  let shaftBottom = zBottom;
  if (oh.supportBottomY === 0) {
    footTop = Math.min(0.8, shaftTop);
    shaftBottom = footTop;
  }
  return { zBottom, zTop, footTop, shaftBottom, shaftTop, pillarRadius, tipRadius };
}

function layoutColorPlate(
  colorId: string,
  bricks: Brick[],
  pitchMm: number,
  toleranceMm: number,
  gapMm: number,
  printProfile: PrintProfile = 'standard',
): ColorPlateLayout {
  const col = getColorById(colorId);
  const sorted = [...bricks].sort((a, b) => {
    const areaDiff = b.sizeX * b.sizeZ - a.sizeX * a.sizeZ;
    if (areaDiff !== 0) return areaDiff;
    return Math.max(b.sizeX, b.sizeZ) - Math.max(a.sizeX, a.sizeZ);
  });

  const dims = getBrickPhysicalDims(pitchMm, toleranceMm, printProfile);
  const hasAnyTabs = sorted.some((b) => b.sideLocks.some((l) => l.kind === 'tab'));
  const effectiveGap = hasAnyTabs ? Math.max(gapMm, pitchMm * 0.5) : gapMm;

  const totalArea = sorted.reduce(
    (s, b) => s + (b.sizeX * pitchMm + effectiveGap) * (b.sizeZ * pitchMm + effectiveGap),
    0,
  );
  const maxRowWidth = Math.max(pitchMm * 6, Math.ceil(Math.sqrt(totalArea) * 1.15));

  const placements: PackedPlatePlacement[] = [];
  const breakdownMap = new Map<
    string,
    { typeLabel: string; count: number; studsPerBrick: number; volumeMm3: number }
  >();

  let cursorX = 0;
  let cursorY = 0;
  let rowDepth = 0;
  let maxUsedX = 0;
  let maxUsedY = 0;
  let totalStuds = 0;
  let totalVolumeMm3 = 0;
  let triangleCount = 0;

  for (const b of sorted) {
    // Preserve native (sizeX, sizeZ) orientation whenever a brick has side-locks so dovetail faces never rotate
    const sx = b.sideLocks.length > 0 ? b.sizeX : Math.max(b.sizeX, b.sizeZ);
    const sy = b.sideLocks.length > 0 ? b.sizeZ : Math.min(b.sizeX, b.sizeZ);
    const w = sx * pitchMm;
    const d = sy * pitchMm;
    const extNegX = b.sideLocks.some((l) => l.kind === 'tab' && l.dir === 'x-') ? dims.slotDepth : 0;
    const extPosX = b.sideLocks.some((l) => l.kind === 'tab' && l.dir === 'x+') ? dims.slotDepth : 0;
    const extNegY = b.sideLocks.some((l) => l.kind === 'tab' && l.dir === 'z-') ? dims.slotDepth : 0;
    const extPosY = b.sideLocks.some((l) => l.kind === 'tab' && l.dir === 'z+') ? dims.slotDepth : 0;
    const footW = w + extNegX + extPosX;
    const footD = d + extNegY + extPosY;

    if (cursorX > 0 && cursorX + footW > maxRowWidth) {
      cursorX = 0;
      cursorY += rowDepth + effectiveGap;
      rowDepth = 0;
    }

    placements.push({ brick: b, xMm: cursorX + extNegX, yMm: cursorY + extNegY, sx, sy });

    const studs = sx * sy;
    const volMm3 = computeBrickPlasticVolumeMm3(sx, sy, pitchMm, toleranceMm, b.sideLocks, printProfile);
    totalStuds += studs;
    totalVolumeMm3 += volMm3;
    triangleCount += estimatePrintableBrickTriangles(sx, sy, b.sideLocks);

    const bomLabel = getBomTypeLabel(b);
    const existing = breakdownMap.get(bomLabel);
    if (existing) {
      existing.count += 1;
      existing.volumeMm3 += volMm3;
    } else {
      breakdownMap.set(bomLabel, {
        typeLabel: bomLabel,
        count: 1,
        studsPerBrick: studs,
        volumeMm3: volMm3,
      });
    }

    cursorX += footW + effectiveGap;
    if (cursorX - effectiveGap > maxUsedX) maxUsedX = cursorX - effectiveGap;
    if (footD > rowDepth) rowDepth = footD;
    if (cursorY + rowDepth > maxUsedY) maxUsedY = cursorY + rowDepth;
  }

  const plateDepthMm = Number(maxUsedY.toFixed(1));
  const plateWidthMm = Number(maxUsedX.toFixed(1));
  const rawVolCm3 = totalVolumeMm3 / 1000;

  const breakdown: ColorPlateBreakdownItem[] = [...breakdownMap.values()]
    .map((item) => ({
      typeLabel: item.typeLabel,
      count: item.count,
      studsPerBrick: item.studsPerBrick,
      estimatedGramsPla: Number(((item.volumeMm3 / 1000) * PLA_DENSITY_G_PER_CM3).toFixed(1)),
    }))
    .sort((a, b) =>
      b.studsPerBrick !== a.studsPerBrick
        ? b.studsPerBrick - a.studsPerBrick
        : a.typeLabel.localeCompare(b.typeLabel),
    );

  return {
    summary: {
      colorId,
      colorName: col.name,
      hex: col.hex,
      brickCount: sorted.length,
      totalStuds,
      plateWidthMm,
      plateDepthMm,
      estimatedVolumeCm3: Number(rawVolCm3.toFixed(2)),
      estimatedGramsPla: Number((rawVolCm3 * PLA_DENSITY_G_PER_CM3).toFixed(1)),
      triangleCount,
      breakdown,
    },
    placements,
    effectiveGapMm: Number(effectiveGap.toFixed(1)),
  };
}

function buildPlateStlFromLayout(
  layout: ColorPlateLayout,
  pitchMm: number,
  toleranceMm: number,
  printProfile: PrintProfile = 'standard',
  isMosaic2D = false,
): ColorPlateResult {
  const builder = new MeshBuilder(layout.summary.triangleCount);
  for (const p of layout.placements) {
    builder.addPrintableBrick(
      p.xMm,
      p.yMm,
      p.sx,
      p.sy,
      pitchMm,
      toleranceMm,
      p.brick.sideLocks,
      printProfile,
    );
  }
  const modeTag = isMosaic2D ? 'Mode C' : 'Mode A';
  return {
    ...layout.summary,
    triangleCount: builder.triangleCount,
    buffer: builder.toBinaryStl(`Brick'kitchen ${modeTag} - ${layout.summary.colorId}`),
  };
}

function groupBricksByColor(model: BuiltModel): Map<string, Brick[]> {
  const byColor = new Map<string, Brick[]>();
  for (const brick of model.bricks) {
    const arr = byColor.get(brick.colorId);
    if (arr) arr.push(brick);
    else byColor.set(brick.colorId, [brick]);
  }
  return byColor;
}

/**
 * Lightweight O(N) per-color print plate layouts (exact millimeter coordinates + summaries,
 * zero ArrayBuffer allocation) shared by PrintExportTab and PrinterPreviewTab 3D bed view.
 */
export function computeColorPlateLayouts(
  model: BuiltModel,
  options: StlExportOptions,
): ColorPlateLayout[] {
  const gapMm = options.bedGapMm ?? 3.0;
  const profile = options.printProfile ?? model.printProfile ?? 'standard';
  const byColor = groupBricksByColor(model);
  const layouts: ColorPlateLayout[] = [];

  for (const [colorId, bricks] of byColor.entries()) {
    layouts.push(layoutColorPlate(colorId, bricks, options.pitchMm, options.toleranceMm, gapMm, profile));
  }

  return layouts.sort((a, b) =>
    b.summary.brickCount !== a.summary.brickCount
      ? b.summary.brickCount - a.summary.brickCount
      : a.summary.colorName.localeCompare(b.summary.colorName, 'tr'),
  );
}

/**
 * Lightweight O(N) per-color print plate summary (zero ArrayBuffer allocation).
 * Ideal for interactive UI display & slider calibration.
 */
export function computeColorPlateSummaries(
  model: BuiltModel,
  options: StlExportOptions,
): ColorPlateSummary[] {
  return computeColorPlateLayouts(model, options).map((l) => l.summary);
}

/**
 * Computes physical dimensions, infill-adjusted PLA weight, print duration, and auto-support
 * pillar statistics for Mode B (Monolithic Single-Piece STL) matching generateMonolithicStl.
 */
export function computeMonolithicPrintMetrics(
  model: BuiltModel,
  options: StlExportOptions,
): MonolithicPrintMetrics {
  const pitch = options.pitchMm;
  const profile = options.printProfile ?? model.printProfile ?? 'standard';
  const dims = getBrickPhysicalDims(pitch, options.toleranceMm, profile);
  const h = dims.heightMm;
  const studRadius = dims.studRadius;
  const studHeight = dims.studHeight;

  const { width, height, depth, voxels } = model.rawGrid;
  const widthMm = Number((width * pitch).toFixed(1));
  const depthMm = Number((depth * pitch).toFixed(1));
  const heightMm = Number((height * h + studHeight).toFixed(1));

  // Solid shell volume from rawGrid voxels + exposed top studs
  const voxelVolMm3 = pitch * pitch * h;
  let exposedTopCount = 0;
  for (const key of voxels.keys()) {
    const [vx, vy, vz] = parseVoxelKey(key);
    if (!voxels.has(voxelKey(vx, vy + 1, vz))) {
      exposedTopCount++;
    }
  }
  const studsVolMm3 = exposedTopCount * Math.PI * studRadius * studRadius * studHeight;
  const solidBodyCm3 = (voxels.size * voxelVolMm3 + studsVolMm3) / 1000;

  let supportPillarCount = 0;
  let supportVolMm3 = 0;
  if (options.includeAutoSupports && model.overhangs.length > 0) {
    for (const oh of model.overhangs) {
      const spec = computeSupportPillarSpec(oh, h, studHeight, pitch, profile);
      if (!spec) continue;

      if (spec.footTop !== null) {
        const r1 = spec.pillarRadius * 1.6;
        const r2 = spec.pillarRadius;
        supportVolMm3 += ((Math.PI * spec.footTop) / 3) * (r1 * r1 + r1 * r2 + r2 * r2);
      }
      if (spec.shaftTop > spec.shaftBottom + 0.05) {
        supportVolMm3 += Math.PI * spec.pillarRadius * spec.pillarRadius * (spec.shaftTop - spec.shaftBottom);
      }
      const th = spec.zTop - spec.shaftTop;
      supportVolMm3 +=
        ((Math.PI * th) / 3) *
        (spec.pillarRadius * spec.pillarRadius +
          spec.pillarRadius * spec.tipRadius +
          spec.tipRadius * spec.tipRadius);
      supportPillarCount++;
    }
  }

  const supportVolumeCm3 = Number((supportVolMm3 / 1000).toFixed(2));
  // Eco profile recommends 12% gyroid infill + 2 walls (~0.32 solid factor) vs standard ~20% infill (~0.45)
  const infillSolidFactor = profile === 'eco' ? 0.32 : 0.45;
  const effectiveVolumeCm3 = solidBodyCm3 * infillSolidFactor + supportVolMm3 / 1000;
  const estimatedGramsPla = Number((effectiveVolumeCm3 * PLA_DENSITY_G_PER_CM3).toFixed(1));
  const estimatedPrintMinutes = Math.max(12, Math.round(estimatedGramsPla * 4.8 + 10));

  return {
    widthMm,
    depthMm,
    heightMm,
    volumeCm3: Number((solidBodyCm3 + supportVolMm3 / 1000).toFixed(1)),
    estimatedGramsPla,
    estimatedPrintMinutes,
    supportPillarCount,
    supportVolumeCm3,
  };
}

/**
 * Generates binary STL for a single color plate on demand (Mode A / Mode C — zero auto-supports).
 */
export function generateSingleColorPlateStl(
  model: BuiltModel,
  colorId: string,
  options: StlExportOptions,
): ColorPlateResult | null {
  const gapMm = options.bedGapMm ?? 3.0;
  const profile = options.printProfile ?? model.printProfile ?? 'standard';
  const bricks = model.bricks.filter((b) => b.colorId === colorId);
  if (bricks.length === 0) return null;
  const isMosaic2D = model.finalGrid.height <= 1 && model.stats.needsSideLocks;
  const layout = layoutColorPlate(colorId, bricks, options.pitchMm, options.toleranceMm, gapMm, profile);
  return buildPlateStlFromLayout(layout, options.pitchMm, options.toleranceMm, profile, isMosaic2D);
}

/**
 * MODE A — Parçalı 3B Brick Baskı / MODE C — 2B Mozaik:
 * Groups bricks by color and packs each color onto a flat build plate (Z=0),
 * with real studs, underside hollow coupling tubes, and configurable tolerance & filament profile.
 * NEVER adds auto-support pillars (all bricks rest flat on the print bed).
 */
export function generateColorPlateStls(
  model: BuiltModel,
  options: StlExportOptions,
): ColorPlateResult[] {
  const gapMm = options.bedGapMm ?? 3.0;
  const profile = options.printProfile ?? model.printProfile ?? 'standard';
  const isMosaic2D = model.finalGrid.height <= 1 && model.stats.needsSideLocks;
  const byColor = groupBricksByColor(model);
  const results: ColorPlateResult[] = [];

  for (const [colorId, bricks] of byColor.entries()) {
    const layout = layoutColorPlate(colorId, bricks, options.pitchMm, options.toleranceMm, gapMm, profile);
    results.push(buildPlateStlFromLayout(layout, options.pitchMm, options.toleranceMm, profile, isMosaic2D));
  }

  return results.sort((a, b) =>
    b.brickCount !== a.brickCount
      ? b.brickCount - a.brickCount
      : a.colorName.localeCompare(b.colorName, 'tr'),
  );
}

/**
 * MODE B — Tek Parça (Monolitik) STL:
 * Exports the whole sculpture as one unified solid binary STL (culled outer shell + top studs).
 * Overhang auto-support pillars are ONLY supported here in Mode B.
 */
export function generateMonolithicStl(
  model: BuiltModel,
  options: StlExportOptions,
): { buffer: ArrayBuffer; triangleCount: number; supportPillarCount: number } {
  const pitch = options.pitchMm;
  const profile = options.printProfile ?? model.printProfile ?? 'standard';
  const dims = getBrickPhysicalDims(pitch, options.toleranceMm, profile);
  const h = dims.heightMm;
  const studRadius = dims.studRadius;
  const studHeight = dims.studHeight;

  // Use rawGrid for monolithic solid interior or finalGrid if hollowed; monolithic uses rawGrid outer shell
  // so it prints cleanly as one solid slicer-infilled statue!
  const grid = model.rawGrid;
  const { width, height, depth, voxels } = grid;
  const builder = new MeshBuilder(Math.max(256, voxels.size * 18));

  const layerSize = width * depth;
  const totalCells = layerSize * height;
  const useFlat = totalCells > 0 && totalCells <= 1_000_000;
  let occ: Uint8Array | null = null;
  const parsedCoords: Array<[number, number, number]> = [];
  if (useFlat) {
    occ = new Uint8Array(totalCells);
    for (const key of voxels.keys()) {
      const c = parseVoxelKey(key);
      const [vx, vy, vz] = c;
      if (vx >= 0 && vx < width && vy >= 0 && vy < height && vz >= 0 && vz < depth) {
        occ[vy * layerSize + vz * width + vx] = 1;
        parsedCoords.push(c);
      }
    }
  }

  const hasNeighbor = (vx: number, vy: number, vz: number): boolean => {
    if (occ) {
      if (vx < 0 || vx >= width || vy < 0 || vy >= height || vz < 0 || vz >= depth) return false;
      return occ[vy * layerSize + vz * width + vx] === 1;
    }
    return voxels.has(voxelKey(vx, vy, vz));
  };

  const emitVoxelShell = (vx: number, vy: number, vz: number) => {
    const x0 = vx * pitch;
    const x1 = x0 + pitch;
    const y0 = vz * pitch;
    const y1 = y0 + pitch;
    const z0 = vy * h;
    const z1 = z0 + h;

    // Emit only exposed outer faces (clean culled shell!)
    // Top (+Z / vy+1)
    if (!hasNeighbor(vx, vy + 1, vz)) {
      builder.pushQuadCoords(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
      // Exposed top stud
      builder.addCylinder(x0 + pitch * 0.5, y0 + pitch * 0.5, z1, z1 + studHeight, studRadius, studRadius, 12);
    }
    // Bottom (-Z / vy-1)
    if (!hasNeighbor(vx, vy - 1, vz)) {
      builder.pushQuadCoords(x0, y1, z0, x1, y1, z0, x1, y0, z0, x0, y0, z0);
    }
    // -Y (vz-1)
    if (!hasNeighbor(vx, vy, vz - 1)) {
      builder.pushQuadCoords(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
    }
    // +Y (vz+1)
    if (!hasNeighbor(vx, vy, vz + 1)) {
      builder.pushQuadCoords(x1, y1, z0, x0, y1, z0, x0, y1, z1, x1, y1, z1);
    }
    // -X (vx-1)
    if (!hasNeighbor(vx - 1, vy, vz)) {
      builder.pushQuadCoords(x0, y1, z0, x0, y0, z0, x0, y0, z1, x0, y1, z1);
    }
    // +X (vx+1)
    if (!hasNeighbor(vx + 1, vy, vz)) {
      builder.pushQuadCoords(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1);
    }
  };

  // Note: 3D printer STL coordinate space is Z-up:
  // voxel x -> STL X, voxel z -> STL Y, voxel y -> STL Z
  if (occ) {
    for (const [vx, vy, vz] of parsedCoords) {
      emitVoxelShell(vx, vy, vz);
    }
  } else {
    for (const key of voxels.keys()) {
      const [vx, vy, vz] = parseVoxelKey(key);
      emitVoxelShell(vx, vy, vz);
    }
  }

  let supportPillarCount = 0;
  if (options.includeAutoSupports && model.overhangs.length > 0) {
    for (const oh of model.overhangs) {
      const spec = computeSupportPillarSpec(oh, h, studHeight, pitch, profile);
      if (!spec) continue;
      const cx = (oh.x + 0.5) * pitch;
      const cy = (oh.z + 0.5) * pitch;

      // Base foot pad for bed adhesion (no overlapping shaft inside foot pad)
      if (spec.footTop !== null) {
        builder.addCylinder(cx, cy, 0, spec.footTop, spec.pillarRadius * 1.6, spec.pillarRadius, 10);
      }
      // Main support column (starts above lower stud when resting on a voxel)
      if (spec.shaftTop > spec.shaftBottom + 0.05) {
        builder.addCylinder(cx, cy, spec.shaftBottom, spec.shaftTop, spec.pillarRadius, spec.pillarRadius, 8);
      }
      // Breakaway tapered contact tip
      builder.addCylinder(cx, cy, spec.shaftTop, spec.zTop, spec.pillarRadius, spec.tipRadius, 8);
      supportPillarCount += 1;
    }
  }

  return {
    buffer: builder.toBinaryStl("Brick'kitchen Mode B - Monolithic"),
    triangleCount: builder.triangleCount,
    supportPillarCount,
  };
}

/**
 * Parses a binary or ASCII STL file into geometry positions + bounding box + volume + PLA cost analysis.
 */
export function parseStlBuffer(buffer: ArrayBuffer, fileName: string): ExternalStlAnalysis {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Detect binary vs ASCII STL cleanly
  let isBinary = false;
  if (bytes.byteLength >= 84) {
    const triCount = view.getUint32(80, true);
    if (84 + triCount * 50 === bytes.byteLength && triCount > 0) {
      isBinary = true;
    }
  }

  const MAX_TRIANGLES = 1_500_000;
  const MAX_ASCII_BYTES = 64 * 1024 * 1024;
  let positions: Float32Array;
  let triangleCount = 0;

  if (isBinary) {
    triangleCount = view.getUint32(80, true);
    if (triangleCount === 0 || triangleCount > MAX_TRIANGLES) {
      throw new Error('STL dosyası çok fazla üçgen içeriyor veya geçersiz.');
    }
    positions = new Float32Array(triangleCount * 9);
    let offset = 84;
    for (let i = 0; i < triangleCount; i++) {
      // Skip 12 bytes normal
      const base = i * 9;
      positions[base] = view.getFloat32(offset + 12, true);
      positions[base + 1] = view.getFloat32(offset + 16, true);
      positions[base + 2] = view.getFloat32(offset + 20, true);
      positions[base + 3] = view.getFloat32(offset + 24, true);
      positions[base + 4] = view.getFloat32(offset + 28, true);
      positions[base + 5] = view.getFloat32(offset + 32, true);
      positions[base + 6] = view.getFloat32(offset + 36, true);
      positions[base + 7] = view.getFloat32(offset + 40, true);
      positions[base + 8] = view.getFloat32(offset + 44, true);
      offset += 50;
    }
  } else {
    if (bytes.byteLength > MAX_ASCII_BYTES) {
      throw new Error('ASCII STL dosyası çok büyük (maksimum 64 MB).');
    }
    // Reject obvious binary/corrupt files containing NUL bytes before decoding text
    const probeLen = Math.min(bytes.byteLength, 65_536);
    for (let i = 0; i < probeLen; i++) {
      if (bytes[i] === 0) {
        throw new Error('Geçersiz veya bozuk ikili (binary) STL dosyası.');
      }
    }
    const text = new TextDecoder().decode(bytes);
    const vertexRegex =
      /^[ \t]*vertex[ \t]+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)[ \t]+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)[ \t]+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/gm;
    let cap = 4096 * 9;
    let buf = new Float32Array(cap);
    let len = 0;
    let match: RegExpExecArray | null;
    while ((match = vertexRegex.exec(text)) !== null) {
      if (len + 3 > 9 * MAX_TRIANGLES) {
        throw new Error('STL dosyası çok fazla üçgen içeriyor.');
      }
      if (len + 3 > cap) {
        cap = Math.min(9 * MAX_TRIANGLES, cap * 2);
        const grown = new Float32Array(cap);
        grown.set(buf.subarray(0, len));
        buf = grown;
      }
      buf[len++] = parseFloat(match[1]);
      buf[len++] = parseFloat(match[2]);
      buf[len++] = parseFloat(match[3]);
    }
    triangleCount = Math.floor(len / 9);
    positions = buf.subarray(0, triangleCount * 9);
  }

  if (triangleCount === 0) {
    throw new Error('Geçerli bir STL üçgen verisi bulunamadı.');
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let signedVolumeMm3 = 0;

  for (let i = 0; i < triangleCount; i++) {
    const b = i * 9;
    const ax = positions[b];
    const ay = positions[b + 1];
    const az = positions[b + 2];
    const bx = positions[b + 3];
    const by = positions[b + 4];
    const bz = positions[b + 5];
    const cx = positions[b + 6];
    const cy = positions[b + 7];
    const cz = positions[b + 8];

    if (
      !Number.isFinite(ax) ||
      !Number.isFinite(ay) ||
      !Number.isFinite(az) ||
      !Number.isFinite(bx) ||
      !Number.isFinite(by) ||
      !Number.isFinite(bz) ||
      !Number.isFinite(cx) ||
      !Number.isFinite(cy) ||
      !Number.isFinite(cz)
    ) {
      throw new Error('STL dosyasında geçersiz veya bozuk koordinat verisi bulundu.');
    }

    minX = Math.min(minX, ax, bx, cx);
    minY = Math.min(minY, ay, by, cy);
    minZ = Math.min(minZ, az, bz, cz);
    maxX = Math.max(maxX, ax, bx, cx);
    maxY = Math.max(maxY, ay, by, cy);
    maxZ = Math.max(maxZ, az, bz, cz);

    // Signed tetrahedron volume (v1 . (v2 x v3)) / 6
    signedVolumeMm3 +=
      (ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx)) /
      6;
  }

  const sizeXMm = Number((maxX - minX).toFixed(1));
  const sizeYMm = Number((maxY - minY).toFixed(1));
  const sizeZMm = Number((maxZ - minZ).toFixed(1));
  const rawVolumeCm3 = Math.abs(signedVolumeMm3) / 1000;
  const bboxVolumeCm3 = (sizeXMm * sizeYMm * sizeZMm) / 1000;
  // Fallback if mesh is non-manifold or zero signed volume
  const effectiveVolumeCm3 =
    rawVolumeCm3 > 0.01 ? rawVolumeCm3 : Math.max(0.1, bboxVolumeCm3 * 0.25);
  const volumeCm3 = Number(effectiveVolumeCm3.toFixed(2));

  // Detect already thin-walled hollow STLs (such as Brick'kitchen Mode A brick plates)
  // whose 1.0–1.3mm walls print ~100% solid perimeters vs chunky solid statues (~20% infill + 2 walls = ~45%)
  const headerPrefix = isBinary
    ? new TextDecoder().decode(bytes.subarray(0, 32))
    : '';
  const isThinWalledBrickPlate =
    headerPrefix.includes("Brick'kitchen Mode A") ||
    headerPrefix.includes("Brick'kitchen Mode C") ||
    (bboxVolumeCm3 > 1 && effectiveVolumeCm3 / bboxVolumeCm3 < 0.45 && sizeZMm <= 16);
  const printSolidFactor = isThinWalledBrickPlate ? 1.0 : 0.45;

  const estimatedGramsPla = Number(
    (effectiveVolumeCm3 * PLA_DENSITY_G_PER_CM3 * printSolidFactor).toFixed(1),
  );
  const estimatedPrintMinutes = Math.max(10, Math.round(estimatedGramsPla * 4.8 + 10));
  const estimatedCostTry = Number((estimatedGramsPla * 0.85).toFixed(1));

  return {
    fileName,
    triangleCount,
    sizeXMm,
    sizeYMm,
    sizeZMm,
    volumeCm3,
    estimatedGramsPla,
    estimatedPrintMinutes,
    estimatedCostTry,
    positions,
  };
}
