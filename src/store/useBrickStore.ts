"use client";

import { create } from "zustand";
import {
    DEFAULT_FILAMENT_PALETTE,
    STUD_GRID_LIMITS,
} from "@/constants/brickSpecs";
import { generateBOM, resolveFloatingBricks } from "@/lib/bomGenerator";
import {
    extractImagePalette,
    getRecommendedTargetWidthStuds,
    processImageToStudGrid,
} from "@/lib/imageProcessor";
import { voxelGridToBuildLayers } from "@/lib/greedyMesher";
import { extrudeGridTo3DVoxels } from "@/lib/voxelizer";
import type {
    BOMItem,
    BuildLayer,
    FilamentColor,
    PrinterConfig,
} from "@/types/brick";

interface BrickStore {
    sourceFile: File | null;
    palette: FilamentColor[];
    targetWidthStuds: number;
    depthStuds: number;
    addBaseplate: boolean;
    autoSupportFloating: boolean;
    printerConfig: PrinterConfig;
    layers: BuildLayer[];
    bom: BOMItem[];
    currentStepLayer: number;
    activeTab: "BUILDER_3D" | "PRINT_PLATES" | "BOM_LIST";
    isProcessing: boolean;
    setSourceFile: (sourceFile: File | null) => void;
    setTargetWidthStuds: (targetWidthStuds: number) => void;
    setDepthStuds: (depthStuds: number) => void;
    setAddBaseplate: (addBaseplate: boolean) => void;
    setAutoSupportFloating: (autoSupportFloating: boolean) => void;
    setPrinterTolerance: (studToleranceMm: number) => void;
    setCurrentStepLayer: (currentStepLayer: number) => void;
    setActiveTab: (
        activeTab: "BUILDER_3D" | "PRINT_PLATES" | "BOM_LIST",
    ) => void;
    runPipeline: () => Promise<void>;
}

const clamp = (value: number, minimum: number, maximum: number): number =>
    Math.min(maximum, Math.max(minimum, value));

export const useBrickStore = create<BrickStore>((set, get) => ({
    sourceFile: null,
    palette: DEFAULT_FILAMENT_PALETTE,
    targetWidthStuds: 24,
    depthStuds: 4,
    addBaseplate: true,
    autoSupportFloating: true,
    printerConfig: {
        bedWidthMm: 220,
        bedDepthMm: 220,
        studToleranceMm: 0.12,
        partSpacingMm: 2.0,
    },
    layers: [],
    bom: [],
    currentStepLayer: 0,
    activeTab: "BUILDER_3D",
    isProcessing: false,

    setSourceFile: (sourceFile) => {
        const previousWidth = get().targetWidthStuds;
        set({ sourceFile });
        if (!sourceFile) return;

        void getRecommendedTargetWidthStuds(sourceFile)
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
                console.error("Unable to determine image resolution.", error);
            });
    },
    setTargetWidthStuds: (targetWidthStuds) => {
        if (Number.isSafeInteger(targetWidthStuds) && targetWidthStuds > 0) {
            set({ targetWidthStuds });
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

        set({ isProcessing: true });
        try {
            const palette = await extractImagePalette(sourceFile);
            const baseplateColorId = palette[0].id;
            const { grid2D } = await processImageToStudGrid(
                sourceFile,
                targetWidthStuds,
                palette,
            );
            const voxelGrid = extrudeGridTo3DVoxels(
                grid2D,
                depthStuds,
                addBaseplate,
                baseplateColorId,
            );
            let layers = voxelGridToBuildLayers(voxelGrid);
            if (autoSupportFloating) {
                layers = resolveFloatingBricks(
                    layers,
                    baseplateColorId,
                );
            }
            const bom = generateBOM(layers, palette);

            set({
                layers,
                bom,
                palette,
                currentStepLayer: Math.min(
                    get().currentStepLayer,
                    Math.max(0, layers.length - 1),
                ),
                isProcessing: false,
            });
        } catch (error) {
            console.error("Brick pipeline failed.", error);
            set({ isProcessing: false });
        }
    },
}));
