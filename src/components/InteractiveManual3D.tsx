"use client";

import { memo, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
    Edges,
    Grid,
    OrbitControls,
} from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Crosshair,
    Hand,
    Rotate3d,
    RotateCcw,
    ZoomIn,
    ZoomOut,
} from "lucide-react";
import { PHYSICAL_SPECS } from "@/constants/brickSpecs";
import { getSharedBrickGeometry } from "@/lib/brickGeometryFactory";
import {
    analyzeLayerIntegrity,
    type LayerIntegrityReport,
} from "@/lib/structuralIntegrity";
import {
    LayerIntegrityBar,
    type LayerViewMode,
} from "@/components/LayerIntegrityBar";
import { useBrickStore } from "@/store/useBrickStore";
import type { BuildLayer, FilamentColor, PlacedBrick } from "@/types/brick";

interface BrickMeshProps {
    brick: PlacedBrick;
    color: string;
    highlighted: boolean;
    studToleranceMm: number;
    isNewlyPlaced: boolean;
    isGhost?: boolean;
    integrityStatus?: "SOLID" | "OVERHANG" | "FLOATING";
    showIntegrityColors?: boolean;
}

type CameraPreset = "ISO" | "TOP" | "FRONT" | "SIDE";

const EMPTY_BRICK_SET = new Set<string>();
const sharedBrickMaterials = new Map<string, THREE.MeshStandardMaterial>();

function getSharedBrickMaterial(
    colorHex: string,
    isGhost: boolean,
): THREE.MeshStandardMaterial {
    const key = `${colorHex}_${isGhost ? "ghost" : "solid"}`;
    const cached = sharedBrickMaterials.get(key);
    if (cached) return cached;

    const material = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: isGhost ? 0.8 : 0.34,
        metalness: 0.04,
        transparent: isGhost,
        opacity: isGhost ? 0.28 : 1.0,
        depthWrite: !isGhost,
    });
    sharedBrickMaterials.set(key, material);
    return material;
}

const BrickMesh = memo(function BrickMesh({
    brick,
    color,
    highlighted,
    studToleranceMm,
    isNewlyPlaced,
    isGhost = false,
    integrityStatus = "SOLID",
    showIntegrityColors = false,
}: BrickMeshProps) {
    const meshRef = useRef<THREE.Mesh>(null);
    const geometry = useMemo(
        () =>
            getSharedBrickGeometry(
                brick.widthStuds,
                brick.depthStuds,
                studToleranceMm,
            ),
        [brick.widthStuds, brick.depthStuds, studToleranceMm],
    );

    useFrame((state, delta) => {
        if (!meshRef.current || !isNewlyPlaced || isGhost) return;
        const targetY = brick.y * PHYSICAL_SPECS.BRICK_HEIGHT_MM;
        const diff = Math.abs(meshRef.current.position.y - targetY);
        if (diff < 0.02) {
            if (meshRef.current.position.y !== targetY) {
                meshRef.current.position.y = targetY;
                state.invalidate();
            }
            return;
        }
        meshRef.current.position.y = THREE.MathUtils.damp(
            meshRef.current.position.y,
            targetY,
            7,
            delta,
        );
        state.invalidate();
    });

    const meshColor = showIntegrityColors && !isGhost
        ? integrityStatus === "FLOATING"
            ? "#ef4444"
            : integrityStatus === "OVERHANG"
              ? "#f59e0b"
              : "#10b981"
        : isGhost
          ? "#94a3b8"
          : color ?? "#808080";

    const material = useMemo(
        () => getSharedBrickMaterial(meshColor, isGhost),
        [meshColor, isGhost],
    );

    return (
        <mesh
            ref={meshRef}
            geometry={geometry}
            material={material}
            position={[
                (brick.x + brick.widthStuds / 2) *
                    PHYSICAL_SPECS.STUD_PITCH_MM,
                (brick.y + (isNewlyPlaced && !isGhost ? 5 : 0)) *
                    PHYSICAL_SPECS.BRICK_HEIGHT_MM,
                (brick.z + brick.depthStuds / 2) *
                    PHYSICAL_SPECS.STUD_PITCH_MM,
            ]}
        >
            {highlighted && !isGhost && (
                <Edges color="#ffffff" threshold={15} />
            )}
            {isGhost && (
                <Edges color="#475569" threshold={20} />
            )}
        </mesh>
    );
});

