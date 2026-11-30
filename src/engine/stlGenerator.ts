import type { Brick, BrickPrintSettings, PrinterBed, StlAnalysis, VoxelModel } from './types';
import { voxelKey } from './voxelizer';

export const DEFAULT_PRINT_SETTINGS: BrickPrintSettings = {
  pitchMm: 8.0,
  brickHeightMm: 9.6,
  toleranceMm: 0.15,
  monolithicVoxelMm: 6.0,
};

export const PRINTER_BEDS: PrinterBed[] = [
  { id: 'a1-mini', name: 'Kompakt (180×180×180 mm)', widthMm: 180, depthMm: 180, heightMm: 180 },
  { id: 'ender-prusa', name: 'Standart (220×220×250 mm)', widthMm: 220, depthMm: 220, heightMm: 250 },
  { id: 'bambu-256', name: 'Orta-Büyük (256×256×256 mm)', widthMm: 256, depthMm: 256, heightMm: 256 },
  { id: 'large-300', name: 'Geniş Tabla (300×300×320 mm)', widthMm: 300, depthMm: 300, heightMm: 320 },
];

type Tri = [
  [number, number, number],
  [number, number, number],
  [number, number, number]
];

function pushQuad(
  tris: Tri[],
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number]
) {
  tris.push([a, b, c]);
  tris.push([a, c, d]);
}

