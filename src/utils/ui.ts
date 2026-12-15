/**
 * Revive Backend — thème de la console (dégradé magenta → violet → bleu → cyan).
 * Même identité visuelle que le launcher Revive.
 */

type RGB = [number, number, number];

const ESC = "\x1b[";
export const RESET = `${ESC}0m`;
export const BOLD = `${ESC}1m`;
export const GREY = `${ESC}90m`;

export const fg = ([r, g, b]: RGB) => `${ESC}38;2;${r};${g};${b}m`;

export const PALETTE = {
  magenta: [217, 70, 239] as RGB,
  violet: [139, 92, 246] as RGB,
  blue: [59, 130, 246] as RGB,
  cyan: [34, 211, 238] as RGB,
  pink: [232, 121, 249] as RGB,
  lilac: [167, 139, 250] as RGB,
};

const STOPS: RGB[] = [PALETTE.magenta, PALETTE.violet, PALETTE.blue, PALETTE.cyan];

/** Couleur du dégradé pour t ∈ [0, 1]. */
export function gradientAt(t: number): RGB {
  const clamped = Math.min(1, Math.max(0, t));
  const scaled = clamped * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(scaled));
  const local = scaled - i;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * local),
    Math.round(a[1] + (b[1] - a[1]) * local),
    Math.round(a[2] + (b[2] - a[2]) * local),
  ];
}

/** Texte simple avec dégradé horizontal. */
export function gradientText(text: string): string {
  const chars = [...text];
  const last = Math.max(1, chars.length - 1);
  return (
    chars
      .map((ch, i) => (ch === " " ? ch : `${fg(gradientAt(i / last))}${ch}`))
      .join("") + RESET
  );
}

const SHADOW_CHARS = new Set(["╗", "╔", "═", "║", "╚", "╝"]);

/** Bloc de texte ASCII : dégradé par colonne, ombres plus sombres pour le relief. */
export function gradientBlock(lines: string[]): string[] {
  const width = Math.max(...lines.map((l) => [...l].length));
  const last = Math.max(1, width - 1);
  return lines.map((line) => {
    let out = "";
    [...line].forEach((ch, col) => {
      if (ch === " ") {
        out += ch;
        return;
      }
      const [r, g, b] = gradientAt(col / last);
      const k = SHADOW_CHARS.has(ch) ? 0.42 : 1;
      out += `${fg([Math.round(r * k), Math.round(g * k), Math.round(b * k)])}${ch}`;
    });
    return out + RESET;
  });
}

// ─── Police ASCII "ANSI Shadow" (lettres utilisées par REVIVE) ──────────────────

const GLYPHS: Record<string, string[]> = {
  R: ["██████╗ ", "██╔══██╗", "██████╔╝", "██╔══██╗", "██║  ██║", "╚═╝  ╚═╝"],
  E: ["███████╗", "██╔════╝", "█████╗  ", "██╔══╝  ", "███████╗", "╚══════╝"],
  V: ["██╗   ██╗", "██║   ██║", "██║   ██║", "╚██╗ ██╔╝", " ╚████╔╝ ", "  ╚═══╝  "],
  I: ["██╗", "██║", "██║", "██║", "██║", "╚═╝"],
};

export function renderWord(word: string): string[] {
  const rows = ["", "", "", "", "", ""];
  for (const letter of word) {
    const glyph = GLYPHS[letter];
    if (!glyph) throw new Error(`Missing glyph: ${letter}`);
    glyph.forEach((part, i) => (rows[i] += part));
  }
  return rows;
}

// ─── Éléments d'interface ───────────────────────────────────────────────────────

export const PANEL_WIDTH = 59;

/** Barre horizontale en dégradé. */
export function bar(width = PANEL_WIDTH): string {
  return gradientText("━".repeat(width));
}

/** Titre centré dans un panneau. */
export function panelTitle(title: string, width = PANEL_WIDTH): string {
  const clean = title.trim();
  const pad = Math.max(0, Math.floor((width - clean.length) / 2));
  return " ".repeat(pad) + BOLD + fg(PALETTE.pink) + clean + RESET;
}

/** Longueur visible d'une chaîne (sans codes ANSI). */
export function visibleLength(text: string): number {
  return [...text.replace(/\x1b\[[0-9;]*m/g, "")].length;
}

/** Centre chaque ligne d'un bloc dans le terminal. */
export function centerBlock(block: string, terminalWidth = process.stdout.columns || 80): string {
  return block
    .split("\n")
    .map((line) => {
      const pad = Math.max(0, Math.floor((terminalWidth - visibleLength(line)) / 2));
      return " ".repeat(pad) + line;
    })
    .join("\n");
}

/** Bannière REVIVE / BACKEND avec la version. */
export function buildBanner(version: string): string {
  const revive = gradientBlock(renderWord("REVIVE"));
  const subtitle = `${gradientText("─── B A C K E N D ───")}  ${GREY}v${version}${RESET}`;
  return [...revive, "", subtitle, ""].join("\n");
}
