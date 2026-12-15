import path from "node:path";

/**
 * Dossier racine de Revive Backend / Revive Backend root folder.
 *
 * - En développement (`bun run src/index.ts`) : la racine du dépôt.
 * - Dans le .exe (`bun build --compile`) : le dossier qui contient le .exe.
 *   Les dossiers `static/`, `responses/`, `public/` et `config/` doivent être
 *   à côté du .exe (ils sont fournis dans le .zip de la release).
 */
const exeName = path
  .basename(process.execPath)
  .toLowerCase()
  .replace(/\.exe$/, "");

export const IS_COMPILED = exeName !== "bun" && exeName !== "node";

export const ROOT = IS_COMPILED
  ? path.dirname(process.execPath)
  : path.resolve(__dirname, "..", "..");

export const CONFIG_PATH = path.join(ROOT, "config", "config.ini");
