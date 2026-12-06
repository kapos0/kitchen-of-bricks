export type DesignStyle = 'brickheadz' | 'minecraft' | 'chibi' | 'mini';

export type ScalePreset = 'compact' | 'balanced' | 'detailed';

export type PrintProfile = 'eco' | 'standard';

export interface ColorDef {
  id: string;
  name: string;
  hex: string;
  rgb: [number, number, number];
}

export interface BrickPrimitive {
  name?: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  colorId: string;
  operation: 'add' | 'carve';
}

export interface DetailPoint {
  name?: string;
  x: number;
  y: number;
  z: number;
  colorId: string;
}

export interface ModelRecipe {
  id?: string;
  title: string;
  description: string;
  style: DesignStyle;
  scale: ScalePreset;
  parts: BrickPrimitive[];
  details: DetailPoint[];
}

export interface VoxelGrid {
  width: number;
  height: number;
  depth: number;
  /** Key: "x,y,z" -> colorId */
  voxels: Map<string, string>;
}

export type SideLockDirection = 'x-' | 'x+' | 'z-' | 'z+';

export interface SideLockConnector {
  /** Face normal direction in voxel grid coordinates */
  dir: SideLockDirection;
  /** 0-indexed stud offset along the face tangent (along Z for x-/x+, along X for z-/z+) */
  offset: number;
  /** 'slot' = female vertical dovetail channel on anchored brick; 'tab' = male sliding tenon on cantilevered brick */
  kind: 'slot' | 'tab';
  /** ID of the mated neighbor brick on the same layer */
  partnerBrickId: string;
}

export type BrickAssemblyRole = 'grounded' | 'supported' | 'cantilever' | 'side-locked' | 'sub-assembly';

export interface Brick {
  id: string;
  indexInLayer: number;
  globalIndex: number;
  x: number;
  y: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  colorId: string;
  /** Normalized label like "2x4", "1x2", "2x2" */
  typeLabel: string;
  /** True when y === 0 or at least one stud rests directly on layer y - 1 */
  hasVerticalSupport: boolean;
  /** Structural assembly role used for ordering and step-by-step guidance */
  assemblyRole: BrickAssemblyRole;
  /** Vertical sliding dovetail connectors attached to hidden internal shared faces */
  sideLocks: SideLockConnector[];
}

export interface BomEntry {
  colorId: string;
  colorName: string;
  hex: string;
  typeLabel: string;
  count: number;
  studsPerBrick: number;
  volumeCm3: number;
  estimatedGramsPla: number;
}

export interface OverhangCell {
  x: number;
  y: number;
  z: number;
  supportBottomY: number;
}

export interface ModelStats {
  brickCount: number;
  voxelCount: number;
  rawVoxelCount: number;
  hollowedSavedCount: number;
  layerCount: number;
  colorCount: number;
  widthStuds: number;
  heightLayers: number;
  depthStuds: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  estimatedVolumeCm3: number;
  estimatedGramsPla: number;
  estimatedPrintMinutes: number;
  estimatedCostTry: number;
  overhangCount: number;
  unsupportedBrickCount: number;
  sideLockPairCount: number;
  sideLockedBrickCount: number;
  subAssemblyBrickCount: number;
  /** True when at least one brick in the model benefits from dovetail side-locks (invariant to sideLocksEnabled toggle) */
  needsSideLocks: boolean;
}

export interface BuiltModel {
  title: string;
  description: string;
  rawGrid: VoxelGrid;
  finalGrid: VoxelGrid;
  bricks: Brick[];
  layers: Brick[][];
  bom: BomEntry[];
  overhangs: OverhangCell[];
  stats: ModelStats;
  hollowEnabled: boolean;
  sideLocksEnabled: boolean;
  pitchMm: number;
  toleranceMm: number;
  printProfile: PrintProfile;
}

export type ExportMode = 'modular' | 'monolithic';

export interface StlExportOptions {
  pitchMm: number;
  toleranceMm: number;
  printProfile?: PrintProfile;
  includeAutoSupports?: boolean;
  bedGapMm?: number;
}

