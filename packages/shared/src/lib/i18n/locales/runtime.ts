import type { Language } from "../config";
import type { Dict } from "./dictionary-types";
import { dictionary as thai } from "./th-dictionary";

export const fallbackDictionary: Dict = thai;
const loaded = new Map<Language, Dict>([["th", thai]]);
const pending = new Map<Language, Promise<Dict>>();
const imports: Record<Exclude<Language,"th">, () => Promise<{dictionary:Dict}>> = {
  en: () => import("./en-dictionary"),
  my: () => import("./my-dictionary"),
};

export function cachedDictionary(language: Language): Dict | undefined {
  return loaded.get(language);
}

export async function loadDictionary(language: Language): Promise<Dict> {
  const existing=loaded.get(language);
  if(existing)return existing;
  const current=pending.get(language);
  if(current)return current;
  if(language==="th")return thai;
  const request=imports[language]().then(module=>{
    loaded.set(language,module.dictionary);
    return module.dictionary;
  }).finally(()=>pending.delete(language));
  pending.set(language,request);
  return request;
}
