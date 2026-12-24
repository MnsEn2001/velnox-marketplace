import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  isLanguage,
  languageLabel,
  type Language,
} from "./config";
import { cachedDictionary, fallbackDictionary, loadDictionary } from "./locales/runtime";
import type { Dict } from "./locales/dictionary-types";

export type TranslateVars = Record<string, string | number>;

export interface TranslateFn {
  (key: string, vars?: TranslateVars): string;
}

export interface LanguageContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: TranslateFn;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function readStoredLanguage(): Language {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch {
    // storage unavailable — fall through to default
  }
  return DEFAULT_LANGUAGE;
}

/** Dot-path lookup with safe traversal. Returns the raw node (any type). */
function resolveNode(
  dict: Record<string, unknown> | undefined,
  path: string,
): unknown {
  if (!dict) return undefined;
  let node: unknown = dict;
  for (const part of path.split(".")) {
    if (node == null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

/** Dot-path lookup that only accepts strings (the t() contract). */
function resolvePath(
  dict: Record<string, unknown> | undefined,
  path: string,
): string | undefined {
  const node = resolveNode(dict, path);
  return typeof node === "string" ? node : undefined;
}

function interpolate(raw: string, vars?: TranslateVars): string {
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/**
 * Build a t() for a language. Missing keys fall back to Thai, then to the key
 * itself (never "undefined", never a crash). Missing keys are logged once in
 * development so gaps are caught early.
 */
function makeT(dict: Dict): TranslateFn {
  const warned = new Set<string>();
  return (key, vars) => {
    const raw =
      resolvePath(dict, key) ??
      resolvePath(fallbackDictionary, key) ??
      key;
    if (raw === key && !warned.has(key)) {
      warned.add(key);
      if (import.meta.env.DEV) {
        // A value that exists but is not a string (e.g. a function) would also
        // land here — say which one it was instead of only "missing".
        const node = resolveNode(dict, key);
        console.warn(
          node === undefined
            ? `[i18n] missing translation key: ${key}`
            : `[i18n] translation key "${key}" is a ${typeof node}, not a string`,
        );
      }
    }
    return interpolate(raw, vars);
  };
}

const fallbackT: TranslateFn = makeT(fallbackDictionary);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [initial] = useState<Language>(readStoredLanguage);
  const [active,setActive] = useState<{lang:Language;dict:Dict}>(() => {
    const cached = cachedDictionary(initial);
    return cached ? {lang:initial,dict:cached} : {lang:DEFAULT_LANGUAGE,dict:fallbackDictionary};
  });
  const [initializing,setInitializing] = useState(() => !cachedDictionary(initial));
  const [loadFailed,setLoadFailed] = useState(false);
  const revision=useRef(0);
  const alive=useRef(true);

  useEffect(() => {
    alive.current=true;
    const request=++revision.current;
    const cached=cachedDictionary(initial);
    if(cached){setActive({lang:initial,dict:cached});setInitializing(false);}
    else{
      // Render the chosen language atomically, not a flash of Thai mixed with
      // another locale. A failed initial request retains a usable Thai fallback.
      void loadDictionary(initial).then(dict=>{
        if(alive.current&&request===revision.current)setActive({lang:initial,dict});
      }).catch(()=>{if(alive.current&&request===revision.current)setLoadFailed(true);}).finally(()=>{
        if(alive.current&&request===revision.current)setInitializing(false);
      });
    }
    return()=>{alive.current=false;revision.current++;};
  },[initial]);

  const setLang=useCallback((next:Language)=>{
    if(!isLanguage(next))return;
    const request=++revision.current;
    setLoadFailed(false);
    const apply=(dict:Dict)=>{
      if(!alive.current||request!==revision.current)return;
      setActive({lang:next,dict});setInitializing(false);
      try{localStorage.setItem(LANGUAGE_STORAGE_KEY,next);}catch{/* storage unavailable */}
    };
    const cached=cachedDictionary(next);
    if(cached){apply(cached);return;}
    // Keep the currently rendered language until the selected dictionary is
    // ready; missing network chunks never leave a partially translated screen.
    void loadDictionary(next).then(apply).catch(()=>{if(alive.current&&request===revision.current){setInitializing(false);setLoadFailed(true);}});
  },[]);

  useEffect(()=>{
    if(initializing)return;
    try{document.documentElement.lang=active.lang;}catch{/* non-browser environment */}
  },[active.lang,initializing]);

  const t=useMemo(()=>makeT(active.dict),[active.dict]);
  const value=useMemo(()=>({lang:active.lang,setLang,t}),[active.lang,setLang,t]);
  return <LanguageContext.Provider value={value}>{initializing?
    <div className="min-h-screen grid place-items-center" role="status" aria-busy="true" lang={initial}>
      <span>{initial==="my"?"ဘာသာစကားကို ဖွင့်နေသည်":initial==="en"?"Loading language":"กำลังโหลดภาษา"}</span>
    </div>:<>{loadFailed&&<p role="alert" className="bg-amber-50 px-3 py-2 text-center text-sm text-amber-900">{active.lang==="my"?"ဘာသာစကားကို ဖွင့်၍မရပါ။ ထပ်မံရွေးချယ်ပါ သို့မဟုတ် စာမျက်နှာကို ပြန်ဖွင့်ပါ။":active.lang==="en"?"Language could not be loaded. Try selecting it again or reload.":"โหลดภาษาไม่สำเร็จ กรุณาเลือกใหม่หรือรีเฟรชหน้าเว็บ"}</p>}{children}</>}</LanguageContext.Provider>;
}

/**
 * Access the active language + t(). Safe outside a provider (e.g. shared
 * components rendered by other apps): falls back to Thai with a no-op setter.
 */
export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) return { lang: DEFAULT_LANGUAGE, setLang: () => {}, t: fallbackT };
  return ctx;
}

export { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES, languageLabel };
export type { Language };
