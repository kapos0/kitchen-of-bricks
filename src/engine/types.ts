export type ModelStyle = 'figure' | 'sculpture' | 'mug';

export type AiStyle = 'minecraft_voxel' | 'lego_style' | 'cute_voxel';

export type GuideViewMode = 'complete' | 'cumulative' | 'single' | 'ghost';

export type CameraPreset = 'iso' | 'top' | 'front' | 'side';

export type PixelTool = 'pen' | 'eraser' | 'bucket' | 'eyedropper';

export type AppTab = 'studio' | 'pixel' | 'export' | 'preview';

export interface BrickColor {
  id: string;
  name: string;
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  isNeutral: boolean;
}

export interface PixelGrid {
  width: number;
  height: number;
  /** Row-major array (y * width + x), null means transparent/empty. y=0 is top row. */
  cells: (string | null)[];
}

export interface Voxel {
  x: number;
  /** Vertical layer index (0 is bottom touching build plate) */
  y: number;
  z: number;
  colorId: string;
  isSupport?: boolean;
}

export interface VoxelModel {
  width: number;
  height: number;
  depth: number;
  voxels: Voxel[];
  solidVoxelCount: number;
  isHollow: boolean;
  style: ModelStyle;
}

export interface Brick {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Span along X axis (studs) */
  spanX: number;
  /** Span along Z axis (studs) */
  spanZ: number;
  colorId: string;
  isSupport?: boolean;
}

export interface BomEntry {
  colorId: string;
  colorName: string;
  hex: string;
  sizeLabel: string;
  spanA: number;
  spanB: number;
  count: number;
  isSupport?: boolean;
}

export interface SupportReport {
  unsupportedBrickIds: string[];
  unsupportedVoxelKeys: string[];
  floatingCount: number;
  overhangCount: number;
  hasIssues: boolean;
}

export interface PrinterBed {
  id: string;
  name: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
}

export interface StlAnalysis {
  fileName: string;
  triangleCount: number;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  minBounds: [number, number, number];
  maxBounds: [number, number, number];
  volumeCm3: number;
  filamentGrams: number;
  estimatedMinutes: number;
  fitsBed: boolean;
  overflowAxes: ('X' | 'Y' | 'Z')[];
  positions: Float32Array;
  normals: Float32Array;
}

export interface ImageQuantizeOptions {
  removeBackground: boolean;
  bgTolerance: number;
  maxColors: number;
  contrastBoost: number;
}

export interface BrickPrintSettings {
  pitchMm: number;
  brickHeightMm: number;
  toleranceMm: number;
  monolithicVoxelMm: number;
}
