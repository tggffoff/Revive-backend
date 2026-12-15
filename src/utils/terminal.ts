import prompts from "prompts";
import { tr, resetTranslationCache } from "./i18n";
import { PALETTE, RESET, fg, bar, panelTitle } from "./ui";

/**
 * Revive Backend — affichage console (thème Revive + traduction FR/EN).
 */

const ACCENT = fg(PALETTE.pink);
const TAG = fg(PALETTE.lilac);

/** Applique les couleurs Revive aux codes ANSI d'origine. */
function restyle(text: string): string {
  return text
    // (1) (2) (BACK) (RETOUR) → rose Revive
    .replace(/\x1b\[3[26]m(\((?:\d+|[A-Z]+)\))\x1b\[0m/g, `${ACCENT}$1${RESET}`)
    // [BACKEND] → lilas Revive
    .replace(/\x1b\[36m(\[BACKEND\])\x1b\[0m/g, `${TAG}$1${RESET}`);
}

/** console.log avec traduction + thème. */
export function log(...args: unknown[]): void {
  console.log(...args.map((arg) => (typeof arg === "string" ? restyle(tr(arg)) : arg)));
}

/** Titre de section : barre dégradée, titre centré, barre dégradée. */
export function section(title: string): void {
  console.log("");
  console.log(bar());
  console.log(panelTitle(tr(title)));
  console.log(bar());
}

/** Barre de fin de section. */
export function rule(): void {
  console.log(bar());
}

// ─── Questions ──────────────────────────────────────────────────────────────────

const ANSWER_ALIASES: Record<string, string> = {
  retour: "back",
  oui: "y",
  o: "y",
  non: "n",
};

/** Accepte "retour", "oui", "o", "non" en plus de "back", "y", "n". */
export function normalizeAnswer(value: string): string {
  const key = value.trim().toLowerCase();
  return ANSWER_ALIASES[key] ?? value;
}

const FREE_TEXT_PROMPTS = new Set(["name", "block"]);

/** prompts() avec traduction des messages, des erreurs et des réponses FR/EN. */
export async function ask(question: any): Promise<any> {
  const q = { ...question };
  const freeText = FREE_TEXT_PROMPTS.has(q.name);

  if (typeof q.message === "string") {
    q.message = restyle(tr(q.message)).replace(/\x1b\[32m/g, ACCENT);
  }

  if (typeof q.validate === "function") {
    const original = q.validate;
    q.validate = (value: any) => {
      const result = original(!freeText && typeof value === "string" ? normalizeAnswer(value) : value);
      return typeof result === "string" ? tr(result) : result;
    };
  }

  const answers = await prompts(q);

  if (!freeText && answers && typeof answers === "object") {
    for (const key of Object.keys(answers)) {
      if (typeof answers[key] === "string") answers[key] = normalizeAnswer(answers[key]);
    }
  }
  return answers;
}

export { resetTranslationCache };
