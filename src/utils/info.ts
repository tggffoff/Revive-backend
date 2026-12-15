import pkg from "../../package.json";

/** Version de Revive Backend (lue dans package.json, incluse dans le .exe). */
export const VERSION: string = pkg.version;

export const GITHUB_REPO = "tggffoff/Revive-backend";
export const REPO_URL = `https://github.com/${GITHUB_REPO}`;
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const PACKAGE_URL = `https://raw.githubusercontent.com/${GITHUB_REPO}/main/package.json`;
export const DISCORD_URL = "https://discord.gg/3cfWYbxDy";
