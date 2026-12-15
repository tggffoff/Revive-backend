import fs from "node:fs";
import { CONFIG_PATH } from "./paths";
import { FR_RULES } from "./locales/fr";

/**
 * Revive Backend — Français / English.
 *
 * Les textes du code sont écrits en anglais (langue source).
 * En français, `tr()` les traduit à l'affichage grâce au catalogue `locales/fr.ts`.
 * En anglais, les textes sont affichés tels quels.
 *
 * La langue choisie est sauvegardée dans `config/config.ini` (Language=fr|en).
 */

export type Language = "fr" | "en";

export const DEFAULT_LANGUAGE: Language = "fr";

let current: Language = DEFAULT_LANGUAGE;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const compiledRules: Array<[RegExp, string]> = FR_RULES.map(([pattern, replacement]) => [
  typeof pattern === "string" ? new RegExp(escapeRegExp(pattern), "g") : pattern,
  replacement,
]);

const cache = new Map<string, string>();

function isLanguage(value: unknown): value is Language {
  return value === "fr" || value === "en";
}

/** Lit la langue dans config.ini (Français par défaut). */
export function loadLanguage(): Language {
  try {
    const content = fs.readFileSync(CONFIG_PATH, "utf-8");
    const match = content.match(/^\s*Language\s*=\s*(\w+)\s*$/im);
    const value = match?.[1]?.toLowerCase();
    current = isLanguage(value) ? value : DEFAULT_LANGUAGE;
  } catch {
    current = DEFAULT_LANGUAGE;
  }
  return current;
}

export function getLanguage(): Language {
  return current;
}

/** Change la langue et la sauvegarde dans config.ini. */
export function setLanguage(language: Language): void {
  current = language;
  try {
    let content = "";
    try {
      content = fs.readFileSync(CONFIG_PATH, "utf-8");
    } catch {
      content = "";
    }
    const line = `Language=${language}`;
    if (/^\s*Language\s*=.*$/im.test(content)) {
      content = content.replace(/^\s*Language\s*=.*$/im, line);
    } else {
      content = `${content.trimEnd()}${content.trim() ? "\n" : ""}${line}\n`;
    }
    fs.writeFileSync(CONFIG_PATH, content);
  } catch {
    // Impossible d'écrire le fichier : la langue reste valable pour cette session.
  }
}

export function toggleLanguage(): Language {
  const next: Language = current === "fr" ? "en" : "fr";
  setLanguage(next);
  return next;
}

export function languageName(language: Language = current): string {
  return language === "fr" ? "Français" : "English";
}

/** Traduit un texte (anglais → langue courante). */
export function tr(text: string): string {
  if (current === "en" || !text) return text;
  const cached = cache.get(text);
  if (cached !== undefined) return cached;

  let out = text;
  for (const [pattern, replacement] of compiledRules) {
    out = out.replace(pattern, replacement);
  }

  if (cache.size > 2000) cache.clear();
  cache.set(text, out);
  return out;
}

/** Vide le cache (à appeler quand la langue change). */
export function resetTranslationCache(): void {
  cache.clear();
}

/** Traduit sans tenir compte de la langue courante (tests). */
export function translateToFrench(text: string): string {
  let out = text;
  for (const [pattern, replacement] of compiledRules) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
