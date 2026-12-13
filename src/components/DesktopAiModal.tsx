import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { CREATOR_INFO } from '../config/creator';
import { useI18n } from '../i18n/i18n';

interface BrickKitchenDesktopBridge {
  isElectron?: boolean;
  platform?: string;
  openAiConfigFile?: () => Promise<{ opened: boolean; filePath: string }>;
  reloadAiConfig?: () => Promise<{ aiConfigured: boolean }>;
}

declare global {
  interface Window {
    brickKitchenDesktop?: BrickKitchenDesktopBridge;
  }
}

interface DesktopAiModalProps {
  open: boolean;
  onClose: () => void;
  onAiActivated?: () => void;
}

export const DesktopAiModal: React.FC<DesktopAiModalProps> = ({
  open,
  onClose,
  onAiActivated,
}) => {
  const { tx } = useI18n();
  const desktopBridge =
    typeof window !== 'undefined' ? window.brickKitchenDesktop : undefined;
  const isElectron = Boolean(desktopBridge?.isElectron);

  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStatusMessage(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleOpenConfigFile = async () => {
    if (!desktopBridge?.openAiConfigFile) return;
    try {
      const result = await desktopBridge.openAiConfigFile();
      setOpenedPath(result.filePath);
      setStatusMessage(
        tx(
          'gemini-key.txt metin düzenleyicide açıldı. Kaydettikten sonra aşağıdaki "AI Modunu Etkinleştir" butonuna tıklayın.',
          'Opened gemini-key.txt in your text editor. Save the file, then click "Activate AI Mode" below.',
        ),
      );
    } catch {
      setStatusMessage(
        tx(
          'Ayar dosyası açılamadı. Dosya menüsünden "AI Ayar Dosyasını Aç" seçeneğini deneyin.',
          'Could not open config file. Try "Open AI Config File" from the File menu.',
        ),
      );
    }
  };

  const handleReloadConfig = async () => {
    setChecking(true);
    setStatusMessage(null);
    try {
      let configured = false;
      if (desktopBridge?.reloadAiConfig) {
        const res = await desktopBridge.reloadAiConfig();
        configured = Boolean(res?.aiConfigured);
      } else {
        const r = await fetch('/api/health');
        const d = r.ok ? ((await r.json()) as { aiConfigured?: boolean }) : null;
        configured = Boolean(d?.aiConfigured);
      }
      if (configured) {
        onAiActivated?.();
        onClose();
      } else {
        setStatusMessage(
          tx(
            'Henüz geçerli bir yapılandırma algılanmadı. gemini-key.txt dosyasını kaydedip tekrar deneyin.',
            'No active configuration detected yet. Save gemini-key.txt and try again.',
          ),
        );
      }
    } catch {
      setStatusMessage(
        tx(
          'Yapılandırma kontrol edilirken bir hata oluştu.',
          'Could not verify configuration right now.',
        ),
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-ai-modal-title"
      onClick={onClose}
      data-testid="desktop-ai-modal"
    >
      <div
        className="w-full max-w-md rounded-xl bg-white border border-[#E4E4DF] shadow-xl overflow-hidden bk-step-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4 border-b border-[#EFEFEA]">
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-lg bg-[#1E2022] text-white flex items-center justify-center shrink-0 shadow-2xs"
            >
              <Sparkles className="w-4 h-4 text-[#FFDD00]" />
            </span>
            <div className="min-w-0">
              <h2
                id="desktop-ai-modal-title"
                className="font-display text-base font-bold text-[#1E2022] leading-tight"
              >
                {isElectron
                  ? tx('Masaüstü AI Modu Kurulumu', 'Desktop AI Mode Setup')
                  : tx('AI Modu & Masaüstü Uygulama', 'AI Mode & Desktop App')}
              </h2>
              <p className="text-xs text-[#5C6166] mt-0.5">
                {tx(
                  'Yerel sunucu ile özel ve güvenli AI üretimi',
                  'Private local-server AI generation on your machine',
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx('Kapat', 'Close')}
            className="p-1.5 rounded-lg text-[#5C6166] hover:text-[#1E2022] hover:bg-[#F4F4F0] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3.5">
          {isElectron ? (
            <>
              <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-3 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#2E7D32] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-[#4B5056]">
                  <p className="font-semibold text-[#1E2022]">
                    {tx(
                      'Tek Tıkla Kolay Kurulum (.env oluşturmanıza gerek yok)',
                      'One-Click Setup (No hidden .env files needed)',
                    )}
                  </p>
                  <p className="mt-0.5">
                    {tx(
                      'Aşağıdaki butona tıkladığınızda Brick\'kitchen sizin için hazır bir "gemini-key.txt" dosyası oluşturup Not Defteri\'nde açar. Dosyayı kaydedip etkinleştirdiğinizde bu bildirim otomatik olarak kaybolur.',
                      'Click below to automatically create and open "gemini-key.txt" in your default text editor. Once saved and activated, this notice disappears automatically.',
                    )}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void handleOpenConfigFile()}
                  data-testid="desktop-ai-open-file-btn"
                  className="flex items-center justify-between gap-3 w-full px-3.5 py-2.5 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] text-white transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 text-left">
                    <FileText className="w-4 h-4 shrink-0" />
                    <span>
                      <span className="block text-xs font-semibold leading-tight">
                        {tx(
                          '1. Ayar Dosyasını Aç (gemini-key.txt)',
                          '1. Open Config File (gemini-key.txt)',
                        )}
                      </span>
                      <span className="block text-[11px] text-white/80">
                        {tx(
                          'Otomatik oluşturulur ve metin düzenleyicide açılır',
                          'Created automatically and opened in your text editor',
                        )}
                      </span>
                    </span>
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
                </button>

                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void handleReloadConfig()}
                  data-testid="desktop-ai-activate-btn"
                  className="flex items-center justify-center gap-2 w-full px-3.5 py-2.5 rounded-lg bg-[#1E2022] hover:bg-[#32363A] disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {checking ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#86EFAC]" />
                  )}
                  <span>
                    {tx(
                      '2. Kaydettim, AI Modunu Etkinleştir',
                      '2. I Saved It — Activate AI Mode',
                    )}
                  </span>
                </button>
              </div>

              {openedPath && (
                <p className="text-[10.5px] font-mono text-[#5C6166] bg-[#F4F4F0] px-2.5 py-1.5 rounded-md break-all">
                  {openedPath}
                </p>
              )}

              {statusMessage && (
                <p className="text-xs text-[#6E4F1D] bg-[#FFFBEB] border border-[#F5E0A9] rounded-lg px-3 py-2">
                  {statusMessage}
                </p>
              )}
            </>
          ) : (
            <>
              {/* Web edition notice */}
              <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-3 flex items-start gap-2.5">
                <Cpu className="w-4 h-4 text-[#D9381E] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-[#4B5056]">
                  <p className="font-semibold text-[#1E2022]">
                    {tx('Web Sürümü — %100 Ücretsiz & Çevrimdışı', 'Web Edition — 100% Free & Offline')}
                  </p>
                  <p className="mt-0.5">
                    {tx(
                      'Tarayıcıdaki bu sürüm yerleşik yerel 3B/2B motoruyla hesap gerekmeden çalışır. Tüm hazır modeller, katman editörü, montaj kılavuzu ve STL/PDF dışa aktarım tamamen ücretsizdir.',
                      'This browser edition runs locally with built-in 3D & 2D engines — no account required. All presets, layer editing, assembly guides, and STL/PDF exports work free.',
                    )}
                  </p>
                </div>
              </div>

              {/* Desktop AI explanation */}
              <div className="rounded-lg border border-[#E4E4DF] bg-white p-3 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#2E7D32] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-[#4B5056]">
                  <p className="font-semibold text-[#1E2022]">
                    {tx(
                      'AI Destekli 3B Üretim İçin Masaüstü Sürümünü İndirin',
                      'Download the Desktop App for AI-Assisted 3D Generation',
                    )}
                  </p>
                  <p className="mt-0.5">
                    {tx(
                      'Güvenlik gereği tarayıcıda özel anahtar saklanmaz. AI ile 3B model üretme ve tarife göre geliştirme özelliklerini kendi bilgisayarınızda tek tıkla (gemini-key.txt ile) çalıştırmak için GitHub Releases üzerinden ücretsiz Windows (.exe) veya Linux (.AppImage) paketini indirebilirsiniz.',
                      'For security, private credentials are never stored in the browser. To run AI 3D synthesis and prompt refinement privately on your computer with one-click setup (gemini-key.txt), download the free portable Windows (.exe) or Linux (.AppImage) app from GitHub Releases.',
                    )}
                  </p>
                </div>
              </div>

              {/* Action links */}
              <div className="space-y-2 pt-0.5">
                <a
                  href={CREATOR_INFO.releasesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="desktop-ai-releases-link"
                  className="flex items-center justify-between gap-3 w-full px-3.5 py-2.5 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] text-white transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Download className="w-4 h-4 shrink-0" />
                    <span>
                      <span className="block text-xs font-semibold leading-tight">
                        {tx('Masaüstü Uygulamasını İndir (Releases)', 'Download Desktop App (Releases)')}
                      </span>
                      <span className="block text-[11px] text-white/80">
                        {tx('Windows (.exe) · Linux (.AppImage / .tar.gz)', 'Windows (.exe) · Linux (.AppImage / .tar.gz)')}
                      </span>
                    </span>
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
                </a>

                <a
                  href={`${CREATOR_INFO.repoUrl}#quick-start`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="desktop-ai-docs-link"
                  className="flex items-center justify-between gap-3 w-full px-3.5 py-2.5 rounded-lg bg-[#FAFAF8] hover:bg-[#F2F2EC] text-[#1E2022] border border-[#E4E4DF] transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 text-[#5C6166] shrink-0" />
                    <span>
                      <span className="block text-xs font-semibold leading-tight">
                        {tx('Yerel Kurulum & AI Rehberi', 'Local Setup & AI Guide')}
                      </span>
                      <span className="block text-[11px] text-[#5C6166] font-mono">
                        {CREATOR_INFO.repoSlug}
                      </span>
                    </span>
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#5C6166] shrink-0" />
                </a>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#FAFAF8] border-t border-[#EFEFEA] flex items-center justify-between gap-2 text-[11px] text-[#5C6166]">
          <span>
            {tx('Ücretsiz & Açık Kaynak', 'Free & Open Source')} ({CREATOR_INFO.licenseShort})
          </span>
          <button
            type="button"
            onClick={onClose}
            className="font-semibold text-[#1E2022] hover:underline cursor-pointer"
          >
            {tx('Tamam', 'Got it')}
          </button>
        </div>
      </div>
    </div>
  );
};
