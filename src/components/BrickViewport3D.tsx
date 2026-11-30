import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  RotateCcw,
} from 'lucide-react';
import { getColorOrDefault } from '../engine/palette';
import type {
  Brick,
  CameraPreset,
  GuideViewMode,
  SupportReport,
  VoxelModel,
} from '../engine/types';

interface BrickViewport3DProps {
  model: VoxelModel;
  bricks: Brick[];
  supportReport: SupportReport;
  guideMode: GuideViewMode;
  onGuideModeChange: (mode: GuideViewMode) => void;
  activeLayer: number;
  onActiveLayerChange: (layer: number) => void;
  showStuds: boolean;
  highlightOverhangs: boolean;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(24, 24, 27, 0.28)');
  grad.addColorStop(0.55, 'rgba(24, 24, 27, 0.10)');
  grad.addColorStop(1, 'rgba(24, 24, 27, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export default function BrickViewport3D({
  model,
  bricks,
  supportReport,
  guideMode,
  onGuideModeChange,
  activeLayer,
  onActiveLayerChange,
  showStuds,
  highlightOverhangs,
}: BrickViewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPreset>('iso');
  const [webglError, setWebglError] = useState(false);

  const sceneRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    modelGroup: THREE.Group;
    shadowDisc: THREE.Mesh;
    requestRender: () => void;
    animateCameraTo: (preset: CameraPreset) => void;
    modelExtent: { radius: number; centerY: number; height: number };
    isSoftwareGl: boolean;
  } | null>(null);

  // Initialize Three.js renderer and studio scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(300, container.clientWidth);
    const initH = Math.max(260, container.clientHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EFEFEA');
    scene.fog = new THREE.Fog('#EFEFEA', 58, 130);

    // Studio RoomEnvironment reflection map on every device
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.2, 240);
    camera.position.set(18, 16, 22);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 6;
    controls.maxDistance = 85;
    controls.target.set(0, 6, 0);

    // Three-point warm/cool studio lighting
    const hemi = new THREE.HemisphereLight('#EAF3FF', '#DDD7CB', 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#FFF7EC', 1.45);
    keyLight.position.set(18, 28, 20);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 90;
      const d = 22;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#DCEBFF', 0.55);
    rimLight.position.set(-18, 14, -20);
    scene.add(rimLight);

    // Ground drafting studio plate & subtle grid
    const floorGeo = new THREE.CircleGeometry(65, 48);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#EAEAE4',
      roughness: 0.92,
      metalness: 0.0,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.03;
    floor.receiveShadow = !isSoftwareGl;
    scene.add(floor);

    const gridHelper = new THREE.GridHelper(36, 36, '#CFCFC7', '#DFDFD8');
    gridHelper.position.y = -0.01;
    const gridMats = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material];
    for (const gm of gridMats) {
      gm.polygonOffset = true;
      gm.polygonOffsetFactor = -1;
      gm.polygonOffsetUnits = -1;
    }
    scene.add(gridHelper);

    const shadowTex = createContactShadowTexture();
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(10, 32),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.005;
    scene.add(shadowDisc);

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);

    // On-demand render scheduler with software-WebGL fence pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let camTransitionActive = false;
    let lastTransitionTime = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 70);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;

        if (camTransitionActive) {
          const dt = Math.min(0.1, (now - lastTransitionTime) / 1000 || 0.016);
          lastTransitionTime = now;
          if (isSoftwareGl) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetLookAt);
            camTransitionActive = false;
          } else {
            const factor = 1 - Math.exp(-8 * dt);
            camera.position.lerp(_targetCamPos, factor);
            controls.target.lerp(_targetLookAt, factor);
            if (
              camera.position.distanceTo(_targetCamPos) < 0.05 &&
              controls.target.distanceTo(_targetLookAt) < 0.05
            ) {
              camera.position.copy(_targetCamPos);
              controls.target.copy(_targetLookAt);
              camTransitionActive = false;
            } else {
              renderDirty = true;
            }
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const state = {
      scene,
      camera,
      controls,
      modelGroup,
      shadowDisc,
      requestRender,
      modelExtent: { radius: 12, centerY: 6, height: 18 },
      isSoftwareGl,
      animateCameraTo(preset: CameraPreset) {
        const dist = Math.max(24, state.modelExtent.radius * 3.55);
        // Aim slightly lower than model center so the model sits cleanly above the bottom dock
        const cy = state.modelExtent.centerY - state.modelExtent.height * 0.11;
        _targetLookAt.set(0, cy, 0);

        if (preset === 'iso') {
          _targetCamPos.set(dist * 0.66, cy + dist * 0.50, dist * 0.84);
        } else if (preset === 'top') {
          _targetCamPos.set(0.01, cy + dist * 1.15, 0.01);
        } else if (preset === 'front') {
          _targetCamPos.set(0, cy + dist * 0.06, dist * 1.08);
        } else {
          _targetCamPos.set(dist * 1.08, cy + dist * 0.06, 0);
        }

        camTransitionActive = true;
        lastTransitionTime = performance.now();
        requestRender();
      },
    };
    sceneRef.current = state;

    const onControlChange = () => requestRender();
    const onControlStart = () => {
      camTransitionActive = false;
    };
    controls.addEventListener('change', onControlChange);
    controls.addEventListener('start', onControlStart);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(200, container.clientWidth);
      const h = Math.max(200, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTex.dispose();
      shadowTex.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
    };
  }, []);

  // Rebuild instanced brick geometry whenever model, bricks, guide mode, active layer, or stud mode changes
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    const { modelGroup, shadowDisc, requestRender, isSoftwareGl } = ctx;

    // Dispose previous meshes inside modelGroup cleanly
    while (modelGroup.children.length > 0) {
      const child = modelGroup.children[modelGroup.children.length - 1];
      modelGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
    }

    if (bricks.length === 0) {
      requestRender();
      return;
    }

    const brickH = showStuds ? 1.18 : 1.0;
    const centerX = model.width / 2;
    const centerZ = model.depth / 2;
    const targetLayer = Math.max(0, Math.min(model.height - 1, activeLayer - 1));

    const unsupportedSet = new Set(supportReport.unsupportedBrickIds);

    const solidBricks: Brick[] = [];
    const ghostBricks: Brick[] = [];
    const warningBricks: Brick[] = [];

    for (const b of bricks) {
      const isVisibleSolid =
        guideMode === 'complete' ||
        (guideMode === 'cumulative' && b.y <= targetLayer) ||
        (guideMode === 'single' && b.y === targetLayer) ||
        (guideMode === 'ghost' && b.y === targetLayer);

      const isGhost = guideMode === 'ghost' && b.y < targetLayer;

      if (isVisibleSolid) {
        solidBricks.push(b);
        if (highlightOverhangs && unsupportedSet.has(b.id)) {
          warningBricks.push(b);
        }
      } else if (isGhost) {
        ghostBricks.push(b);
      }
    }

    const makeBrickMaterial = (rough: number) =>
      isSoftwareGl
        ? new THREE.MeshStandardMaterial({
            color: '#FFFFFF',
            roughness: rough,
            metalness: 0.03,
          })
        : new THREE.MeshPhysicalMaterial({
            color: '#FFFFFF',
            roughness: rough,
            metalness: 0.02,
            clearcoat: showStuds ? 0.32 : 0.12,
            clearcoatRoughness: 0.2,
          });

    // 1. Solid Bricks via InstancedMesh
    if (solidBricks.length > 0) {
      const boxGeo = new THREE.BoxGeometry(1, 1, 1);
      const brickMat = makeBrickMaterial(showStuds ? 0.25 : 0.38);

      const bodyMesh = new THREE.InstancedMesh(boxGeo, brickMat, solidBricks.length);
      bodyMesh.castShadow = !isSoftwareGl;
      bodyMesh.receiveShadow = !isSoftwareGl;

      let totalStuds = 0;
      for (let i = 0; i < solidBricks.length; i++) {
        const b = solidBricks[i];
        const seamGap = showStuds ? 0.045 : 0.0;
        const sx = Math.max(0.2, b.spanX - seamGap);
        const sz = Math.max(0.2, b.spanZ - seamGap);
        const sy = Math.max(0.2, brickH - (showStuds ? 0.03 : 0.0));

        _dummy.position.set(
          b.x + b.spanX / 2 - centerX,
          b.y * brickH + brickH / 2,
          b.z + b.spanZ / 2 - centerZ
        );
        _dummy.scale.set(sx, sy, sz);
        _dummy.rotation.set(0, 0, 0);
        _dummy.updateMatrix();
        bodyMesh.setMatrixAt(i, _dummy.matrix);

        const colDef = getColorOrDefault(b.colorId);
        _color.set(colDef.hex);
        // Subtle dim on lower layers during cumulative guide so the active step pops clearly
        if (guideMode === 'cumulative' && b.y < targetLayer) {
          _color.lerp(new THREE.Color('#D4D4CE'), 0.24);
        }
        if (b.isSupport) {
          _color.set('#C4C8CC');
        }
        bodyMesh.setColorAt(i, _color);
        totalStuds += b.spanX * b.spanZ;
      }
      bodyMesh.instanceMatrix.needsUpdate = true;
      if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;
      bodyMesh.computeBoundingSphere();
      modelGroup.add(bodyMesh);

      // 2. Cylindrical Studs on top of bricks (Mode A / Brick view)
      if (showStuds && totalStuds > 0) {
        const studGeo = new THREE.CylinderGeometry(0.30, 0.30, 0.22, 12);
        const studMat = makeBrickMaterial(0.22);
        const studMesh = new THREE.InstancedMesh(studGeo, studMat, totalStuds);
        let sIdx = 0;
        for (const b of solidBricks) {
          const colDef = getColorOrDefault(b.colorId);
          _color.set(b.isSupport ? '#C4C8CC' : colDef.hex);
          if (guideMode === 'cumulative' && b.y < targetLayer) {
            _color.lerp(new THREE.Color('#D4D4CE'), 0.24);
          }
          for (let dx = 0; dx < b.spanX; dx++) {
            for (let dz = 0; dz < b.spanZ; dz++) {
              _dummy.position.set(
                b.x + dx + 0.5 - centerX,
                (b.y + 1) * brickH + 0.09,
                b.z + dz + 0.5 - centerZ
              );
              _dummy.scale.set(1, 1, 1);
              _dummy.rotation.set(0, 0, 0);
              _dummy.updateMatrix();
              studMesh.setMatrixAt(sIdx, _dummy.matrix);
              studMesh.setColorAt(sIdx, _color);
              sIdx++;
            }
          }
        }
        studMesh.instanceMatrix.needsUpdate = true;
        if (studMesh.instanceColor) studMesh.instanceColor.needsUpdate = true;
        studMesh.computeBoundingSphere();
        modelGroup.add(studMesh);
      }
    }

    // 3. Translucent ghost bricks for previous layers in 'ghost' guide mode
    if (ghostBricks.length > 0) {
      const ghostGeo = new THREE.BoxGeometry(1, 1, 1);
      const ghostMat = new THREE.MeshStandardMaterial({
        color: '#94A3B8',
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        roughness: 0.7,
      });
      const ghostMesh = new THREE.InstancedMesh(ghostGeo, ghostMat, ghostBricks.length);
      for (let i = 0; i < ghostBricks.length; i++) {
        const b = ghostBricks[i];
        _dummy.position.set(
          b.x + b.spanX / 2 - centerX,
          b.y * brickH + brickH / 2,
          b.z + b.spanZ / 2 - centerZ
        );
        _dummy.scale.set(b.spanX - 0.04, brickH - 0.03, b.spanZ - 0.04);
        _dummy.rotation.set(0, 0, 0);
        _dummy.updateMatrix();
        ghostMesh.setMatrixAt(i, _dummy.matrix);
      }
      ghostMesh.instanceMatrix.needsUpdate = true;
      ghostMesh.computeBoundingSphere();
      modelGroup.add(ghostMesh);
    }

    // 4. Highlight unsupported / floating bricks with vivid vermilion wireframe edges
    if (warningBricks.length > 0) {
      const warnMat = new THREE.LineBasicMaterial({ color: '#DC2626' });
      for (const b of warningBricks) {
        const box = new THREE.BoxGeometry(b.spanX + 0.06, brickH + 0.06, b.spanZ + 0.06);
        const edges = new THREE.EdgesGeometry(box);
        box.dispose();
        const line = new THREE.LineSegments(edges, warnMat.clone());
        line.position.set(
          b.x + b.spanX / 2 - centerX,
          b.y * brickH + brickH / 2,
          b.z + b.spanZ / 2 - centerZ
        );
        modelGroup.add(line);
      }
      warnMat.dispose();
    }

    // Update contact shadow disc & framing extent
    const modelH = model.height * brickH;
    const radius = Math.max(model.width, model.depth, modelH) * 0.56;
    shadowDisc.scale.set(
      Math.max(0.7, model.width * 0.085),
      Math.max(0.7, model.depth * 0.085),
      1
    );
    ctx.modelExtent = { radius, centerY: modelH * 0.5, height: modelH };

    requestRender();
  }, [model, bricks, supportReport, guideMode, activeLayer, showStuds, highlightOverhangs]);

  // Reframe nicely when model dimensions change significantly
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    ctx.animateCameraTo(activePreset);
  }, [model.width, model.height, model.depth, model.style]);

  const handleCameraPreset = (preset: CameraPreset) => {
    setActivePreset(preset);
    sceneRef.current?.animateCameraTo(preset);
  };

  const maxLayer = Math.max(1, model.height);

  return (
    <div
      className="relative w-full h-full overflow-hidden rounded-xl border border-[#E4E4E0] bg-[#EFEFEA]"
      data-testid="viewport-3d"
      data-layer={activeLayer}
      data-guide-mode={guideMode}
    >
      {webglError ? (
        <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
          <p className="font-display text-base font-semibold text-[#18181B]">
            3B Görünüm Başlatılamadı
          </p>
          <p className="mt-1 text-sm text-[#57534E]">
            Tarayıcıda WebGL desteği kapalı görünüyor. Piksel editör ve STL dışa aktarma araçlarını kullanmaya devam edebilirsiniz.
          </p>
        </div>
      ) : (
        <div ref={mountRef} className="w-full h-full" />
      )}

      {/* Subtle top-left live model spec readout (unboxed clean text, zero pills) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#57534E]">
        <span className="font-medium text-[#18181B]">
          {showStuds ? 'Brick Görünümü' : 'Tek Parça Görünümü'}
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">{bricks.length} tuğla</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">{model.voxels.length} voksel</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">{maxLayer} katman</span>
      </div>

      {/* Collapsible Unified Bottom Control Dock (Zero viewport occlusion) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex flex-col items-center px-4">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? 'Kurulum kontrollerini göster' : 'Kurulum kontrollerini gizle'}
          className="pointer-events-auto mb-1.5 inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[#E4E4E0] bg-white px-3 py-1 text-xs font-medium text-[#57534E] hover:text-[#18181B] transition-colors whitespace-nowrap"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Kurulum Kontrollerini Göster</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Kontrolleri Gizle</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full max-w-[780px] rounded-xl border border-[#E4E4E0] bg-white px-4 py-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Guide Mode Segmented Control */}
              <div
                className="flex items-center gap-1 rounded-lg bg-[#F4F4F0] p-1"
                role="group"
                aria-label="Katman görünüm modu"
              >
                {(
                  [
                    ['complete', 'Bitmiş'],
                    ['cumulative', 'Yığılmalı'],
                    ['single', 'Tek Katman'],
                    ['ghost', 'Hayalet'],
                  ] as [GuideViewMode, string][]
                ).map(([modeId, label]) => (
                  <button
                    key={modeId}
                    type="button"
                    onClick={() => onGuideModeChange(modeId)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      guideMode === modeId
                        ? 'bg-white text-[#18181B] shadow-xs'
                        : 'text-[#57534E] hover:text-[#18181B]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Camera Angle Presets */}
              <div className="flex items-center gap-1" role="group" aria-label="Kamera açısı">
                {(
                  [
                    ['iso', '3B Açılı'],
                    ['top', 'Üst'],
                    ['front', 'Ön'],
                    ['side', 'Yan'],
                  ] as [CameraPreset, string][]
                ).map(([presetId, label]) => (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => handleCameraPreset(presetId)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activePreset === presetId
                        ? 'bg-[#18181B] text-white'
                        : 'text-[#57534E] hover:bg-[#F4F4F0] hover:text-[#18181B]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleCameraPreset('iso')}
                  aria-label="Kamerayı sıfırla"
                  title="Kamerayı sıfırla"
                  className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-[#57534E] hover:bg-[#F4F4F0] hover:text-[#18181B]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Layer Stepper Slider (shown whenever exploring layers, or always accessible) */}
            <div className="mt-2.5 flex items-center gap-3 border-t border-[#EFEFEA] pt-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#57534E] whitespace-nowrap">
                <Layers className="h-3.5 w-3.5 text-[#D94826]" />
                <span>Katman</span>
              </div>
              <button
                type="button"
                aria-label="Önceki katman"
                disabled={activeLayer <= 1}
                onClick={() => {
                  if (guideMode === 'complete') onGuideModeChange('cumulative');
                  onActiveLayerChange(Math.max(1, activeLayer - 1));
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E4E4E0] text-[#18181B] hover:bg-[#F4F4F0] disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="range"
                aria-label="Kurulum katmanı"
                min={1}
                max={maxLayer}
                value={Math.min(activeLayer, maxLayer)}
                onChange={(e) => {
                  if (guideMode === 'complete') onGuideModeChange('cumulative');
                  onActiveLayerChange(Number(e.target.value));
                }}
                className="studio-slider flex-1"
              />
              <button
                type="button"
                aria-label="Sonraki katman"
                disabled={activeLayer >= maxLayer}
                onClick={() => {
                  if (guideMode === 'complete') onGuideModeChange('cumulative');
                  onActiveLayerChange(Math.min(maxLayer, activeLayer + 1));
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E4E4E0] text-[#18181B] hover:bg-[#F4F4F0] disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span className="min-w-[64px] text-right font-mono text-xs font-semibold text-[#18181B] tabular-nums">
                {Math.min(activeLayer, maxLayer)} / {maxLayer}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
