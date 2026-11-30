import { COLOR_BY_ID } from '../engine/palette';
import type { PixelGrid } from '../engine/types';

export interface LoadedImageBuffer {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  dataUrl: string;
  base64: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
}

function normalizeMime(type: string): 'image/png' | 'image/jpeg' | 'image/webp' {
  if (type === 'image/jpeg' || type === 'image/jpg') return 'image/jpeg';
  if (type === 'image/webp') return 'image/webp';
  return 'image/png';
}

export function loadImageFromDataUrl(
  dataUrl: string,
  mimeTypeHint = 'image/png',
  maxDim = 192
): Promise<LoadedImageBuffer> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Tuval bağlamı oluşturulamadı.'));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);

        // Also prepare a compact <= 768px PNG/JPEG base64 for fast Gemini API transfer
        const apiScale = Math.min(1, 768 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const aw = Math.max(1, Math.round(img.naturalWidth * apiScale));
        const ah = Math.max(1, Math.round(img.naturalHeight * apiScale));
        const apiCanvas = document.createElement('canvas');
        apiCanvas.width = aw;
        apiCanvas.height = ah;
        const actx = apiCanvas.getContext('2d');
        let exportDataUrl = dataUrl;
        const mime = normalizeMime(mimeTypeHint);
        if (actx) {
          actx.drawImage(img, 0, 0, aw, ah);
          exportDataUrl = apiCanvas.toDataURL(mime, 0.9);
        }
        const commaIdx = exportDataUrl.indexOf(',');
        const base64 = commaIdx >= 0 ? exportDataUrl.slice(commaIdx + 1) : exportDataUrl;

        resolve({
          rgba: imageData.data,
          width: w,
          height: h,
          dataUrl,
          base64,
          mimeType: mime,
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Görsel yüklenemedi. Desteklenen formatlar: PNG, JPG, WEBP.'));
    img.src = dataUrl;
  });
}

export function readFileAsImageBuffer(file: File): Promise<LoadedImageBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('Dosya okunamadı.'));
        return;
      }
      loadImageFromDataUrl(result, file.type || 'image/png').then(resolve).catch(reject);
    };
    reader.onerror = () => reject(new Error('Dosya okuma hatası.'));
    reader.readAsDataURL(file);
  });
}

export function exportPixelGridToPng(grid: PixelGrid, pixelScale = 24): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = grid.width * pixelScale;
    canvas.height = grid.height * pixelScale;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('PNG oluşturulamadı.'));
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const cid = grid.cells[y * grid.width + x];
        if (!cid) continue;
        const col = COLOR_BY_ID[cid];
        ctx.fillStyle = col ? col.hex : '#B4B8BC';
        ctx.fillRect(x * pixelScale, y * pixelScale, pixelScale, pixelScale);
      }
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG verisi üretilemedi.'));
    }, 'image/png');
  });
}

export function triggerDownload(data: Blob | ArrayBuffer, filename: string, mimeType = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
