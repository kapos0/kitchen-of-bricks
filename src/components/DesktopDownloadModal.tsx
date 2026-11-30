import { Download, Terminal, X } from 'lucide-react';

interface DesktopDownloadModalProps {
  open: boolean;
  onClose: () => void;
}

export default function DesktopDownloadModal({ open, onClose }: DesktopDownloadModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#E4E4E0] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="desktop-modal-title" className="font-display text-lg font-semibold text-[#18181B]">
              Brick&apos;kitchen Python Masaüstü Sürümü
            </h2>
            <p className="mt-1 text-sm text-[#57534E]">
              Linux ve Windows&apos;ta çevrimdışı çalışan, yerel Gemini API anahtarı ayarlı ve testlerle doğrulanmış Python masaüstü paketi.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#F4F4F0] hover:text-[#18181B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-3 rounded-lg bg-[#F6F6F3] p-4 text-xs text-[#18181B]">
          <div>
            <p className="font-semibold">Linux Kurulumu</p>
            <p className="mt-1 font-mono text-[#57534E]">
              chmod +x run_linux.sh &amp;&amp; ./run_linux.sh
            </p>
          </div>
          <div className="border-t border-[#E4E4E0] pt-3">
            <p className="font-semibold">Windows Kurulumu</p>
            <p className="mt-1 font-mono text-[#57534E]">
              run_windows.bat dosyasına çift tıklayın
            </p>
          </div>
          <div className="border-t border-[#E4E4E0] pt-3">
            <p className="flex items-center gap-1.5 font-semibold">
              <Terminal className="h-3.5 w-3.5 text-[#D94826]" />
              <span>Otomatik Testler (6/6 Doğrulandı)</span>
            </p>
            <p className="mt-1 font-mono text-[#57534E]">
              python3 -m unittest discover -s tests -v
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E4E4E0] px-4 py-2 text-xs font-medium text-[#57534E] hover:bg-[#F4F4F0] hover:text-[#18181B]"
          >
            Kapat
          </button>
          <a
            href="/api/download-desktop"
            download="brick-kitchen-python.zip"
            className="inline-flex items-center gap-2 rounded-lg bg-[#D94826] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C13D1E] transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Python Paketini İndir (.zip)</span>
          </a>
        </div>
      </div>
    </div>
  );
}
