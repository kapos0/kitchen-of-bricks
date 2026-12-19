import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { detectInitialLanguage, LANG_STORAGE_KEY, type Language } from './catalog';

interface I18nContextValue {
  lang: Language;
  isEn: boolean;
  setLang: (next: Language) => void;
  toggleLang: () => void;
  /** Concise bilingual helper: returns Turkish text when lang==='tr', English when lang==='en'. */
  tx: (trText: string, enText: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'tr',
  isEn: false,
  setLang: () => {},
  toggleLang: () => {},
  tx: (trText) => trText,
});

export function readInitialClientLang(): Language {
  if (typeof window === 'undefined') return 'tr';
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(LANG_STORAGE_KEY);
  } catch {
    stored = null;
  }
  return detectInitialLanguage(window.location.search, stored, window.navigator?.language ?? null);
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(readInitialClientLang);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: Language = prev === 'tr' ? 'en' : 'tr';
      try {
        window.localStorage.setItem(LANG_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    document.title =
      lang === 'en'
        ? "Brick'kitchen — 3D Brick Design & Printable STL Studio"
        : "Brick'kitchen — 3B Brick Tasarım ve Baskı Atölyesi";
    void (window as { brickKitchenDesktop?: { setLanguage?: (l: Language) => Promise<unknown> } })
      .brickKitchenDesktop?.setLanguage?.(lang);
  }, [lang]);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      isEn: lang === 'en',
      setLang,
      toggleLang,
      tx: (trText: string, enText: string) => (lang === 'en' ? enText : trText),
    }),
    [lang, setLang, toggleLang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export type { Language } from './catalog';
