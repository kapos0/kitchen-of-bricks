import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { getColorById } from '../engine/palette';
import type {
  Brick,
  BuiltModel,
  ExternalStlAnalysis,
  PrinterPreset,
  SideLockConnector,
} from '../engine/types';

export type CameraPresetKey = 'iso' | 'front' | 'back' | 'side' | 'top' | 'reset';

interface BrickViewport3DProps {
  model: BuiltModel;
  mode: 'studio' | 'assembly' | 'printer';
  /** Studio mode: max visible layer (0-indexed inclusive) */
  visibleMaxLayer?: number;
  /** Assembly mode: active layer (0-indexed) */
  activeLayer?: number;
  /** Assembly mode: active brick index inside activeLayer (1-indexed) */
  activeBrickIndex?: number;
  /** Highlighted brick ID (syncs with 2D layer plan click) */
  selectedBrickId?: string | null;
  onSelectBrick?: (brick: Brick | null) => void;
  /** Printer preview mode */
  printer?: PrinterPreset;
  externalStl?: ExternalStlAnalysis | null;
  showExternalStl?: boolean;
  /** External camera preset trigger */
  cameraTrigger?: { preset: CameraPresetKey; nonce: number } | null;
  testId?: string;
}

// Pre-allocated scratch math helpers (zero GC in render loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _boxMin = new THREE.Vector3();
const _boxMax = new THREE.Vector3();
const _box3 = new THREE.Box3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _dimTint = new THREE.Color('#D8D8D2');

const BRICK_HEIGHT_RATIO = 1.2; // 9.6mm height / 8mm stud pitch
const STUD_RADIUS_RATIO = 0.295;
const STUD_HEIGHT_RATIO = 0.21;
const BRICK_GAP = 0.025;

/**
 * Shared unit vertical dovetail prism:
 * - X in [-0.20, +0.20] (tangent width),
 * - Y in [0, 1] (vertical height),
 * - Z in [0, +0.14] (outward protrusion along +Z).
 */
function createUnitDovetailGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.125, 0);
  shape.lineTo(0.125, 0);
  shape.lineTo(0.205, 0.14);
  shape.lineTo(-0.205, 0.14);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: false,
    steps: 1,
  });
  // Rotate so extrusion depth (Z: 0..1) becomes +Y (0..1) and shape Y (0..0.14) protrudes along +Z
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 1, 0);
  geo.computeVertexNormals();
  return geo;
}

function getLockWorldTransform(
  brick: Brick,
  lock: SideLockConnector,
  scaleUnit: number,
  offsetX: number,
  offsetZ: number,
  baseY: number,
): { x: number; y: number; z: number; rotY: number; height: number } {
  const brickH = BRICK_HEIGHT_RATIO * scaleUnit;
  const halfGap = (BRICK_GAP * scaleUnit) / 2;
  const slotBottomH = 0.27 * scaleUnit; // Matches STL slotBottomZ (~2.15mm / 8mm)
  const lockH = brickH - slotBottomH - 0.02 * scaleUnit;
  const y = baseY + brick.y * brickH + slotBottomH;

  let x = 0;
  let z = 0;
  let rotY = 0;

  if (lock.dir === 'z+') {
    x = (brick.x + lock.offset + 0.5) * scaleUnit - offsetX;
    z = (brick.z + brick.sizeZ) * scaleUnit - halfGap - offsetZ;
    rotY = 0;
  } else if (lock.dir === 'z-') {
    x = (brick.x + lock.offset + 0.5) * scaleUnit - offsetX;
    z = brick.z * scaleUnit + halfGap - offsetZ;
    rotY = Math.PI;
  } else if (lock.dir === 'x+') {
    x = (brick.x + brick.sizeX) * scaleUnit - halfGap - offsetX;
    z = (brick.z + lock.offset + 0.5) * scaleUnit - offsetZ;
    rotY = Math.PI / 2;
  } else {
    // 'x-'
    x = brick.x * scaleUnit + halfGap - offsetX;
    z = (brick.z + lock.offset + 0.5) * scaleUnit - offsetZ;
    rotY = -Math.PI / 2;
  }

  return { x, y, z, rotY, height: lockH };
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(30, 32, 34, 0.26)');
  grad.addColorStop(0.55, 'rgba(30, 32, 34, 0.10)');
  grad.addColorStop(1, 'rgba(30, 32, 34, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds one merged LineSegments BufferGeometry for crisp brick seam outlines (1 draw call total).
 */
function buildSeamEdgesGeometry(
  boxes: Array<{ cx: number; cy: number; cz: number; sx: number; sy: number; sz: number }>,
): THREE.BufferGeometry {
  // 12 edges per box = 24 vertices = 72 floats
  const positions = new Float32Array(boxes.length * 72);
  let ptr = 0;

  const pushSeg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    positions[ptr++] = x0;
    positions[ptr++] = y0;
    positions[ptr++] = z0;
    positions[ptr++] = x1;
    positions[ptr++] = y1;
    positions[ptr++] = z1;
  };

  for (const b of boxes) {
    const x0 = b.cx - b.sx / 2;
    const x1 = b.cx + b.sx / 2;
    const y0 = b.cy - b.sy / 2;
    const y1 = b.cy + b.sy / 2;
    const z0 = b.cz - b.sz / 2;
    const z1 = b.cz + b.sz / 2;

    // Bottom rectangle
    pushSeg(x0, y0, z0, x1, y0, z0);
    pushSeg(x1, y0, z0, x1, y0, z1);
    pushSeg(x1, y0, z1, x0, y0, z1);
    pushSeg(x0, y0, z1, x0, y0, z0);
    // Top rectangle
    pushSeg(x0, y1, z0, x1, y1, z0);
    pushSeg(x1, y1, z0, x1, y1, z1);
    pushSeg(x1, y1, z1, x0, y1, z1);
    pushSeg(x0, y1, z1, x0, y1, z0);
    // Vertical edges
    pushSeg(x0, y0, z0, x0, y1, z0);
    pushSeg(x1, y0, z0, x1, y1, z0);
    pushSeg(x1, y0, z1, x1, y1, z1);
    pushSeg(x0, y0, z1, x0, y1, z1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geo;
}

function disposeObject3D(root: THREE.Object3D, skipGeometries: Set<THREE.BufferGeometry>) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !skipGeometries.has(mesh.geometry)) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m.userData?.shared) {
          m.dispose();
        }
      }
    }
    if (obj instanceof THREE.InstancedMesh) {
      obj.dispose();
    }
  });
}

