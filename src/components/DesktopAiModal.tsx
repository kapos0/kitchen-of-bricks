import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { CREATOR_INFO } from '../config/creator';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { useI18n } from '../i18n/i18n';
import {
  buildAiRequestHeaders,
  clearUserGeminiApiKey,
  loadUserGeminiApiKey,
  saveUserGeminiApiKey,
} from '../utils/userApiKey';

export interface DesktopAiStatus {
  aiConfigured: boolean;
  fileKeySaved?: boolean;
  maskedKey?: string | null;
  keySource?: 'file' | 'env' | 'none';
  configPath?: string;
}

interface BrickKitchenDesktopBridge {
  isElectron?: boolean;
  openAiConfigFile?: () => Promise<{ opened: boolean; filePath: string }>;
  reloadAiConfig?: () => Promise<DesktopAiStatus>;
  getAiStatus?: () => Promise<DesktopAiStatus>;
  saveAiKey?: (apiKey: string) => Promise<{ ok: boolean; error?: string } & DesktopAiStatus>;
  clearAiKey?: () => Promise<{ ok: boolean } & DesktopAiStatus>;
  setLanguage?: (lang: 'tr' | 'en') => Promise<{ lang: 'tr' | 'en' }>;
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
  userApiKey?: string;
  onUserApiKeyChange?: (key: string) => void;
  serverAiConfigured?: boolean;
  byokBackendSupported?: boolean;
}