export interface CameraAction {
    type:
        | "PAN_UP"
        | "PAN_DOWN"
        | "PAN_LEFT"
        | "PAN_RIGHT"
        | "ZOOM_IN"
        | "ZOOM_OUT"
        | "RESET"
        | "FOCUS_LAYER";
    nonce: number;
}

function CameraController({
    cameraPreset,
    modelRevision,
    targetY,
    cameraDistance,
    controlsRef,
    cameraAction,
}: {
    cameraPreset: CameraPreset;
    modelRevision: number;
    targetY: number;
    cameraDistance: number;
    controlsRef: React.RefObject<OrbitControlsImpl | null>;
    cameraAction: CameraAction | null;
}) {
    const prevPresetRef = useRef<CameraPreset | null>(null);
    const prevRevisionRef = useRef<number | null>(null);
    const invalidate = useThree((state) => state.invalidate);

    // Initial positioning, model change framing, and user-triggered angle preset change
    useEffect(() => {
        const controls = controlsRef.current;
        if (!controls || !controls.object) return;
        const cam = controls.object;

        if (
            prevPresetRef.current !== cameraPreset ||
            prevRevisionRef.current !== modelRevision
        ) {
            prevPresetRef.current = cameraPreset;
            prevRevisionRef.current = modelRevision;
            controls.target.set(0, targetY, 0);

            if (cameraPreset === "ISO") {
                cam.position.set(
                    cameraDistance * 0.75,
                    cameraDistance * 0.85,
                    cameraDistance * 0.95,
                );
            } else if (cameraPreset === "TOP") {
                cam.position.set(0, cameraDistance * 1.5, 0.1);
            } else if (cameraPreset === "FRONT") {
                cam.position.set(0, targetY, cameraDistance * 1.25);
            } else if (cameraPreset === "SIDE") {
                cam.position.set(cameraDistance * 1.25, targetY, 0);
            }
            controls.update();
            invalidate();
        }
    }, [cameraPreset, modelRevision, cameraDistance, targetY, controlsRef, invalidate]);

    // Handle interactive D-pad pan, zoom, layer focus, and reset
    useEffect(() => {
        const controls = controlsRef.current;
        if (!cameraAction || !controls || !controls.object) return;
        const cam = controls.object;
        const panDelta = Math.max(10, cameraDistance * 0.08);

        switch (cameraAction.type) {
            case "PAN_UP":
                controls.target.y += panDelta;
                cam.position.y += panDelta;
                break;
            case "PAN_DOWN":
                controls.target.y -= panDelta;
                cam.position.y -= panDelta;
                break;
            case "PAN_LEFT":
                controls.target.x -= panDelta;
                cam.position.x -= panDelta;
                break;
            case "PAN_RIGHT":
                controls.target.x += panDelta;
                cam.position.x += panDelta;
                break;
            case "ZOOM_IN": {
                const dir = new THREE.Vector3().subVectors(cam.position, controls.target);
                cam.position.copy(controls.target).addScaledVector(dir, 0.8);
                break;
            }
            case "ZOOM_OUT": {
                const dir = new THREE.Vector3().subVectors(cam.position, controls.target);
                cam.position.copy(controls.target).addScaledVector(dir, 1.25);
                break;
            }
            case "FOCUS_LAYER":
                controls.target.y = targetY;
                cam.position.y = targetY + cameraDistance * 0.25;
                break;
            case "RESET":
                controls.target.set(0, targetY, 0);
                cam.position.set(
                    cameraDistance * 0.75,
                    cameraDistance * 0.85,
                    cameraDistance * 0.95,
                );
                break;
        }
        controls.update();
        invalidate();
    }, [cameraAction, cameraDistance, targetY, controlsRef, invalidate]);

    return null;
}

