import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Layers,
  Upload,
} from 'lucide-react';
import {
  PRINTER_BEDS,
  generateBrickPlateStl,
  generateMonolithicStl,
  parseAndAnalyzeStl,
} from '../engine/stlGenerator';
import type {
  Brick,
  BrickPrintSettings,
  PrinterBed,
  StlAnalysis,
  VoxelModel,
} from '../engine/types';

interface StlPrinterPreviewProps {
  initialStl: { buffer: ArrayBuffer; fileName: string } | null;
  model: VoxelModel;
  bricks: Brick[];
  printSettings: BrickPrintSettings;
}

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

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} dk`;
  return `${h} sa ${m} dk`;
}

export default function StlPrinterPreview({
  initialStl,
  model,
  bricks,
  printSettings,
}: StlPrinterPreviewProps) {
  const [selectedBedId, setSelectedBedId] = useState<string>(PRINTER_BEDS[1].id);
  const [loadedFile, setLoadedFile] = useState<{ buffer: ArrayBuffer; fileName: string } | null>(
    initialStl
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);

  const bed: PrinterBed =
    PRINTER_BEDS.find((b) => b.id === selectedBedId) ?? PRINTER_BEDS[1];

  // Sync incoming preview handoff or default to current model's monolithic STL
  useEffect(() => {
    if (initialStl) {
      setLoadedFile(initialStl);
      setParseError(null);
    } else if (!loadedFile && model.voxels.length > 0) {
      const buf = generateMonolithicStl(model, printSettings.monolithicVoxelMm);
      setLoadedFile({
        buffer: buf,
        fileName: 'brick-kitchen-tek-parca.stl',
      });
    }
  }, [initialStl]);

  const analysis: StlAnalysis | null = useMemo(() => {
    if (!loadedFile) return null;
    try {
      setParseError(null);
      return parseAndAnalyzeStl(loadedFile.buffer, loadedFile.fileName, bed);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'STL dosyası okunamadı.');
      return null;
    }
  }, [loadedFile, bed]);

  const sceneCtxRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    bedGroup: THREE.Group;
    meshGroup: THREE.Group;
    requestRender: () => void;
  } | null>(null);

  // Initialize Three.js printer bed viewport ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));

    const w = Math.max(300, container.clientWidth);
    const h = Math.max(260, container.clientHeight);
    renderer.setSize(w, h);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EAEAE4');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, w / h, 1, 2000);
    camera.position.set(220, 210, 260);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 35, 0);

    scene.add(new THREE.HemisphereLight('#F0F6FF', '#DDD8CE', 0.85));
    const dir = new THREE.DirectionalLight('#FFF7EC', 1.35);
    dir.position.set(200, 320, 220);
    scene.add(dir);
    const rim = new THREE.DirectionalLight('#D8E8FF', 0.5);
    rim.position.set(-200, 150, -180);
    scene.add(rim);

    const bedGroup = new THREE.Group();
    const meshGroup = new THREE.Group();
    scene.add(bedGroup);
    scene.add(meshGroup);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;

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
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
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

    sceneCtxRef.current = { scene, camera, controls, bedGroup, meshGroup, requestRender };
    const onChange = () => requestRender();
    controls.addEventListener('change', onChange);

    const ro = new ResizeObserver(() => {
      const cw = Math.max(200, container.clientWidth);
      const ch = Math.max(200, container.clientHeight);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch);
      requestRender();
    });
    ro.observe(container);
    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('change', onChange);
      controls.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneCtxRef.current = null;
    };
  }, []);

  // Update build plate & STL mesh whenever bed or analysis changes
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    const { bedGroup, meshGroup, camera, controls, requestRender } = ctx;

    const clearGroup = (g: THREE.Group) => {
      while (g.children.length > 0) {
        const child = g.children.pop()!;
        child.traverse((o) => {
          if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
          const m = (o as THREE.Mesh).material;
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else if (m) m.dispose();
        });
      }
    };

    clearGroup(bedGroup);
    clearGroup(meshGroup);

    // 1. PEI textured build plate + perimeter volume frame
    const plateGeo = new THREE.BoxGeometry(bed.widthMm, 4, bed.depthMm);
    const plateMat = new THREE.MeshStandardMaterial({
      color: '#2B2F36',
      roughness: 0.62,
      metalness: 0.25,
    });
    const plate = new THREE.Mesh(plateGeo, plateMat);
    plate.position.set(0, -2.05, 0);
    bedGroup.add(plate);

    // 10mm build plate grid lines on top of plate
    const gridDivs = Math.max(10, Math.round(bed.widthMm / 10));
    const grid = new THREE.GridHelper(bed.widthMm, gridDivs, '#525866', '#3A3F4A');
    grid.position.y = 0.05;
    bedGroup.add(grid);

    // Build volume wireframe cage
    const volBox = new THREE.BoxGeometry(bed.widthMm, bed.heightMm, bed.depthMm);
    const volEdges = new THREE.EdgesGeometry(volBox);
    volBox.dispose();
    const cageColor = analysis && !analysis.fitsBed ? '#DC2626' : '#9CA3AF';
    const cage = new THREE.LineSegments(
      volEdges,
      new THREE.LineBasicMaterial({ color: cageColor, transparent: true, opacity: 0.55 })
    );
    cage.position.set(0, bed.heightMm / 2, 0);
    bedGroup.add(cage);

    // 2. Render parsed STL mesh centered on build plate at Y = 0 (convert STL Z-up -> Three.js Y-up)
    if (analysis && analysis.triangleCount > 0) {
      const geo = new THREE.BufferGeometry();
      const srcPos = analysis.positions;
      const srcNorm = analysis.normals;
      const convertedPos = new Float32Array(srcPos.length);
      const convertedNorm = new Float32Array(srcNorm.length);

      const cx = (analysis.minBounds[0] + analysis.maxBounds[0]) / 2;
      const cy = (analysis.minBounds[1] + analysis.maxBounds[1]) / 2;
      const minZ = analysis.minBounds[2];

      for (let i = 0; i < srcPos.length; i += 3) {
        // STL (x, y, z) -> Three.js (x - cx, z - minZ, -(y - cy))
        convertedPos[i] = srcPos[i] - cx;
        convertedPos[i + 1] = srcPos[i + 2] - minZ;
        convertedPos[i + 2] = -(srcPos[i + 1] - cy);

        convertedNorm[i] = srcNorm[i];
        convertedNorm[i + 1] = srcNorm[i + 2];
        convertedNorm[i + 2] = -srcNorm[i + 1];
      }

      geo.setAttribute('position', new THREE.BufferAttribute(convertedPos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(convertedNorm, 3));
      geo.computeBoundingSphere();

      const meshMat = new THREE.MeshPhysicalMaterial({
        color: analysis.fitsBed ? '#D94826' : '#DC2626',
        roughness: 0.34,
        metalness: 0.04,
        clearcoat: 0.2,
      });
      const stlMesh = new THREE.Mesh(geo, meshMat);
      meshGroup.add(stlMesh);
    }

    const camDist = Math.max(bed.widthMm, bed.depthMm) * 1.18;
    camera.position.set(camDist * 0.85, camDist * 0.78, camDist * 0.95);
    controls.target.set(0, Math.min(bed.heightMm * 0.35, (analysis?.heightMm ?? 40) * 0.5), 0);
    controls.update();
    requestRender();
  }, [bed, analysis]);

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      setLoadedFile({ buffer: buf, fileName: file.name });
    } catch {
      setParseError('STL dosyası okunurken bir hata oluştu.');
    }
  };

  const loadCurrentMonolithic = () => {
    if (model.voxels.length === 0) return;
    const buf = generateMonolithicStl(model, printSettings.monolithicVoxelMm);
    setLoadedFile({
      buffer: buf,
      fileName: 'brick-kitchen-tek-parca.stl',
    });
  };

  const loadCurrentBrickPlate = () => {
    if (bricks.length === 0) return;
    const buf = generateBrickPlateStl(bricks, printSettings, "Brick'kitchen Tum Tuglalar");
    setLoadedFile({
      buffer: buf,
      fileName: 'brick-kitchen-tum-tuglalar-tabla.stl',
    });
  };

  return (
    <div className="mx-auto flex h-full max-w-[1360px] flex-col gap-5 lg:flex-row">
      {/* Left Control & Analysis Sidebar */}
      <aside className="flex w-full flex-col gap-5 lg:w-[350px] shrink-0">
        {/* Load STL Panel */}
        <section className="rounded-xl border border-[#E4E4E0] bg-white p-5">
          <h2 className="font-display text-base font-semibold text-[#18181B]">
            STL Yazıcı Önizleme
          </h2>
          <p className="mt-1 text-xs text-[#57534E]">
            Oluşturduğunuz modeli veya bilgisayarınızdaki herhangi bir <code className="font-mono">.stl</code> dosyasını yazıcı tablasında kontrol edin.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".stl"
            className="hidden"
            onChange={(e) => {
              handleFileUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#D94826] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C13D1E] transition-colors"
          >
            <Upload className="h-4 w-4" />
            <span>Bilgisayardan .STL Seç</span>
          </button>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={loadCurrentMonolithic}
              disabled={model.voxels.length === 0}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E0] px-2.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F4F4F0] disabled:opacity-40 whitespace-nowrap"
            >
              <Box className="h-3.5 w-3.5" />
              <span>Tek Parça Yükle</span>
            </button>
            <button
              type="button"
              onClick={loadCurrentBrickPlate}
              disabled={bricks.length === 0}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E0] px-2.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F4F4F0] disabled:opacity-40 whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Brick Tablası</span>
            </button>
          </div>
        </section>

        {/* Printer Bed Selector */}
        <section className="rounded-xl border border-[#E4E4E0] bg-white p-5">
          <label htmlFor="printer-bed-select" className="block font-display text-sm font-semibold text-[#18181B]">
            3D Yazıcı Tabla Boyutu
          </label>
          <select
            id="printer-bed-select"
            value={selectedBedId}
            onChange={(e) => setSelectedBedId(e.target.value)}
            className="mt-2.5 w-full rounded-lg border border-[#D4D4CE] bg-[#F9F9F7] px-3 py-2 text-sm text-[#18181B]"
          >
            {PRINTER_BEDS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </section>

        {/* Analysis Metrics */}
        <section className="flex-1 rounded-xl border border-[#E4E4E0] bg-white p-5">
          <h3 className="font-display text-sm font-semibold text-[#18181B]">Baskı Analizi</h3>

          {parseError && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {analysis ? (
            <div className="mt-3">
              {/* Bed Fit Status (Explicit Icon + Label — never color alone) */}
              <div
                data-testid="stl-fit-status"
                className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs font-medium ${
                  analysis.fitsBed
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }`}
              >
                {analysis.fitsBed ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                )}
                <div>
                  <p>
                    {analysis.fitsBed
                      ? 'Model yazıcı tablasına sorunsuz sığıyor'
                      : `Tabladan taşıyor (${analysis.overflowAxes.join(', ')} ekseni)`}
                  </p>
                  <p className="mt-0.5 font-normal opacity-80 truncate max-w-[240px]">
                    {analysis.fileName}
                  </p>
                </div>
              </div>

              <dl className="mt-4 divide-y divide-[#EFEFEA] text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Ölçüler (G × D × Y)</dt>
                  <dd className="font-mono font-semibold text-[#18181B] tabular-nums">
                    {analysis.widthMm.toFixed(1)} × {analysis.depthMm.toFixed(1)} × {analysis.heightMm.toFixed(1)} mm
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Model Hacmi</dt>
                  <dd className="font-mono font-semibold text-[#18181B] tabular-nums">
                    {analysis.volumeCm3.toFixed(2)} cm³
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Tahmini Filament (PLA)</dt>
                  <dd className="font-mono font-semibold text-[#18181B] tabular-nums">
                    ~{analysis.filamentGrams.toFixed(1)} g
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Tahmini Baskı Süresi</dt>
                  <dd className="font-mono font-semibold text-[#18181B] tabular-nums">
                    ~{formatDuration(analysis.estimatedMinutes)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Üçgen Sayısı</dt>
                  <dd className="font-mono text-[#57534E] tabular-nums">
                    {analysis.triangleCount.toLocaleString('tr-TR')}
                  </dd>
                </div>
              </dl>
            </div>
          ) : (
            <p className="mt-3 text-xs text-[#57534E]">
              Analiz için bir STL dosyası seçin veya yukarıdaki butonlardan mevcut modeli yükleyin.
            </p>
          )}
        </section>
      </aside>

      {/* Right 3D Printer Bed Canvas */}
      <div
        className="relative min-h-[460px] flex-1 overflow-hidden rounded-xl border border-[#E4E4E0] bg-[#EAEAE4]"
        data-testid="stl-printer-viewport"
      >
        <div ref={mountRef} className="h-full w-full" />
        <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 text-xs text-[#57534E]">
          <span className="font-medium text-[#18181B]">{bed.name}</span>
          <span aria-hidden="true">·</span>
          <span>Sürükleyerek 360° döndürün, tekerlekle yakınlaştırın</span>
        </div>
      </div>
    </div>
  );
}
