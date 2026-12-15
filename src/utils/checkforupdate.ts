import { log } from "./terminal";
import { PACKAGE_URL } from "./info";

const say = (msg: string) => log(`\x1b[92m[UPDATE CHECK]\x1b[0m ${msg}`);

export interface UpdateResult {
    updateAvailable: boolean;
    latestVersion?: string;
}

class CheckForUpdate {
    static async checkForUpdate(currentVersion: string): Promise<UpdateResult> {
        try {
            say('Fetching latest version from GitHub...');
            const response = await fetch(`${PACKAGE_URL}?t=${Date.now()}`);

            if (!response.ok) {
                say(`GitHub fetch failed with status: ${response.status}`);
                say("This might mean: repository is private, branch name is wrong, or repo doesn't exist");
                return { updateAvailable: false };
            }

            const packageJson: any = await response.json();
            const latestVersion: string = packageJson.version;

            say(`GitHub version: ${latestVersion}, Current version: ${currentVersion}`);

            if (isNewerVersion(latestVersion, currentVersion)) {
                say('Update available!');
                return { updateAvailable: true, latestVersion };
            }

            say('Already on latest version');
            return { updateAvailable: false, latestVersion };
        } catch (error) {
            say(`Error: ${(error as Error).message}`);
            return { updateAvailable: false };
        }
    }
}

function isNewerVersion(latest: string, current: string): boolean {
    const latestParts = latest.split('.').map(Number);
    const currentParts = current.split('.').map(Number);

    for (let i = 0; i < latestParts.length; i++) {
        if (latestParts[i] > (currentParts[i] || 0)) {
            return true;
        } else if (latestParts[i] < (currentParts[i] || 0)) {
            return false;
        }
    }

    return false;
}

export default CheckForUpdate;
