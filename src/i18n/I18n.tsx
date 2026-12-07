import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { STRINGS, type Copy, type Lang } from "./strings.ts";

interface I18nValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Copy;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    if (typeof localStorage === "undefined") return "lv";
    return localStorage.getItem("tilts.lang") === "en" ? "en" : "lv";
  });

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    localStorage.setItem("tilts.lang", next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = lang === "lv" ? "Tilts — PulseChain un Base" : "Tilts — PulseChain and Base";
  }, [lang]);

  const value = useMemo(() => ({ lang, setLang, t: STRINGS[lang] }), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
}
