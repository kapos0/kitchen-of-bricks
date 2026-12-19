import { getColorById } from './palette';
import { buildBom } from './voxelEngine';
import { buildDovetailSvgPolygon } from './utils';
import { CREATOR_INFO } from '../config/creator';
import { getLocalizedColorName, type Language } from '../i18n/catalog';
import type { BuiltModel } from './types';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHexColor(hex: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(hex) ? hex : '#B8BCBF';
}

function sanitizeCsvField(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Generates a UTF-8 with BOM CSV Bill of Materials (BOM) in Turkish or English.
 */
export function generateBomCsv(model: BuiltModel, lang: Language = 'tr'): string {
  const isEn = lang === 'en';
  const header = isEn
    ? ['Color', 'Hex Code', 'Brick Size', 'Quantity', 'Studs per Brick', 'Total Studs', 'Est. PLA (g)']
    : [
        'Renk',
        'Renk Kodu',
        'Parça Ölçüsü',
        'Adet',
        'Parça Başına Çivi',
        'Toplam Çivi',
        'Tahmini PLA (g)',
      ];
  const rows = model.bom.map((entry) => {
    const colorName = getLocalizedColorName(entry.colorId, entry.colorName, lang);
    const typeLabel = isEn ? entry.typeLabel.replace(/ \(Kilitli\)$/, ' (Locked)') : entry.typeLabel;
    return [
      sanitizeCsvField(colorName),
      sanitizeCsvField(entry.hex),
      sanitizeCsvField(typeLabel),
      String(entry.count),
      String(entry.studsPerBrick),
      String(entry.count * entry.studsPerBrick),
      entry.estimatedGramsPla.toFixed(1),
    ];
  });
  const totalRow = [
    isEn ? '"TOTAL"' : '"TOPLAM"',
    '-',
    isEn ? `${model.stats.colorCount} colors` : `${model.stats.colorCount} renk`,
    String(model.stats.brickCount),
    '-',
    String(model.stats.voxelCount),
    model.stats.estimatedGramsPla.toFixed(1),
  ];
  return '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';')), totalRow.join(';')].join('\n');
}

/**
 * Generates a standalone, cleanly styled, print-to-PDF HTML assembly booklet
 * with cover summary, full BOM table, and SVG top-down 2D layer grids for every layer.
 */
export function generatePrintableBookletHtml(model: BuiltModel, lang: Language = 'tr'): string {
  const isEn = lang === 'en';
  const cellSize = 26;
  const pad = 28;
  const svgW = model.finalGrid.width * cellSize + pad * 2;
  const svgH = model.finalGrid.depth * cellSize + pad * 2;

  const layersHtml = model.layers
    .map((layerBricks, layerIndex) => {
      if (layerBricks.length === 0) return '';
      const layerBom = buildBom(layerBricks, model.pitchMm, model.toleranceMm, model.printProfile, lang);

      // Build coordinate ticks & grid background
      let gridLines = '';
      for (let x = 0; x <= model.finalGrid.width; x++) {
        const px = pad + x * cellSize;
        gridLines += `<line x1="${px}" y1="${pad}" x2="${px}" y2="${pad + model.finalGrid.depth * cellSize}" stroke="#E5E5E0" stroke-width="1"/>`;
        if (x < model.finalGrid.width) {
          gridLines += `<text x="${px + cellSize / 2}" y="${pad - 8}" text-anchor="middle" font-size="10" fill="#7A7F85" font-family="monospace">${x + 1}</text>`;
        }
      }
      for (let z = 0; z <= model.finalGrid.depth; z++) {
        const py = pad + z * cellSize;
        gridLines += `<line x1="${pad}" y1="${py}" x2="${pad + model.finalGrid.width * cellSize}" y2="${py}" stroke="#E5E5E0" stroke-width="1"/>`;
        if (z < model.finalGrid.depth) {
          gridLines += `<text x="${pad - 10}" y="${py + cellSize / 2 + 4}" text-anchor="end" font-size="10" fill="#7A7F85" font-family="monospace">${z + 1}</text>`;
        }
      }

      // Draw previous layer subtle ghost silhouette
      let ghostRects = '';
      if (layerIndex > 0) {
        for (const prev of model.layers[layerIndex - 1]) {
          const rx = pad + prev.x * cellSize;
          const ry = pad + prev.z * cellSize;
          ghostRects += `<rect x="${rx}" y="${ry}" width="${prev.sizeX * cellSize}" height="${prev.sizeZ * cellSize}" fill="#EFEFEA" stroke="#DDDCD6" stroke-width="0.75"/>`;
        }
      }

      // Draw active layer bricks with studs & numbers
      let brickSvgs = '';
      for (const b of layerBricks) {
        const col = getColorById(b.colorId);
        const rx = pad + b.x * cellSize + 1.5;
        const ry = pad + b.z * cellSize + 1.5;
        const rw = b.sizeX * cellSize - 3;
        const rh = b.sizeZ * cellSize - 3;
        const luma = col.rgb[0] * 0.299 + col.rgb[1] * 0.587 + col.rgb[2] * 0.114;
        const textColor = luma > 145 ? '#1E2022' : '#FFFFFF';

        let studs = '';
        for (let sx = 0; sx < b.sizeX; sx++) {
          for (let sz = 0; sz < b.sizeZ; sz++) {
            const cx = pad + (b.x + sx + 0.5) * cellSize;
            const cy = pad + (b.z + sz + 0.5) * cellSize;
            studs += `<circle cx="${cx}" cy="${cy}" r="${cellSize * 0.22}" fill="none" stroke="${textColor}" stroke-opacity="0.22" stroke-width="1"/>`;
          }
        }

        let lockPolys = '';
        for (const lock of b.sideLocks) {
          const pts = buildDovetailSvgPolygon(b, lock, cellSize, pad, 'print');
          const fill = lock.kind === 'tab' ? '#D9381E' : '#1E2022';
          lockPolys += `<polygon points="${pts}" fill="${fill}" fill-opacity="${lock.kind === 'tab' ? '0.9' : '0.55'}" stroke="#1E2022" stroke-width="0.8"/>`;
        }

        const isSubAssembly = b.assemblyRole === 'sub-assembly';
        brickSvgs += `
          <g>
            <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="3" fill="${sanitizeHexColor(col.hex)}" stroke="${isSubAssembly ? '#D97706' : '#1E2022'}" stroke-opacity="${isSubAssembly ? '0.95' : '0.35'}" stroke-width="${isSubAssembly ? '1.6' : '1.2'}"${isSubAssembly ? ' stroke-dasharray="3 2"' : ''}/>
            ${studs}
            ${lockPolys}
            <text x="${rx + rw / 2}" y="${ry + rh / 2 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${textColor}" font-family="sans-serif">${b.indexInLayer}</text>
          </g>
        `;
      }

      const bomItemsHtml = layerBom
        .map((item) => {
          const cName = getLocalizedColorName(item.colorId, item.colorName, lang);
          return `
          <div class="part-item">
            <span class="swatch" style="background:${sanitizeHexColor(item.hex)}"></span>
            <span class="part-name">${escapeHtml(cName)} · <strong>${escapeHtml(item.typeLabel)}</strong></span>
            <span class="part-qty">×${item.count}</span>
          </div>
        `;
        })
        .join('');

      const sideLockedInLayer = layerBricks.filter((b) => b.assemblyRole === 'side-locked').length;
      const lockMeta =
        sideLockedInLayer > 0
          ? isEn
            ? ` · ${sideLockedInLayer} side-locked`
            : ` · ${sideLockedInLayer} yandan kilitli`
          : '';
      const axisLabel =
        layerIndex % 2 === 0
          ? isEn
            ? 'X-axis'
            : 'X ekseni'
          : isEn
            ? 'Z-axis'
            : 'Z ekseni';

      return `
        <section class="layer-card">
          <div class="layer-head">
            <h2>${isEn ? 'Layer' : 'Katman'} ${layerIndex + 1} / ${model.layers.length}</h2>
            <span class="meta">${layerBricks.length} ${isEn ? 'bricks' : 'tuğla'} · ${isEn ? 'Axis' : 'Yön'}: ${axisLabel}${lockMeta}</span>
          </div>
          <div class="layer-body">
            <div class="grid-wrap">
              <svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg">
                <rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#FAFAF8" rx="6"/>
                ${gridLines}
                ${ghostRects}
                ${brickSvgs}
              </svg>
            </div>
            <div class="parts-box">
              <h3>${isEn ? 'Parts in This Layer' : 'Bu Katmandaki Parçalar'}</h3>
              ${bomItemsHtml}
            </div>
          </div>
        </section>
      `;
    })
    .join('');

  const fullBomRows = model.bom
    .map((b) => {
      const cName = getLocalizedColorName(b.colorId, b.colorName, lang);
      const safeLabel = isEn ? b.typeLabel.replace(/ \(Kilitli\)$/, ' (Locked)') : b.typeLabel;
      return `
      <tr>
        <td><span class="swatch" style="background:${sanitizeHexColor(b.hex)}"></span> ${escapeHtml(cName)}</td>
        <td class="mono">${escapeHtml(safeLabel)}</td>
        <td class="mono">${b.count}</td>
        <td class="mono">${b.count * b.studsPerBrick}</td>
        <td class="mono">${b.estimatedGramsPla.toFixed(1)} g</td>
      </tr>
    `;
    })
    .join('');

  return `<!doctype html>
<html lang="${isEn ? 'en' : 'tr'}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(model.title)} — Brick'kitchen ${isEn ? 'Assembly Booklet' : 'Montaj Kitapçığı'}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1E2022; background: #F7F7F5; margin: 0; padding: 32px; }
    .container { max-width: 960px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #1E2022; padding-bottom: 16px; margin-bottom: 24px; }
    .brand { font-size: 13px; font-weight: 700; color: #D9381E; letter-spacing: 0.04em; text-transform: uppercase; }
    h1 { margin: 4px 0 6px; font-size: 28px; }
    .desc { margin: 0; color: #5C6166; font-size: 14px; }
    .print-btn { background: #D9381E; color: #fff; border: none; padding: 10px 18px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 14px; }
    .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 28px; }
    .stat { background: #fff; border: 1px solid #E4E4DF; border-radius: 8px; padding: 12px 14px; }
    .stat-label { font-size: 12px; color: #6B7075; }
    .stat-val { font-size: 20px; font-weight: 700; font-family: monospace; margin-top: 2px; }
    .bom-table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #E4E4DF; margin-bottom: 32px; font-size: 13px; }
    .bom-table th, .bom-table td { text-align: left; padding: 8px 12px; border-bottom: 1px solid #ECECE7; }
    .bom-table th { background: #F2F2EE; font-weight: 600; }
    .swatch { display: inline-block; width: 14px; height: 14px; border-radius: 3px; border: 1px solid rgba(0,0,0,0.2); vertical-align: middle; margin-right: 8px; }
    .mono { font-family: monospace; }
    .layer-card { background: #fff; border: 1px solid #E4E4DF; border-radius: 10px; padding: 20px; margin-bottom: 20px; break-inside: avoid; }
    .layer-head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #ECECE7; padding-bottom: 10px; margin-bottom: 16px; }
    .layer-head h2 { margin: 0; font-size: 18px; }
    .meta { font-size: 12px; color: #6B7075; font-family: monospace; }
    .layer-body { display: flex; gap: 24px; align-items: flex-start; flex-wrap: wrap; }
    .grid-wrap { flex: 1 1 auto; overflow-x: auto; }
    .parts-box { width: 240px; flex-shrink: 0; background: #FAFAF8; border: 1px solid #ECECE7; border-radius: 8px; padding: 12px; }
    .parts-box h3 { margin: 0 0 10px; font-size: 13px; color: #5C6166; }
    .part-item { display: flex; align-items: center; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid #EFEFEA; font-size: 13px; }
    .part-item:last-child { border-bottom: none; }
    .part-name { flex: 1; }
    .part-qty { font-family: monospace; font-weight: 700; }
    .booklet-footer {
      margin-top: 28px;
      padding-top: 14px;
      border-top: 1px solid #E2E2DC;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 11px;
      color: #5C6166;
    }
    .booklet-footer a { color: #1E2022; text-decoration: none; font-family: monospace; }
    @media print {
      body { background: #fff; padding: 0; }
      .print-btn { display: none; }
      .layer-card { page-break-inside: avoid; border-color: #CCC; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="brand">Brick'kitchen · ${isEn ? 'Assembly Booklet' : 'Montaj Kitapçığı'}</div>
        <h1>${escapeHtml(model.title)}</h1>
        <p class="desc">${escapeHtml(model.description)}</p>
      </div>
      <button class="print-btn" onclick="window.print()">${isEn ? 'Print / Save PDF' : 'Yazdır / PDF Kaydet'}</button>
    </div>

    <div class="summary">
      <div class="stat"><div class="stat-label">${isEn ? 'Total Bricks' : 'Toplam Tuğla'}</div><div class="stat-val">${model.stats.brickCount}</div></div>
      <div class="stat"><div class="stat-label">${isEn ? 'Layers' : 'Katman Sayısı'}</div><div class="stat-val">${model.stats.layerCount}</div></div>
      <div class="stat"><div class="stat-label">${isEn ? 'Filament Colors' : 'Filament Rengi'}</div><div class="stat-val">${model.stats.colorCount}</div></div>
      <div class="stat"><div class="stat-label">${isEn ? 'Estimated PLA' : 'Tahmini PLA'}</div><div class="stat-val">~${model.stats.estimatedGramsPla.toFixed(1)} g</div></div>
    </div>
    ${
      model.stats.sideLockPairCount > 0
        ? isEn
          ? `<p class="desc" style="margin:-14px 0 22px;"><strong>Side Dovetail Locks Active:</strong> ${model.stats.sideLockPairCount} vertical dovetail joints (${model.stats.sideLockedBrickCount} bricks interlocked). Slide red-marked tab pieces vertically from above into the dark-marked slot bricks.</p>`
          : `<p class="desc" style="margin:-14px 0 22px;"><strong>Yandan Geçmeli Kilit Aktif:</strong> ${model.stats.sideLockPairCount} dikey kırlangıç geçme kilidi (${model.stats.sideLockedBrickCount} çıkıntı tuğlası sabitlendi). Kırmızı işaretli tırnaklı parçaları üstten dikey olarak koyu kanallı taşıyıcı tuğlalara kaydırın.</p>`
        : ''
    }

    <h2>${isEn ? 'Full Bill of Materials (BOM)' : 'Tam Parça Listesi (BOM)'}</h2>
    <table class="bom-table">
      <thead>
        <tr>
          <th>${isEn ? 'Color' : 'Renk'}</th>
          <th>${isEn ? 'Size' : 'Ölçü'}</th>
          <th>${isEn ? 'Qty' : 'Adet'}</th>
          <th>${isEn ? 'Total Studs' : 'Toplam Çivi'}</th>
          <th>${isEn ? 'Est. PLA' : 'Tahmini PLA'}</th>
        </tr>
      </thead>
      <tbody>${fullBomRows}</tbody>
      <tfoot>
        <tr style="font-weight:700;background:#F2F2EE;">
          <td>${isEn ? `TOTAL (${model.stats.colorCount} colors)` : `TOPLAM (${model.stats.colorCount} renk)`}</td>
          <td class="mono">—</td>
          <td class="mono">${model.stats.brickCount}</td>
          <td class="mono">${model.stats.voxelCount}</td>
          <td class="mono">~${model.stats.estimatedGramsPla.toFixed(1)} g</td>
        </tr>
      </tfoot>
    </table>

    ${layersHtml}

    <footer class="booklet-footer">
      <span><strong>${escapeHtml(CREATOR_INFO.appName)}</strong> · ${isEn ? 'Creator' : 'Geliştirici'}: ${escapeHtml(CREATOR_INFO.authorName)} (${escapeHtml(CREATOR_INFO.licenseShort)})</span>
      <a href="${escapeHtml(CREATOR_INFO.repoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(CREATOR_INFO.repoUrl)}</a>
    </footer>
  </div>
</body>
</html>`;
}
