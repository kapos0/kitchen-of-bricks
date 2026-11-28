"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls, STLLoader } from "three-stdlib";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
    analyzeStlGeometry,
    type PrinterBedPreset,
    type StlMetrics,
} from "@/lib/stlAnalyzer";

export interface LoadedStlModel {
    id: string;
    name: string;
    fileSizeBytes: number;
    buffer: ArrayBuffer;
    colorHex: string;
    visible: boolean;
}

export type CameraPresetView = "iso" | "top" | "front" | "side" | "fit";

export interface CameraCommand {
    view: CameraPresetView;
    nonce: number;
}

interface StlPrinterViewportProps {
    models: LoadedStlModel[];
    bed: PrinterBedPreset;
    layerHeightMm: number;
    zUpImport: boolean;
    centerOnBed: boolean;
    showWireframe: boolean;
    showBuildVolume: boolean;
    slicePercent: number; // 0..100 (100 = full model, no clipping)
    cameraCommand: CameraCommand;
    onMetricsChange: (
        aggregate: StlMetrics | null,
        maxHeightMm: number,
        perModel: Record<string, StlMetrics>,
    ) => void;
    onParseError: (message: string | null) => void;
}

function createPeiPlateTexture(bed: PrinterBedPreset): THREE.CanvasTexture {
    const size = 1024;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");

    if (ctx) {
        // Dark powder-coated PEI spring steel base
        ctx.fillStyle = "#1c222d";
        ctx.fillRect(0, 0, size, size);

        // Subtle deterministic PEI textured speckle grain
        let seed = 4219;
        const nextRand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 0xffffffff;
        };
        for (let i = 0; i < 6500; i++) {
            const x = nextRand() * size;
            const y = nextRand() * size;
            const alpha = 0.03 + nextRand() * 0.05;
            ctx.fillStyle =
                nextRand() > 0.5
                    ? `rgba(255,255,255,${alpha})`
                    : `rgba(0,0,0,${alpha * 1.4})`;
            ctx.fillRect(x, y, 2, 2);
        }

        const pxPerMmX = size / bed.widthMm;
        const pxPerMmZ = size / bed.depthMm;

        // 10mm minor grid lines
        ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let xMm = 10; xMm < bed.widthMm; xMm += 10) {
            const px = Math.round(xMm * pxPerMmX) + 0.5;
            ctx.moveTo(px, 0);
            ctx.lineTo(px, size);
        }
        for (let zMm = 10; zMm < bed.depthMm; zMm += 10) {
            const py = Math.round(zMm * pxPerMmZ) + 0.5;
            ctx.moveTo(0, py);
            ctx.lineTo(size, py);
        }
        ctx.stroke();

        // 50mm major grid lines
        ctx.strokeStyle = "rgba(203, 213, 225, 0.30)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let xMm = 50; xMm < bed.widthMm; xMm += 50) {
            const px = Math.round(xMm * pxPerMmX) + 0.5;
            ctx.moveTo(px, 0);
            ctx.lineTo(px, size);
        }
        for (let zMm = 50; zMm < bed.depthMm; zMm += 50) {
            const py = Math.round(zMm * pxPerMmZ) + 0.5;
            ctx.moveTo(0, py);
            ctx.lineTo(size, py);
        }
        ctx.stroke();

        // Center crosshair
        ctx.strokeStyle = "rgba(251, 191, 36, 0.48)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(size / 2 - 22, size / 2);
        ctx.lineTo(size / 2 + 22, size / 2);
        ctx.moveTo(size / 2, size / 2 - 22);
        ctx.lineTo(size / 2, size / 2 + 22);
        ctx.stroke();

        // Outer printable boundary line
        ctx.strokeStyle = "rgba(248, 250, 252, 0.42)";
        ctx.lineWidth = 4;
        ctx.strokeRect(4, 4, size - 8, size - 8);

        // Front purge/prime strip (slicer realism)
        ctx.strokeStyle = "rgba(245, 158, 11, 0.72)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(size * 0.14, size - 22);
        ctx.lineTo(size * 0.52, size - 22);
        ctx.stroke();

        // Printed PEI plate markings along front margin
        ctx.fillStyle = "rgba(226, 232, 240, 0.62)";
        ctx.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        ctx.fillText("PEI TEXTURED PLATE", 28, size - 40);

        ctx.textAlign = "right";
        ctx.fillStyle = "rgba(251, 191, 36, 0.78)";
        ctx.fillText(
            `${bed.widthMm} × ${bed.depthMm} × ${bed.heightMm} mm`,
            size - 28,
            size - 40,
        );

        // Subtle origin marker at front-left
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(148, 163, 184, 0.65)";
        ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.fillText("0,0", 18, size - 72);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
}

