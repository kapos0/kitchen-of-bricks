import { isValidColorId } from './palette';
import { normalizeVoxelGrid, parseVoxelKey, voxelKey } from './voxelEngine';
import type {
  DesignStyle,
  ExportMode,
  PrintProfile,
  ScalePreset,
  VoxelGrid,
} from './types';

export const PROJECT_STORAGE_KEY = 'brick_kitchen_autosave_v1';
export const PROJECT_SCHEMA_VERSION = 1;

const MAX_GRID_DIM = 42;
const MAX_VOXELS = 64_000;

export interface SerializedVoxelGrid {
  width: number;
  height: number;
  depth: number;
  /** Compact array of [x, y, z, colorId] tuples */
  voxels: Array<[number, number, number, string]>;
}

export interface BrickProjectSnapshot {
  version: number;
  savedAt: string;
  title: string;
  description: string;
  activePresetId: string | null;
  promptText: string;
  style: DesignStyle;
  scale: ScalePreset;
  targetStuds: number;
  maxColors: number;
  hollowEnabled: boolean;
  sideLocksEnabled: boolean;
  printProfile: PrintProfile;
  exportMode: ExportMode;
  pitchMm: number;
  toleranceMm: number;
  bedGapMm: number;
  includeAutoSupports: boolean;
  rawGrid: SerializedVoxelGrid;
  sourceUnquantizedGrid?: SerializedVoxelGrid | null;
}

export interface HydratedBrickProject {
  savedAt: string;
  title: string;
  description: string;
  activePresetId: string | null;
  promptText: string;
  style: DesignStyle;
  scale: ScalePreset;
  targetStuds: number;
  maxColors: number;
  hollowEnabled: boolean;
  sideLocksEnabled: boolean;
  printProfile: PrintProfile;
  exportMode: ExportMode;
  pitchMm: number;
  toleranceMm: number;
  bedGapMm: number;
  includeAutoSupports: boolean;
  rawGrid: VoxelGrid;
  sourceUnquantizedGrid: VoxelGrid | null;
}

const VALID_STYLES = new Set<DesignStyle>(['blockfig', 'voxel', 'chibi', 'mini']);
const VALID_SCALES = new Set<ScalePreset>(['compact', 'balanced', 'detailed']);
const VALID_PROFILES = new Set<PrintProfile>(['eco', 'standard']);
const VALID_EXPORT_MODES = new Set<ExportMode>(['modular', 'monolithic', 'mosaic2d']);

export function serializeVoxelGrid(grid: VoxelGrid): SerializedVoxelGrid {
  const voxels: Array<[number, number, number, string]> = [];
  for (const [k, colorId] of grid.voxels.entries()) {
    const [x, y, z] = parseVoxelKey(k);
    voxels.push([x, y, z, colorId]);
  }
  return {
    width: grid.width,
    height: grid.height,
    depth: grid.depth,
    voxels,
  };
}

export function deserializeVoxelGrid(raw: unknown): VoxelGrid | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.voxels) || obj.voxels.length === 0 || obj.voxels.length > MAX_VOXELS) {
    return null;
  }

  const map = new Map<string, string>();
  for (const entry of obj.voxels) {
    if (!Array.isArray(entry) || entry.length < 4) continue;
    const x = Number(entry[0]);
    const y = Number(entry[1]);
    const z = Number(entry[2]);
    const cid = typeof entry[3] === 'string' ? entry[3].trim() : '';
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    if (ix < 0 || ix >= MAX_GRID_DIM || iy < 0 || iy >= MAX_GRID_DIM || iz < 0 || iz >= MAX_GRID_DIM) {
      continue;
    }
    map.set(voxelKey(ix, iy, iz), isValidColorId(cid) ? cid : 'light_gray');
  }

  if (map.size === 0) return null;
  return normalizeVoxelGrid(map);
}

