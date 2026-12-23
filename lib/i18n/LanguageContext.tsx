'use client';

import React, { createContext, useContext, useState, ReactNode } from 'react';
import { AppLanguage, APP_TRANSLATIONS } from './translations';

const LANGUAGE_KEY = 'fig_app_language';

interface LanguageContextType {
  appLanguage: AppLanguage;
  setAppLanguage: (lang: AppLanguage) => void;
  t: (key: string) => string;
}

const LanguageContext = createContext<LanguageContextType>({
  appLanguage: 'en',
  setAppLanguage: () => {},
  t: (key: string) => key,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [appLanguage] = useState<AppLanguage>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(LANGUAGE_KEY);
        if (saved === 'en') {
          return 'en';
        }
      } catch (err) {
        console.error('Failed to read app language setting:', err);
      }
    }
    return 'en';
  });

  const setAppLanguage: LanguageContextType['setAppLanguage'] = () => {
    // UI is locked to English ('en'); keep signature as a safe no-op for existing callers.
  };

  const t = (key: string): string => {
    return APP_TRANSLATIONS.en[key] || key;
  };

  return (
    <LanguageContext.Provider value={{ appLanguage, setAppLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useTranslation() {
  return useContext(LanguageContext);
}
