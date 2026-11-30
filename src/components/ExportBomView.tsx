import { useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  Box,
  Download,
  Eye,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { getColorOrDefault } from '../engine/palette';
import {
  generateBrickPlateStl,
  generateMonolithicStl,
} from '../engine/stlGenerator';
import type {
  BomEntry,
  Brick,
  BrickPrintSettings,
  VoxelModel,
} from '../engine/types';
import { triggerDownload } from '../utils/browserImage';

interface ExportBomViewProps {
  monolithicModel: VoxelModel;
  bricks: Brick[];
  bom: BomEntry[];
  hasMonolithicOverhangs: boolean;
  autoSupportEnabled: boolean;
  onAutoSupportChange: (enabled: boolean) => void;
  printSettings: BrickPrintSettings;
  onPrintSettingsChange: (next: BrickPrintSettings) => void;
  onPreviewStl: (buffer: ArrayBuffer, fileName: string) => void;
}

interface ColorPlateSummary {
  colorId: string;
  colorName: string;
  hex: string;
  bricks: Brick[];
  totalStuds: number;
}

export default function ExportBomView({
  monolithicModel,
  bricks,
  bom,
  hasMonolithicOverhangs,
  autoSupportEnabled,
  onAutoSupportChange,
  printSettings,
  onPrintSettingsChange,
  onPreviewStl,
}: ExportBomViewProps) {
  const [exportingZip, setExportingZip] = useState(false);

  const colorPlates = useMemo<ColorPlateSummary[]>(() => {
    const map = new Map<string, Brick[]>();
    for (const b of bricks) {
      const key = b.isSupport ? 'light_gray' : b.colorId;
      let arr = map.get(key);
      if (!arr) {
        arr = [];
        map.set(key, arr);
      }
      arr.push(b);
    }

    return [...map.entries()]
      .map(([colorId, list]) => {
        const col = getColorOrDefault(colorId);
        const totalStuds = list.reduce((acc, b) => acc + b.spanX * b.spanZ, 0);
        return {
          colorId,
          colorName: col.name,
          hex: col.hex,
          bricks: list,
          totalStuds,
        };
      })
      .sort((a, b) => b.bricks.length - a.bricks.length);
  }, [bricks]);

  const monolithicDims = useMemo(() => {
    const s = printSettings.monolithicVoxelMm;
    return {
      w: monolithicModel.width * s,
      d: monolithicModel.depth * s,
      h: monolithicModel.height * s,
    };
  }, [monolithicModel, printSettings.monolithicVoxelMm]);

  const handleDownloadColorPlate = (plate: ColorPlateSummary) => {
    const buf = generateBrickPlateStl(
      plate.bricks,
      printSettings,
      `Brick'kitchen - ${plate.colorName}`
    );
    triggerDownload(buf, `brick-tabla-${plate.colorId}.stl`, 'model/stl');
  };

  const handlePreviewColorPlate = (plate: ColorPlateSummary) => {
    const buf = generateBrickPlateStl(
      plate.bricks,
      printSettings,
      `Brick'kitchen - ${plate.colorName}`
    );
    onPreviewStl(buf, `brick-tabla-${plate.colorId}.stl`);
  };

  const handleDownloadAllZip = async () => {
    if (colorPlates.length === 0) return;
    setExportingZip(true);
    try {
      const zip = new JSZip();
      for (const plate of colorPlates) {
        const buf = generateBrickPlateStl(
          plate.bricks,
          printSettings,
          `Brick'kitchen - ${plate.colorName}`
        );
        zip.file(`tablalar/brick-tabla-${plate.colorId}.stl`, buf);
      }

      // Add Turkish CSV BOM
      const csvRows = [
        'Renk,Olcu,Adet',
        ...bom.map((row) => `"${row.colorName}","${row.sizeLabel}",${row.count}`),
      ];
      zip.file('parca-listesi-bom.csv', '\uFEFF' + csvRows.join('\n'));

      const blob = await zip.generateAsync({ type: 'blob' });
      triggerDownload(blob, 'brick-kitchen-tum-tablalar.zip', 'application/zip');
    } finally {
      setExportingZip(false);
    }
  };

  const handleDownloadMonolithic = () => {
    const buf = generateMonolithicStl(
      monolithicModel,
      printSettings.monolithicVoxelMm,
      `Brick'kitchen Tek Parca`
    );
    triggerDownload(
      buf,
      `brick-kitchen-tek-parca${autoSupportEnabled ? '-destekli' : ''}.stl`,
      'model/stl'
    );
  };

  const handlePreviewMonolithic = () => {
    const buf = generateMonolithicStl(
      monolithicModel,
      printSettings.monolithicVoxelMm,
      `Brick'kitchen Tek Parca`
    );
    onPreviewStl(
      buf,
      `brick-kitchen-tek-parca${autoSupportEnabled ? '-destekli' : ''}.stl`
    );
  };

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-6 pb-8">
      {/* Two Print Mode Cards Side-by-Side */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* MODE A: Parçalı Brick Baskısı */}
        <section className="flex flex-col rounded-xl border border-[#E4E4E0] bg-white p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#D94826]">
                <Layers className="h-4 w-4" />
                <span>Mod A · Parçalı Brick Baskısı</span>
              </div>
              <h2 className="mt-1 font-display text-xl font-semibold text-[#18181B]">
                Renk Bazlı Yazıcı Tablaları
              </h2>
              <p className="mt-1 text-sm text-[#57534E]">
                Tuğlalar gerçek geçme çıkıntıları (stud) ve kenetlenen standart boyutlarla her renk için ayrı tablalara dizilir.
              </p>
            </div>
          </div>

          {/* Tolerance & Brick Scale Controls */}
          <div className="mt-5 grid grid-cols-1 gap-4 rounded-lg bg-[#F6F6F3] p-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="tol-slider" className="font-medium text-[#18181B]">
                  Yazıcı Toleransı
                </label>
                <span className="font-mono font-semibold text-[#18181B] tabular-nums">
                  {printSettings.toleranceMm.toFixed(2)} mm
                </span>
              </div>
              <input
                id="tol-slider"
                type="range"
                min={0.05}
                max={0.35}
                step={0.05}
                value={printSettings.toleranceMm}
                onChange={(e) =>
                  onPrintSettingsChange({
                    ...printSettings,
                    toleranceMm: Number(e.target.value),
                  })
                }
                className="studio-slider mt-2 w-full"
              />
              <p className="mt-1 text-[11px] text-[#57534E]">
                Sıkı geçme için 0.10 mm, rahat montaj için 0.20 mm seçin.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="pitch-select" className="font-medium text-[#18181B]">
                  Tuğla Ölçeği
                </label>
                <span className="font-mono font-semibold text-[#18181B] tabular-nums">
                  {printSettings.pitchMm.toFixed(0)} mm
                </span>
              </div>
              <div className="mt-2 flex gap-1.5" id="pitch-select">
                {[
                  { label: 'Kompakt (6 mm)', pitch: 6.0, h: 7.2 },
                  { label: 'Standart (8 mm)', pitch: 8.0, h: 9.6 },
                ].map((opt) => (
                  <button
                    key={opt.pitch}
                    type="button"
                    onClick={() =>
                      onPrintSettingsChange({
                        ...printSettings,
                        pitchMm: opt.pitch,
                        brickHeightMm: opt.h,
                      })
                    }
                    className={`flex-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      printSettings.pitchMm === opt.pitch
                        ? 'border-[#18181B] bg-[#18181B] text-white'
                        : 'border-[#E4E4E0] bg-white text-[#57534E] hover:text-[#18181B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Per-Color Plates List */}
          <div className="mt-5 flex-1 divide-y divide-[#EFEFEA] border-y border-[#EFEFEA]">
            {colorPlates.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#57534E]">
                Henüz parça bulunmuyor. Bir örnek seçin veya piksel editörde çizim yapın.
              </p>
            ) : (
              colorPlates.map((plate) => (
                <div
                  key={plate.colorId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="h-5 w-5 rounded border border-black/15 shrink-0"
                      style={{ backgroundColor: plate.hex }}
                    />
                    <div>
                      <p className="text-sm font-medium text-[#18181B]">{plate.colorName}</p>
                      <p className="font-mono text-xs text-[#57534E] tabular-nums">
                        {plate.bricks.length} tuğla · {plate.totalStuds} stud
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePreviewColorPlate(plate)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E0] px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F4F4F0] whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Yazıcıda Önizle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadColorPlate(plate)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#18181B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>STL</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="mt-5">
            <button
              type="button"
              disabled={colorPlates.length === 0 || exportingZip}
              onClick={handleDownloadAllZip}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#D94826] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C13D1E] disabled:opacity-45 transition-colors"
            >
              <Archive className="h-4 w-4" />
              <span>
                {exportingZip
                  ? 'Tablalar Paketleniyor...'
                  : `Tüm Renk Tablalarını ve Parça Listesini İndir (.zip)`}
              </span>
            </button>
          </div>
        </section>

        {/* MODE B: Tek Parça Monolitik Baskı */}
        <section className="flex flex-col justify-between rounded-xl border border-[#E4E4E0] bg-white p-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#57534E]">
              <Box className="h-4 w-4 text-[#18181B]" />
              <span>Mod B · Tek Parça (Brick Mantığı Olmadan)</span>
            </div>
            <h2 className="mt-1 font-display text-xl font-semibold text-[#18181B]">
              Tek Parça Yekpare Baskı (Monolitik STL)
            </h2>
            <p className="mt-1 text-sm text-[#57534E]">
              Modeli tuğlalara bölmeden ve stud çıkıntısı eklemeden doğrudan tek seferde basılabilir yekpare 3B STL olarak alın.
            </p>

            {/* Scale Slider */}
            <div className="mt-5 rounded-lg bg-[#F6F6F3] p-4">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="mono-voxel-slider" className="flex items-center gap-1.5 font-medium text-[#18181B]">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#57534E]" />
                  <span>Voksel Boyutu (Model Ölçeği)</span>
                </label>
                <span className="font-mono font-semibold text-[#18181B] tabular-nums">
                  {printSettings.monolithicVoxelMm.toFixed(1)} mm
                </span>
              </div>
              <input
                id="mono-voxel-slider"
                type="range"
                min={3}
                max={12}
                step={0.5}
                value={printSettings.monolithicVoxelMm}
                onChange={(e) =>
                  onPrintSettingsChange({
                    ...printSettings,
                    monolithicVoxelMm: Number(e.target.value),
                  })
                }
                className="studio-slider mt-2.5 w-full"
              />
            </div>

            {/* Clean Monolithic Spec Summary */}
            <dl className="mt-5 divide-y divide-[#EFEFEA] border-y border-[#EFEFEA] text-sm">
              <div className="flex items-center justify-between py-3">
                <dt className="text-[#57534E]">Baskı Ölçüleri (G × D × Y)</dt>
                <dd className="font-mono font-semibold text-[#18181B] tabular-nums">
                  {monolithicDims.w.toFixed(0)} × {monolithicDims.d.toFixed(0)} × {monolithicDims.h.toFixed(0)} mm
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[#57534E]">Havada Kalan Parça Desteği</dt>
                <dd className="font-medium text-[#18181B]">
                  {hasMonolithicOverhangs ? (
                    <button
                      type="button"
                      onClick={() => onAutoSupportChange(!autoSupportEnabled)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        autoSupportEnabled
                          ? 'bg-[#18181B] text-white'
                          : 'border border-[#D94826] text-[#D94826] hover:bg-[#D94826]/10'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{autoSupportEnabled ? 'Destek Eklendi' : 'Destek Ekle'}</span>
                    </button>
                  ) : (
                    'Gerekmiyor'
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[#57534E]">Üst Geçme Çıkıntıları (Stud)</dt>
                <dd className="font-medium text-[#18181B]">Yok — Düz Yekpare Yüzey</dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[#57534E]">Aktif Voksel Sayısı</dt>
                <dd className="font-mono font-semibold text-[#18181B] tabular-nums">
                  {monolithicModel.voxels.length}
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={monolithicModel.voxels.length === 0}
              onClick={handlePreviewMonolithic}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-[#18181B] bg-white px-4 py-2.5 text-sm font-semibold text-[#18181B] hover:bg-[#F4F4F0] disabled:opacity-45 transition-colors"
            >
              <Eye className="h-4 w-4" />
              <span>Yazıcıda Önizle</span>
            </button>
            <button
              type="button"
              disabled={monolithicModel.voxels.length === 0}
              onClick={handleDownloadMonolithic}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#18181B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#27272A] disabled:opacity-45 transition-colors"
            >
              <Download className="h-4 w-4" />
              <span>Tek Parça STL İndir</span>
            </button>
          </div>
        </section>
      </div>

      {/* Full Bill of Materials (Parça Listesi) Table */}
      <section className="rounded-xl border border-[#E4E4E0] bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#EFEFEA] pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#18181B]">
              Parça Listesi (BOM)
            </h2>
            <p className="mt-0.5 text-xs text-[#57534E]">
              Birleştirilmiş standart brick ölçüleri ve renk bazlı toplam adetler
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#57534E] font-mono tabular-nums">
            <span>{bom.length} farklı parça tipi</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#18181B]">Toplam {bricks.length} tuğla</span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#EFEFEA] text-xs font-medium text-[#57534E]">
                <th className="py-2.5 pr-4">Renk</th>
                <th className="py-2.5 px-4">Tuğla Ölçüsü</th>
                <th className="py-2.5 px-4 text-right">Adet</th>
                <th className="py-2.5 pl-4 text-right">Toplam Stud</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4F4F0]">
              {bom.map((entry) => (
                <tr key={`${entry.colorId}-${entry.sizeLabel}-${entry.isSupport ? 's' : 'n'}`}>
                  <td className="py-2.5 pr-4">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-4 w-4 rounded-xs border border-black/15 shrink-0"
                        style={{ backgroundColor: entry.hex }}
                      />
                      <span className="font-medium text-[#18181B]">{entry.colorName}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-[#18181B] tabular-nums">
                    {entry.sizeLabel} Brick
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#18181B] tabular-nums">
                    {entry.count}
                  </td>
                  <td className="py-2.5 pl-4 text-right font-mono text-xs text-[#57534E] tabular-nums">
                    {entry.count * entry.spanA * entry.spanB}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
