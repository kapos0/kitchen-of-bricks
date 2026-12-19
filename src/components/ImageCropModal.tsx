import React, { useEffect, useRef, useState } from 'react';
import { Check, Crop, RotateCcw, X } from 'lucide-react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { useI18n } from '../i18n/i18n';

interface ImageCropModalProps {
  imageDataUrl: string;
  onApply: (croppedDataUrl: string) => void;
  onClose: () => void;
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  imageDataUrl,
  onApply,
  onClose,
}) => {
  const { tx } = useI18n();
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [loadError, setLoadError] = useState(false);
  // Normalized crop rectangle [0..1]
  const [crop, setCrop] = useState({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<'move' | 'resize' | null>(null);
  const dragStartRef = useRef({ mx: 0, my: 0, crop: { x: 0, y: 0, w: 1, h: 1 } });

  useModalFocusTrap(true, dialogRef, onClose);

  useEffect(() => {
    setImgSize(null);
    setLoadError(false);
    setCrop({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
  }, [imageDataUrl]);

  const handlePointerDown = (e: React.PointerEvent, mode: 'move' | 'resize') => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragModeRef.current = mode;
    dragStartRef.current = { mx: e.clientX, my: e.clientY, crop: { ...crop } };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragModeRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const dx = (e.clientX - dragStartRef.current.mx) / Math.max(1, rect.width);
    const dy = (e.clientY - dragStartRef.current.my) / Math.max(1, rect.height);
    const start = dragStartRef.current.crop;

    if (dragModeRef.current === 'move') {
      const nx = Math.max(0, Math.min(1 - start.w, start.x + dx));
      const ny = Math.max(0, Math.min(1 - start.h, start.y + dy));
      setCrop({ ...start, x: nx, y: ny });
    } else {
      const nw = Math.max(0.18, Math.min(1 - start.x, start.w + dx));
      const nh = Math.max(0.18, Math.min(1 - start.y, start.h + dy));
      setCrop({ ...start, w: nw, h: nh });
    }
  };

  const handlePointerEnd = () => {
    dragModeRef.current = null;
  };

  const handleFrameKeyDown = (e: React.KeyboardEvent, mode: 'move' | 'resize') => {
    const step = e.shiftKey ? 0.05 : 0.02;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    setCrop((prev) =>
      mode === 'move'
        ? {
            ...prev,
            x: Math.max(0, Math.min(1 - prev.w, prev.x + dx)),
            y: Math.max(0, Math.min(1 - prev.h, prev.y + dy)),
          }
        : {
            ...prev,
            w: Math.max(0.18, Math.min(1 - prev.x, prev.w + dx)),
            h: Math.max(0.18, Math.min(1 - prev.y, prev.h + dy)),
          },
    );
  };

  const applyCrop = () => {
    const img = imgRef.current;
    if (!img) return;
    const natW = img.naturalWidth || imgSize?.w || 0;
    const natH = img.naturalHeight || imgSize?.h || 0;
    if (natW < 2 || natH < 2) return;

    const sx = Math.max(0, Math.min(natW - 1, Math.round(crop.x * natW)));
    const sy = Math.max(0, Math.min(natH - 1, Math.round(crop.y * natH)));
    const sw = Math.max(1, Math.min(natW - sx, Math.round(crop.w * natW)));
    const sh = Math.max(1, Math.min(natH - sy, Math.round(crop.h * natH)));

    const maxDim = 768;
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(16, Math.round(sw * scale));
    canvas.height = Math.max(16, Math.round(sh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    onApply(canvas.toDataURL('image/png'));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tx('Görsel Kırpma Aracı', 'Image Crop Tool')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-white border border-[#E4E4DF] rounded-xl w-full max-w-lg overflow-hidden shadow-xl outline-none"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E4E4DF]">
          <div className="flex items-center gap-2">
            <Crop className="w-4 h-4 text-[#D9381E]" />
            <h2 className="font-display font-semibold text-base text-[#1E2022]">
              {tx('Görseli Kırp', 'Crop Image')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx('Kırpma penceresini kapat', 'Close crop dialog')}
            className="p-1.5 rounded-lg text-[#5C6166] hover:text-[#1E2022] hover:bg-[#F2F2EE] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 bg-[#F7F7F5]">
          <p className="text-xs text-[#5C6166] mb-3">
            {tx(
              'Çerçeveyi sürükleyerek (veya ok tuşlarıyla) figüre odaklanın, sağ alt köşeden boyutlandırın.',
              'Drag (or use arrow keys on) the frame to focus on your subject and resize from the bottom-right corner.',
            )}
          </p>

          {loadError ? (
            <div className="rounded-lg border border-[#F5C6CB] bg-[#FFF5F5] px-4 py-8 text-center text-xs text-[#B91C1C]">
              {tx(
                'Görsel kırpma için okunamadı. Lütfen farklı bir PNG, JPG veya WebP görseli deneyin.',
                'Could not decode this image for cropping. Please try a different PNG, JPG, or WebP file.',
              )}
            </div>
          ) : (
            <div
              ref={stageRef}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              className="relative mx-auto max-h-[360px] w-fit overflow-hidden rounded-lg border border-[#D8D8D2] bg-[#E8E8E3] select-none touch-none"
            >
              <img
                ref={imgRef}
                src={imageDataUrl}
                alt={tx('Kırpılacak görsel', 'Image to crop')}
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
                  }
                }}
                onError={() => setLoadError(true)}
                className="block max-h-[360px] w-auto object-contain pointer-events-none"
              />
              {imgSize && (
                <div
                  tabIndex={0}
                  role="application"
                  aria-label={tx('Kırpma çerçevesi (ok tuşlarıyla taşı)', 'Crop frame (use arrow keys to move)')}
                  onPointerDown={(e) => handlePointerDown(e, 'move')}
                  onKeyDown={(e) => handleFrameKeyDown(e, 'move')}
                  style={{
                    left: `${crop.x * 100}%`,
                    top: `${crop.y * 100}%`,
                    width: `${crop.w * 100}%`,
                    height: `${crop.h * 100}%`,
                  }}
                  className="absolute border-2 border-[#D9381E] bg-[#D9381E]/10 cursor-move shadow-[0_0_0_9999px_rgba(0,0,0,0.42)] focus:outline-2 focus:outline-white"
                >
                  <button
                    type="button"
                    aria-label={tx('Kırpma boyutunu ayarla (ok tuşlarıyla)', 'Resize crop selection (arrow keys)')}
                    onPointerDown={(e) => handlePointerDown(e, 'resize')}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      handleFrameKeyDown(e, 'resize');
                    }}
                    className="absolute -right-2 -bottom-2 w-5 h-5 rounded-sm bg-[#D9381E] border-2 border-white cursor-nwse-resize"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[#E4E4DF] bg-white">
          <button
            type="button"
            onClick={() => setCrop({ x: 0, y: 0, w: 1, h: 1 })}
            disabled={loadError}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5C6166] hover:text-[#1E2022] disabled:opacity-40 rounded-lg hover:bg-[#F2F2EE] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tx('Tam Görsel', 'Full Image')}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#5C6166] hover:text-[#1E2022] rounded-lg hover:bg-[#F2F2EE] transition-colors whitespace-nowrap cursor-pointer"
            >
              {tx('Vazgeç', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={!imgSize || loadError}
              onClick={applyCrop}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#D9381E] hover:bg-[#BD2E17] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {tx('Kırpmayı Uygula', 'Apply Crop')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