function BuildScene({
    layers,
    palette,
    modelRevision,
    currentStepLayer,
    studToleranceMm,
    placedBrickIds,
    previewCompletedModel,
    cameraPreset,
    layerViewMode,
    showIntegrityColors,
    integrityReport,
    navigationMode,
    cameraAction,
}: {
    layers: BuildLayer[];
    palette: FilamentColor[];
    modelRevision: number;
    currentStepLayer: number;
    studToleranceMm: number;
    placedBrickIds: Set<string>;
    previewCompletedModel: boolean;
    cameraPreset: CameraPreset;
    layerViewMode: LayerViewMode;
    showIntegrityColors: boolean;
    integrityReport: LayerIntegrityReport;
    navigationMode: "ROTATE" | "PAN";
    cameraAction: CameraAction | null;
}) {
    const controlsRef = useRef<OrbitControlsImpl>(null);
    const paletteById = useMemo(
        () => new Map(palette.map((filament) => [filament.id, filament.hex])),
        [palette],
    );

    const { maxWidth, maxDepth } = useMemo(() => {
        let width = 1;
        let depth = 1;
        for (const layer of layers) {
            for (const brick of layer.bricks) {
                const brickEndX = brick.x + brick.widthStuds;
                const brickEndZ = brick.z + brick.depthStuds;
                if (brickEndX > width) width = brickEndX;
                if (brickEndZ > depth) depth = brickEndZ;
            }
        }
        return { maxWidth: width, maxDepth: depth };
    }, [layers]);

    const centerX = (maxWidth * PHYSICAL_SPECS.STUD_PITCH_MM) / 2;
    const centerZ = (maxDepth * PHYSICAL_SPECS.STUD_PITCH_MM) / 2;
    const modelSize = Math.max(maxWidth, maxDepth) * PHYSICAL_SPECS.STUD_PITCH_MM;
    const cameraDistance = Math.max(140, modelSize * 1.65);
    const targetY = Math.max(
        10,
        ((currentStepLayer + 1) * PHYSICAL_SPECS.BRICK_HEIGHT_MM) / 2,
    );

    const renderedBricks = useMemo(() => {
        if (previewCompletedModel) {
            return layers.flatMap((layer) =>
                layer.bricks.map((brick) => ({
                    brick,
                    isGhost: false,
                    highlighted: false,
                    isNewlyPlaced: false,
                    integrityStatus: "SOLID" as const,
                })),
            );
        }

        const items: {
            brick: PlacedBrick;
            isGhost: boolean;
            highlighted: boolean;
            isNewlyPlaced: boolean;
            integrityStatus: "SOLID" | "OVERHANG" | "FLOATING";
        }[] = [];

        const currentL = layers[currentStepLayer];

        // 1. Ghost lower layer if WITH_GHOST mode
        if (
            layerViewMode === "WITH_GHOST" &&
            currentStepLayer > 0 &&
            layers[currentStepLayer - 1]
        ) {
            for (const brick of layers[currentStepLayer - 1].bricks) {
                items.push({
                    brick,
                    isGhost: true,
                    highlighted: false,
                    isNewlyPlaced: false,
                    integrityStatus: "SOLID",
                });
            }
        }

        // 2. Cumulative lower layers if CUMULATIVE mode
        if (layerViewMode === "CUMULATIVE") {
            for (let i = 0; i < currentStepLayer; i += 1) {
                const layer = layers[i];
                if (!layer) continue;
                for (const brick of layer.bricks) {
                    items.push({
                        brick,
                        isGhost: false,
                        highlighted: false,
                        isNewlyPlaced: false,
                        integrityStatus: "SOLID",
                    });
                }
            }
        }

        // 3. Current active layer
        if (currentL) {
            for (const brick of currentL.bricks) {
                if (placedBrickIds.size > 0 && !placedBrickIds.has(brick.uid)) {
                    continue;
                }
                const details = integrityReport.brickDetails.get(brick.uid);
                const status = details?.isFloating
                    ? ("FLOATING" as const)
                    : details?.isOverhang
                      ? ("OVERHANG" as const)
                      : ("SOLID" as const);

                items.push({
                    brick,
                    isGhost: false,
                    highlighted: true,
                    isNewlyPlaced: true,
                    integrityStatus: status,
                });
            }
        }

        return items;
    }, [
        layers,
        previewCompletedModel,
        layerViewMode,
        currentStepLayer,
        placedBrickIds,
        integrityReport,
    ]);

    return (
        <>
            <color attach="background" args={["#edf2f7"]} />
            <hemisphereLight args={["#ffffff", "#cbd5e1", 0.78]} />
            <directionalLight
                position={[170, 260, 180]}
                intensity={1.65}
                color="#fffaf0"
                castShadow
            />
            <directionalLight
                position={[-160, 120, -130]}
                intensity={0.58}
                color="#dbeafe"
            />
            <directionalLight
                position={[0, 130, -190]}
                intensity={0.38}
                color="#ffffff"
            />

            <CameraController
                cameraPreset={cameraPreset}
                modelRevision={modelRevision}
                targetY={targetY}
                cameraDistance={cameraDistance}
                controlsRef={controlsRef}
                cameraAction={cameraAction}
            />

            <group position={[-centerX, 0, -centerZ]}>
                {renderedBricks.map((item) => (
                    <BrickMesh
                        key={`${item.brick.uid}_${item.isGhost ? "ghost" : "solid"}`}
                        brick={item.brick}
                        color={
                            paletteById.get(item.brick.colorId) ?? "#808080"
                        }
                        highlighted={item.highlighted}
                        studToleranceMm={studToleranceMm}
                        isNewlyPlaced={item.isNewlyPlaced}
                        isGhost={item.isGhost}
                        integrityStatus={item.integrityStatus}
                        showIntegrityColors={showIntegrityColors}
                    />
                ))}
            </group>

            <Grid
                args={[
                    Math.max(maxWidth, maxDepth) * PHYSICAL_SPECS.STUD_PITCH_MM,
                    Math.max(maxWidth, maxDepth) * PHYSICAL_SPECS.STUD_PITCH_MM,
                ]}
                cellSize={PHYSICAL_SPECS.STUD_PITCH_MM}
                cellThickness={0.6}
                cellColor="#94a3b8"
                sectionSize={PHYSICAL_SPECS.STUD_PITCH_MM * 4}
                sectionThickness={1.2}
                sectionColor="#64748b"
                position={[0, -0.02, 0]}
            />

            <OrbitControls
                ref={controlsRef}
                makeDefault
                target={[0, targetY, 0]}
                minDistance={6}
                maxDistance={cameraDistance * 8}
                enablePan={true}
                screenSpacePanning={true}
                panSpeed={1.5}
                mouseButtons={{
                    LEFT:
                        navigationMode === "PAN"
                            ? THREE.MOUSE.PAN
                            : THREE.MOUSE.ROTATE,
                    MIDDLE: THREE.MOUSE.DOLLY,
                    RIGHT: THREE.MOUSE.PAN,
                }}
            />
        </>
    );
}

