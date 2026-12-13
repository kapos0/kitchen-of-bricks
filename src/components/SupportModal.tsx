import React, { useEffect } from 'react';
import { Coffee, ExternalLink, Heart, Scale, Star, X } from 'lucide-react';
import { CREATOR_INFO } from '../config/creator';
import { useI18n } from '../i18n/i18n';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
}

export const SupportModal: React.FC<SupportModalProps> = ({ open, onClose }) => {
  const { tx } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-modal-title"
      onClick={onClose}
      data-testid="support-modal"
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
              className="w-9 h-9 rounded-lg bg-[#D9381E] grid grid-cols-2 gap-1 p-2 shrink-0 shadow-2xs"
            >
              <span className="rounded-full bg-white/95" />
              <span className="rounded-full bg-white/95" />
              <span className="rounded-full bg-white/95" />
              <span className="rounded-full bg-white/95" />
            </span>
            <div className="min-w-0">
              <h2
                id="support-modal-title"
                className="font-display text-base font-bold text-[#1E2022] leading-tight"
              >
                {CREATOR_INFO.appName} — {tx('Açık Kaynak', 'Open Source')}
              </h2>
              <p className="text-xs text-[#5C6166] mt-0.5">
                {tx('Geliştirici:', 'Creator:')}{' '}
                <span className="font-semibold text-[#1E2022]">{CREATOR_INFO.authorName}</span>{' '}
                <span className="font-mono text-[11px]">(@{CREATOR_INFO.githubHandle})</span>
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
          <p className="text-xs leading-relaxed text-[#4B5056]">
            {tx(
              "Brick'kitchen, 3B yazıcı topluluğu için ücretsiz ve açık kaynak (",
              "Brick'kitchen is built free and open-source (",
            )}
            <strong>{CREATOR_INFO.licenseShort}</strong>
            {tx(
              ") olarak geliştirildi. Yeni 3B modeller, dilimleyici iyileştirmeleri ve filament testleri için bir kahve ısmarlayabilir veya GitHub'da yıldız vererek destek olabilirsiniz.",
              ') for the 3D printing community. You can support new 3D models, slicer calibration, and filament testing with a coffee or a GitHub star.',
            )}
          </p>

          <div className="space-y-2">
            {/* Primary Support: Buy Me a Coffee */}
            <a
              href={CREATOR_INFO.buyMeACoffeeUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="support-bmc-link"
              className="flex items-center justify-between gap-3 w-full px-3.5 py-2.5 rounded-lg bg-[#FFDD00] hover:bg-[#F5D300] text-[#1E2022] border border-[#E5C600] transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <Coffee className="w-4 h-4 shrink-0" />
                <span>
                  <span className="block text-xs font-bold leading-tight">Buy Me a Coffee</span>
                  <span className="block text-[11px] text-[#3A3D40]">
                    {tx(
                      'Bir kahve veya filament makarası desteği ver',
                      'Fuel new features with a coffee or filament spool',
                    )}
                  </span>
                </span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-75" />
            </a>

            {/* GitHub Sponsors */}
            <a
              href={CREATOR_INFO.githubSponsorsUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="support-sponsors-link"
              className="flex items-center justify-between gap-3 w-full px-3.5 py-2.5 rounded-lg bg-[#FAFAF8] hover:bg-[#F2F2EC] text-[#1E2022] border border-[#E4E4DF] transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <Heart className="w-4 h-4 text-[#D9381E] shrink-0" />
                <span>
                  <span className="block text-xs font-semibold leading-tight">GitHub Sponsors</span>
                  <span className="block text-[11px] text-[#5C6166]">
                    {tx(
                      `@${CREATOR_INFO.githubHandle} açık kaynak çalışmalarına sponsor ol`,
                      `Sponsor @${CREATOR_INFO.githubHandle}'s open-source work`,
                    )}
                  </span>
                </span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 text-[#5C6166] shrink-0" />
            </a>

            {/* GitHub Star */}
            <a
              href={CREATOR_INFO.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="support-github-link"
              className="flex items-center justify-between gap-3 w-full px-3.5 py-2.5 rounded-lg bg-[#1E2022] hover:bg-[#32363A] text-white transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <Star className="w-4 h-4 text-[#F5C542] shrink-0" />
                <span>
                  <span className="block text-xs font-semibold leading-tight">
                    {tx("GitHub'da Yıldızla", 'Star on GitHub')}
                  </span>
                  <span className="block text-[11px] text-white/75 font-mono">
                    {CREATOR_INFO.repoSlug}
                  </span>
                </span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 text-white/75 shrink-0" />
            </a>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#FAFAF8] border-t border-[#EFEFEA] flex items-center justify-between gap-2 text-[11px] text-[#5C6166]">
          <a
            href={CREATOR_INFO.licenseUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 hover:text-[#1E2022] transition-colors"
          >
            <Scale className="w-3.5 h-3.5" />
            <span>
              GNU {CREATOR_INFO.licenseShort} {tx('Lisansı', 'License')}
            </span>
          </a>
          <span className="font-mono">© {CREATOR_INFO.copyrightYear} {CREATOR_INFO.authorName}</span>
        </div>
      </div>
    </div>
  );
};