export const DesktopAiModal: React.FC<DesktopAiModalProps> = ({
  open,
  onClose,
  onAiActivated,
  userApiKey = '',
  onUserApiKeyChange,
  serverAiConfigured = false,
  byokBackendSupported = true,
}) => {
  const { tx, lang } = useI18n();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(open, dialogRef, onClose);

  const desktopBridge =
    typeof window !== 'undefined' ? window.brickKitchenDesktop : undefined;
  const isElectron = Boolean(desktopBridge?.isElectron);

  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [rememberInBrowser, setRememberInBrowser] = useState(false);
  const [desktopStatus, setDesktopStatus] = useState<DesktopAiStatus | null>(null);
  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'info' | 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStatusMessage(null);
    setShowKey(false);
    if (isElectron) {
      setKeyInput('');
      void desktopBridge?.getAiStatus?.().then((st) => {
        if (st) {
          setDesktopStatus(st);
          if (st.configPath) setOpenedPath(st.configPath);
        }
      });
    } else {
      const stored = loadUserGeminiApiKey();
      setKeyInput(userApiKey || stored.key);
      setRememberInBrowser(stored.rememberInBrowser);
    }
  }, [open, isElectron, desktopBridge, userApiKey]);

  if (!open) return null;

  const trimmedInput = keyInput.trim();

  const verifyKeyWithBackend = async (candidateKey?: string): Promise<{ ok: boolean; model?: string; error?: string }> => {
    try {
      const res = await fetch('/api/verify-ai-key', {
        method: 'POST',
        cache: 'no-store',
        headers: buildAiRequestHeaders(candidateKey),
        body: JSON.stringify({ language: lang }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        valid?: boolean;
        model?: string;
        error?: string;
      };
      if (res.ok && data.valid) {
        return { ok: true, model: data.model };
      }
      return {
        ok: false,
        error:
          data.error ||
          tx('API anahtarı doğrulanamadı.', 'Could not verify this API key.'),
      };
    } catch {
      return {
        ok: false,
        error: tx(
          'Doğrulama servisine ulaşılamadı. Bağlantınızı kontrol edin.',
          'Could not reach verification endpoint. Check your connection.',
        ),
      };
    }
  };

  const handleSaveWebKey = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      if (!trimmedInput) {
        clearUserGeminiApiKey();
        onUserApiKeyChange?.('');
        setStatusMessage({
          kind: 'info',
          text: tx(
            'Kayıtlı tarayıcı anahtarı temizlendi.',
            'Stored browser API key cleared.',
          ),
        });
        return;
      }

      if (trimmedInput.length < 16 || /\s/.test(trimmedInput)) {
        setStatusMessage({
          kind: 'err',
          text: tx(
            'Geçerli bir Gemini API anahtarı girin (en az 16 karakter, boşluksuz).',
            'Enter a valid Gemini API key (at least 16 characters, no spaces).',
          ),
        });
        return;
      }

      if (!byokBackendSupported) {
        saveUserGeminiApiKey(trimmedInput, rememberInBrowser);
        onUserApiKeyChange?.(trimmedInput);
        setStatusMessage({
          kind: 'info',
          text: tx(
            'Anahtar tarayıcıda saklandı, ancak bu statik yayında AI proxy uç noktası bulunmuyor.',
            'Key saved locally, though this static host does not expose an AI proxy endpoint.',
          ),
        });
        return;
      }

      const check = await verifyKeyWithBackend(trimmedInput);
      if (!check.ok) {
        setStatusMessage({ kind: 'err', text: check.error || tx('Anahtar geçersiz.', 'Invalid key.') });
        return;
      }

      const saved = saveUserGeminiApiKey(trimmedInput, rememberInBrowser);
      onUserApiKeyChange?.(saved);
      onAiActivated?.();
      setStatusMessage({
        kind: 'ok',
        text: tx(
          `Anahtar doğrulandı ve etkinleştirildi (${check.model ?? 'Gemini'}).`,
          `Key verified and activated (${check.model ?? 'Gemini'}).`,
        ),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleClearWebKey = () => {
    clearUserGeminiApiKey();
    setKeyInput('');
    onUserApiKeyChange?.('');
    setStatusMessage({
      kind: 'info',
      text: tx(
        'Tarayıcıdaki Gemini API anahtarı silindi.',
        'Removed your Gemini API key from browser storage.',
      ),
    });
  };

  const handleSaveDesktopKey = async () => {
    if (!desktopBridge?.saveAiKey) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const check = await verifyKeyWithBackend(trimmedInput);
      if (!check.ok) {
        setStatusMessage({ kind: 'err', text: check.error || tx('Anahtar geçersiz.', 'Invalid key.') });
        return;
      }
      const res = await desktopBridge.saveAiKey(trimmedInput);
      setDesktopStatus(res);
      if (res.configPath) setOpenedPath(res.configPath);
      if (res.ok && res.aiConfigured) {
        setKeyInput('');
        onAiActivated?.();
        setStatusMessage({
          kind: 'ok',
          text: tx(
            `Anahtar doğrulandı ve yerel gemini-key.txt dosyasına kaydedildi (${check.model ?? 'Gemini'}).`,
            `Key verified and saved to local gemini-key.txt (${check.model ?? 'Gemini'}).`,
          ),
        });
      } else {
        setStatusMessage({
          kind: 'err',
          text: res.error || tx('Anahtar kaydedilemedi.', 'Could not save key.'),
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClearDesktopKey = async () => {
    if (!desktopBridge?.clearAiKey) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await desktopBridge.clearAiKey();
      setDesktopStatus(res);
      setKeyInput('');
      onAiActivated?.();
      setStatusMessage({
        kind: 'info',
        text: tx(
          'Yerel gemini-key.txt anahtarı temizlendi.',
          'Cleared key from local gemini-key.txt.',
        ),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenConfigFile = async () => {
    if (!desktopBridge?.openAiConfigFile) return;
    try {
      const result = await desktopBridge.openAiConfigFile();
      setOpenedPath(result.filePath);
      setStatusMessage({
        kind: 'info',
        text: tx(
          'gemini-key.txt metin düzenleyicide açıldı. Kaydettikten sonra "Dosyayı Yeniden Yükle" butonuna tıklayın.',
          'Opened gemini-key.txt in your text editor. Save the file, then click "Reload File" below.',
        ),
      });
    } catch {
      setStatusMessage({
        kind: 'err',
        text: tx(
          'Ayar dosyası açılamadı. Anahtarı doğrudan yukarıdaki kutuya yapıştırıp kaydedebilirsiniz.',
          'Could not open config file. You can paste and save your key directly in the field above.',
        ),
      });
    }
  };

  const handleReloadConfig = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      if (desktopBridge?.reloadAiConfig) {
        const res = await desktopBridge.reloadAiConfig();
        setDesktopStatus(res);
        if (res.configPath) setOpenedPath(res.configPath);
        if (res.aiConfigured) {
          onAiActivated?.();
          setStatusMessage({
            kind: 'ok',
            text: tx('AI yapılandırması yenilendi ve etkin!', 'AI config reloaded and active!'),
          });
        } else {
          setStatusMessage({
            kind: 'info',
            text: tx(
              'Henüz geçerli bir anahtar algılanmadı.',
              'No valid API key detected yet.',
            ),
          });
        }
      } else {
        const r = await fetch('/api/health', { cache: 'no-store' });
        const d = r.ok ? ((await r.json()) as { aiConfigured?: boolean }) : null;
        if (d?.aiConfigured) {
          onAiActivated?.();
          onClose();
        }
      }
    } catch {
      setStatusMessage({
        kind: 'err',
        text: tx('Yapılandırma kontrol edilirken bir hata oluştu.', 'Could not verify configuration right now.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const statusClasses =
    statusMessage?.kind === 'ok'
      ? 'text-[#14532D] bg-[#F0FDF4] border-[#BBF7D0]'
      : statusMessage?.kind === 'err'
        ? 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
        : 'text-[#6E4F1D] bg-[#FFFBEB] border-[#F5E0A9]';

  const activeWebKey = !isElectron && Boolean(userApiKey);
  const activeDesktopKey = isElectron && Boolean(desktopStatus?.aiConfigured);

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
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-xl bg-white border border-[#E4E4DF] shadow-xl overflow-hidden bk-step-enter outline-none"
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
                  ? tx('Masaüstü AI Anahtar Ayarları', 'Desktop AI Key Settings')
                  : tx('Gemini AI Anahtarım (BYOK)', 'My Gemini API Key (BYOK)')}
              </h2>
              <p className="text-xs text-[#5C6166] mt-0.5">
                {tx(
                  'Kendi ücretsiz/ücretli Gemini anahtarınızla isteğe bağlı AI üretimi',
                  'Optional AI generation using your own Gemini API key',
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
        <div className="px-5 py-4 space-y-3.5 max-h-[75vh] overflow-y-auto">
          {/* Active Status Banner */}
          <div className="rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] p-3 flex items-start gap-2.5">
            <ShieldCheck
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                activeWebKey || activeDesktopKey || serverAiConfigured ? 'text-[#2E7D32]' : 'text-[#5C6166]'
              }`}
            />
            <div className="text-xs leading-relaxed text-[#4B5056]">
              <p className="font-semibold text-[#1E2022]">
                {activeDesktopKey
                  ? tx(
                      `AI Aktif (${desktopStatus?.maskedKey ?? 'kayıtlı anahtar'})`,
                      `AI Active (${desktopStatus?.maskedKey ?? 'saved key'})`,
                    )
                  : activeWebKey
                    ? tx('Kendi API Anahtarınız Aktif', 'Your Own API Key Is Active')
                    : serverAiConfigured
                      ? tx('Sunucu AI Anahtarı Tanımlı', 'Host AI Key Configured')
                      : tx(
                          'Çevrimdışı Yerel Motor Aktif (Anahtar Zorunlu Değil)',
                          'Offline Local Engine Active (No Key Required)',
                        )}
              </p>
              <p className="mt-0.5">
                {tx(
                  'Kendi anahtarınızı girdiğinizde API maliyeti/kotası doğrudan Google AI Studio hesabınıza yansır; Brick\'kitchen sunucusu anahtarınızı kaydetmez veya günlüklemez.',
                  'When you supply your own key, usage bills strictly to your Google AI Studio account. Brick\'kitchen never stores or logs your key on any server.',
                )}
              </p>
            </div>
          </div>

          {/* API Key Input Field (BOTH Web & Electron!) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="bk-api-key-input" className="text-xs font-semibold text-[#1E2022] inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#D9381E]" />
                {tx('Gemini API Anahtarı', 'Gemini API Key')}
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-medium text-[#D9381E] hover:underline inline-flex items-center gap-1"
              >
                {tx('Anahtar Al', 'Get Key')}
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="relative">
              <input
                id="bk-api-key-input"
                type={showKey ? 'text' : 'password'}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  isElectron && desktopStatus?.maskedKey
                    ? `${desktopStatus.maskedKey} — ${tx('değiştirmek için yenisini yapıştırın', 'paste a new key to replace')}`
                    : 'AIzaSy...'
                }
                data-testid="api-key-input"
                className="w-full rounded-lg border border-[#D8D8D2] bg-white pl-3 pr-9 py-2 text-xs font-mono text-[#1E2022] focus:outline-none focus:border-[#D9381E] focus:ring-1 focus:ring-[#D9381E]/30"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? tx('Anahtarı gizle', 'Hide key') : tx('Anahtarı göster', 'Show key')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#5C6166] hover:text-[#1E2022] cursor-pointer"
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            {!isElectron && (
              <label className="flex items-center gap-2 text-[11px] text-[#5C6166] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberInBrowser}
                  onChange={(e) => setRememberInBrowser(e.target.checked)}
                  className="accent-[#D9381E]"
                />
                {tx(
                  'Bu tarayıcıda hatırla (işaretlenmezse sekme kapanınca silinir)',
                  'Remember in this browser (otherwise cleared when tab closes)',
                )}
              </label>
            )}

            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={busy || !trimmedInput}
                onClick={() => void (isElectron ? handleSaveDesktopKey() : handleSaveWebKey())}
                data-testid="api-key-save-btn"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#D9381E] hover:bg-[#BD2E17] disabled:opacity-55 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {busy ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {isElectron
                    ? tx('Doğrula & Kaydet', 'Verify & Save')
                    : tx('Doğrula & Kullan', 'Verify & Activate')}
                </span>
              </button>

              {(activeWebKey || (isElectron && desktopStatus?.fileKeySaved)) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void (isElectron ? handleClearDesktopKey() : handleClearWebKey())}
                  data-testid="api-key-clear-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:bg-[#F2F2EC] text-[#5C6166] hover:text-[#991B1B] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{tx('Temizle', 'Clear')}</span>
                </button>
              )}
            </div>
          </div>

          {statusMessage && (
            <p className={`text-xs border rounded-lg px-3 py-2 ${statusClasses}`}>
              {statusMessage.text}
            </p>
          )}

          {/* Electron advanced file editing */}
          {isElectron ? (
            <div className="pt-2 border-t border-[#EFEFEA] space-y-2">
              <p className="text-[11px] font-medium text-[#5C6166]">
                {tx('İleri Düzey (Dosya Üzerinden Düzenleme)', 'Advanced (Edit File Directly)')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleOpenConfigFile()}
                  data-testid="desktop-ai-open-file-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:bg-[#F2F2EC] text-[#1E2022] text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#5C6166]" />
                  <span>{tx('gemini-key.txt Aç', 'Open File')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReloadConfig()}
                  data-testid="desktop-ai-activate-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1E2022] hover:bg-[#32363A] disabled:opacity-60 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  <span>{tx('Dosyayı Yenile', 'Reload File')}</span>
                </button>
              </div>
              {openedPath && (
                <p className="text-[10px] font-mono text-[#5C6166] bg-[#F4F4F0] px-2.5 py-1.5 rounded-md break-all">
                  {openedPath}
                </p>
              )}
            </div>
          ) : (
            <div className="pt-2 border-t border-[#EFEFEA] space-y-2">
              {!byokBackendSupported && (
                <p className="text-[11px] text-[#6E4F1D] bg-[#FFFBEB] border border-[#F5E0A9] rounded-lg px-3 py-2">
                  {tx(
                    'Bu statik yayında /api proxy sunucusu etkin değil. Netlify Functions ile dağıtarak veya Masaüstü uygulamasını indirerek kendi API anahtarınızı kullanabilirsiniz.',
                    'This static deployment does not have an /api proxy active. Deploy with Netlify Functions or use the Desktop App to run with your own API key.',
                  )}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={CREATOR_INFO.releasesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="desktop-ai-releases-link"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:bg-[#F2F2EC] text-[#1E2022] text-[11px] font-semibold transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-[#5C6166]" />
                  <span>{tx('Masaüstü Sürüm', 'Desktop App')}</span>
                </a>
                <a
                  href={`${CREATOR_INFO.repoUrl}#quick-start`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="desktop-ai-docs-link"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4DF] bg-[#FAFAF8] hover:bg-[#F2F2EC] text-[#1E2022] text-[11px] font-semibold transition-colors"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#5C6166]" />
                  <span>{tx('Kurulum Rehberi', 'Setup Guide')}</span>
                </a>
              </div>
            </div>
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
            {tx('Tamam', 'Done')}
          </button>
        </div>
      </div>
    </div>
  );
};