export const BrickViewport3D: React.FC<BrickViewport3DProps> = ({
  model,
  mode,
  visibleMaxLayer,
  activeLayer = 0,
  activeBrickIndex = 1,
  selectedBrickId = null,
  onSelectBrick,
  printer,
  externalStl = null,
  showExternalStl = false,
  cameraTrigger = null,
  testId = 'brick-viewport-3d',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  const onSelectBrickRef = useRef(onSelectBrick);
  onSelectBrickRef.current = onSelectBrick;

  const sceneCtxRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    modelGroup: THREE.Group;
    plateGroup: THREE.Group;
    shadowDisc: THREE.Mesh;
    studioGrid: THREE.GridHelper;
    unitBoxGeo: THREE.BoxGeometry;
    unitStudGeo: THREE.CylinderGeometry;
    unitEdgeGeo: THREE.EdgesGeometry;
    unitDovetailGeo: THREE.BufferGeometry;
    sharedGeos: Set<THREE.BufferGeometry>;
    instancedBrickMat: THREE.MeshStandardMaterial;
    slotMarkerMat: THREE.MeshStandardMaterial;
    seamLineMat: THREE.LineBasicMaterial;
    highlightLineMat: THREE.LineBasicMaterial;
    activeAnimBrick: { group: THREE.Group; targetY: number; currentOffset: number } | null;
    camTransition: {
      active: boolean;
      targetPos: THREE.Vector3;
      targetLook: THREE.Vector3;
    };
    isSoftwareGl: boolean;
    requestRender: () => void;
    fitCameraPreset: (preset: CameraPresetKey, instant?: boolean) => void;
    pickInstancedMesh: THREE.InstancedMesh | null;
    pickBrickMap: Brick[];
    pickHighlightMesh: THREE.Mesh | null;
    lastModelCenter: THREE.Vector3;
    lastModelRadius: number;
    lastSize: { w: number; h: number };
  } | null>(null);

  // Single mount WebGL lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EFEFEA');
    scene.fog = new THREE.Fog('#EFEFEA', 95, 290);

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.2, 900);
    camera.position.set(18, 16, 22);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.replaceChildren(canvas);

    // Studio environment map via RoomEnvironment on all devices
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;
    pmrem.dispose();

    // 3-point warm/cool studio lighting
    const hemiLight = new THREE.HemisphereLight('#F4F8FF', '#D8D4CA', 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF6EA', 1.6);
    keyLight.position.set(22, 36, 26);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 4;
      keyLight.shadow.camera.far = 120;
      const d = 24;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#DCEBFF', 0.65);
    rimLight.position.set(-22, 18, -24);
    scene.add(rimLight);

    // Studio floor grid + soft contact shadow disc
    const studioGrid = new THREE.GridHelper(36, 36, '#D0D0C8', '#E2E2DA');
    studioGrid.position.y = -0.01;
    scene.add(studioGrid);

    const shadowTex = createContactShadowTexture();
    const shadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      }),
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.015;
    scene.add(shadowDisc);

    const modelGroup = new THREE.Group();
    const plateGroup = new THREE.Group();
    scene.add(plateGroup);
    scene.add(modelGroup);

    // Shared geometries & instanced ABS/PLA satin plastic material
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const unitStudGeo = new THREE.CylinderGeometry(
      STUD_RADIUS_RATIO,
      STUD_RADIUS_RATIO,
      STUD_HEIGHT_RATIO,
      14,
    );
    const unitEdgeGeo = new THREE.EdgesGeometry(unitBoxGeo, 20);
    const unitDovetailGeo = createUnitDovetailGeo();
    const sharedGeos = new Set<THREE.BufferGeometry>([
      unitBoxGeo,
      unitStudGeo,
      unitEdgeGeo,
      unitDovetailGeo,
    ]);

    const instancedBrickMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.34,
      metalness: 0.04,
    });
    instancedBrickMat.userData.shared = true;

    const slotMarkerMat = new THREE.MeshStandardMaterial({
      color: '#2B2F35',
      roughness: 0.72,
      metalness: 0.06,
    });
    slotMarkerMat.userData.shared = true;

    const seamLineMat = new THREE.LineBasicMaterial({
      color: '#1E2022',
      transparent: true,
      opacity: 0.17,
    });
    seamLineMat.userData.shared = true;

    const highlightLineMat = new THREE.LineBasicMaterial({
      color: '#D9381E',
    });
    highlightLineMat.userData.shared = true;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 4;
    controls.maxDistance = 520;

    let rafId = 0;
    let timerId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        timerId = window.setTimeout(cb, 24);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const startedAt = performance.now();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED && performance.now() - startedAt < 180) {
          timerId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          timerId = window.setTimeout(cb, 28);
        }
      };
      timerId = window.setTimeout(poll, 5);
    }

    const camTransition = {
      active: false,
      targetPos: new THREE.Vector3(),
      targetLook: new THREE.Vector3(),
    };

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame((now) => {
        rafId = 0;
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const ctx = sceneCtxRef.current;
        let needsAnotherFrame = false;

        if (camTransition.active) {
          if (isSoftwareGl) {
            camera.position.copy(camTransition.targetPos);
            controls.target.copy(camTransition.targetLook);
            camTransition.active = false;
          } else {
            const alpha = 1 - Math.exp(-9 * dt);
            camera.position.lerp(camTransition.targetPos, alpha);
            controls.target.lerp(camTransition.targetLook, alpha);
            if (
              camera.position.distanceTo(camTransition.targetPos) < 0.04 &&
              controls.target.distanceTo(camTransition.targetLook) < 0.04
            ) {
              camera.position.copy(camTransition.targetPos);
              controls.target.copy(camTransition.targetLook);
              camTransition.active = false;
            } else {
              needsAnotherFrame = true;
            }
          }
        }

        if (ctx && ctx.activeAnimBrick) {
          const anim = ctx.activeAnimBrick;
          if (isSoftwareGl) {
            anim.currentOffset = 0;
            anim.group.position.y = anim.targetY;
            ctx.activeAnimBrick = null;
          } else {
            anim.currentOffset = THREE.MathUtils.damp(anim.currentOffset, 0, 10, dt);
            anim.group.position.y = anim.targetY + anim.currentOffset;
            if (Math.abs(anim.currentOffset) < 0.01) {
              anim.group.position.y = anim.targetY;
              ctx.activeAnimBrick = null;
            } else {
              needsAnotherFrame = true;
            }
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || needsAnotherFrame)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlStart = () => {
      camTransition.active = false;
    };
    const onControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    // Raycasting on InstancedMesh + highlight brick
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const ctx = sceneCtxRef.current;
      if (!onSelectBrickRef.current || !ctx) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      const targets: THREE.Object3D[] = [];
      if (ctx.pickHighlightMesh) targets.push(ctx.pickHighlightMesh);
      if (ctx.pickInstancedMesh) targets.push(ctx.pickInstancedMesh);

      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const hit = hits[0];
        if (hit.object === ctx.pickHighlightMesh && hit.object.userData?.brick) {
          onSelectBrickRef.current(hit.object.userData.brick as Brick);
        } else if (
          hit.object === ctx.pickInstancedMesh &&
          typeof hit.instanceId === 'number' &&
          ctx.pickBrickMap[hit.instanceId]
        ) {
          onSelectBrickRef.current(ctx.pickBrickMap[hit.instanceId]);
        }
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
      requestRender();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const fitCameraPreset = (preset: CameraPresetKey, instant = false) => {
      const ctx = sceneCtxRef.current;
      if (!ctx) return;
      const center = ctx.lastModelCenter;
      const r = Math.max(4, ctx.lastModelRadius);
      const dist = r * 2.65;

      _vec3B.copy(center);
      switch (preset) {
        case 'front':
          _vec3A.set(center.x, center.y + r * 0.1, center.z + dist);
          break;
        case 'back':
          _vec3A.set(center.x, center.y + r * 0.1, center.z - dist);
          break;
        case 'side':
          _vec3A.set(center.x + dist, center.y + r * 0.12, center.z);
          break;
        case 'top':
          _vec3A.set(center.x, center.y + dist * 1.15, center.z + 0.01);
          break;
        case 'reset':
        case 'iso':
        default:
          _vec3A.set(center.x + dist * 0.66, center.y + dist * 0.54, center.z + dist * 0.78);
          break;
      }

      if (instant || isSoftwareGl) {
        camTransition.active = false;
        camera.position.copy(_vec3A);
        controls.target.copy(_vec3B);
        controls.update();
      } else {
        camTransition.targetPos.copy(_vec3A);
        camTransition.targetLook.copy(_vec3B);
        camTransition.active = true;
      }
      requestRender();
    };

    sceneCtxRef.current = {
      renderer,
      scene,
      camera,
      controls,
      modelGroup,
      plateGroup,
      shadowDisc,
      studioGrid,
      unitBoxGeo,
      unitStudGeo,
      unitEdgeGeo,
      unitDovetailGeo,
      sharedGeos,
      instancedBrickMat,
      slotMarkerMat,
      seamLineMat,
      highlightLineMat,
      activeAnimBrick: null,
      camTransition,
      isSoftwareGl,
      requestRender,
      fitCameraPreset,
      pickInstancedMesh: null,
      pickBrickMap: [],
      pickHighlightMesh: null,
      lastModelCenter: new THREE.Vector3(0, 6, 0),
      lastModelRadius: 10,
      lastSize: { w: width, h: height },
    };

    const resizeObserver = new ResizeObserver((entries) => {
      const ctx = sceneCtxRef.current;
      if (!ctx) return;
      for (const entry of entries) {
        const w = Math.max(100, Math.floor(entry.contentRect.width));
        const h = Math.max(100, Math.floor(entry.contentRect.height));
        if (w === ctx.lastSize.w && h === ctx.lastSize.h) continue;
        ctx.lastSize.w = w;
        ctx.lastSize.h = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      disposeObject3D(modelGroup, sharedGeos);
      disposeObject3D(plateGroup, sharedGeos);
      shadowDisc.geometry.dispose();
      (shadowDisc.material as THREE.Material).dispose();
      studioGrid.geometry.dispose();
      if (Array.isArray(studioGrid.material)) {
        studioGrid.material.forEach((m) => m.dispose());
      } else {
        studioGrid.material.dispose();
      }
      unitBoxGeo.dispose();
      unitStudGeo.dispose();
      unitEdgeGeo.dispose();
      unitDovetailGeo.dispose();
      instancedBrickMat.dispose();
      slotMarkerMat.dispose();
      seamLineMat.dispose();
      highlightLineMat.dispose();
      shadowTex.dispose();
      envRT.dispose();
      renderer.dispose();
      sceneCtxRef.current = null;
    };
  }, []);

  const lastAutoFramedKeyRef = useRef<string>('');

  // Rebuild instanced 3D scene (~4 draw calls total!) whenever model / mode / step / printer changes
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    const {
      modelGroup,
      plateGroup,
      shadowDisc,
      studioGrid,
      unitBoxGeo,
      unitStudGeo,
      unitEdgeGeo,
      unitDovetailGeo,
      sharedGeos,
      instancedBrickMat,
      slotMarkerMat,
      seamLineMat,
      highlightLineMat,
      scene,
    } = ctx;

    disposeObject3D(modelGroup, sharedGeos);
    modelGroup.clear();
    disposeObject3D(plateGroup, sharedGeos);
    plateGroup.clear();
    ctx.pickInstancedMesh = null;
    ctx.pickBrickMap = [];
    ctx.pickHighlightMesh = null;
    ctx.activeAnimBrick = null;

    /**
     * Helper: renders an array of bricks using 2 InstancedMeshes (bodies + studs) + 1 merged seam LineSegments.
     */
    const addInstancedBricks = (
      bricksToRender: Array<{ brick: Brick; dim: boolean }>,
      scaleUnit: number,
      offsetX: number,
      offsetZ: number,
      baseY: number,
      includeSeams: boolean,
    ) => {
      if (bricksToRender.length === 0) return;
      const brickH = BRICK_HEIGHT_RATIO * scaleUnit;
      const totalStuds = bricksToRender.reduce(
        (sum, item) => sum + item.brick.sizeX * item.brick.sizeZ,
        0,
      );

      const bodyInst = new THREE.InstancedMesh(
        unitBoxGeo,
        instancedBrickMat,
        bricksToRender.length,
      );
      bodyInst.castShadow = !ctx.isSoftwareGl;
      bodyInst.receiveShadow = !ctx.isSoftwareGl;

      const studInst = new THREE.InstancedMesh(unitStudGeo, instancedBrickMat, totalStuds);
      studInst.castShadow = !ctx.isSoftwareGl;
      studInst.receiveShadow = !ctx.isSoftwareGl;

      const seamBoxes: Array<{
        cx: number;
        cy: number;
        cz: number;
        sx: number;
        sy: number;
        sz: number;
      }> = [];

      let totalTabs = 0;
      let totalSlots = 0;
      for (const { brick } of bricksToRender) {
        for (const lock of brick.sideLocks) {
          if (lock.kind === 'tab') totalTabs++;
          else totalSlots++;
        }
      }

      const tabInst =
        totalTabs > 0
          ? new THREE.InstancedMesh(unitDovetailGeo, instancedBrickMat, totalTabs)
          : null;
      const slotInst =
        totalSlots > 0
          ? new THREE.InstancedMesh(unitDovetailGeo, slotMarkerMat, totalSlots)
          : null;

      let studCursor = 0;
      let tabCursor = 0;
      let slotCursor = 0;
      const pickMap: Brick[] = [];

      bricksToRender.forEach(({ brick, dim }, idx) => {
        const col = getColorById(brick.colorId);
        _color.set(col.hex);
        if (dim) {
          _color.lerp(_dimTint, 0.28);
        }

        const bw = brick.sizeX * scaleUnit - BRICK_GAP * scaleUnit;
        const bd = brick.sizeZ * scaleUnit - BRICK_GAP * scaleUnit;
        const bh = brickH - 0.015 * scaleUnit;

        const cx = (brick.x + brick.sizeX / 2) * scaleUnit - offsetX;
        const cy = baseY + brick.y * brickH + brickH / 2;
        const cz = (brick.z + brick.sizeZ / 2) * scaleUnit - offsetZ;

        _dummy.position.set(cx, cy, cz);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(bw, bh, bd);
        _dummy.updateMatrix();
        bodyInst.setMatrixAt(idx, _dummy.matrix);
        bodyInst.setColorAt(idx, _color);
        pickMap.push(brick);

        if (includeSeams) {
          seamBoxes.push({ cx, cy, cz, sx: bw + 0.004, sy: bh + 0.004, sz: bd + 0.004 });
        }

        const studY = baseY + (brick.y + 1) * brickH + (STUD_HEIGHT_RATIO * scaleUnit) / 2 - 0.01 * scaleUnit;
        for (let sx = 0; sx < brick.sizeX; sx++) {
          for (let sz = 0; sz < brick.sizeZ; sz++) {
            const stX = (brick.x + sx + 0.5) * scaleUnit - offsetX;
            const stZ = (brick.z + sz + 0.5) * scaleUnit - offsetZ;
            _dummy.position.set(stX, studY, stZ);
            _dummy.rotation.set(0, 0, 0);
            _dummy.scale.set(scaleUnit, scaleUnit, scaleUnit);
            _dummy.updateMatrix();
            studInst.setMatrixAt(studCursor, _dummy.matrix);
            studInst.setColorAt(studCursor, _color);
            studCursor++;
          }
        }

        // Batched vertical sliding dovetail connectors ('tab' protrusions + 'slot' channel markers)
        if (brick.sideLocks.length > 0) {
          for (const lock of brick.sideLocks) {
            const tr = getLockWorldTransform(brick, lock, scaleUnit, offsetX, offsetZ, baseY);
            if (lock.kind === 'tab' && tabInst) {
              _dummy.position.set(tr.x, tr.y, tr.z);
              _dummy.rotation.set(0, tr.rotY, 0);
              _dummy.scale.set(scaleUnit, tr.height, scaleUnit);
              _dummy.updateMatrix();
              tabInst.setMatrixAt(tabCursor, _dummy.matrix);
              tabInst.setColorAt(tabCursor, _color);
              tabCursor++;
            } else if (lock.kind === 'slot' && slotInst) {
              _dummy.position.set(tr.x, tr.y, tr.z);
              _dummy.rotation.set(0, tr.rotY, 0);
              // Thin flush dark vertical channel indicator on the receiver brick's wall
              _dummy.scale.set(scaleUnit * 0.92, tr.height, scaleUnit * 0.18);
              _dummy.updateMatrix();
              slotInst.setMatrixAt(slotCursor, _dummy.matrix);
              slotCursor++;
            }
          }
        }
      });

      bodyInst.instanceMatrix.needsUpdate = true;
      if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
      bodyInst.computeBoundingSphere();

      studInst.instanceMatrix.needsUpdate = true;
      if (studInst.instanceColor) studInst.instanceColor.needsUpdate = true;
      studInst.computeBoundingSphere();

      modelGroup.add(bodyInst);
      modelGroup.add(studInst);
      if (tabInst) {
        tabInst.instanceMatrix.needsUpdate = true;
        if (tabInst.instanceColor) tabInst.instanceColor.needsUpdate = true;
        tabInst.computeBoundingSphere();
        modelGroup.add(tabInst);
      }
      if (slotInst) {
        slotInst.instanceMatrix.needsUpdate = true;
        slotInst.computeBoundingSphere();
        modelGroup.add(slotInst);
      }
      ctx.pickInstancedMesh = bodyInst;
      ctx.pickBrickMap = pickMap;

      if (includeSeams && seamBoxes.length > 0) {
        const seamGeo = buildSeamEdgesGeometry(seamBoxes);
        const seamLines = new THREE.LineSegments(seamGeo, seamLineMat);
        modelGroup.add(seamLines);
      }
    };

    if (mode === 'printer' && printer) {
      // PRINTER PREVIEW MODE (1 unit = 10mm)
      const mmToUnit = 0.1;
      const bedW = printer.widthMm * mmToUnit;
      const bedD = printer.depthMm * mmToUnit;
      const bedH = printer.heightMm * mmToUnit;

      studioGrid.visible = false;
      shadowDisc.visible = false;
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.near = 140;
        scene.fog.far = 480;
      }

      // Build plate slab
      const plateGeo = new THREE.BoxGeometry(bedW, 0.3, bedD);
      const plateMat = new THREE.MeshStandardMaterial({
        color: '#2B2F36',
        roughness: 0.72,
        metalness: 0.18,
      });
      const plateMesh = new THREE.Mesh(plateGeo, plateMat);
      plateMesh.position.set(0, -0.15, 0);
      plateMesh.receiveShadow = !ctx.isSoftwareGl;
      plateGroup.add(plateMesh);

      const gridDivs = Math.max(4, Math.round(Math.max(printer.widthMm, printer.depthMm) / 10));
      const plateGrid = new THREE.GridHelper(Math.max(bedW, bedD), gridDivs, '#58606B', '#3E444D');
      plateGrid.scale.set(bedW / Math.max(bedW, bedD), 1, bedD / Math.max(bedW, bedD));
      plateGrid.position.y = 0.02;
      plateGroup.add(plateGrid);

      const fits =
        showExternalStl && externalStl
          ? externalStl.sizeXMm <= printer.widthMm &&
            externalStl.sizeYMm <= printer.depthMm &&
            externalStl.sizeZMm <= printer.heightMm
          : model.stats.widthMm <= printer.widthMm &&
            model.stats.depthMm <= printer.depthMm &&
            model.stats.heightMm <= printer.heightMm;

      const volGeo = new THREE.BoxGeometry(bedW, bedH, bedD);
      const volEdges = new THREE.EdgesGeometry(volGeo);
      volGeo.dispose();
      const volLine = new THREE.LineSegments(
        volEdges,
        new THREE.LineBasicMaterial({
          color: fits ? '#1D5FD6' : '#D9381E',
          transparent: true,
          opacity: fits ? 0.34 : 0.78,
        }),
      );
      volLine.position.set(0, bedH / 2, 0);
      plateGroup.add(volLine);

      let subjectHeightUnit = model.stats.heightMm * mmToUnit;

      if (showExternalStl && externalStl) {
        const stlGeo = new THREE.BufferGeometry();
        const src = externalStl.positions;
        const dst = new Float32Array(src.length);
        for (let i = 0; i < src.length; i += 3) {
          dst[i] = src[i] * mmToUnit;
          dst[i + 1] = src[i + 2] * mmToUnit;
          dst[i + 2] = -src[i + 1] * mmToUnit;
        }
        stlGeo.setAttribute('position', new THREE.BufferAttribute(dst, 3));
        stlGeo.computeVertexNormals();
        stlGeo.computeBoundingBox();
        const bb = stlGeo.boundingBox!;
        const cx = (bb.min.x + bb.max.x) / 2;
        const cz = (bb.min.z + bb.max.z) / 2;
        stlGeo.translate(-cx, -bb.min.y + 0.02, -cz);
        subjectHeightUnit = bb.max.y - bb.min.y;

        const stlMat = new THREE.MeshStandardMaterial({
          color: fits ? '#D9381E' : '#DC2626',
          roughness: 0.38,
          metalness: 0.06,
        });
        const stlMesh = new THREE.Mesh(stlGeo, stlMat);
        stlMesh.castShadow = !ctx.isSoftwareGl;
        stlMesh.receiveShadow = !ctx.isSoftwareGl;
        modelGroup.add(stlMesh);
      } else {
        const scaleUnit = model.pitchMm * mmToUnit;
        const offsetX = (model.finalGrid.width * scaleUnit) / 2;
        const offsetZ = (model.finalGrid.depth * scaleUnit) / 2;
        addInstancedBricks(
          model.bricks.map((b) => ({ brick: b, dim: false })),
          scaleUnit,
          offsetX,
          offsetZ,
          0.02,
          true,
        );
      }

      // Frame both the entire build plate AND the full model height with generous breathing room
      const framedH = Math.max(subjectHeightUnit, bedH * 0.55);
      _box3.set(
        _boxMin.set(-bedW / 2, 0, -bedD / 2),
        _boxMax.set(bedW / 2, framedH, bedD / 2),
      );
      _box3.getCenter(ctx.lastModelCenter);
      const sz = _box3.getSize(_vec3A);
      ctx.lastModelRadius = Math.max(8, sz.length() * 0.58);

      const autoKey = `printer__${printer.id}__${printer.widthMm}x${printer.depthMm}x${printer.heightMm}__${
        showExternalStl ? externalStl?.fileName : model.title
      }`;
      if (lastAutoFramedKeyRef.current !== autoKey) {
        lastAutoFramedKeyRef.current = autoKey;
        ctx.fitCameraPreset('iso', true);
      } else {
        ctx.requestRender();
      }
      return;
    }

    // STUDIO OR ASSEMBLY MODE (1 unit = 1 stud)
    studioGrid.visible = true;
    shadowDisc.visible = true;
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = 75;
      scene.fog.far = 230;
    }

    const gridW = model.finalGrid.width;
    const gridD = model.finalGrid.depth;
    const gridH = model.finalGrid.height;
    const halfW = gridW / 2;
    const halfD = gridD / 2;

    const maxLayerAllowed =
      mode === 'assembly'
        ? activeLayer
        : visibleMaxLayer !== undefined
          ? visibleMaxLayer
          : gridH - 1;

    const footSpan = Math.max(gridW, gridD) * 1.35;
    shadowDisc.scale.set(footSpan / 18, footSpan / 18, 1);

    const batchBricks: Array<{ brick: Brick; dim: boolean }> = [];
    let highlightedBrick: Brick | null = null;
    let animateHighlighted = false;

    for (const brick of model.bricks) {
      if (brick.y > maxLayerAllowed) continue;

      if (mode === 'assembly' && brick.y === activeLayer) {
        if (brick.indexInLayer > activeBrickIndex) continue;
        if (brick.indexInLayer === activeBrickIndex) {
          highlightedBrick = brick;
          animateHighlighted = true;
          continue;
        }
      }

      if (selectedBrickId && brick.id === selectedBrickId && !highlightedBrick) {
        highlightedBrick = brick;
        continue;
      }

      batchBricks.push({
        brick,
        dim: mode === 'assembly' && brick.y < activeLayer,
      });
    }

    // Draw all non-highlighted bricks in 3 draw calls total (bodies + studs + seams)!
    addInstancedBricks(batchBricks, 1, halfW, halfD, 0, true);

    // Draw the single active highlighted brick with crisp vermilion outline + smooth drop-in animation
    if (highlightedBrick) {
      const col = getColorById(highlightedBrick.colorId);
      const hlMat = new THREE.MeshStandardMaterial({
        color: col.hex,
        roughness: 0.25,
        metalness: 0.04,
        emissive: new THREE.Color('#D9381E'),
        emissiveIntensity: 0.16,
      });

      const bGroup = new THREE.Group();
      const bw = highlightedBrick.sizeX - BRICK_GAP;
      const bd = highlightedBrick.sizeZ - BRICK_GAP;
      const bh = BRICK_HEIGHT_RATIO - 0.015;

      const bodyMesh = new THREE.Mesh(unitBoxGeo, hlMat);
      bodyMesh.scale.set(bw, bh, bd);
      bodyMesh.position.set(0, BRICK_HEIGHT_RATIO / 2, 0);
      bodyMesh.userData.brick = highlightedBrick;
      bGroup.add(bodyMesh);
      ctx.pickHighlightMesh = bodyMesh;

      const hlEdges = new THREE.LineSegments(unitEdgeGeo, highlightLineMat);
      hlEdges.scale.set(bw + 0.04, bh + 0.04, bd + 0.04);
      hlEdges.position.set(0, BRICK_HEIGHT_RATIO / 2, 0);
      bGroup.add(hlEdges);

      for (let sx = 0; sx < highlightedBrick.sizeX; sx++) {
        for (let sz = 0; sz < highlightedBrick.sizeZ; sz++) {
          const stud = new THREE.Mesh(unitStudGeo, hlMat);
          stud.position.set(
            sx - (highlightedBrick.sizeX - 1) / 2,
            BRICK_HEIGHT_RATIO + STUD_HEIGHT_RATIO / 2 - 0.01,
            sz - (highlightedBrick.sizeZ - 1) / 2,
          );
          bGroup.add(stud);
        }
      }

      // Render protruding vertical dovetail tabs & recessed slot markers on the active highlighted brick
      if (highlightedBrick.sideLocks.length > 0) {
        const halfGap = BRICK_GAP / 2;
        const slotBottomH = 0.27;
        const lockH = BRICK_HEIGHT_RATIO - slotBottomH - 0.02;
        for (const lock of highlightedBrick.sideLocks) {
          const isTab = lock.kind === 'tab';
          const lockMesh = new THREE.Mesh(unitDovetailGeo, isTab ? hlMat : slotMarkerMat);
          let lx = 0;
          let lz = 0;
          let rotY = 0;
          if (lock.dir === 'z+') {
            lx = lock.offset + 0.5 - highlightedBrick.sizeX / 2;
            lz = highlightedBrick.sizeZ / 2 - halfGap;
            rotY = 0;
          } else if (lock.dir === 'z-') {
            lx = lock.offset + 0.5 - highlightedBrick.sizeX / 2;
            lz = -highlightedBrick.sizeZ / 2 + halfGap;
            rotY = Math.PI;
          } else if (lock.dir === 'x+') {
            lx = highlightedBrick.sizeX / 2 - halfGap;
            lz = lock.offset + 0.5 - highlightedBrick.sizeZ / 2;
            rotY = Math.PI / 2;
          } else {
            lx = -highlightedBrick.sizeX / 2 + halfGap;
            lz = lock.offset + 0.5 - highlightedBrick.sizeZ / 2;
            rotY = -Math.PI / 2;
          }
          lockMesh.position.set(lx, slotBottomH, lz);
          lockMesh.rotation.set(0, rotY, 0);
          lockMesh.scale.set(isTab ? 1 : 0.92, lockH, isTab ? 1 : 0.18);
          bGroup.add(lockMesh);
        }
      }

      const targetX = highlightedBrick.x + highlightedBrick.sizeX / 2 - halfW;
      const targetY = highlightedBrick.y * BRICK_HEIGHT_RATIO;
      const targetZ = highlightedBrick.z + highlightedBrick.sizeZ / 2 - halfD;
      bGroup.position.set(targetX, targetY, targetZ);

      if (animateHighlighted && !ctx.isSoftwareGl) {
        const dropOffset = 1.5;
        bGroup.position.y = targetY + dropOffset;
        ctx.activeAnimBrick = { group: bGroup, targetY, currentOffset: dropOffset };
      }

      modelGroup.add(bGroup);
    }

    _box3.set(
      _boxMin.set(-halfW, 0, -halfD),
      _boxMax.set(halfW, gridH * BRICK_HEIGHT_RATIO, halfD),
    );
    _box3.getCenter(ctx.lastModelCenter);
    const size = _box3.getSize(_vec3A);
    ctx.lastModelRadius = Math.max(4, size.length() * 0.54);

    const autoKey = `${mode}__${model.title}__${gridW}x${gridH}x${gridD}`;
    if (lastAutoFramedKeyRef.current !== autoKey) {
      lastAutoFramedKeyRef.current = autoKey;
      ctx.fitCameraPreset(gridH === 1 ? 'top' : 'iso', true);
    } else {
      ctx.requestRender();
    }
  }, [
    model,
    mode,
    visibleMaxLayer,
    activeLayer,
    activeBrickIndex,
    selectedBrickId,
    printer,
    externalStl,
    showExternalStl,
  ]);

  useEffect(() => {
    if (!cameraTrigger || !sceneCtxRef.current) return;
    sceneCtxRef.current.fitCameraPreset(cameraTrigger.preset, false);
  }, [cameraTrigger]);

  return (
    <div
      className="relative w-full h-full min-h-[340px] bg-[#EFEFEA] select-none overflow-hidden"
      data-testid={testId}
      data-model-title={model.title}
      data-brick-count={model.stats.brickCount}
    >
      <div ref={mountRef} className="w-full h-full" />

      {webglLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#EFEFEA]/95 text-center p-6">
          <div className="max-w-sm">
            <p className="font-display font-semibold text-[#1E2022]">
              3B sahne bağlamı geçici olarak duraklatıldı
            </p>
            <p className="text-sm text-[#5C6166] mt-1">
              Sayfayı yenileyerek 3B görünümü yeniden başlatabilirsiniz.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
