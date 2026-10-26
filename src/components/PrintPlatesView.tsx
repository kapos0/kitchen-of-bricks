"use client";

import { useMemo } from "react";
import { packBOMIntoPlates, type PrintPlate } from "@/lib/platePacker";
import {
    exportCalibrationPairSTL,
    exportPlateToBinarySTL,
} from "@/lib/stlExporter";
import { useBrickStore } from "@/store/useBrickStore";

interface PrintPlatesViewProps {
    plates?: PrintPlate[];
}

function downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function PrintPlatesView({ plates: providedPlates }: PrintPlatesViewProps) {
    const bom = useBrickStore((state) => state.bom);
    const printerConfig = useBrickStore((state) => state.printerConfig);

    const plates = useMemo(
        () =>
            providedPlates ??
            packBOMIntoPlates(bom, printerConfig),
        [bom, printerConfig, providedPlates],
    );

    const downloadCalibration = () => {
        const blob = exportCalibrationPairSTL(
            printerConfig.studToleranceMm,
        );
        downloadBlob(blob, "kitchen-of-bricks-calibration-pair.stl");
    };

    const downloadPlate = (plate: PrintPlate) => {
        const blob = exportPlateToBinarySTL(
            plate,
            printerConfig.studToleranceMm,
        );
        downloadBlob(
            blob,
            `kitchen-of-bricks-${plate.colorId}-plate-${plate.plateNumber}.stl`,
        );
    };

    return (
        <section className="space-y-6 pb-2">
            <button
                type="button"
                onClick={downloadCalibration}
                className="w-full rounded-xl bg-amber-500 px-5 py-4 text-left font-semibold text-amber-950 shadow transition hover:bg-amber-400"
            >
                Önce Kalibrasyon Çiftini İndir
                <span className="mt-1 block text-sm font-normal">
                    2x 2x2 test STL&apos;i
                </span>
            </button>

            {plates.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                    Henüz baskı plakası oluşturulmadı.
                </p>
            ) : (
                <div className="grid gap-4 pb-2 md:grid-cols-2">
                    {plates.map((plate) => (
                        <article
                            key={plate.plateId}
                            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                        >
                            <div className="flex items-start justify-between gap-4">
                                <div>
                                    <h2 className="font-semibold text-slate-900">
                                        {plate.colorName}
                                    </h2>
                                    <p className="text-sm text-slate-500">
                                        Plaka {plate.plateNumber}
                                    </p>
                                </div>
                                <span
                                    className="h-6 w-6 rounded-full border border-slate-300"
                                    style={{ backgroundColor: plate.colorHex }}
                                    aria-label={plate.colorName}
                                />
                            </div>
                            <p className="mt-4 text-sm text-slate-600">
                                {plate.parts.length} parça
                            </p>
                            <button
                                type="button"
                                onClick={() => downloadPlate(plate)}
                                className="mt-4 w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500"
                            >
                                Bu Plakayı İndir (.STL)
                            </button>
                        </article>
                    ))}
                </div>
            )}
        </section>
    );
}
