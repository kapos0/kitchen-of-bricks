"use client";

import { create } from "zustand";
import {
    BAMBU_PLA_PALETTE,
    CLASSIC_BRICK_PALETTE,
    DEFAULT_FILAMENT_PALETTE,
    STUD_GRID_LIMITS,
    SUPPORT_COLOR_ID,
} from "@/constants/brickSpecs";
import { generateBOM, resolveFloatingBricks } from "@/lib/bomGenerator";
import {
    extractImagePalette,
    getRecommendedTargetWidthStuds,
    processImageToStudGrid,
} from "@/lib/imageProcessor";
import { SAMPLE_MODELS } from "@/lib/sampleModels";
import { voxelGridToBuildLayers } from "@/lib/greedyMesher";
import { extrudeGridTo3DVoxels } from "@/lib/voxelizer";
import type {
    BOMItem,
    BuildLayer,
    ColorCalibrationSettings,
    FilamentColor,
    PaletteType,
    PrinterConfig,
    VolumeGenerationMode,
} from "@/types/brick";

interface BrickStore {
    sourceFile: File | null;
    selectedSampleId: string | null;
    palette: FilamentColor[];
    paletteType: PaletteType;
    maxColors: number;
    volumeMode: VolumeGenerationMode;
    isHollow: boolean;
    autoRemoveBg: boolean;
    targetWidthStuds: number;
    depthStuds: number;
    addBaseplate: boolean;
    autoSupportFloating: boolean;
    printerConfig: PrinterConfig;
    calibration: ColorCalibrationSettings;
    layers: BuildLayer[];
    bom: BOMItem[];
    currentStepLayer: number;
    activeTab: "BUILDER_3D" | "PRINT_PLATES" | "BOM_LIST";
    isProcessing: boolean;
    processingError: string | null;
    modelRevision: number;

    setSourceFile: (sourceFile: File | null) => void;
    loadSampleModel: (sampleId: string) => Promise<void>;
    setVolumeMode: (volumeMode: VolumeGenerationMode) => void;
    setIsHollow: (isHollow: boolean) => void;
    setPaletteType: (paletteType: PaletteType) => void;
    setMaxColors: (maxColors: number) => void;
    setAutoRemoveBg: (autoRemoveBg: boolean) => void;
    setTargetWidthStuds: (targetWidthStuds: number) => void;
    optimizeModelDimensions: () => Promise<void>;
    setDepthStuds: (depthStuds: number) => void;
    setAddBaseplate: (addBaseplate: boolean) => void;
    setAutoSupportFloating: (autoSupportFloating: boolean) => void;
    setPrinterTolerance: (studToleranceMm: number) => void;
    setCalibration: (settings: Partial<ColorCalibrationSettings>) => void;
    setColorOverride: (originalColorId: string, targetColorId: string) => void;
    resetCalibration: () => void;
    setCurrentStepLayer: (currentStepLayer: number) => void;
    setActiveTab: (
        activeTab: "BUILDER_3D" | "PRINT_PLATES" | "BOM_LIST",
    ) => void;
    runPipeline: () => Promise<void>;
}

const clamp = (value: number, minimum: number, maximum: number): number =>
    Math.min(maximum, Math.max(minimum, value));

let latestPipelineRun = 0;