/** Adds an axis-aligned box with outward-facing CCW triangles (Z-up for 3D printing STL convention). */
function pushBox(
  tris: Tri[],
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number
) {
  // Bottom (-Z)
  pushQuad(tris, [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
  // Top (+Z)
  pushQuad(tris, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
  // Front (-Y)
  pushQuad(tris, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  // Back (+Y)
  pushQuad(tris, [x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]);
  // Left (-X)
  pushQuad(tris, [x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]);
  // Right (+X)
  pushQuad(tris, [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
}

/** Adds a vertical cylinder stud on top of a brick (Z-up) */
function pushCylinder(
  tris: Tri[],
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  radius: number,
  segments = 12
) {
  const topCenter: [number, number, number] = [cx, cy, z1];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const x0 = cx + Math.cos(a0) * radius;
    const y0 = cy + Math.sin(a0) * radius;
    const x1 = cx + Math.cos(a1) * radius;
    const y1 = cy + Math.sin(a1) * radius;

    // Side wall
    pushQuad(tris, [x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]);
    // Top cap
    tris.push([topCenter, [x0, y0, z1], [x1, y1, z1]]);
  }
}

/** Packs a triangle list into a standard IEEE-754 Little-Endian Binary STL ArrayBuffer */
export function encodeBinaryStl(tris: Tri[], headerLabel = "Brick'kitchen STL"): ArrayBuffer {
  const count = tris.length;
  const buffer = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buffer);
  const headerBytes = new Uint8Array(buffer, 0, 80);
  const encoder = new TextEncoder();
  const encoded = encoder.encode(headerLabel.slice(0, 79));
  headerBytes.set(encoded);

  view.setUint32(80, count, true);

  let offset = 84;
  for (let i = 0; i < count; i++) {
    const [a, b, c] = tris[i];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];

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

    view.setFloat32(offset + 12, a[0], true);
    view.setFloat32(offset + 16, a[1], true);
    view.setFloat32(offset + 20, a[2], true);

    view.setFloat32(offset + 24, b[0], true);
    view.setFloat32(offset + 28, b[1], true);
    view.setFloat32(offset + 32, b[2], true);

    view.setFloat32(offset + 36, c[0], true);
    view.setFloat32(offset + 40, c[1], true);
    view.setFloat32(offset + 44, c[2], true);

    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return buffer;
}

/**
 * Mode A — Parçalı Brick Baskısı:
 * Lays out all bricks of a single color neatly onto a print plate (Z = 0)
 * with real brick tolerances, interlocking studs on top, and hollowed underside walls.
 */
export function generateBrickPlateStl(
  bricks: Brick[],
  settings: BrickPrintSettings,
  plateLabel = "Brick'kitchen Plate"
): ArrayBuffer {
  const { pitchMm, brickHeightMm, toleranceMm } = settings;
  const studRadius = Math.max(1.2, pitchMm * 0.30 - toleranceMm * 0.5);
  const studHeight = Math.max(1.1, pitchMm * 0.21);
  const wallT = Math.max(1.2, pitchMm * 0.18);
  const ceilingT = Math.max(1.2, brickHeightMm * 0.16);
  const spacing = 2.6;

  // Sort larger bricks first for neat shelf packing
  const sorted = [...bricks].sort((a, b) => {
    const areaDiff = b.spanX * b.spanZ - a.spanX * a.spanZ;
    if (areaDiff !== 0) return areaDiff;
    return Math.max(b.spanX, b.spanZ) - Math.max(a.spanX, a.spanZ);
  });

  // Compute approximate square plate width target
  let totalArea = 0;
  for (const b of sorted) {
    totalArea += (b.spanX * pitchMm + spacing) * (b.spanZ * pitchMm + spacing);
  }
  const targetRowWidth = Math.max(80, Math.min(200, Math.ceil(Math.sqrt(totalArea) * 1.15)));

  const tris: Tri[] = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowDepth = 0;

  for (const brick of sorted) {
    const bw = brick.spanX * pitchMm - toleranceMm * 2;
    const bd = brick.spanZ * pitchMm - toleranceMm * 2;

    if (cursorX > 0 && cursorX + bw > targetRowWidth) {
      cursorX = 0;
      cursorY += rowDepth + spacing;
      rowDepth = 0;
    }

    const x0 = cursorX;
    const y0 = cursorY;
    const x1 = x0 + bw;
    const y1 = y0 + bd;
    const zTop = brickHeightMm;
    const zInnerTop = brickHeightMm - ceilingT;

    // Build real hollow-underside brick shell (4 walls + top ceiling) so bricks snap over studs below
    if (bw > wallT * 2.5 && bd > wallT * 2.5) {
      // Top solid cap
      pushBox(tris, x0, y0, zInnerTop, x1, y1, zTop);
      // 4 skirt walls down to z = 0
      pushBox(tris, x0, y0, 0, x1, y0 + wallT, zInnerTop);
      pushBox(tris, x0, y1 - wallT, 0, x1, y1, zInnerTop);
      pushBox(tris, x0, y0 + wallT, 0, x0 + wallT, y1 - wallT, zInnerTop);
      pushBox(tris, x1 - wallT, y0 + wallT, 0, x1, y1 - wallT, zInnerTop);
    } else {
      pushBox(tris, x0, y0, 0, x1, y1, zTop);
    }

    // Add cylindrical interlocking studs on top
    for (let sx = 0; sx < brick.spanX; sx++) {
      for (let sz = 0; sz < brick.spanZ; sz++) {
        const scx = x0 + (sx + 0.5) * pitchMm - toleranceMm;
        const scy = y0 + (sz + 0.5) * pitchMm - toleranceMm;
        pushCylinder(tris, scx, scy, zTop, zTop + studHeight, studRadius, 12);
      }
    }

    cursorX += bw + spacing;
    if (bd > rowDepth) rowDepth = bd;
  }

  return encodeBinaryStl(tris, plateLabel);
}

/**
 * Mode B — Tek Parça (Brick Mantığı Olmadan) Monolitik Baskı:
 * Exports the entire 3D model as one single watertight mesh with ZERO studs and ZERO brick seams,
 * honoring solid or hollow geometry directly (interior walls are preserved when hollow).
 * Coordinate mapping for 3D printer slicers (Z-up):
 *   model.x -> STL X
 *   model.z -> STL Y
 *   model.y -> STL Z (vertical height resting on Z=0)
 */
export function generateMonolithicStl(
  model: VoxelModel,
  voxelSizeMm: number,
  label = "Brick'kitchen Monolithic"
): ArrayBuffer {
  const occupied = new Set<string>();
  for (const v of model.voxels) {
    occupied.add(voxelKey(v.x, v.y, v.z));
  }

  const s = voxelSizeMm;
  const tris: Tri[] = [];

  for (const v of model.voxels) {
    const x0 = v.x * s;
    const x1 = x0 + s;
    const y0 = v.z * s; // depth -> printer Y
    const y1 = y0 + s;
    const z0 = v.y * s; // height -> printer Z
    const z1 = z0 + s;

    // Emit ONLY exposed boundary faces (watertight, zero internal faces, respects hollow interior!)
    // +X
    if (!occupied.has(voxelKey(v.x + 1, v.y, v.z))) {
      pushQuad(tris, [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    }
    // -X
    if (!occupied.has(voxelKey(v.x - 1, v.y, v.z))) {
      pushQuad(tris, [x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]);
    }
    // +Y (model +Z)
    if (!occupied.has(voxelKey(v.x, v.y, v.z + 1))) {
      pushQuad(tris, [x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]);
    }
    // -Y (model -Z)
    if (!occupied.has(voxelKey(v.x, v.y, v.z - 1))) {
      pushQuad(tris, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    }
    // +Z (model +Y top)
    if (!occupied.has(voxelKey(v.x, v.y + 1, v.z))) {
      pushQuad(tris, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    }
    // -Z (model -Y bottom)
    if (!occupied.has(voxelKey(v.x, v.y - 1, v.z))) {
      pushQuad(tris, [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
    }
  }

  return encodeBinaryStl(tris, label);
}

/**
 * Parses either Binary or ASCII STL ArrayBuffer and computes accurate
 * 3D printing metrics (dimensions in mm, volume cm³, PLA grams, estimated print time, bed overflow).
 */
export function parseAndAnalyzeStl(
  buffer: ArrayBuffer,
  fileName: string,
  bed: PrinterBed
): StlAnalysis {
  const byteLen = buffer.byteLength;
  if (byteLen < 84) {
    throw new Error('Geçersiz veya boş STL dosyası.');
  }

  const view = new DataView(buffer);
  const declaredCount = view.getUint32(80, true);
  const expectedBinarySize = 84 + declaredCount * 50;
  const isBinary = expectedBinarySize === byteLen && declaredCount > 0;

  let positions: Float32Array;
  let normals: Float32Array;
  let triangleCount: number;

  if (isBinary) {
    triangleCount = declaredCount;
    positions = new Float32Array(triangleCount * 9);
    normals = new Float32Array(triangleCount * 9);
    let offset = 84;
    for (let i = 0; i < triangleCount; i++) {
      const nx = view.getFloat32(offset, true);
      const ny = view.getFloat32(offset + 4, true);
      const nz = view.getFloat32(offset + 8, true);

      const base = i * 9;
      for (let v = 0; v < 3; v++) {
        const vo = offset + 12 + v * 12;
        positions[base + v * 3] = view.getFloat32(vo, true);
        positions[base + v * 3 + 1] = view.getFloat32(vo + 4, true);
        positions[base + v * 3 + 2] = view.getFloat32(vo + 8, true);
        normals[base + v * 3] = nx;
        normals[base + v * 3 + 1] = ny;
        normals[base + v * 3 + 2] = nz;
      }
      offset += 50;
    }
  } else {
    // Parse ASCII STL
    const text = new TextDecoder().decode(buffer);
    const vertexRegex = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;
    const verts: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = vertexRegex.exec(text)) !== null) {
      verts.push(parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3]));
    }
    triangleCount = Math.floor(verts.length / 9);
    if (triangleCount === 0) {
      throw new Error('STL dosyasında üçgen verisi bulunamadı.');
    }
    positions = new Float32Array(verts.slice(0, triangleCount * 9));
    normals = new Float32Array(triangleCount * 9);
    for (let i = 0; i < triangleCount; i++) {
      const b = i * 9;
      const ux = positions[b + 3] - positions[b];
      const uy = positions[b + 4] - positions[b + 1];
      const uz = positions[b + 5] - positions[b + 2];
      const vx = positions[b + 6] - positions[b];
      const vy = positions[b + 7] - positions[b + 1];
      const vz = positions[b + 8] - positions[b + 2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      for (let v = 0; v < 3; v++) {
        normals[b + v * 3] = nx;
        normals[b + v * 3 + 1] = ny;
        normals[b + v * 3 + 2] = nz;
      }
    }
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
    const x0 = positions[b];
    const y0 = positions[b + 1];
    const z0 = positions[b + 2];
    const x1 = positions[b + 3];
    const y1 = positions[b + 4];
    const z1 = positions[b + 5];
    const x2 = positions[b + 6];
    const y2 = positions[b + 7];
    const z2 = positions[b + 8];

    minX = Math.min(minX, x0, x1, x2);
    maxX = Math.max(maxX, x0, x1, x2);
    minY = Math.min(minY, y0, y1, y2);
    maxY = Math.max(maxY, y0, y1, y2);
    minZ = Math.min(minZ, z0, z1, z2);
    maxZ = Math.max(maxZ, z0, z1, z2);

    // Divergence theorem signed tetrahedron volume: v0 · (v1 × v2) / 6
    const cx = y1 * z2 - z1 * y2;
    const cy = z1 * x2 - x1 * z2;
    const cz = x1 * y2 - y1 * x2;
    signedVolumeMm3 += (x0 * cx + y0 * cy + z0 * cz) / 6;
  }

  const widthMm = Math.max(0, maxX - minX);
  const depthMm = Math.max(0, maxY - minY);
  const heightMm = Math.max(0, maxZ - minZ);
  const volumeCm3 = Math.abs(signedVolumeMm3) / 1000;

  // Typical FDM PLA calculation (density 1.24 g/cm³ with ~45% effective fill+perimeters)
  const filamentGrams = Math.max(0.5, volumeCm3 * 1.24 * 0.48);
  // Estimate print time (~0.22 cm³/min effective extrusion + travel & layer changes)
  const estimatedMinutes = Math.max(5, Math.round(volumeCm3 * 4.2 + heightMm * 0.45));

  const overflowAxes: ('X' | 'Y' | 'Z')[] = [];
  if (widthMm > bed.widthMm) overflowAxes.push('X');
  if (depthMm > bed.depthMm) overflowAxes.push('Y');
  if (heightMm > bed.heightMm) overflowAxes.push('Z');

  return {
    fileName,
    triangleCount,
    widthMm,
    depthMm,
    heightMm,
    minBounds: [minX, minY, minZ],
    maxBounds: [maxX, maxY, maxZ],
    volumeCm3,
    filamentGrams,
    estimatedMinutes,
    fitsBed: overflowAxes.length === 0,
    overflowAxes,
    positions,
    normals,
  };
}