export interface PackedPlatePlacement {
  brick: Brick;
  xMm: number;
  yMm: number;
  sx: number;
  sy: number;
}

export interface ColorPlateBreakdownItem {
  typeLabel: string;
  count: number;
  studsPerBrick: number;
  estimatedGramsPla: number;
}

export interface ColorPlateSummary {
  colorId: string;
  colorName: string;
  hex: string;
  brickCount: number;
  totalStuds: number;
  plateWidthMm: number;
  plateDepthMm: number;
  estimatedVolumeCm3: number;
  estimatedGramsPla: number;
  triangleCount: number;
  breakdown: ColorPlateBreakdownItem[];
}

export interface ColorPlateLayout {
  summary: ColorPlateSummary;
  placements: PackedPlatePlacement[];
  effectiveGapMm: number;
}

export interface ColorPlateResult extends ColorPlateSummary {
  buffer: ArrayBuffer;
}

export interface MonolithicPrintMetrics {
  widthMm: number;
  depthMm: number;
  heightMm: number;
  volumeCm3: number;
  estimatedGramsPla: number;
  estimatedPrintMinutes: number;
  supportPillarCount: number;
  supportVolumeCm3: number;
}

export interface PrinterPreset {
  id: string;
  name: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
}

export interface ExternalStlAnalysis {
  fileName: string;
  triangleCount: number;
  sizeXMm: number;
  sizeYMm: number;
  sizeZMm: number;
  volumeCm3: number;
  estimatedGramsPla: number;
  estimatedPrintMinutes: number;
  estimatedCostTry: number;
  positions: Float32Array;
}

export const SCALE_SPECS: Record<
  ScalePreset,
  { label: string; rangeLabel: string; targetMaxStuds: number; targetMinStuds: number; summary: string }
> = {
  compact: {
    label: 'Kompakt / Ekonomik',
    rangeLabel: '10–14 stud · ~45–100 parça',
    targetMinStuds: 10,
    targetMaxStuds: 14,
    summary: 'En az filament ve en hızlı baskı',
  },
  balanced: {
    label: 'Dengeli Figür',
    rangeLabel: '14–18 stud · ~85–160 parça',
    targetMinStuds: 14,
    targetMaxStuds: 18,
    summary: 'İdeal detay ve ekonomik baskı dengesi',
  },
  detailed: {
    label: 'Detaylı Sergi',
    rangeLabel: '18–24 stud · ~150–260 parça',
    targetMinStuds: 18,
    targetMaxStuds: 24,
    summary: 'Vitrinlik yüksek hacim ve ince ayrıntı',
  },
};

export const STYLE_SPECS: Record<DesignStyle, { label: string; hint: string }> = {
  brickheadz: {
    label: 'LEGO BrickHeadz',
    hint: 'Kare kafalı, ikonik orantılı koleksiyon figürü',
  },
  minecraft: {
    label: 'Minecraft Voxel',
    hint: 'Keskin kübik bloklar ve net piksel detayları',
  },
  chibi: {
    label: 'Sevimli Chibi',
    hint: 'Büyük baş, yuvarlatılmış gövde ve şirin ifade',
  },
  mini: {
    label: 'Sade Mini Figür',
    hint: 'Minimal parça sayılı, temiz silüetli figür',
  },
};

export const PRINTER_PRESETS: PrinterPreset[] = [
  { id: 'a1-mini', name: 'Bambu A1 Mini', widthMm: 180, depthMm: 180, heightMm: 180 },
  { id: 'ender-3', name: 'Ender 3', widthMm: 220, depthMm: 220, heightMm: 250 },
  { id: 'p1s-x1c', name: 'Bambu P1S / X1C', widthMm: 256, depthMm: 256, heightMm: 256 },
  { id: 'prusa-mk4', name: 'Prusa MK4', widthMm: 250, depthMm: 210, heightMm: 220 },
  { id: 'custom', name: 'Özel Tabla', widthMm: 200, depthMm: 200, heightMm: 200 },
];
