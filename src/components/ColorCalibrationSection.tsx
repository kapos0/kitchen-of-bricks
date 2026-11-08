"use client";

import { useMemo, useState } from "react";
import {
    BAMBU_PLA_PALETTE,
    CLASSIC_BRICK_PALETTE,
    DEFAULT_FILAMENT_PALETTE,
} from "@/constants/brickSpecs";
import { useBrickStore } from "@/store/useBrickStore";
import type { FilamentColor } from "@/types/brick";

export function ColorCalibrationSection() {
    const [isOpen, setIsOpen] = useState(true);

    const calibration = useBrickStore((state) => state.calibration);
    const setCalibration = useBrickStore((state) => state.setCalibration);
    const setColorOverride = useBrickStore((state) => state.setColorOverride);
    const resetCalibration = useBrickStore((state) => state.resetCalibration);
    const palette = useBrickStore((state) => state.palette);
    const bom = useBrickStore((state) => state.bom);

    // Active colors used in the current BOM with piece counts
    const activeColorsInModel = useMemo(() => {
        const counts = new Map<string, { color: FilamentColor; count: number }>();

        for (const item of bom) {
            const existing = counts.get(item.colorId);
            const filament =
                palette.find((p) => p.id === item.colorId) ??
                DEFAULT_FILAMENT_PALETTE.find((p) => p.id === item.colorId) ??
                CLASSIC_BRICK_PALETTE.find((p) => p.id === item.colorId) ??
                BAMBU_PLA_PALETTE.find((p) => p.id === item.colorId) ?? {
                    id: item.colorId,
                    name: item.colorName,
                    hex: item.colorHex,
                    rgb: [128, 128, 128],
                    lab: [50, 0, 0],
                };

            if (existing) {
                existing.count += item.count;
            } else {
                counts.set(item.colorId, {
                    color: filament,
                    count: item.count,
                });
            }
        }

        return [...counts.values()].sort((a, b) => b.count - a.count);
    }, [bom, palette]);

    // Available target filaments for remapping
    const allAvailableFilaments = useMemo(() => {
        const unique = new Map<string, FilamentColor>();
        for (const c of [
            ...DEFAULT_FILAMENT_PALETTE,
            ...CLASSIC_BRICK_PALETTE,
            ...BAMBU_PLA_PALETTE,
            ...palette,
        ]) {
            unique.set(c.id, c);
        }
        return [...unique.values()];
    }, [palette]);

    const isCalibrationActive =
        calibration.brightness !== 0 ||
        calibration.contrast !== 0 ||
        calibration.saturation !== 0 ||
        calibration.temperature !== 0 ||
        calibration.dithering ||
        Object.keys(calibration.colorOverrides).length > 0;

    return (
        <div className="space-y-2 border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between">
                <button
                    type="button"
                    onClick={() => setIsOpen((prev) => !prev)}
                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 transition hover:text-blue-600"
                >
                    <span className="text-sm">🎨</span>
                    <span>Renk Kalibrasyonu &amp; Eşleme</span>
                    {isCalibrationActive && (
                        <span className="ml-1 inline-flex items-center rounded-full bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold text-blue-700">
                            Aktif
                        </span>
                    )}
                    <span className="text-[10px] text-slate-400">
                        {isOpen ? "▲" : "▼"}
                    </span>
                </button>

                {isCalibrationActive && (
                    <button
                        type="button"
                        onClick={() => resetCalibration()}
                        className="text-[10px] font-semibold text-rose-600 hover:text-rose-700 hover:underline"
                        title="Kalibrasyon ayarlarını sıfırla"
                    >
                        Sıfırla
                    </button>
                )}
            </div>

            {isOpen && (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
                    {/* Brightness Slider */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span>Parlaklık</span>
                            <span className="font-mono text-slate-800">
                                {calibration.brightness > 0
                                    ? `+${calibration.brightness}`
                                    : calibration.brightness}
                            </span>
                        </div>
                        <input
                            type="range"
                            min="-50"
                            max="50"
                            step="2"
                            value={calibration.brightness}
                            onChange={(e) =>
                                setCalibration({
                                    brightness: Number(e.target.value),
                                })
                            }
                            className="w-full"
                        />
                    </div>

                    {/* Contrast Slider */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span>Kontrast</span>
                            <span className="font-mono text-slate-800">
                                {calibration.contrast > 0
                                    ? `+${calibration.contrast}`
                                    : calibration.contrast}
                            </span>
                        </div>
                        <input
                            type="range"
                            min="-50"
                            max="50"
                            step="2"
                            value={calibration.contrast}
                            onChange={(e) =>
                                setCalibration({
                                    contrast: Number(e.target.value),
                                })
                            }
                            className="w-full"
                        />
                    </div>

                    {/* Saturation Slider */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span>Doygunluk</span>
                            <span className="font-mono text-slate-800">
                                {calibration.saturation > 0
                                    ? `+${calibration.saturation}`
                                    : calibration.saturation}
                            </span>
                        </div>
                        <input
                            type="range"
                            min="-50"
                            max="50"
                            step="2"
                            value={calibration.saturation}
                            onChange={(e) =>
                                setCalibration({
                                    saturation: Number(e.target.value),
                                })
                            }
                            className="w-full"
                        />
                    </div>

                    {/* Temperature Slider */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span>Sıcaklık (Mavi ↔ Sarı/Kırmızı)</span>
                            <span className="font-mono text-slate-800">
                                {calibration.temperature > 0
                                    ? `+${calibration.temperature}`
                                    : calibration.temperature}
                            </span>
                        </div>
                        <input
                            type="range"
                            min="-50"
                            max="50"
                            step="2"
                            value={calibration.temperature}
                            onChange={(e) =>
                                setCalibration({
                                    temperature: Number(e.target.value),
                                })
                            }
                            className="w-full"
                        />
                    </div>

                    {/* Floyd-Steinberg Dithering Toggle */}
                    <label className="flex items-start justify-between gap-2 pt-1 text-[11px] text-slate-700">
                        <div>
                            <span className="font-semibold">
                                Dithering (Hata Dağıtımı)
                            </span>
                            <p className="text-[10px] text-slate-500">
                                Gradyanları yumuşatarak renk bantlaşmasını önler.
                            </p>
                        </div>
                        <input
                            type="checkbox"
                            checked={calibration.dithering}
                            onChange={(e) =>
                                setCalibration({ dithering: e.target.checked })
                            }
                            className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                        />
                    </label>

                    {/* Color Remapping Swatch List */}
                    <div className="border-t border-slate-200 pt-2.5">
                        <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Model Renkleri &amp; Eşleme ({activeColorsInModel.length})
                        </span>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                            Herhangi bir rengi değiştirmek için tıklayın:
                        </p>

                        <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                            {activeColorsInModel.length === 0 ? (
                                <p className="text-center text-[11px] text-slate-400">
                                    Modelde renk bulunamadı.
                                </p>
                            ) : (
                                activeColorsInModel.map(({ color, count }) => {
                                    const overrideTargetId =
                                        calibration.colorOverrides[color.id];
                                    const targetColor = overrideTargetId
                                        ? allAvailableFilaments.find(
                                              (f) => f.id === overrideTargetId,
                                          )
                                        : null;

                                    return (
                                        <div
                                            key={color.id}
                                            className="flex items-center justify-between rounded border border-slate-200 bg-white p-1.5 text-[11px]"
                                        >
                                            <div className="flex min-w-0 items-center gap-2">
                                                <span
                                                    className="h-4 w-4 shrink-0 rounded border border-black/20 shadow-sm"
                                                    style={{
                                                        backgroundColor:
                                                            targetColor?.hex ??
                                                            color.hex,
                                                    }}
                                                />
                                                <div className="min-w-0 truncate">
                                                    <span className="truncate font-semibold text-slate-800">
                                                        {targetColor
                                                            ? targetColor.name
                                                            : color.name}
                                                    </span>
                                                    <span className="ml-1 text-[10px] text-slate-400">
                                                        ({count} parça)
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="flex shrink-0 items-center gap-1">
                                                {overrideTargetId && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setColorOverride(
                                                                color.id,
                                                                color.id,
                                                            )
                                                        }
                                                        className="text-[10px] text-slate-400 hover:text-rose-600"
                                                        title="Eşlemeyi kaldır"
                                                    >
                                                        ✕
                                                    </button>
                                                )}
                                                <select
                                                    value={
                                                        overrideTargetId ??
                                                        color.id
                                                    }
                                                    onChange={(e) =>
                                                        setColorOverride(
                                                            color.id,
                                                            e.target.value,
                                                        )
                                                    }
                                                    className="h-6 rounded border border-slate-300 bg-slate-50 px-1 text-[10px] text-slate-700"
                                                    title="Yeni renk seç"
                                                >
                                                    <optgroup label="Orijinal">
                                                        <option value={color.id}>
                                                            {color.name} (Varsayılan)
                                                        </option>
                                                    </optgroup>
                                                    <optgroup label="Klasik Tuğla Paleti">
                                                        {CLASSIC_BRICK_PALETTE.map(
                                                            (brick) => (
                                                                <option
                                                                    key={brick.id}
                                                                    value={brick.id}
                                                                >
                                                                    {brick.name}
                                                                </option>
                                                            ),
                                                        )}
                                                    </optgroup>
                                                    <optgroup label="Bambu PLA Filamentleri">
                                                        {BAMBU_PLA_PALETTE.map(
                                                            (pla) => (
                                                                <option
                                                                    key={pla.id}
                                                                    value={pla.id}
                                                                >
                                                                    {pla.name}
                                                                </option>
                                                            ),
                                                        )}
                                                    </optgroup>
                                                    <optgroup label="Studio Temel Renkleri">
                                                        {DEFAULT_FILAMENT_PALETTE.map(
                                                            (def) => (
                                                                <option
                                                                    key={def.id}
                                                                    value={def.id}
                                                                >
                                                                    {def.name}
                                                                </option>
                                                            ),
                                                        )}
                                                    </optgroup>
                                                </select>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
