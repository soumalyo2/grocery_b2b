import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AppLanguage, TRANSLATIONS, TranslationDict } from './translations';
import { getLocalItem, setLocalItem } from '../../services/localDb';

const LANG_STORAGE_KEY = 'customer_app_language';

type NestedKeyOf<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${NestedKeyOf<T[K]>}`;
}[keyof T & string];

export type TranslationKey = NestedKeyOf<TranslationDict>;

interface LanguageContextValue {
  lang: AppLanguage;
  hydrated: boolean;
  setLang: (next: AppLanguage) => Promise<void>;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function lookup(dict: TranslationDict, key: string): string | undefined {
  return key.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object' && part in acc) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, dict) as string | undefined;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>('en');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await getLocalItem(LANG_STORAGE_KEY);
        if (active && (stored === 'en' || stored === 'hi')) {
          setLangState(stored);
        }
      } finally {
        if (active) setHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const setLang = useCallback(async (next: AppLanguage) => {
    setLangState(next);
    await setLocalItem(LANG_STORAGE_KEY, next);
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => {
      const raw = lookup(TRANSLATIONS[lang], key) ?? lookup(TRANSLATIONS.en, key) ?? key;
      if (!vars) return raw;
      return Object.entries(vars).reduce(
        (str, [k, v]) => str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v)),
        raw
      );
    },
    [lang]
  );

  return (
    <LanguageContext.Provider value={{ lang, hydrated, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used inside LanguageProvider');
  return ctx;
}
