"use client";

import { ControlSidebar } from "@/components/ControlSidebar";
import { InteractiveManual3D } from "@/components/InteractiveManual3D";
import { PrintPlatesView } from "@/components/PrintPlatesView";
import { useState } from "react";
import { useBrickStore } from "@/store/useBrickStore";

const tabs = [
    { id: "BUILDER_3D" as const, label: "3D Kurulum" },
    { id: "PRINT_PLATES" as const, label: "Baskı Plakaları" },
    { id: "BOM_LIST" as const, label: "Parça Listesi" },
];

export default function Home() {
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    const activeTab = useBrickStore((state) => state.activeTab);
    const setActiveTab = useBrickStore((state) => state.setActiveTab);
    const layers = useBrickStore((state) => state.layers);
    const bom = useBrickStore((state) => state.bom);
    const isProcessing = useBrickStore((state) => state.isProcessing);

    return (
        <main className="flex h-screen w-full flex-col overflow-hidden bg-slate-950 text-slate-900">
            <header className="shrink-0 border-b border-white/10 bg-slate-950 px-5 py-5 text-white sm:px-8">
                <div className="flex w-full items-center justify-between gap-4 px-1">
                    <div className="flex items-center gap-3">
                        <div className="grid h-11 w-11 place-items-center rounded-xl bg-amber-400 text-xl font-black text-slate-950 shadow-lg shadow-amber-400/20">
                            K
                        </div>
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300">
                                Online brick studio
                            </p>
                            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">
                                Brick&apos;kitchen
                            </h1>
                        </div>
                    </div>
                    <div className="hidden text-right sm:block">
                        <p className="text-sm text-slate-300">
                            Görselini yükle, kendi modelini üret.
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            3D yazıcıya hazır · katman katman kılavuz
                        </p>
                    </div>
                </div>
            </header>

            <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-slate-100 lg:flex-row">
                <ControlSidebar
                    isOpen={isSidebarOpen}
                    onToggle={() => setIsSidebarOpen((open) => !open)}
                />
                <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-4 sm:p-6 lg:p-8">
                    <div className="mb-4 flex shrink-0 flex-wrap items-end justify-between gap-4">
                        <div>
                            <p className="text-sm font-semibold text-blue-600">
                                Model çalışma alanı
                            </p>
                            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                                Karakterini brick modele dönüştür
                            </h2>
                            <p className="mt-2 max-w-2xl text-sm text-slate-500">
                                Şeffaf arka planlı bir PNG yükle. Sistem
                                renkleri, katmanları ve basılabilir parçaları
                                otomatik olarak hesaplasın.
                            </p>
                        </div>
                        <div className="flex gap-2 text-xs">
                            <span className="rounded-full bg-white px-3 py-1.5 font-medium text-slate-600 shadow-sm">
                                {layers.length} katman
                            </span>
                            <span className="rounded-full bg-white px-3 py-1.5 font-medium text-slate-600 shadow-sm">
                                {bom.reduce(
                                    (total, item) => total + item.count,
                                    0,
                                )}{" "}
                                parça
                            </span>
                        </div>
                    </div>

                    <nav className="mb-4 flex shrink-0 gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
                        {tabs.map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
                                    activeTab === tab.id
                                        ? "bg-slate-900 text-white shadow"
                                        : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </nav>

                    {activeTab === "BUILDER_3D" && (
                        <>
                            {isProcessing && (
                                <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">
                                    Model hazırlanıyor; görsel boyutuna göre bu
                                    işlem birkaç saniye sürebilir.
                                </div>
                            )}
                            <div className="min-h-0 flex-1">
                                <InteractiveManual3D />
                            </div>
                        </>
                    )}

                    {activeTab === "PRINT_PLATES" && (
                        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                            <div className="mb-6">
                                <p className="text-sm font-semibold text-blue-600">
                                    Üretim merkezi
                                </p>
                                <h2 className="mt-1 text-xl font-bold text-slate-900">
                                    Yazıcı tablalarını hazırla
                                </h2>
                                <p className="mt-1 text-sm text-slate-500">
                                    Her renk için ayrı STL dosyası oluşturulur.
                                </p>
                            </div>
                            <PrintPlatesView />
                        </div>
                    )}

                    {activeTab === "BOM_LIST" && (
                        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                            <div className="mb-6">
                                <p className="text-sm font-semibold text-blue-600">
                                    Malzeme listesi
                                </p>
                                <h2 className="mt-1 text-xl font-bold text-slate-900">
                                    Gerekli parçalar
                                </h2>
                                <p className="mt-1 text-sm text-slate-500">
                                    Modeli tamamlamak için gereken toplam parça
                                    adedi.
                                </p>
                            </div>
                            {bom.length === 0 ? (
                                <EmptyState />
                            ) : (
                                <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-100">
                                    <table className="w-full min-w-140 text-left text-sm">
                                        <thead className="sticky top-0 z-10 border-b border-slate-200 bg-white text-xs uppercase tracking-wide text-slate-400">
                                            <tr>
                                                <th className="px-3 py-3">
                                                    Renk
                                                </th>
                                                <th className="px-3 py-3">
                                                    Parça
                                                </th>
                                                <th className="px-3 py-3">
                                                    Ölçü
                                                </th>
                                                <th className="px-3 py-3 text-right">
                                                    Adet
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {bom.map((item) => (
                                                <tr
                                                    key={`${item.partId}_${item.colorId}`}
                                                >
                                                    <td className="px-3 py-4">
                                                        <span className="flex items-center gap-2 font-medium text-slate-700">
                                                            <span
                                                                className="h-4 w-4 rounded-full border border-slate-300"
                                                                style={{
                                                                    backgroundColor:
                                                                        item.colorHex,
                                                                }}
                                                            />
                                                            {item.colorName}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-4 text-slate-600">
                                                        {item.partLabel}
                                                    </td>
                                                    <td className="px-3 py-4 text-slate-500">
                                                        {item.widthStuds} ×{" "}
                                                        {item.depthStuds} stud
                                                    </td>
                                                    <td className="px-3 py-4 text-right text-base font-bold text-slate-900">
                                                        {item.count}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </section>
            </div>
        </main>
    );
}

function EmptyState() {
    return (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-100 text-2xl">
                🧱
            </div>
            <h3 className="mt-4 font-semibold text-slate-800">
                Henüz model oluşturulmadı
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
                Soldaki alana şeffaf arka planlı bir PNG bırak. Modelin
                oluşturulduğunda parçalar burada görünecek.
            </p>
        </div>
    );
}
