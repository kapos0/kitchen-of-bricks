import React from 'react';
import { RotateCcw } from 'lucide-react';
import { detectInitialLanguage, LANG_STORAGE_KEY } from '../i18n/catalog';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function readActiveLang(): 'tr' | 'en' {
  if (typeof window === 'undefined') return 'tr';
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(LANG_STORAGE_KEY);
  } catch {
    stored = null;
  }
  return detectInitialLanguage(window.location.search, stored, window.navigator?.language);
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("[Brick'kitchen ErrorBoundary]", error, info.componentStack);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isEn = readActiveLang() === 'en';

    return (
      <div className="min-h-screen bg-[#FAF8F4] text-[#1C1917] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E7E3DC] rounded-xl p-6 space-y-4">
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold tracking-tight text-[#1C1917]">
              {isEn
                ? "Brick'kitchen encountered an unexpected error"
                : "Brick'kitchen beklenmeyen bir hatayla karşılaştı"}
            </h1>
            <p className="text-sm text-[#57534E] leading-relaxed">
              {isEn
                ? 'A temporary issue occurred while updating the model view or 3D scene. Reload the page to continue working.'
                : 'Model görünümü veya 3B sahne yeniden başlatılırken geçici bir sorun oluştu. Sayfayı yenileyerek çalışmaya devam edebilirsiniz.'}
            </p>
          </div>
          {this.state.message && (
            <div className="text-xs font-mono text-[#78716C] bg-[#FAF8F4] border border-[#E7E3DC] rounded-lg px-3 py-2 break-words">
              {this.state.message}
            </div>
          )}
          <button
            type="button"
            onClick={this.handleReload}
            className="w-full py-2.5 px-4 rounded-lg bg-[#D94E2A] hover:bg-[#B83E1E] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            {isEn ? 'Reload App' : 'Uygulamayı Yenile'}
          </button>
        </div>
      </div>
    );
  }
}
