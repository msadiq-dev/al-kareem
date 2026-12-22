'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import type { Lang } from '../types/store';

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
}

const LangContext = createContext<LangContextValue>({
  lang: 'en',
  setLang: () => {},
  toggleLang: () => {},
});

export function useLang(): LangContextValue {
  return useContext(LangContext);
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>('en');

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
  }, [lang]);

  return (
    <ErrorBoundary>
      <LangContext.Provider
        value={{
          lang,
          setLang,
          toggleLang: () => setLang((prev) => (prev === 'en' ? 'ur' : 'en')),
        }}
      >
        {children}
      </LangContext.Provider>
    </ErrorBoundary>
  );
}