function getModelColorSummary(layers: BuildLayer[], palette: FilamentColor[]) {
    const paletteById = new Map(
        palette.map((filament) => [filament.id, filament]),
    );
    const groups = new Map<
        string,
        { colorId: string; colorName: string; colorHex: string; count: number }
    >();

    for (const layer of layers) {
        for (const brick of layer.bricks) {
            const existing = groups.get(brick.colorId);
            if (existing) {
                existing.count += 1;
            } else {
                const filament = paletteById.get(brick.colorId);
                groups.set(brick.colorId, {
                    colorId: brick.colorId,
                    colorName: filament?.name ?? brick.colorId,
                    colorHex: filament?.hex ?? "#808080",
                    count: 1,
                });
            }
        }
    }

    return [...groups.values()].sort(
        (first, second) =>
            second.count - first.count ||
            first.colorName.localeCompare(second.colorName, "tr"),
    );
}

export function InteractiveManual3D() {
    const layers = useBrickStore((state) => state.layers);
    const palette = useBrickStore((state) => state.palette);
    const modelRevision = useBrickStore((state) => state.modelRevision);
    const currentStepLayer = useBrickStore((state) => state.currentStepLayer);
    const studToleranceMm = useBrickStore(
        (state) => state.printerConfig.studToleranceMm,
    );
    const [previewCompletedModel, setPreviewCompletedModel] = useState(false);
    const [cameraPreset, setCameraPreset] = useState<CameraPreset>("ISO");
    const [layerViewMode, setLayerViewMode] = useState<LayerViewMode>("CUMULATIVE");
    const [showIntegrityColors, setShowIntegrityColors] = useState(false);
    const [navigationMode, setNavigationMode] = useState<"ROTATE" | "PAN">("ROTATE");
    const [cameraAction, setCameraAction] = useState<CameraAction | null>(null);

    const triggerCamera = (type: CameraAction["type"]) => {
        setCameraAction((prev) => ({ type, nonce: (prev?.nonce ?? 0) + 1 }));
    };

    const [webglAvailable, setWebglAvailable] = useState<boolean | null>(null);
    const [webglContextLost, setWebglContextLost] = useState(false);
    const [rendererCanvas, setRendererCanvas] =
        useState<HTMLCanvasElement | null>(null);
    const [placedState, setPlacedState] = useState<{
        revision: number;
        byLayer: Record<number, Set<string>>;
    }>({ revision: 0, byLayer: {} });

    const placedBricksByLayer = useMemo(
        () =>
            placedState.revision === modelRevision ? placedState.byLayer : {},
        [placedState, modelRevision],
    );

    const currentLayer = layers[currentStepLayer];

    const totalBrickCount = useMemo(
        () => layers.reduce((total, layer) => total + layer.bricks.length, 0),
        [layers],
    );

    const integrityReport = useMemo(
        () =>
            analyzeLayerIntegrity(
                currentLayer,
                currentStepLayer > 0 ? layers[currentStepLayer - 1] : undefined,
            ),
        [currentLayer, layers, currentStepLayer],
    );

    const modelColorSummary = useMemo(
        () => getModelColorSummary(layers, palette),
        [layers, palette],
    );

    const placedBrickIds = useMemo(
        () => placedBricksByLayer[currentStepLayer] ?? EMPTY_BRICK_SET,
        [currentStepLayer, placedBricksByLayer],
    );

    const remainingParts = useMemo(() => {
        const paletteById = new Map(
            palette.map((filament) => [filament.id, filament]),
        );
        const parts = new Map<
            string,
            {
                partId: string;
                colorId: string;
                colorName: string;
                colorHex: string;
                count: number;
            }
        >();
        for (const brick of currentLayer?.bricks ?? []) {
            if (placedBrickIds.has(brick.uid)) continue;
            const shortSide = Math.min(brick.widthStuds, brick.depthStuds);
            const longSide = Math.max(brick.widthStuds, brick.depthStuds);
            const partId = `${shortSide}x${longSide}`;
            const key = `${partId}_${brick.colorId}`;
            const existing = parts.get(key);
            if (existing) existing.count += 1;
            else {
                const filament = paletteById.get(brick.colorId);
                parts.set(key, {
                    partId,
                    colorId: brick.colorId,
                    colorName: filament?.name ?? brick.colorId,
                    colorHex: filament?.hex ?? "#808080",
                    count: 1,
                });
            }
        }
        return [...parts.values()];
    }, [currentLayer, palette, placedBrickIds]);

    const placePart = (partId: string, colorId: string) => {
        const brick = currentLayer?.bricks.find((candidate) => {
            const shortSide = Math.min(
                candidate.widthStuds,
                candidate.depthStuds,
            );
            const longSide = Math.max(
                candidate.widthStuds,
                candidate.depthStuds,
            );
            return (
                !placedBrickIds.has(candidate.uid) &&
                `${shortSide}x${longSide}` === partId &&
                candidate.colorId === colorId
            );
        });
        if (!brick) return;
        setPlacedState((current) => {
            const base =
                current.revision === modelRevision ? current.byLayer : {};
            const nextLayerSet = new Set(
                base[currentStepLayer] ?? new Set<string>(),
            );
            nextLayerSet.add(brick.uid);
            return {
                revision: modelRevision,
                byLayer: {
                    ...base,
                    [currentStepLayer]: nextLayerSet,
                },
            };
        });
    };

    const placeAllInCurrentLayer = () => {
        if (!currentLayer) return;
        const allIds = new Set(currentLayer.bricks.map((b) => b.uid));
        setPlacedState((current) => ({
            revision: modelRevision,
            byLayer: {
                ...(current.revision === modelRevision ? current.byLayer : {}),
                [currentStepLayer]: allIds,
            },
        }));
    };

    const handleDrop = (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        const [partId, colorId] = event.dataTransfer
            .getData("text/plain")
            .split("|");
        if (partId && colorId) placePart(partId, colorId);
    };

    useEffect(() => {
        const canvas = document.createElement("canvas");
        const context =
            canvas.getContext("webgl2") ?? canvas.getContext("webgl");
        const frame = window.requestAnimationFrame(() =>
            setWebglAvailable(context !== null),
        );
        return () => window.cancelAnimationFrame(frame);
    }, []);

    useEffect(() => {
        if (!rendererCanvas) return;

        const handleContextLost = (event: Event) => {
            event.preventDefault();
            setWebglContextLost(true);
        };
        const handleContextRestored = () => setWebglContextLost(false);

        rendererCanvas.addEventListener("webglcontextlost", handleContextLost);
        rendererCanvas.addEventListener(
            "webglcontextrestored",
            handleContextRestored,
        );
        return () => {
            rendererCanvas.removeEventListener(
                "webglcontextlost",
                handleContextLost,
            );
            rendererCanvas.removeEventListener(
                "webglcontextrestored",
                handleContextRestored,
            );
        };
    }, [rendererCanvas]);

    const sceneContent =
        webglAvailable === false || webglContextLost ? (
            <div className="flex h-full min-h-0 items-center justify-center bg-slate-900 p-6 text-center">
                <div className="max-w-md rounded-2xl border border-white/10 bg-white/10 p-8 text-white">
                    <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-400 text-2xl text-slate-950">
                        3D
                    </div>
                    <h2 className="mt-4 text-xl font-bold">
                        3D görünüm başlatılamadı
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-slate-300">
                        Tarayıcınızda WebGL kapalı veya grafik belleği tükendi.
                    </p>
                </div>
            </div>
        ) : webglAvailable === null ? (
            <div className="flex h-full min-h-0 items-center justify-center bg-slate-900 text-sm text-slate-300">
                3D görünüm hazırlanıyor...
            </div>
        ) : (
            <Canvas
                frameloop="demand"
                gl={{
                    antialias: true,
                    alpha: true,
                    powerPreference: "high-performance",
                }}
                dpr={[1, 1.5]}
                camera={{
                    position: [0, 140, 420],
                    fov: 38,
                    near: 0.1,
                    far: 5000,
                }}
                className="h-full w-full"
                onCreated={({ gl }) => setRendererCanvas(gl.domElement)}
            >
                <BuildScene
                    layers={layers}
                    palette={palette}
                    modelRevision={modelRevision}
                    currentStepLayer={currentStepLayer}
                    studToleranceMm={studToleranceMm}
                    placedBrickIds={placedBrickIds}
                    previewCompletedModel={previewCompletedModel}
                    cameraPreset={cameraPreset}
                    layerViewMode={layerViewMode}
                    showIntegrityColors={showIntegrityColors}
                    integrityReport={integrityReport}
                    navigationMode={navigationMode}
                    cameraAction={cameraAction}
                />
            </Canvas>
        );

    return (
        <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <section
                className="relative flex-1 min-h-0 w-full overflow-hidden bg-slate-100"
                onDragOver={(event) => event.preventDefault()}
                onDrop={handleDrop}
            >
                {sceneContent}

            {/* Camera View Presets & Mode Toggle on Top Left */}
            <div className="absolute left-4 top-4 flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 p-1.5 shadow-md backdrop-blur z-10">
                <span className="hidden px-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:inline">
                    Açı:
                </span>
                <button
                    type="button"
                    onClick={() => setCameraPreset("ISO")}
                    className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                        cameraPreset === "ISO"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-100"
                    }`}
                    title="İzometrik 3B Çapraz Görünüm"
                >
                    🧊 3B Açılı
                </button>
                <button
                    type="button"
                    onClick={() => setCameraPreset("TOP")}
                    className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                        cameraPreset === "TOP"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-100"
                    }`}
                    title="Kuşbakışı (Kupanın iç haznesini incele)"
                >
                    ⬆️ Üst (Hazne)
                </button>
                <button
                    type="button"
                    onClick={() => setCameraPreset("FRONT")}
                    className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                        cameraPreset === "FRONT"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-100"
                    }`}
                    title="Ön Görünüm"
                >
                    👁️ Ön
                </button>
                <button
                    type="button"
                    onClick={() => setCameraPreset("SIDE")}
                    className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                        cameraPreset === "SIDE"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-100"
                    }`}
                    title="Yan Görünüm (Kulp ve derinlik)"
                >
                    ➡️ Yan (Kulp)
                </button>

                <div className="h-4 w-px bg-slate-200 mx-0.5" />

                {/* Left-Click Interaction Mode Switch (Rotate vs Pan) */}
                <div className="flex rounded-md border border-slate-200 bg-slate-100 p-0.5">
                    <button
                        type="button"
                        onClick={() => setNavigationMode("ROTATE")}
                        className={`flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold transition ${
                            navigationMode === "ROTATE"
                                ? "bg-white text-slate-900 shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                        }`}
                        title="Döndürme Modu (Sol tıkla döndür, sağ tıkla kaydır)"
                    >
                        <Rotate3d className="h-3 w-3" />
                        <span className="hidden md:inline">Döndür</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setNavigationMode("PAN")}
                        className={`flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold transition ${
                            navigationMode === "PAN"
                                ? "bg-white text-blue-700 shadow-xs font-bold"
                                : "text-slate-600 hover:text-slate-900"
                        }`}
                        title="Serbest Kaydırma Modu (Sol tıkla veya dokunarak yukarı/aşağı/sağa/sola rahatça kaydır)"
                    >
                        <Hand className="h-3 w-3" />
                        <span className="hidden md:inline">Kaydır (Pan)</span>
                    </button>
                </div>
            </div>

            {/* Floating Camera D-Pad & Zoom Controls on Bottom Left */}
            <div className="absolute left-4 bottom-4 z-10 flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white/95 p-2 shadow-lg backdrop-blur select-none">
                <div className="flex items-center justify-between pb-1 border-b border-slate-100 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    <span>Gezinti</span>
                    <span className="text-[9px] lowercase text-slate-400 font-normal">
                        {navigationMode === "PAN" ? "kaydırma" : "döndürme"}
                    </span>
                </div>
                <div className="grid grid-cols-3 gap-1 w-24 mx-auto">
                    <div />
                    <button
                        type="button"
                        onClick={() => triggerCamera("PAN_UP")}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 active:scale-95 transition"
                        title="Yukarı Kaydır (Pan Up)"
                        aria-label="Yukarı Kaydır"
                    >
                        <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <div />
                    <button
                        type="button"
                        onClick={() => triggerCamera("PAN_LEFT")}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 active:scale-95 transition"
                        title="Sola Kaydır (Pan Left)"
                        aria-label="Sola Kaydır"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => triggerCamera("RESET")}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 active:scale-95 transition"
                        title="Görünümü Sıfırla (Reset Camera)"
                        aria-label="Görünümü Sıfırla"
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => triggerCamera("PAN_RIGHT")}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 active:scale-95 transition"
                        title="Sağa Kaydır (Pan Right)"
                        aria-label="Sağa Kaydır"
                    >
                        <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <div />
                    <button
                        type="button"
                        onClick={() => triggerCamera("PAN_DOWN")}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 active:scale-95 transition"
                        title="Aşağı Kaydır (Pan Down)"
                        aria-label="Aşağı Kaydır"
                    >
                        <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <div />
                </div>
                <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-100">
                    <button
                        type="button"
                        onClick={() => triggerCamera("ZOOM_IN")}
                        className="flex-1 flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 active:scale-95 transition"
                        title="Yakınlaş (+)"
                        aria-label="Yakınlaş"
                    >
                        <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => triggerCamera("ZOOM_OUT")}
                        className="flex-1 flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 active:scale-95 transition"
                        title="Uzaklaş (-)"
                        aria-label="Uzaklaş"
                    >
                        <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                </div>
                <button
                    type="button"
                    onClick={() => triggerCamera("FOCUS_LAYER")}
                    className="flex items-center justify-center gap-1 rounded-md bg-blue-50 border border-blue-200 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100 active:scale-95 transition"
                    title="Mevcut Katman Seviyesine Odaklan"
                >
                    <Crosshair className="h-3 w-3" />
                    <span>Katmana Odaklan</span>
                </button>
            </div>

            {/* Assembly / Step Card on Top Right */}
            <div className="absolute right-4 top-4 max-h-[calc(100%-7rem)] w-80 overflow-y-auto rounded-lg bg-white/95 p-3.5 shadow-lg backdrop-blur sm:w-88">
                <div className="flex items-start justify-between gap-2">
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
                            Montaj modu
                        </p>
                        <h2 className="text-sm font-bold text-slate-900">
                            {previewCompletedModel
                                ? "Tamamlanmış Model"
                                : `Katman ${currentStepLayer + 1}`}
                        </h2>
                    </div>

                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700">
                        {previewCompletedModel
                            ? totalBrickCount
                            : (currentLayer?.bricks.filter((b) =>
                                  placedBrickIds.has(b.uid),
                              ).length ?? 0)}
                        /
                        {previewCompletedModel
                            ? totalBrickCount
                            : (currentLayer?.bricks.length ?? 0)}
                    </span>
                </div>

                <div className="mt-2.5 flex gap-2">
                    <button
                        type="button"
                        className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-bold transition ${
                            previewCompletedModel
                                ? "bg-blue-600 text-white shadow-sm"
                                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                        onClick={() =>
                            setPreviewCompletedModel(
                                (previewing) => !previewing,
                            )
                        }
                    >
                        {previewCompletedModel
                            ? "Montaj Adımlarına Dön"
                            : "Bitmiş Modeli Gör"}
                    </button>

                    {!previewCompletedModel && remainingParts.length > 0 && (
                        <button
                            type="button"
                            onClick={placeAllInCurrentLayer}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                            title="Bu katmandaki tüm parçaları yerine tak"
                        >
                            Tümünü Tak
                        </button>
                    )}
                </div>

                {!previewCompletedModel && (
                    <>
                        {currentLayer && remainingParts.length === 0 ? (
                            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
                                <strong>Katman tamamlandı!</strong>
                                <span className="mt-0.5 block text-[11px]">
                                    Sonraki adıma geçebilirsiniz.
                                </span>
                            </div>
                        ) : currentLayer?.bricks.length === 0 ? (
                            <p className="mt-2 text-xs text-slate-500">
                                Bu katmanda parça bulunmuyor.
                            </p>
                        ) : (
                            <ul className="mt-2.5 space-y-1.5">
                                {remainingParts.map((part) => (
                                    <li
                                        key={`${part.partId}_${part.colorId}`}
                                        draggable
                                        onDragStart={(event) => {
                                            event.dataTransfer.setData(
                                                "text/plain",
                                                `${part.partId}|${part.colorId}`,
                                            );
                                        }}
                                        onClick={() =>
                                            placePart(
                                                part.partId,
                                                part.colorId,
                                            )
                                        }
                                        className="group flex cursor-grab items-center justify-between rounded-md border border-slate-200 bg-slate-50 p-1.5 text-xs transition hover:border-blue-300 hover:bg-blue-50 active:cursor-grabbing"
                                    >
                                        <span className="flex items-center gap-2 text-slate-700">
                                            <span
                                                className="h-6 w-6 rounded border border-slate-300 shadow-sm"
                                                style={{
                                                    backgroundColor:
                                                        part.colorHex,
                                                }}
                                            />
                                            <span>
                                                <strong className="block text-xs text-slate-800">
                                                    {part.partId} brick
                                                </strong>
                                                <span className="text-[10px] text-slate-500">
                                                    {part.colorName}
                                                </span>
                                            </span>
                                        </span>
                                        <span className="flex items-center gap-2">
                                            <strong className="text-slate-900">
                                                ×{part.count}
                                            </strong>
                                            <span className="text-[10px] font-bold text-blue-600 opacity-0 transition group-hover:opacity-100">
                                                Tak
                                            </span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                )}

                {modelColorSummary.length > 0 && (
                    <div className="mt-3 border-t border-slate-200 pt-2.5">
                        <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Model Renkleri ({modelColorSummary.length})
                        </h3>
                        <ul className="mt-1.5 grid grid-cols-2 gap-1">
                            {modelColorSummary.map((color) => (
                                <li
                                    key={color.colorId}
                                    className="flex items-center gap-1.5 text-[11px] text-slate-600"
                                >
                                    <span
                                        className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-300"
                                        style={{
                                            backgroundColor: color.colorHex,
                                        }}
                                    />
                                    <span
                                        className="truncate"
                                        title={color.colorName}
                                    >
                                        {color.colorName}
                                    </span>
                                    <strong className="ml-auto text-slate-800">
                                        {color.count}
                                    </strong>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>

            </section>

            {/* Layer-by-Layer Visual Slider & Structural Integrity Verification Bar */}
            <LayerIntegrityBar
                layerViewMode={layerViewMode}
                setLayerViewMode={setLayerViewMode}
                showIntegrityColors={showIntegrityColors}
                setShowIntegrityColors={setShowIntegrityColors}
                onLayerChanged={() => {
                    if (previewCompletedModel) setPreviewCompletedModel(false);
                }}
            />
        </div>
    );
}