export function serializeProjectToJson(project: {
  title: string;
  description: string;
  activePresetId: string | null;
  promptText?: string;
  style: DesignStyle;
  scale: ScalePreset;
  targetStuds: number;
  maxColors: number;
  hollowEnabled: boolean;
  sideLocksEnabled: boolean;
  printProfile: PrintProfile;
  exportMode: ExportMode;
  pitchMm: number;
  toleranceMm: number;
  bedGapMm: number;
  includeAutoSupports: boolean;
  rawGrid: VoxelGrid;
  sourceUnquantizedGrid: VoxelGrid | null;
}): string {
  const payload: BrickProjectSnapshot = {
    version: PROJECT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    title: project.title.slice(0, 120),
    description: project.description.slice(0, 320),
    activePresetId: project.activePresetId,
    promptText: (project.promptText ?? '').slice(0, 1000),
    style: project.style,
    scale: project.scale,
    targetStuds: project.targetStuds,
    maxColors: project.maxColors,
    hollowEnabled: project.hollowEnabled,
    sideLocksEnabled: project.sideLocksEnabled,
    printProfile: project.printProfile,
    exportMode: project.exportMode,
    pitchMm: project.pitchMm,
    toleranceMm: project.toleranceMm,
    bedGapMm: project.bedGapMm,
    includeAutoSupports: project.includeAutoSupports,
    rawGrid: serializeVoxelGrid(project.rawGrid),
    sourceUnquantizedGrid: project.sourceUnquantizedGrid
      ? serializeVoxelGrid(project.sourceUnquantizedGrid)
      : null,
  };
  return JSON.stringify(payload);
}

export function parseProjectFromJson(jsonText: string): HydratedBrickProject | null {
  if (typeof jsonText !== 'string' || jsonText.length < 10 || jsonText.length > 8_000_000) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;

  const rawGrid = deserializeVoxelGrid(obj.rawGrid);
  if (!rawGrid) return null;

  const sourceUnquantizedGrid = obj.sourceUnquantizedGrid
    ? deserializeVoxelGrid(obj.sourceUnquantizedGrid)
    : null;

  const clampNum = (val: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };

  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 120)
      : 'Kaydedilmiş 3B Brick Modeli';
  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim().slice(0, 320)
      : 'Kayıtlı Brick\'kitchen proje dosyası.';

  const style: DesignStyle =
    typeof obj.style === 'string' && VALID_STYLES.has(obj.style as DesignStyle)
      ? (obj.style as DesignStyle)
      : 'blockfig';
  const scale: ScalePreset =
    typeof obj.scale === 'string' && VALID_SCALES.has(obj.scale as ScalePreset)
      ? (obj.scale as ScalePreset)
      : 'balanced';
  const printProfile: PrintProfile =
    typeof obj.printProfile === 'string' && VALID_PROFILES.has(obj.printProfile as PrintProfile)
      ? (obj.printProfile as PrintProfile)
      : 'eco';
  const exportMode: ExportMode =
    typeof obj.exportMode === 'string' && VALID_EXPORT_MODES.has(obj.exportMode as ExportMode)
      ? (obj.exportMode as ExportMode)
      : 'modular';

  const inferredMaxDim =
    rawGrid.height <= 1
      ? Math.max(rawGrid.width, rawGrid.depth)
      : Math.max(rawGrid.width, rawGrid.height, rawGrid.depth);

  return {
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    title,
    description,
    activePresetId: typeof obj.activePresetId === 'string' ? obj.activePresetId.slice(0, 80) : null,
    promptText: typeof obj.promptText === 'string' ? obj.promptText.slice(0, 1000) : '',
    style,
    scale,
    targetStuds: Math.round(clampNum(obj.targetStuds, 8, 36, inferredMaxDim)),
    maxColors: Math.round(clampNum(obj.maxColors, 4, 12, 6)),
    hollowEnabled: typeof obj.hollowEnabled === 'boolean' ? obj.hollowEnabled : true,
    sideLocksEnabled: typeof obj.sideLocksEnabled === 'boolean' ? obj.sideLocksEnabled : true,
    printProfile,
    exportMode,
    pitchMm: clampNum(obj.pitchMm, 5, 10, 8),
    toleranceMm: clampNum(obj.toleranceMm, 0.1, 0.25, 0.15),
    bedGapMm: clampNum(obj.bedGapMm, 1, 8, 3),
    includeAutoSupports: typeof obj.includeAutoSupports === 'boolean' ? obj.includeAutoSupports : false,
    rawGrid,
    sourceUnquantizedGrid,
  };
}

export function loadAutosavedProject(): HydratedBrickProject | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return null;
    return parseProjectFromJson(raw);
  } catch {
    return null;
  }
}

export function saveAutosavedProject(jsonText: string): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(PROJECT_STORAGE_KEY, jsonText);
    return true;
  } catch {
    return false;
  }
}