function disposeObjectTree(root: THREE.Object3D): void {
    root.traverse((obj) => {
        if (
            obj instanceof THREE.Mesh ||
            obj instanceof THREE.Line ||
            obj instanceof THREE.LineSegments
        ) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material)
                ? obj.material
                : [obj.material];
            for (const mat of mats) {
                if (!mat) continue;
                const stdMat = mat as THREE.MeshStandardMaterial;
                if (stdMat.map) stdMat.map.dispose();
                mat.dispose();
            }
        }
    });
}

function buildPrinterBedGroup(
    bed: PrinterBedPreset,
    maxAnisotropy: number,
    showBuildVolume: boolean,
    overflowWarning: boolean,
): THREE.Group {
    const group = new THREE.Group();
    group.name = "printer-bed-assembly";

    const w = bed.widthMm;
    const d = bed.depthMm;
    const h = bed.heightMm;

    // 1. PEI textured spring-steel build plate surface (top flush at y = 0)
    const peiTexture = createPeiPlateTexture(bed);
    peiTexture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));

    const peiThickness = 1.6;
    const peiGeo = new THREE.BoxGeometry(w, peiThickness, d);
    const sideMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.45,
        metalness: 0.65,
    });
    const topMat = new THREE.MeshStandardMaterial({
        map: peiTexture,
        roughness: 0.64,
        metalness: 0.14,
    });
    const peiMesh = new THREE.Mesh(peiGeo, [
        sideMat,
        sideMat,
        topMat,
        sideMat,
        sideMat,
        sideMat,
    ]);
    peiMesh.position.y = -peiThickness / 2;
    peiMesh.receiveShadow = true;
    group.add(peiMesh);

    // 2. Anodized heated aluminum bed frame beneath PEI plate
    const frameThickness = 5.0;
    const frameOverhang = 10;
    const frameGeo = new THREE.BoxGeometry(
        w + frameOverhang * 2,
        frameThickness,
        d + frameOverhang * 2,
    );
    const frameMat = new THREE.MeshStandardMaterial({
        color: 0x151a23,
        roughness: 0.42,
        metalness: 0.72,
    });
    const frameMesh = new THREE.Mesh(frameGeo, frameMat);
    frameMesh.position.y = -peiThickness - frameThickness / 2;
    frameMesh.receiveShadow = true;
    group.add(frameMesh);

    // 3. Front PEI magnetic grab lip tab
    const tabGeo = new THREE.BoxGeometry(Math.min(72, w * 0.28), 1.6, 12);
    const tabMat = new THREE.MeshStandardMaterial({
        color: 0x2a3342,
        roughness: 0.5,
        metalness: 0.55,
    });
    const tabMesh = new THREE.Mesh(tabGeo, tabMat);
    tabMesh.position.set(0, -peiThickness / 2, d / 2 + 6);
    group.add(tabMesh);

    // Subtle front status strip (amber when ready, coral red if out of bounds)
    const ledGeo = new THREE.BoxGeometry(Math.min(54, w * 0.22), 1.2, 1.4);
    const ledMat = new THREE.MeshStandardMaterial({
        color: overflowWarning ? 0xef4444 : 0xf59e0b,
        emissive: overflowWarning ? 0xef4444 : 0xf59e0b,
        emissiveIntensity: 0.75,
        roughness: 0.25,
        metalness: 0.1,
    });
    const ledMesh = new THREE.Mesh(ledGeo, ledMat);
    ledMesh.position.set(
        0,
        -peiThickness - frameThickness / 2,
        d / 2 + frameOverhang + 0.5,
    );
    group.add(ledMesh);

    // 4. Four machined corner leveling standoffs beneath heated bed
    const footGeo = new THREE.CylinderGeometry(5.5, 6.5, 9, 20);
    const footMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.32,
        metalness: 0.85,
    });
    const footOffsetX = w / 2 - 12;
    const footOffsetZ = d / 2 - 12;
    const footY = -peiThickness - frameThickness - 4.5;
    for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
            const foot = new THREE.Mesh(footGeo, footMat);
            foot.position.set(sx * footOffsetX, footY, sz * footOffsetZ);
            group.add(foot);
        }
    }

    // 5. Origin XYZ axis indicator arrows at front-left corner (-w/2, 0.3, +d/2)
    const origin = new THREE.Vector3(-w / 2 - 4, 0.6, d / 2 + 4);
    const axisLen = Math.min(34, w * 0.15);
    const makeAxis = (
        dir: THREE.Vector3,
        colorHex: number,
    ): THREE.Group => {
        const axisGroup = new THREE.Group();
        const shaftGeo = new THREE.CylinderGeometry(0.9, 0.9, axisLen, 10);
        const coneGeo = new THREE.ConeGeometry(2.3, 6.5, 12);
        const mat = new THREE.MeshStandardMaterial({
            color: colorHex,
            roughness: 0.35,
            metalness: 0.2,
        });
        const shaft = new THREE.Mesh(shaftGeo, mat);
        shaft.position.y = axisLen / 2;
        const cone = new THREE.Mesh(coneGeo, mat);
        cone.position.y = axisLen + 3.2;
        axisGroup.add(shaft, cone);

        const q = new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            dir.clone().normalize(),
        );
        axisGroup.quaternion.copy(q);
        axisGroup.position.copy(origin);
        return axisGroup;
    };
    group.add(
        makeAxis(new THREE.Vector3(1, 0, 0), 0xef4444), // X
        makeAxis(new THREE.Vector3(0, 0, -1), 0x22c55e), // Y (bed depth)
        makeAxis(new THREE.Vector3(0, 1, 0), 0x3b82f6), // Z (print height)
    );

    // 6. Subtle printable build-volume wireframe enclosure
    if (showBuildVolume) {
        const volGeo = new THREE.BoxGeometry(w, h, d);
        const edgesGeo = new THREE.EdgesGeometry(volGeo);
        volGeo.dispose();
        const edgesMat = new THREE.LineBasicMaterial({
            color: overflowWarning ? 0xef4444 : 0x64748b,
            transparent: true,
            opacity: overflowWarning ? 0.65 : 0.26,
        });
        const cage = new THREE.LineSegments(edgesGeo, edgesMat);
        cage.position.y = h / 2;
        group.add(cage);
    }

    return group;
}

