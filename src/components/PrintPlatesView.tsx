"use client";

import Link from "next/link";
import { Printer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { packBOMIntoPlates, type PrintPlate } from "@/lib/platePacker";
import {
    exportCalibrationPairSTL,
    exportPlateToBinarySTL,
} from "@/lib/stlExporter";
import { SUPPORT_COLOR_ID } from "@/constants/brickSpecs";
import { useBrickStore } from "@/store/useBrickStore";

interface PrintPlatesViewProps {
    plates?: PrintPlate[];
}

const DOWNLOADED_PLATES_STORAGE_KEY = "kitchen-of-bricks.downloaded-plates";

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
    const layers = useBrickStore((state) => state.layers);
    const printerConfig = useBrickStore((state) => state.printerConfig);
    const [downloadedPlateIds, setDownloadedPlateIds] = useState<Set<string>>(
        () => new Set(),
    );

    useEffect(() => {
        const frame = window.requestAnimationFrame(() => {
            const stored = window.localStorage.getItem(
                DOWNLOADED_PLATES_STORAGE_KEY,
            );
            if (!stored) return;

            try {
                const ids: unknown = JSON.parse(stored);
                if (
                    Array.isArray(ids) &&
                    ids.every((id): id is string => typeof id === "string")
                ) {
                    setDownloadedPlateIds(new Set(ids));
                }
            } catch (error) {
                console.error("Unable to read downloaded plate state.", error);
            }
        });
        return () => window.cancelAnimationFrame(frame);
    }, []);

    const updateDownloadedPlateIds = (plateId: string, downloaded: boolean) => {
        setDownloadedPlateIds((current) => {
            const next = new Set(current);
            if (downloaded) {
                next.add(plateId);
            } else {
                next.delete(plateId);
            }
            window.localStorage.setItem(
                DOWNLOADED_PLATES_STORAGE_KEY,
                JSON.stringify([...next]),
            );
            return next;
        });
    };

    const plates = useMemo(
        () =>
            providedPlates ??
            packBOMIntoPlates(bom, printerConfig),
        [bom, printerConfig, providedPlates],
    );
    const supportPartCount = useMemo(
        () =>
            layers.reduce(
                (total, layer) =>
                    total +
                    layer.bricks.filter(
                        (brick) =>
                            brick.colorId === SUPPORT_COLOR_ID &&
                            brick.uid.startsWith("support_"),
                    ).length,
                0,
            ),
        [layers],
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
        updateDownloadedPlateIds(plate.plateId, true);
    };

    return (
        <section className="space-y-6 pb-2">
            <div className="grid gap-3 md:grid-cols-2">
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
                <Link
                    href="/stl-preview"
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-900 bg-slate-900 px-5 py-4 text-left font-semibold text-white shadow transition hover:bg-slate-800"
                >
                    <div>
                        STL Yazıcı Tablasında Önizle
                        <span className="mt-1 block text-sm font-normal text-slate-300">
                            İndirdiğin .stl dosyalarını yazıcı tablasında kontrol et
                        </span>
                    </div>
                    <Printer className="h-6 w-6 shrink-0 text-amber-400" />
                </Link>
            </div>

            {plates.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                    Henüz baskı plakası oluşturulmadı.
                </p>
            ) : (
                <>
                    {supportPartCount > 0 && (
                        <p className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                            Beyaz plakaların bir bölümü, havada kalan parçaları
                            taşımak için otomatik oluşturulan{" "}
                            <strong>{supportPartCount}</strong> adet 1x1 destek
                            parçasını içerir. Bu nedenle çok sayıda beyaz
                            plaka oluşması beklenen bir durumdur.
                        </p>
                    )}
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
                                <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-slate-600">
                                    <input
                                        type="checkbox"
                                        checked={downloadedPlateIds.has(plate.plateId)}
                                        onChange={(event) =>
                                            updateDownloadedPlateIds(
                                                plate.plateId,
                                                event.target.checked,
                                            )
                                        }
                                        className="h-4 w-4 accent-emerald-600"
                                    />
                                    <span>
                                        {downloadedPlateIds.has(plate.plateId)
                                            ? "İndirildi"
                                            : "İndirildi olarak işaretle"}
                                    </span>
                                </label>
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
                </>
            )}
        </section>
    );
}