export const useBrickStore = create<BrickStore>((set, get) => ({
    sourceFile: null,
    selectedSampleId: null,
    palette: CLASSIC_BRICK_PALETTE,
    paletteType: "CLASSIC_BRICK",
    maxColors: 12,
    volumeMode: "CHARACTER_VOXEL",
    isHollow: false,
    autoRemoveBg: true,
    targetWidthStuds: 28,
    depthStuds: 16,
    addBaseplate: true,
    autoSupportFloating: false,
    printerConfig: {
        bedWidthMm: 220,
        bedDepthMm: 220,
        studToleranceMm: 0.12,
        partSpacingMm: 2.0,
    },
    calibration: {
        brightness: 0,
        contrast: 0,
        saturation: 0,
        temperature: 0,
        dithering: false,
        edgeSmoothing: true,
        colorOverrides: {},
    },
    layers: [],
    bom: [],
    currentStepLayer: 0,
    activeTab: "BUILDER_3D",
    isProcessing: false,
    processingError: null,
    modelRevision: 0,

    setSourceFile: (sourceFile) => {
        const previousWidth = get().targetWidthStuds;
        const currentMode = get().volumeMode;
        // User uploads custom image: if previous was coffee cup, default to CHARACTER_VOXEL
        const nextMode = currentMode === "CUP_REVOLVE" ? "CHARACTER_VOXEL" : currentMode;
        latestPipelineRun += 1;
        set({
            sourceFile,
            selectedSampleId: null,
            volumeMode: nextMode,
            isHollow: false,
        });
        if (!sourceFile) {
            set({
                layers: [],
                bom: [],
                palette: DEFAULT_FILAMENT_PALETTE,
                currentStepLayer: 0,
                isProcessing: false,
                processingError: null,
                modelRevision: get().modelRevision + 1,
            });
            return;
        }

        void getRecommendedTargetWidthStuds(sourceFile, get().autoRemoveBg)
            .then((recommendedWidth) => {
                const state = get();
                if (
                    state.sourceFile === sourceFile &&
                    state.targetWidthStuds === previousWidth
                ) {
                    set({ targetWidthStuds: recommendedWidth });
                }
            })
            .catch((error) => {
                console.error("Görsel çözünürlüğü tespit edilemedi.", error);
            });
    },

    loadSampleModel: async (sampleId: string) => {
        const sample = SAMPLE_MODELS.find((s) => s.id === sampleId);
        if (!sample) return;

        try {
            set({ isProcessing: true, selectedSampleId: sampleId });
            const file = await sample.createFile();
            set({
                sourceFile: file,
                volumeMode: sample.mode,
                depthStuds: sample.defaultDepth,
                targetWidthStuds: sample.defaultWidth,
                isHollow: sample.mode === "CUP_REVOLVE",
            });
        } catch (err) {
            console.error("Örnek model yüklenemedi:", err);
            set({ isProcessing: false });
        }
    },

    setVolumeMode: (volumeMode) => set({ volumeMode }),
    setIsHollow: (isHollow) => set({ isHollow }),
    setPaletteType: (paletteType) => set({ paletteType }),
    setMaxColors: (maxColors) => set({ maxColors: clamp(maxColors, 2, 32) }),
    setAutoRemoveBg: (autoRemoveBg) => set({ autoRemoveBg }),

    setTargetWidthStuds: (targetWidthStuds) => {
        if (
            Number.isSafeInteger(targetWidthStuds) &&
            targetWidthStuds > 0 &&
            targetWidthStuds <= STUD_GRID_LIMITS.MAX_WIDTH
        ) {
            set({ targetWidthStuds });
        }
    },
    optimizeModelDimensions: async () => {
        const { sourceFile, autoRemoveBg } = get();
        if (!sourceFile) {
            set({ targetWidthStuds: 28 });
            return;
        }
        try {
            const recommended = await getRecommendedTargetWidthStuds(
                sourceFile,
                autoRemoveBg,
            );
            set({ targetWidthStuds: recommended });
        } catch {
            set({ targetWidthStuds: 28 });
        }
    },
    setDepthStuds: (depthStuds) =>
        set({
            depthStuds: clamp(
                Math.round(depthStuds),
                STUD_GRID_LIMITS.MIN_DEPTH,
                STUD_GRID_LIMITS.MAX_DEPTH,
            ),
        }),
    setAddBaseplate: (addBaseplate) => set({ addBaseplate }),
    setAutoSupportFloating: (autoSupportFloating) =>
        set({ autoSupportFloating }),
    setPrinterTolerance: (studToleranceMm) =>
        set({
            printerConfig: {
                ...get().printerConfig,
                studToleranceMm: clamp(studToleranceMm, 0, 0.25),
            },
        }),
    setCalibration: (settings) =>
        set((state) => ({
            calibration: {
                ...state.calibration,
                ...settings,
            },
        })),
    setColorOverride: (originalColorId, targetColorId) =>
        set((state) => {
            const nextOverrides = { ...state.calibration.colorOverrides };
            if (originalColorId === targetColorId) {
                delete nextOverrides[originalColorId];
            } else {
                nextOverrides[originalColorId] = targetColorId;
            }
            return {
                calibration: {
                    ...state.calibration,
                    colorOverrides: nextOverrides,
                },
            };
        }),
    resetCalibration: () =>
        set({
            calibration: {
                brightness: 0,
                contrast: 0,
                saturation: 0,
                temperature: 0,
                dithering: false,
                edgeSmoothing: true,
                colorOverrides: {},
            },
        }),
    setCurrentStepLayer: (currentStepLayer) =>
        set({
            currentStepLayer: clamp(
                Math.round(currentStepLayer),
                0,
                Math.max(0, get().layers.length - 1),
            ),
        }),
    setActiveTab: (activeTab) => set({ activeTab }),

    runPipeline: async () => {
        const {
            sourceFile,
            targetWidthStuds,
            depthStuds,
            addBaseplate,
            autoSupportFloating,
            volumeMode,
            isHollow,
            paletteType,
            maxColors,
            autoRemoveBg,
            calibration,
        } = get();

        if (!sourceFile) {
            set({
                layers: [],
                bom: [],
                palette: DEFAULT_FILAMENT_PALETTE,
                currentStepLayer: 0,
            });
            return;
        }

        const runId = ++latestPipelineRun;
        set({ isProcessing: true, processingError: null });
        try {
            let activePalette: FilamentColor[];
            if (paletteType === "CLASSIC_BRICK") {
                activePalette = CLASSIC_BRICK_PALETTE;
            } else if (paletteType === "FILAMENT_PLA") {
                activePalette = BAMBU_PLA_PALETTE;
            } else {
                activePalette = await extractImagePalette(
                    sourceFile,
                    maxColors,
                    autoRemoveBg,
                    calibration,
                );
            }

            const supportColor =
                DEFAULT_FILAMENT_PALETTE.find(
                    (color) => color.id === SUPPORT_COLOR_ID,
                ) ?? activePalette[0];

            const palette = activePalette.some(
                (color) => color.id === supportColor.id,
            )
                ? [...activePalette]
                : [...activePalette, supportColor];

            // Ensure any color target in colorOverrides exists in palette for 3D/BOM rendering
            const allKnownColors = [
                ...DEFAULT_FILAMENT_PALETTE,
                ...CLASSIC_BRICK_PALETTE,
                ...BAMBU_PLA_PALETTE,
                ...activePalette,
            ];
            for (const targetId of Object.values(calibration.colorOverrides)) {
                if (!palette.some((p) => p.id === targetId)) {
                    const found = allKnownColors.find((c) => c.id === targetId);
                    if (found) {
                        palette.push(found);
                    }
                }
            }

            if (runId !== latestPipelineRun) return;

            const baseplateColorId = palette[0].id;
            const { grid2D } = await processImageToStudGrid(
                sourceFile,
                targetWidthStuds,
                palette,
                128,
                autoRemoveBg,
                calibration,
            );
            if (runId !== latestPipelineRun) return;

            const voxelGrid = extrudeGridTo3DVoxels(
                grid2D,
                depthStuds,
                addBaseplate,
                baseplateColorId,
                {
                    mode: volumeMode,
                    isHollow,
                    wallThicknessStuds: 1,
                },
            );

            let layers = voxelGridToBuildLayers(voxelGrid);
            if (autoSupportFloating) {
                layers = resolveFloatingBricks(layers, supportColor.id);
            }
            const bom = generateBOM(layers, palette);
            if (runId !== latestPipelineRun) return;

            set({
                layers,
                bom,
                palette,
                currentStepLayer: Math.min(
                    get().currentStepLayer,
                    Math.max(0, layers.length - 1),
                ),
                isProcessing: false,
                processingError: null,
                modelRevision: get().modelRevision + 1,
            });
        } catch (error) {
            console.error("Brick pipeline failed.", error);
            if (runId !== latestPipelineRun) return;
            set({
                layers: [],
                bom: [],
                palette: DEFAULT_FILAMENT_PALETTE,
                currentStepLayer: 0,
                isProcessing: false,
                processingError:
                    error instanceof Error
                        ? error.message
                        : "Model oluşturulurken bilinmeyen bir hata oluştu.",
                modelRevision: get().modelRevision + 1,
            });
        }
    },
}));