export function StlPrinterViewport({
    models,
    bed,
    layerHeightMm,
    zUpImport,
    centerOnBed,
    showWireframe,
    showBuildVolume,
    slicePercent,
    cameraCommand,
    onMetricsChange,
    onParseError,
}: StlPrinterViewportProps) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglUnavailable, setWebglUnavailable] = useState(false);

    // Persistent scene handles across prop updates
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const bedGroupRef = useRef<THREE.Group | null>(null);
    const modelGroupRef = useRef<THREE.Group | null>(null);
    const sliceIndicatorRef = useRef<THREE.Group | null>(null);
    const clipPlaneRef = useRef<THREE.Plane>(
        new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000),
    );
    const parsedGeometryCacheRef = useRef<Map<string, THREE.BufferGeometry>>(
        new Map(),
    );
    const isSoftwareGlRef = useRef<boolean>(false);
    const maxModelHeightRef = useRef<number>(0);
    const modelBoundsRef = useRef<THREE.Box3 | null>(null);
    const requestRenderRef = useRef<() => void>(() => {});
    const targetCamPosRef = useRef<THREE.Vector3 | null>(null);
    const targetControlsTargetRef = useRef<THREE.Vector3 | null>(null);
    const onMetricsChangeRef = useRef(onMetricsChange);
    const onParseErrorRef = useRef(onParseError);

    useEffect(() => {
        onMetricsChangeRef.current = onMetricsChange;
        onParseErrorRef.current = onParseError;
    }, [onMetricsChange, onParseError]);

    // 1. Initialize WebGLRenderer, Scene, Lights, RoomEnvironment, OrbitControls ONCE
    useEffect(() => {
        const container = mountRef.current;
        if (!container) return;

        let renderer: THREE.WebGLRenderer;
        try {
            // Probe software WebGL first
            const probeCanvas = document.createElement("canvas");
            const probeGl =
                probeCanvas.getContext("webgl2") ||
                probeCanvas.getContext("webgl");
            if (!probeGl) {
                window.requestAnimationFrame(() => setWebglUnavailable(true));
                return;
            }
            const debugInfo = probeGl.getExtension("WEBGL_debug_renderer_info");
            const unmaskedRenderer = debugInfo
                ? String(
                      probeGl.getParameter(
                          debugInfo.UNMASKED_RENDERER_WEBGL,
                      ) || "",
                  )
                : "";
            const rendererInfo = `${String(probeGl.getParameter(probeGl.RENDERER) || "")} ${unmaskedRenderer}`;
            const isSoftwareGl =
                /SwiftShader|llvmpipe|Software|Mesa OffScreen|ANGLE.*SwiftShader/i.test(
                    rendererInfo,
                );
            isSoftwareGlRef.current = isSoftwareGl;

            renderer = new THREE.WebGLRenderer({
                antialias: !isSoftwareGl,
                powerPreference: "high-performance",
                alpha: false,
            });
            renderer.setPixelRatio(
                isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
            );
            renderer.setSize(
                Math.max(1, container.clientWidth),
                Math.max(1, container.clientHeight),
            );
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.05;
            renderer.outputColorSpace = THREE.SRGBColorSpace;
            renderer.localClippingEnabled = true;

            if (!isSoftwareGl) {
                renderer.shadowMap.enabled = true;
                renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            }
        } catch {
            window.requestAnimationFrame(() => setWebglUnavailable(true));
            return;
        }

        container.innerHTML = "";
        container.appendChild(renderer.domElement);
        renderer.domElement.style.display = "block";
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x11151d);
        scene.fog = new THREE.Fog(0x11151d, 780, 1750);

        const aspect =
            Math.max(1, container.clientWidth) /
            Math.max(1, container.clientHeight);
        const camera = new THREE.PerspectiveCamera(40, aspect, 1, 3000);
        camera.position.set(290, 250, 305);

        // Neutral PBR studio reflections via RoomEnvironment
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envRT.texture;
        pmrem.dispose();

        // Three-point studio lighting calibrated for crisp filament shading
        const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.58);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xfff6e8, 1.38);
        keyLight.position.set(230, 340, 210);
        if (!isSoftwareGlRef.current) {
            keyLight.castShadow = true;
            keyLight.shadow.mapSize.set(2048, 2048);
            keyLight.shadow.camera.near = 40;
            keyLight.shadow.camera.far = 950;
            const d = 220;
            keyLight.shadow.camera.left = -d;
            keyLight.shadow.camera.right = d;
            keyLight.shadow.camera.top = d;
            keyLight.shadow.camera.bottom = -d;
            keyLight.shadow.bias = -0.0004;
        }
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
        rimLight.position.set(-240, 165, -210);
        scene.add(rimLight);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = !isSoftwareGlRef.current;
        controls.dampingFactor = 0.08;
        controls.maxPolarAngle = Math.PI * 0.485;
        controls.minDistance = 28;
        controls.maxDistance = 980;
        controls.target.set(0, 20, 0);
        controls.update();

        const modelGroup = new THREE.Group();
        modelGroup.name = "stl-models-root";
        scene.add(modelGroup);

        const sliceIndicator = new THREE.Group();
        sliceIndicator.name = "slice-plane-indicator";
        sliceIndicator.visible = false;
        scene.add(sliceIndicator);

        sceneRef.current = scene;
        cameraRef.current = camera;
        rendererRef.current = renderer;
        controlsRef.current = controls;
        modelGroupRef.current = modelGroup;
        sliceIndicatorRef.current = sliceIndicator;

        // On-demand render scheduler (0% idle CPU, instant software-GL frames)
        let rafId: number | null = null;
        let isDisposed = false;

        const renderFrame = () => {
            rafId = null;
            if (isDisposed) return;

            let needsAnotherFrame = false;

            // Smooth camera preset interpolation (instant on software GL)
            if (targetCamPosRef.current && targetControlsTargetRef.current) {
                if (isSoftwareGlRef.current) {
                    camera.position.copy(targetCamPosRef.current);
                    controls.target.copy(targetControlsTargetRef.current);
                    targetCamPosRef.current = null;
                    targetControlsTargetRef.current = null;
                } else {
                    camera.position.lerp(targetCamPosRef.current, 0.16);
                    controls.target.lerp(targetControlsTargetRef.current, 0.16);
                    if (
                        camera.position.distanceTo(targetCamPosRef.current) <
                            0.5 &&
                        controls.target.distanceTo(
                            targetControlsTargetRef.current,
                        ) < 0.5
                    ) {
                        camera.position.copy(targetCamPosRef.current);
                        controls.target.copy(targetControlsTargetRef.current);
                        targetCamPosRef.current = null;
                        targetControlsTargetRef.current = null;
                    } else {
                        needsAnotherFrame = true;
                    }
                }
            }

            const prevCamX = camera.position.x;
            const prevCamY = camera.position.y;
            const prevCamZ = camera.position.z;
            controls.update();

            if (!isSoftwareGlRef.current && controls.enableDamping) {
                const dx = camera.position.x - prevCamX;
                const dy = camera.position.y - prevCamY;
                const dz = camera.position.z - prevCamZ;
                if (dx * dx + dy * dy + dz * dz > 1e-4) {
                    needsAnotherFrame = true;
                }
            }

            renderer.render(scene, camera);

            if (needsAnotherFrame && !isDisposed) {
                rafId = window.requestAnimationFrame(renderFrame);
            }
        };

        const requestRender = () => {
            if (isDisposed) return;
            if (rafId === null) {
                rafId = window.requestAnimationFrame(renderFrame);
            }
        };
        requestRenderRef.current = requestRender;

        const onControlsChange = () => {
            requestRender();
        };
        const onControlsStart = () => {
            // Cancel preset lerp if user starts orbiting manually
            targetCamPosRef.current = null;
            targetControlsTargetRef.current = null;
        };
        controls.addEventListener("change", onControlsChange);
        controls.addEventListener("start", onControlsStart);

        // ResizeObserver for crisp container fitting
        const resizeObserver = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry || isDisposed) return;
            const width = Math.max(1, Math.floor(entry.contentRect.width));
            const height = Math.max(1, Math.floor(entry.contentRect.height));
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            renderer.setSize(width, height, false);
            requestRender();
        });
        resizeObserver.observe(container);

        // WebGL context loss / restoration safety
        const canvas = renderer.domElement;
        const onContextLost = (event: Event) => {
            event.preventDefault();
            if (rafId !== null) {
                window.cancelAnimationFrame(rafId);
                rafId = null;
            }
        };
        const onContextRestored = () => {
            requestRender();
        };
        canvas.addEventListener("webglcontextlost", onContextLost);
        canvas.addEventListener("webglcontextrestored", onContextRestored);

        requestRender();

        const cachedMap = parsedGeometryCacheRef.current;

        return () => {
            isDisposed = true;
            if (rafId !== null) window.cancelAnimationFrame(rafId);
            resizeObserver.disconnect();
            controls.removeEventListener("change", onControlsChange);
            controls.removeEventListener("start", onControlsStart);
            canvas.removeEventListener("webglcontextlost", onContextLost);
            canvas.removeEventListener("webglcontextrestored", onContextRestored);
            controls.dispose();

            if (bedGroupRef.current) {
                scene.remove(bedGroupRef.current);
                disposeObjectTree(bedGroupRef.current);
                bedGroupRef.current = null;
            }
            if (modelGroupRef.current) {
                scene.remove(modelGroupRef.current);
                disposeObjectTree(modelGroupRef.current);
                modelGroupRef.current = null;
            }
            if (sliceIndicatorRef.current) {
                scene.remove(sliceIndicatorRef.current);
                disposeObjectTree(sliceIndicatorRef.current);
                sliceIndicatorRef.current = null;
            }
            cachedMap.forEach((geo) => geo.dispose());
            cachedMap.clear();

            envRT.dispose();
            renderer.dispose();
            sceneRef.current = null;
            cameraRef.current = null;
            rendererRef.current = null;
            controlsRef.current = null;
        };
    }, []);

    // 2. Rebuild / update STL meshes, bed placement, slicing plane, and metrics
    useEffect(() => {
        const scene = sceneRef.current;
        const renderer = rendererRef.current;
        const modelGroup = modelGroupRef.current;
        const sliceIndicator = sliceIndicatorRef.current;
        if (!scene || !renderer || !modelGroup || !sliceIndicator) return;

        const loader = new STLLoader();
        const cache = parsedGeometryCacheRef.current;

        // Clean up cache entries for removed models
        const activeIds = new Set(models.map((m) => m.id));
        for (const [id, geo] of cache.entries()) {
            if (!activeIds.has(id)) {
                geo.dispose();
                cache.delete(id);
            }
        }

        // Clear existing meshes from modelGroup
        while (modelGroup.children.length > 0) {
            const child = modelGroup.children[0];
            modelGroup.remove(child);
            disposeObjectTree(child);
        }

        let parseErrorMessage: string | null = null;
        const transformedGeos: {
            model: LoadedStlModel;
            geometry: THREE.BufferGeometry;
            size: THREE.Vector3;
            center: THREE.Vector3;
            box: THREE.Box3;
        }[] = [];

        for (const model of models) {
            let baseGeo = cache.get(model.id);
            if (!baseGeo) {
                try {
                    baseGeo = loader.parse(model.buffer);
                    if (
                        !baseGeo.attributes.position ||
                        baseGeo.attributes.position.count === 0
                    ) {
                        baseGeo.dispose();
                        throw new Error("STL dosyasında üçgen geometri bulunamadı.");
                    }
                    cache.set(model.id, baseGeo);
                } catch (err) {
                    parseErrorMessage =
                        err instanceof Error
                            ? `"${model.name}" okunamadı: ${err.message}`
                            : `"${model.name}" geçerli bir STL dosyası değil.`;
                    continue;
                }
            }

            const geo = baseGeo.clone();
            if (zUpImport) {
                // Convert standard Z-up slicer STL to Three.js Y-up build plate
                geo.rotateX(-Math.PI / 2);
            }
            geo.computeBoundingBox();
            geo.computeVertexNormals();

            const box = geo.boundingBox ?? new THREE.Box3();
            const size = new THREE.Vector3();
            const center = new THREE.Vector3();
            box.getSize(size);
            box.getCenter(center);

            // Always snap bottom flush to PEI plate (y = 0)
            geo.translate(0, -box.min.y, 0);
            geo.computeBoundingBox();

            transformedGeos.push({
                model,
                geometry: geo,
                size,
                center,
                box: geo.boundingBox ?? new THREE.Box3(),
            });
        }

        onParseErrorRef.current(parseErrorMessage);

        // Arrange visible models on the build plate
        const visibleItems = transformedGeos.filter((item) => item.model.visible);
        const spacingMm = 12;

        if (centerOnBed) {
            if (visibleItems.length === 1) {
                const item = visibleItems[0];
                const b = item.box;
                const cx = (b.min.x + b.max.x) / 2;
                const cz = (b.min.z + b.max.z) / 2;
                item.geometry.translate(-cx, 0, -cz);
                item.geometry.computeBoundingBox();
            } else if (visibleItems.length > 1) {
                // Neat shelf row packing centered on the build plate
                let cursorX = 0;
                let cursorZ = 0;
                let rowDepth = 0;
                const maxRowWidth = Math.max(bed.widthMm - 16, 120);
                const placedOffsets: { x: number; z: number }[] = [];

                for (const item of visibleItems) {
                    if (
                        cursorX > 0 &&
                        cursorX + item.size.x > maxRowWidth
                    ) {
                        cursorX = 0;
                        cursorZ += rowDepth + spacingMm;
                        rowDepth = 0;
                    }
                    placedOffsets.push({
                        x: cursorX + item.size.x / 2,
                        z: cursorZ + item.size.z / 2,
                    });
                    cursorX += item.size.x + spacingMm;
                    rowDepth = Math.max(rowDepth, item.size.z);
                }

                // Shift the whole packed group to bed center (0, 0)
                let minX = Infinity;
                let maxX = -Infinity;
                let minZ = Infinity;
                let maxZ = -Infinity;
                visibleItems.forEach((item, idx) => {
                    const off = placedOffsets[idx];
                    minX = Math.min(minX, off.x - item.size.x / 2);
                    maxX = Math.max(maxX, off.x + item.size.x / 2);
                    minZ = Math.min(minZ, off.z - item.size.z / 2);
                    maxZ = Math.max(maxZ, off.z + item.size.z / 2);
                });
                const groupCx = (minX + maxX) / 2;
                const groupCz = (minZ + maxZ) / 2;

                visibleItems.forEach((item, idx) => {
                    const b = item.box;
                    const cx = (b.min.x + b.max.x) / 2;
                    const cz = (b.min.z + b.max.z) / 2;
                    const off = placedOffsets[idx];
                    item.geometry.translate(
                        off.x - groupCx - cx,
                        0,
                        off.z - groupCz - cz,
                    );
                    item.geometry.computeBoundingBox();
                });
            }
        } else {
            // Keep original slicer coordinates (if strictly positive [0..W], map origin to bed front-left)
            for (const item of visibleItems) {
                const b = item.box;
                if (b.min.x >= -0.5 && b.min.z >= -0.5) {
                    item.geometry.translate(-bed.widthMm / 2, 0, -bed.depthMm / 2);
                    item.geometry.computeBoundingBox();
                }
            }
        }

        // Compute per-model & combined metrics
        const perModelMetrics: Record<string, StlMetrics> = {};
        let totalPositionLength = 0;
        for (const item of transformedGeos) {
            const posAttr = item.geometry.attributes.position;
            const posArr = posAttr.array as Float32Array;
            perModelMetrics[item.model.id] = analyzeStlGeometry(
                posArr,
                bed,
                layerHeightMm,
            );
            if (item.model.visible) {
                totalPositionLength += posArr.length;
            }
        }

        let aggregateMetrics: StlMetrics | null = null;
        let maxModelHeight = 0;
        const aggregateBox = new THREE.Box3();

        if (visibleItems.length > 0 && totalPositionLength > 0) {
            const combined = new Float32Array(totalPositionLength);
            let offset = 0;
            for (const item of visibleItems) {
                const arr = item.geometry.attributes.position
                    .array as Float32Array;
                combined.set(arr, offset);
                offset += arr.length;
                if (item.geometry.boundingBox) {
                    aggregateBox.union(item.geometry.boundingBox);
                }
            }
            aggregateMetrics = analyzeStlGeometry(combined, bed, layerHeightMm);
            maxModelHeight = aggregateMetrics.heightMm;
            modelBoundsRef.current = aggregateBox;
        } else {
            modelBoundsRef.current = null;
        }
        maxModelHeightRef.current = maxModelHeight;

        const isSlicing = slicePercent < 100 && maxModelHeight > 0.05;
        const activeSliceY = isSlicing
            ? Math.max(
                  layerHeightMm,
                  (slicePercent / 100) * maxModelHeight,
              )
            : maxModelHeight + 100;
        clipPlaneRef.current.constant = activeSliceY;

        // Add visible model meshes to scene
        for (const item of visibleItems) {
            const meshGroup = new THREE.Group();
            const material = new THREE.MeshStandardMaterial({
                color: new THREE.Color(item.model.colorHex),
                roughness: 0.42,
                metalness: 0.04,
                envMapIntensity: 0.55,
                side: isSlicing ? THREE.DoubleSide : THREE.FrontSide,
                clippingPlanes: isSlicing ? [clipPlaneRef.current] : [],
                clipShadows: true,
            });
            const mesh = new THREE.Mesh(item.geometry, material);
            if (!isSoftwareGlRef.current) {
                mesh.castShadow = true;
                mesh.receiveShadow = true;
            }
            meshGroup.add(mesh);

            if (showWireframe) {
                const wireMat = new THREE.MeshBasicMaterial({
                    color: 0xf8fafc,
                    wireframe: true,
                    transparent: true,
                    opacity: 0.24,
                    clippingPlanes: isSlicing ? [clipPlaneRef.current] : [],
                });
                const wireMesh = new THREE.Mesh(item.geometry, wireMat);
                meshGroup.add(wireMesh);
            }

            modelGroup.add(meshGroup);
        }

        // Dispose geometries of hidden models that weren't attached to scene
        for (const item of transformedGeos) {
            if (!item.model.visible) {
                item.geometry.dispose();
            }
        }

        // Update slice indicator ring + hotend nozzle preview
        while (sliceIndicator.children.length > 0) {
            const child = sliceIndicator.children[0];
            sliceIndicator.remove(child);
            disposeObjectTree(child);
        }

        if (isSlicing && !aggregateBox.isEmpty()) {
            const pad = 10;
            const ringW = Math.max(24, aggregateBox.max.x - aggregateBox.min.x + pad * 2);
            const ringD = Math.max(24, aggregateBox.max.z - aggregateBox.min.z + pad * 2);
            const cx = (aggregateBox.min.x + aggregateBox.max.x) / 2;
            const cz = (aggregateBox.min.z + aggregateBox.max.z) / 2;

            const planeGeo = new THREE.PlaneGeometry(ringW, ringD);
            planeGeo.rotateX(-Math.PI / 2);
            const planeMat = new THREE.MeshBasicMaterial({
                color: 0xf59e0b,
                transparent: true,
                opacity: 0.1,
                side: THREE.DoubleSide,
                depthWrite: false,
            });
            const planeMesh = new THREE.Mesh(planeGeo, planeMat);
            planeMesh.position.set(cx, activeSliceY, cz);

            const borderGeo = new THREE.EdgesGeometry(
                new THREE.BoxGeometry(ringW, 0.2, ringD),
            );
            const borderMat = new THREE.LineBasicMaterial({
                color: 0xf59e0b,
                transparent: true,
                opacity: 0.85,
            });
            const borderLines = new THREE.LineSegments(borderGeo, borderMat);
            borderLines.position.set(cx, activeSliceY, cz);

            // Sleek compact brass nozzle pointer placed cleanly outside model corner
            const nozzleGroup = new THREE.Group();
            const tipGeo = new THREE.ConeGeometry(1.6, 4.2, 16);
            tipGeo.rotateX(Math.PI);
            const brassMat = new THREE.MeshStandardMaterial({
                color: 0xf59e0b,
                roughness: 0.28,
                metalness: 0.78,
            });
            const tipMesh = new THREE.Mesh(tipGeo, brassMat);
            tipMesh.position.y = 2.1;

            const collarGeo = new THREE.CylinderGeometry(2.2, 2.2, 2.4, 6);
            const collarMesh = new THREE.Mesh(collarGeo, brassMat);
            collarMesh.position.y = 5.4;

            const guideGeo = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(0, 6.6, 0),
                new THREE.Vector3(0, 22, 0),
            ]);
            const guideMat = new THREE.LineBasicMaterial({
                color: 0xf59e0b,
                transparent: true,
                opacity: 0.55,
            });
            const guideLine = new THREE.Line(guideGeo, guideMat);

            nozzleGroup.add(tipMesh, collarMesh, guideLine);
            nozzleGroup.position.set(
                aggregateBox.max.x + pad,
                activeSliceY,
                aggregateBox.max.z + pad,
            );

            sliceIndicator.add(planeMesh, borderLines, nozzleGroup);
            sliceIndicator.visible = true;
        } else {
            sliceIndicator.visible = false;
        }

        // Rebuild printer bed when bed dimensions, wireframe toggle, or overflow status changes
        const overflowWarning =
            aggregateMetrics !== null && !aggregateMetrics.fitsOnBed;

        if (bedGroupRef.current) {
            scene.remove(bedGroupRef.current);
            disposeObjectTree(bedGroupRef.current);
            bedGroupRef.current = null;
        }
        const nextBedGroup = buildPrinterBedGroup(
            bed,
            renderer.capabilities.getMaxAnisotropy(),
            showBuildVolume,
            overflowWarning,
        );
        bedGroupRef.current = nextBedGroup;
        scene.add(nextBedGroup);

        onMetricsChangeRef.current(
            aggregateMetrics,
            maxModelHeight,
            perModelMetrics,
        );
        requestRenderRef.current();
    }, [
        models,
        bed,
        layerHeightMm,
        zUpImport,
        centerOnBed,
        showWireframe,
        showBuildVolume,
        slicePercent,
    ]);

    // 3. Respond to explicit camera preset commands
    useEffect(() => {
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        if (!camera || !controls) return;

        const maxBedDim = Math.max(bed.widthMm, bed.depthMm);
        const bounds = modelBoundsRef.current;
        const hasModel = bounds !== null && !bounds.isEmpty();

        const target = new THREE.Vector3(0, 16, 0);
        let dist = maxBedDim * 1.48;

        if (cameraCommand.view === "fit" && hasModel && bounds) {
            const size = new THREE.Vector3();
            bounds.getSize(size);
            bounds.getCenter(target);
            target.y = Math.max(2, target.y - size.y * 0.18);
            const radius = Math.max(20, size.length() * 0.58);
            dist = Math.min(maxBedDim * 1.9, Math.max(95, radius * 3.1));
        }

        const nextPos = new THREE.Vector3();
        switch (cameraCommand.view) {
            case "top":
                nextPos.set(target.x, dist * 1.25, target.z + 0.01);
                break;
            case "front":
                nextPos.set(target.x, Math.max(36, target.y + dist * 0.22), target.z + dist);
                break;
            case "side":
                nextPos.set(target.x + dist, Math.max(36, target.y + dist * 0.22), target.z);
                break;
            case "fit":
                nextPos.set(
                    target.x + dist * 0.72,
                    target.y + dist * 0.58,
                    target.z + dist * 0.78,
                );
                break;
            case "iso":
            default:
                nextPos.set(
                    maxBedDim * 1.12,
                    maxBedDim * 0.96,
                    maxBedDim * 1.18,
                );
                target.set(
                    0,
                    Math.min(24, maxModelHeightRef.current * 0.35 - 6),
                    0,
                );
                break;
        }

        targetCamPosRef.current = nextPos;
        targetControlsTargetRef.current = target;
        requestRenderRef.current();
    }, [cameraCommand, bed.widthMm, bed.depthMm]);

    if (webglUnavailable) {
        return (
            <div className="flex h-full w-full items-center justify-center bg-slate-950 p-6 text-center text-slate-300">
                <div className="max-w-md space-y-2">
                    <p className="text-base font-semibold text-white">
                        3B WebGL Önizleme Başlatılamadı
                    </p>
                    <p className="text-sm text-slate-400">
                        Tarayıcınızda donanım hızlandırma veya WebGL desteği
                        devre dışı olabilir.
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div
            ref={mountRef}
            className="h-full w-full cursor-grab active:cursor-grabbing"
            aria-label="3B Yazıcı Tabla Önizleme Alanı"
        />
    );
}
