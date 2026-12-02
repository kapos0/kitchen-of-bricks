import { findNearestColor, quantizeGridColors } from './palette';
import { normalizeVoxelGrid, voxelKey } from './voxelEngine';
import type { ScalePreset, VoxelGrid } from './types';

export interface ImageDataLike {
  width: number;
  height: number;
  data: Uint8ClampedArray | number[];
}

const MOSAIC_MAX_SIDE: Record<ScalePreset, number> = {
  compact: 18,
  balanced: 24,
  detailed: 32,
};

/**
 * Algorithmic 2D Brick Mosaic Converter (AI-free / Offline Fallback):
 * Converts an uploaded image directly into a flat 1-layer brick mosaic (height = 1, y = 0)
 * using box-area color averaging so photos, drawings, and transparent PNGs map faithfully
 * onto standard LEGO/PLA bricks without 3D volumetric sculpting.
 */
export function convertImageDataTo2DMosaicGrid(
  imageData: ImageDataLike,
  scale: ScalePreset,
  maxColors: number,
): VoxelGrid {
  const { width: imgW, height: imgH, data } = imageData;
  if (imgW <= 0 || imgH <= 0) {
    return { width: 1, height: 1, depth: 1, voxels: new Map() };
  }

  const maxSide = MOSAIC_MAX_SIDE[scale] ?? 24;
  const aspect = imgW / Math.max(1, imgH);

  let targetWidth: number;
  let targetDepth: number;
  if (aspect >= 1) {
    targetWidth = maxSide;
    targetDepth = Math.max(6, Math.round(maxSide / aspect));
  } else {
    targetDepth = maxSide;
    targetWidth = Math.max(6, Math.round(maxSide * aspect));
  }

  const voxels = new Map<string, string>();

  for (let z = 0; z < targetDepth; z++) {
    const py0 = Math.floor((z / targetDepth) * imgH);
    const py1 = Math.max(py0 + 1, Math.floor(((z + 1) / targetDepth) * imgH));

    for (let x = 0; x < targetWidth; x++) {
      const px0 = Math.floor((x / targetWidth) * imgW);
      const px1 = Math.max(px0 + 1, Math.floor(((x + 1) / targetWidth) * imgW));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let opaqueCount = 0;
      let totalCount = 0;

      for (let py = py0; py < py1 && py < imgH; py++) {
        for (let px = px0; px < px1 && px < imgW; px++) {
          const idx = (py * imgW + px) * 4;
          const a = data[idx + 3] ?? 255;
          totalCount++;
          if (a >= 90) {
            sumR += data[idx];
            sumG += data[idx + 1];
            sumB += data[idx + 2];
            opaqueCount++;
          }
        }
      }

      if (totalCount === 0 || opaqueCount / totalCount < 0.35) {
        continue;
      }

      const avgR = Math.round(sumR / opaqueCount);
      const avgG = Math.round(sumG / opaqueCount);
      const avgB = Math.round(sumB / opaqueCount);
      const nearest = findNearestColor(avgR, avgG, avgB);

      // Strictly flat 2D mosaic on y = 0 (no 3D extrusion)
      voxels.set(voxelKey(x, 0, z), nearest.id);
    }
  }

  const normalized = normalizeVoxelGrid(voxels);
  return quantizeGridColors(normalized, maxColors);
}
