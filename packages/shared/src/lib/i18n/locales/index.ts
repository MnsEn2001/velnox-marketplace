/** All dictionaries for tooling/compatibility. Runtime imports the selected locale directly. */
import type { Language } from "../config";
import type { Dict } from "./dictionary-types";
import { dictionary as th } from "./th-dictionary";
import { dictionary as en } from "./en-dictionary";
import { dictionary as my } from "./my-dictionary";
export type { Dict } from "./dictionary-types";
export const translations: Record<Language, Dict> = { th, en, my };
