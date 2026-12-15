import { Hono } from "hono";
import path from "node:path";
import { loadRoutes } from "./utils/startup/loadRoutes";
import { Revive } from "./utils/handlers/errors";
import { cors } from "hono/cors";
import fs from "node:fs";
import ini from "ini";
import { startMatchmakingWebSocket } from "./utils/matchmaking/websocket";
import CheckForUpdate from "./utils/checkforupdate";
import { ROOT, CONFIG_PATH } from "./utils/paths";
import { buildBanner, centerBlock } from "./utils/ui";
import { log, ask, section, rule } from "./utils/terminal";
import { loadLanguage, getLanguage, toggleLanguage, languageName, resetTranslationCache } from "./utils/i18n";
import { VERSION, RELEASES_URL } from "./utils/info";

const PORT = process.env.PORT || 3551;
const app = new Hono({ strict: false });

// Store last status message
let lastStatusMessage = '';
let lastDisplayedMessage = '';
let shouldRefreshMenu = false;

// Export function to update status message from other modules
export function setStatusMessage(message: string) {
  // Horodatage (24 h en français, AM/PM en anglais)
  const now = new Date();
  const french = getLanguage() === 'fr';
  const timestamp = now.toLocaleTimeString(french ? 'fr-FR' : 'en-US', {
    hour12: !french,
    timeZoneName: 'short',
  });

  lastStatusMessage = `${message} \x1b[90m- ${timestamp}\x1b[0m`;
  // If message changed, trigger menu refresh
  if (message !== lastDisplayedMessage) {
    lastDisplayedMessage = message;
    shouldRefreshMenu = true;
    
    // Immediately refresh the display
    console.clear();
    displayMenuContent();
  }
}

// Function to display the menu content (logo, status, options)
function displayMenuContent() {
  const terminalWidth = process.stdout.columns || 80;
  const logoLines = logo;
  
  const lines = logoLines.split('\n');
  const centeredLogo = lines.map(line => {
    const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
    return ' '.repeat(padding) + line;
  }).join('\n');
  
  log(centeredLogo);
  log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
  
  // Display last status message if exists
  if (lastStatusMessage) {
    log(lastStatusMessage);
  }
}

export default app;

app.use("*", cors());

app.notFound((c) => c.json(Revive.basic.notFound, 404));

app.use(async (c, next) => {
  if (c.req.path === "/images/icons/gear.png" || c.req.path === "/favicon.ico") {
    await next();
  } else {
    await next();
  }

  if (c.req.path === "/unknown" && c.req.method === "GET") {
    setStatusMessage("\x1b[36m[BACKEND]\x1b[0m Revive Backend was pinged by Launcher");
    return c.text("OK"); // Return a response and prevent further logging
  }
});

loadRoutes();

// Bannière REVIVE (thème Revive)
const logo = buildBanner(VERSION);

const CURVE_TABLE_COMMENT = '# CurveTables';
const STRAIGHT_BLOOM_COMMENT = '# Straight Bloom';

function findInsertPoint(fileContent: string, commentLabel: string): number {
  const commentIndex = fileContent.indexOf(commentLabel);
  if (commentIndex !== -1) {
    const newlineAfterComment = fileContent.indexOf('\n', commentIndex);
    return newlineAfterComment === -1 ? fileContent.length : newlineAfterComment + 1;
  }

  const assetIndex = fileContent.indexOf('[AssetHotfix]');
  if (assetIndex !== -1) {
    const newlineAfterAsset = fileContent.indexOf('\n', assetIndex);
    return newlineAfterAsset === -1 ? fileContent.length : newlineAfterAsset + 1;
  }

  return fileContent.length;
}

function ensureAssetSection(
  fileContent: string,
  commentLabel: string,
  preferPrepend = false
): { content: string; insertPoint: number } {
  let content = fileContent;

  if (!content.includes(commentLabel)) {
    const assetIndex = content.indexOf('[AssetHotfix]');
    if (assetIndex !== -1) {
      if (preferPrepend) {
        // Insert a dedicated section before the first [AssetHotfix]
        content = `${content.slice(0, assetIndex)}[AssetHotfix]\n${commentLabel}\n${content.slice(assetIndex)}`;
      } else {
        const newlineAfterAsset = content.indexOf('\n', assetIndex);
        const insertAt = newlineAfterAsset === -1 ? content.length : newlineAfterAsset + 1;
        content = content.slice(0, insertAt) + `${commentLabel}\n` + content.slice(insertAt);
      }
    } else {
      content = `${content.trimEnd()}\n[AssetHotfix]\n${commentLabel}\n`;
    }
  }

  const insertPoint = findInsertPoint(content, commentLabel);
  return { content, insertPoint };
}

function normalizeCurveTablePlacement(fileContent: string): string {
  const curveLines = [...fileContent.matchAll(/^\+CurveTable=.*$/gm)].map(m => m[0]);
  if (curveLines.length === 0) return fileContent;

  let content = fileContent.replace(/^\+CurveTable=.*$/gm, '').replace(/^\s*\n/gm, '');
  const ensured = ensureAssetSection(content, CURVE_TABLE_COMMENT, true);
  content = ensured.content;
  const insertPoint = ensured.insertPoint;
  return content.slice(0, insertPoint) + curveLines.join('\n') + '\n' + content.slice(insertPoint);
}

// Function to toggle Straight Bloom
async function toggleStraightBloom() {
  try {
    const iniPath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
    const sniperPath = path.join(ROOT, "responses", "sniper.json");
    
    let content = fs.readFileSync(iniPath, 'utf-8');
    const sniperData = JSON.parse(fs.readFileSync(sniperPath, 'utf-8'));
    const sniperSpreadLines = sniperData.lines;
    
    // Check if any sniper lines exist in the INI
    const hasLines = sniperSpreadLines.some((line: string) => content.includes(line));
    
    if (hasLines) {
      // Remove all sniper lines
      sniperSpreadLines.forEach((line: string) => {
        content = content.replace(line + '\n', '').replace(line, '');
      });
      // Clean up extra newlines
      content = content.replace(/\n\n+/g, '\n');
      lastStatusMessage = '\x1b[32m✓ Straight Bloom disabled!\x1b[0m';
    } else {
      const ensured = ensureAssetSection(content, STRAIGHT_BLOOM_COMMENT);
      content = ensured.content;
      const insertPoint = ensured.insertPoint;
      content = content.slice(0, insertPoint) + sniperSpreadLines.join('\n') + '\n' + content.slice(insertPoint);
      lastStatusMessage = '\x1b[32m✓ Straight Bloom enabled!\x1b[0m';
    }
    
    fs.writeFileSync(iniPath, content);
  } catch (error) {
    lastStatusMessage = `\x1b[31m✗ Failed to toggle Straight Bloom: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
  }
}

// Function to import CurveTables from DefaultGame.ini
async function importCurveTables() {
  try {
    const importsDir = path.join(ROOT, "exports", "DefaultGame");
    
    // Check if imports directory exists
    if (!fs.existsSync(importsDir)) {
      lastStatusMessage = '\x1b[33m\u2717 No DefaultGame.ini found in exports folder. Please export data first.\x1b[0m';
      return;
    }
    
    // Look for any .ini files in imports folder
    const files = fs.readdirSync(importsDir);
    const iniFiles = files.filter(file => {
      const stats = fs.statSync(path.join(importsDir, file));
      return stats.isFile() && file.toLowerCase().endsWith('.ini');
    });
    
    if (iniFiles.length === 0) {
      lastStatusMessage = '\x1b[33m✗ No .ini files found in exports/DefaultGame folder.\x1b[0m';
      return;
    }
    
    // Show available files
    section('Available .ini Files');
    iniFiles.forEach((file, index) => {
      log(`  \x1b[32m(${index + 1})\x1b[0m ${file}`);
    });
    log('  \x1b[32m(BACK)\x1b[0m Cancel and go back');
    rule();
    log('');
    
    const fileResponse = await ask({
      type: 'text',
      name: 'fileIndex',
      message: '\x1b[32mSelect a file to import from:\x1b[0m',
      validate: (value: string) => {
        if (value.toLowerCase() === 'back') return true;
        const index = parseInt(value) - 1;
        return (index >= 0 && index < iniFiles.length) ? true : 'Please enter a valid file number or BACK';
      }
    });
    
    if (!fileResponse.fileIndex || fileResponse.fileIndex.toLowerCase() === 'back') {
      lastStatusMessage = '\x1b[33mImport cancelled.\x1b[0m';
      return;
    }
    
    const selectedFile = iniFiles[parseInt(fileResponse.fileIndex) - 1];
    const importFilePath = path.join(importsDir, selectedFile);
    const importContent = fs.readFileSync(importFilePath, 'utf-8');
    
    // Extract all CurveTable lines
    const curveTableRegex = /^\+CurveTable=(.+?);RowUpdate;(.+?);(\d+);(.+)$/gm;
    const matches = [...importContent.matchAll(curveTableRegex)];
    
    if (matches.length === 0) {
      lastStatusMessage = '\x1b[33m✗ No curvetables found in the selected file.\x1b[0m';
      return;
    }
    
    // Group matches by pathPart + key to identify multi-line entries
    const groupedMatches = new Map();
    matches.forEach(match => {
      const fullLine = match[0];
      const pathPart = match[1];
      const key = match[2];
      const rowNum = match[3];
      const value = match[4];
      const groupKey = `${pathPart}|||${key}`;
      
      if (!groupedMatches.has(groupKey)) {
        groupedMatches.set(groupKey, {
          pathPart,
          key,
          value,
          lines: []
        });
      }
      groupedMatches.get(groupKey).lines.push(fullLine);
    });
    
    // Show found curvetables with better formatting
    section(`Found ${groupedMatches.size} CurveTable(s) to Import`);
    Array.from(groupedMatches.values()).forEach((group, index) => {
      const displayKey = group.key.length > 45 ? '...' + group.key.slice(-42) : group.key;
      const lineCountText = group.lines.length > 1 ? ` \x1b[90m(${group.lines.length} lines)\x1b[0m` : '';
      log(`  \x1b[90m${String(index + 1).padStart(2, ' ')}.\x1b[0m \x1b[96m${displayKey}\x1b[0m${lineCountText}`);
      log(`      \x1b[90mValue:\x1b[0m ${group.value}`);
    });
    rule();
    log('');
    
    const confirmResponse = await ask({
      type: 'text',
      name: 'confirm',
      message: `\x1b[32mImport all ${groupedMatches.size} curvetable(s)? (Y/N):\x1b[0m`,
      validate: (value: string) => ['y', 'Y', 'n', 'N'].includes(value) ? true : 'Please enter Y or N'
    });
    
    if (!confirmResponse.confirm || confirmResponse.confirm.toUpperCase() !== 'Y') {
      lastStatusMessage = '\x1b[33mImport cancelled.\x1b[0m';
      return;
    }
    
    // Read current backend's DefaultGame.ini and curves.json
    const iniPath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
    const curvesPath = path.join(ROOT, "responses", "curves.json");
    let content = fs.readFileSync(iniPath, 'utf-8');
    const curves = JSON.parse(fs.readFileSync(curvesPath, 'utf-8'));

    // Ensure CurveTables section exists and normalize placement before importing
    const ensuredCurve = ensureAssetSection(content, CURVE_TABLE_COMMENT, true);
    content = normalizeCurveTablePlacement(ensuredCurve.content);
    
    let importedCount = 0;
    let updatedCount = 0;
    let enabledCount = 0;
    let skippedCount = 0;
    let customsAdded = 0;
    
    // Build a map of existing default curves by key and pathPart
    const defaultCurvesByKey = new Map();
    Object.entries(curves).forEach(([id, curve]: any) => {
      const groupKey = curve.pathPart ? `${curve.pathPart}|||${curve.key}` : curve.key;
      defaultCurvesByKey.set(groupKey, { id, curve });
    });
    
    // Import each curvetable group
    Array.from(groupedMatches.values()).forEach(group => {
      const { pathPart, key, value, lines } = group;
      const isMultiLine = lines.length > 1;
      
      // Build lookup keys
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const escapedPath = pathPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const groupKey = `${pathPart}|||${key}`;
      
      // Check if any lines already exist
      const existingLinesRegex = new RegExp(`^\\+CurveTable=${escapedPath};RowUpdate;${escapedKey};\\d+;.*$`, 'gm');
      const existingMatches = [...content.matchAll(existingLinesRegex)];
      
      if (existingMatches.length > 0 && existingMatches.map(m => m[0]).join('\n') === lines.join('\n')) {
        // Exact same lines already exist, skip
        skippedCount++;
        return;
      }
      
      // Check if this is a default Revive curve
      if (defaultCurvesByKey.has(groupKey) || defaultCurvesByKey.has(key)) {
        const defaultEntry = defaultCurvesByKey.get(groupKey) || defaultCurvesByKey.get(key);
        const defaultCurve = defaultEntry.curve;
        
        if (existingMatches.length > 0) {
          // Remove existing lines and replace with imported ones
          existingMatches.forEach(match => {
            content = content.replace(match[0] + '\n', '').replace(match[0], '');
          });
          const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
          content = content.slice(0, insertPoint) + lines.join('\n') + '\n' + content.slice(insertPoint);
          updatedCount++;
        } else {
          // Add new lines
          const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
          content = content.slice(0, insertPoint) + lines.join('\n') + '\n' + content.slice(insertPoint);
          enabledCount++;
          
          // Clear deleted state if it exists
          if (defaultCurve.isDeleted) {
            delete defaultCurve.isDeleted;
            delete defaultCurve.deletedLine;
            curves[defaultEntry.id] = defaultCurve;
          }
        }
        
        // Update multiLines if this is a multi-line entry
        if (isMultiLine && !defaultCurve.multiLines) {
          defaultCurve.multiLines = lines;
          curves[defaultEntry.id] = defaultCurve;
        }
      } else {
        // This is a custom curve not in default list
        if (existingMatches.length > 0) {
          // Remove existing lines and replace with imported ones
          existingMatches.forEach(match => {
            content = content.replace(match[0] + '\n', '').replace(match[0], '');
          });
          const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
          content = content.slice(0, insertPoint) + lines.join('\n') + '\n' + content.slice(insertPoint);
          updatedCount++;
        } else {
          // Add as new custom curve with auto-generated name
          // Generate a readable name from the key
          const autoName = key
            .split('.')
            .pop() ?? '' // Get last part after final dot
            .replace(/([A-Z])/g, ' $1') // Add space before capital letters
            .trim();
          
          // Find next available ID
          const maxId = Math.max(...Object.keys(curves).map(k => parseInt(k)).filter(n => !isNaN(n)), 0);
          const newId = String(maxId + 1);
          
          // Add to curves.json
          const newCurve: any = {
            name: `Imported: ${autoName}`,
            key: key,
            value: value,
            pathPart: pathPart,
            type: 'custom',
            isCustom: true
          };
          
          // Add multiLines if this is a multi-line entry
          if (isMultiLine) {
            newCurve.multiLines = lines;
          }
          
          curves[newId] = newCurve;
          
          // Add to INI file
          const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
          content = content.slice(0, insertPoint) + lines.join('\n') + '\n' + content.slice(insertPoint);
          customsAdded++;
        }
      }
    });
    
    // Save updated INI and curves
    fs.writeFileSync(iniPath, content);
    fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
    
    // Delete backup file to set CurveTables toggle to ON state
    const backupPath = path.join(ROOT, "responses", "modifications-backup.json");
    if (fs.existsSync(backupPath)) {
      fs.unlinkSync(backupPath);
    }
    
    // Build status message
    const statusParts = [];
    if (enabledCount > 0) statusParts.push(`${enabledCount} enabled`);
    if (customsAdded > 0) statusParts.push(`${customsAdded} custom added`);
    if (updatedCount > 0) statusParts.push(`${updatedCount} updated`);
    if (skippedCount > 0) statusParts.push(`${skippedCount} skipped (duplicates)`);
    
    lastStatusMessage = `\x1b[32m✓ Import complete! ${statusParts.join(', ')}.\x1b[0m`;
    
    // Optional: Ask if user wants to delete the imported file
    const deleteResponse = await ask({
      type: 'text',
      name: 'delete',
      message: '\x1b[32mDelete the imported file? (Y/N):\x1b[0m',
      validate: (value: string) => ['y', 'Y', 'n', 'N'].includes(value) ? true : 'Please enter Y or N'
    });
    
    if (deleteResponse.delete && deleteResponse.delete.toUpperCase() === 'Y') {
      // Ask for confirmation before deleting
      const confirmResponse = await ask({
        type: 'text',
        name: 'confirm',
        message: '\x1b[31mAre you sure you want to delete this file? (Y/N):\x1b[0m',
        validate: (value: string) => ['y', 'Y', 'n', 'N'].includes(value) ? true : 'Please enter Y or N'
      });
      
      if (confirmResponse.confirm && confirmResponse.confirm.toUpperCase() === 'Y') {
        fs.unlinkSync(importFilePath);
        lastStatusMessage += ' \x1b[90m(File deleted)\x1b[0m';
      } else {
        lastStatusMessage += ' \x1b[90m(File kept)\x1b[0m';
      }
    }
    
  } catch (error) {
    lastStatusMessage = `\x1b[31m✗ Failed to import curvetables: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
  }
}

// Function to display Arena Leaderboard
async function showArenaLeaderboard() {
  try {
    // Clear console and redisplay logo
    console.clear();
    
    // Redisplay centered logo using the global logo variable
    const terminalWidth = process.stdout.columns || 80;
    const lines = logo.split('\n');
    const centeredLogo = lines.map(line => {
      const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
      return ' '.repeat(padding) + line;
    }).join('\n');
    
    log(centeredLogo);
    log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
    
    section('Arena Leaderboard');
    log('');
    
    // Load all player profiles and their arena points
    const profilesDir = path.join(ROOT, "static", "profiles");
    const leaderboard: Array<{accountId: string, name: string, points: number}> = [];
    
    try {
      const accounts = await fs.promises.readdir(profilesDir);
      
      for (const accountId of accounts) {
        const accountPath = path.join(profilesDir, accountId);
        const stats = await fs.promises.stat(accountPath);
        
        // Skip if not a directory or if it's the template file
        if (!stats.isDirectory()) continue;
        
        // Skip Host account from leaderboard
        if (accountId.toLowerCase() === 'host') continue;
        
        try {
          const profilePath = path.join(accountPath, 'profile_athena.json');
          const profileData = await fs.promises.readFile(profilePath, 'utf-8');
          const profile = JSON.parse(profileData);
          
          const arenaPoints = profile?.stats?.attributes?.arena_hype || 0;
          
          // Use the folder name (accountId) as the display name
          const displayName = accountId;
          
          leaderboard.push({
            accountId: accountId,
            name: displayName,
            points: arenaPoints
          });
        } catch (err) {
          // Skip profiles that can't be read
        }
      }
      
      // Sort by points (highest to lowest)
      leaderboard.sort((a, b) => b.points - a.points);
      
      if (leaderboard.length === 0) {
        log('\x1b[33m  No player profiles found.\x1b[0m\n');
      } else {
        // Display leaderboard
        log('  \x1b[90mRank  Name                                    Arena Points\x1b[0m');
        log('  \x1b[36m─────────────────────────────────────────────────────────\x1b[0m');
        
        leaderboard.forEach((player, index) => {
          const rank = String(index + 1).padStart(4, ' ');
          
          // Format display name with proper length
          let displayName = player.name || 'Unknown';
          if (displayName.length > 35) {
            displayName = displayName.substring(0, 32) + '...';
          } else if (displayName.length < 35) {
            displayName = displayName + ' '.repeat(35 - displayName.length);
          }
          
          const points = String(player.points).padStart(12, ' ');
          
          // Color code: Gold for 1st, Silver for 2nd, Bronze for 3rd
          let rankColor = '\x1b[0m';
          if (index === 0) rankColor = '\x1b[93m'; // Gold
          else if (index === 1) rankColor = '\x1b[37m'; // Silver
          else if (index === 2) rankColor = '\x1b[33m'; // Bronze
          
          log(`  ${rankColor}${rank}.\x1b[0m \x1b[96m${displayName}\x1b[0m \x1b[32m${points}\x1b[0m`);
        });
        
        log(`\n  \x1b[90mTotal Players: ${leaderboard.length}\x1b[0m`);
      }
    } catch (err) {
      log('\x1b[31m  Error loading profiles: ' + (err instanceof Error ? err.message : String(err)) + '\x1b[0m\n');
    }
    
    log('');
    rule();
    
    // Wait for user to press enter
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
    
  } catch (error) {
    log('\x1b[31mError displaying leaderboard:\x1b[0m', error);
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
  }
}

// Helper function to copy directory recursively
function copyDirRecursive(src: string, dest: string): void {
  if (!fs.existsSync(src)) return;
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  
  const items = fs.readdirSync(src);
  items.forEach(item => {
    const srcPath = path.join(src, item);
    const destPath = path.join(dest, item);
    const stat = fs.statSync(srcPath);
    
    if (stat.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  });
}

// Function to export data
async function exportData() {
  try {
    const exportsDir = path.join(ROOT, "exports");
    const defaultGameExportDir = path.join(exportsDir, 'DefaultGame');
    const profilesExportDir = path.join(exportsDir, 'Profiles');
    const clientSettingsExportDir = path.join(exportsDir, 'ClientSettings');
    
    // Check if any export directories already exist with content
    const hasExistingData = (
      (fs.existsSync(defaultGameExportDir) && fs.readdirSync(defaultGameExportDir).length > 0) ||
      (fs.existsSync(profilesExportDir) && fs.readdirSync(profilesExportDir).length > 0) ||
      (fs.existsSync(clientSettingsExportDir) && fs.readdirSync(clientSettingsExportDir).length > 0)
    );
    
    if (hasExistingData) {
      console.clear();
      const terminalWidth = process.stdout.columns || 80;
      const lines = logo.split('\n');
      const centeredLogo = lines.map(line => {
        const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
        return ' '.repeat(padding) + line;
      }).join('\n');
      
      log(centeredLogo);
      log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
      log('');
      log('\x1b[33m⚠  Exported data already exists!\x1b[0m');
      log('\x1b[33mPlease clear exported data before exporting again.\x1b[0m');
      log('');
      
      await ask({
        type: 'text',
        name: 'continue',
        message: '\x1b[90mPress Enter to continue...\x1b[0m'
      });
      
      return;
    }
    
    // Create export directories if they don't exist
    fs.mkdirSync(defaultGameExportDir, { recursive: true });
    fs.mkdirSync(profilesExportDir, { recursive: true });
    fs.mkdirSync(clientSettingsExportDir, { recursive: true });
    
    console.clear();
    const terminalWidth = process.stdout.columns || 80;
    const lines = logo.split('\n');
    const centeredLogo = lines.map(line => {
      const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
      return ' '.repeat(padding) + line;
    }).join('\n');
    
    log(centeredLogo);
    log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
    log('');
    log('\x1b[36mExporting data...\x1b[0m');
    
    // Export DefaultGame.ini
    const iniSourcePath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
    const iniDestPath = path.join(defaultGameExportDir, 'DefaultGame.ini');
    if (fs.existsSync(iniSourcePath)) {
      fs.copyFileSync(iniSourcePath, iniDestPath);
      log(`\x1b[32m✓\x1b[0m DefaultGame.ini exported`);
    } else {
      log(`\x1b[33m✗\x1b[0m DefaultGame.ini not found`);
    }
    
    // Export Profiles folders
    const profilesSourceDir = path.join(ROOT, "static", "profiles");
    if (fs.existsSync(profilesSourceDir)) {
      const profileItems = fs.readdirSync(profilesSourceDir);
      let profileCount = 0;
      profileItems.forEach(item => {
        const itemPath = path.join(profilesSourceDir, item);
        const stat = fs.statSync(itemPath);
        if (stat.isDirectory()) {
          copyDirRecursive(itemPath, path.join(profilesExportDir, item));
          profileCount++;
        }
      });
      log(`\x1b[32m✓\x1b[0m ${profileCount} profile folder(s) exported`);
    } else {
      log(`\x1b[33m✗\x1b[0m Profiles source directory not found`);
    }
    
    // Export ClientSettings folders
    const clientSettingsSourceDir = path.join(ROOT, "static", "ClientSettings");
    if (fs.existsSync(clientSettingsSourceDir)) {
      const clientItems = fs.readdirSync(clientSettingsSourceDir);
      let clientCount = 0;
      clientItems.forEach(item => {
        const itemPath = path.join(clientSettingsSourceDir, item);
        const stat = fs.statSync(itemPath);
        if (stat.isDirectory()) {
          copyDirRecursive(itemPath, path.join(clientSettingsExportDir, item));
          clientCount++;
        }
      });
      log(`\x1b[32m✓\x1b[0m ${clientCount} ClientSettings folder(s) exported`);
    } else {
      log(`\x1b[33m✗\x1b[0m ClientSettings source directory not found`);
    }
    
    log('');
    lastStatusMessage = '\x1b[32m✓ Data exported successfully!\x1b[0m';
    
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
    
  } catch (error) {
    lastStatusMessage = `\x1b[31m✗ Export failed: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
  }
}

// Function to import data
async function importData() {
  try {
    const exportsDir = path.join(ROOT, "exports");
    const defaultGameExportDir = path.join(exportsDir, 'DefaultGame');
    const profilesExportDir = path.join(exportsDir, 'Profiles');
    const clientSettingsExportDir = path.join(exportsDir, 'ClientSettings');
    
    console.clear();
    const terminalWidth = process.stdout.columns || 80;
    const lines = logo.split('\n');
    const centeredLogo = lines.map(line => {
      const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
      return ' '.repeat(padding) + line;
    }).join('\n');
    
    log(centeredLogo);
    log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
    log('');
    
    // Confirm import
    const confirmResponse = await ask({
      type: 'text',
      name: 'confirm',
      message: '\x1b[31mAre you sure you want to import data? This will overwrite existing files. (Y/N):\x1b[0m',
      validate: (value: string) => ['y', 'Y', 'n', 'N'].includes(value) ? true : 'Please enter Y or N'
    });
    
    if (!confirmResponse.confirm || confirmResponse.confirm.toUpperCase() !== 'Y') {
      lastStatusMessage = '\x1b[33mImport cancelled.\x1b[0m';
      return;
    }
    
    log('\x1b[36mImporting data...\x1b[0m');
    
    // Import Profiles folders
    const profilesDestDir = path.join(ROOT, "static", "profiles");
    if (fs.existsSync(profilesExportDir)) {
      const profileItems = fs.readdirSync(profilesExportDir);
      let profileCount = 0;
      profileItems.forEach(item => {
        const itemPath = path.join(profilesExportDir, item);
        const stat = fs.statSync(itemPath);
        if (stat.isDirectory()) {
          copyDirRecursive(itemPath, path.join(profilesDestDir, item));
          profileCount++;
        }
      });
      log(`\x1b[32m✓\x1b[0m ${profileCount} profile folder(s) imported`);
    } else {
      log(`\x1b[33m✗\x1b[0m Profiles not found in exports`);
    }
    
    // Import ClientSettings folders
    const clientSettingsDestDir = path.join(ROOT, "static", "ClientSettings");
    if (fs.existsSync(clientSettingsExportDir)) {
      const clientItems = fs.readdirSync(clientSettingsExportDir);
      let clientCount = 0;
      clientItems.forEach(item => {
        const itemPath = path.join(clientSettingsExportDir, item);
        const stat = fs.statSync(itemPath);
        if (stat.isDirectory()) {
          copyDirRecursive(itemPath, path.join(clientSettingsDestDir, item));
          clientCount++;
        }
      });
      log(`\x1b[32m✓\x1b[0m ${clientCount} ClientSettings folder(s) imported`);
    } else {
      log(`\x1b[33m✗\x1b[0m ClientSettings not found in exports`);
    }
    
    // Import CurveTables from DefaultGame.ini if it exists
    const defaultGameExportPath = path.join(ROOT, "exports", "DefaultGame", "DefaultGame.ini");
    if (fs.existsSync(defaultGameExportPath)) {
      try {
        const importContent = fs.readFileSync(defaultGameExportPath, 'utf-8');
        
        // Extract all CurveTable lines
        const curveTableRegex = /^\+CurveTable=(.+?);RowUpdate;(.+?);(\d+);(.+)$/gm;
        const matches = [...importContent.matchAll(curveTableRegex)];
        
        if (matches.length > 0) {
          // Group matches by pathPart + key to identify multi-line entries
          const groupedMatches = new Map();
          matches.forEach(match => {
            const fullLine = match[0];
            const pathPart = match[1];
            const key = match[2];
            const rowNum = match[3];
            const value = match[4];
            const groupKey = `${pathPart}|||${key}`;
            
            if (!groupedMatches.has(groupKey)) {
              groupedMatches.set(groupKey, {
                pathPart,
                key,
                value,
                lines: []
              });
            }
            groupedMatches.get(groupKey).lines.push(fullLine);
          });
          
          // Read current backend's DefaultGame.ini and curves.json
          const iniPath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
          const curvesPath = path.join(ROOT, "responses", "curves.json");
          let content = fs.readFileSync(iniPath, 'utf-8');
          const curves = JSON.parse(fs.readFileSync(curvesPath, 'utf-8'));

          // Ensure CurveTables section exists and normalize placement before importing
          const ensuredCurve = ensureAssetSection(content, CURVE_TABLE_COMMENT, true);
          content = normalizeCurveTablePlacement(ensuredCurve.content);
          
          let importedCount = 0;
          
          // Build a map of existing default curves by key and pathPart
          const defaultCurvesByKey = new Map();
          Object.entries(curves).forEach(([id, curve]: any) => {
            const groupKey = curve.pathPart ? `${curve.pathPart}|||${curve.key}` : curve.key;
            defaultCurvesByKey.set(groupKey, { id, curve });
          });
          
          // Import each curvetable group
          Array.from(groupedMatches.values()).forEach(group => {
            const { pathPart, key, value, lines } = group;
            const isMultiLine = lines.length > 1;
            
            // Build lookup keys
            const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const escapedPath = pathPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const groupKey = `${pathPart}|||${key}`;
            
            // Check if any lines already exist
            const existingLinesRegex = new RegExp(`^\\+CurveTable=${escapedPath};RowUpdate;${escapedKey};\\d+;.*$`, 'gm');
            const existingMatches = [...content.matchAll(existingLinesRegex)];
            
            if (existingMatches.length > 0 && existingMatches.map(m => m[0]).join('\n') === lines.join('\n')) {
              return; // Skip exact duplicates
            }
            
            // Check if this is a default Revive curve
            if (defaultCurvesByKey.has(groupKey) || defaultCurvesByKey.has(key)) {
              const defaultEntry = defaultCurvesByKey.get(groupKey) || defaultCurvesByKey.get(key);
              const defaultCurve = defaultEntry.curve;
              
              if (existingMatches.length > 0) {
                // Remove existing lines and replace with imported ones
                existingMatches.forEach(match => {
                  content = content.replace(match[0] + '\n', '').replace(match[0], '');
                });
                const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
                content = content.slice(0, insertPoint) + lines.join('\n') + '\n' + content.slice(insertPoint);
              } else {
                // Add new lines
                const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
                content = content.slice(0, insertPoint) + lines.join('\n') + '\n' + content.slice(insertPoint);
                
                // Clear deleted state if it exists
                if (defaultCurve.isDeleted) {
                  delete defaultCurve.isDeleted;
                  delete defaultCurve.deletedLine;
                  curves[defaultEntry.id] = defaultCurve;
                }
              }
              
              // Update multiLines if this is a multi-line entry
              if (isMultiLine && !defaultCurve.multiLines) {
                defaultCurve.multiLines = lines;
                curves[defaultEntry.id] = defaultCurve;
              }
              importedCount++;
            } else {
              // This is a custom curve not in default list
              if (existingMatches.length > 0) {
                // Remove existing lines and replace with imported ones
                existingMatches.forEach(match => {
                  content = content.replace(match[0] + '\n', '').replace(match[0], '');
                });
                const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
                content = content.slice(0, insertPoint) + lines.join('\n') + '\n' + content.slice(insertPoint);
              } else {
                // Add as new custom curve
                const autoName = key
                  .split('.')
                  .pop() ?? ''
                  .replace(/([A-Z])/g, ' $1')
                  .trim();
                
                // Find next available ID
                const maxId = Math.max(...Object.keys(curves).map(k => parseInt(k)).filter(n => !isNaN(n)), 0);
                const newId = String(maxId + 1);
                
                // Add to curves.json
                const newCurve: any = {
                  name: `Imported: ${autoName}`,
                  key: key,
                  value: value,
                  pathPart: pathPart,
                  type: 'custom',
                  isCustom: true
                };
                
                // Add multiLines if this is a multi-line entry
                if (isMultiLine) {
                  newCurve.multiLines = lines;
                }
                
                curves[newId] = newCurve;
                
                // Add to INI file
                const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
                content = content.slice(0, insertPoint) + lines.join('\n') + '\n' + content.slice(insertPoint);
              }
              importedCount++;
            }
          });
          
          // Save updated INI and curves
          fs.writeFileSync(iniPath, content);
          fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
          
          // Delete backup file to set CurveTables toggle to ON state
          const backupPath = path.join(ROOT, "responses", "modifications-backup.json");
          if (fs.existsSync(backupPath)) {
            fs.unlinkSync(backupPath);
          }
          
          log(`\x1b[32m✓\x1b[0m ${importedCount} CurveTable(s) imported from DefaultGame.ini`);
        } else {
          log(`\x1b[90m○\x1b[0m No CurveTables found in DefaultGame.ini`);
        }
      } catch (error) {
        log(`\x1b[33m✗\x1b[0m Failed to import CurveTables: ${(error instanceof Error ? error.message : String(error))}`);
      }
    } else {
      log(`\x1b[90m○\x1b[0m DefaultGame.ini not found in exports`);
    }
    
    // Import Straight Bloom from DefaultGame.ini if it exists
    const defaultGameExportPathForBloom = path.join(ROOT, "exports", "DefaultGame", "DefaultGame.ini");
    if (fs.existsSync(defaultGameExportPathForBloom)) {
      try {
        const importContent = fs.readFileSync(defaultGameExportPathForBloom, 'utf-8');
        const sniperPath = path.join(ROOT, "responses", "sniper.json");
        const iniPath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
        
        if (fs.existsSync(sniperPath)) {
          const sniperData = JSON.parse(fs.readFileSync(sniperPath, 'utf-8'));
          const sniperSpreadLines = sniperData.lines;
          
          // Check if any sniper lines exist in the imported content
          const hasLines = sniperSpreadLines.some((line: string) => importContent.includes(line));
          
          if (hasLines) {
            let content = fs.readFileSync(iniPath, 'utf-8');
            
            // Remove existing straight bloom lines if any
            sniperSpreadLines.forEach((line: string) => {
              content = content.replace(line + '\n', '').replace(line, '');
            });
            
            // Add straight bloom lines
            const ensured = ensureAssetSection(content, STRAIGHT_BLOOM_COMMENT);
            content = ensured.content;
            const insertPoint = ensured.insertPoint;
            content = content.slice(0, insertPoint) + sniperSpreadLines.join('\n') + '\n' + content.slice(insertPoint);
            
            fs.writeFileSync(iniPath, content);
            log(`\x1b[32m✓\x1b[0m Straight Bloom imported and enabled`);
          } else {
            log(`\x1b[90m○\x1b[0m Straight Bloom not found in DefaultGame.ini`);
          }
        }
      } catch (error) {
        log(`\x1b[33m✗\x1b[0m Failed to import Straight Bloom: ${(error instanceof Error ? error.message : String(error))}`);
      }
    }
    
    log('');
    lastStatusMessage = '\x1b[32m✓ Data imported successfully!\x1b[0m';
    
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
    
  } catch (error) {
    lastStatusMessage = `\x1b[31m✗ Import failed: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
  }
}

// Helper function to delete directory recursively
function deleteDirRecursive(dirPath: string): void {
  if (!fs.existsSync(dirPath)) return;
  
  const items = fs.readdirSync(dirPath);
  items.forEach(item => {
    const itemPath = path.join(dirPath, item);
    const stat = fs.statSync(itemPath);
    
    if (stat.isDirectory()) {
      deleteDirRecursive(itemPath);
    } else {
      fs.unlinkSync(itemPath);
    }
  });
  
  fs.rmdirSync(dirPath);
}

// Function to clear exported data
async function clearExportedData() {
  try {
    const exportsDir = path.join(ROOT, "exports");
    
    console.clear();
    const terminalWidth = process.stdout.columns || 80;
    const lines = logo.split('\n');
    const centeredLogo = lines.map(line => {
      const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
      return ' '.repeat(padding) + line;
    }).join('\n');
    
    log(centeredLogo);
    log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
    log('');
    
    // Confirm clear
    const confirmResponse = await ask({
      type: 'text',
      name: 'confirm',
      message: '\x1b[31mAre you sure you want to clear all exported data? (Y/N):\x1b[0m',
      validate: (value: string) => ['y', 'Y', 'n', 'N'].includes(value) ? true : 'Please enter Y or N'
    });
    
    if (!confirmResponse.confirm || confirmResponse.confirm.toUpperCase() !== 'Y') {
      lastStatusMessage = '\x1b[33mClear cancelled.\x1b[0m';
      return;
    }
    
    log('\x1b[32m✓\x1b[0m\x1b[31m Clearing exported data...\x1b[0m');
    
    if (fs.existsSync(exportsDir)) {
      deleteDirRecursive(exportsDir);
      log(`\x1b[32m✓\x1b[0m Exported data cleared`);
    } else {
      log(`\x1b[33m✗\x1b[0m No exported data found`);
    }
    
    log('');
    lastStatusMessage = '\x1b[32m✓ Exported data cleared successfully!\x1b[0m';
    
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
    
  } catch (error) {
    lastStatusMessage = `\x1b[31m✗ Clear failed: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
  }
}

// Function to clear backend data (client settings, profiles, straightbloom, curvetables)
async function clearBackendData() {
  try {
    const staticProfilesDir = path.join(ROOT, "static", "profiles");
    const staticClientSettingsDir = path.join(ROOT, "static", "ClientSettings");
    const iniPath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
    const sniperPath = path.join(ROOT, "responses", "sniper.json");
    const curvesPath = path.join(ROOT, "responses", "curves.json");
    
    console.clear();
    const terminalWidth = process.stdout.columns || 80;
    const lines = logo.split('\n');
    const centeredLogo = lines.map(line => {
      const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
      return ' '.repeat(padding) + line;
    }).join('\n');
    
    log(centeredLogo);
    log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
    log('');
    
    // Confirm clear
    const confirmResponse = await ask({
      type: 'text',
      name: 'confirm',
      message: '\x1b[31mAre you sure you want to clear all backend data? This will delete client settings, player profiles, straightbloom, and curvetables. (Y/N):\x1b[0m',
      validate: (value: string) => ['y', 'Y', 'n', 'N'].includes(value) ? true : 'Please enter Y or N'
    });
    
    if (!confirmResponse.confirm || confirmResponse.confirm.toUpperCase() !== 'Y') {
      lastStatusMessage = '\x1b[33mClear cancelled.\x1b[0m';
      return;
    }
    
    log('\x1b[36mClearing backend data...\x1b[0m');
    
    let clearedItems = 0;
    
    // Clear static/profiles (except template files)
    if (fs.existsSync(staticProfilesDir)) {
      const profileItems = fs.readdirSync(staticProfilesDir);
      const templateFiles = [
        'profile_athena.json',
        'profile_campaign.json',
        'profile_collections.json',
        'profile_common_core.json',
        'profile_common_public.json',
        'profile_creative.json',
        'profile_metadata.json',
        'profile_outpost0.json',
        'profile_profile0.json',
        'profile_theater0.json'
      ];
      
      profileItems.forEach(item => {
        // Skip template files
        if (templateFiles.includes(item)) {
          return;
        }
        
        const itemPath = path.join(staticProfilesDir, item);
        const stats = fs.statSync(itemPath);
        
        if (stats.isDirectory()) {
          deleteDirRecursive(itemPath);
          clearedItems++;
        } else if (stats.isFile()) {
          fs.unlinkSync(itemPath);
          clearedItems++;
        }
      });
      log(`\x1b[32m✓\x1b[0m Player profiles cleared`);
    }
    
    // Clear static/ClientSettings (except config folder)
    if (fs.existsSync(staticClientSettingsDir)) {
      const clientSettingsItems = fs.readdirSync(staticClientSettingsDir);
      
      clientSettingsItems.forEach(item => {
        // Skip config folder
        if (item.toLowerCase() === 'config') {
          return;
        }
        
        const itemPath = path.join(staticClientSettingsDir, item);
        const stats = fs.statSync(itemPath);
        
        if (stats.isDirectory()) {
          deleteDirRecursive(itemPath);
          clearedItems++;
        } else if (stats.isFile()) {
          fs.unlinkSync(itemPath);
          clearedItems++;
        }
      });
      log(`\x1b[32m✓\x1b[0m Client settings cleared`);
    }
    
    // Remove straightbloom
    if (fs.existsSync(iniPath) && fs.existsSync(sniperPath)) {
      let content = fs.readFileSync(iniPath, 'utf-8');
      const sniperData = JSON.parse(fs.readFileSync(sniperPath, 'utf-8'));
      const sniperSpreadLines = sniperData.lines;
      
      // Check if any sniper lines exist in the INI
      const hasLines = sniperSpreadLines.some((line: string) => content.includes(line));
      
      if (hasLines) {
        // Remove all sniper lines
        sniperSpreadLines.forEach((line: string) => {
          content = content.replace(line + '\n', '').replace(line, '');
        });
        // Clean up extra newlines
        content = content.replace(/\n\n+/g, '\n');
        fs.writeFileSync(iniPath, content);
        log(`\x1b[32m✓\x1b[0m Straight Bloom removed`);
      } else {
        log(`\x1b[90m○\x1b[0m Straight Bloom was not enabled`);
      }
    }
    
    // Clear all curvetables
    if (fs.existsSync(iniPath) && fs.existsSync(curvesPath)) {
      let content = fs.readFileSync(iniPath, 'utf-8');
      const curves = JSON.parse(fs.readFileSync(curvesPath, 'utf-8'));
      
      // Remove all CurveTable lines from INI
      const hadCurves = /^\+CurveTable=.*$/gm.test(content);
      content = content.replace(/^\+CurveTable=.*$/gm, '');
      content = content.replace(/^\s*\n/gm, '');
      fs.writeFileSync(iniPath, content);
      
      // Remove all custom curvetables from JSON
      const customEntries = Object.keys(curves).filter(key => curves[key].isCustom);
      customEntries.forEach(key => {
        delete curves[key];
      });
      fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
      
      // Create empty backup to set toggle to OFF state
      const backupPath = path.join(ROOT, "responses", "modifications-backup.json");
      fs.writeFileSync(backupPath, JSON.stringify({ curveTableLines: [] }, null, 2));
      
      if (hadCurves || customEntries.length > 0) {
        log(`\x1b[32m✓\x1b[0m CurveTables cleared`);
      } else {
        log(`\x1b[90m○\x1b[0m No CurveTables were configured`);
      }
    }
    
    log('');
    lastStatusMessage = `\x1b[32m✓ Backend data cleared successfully! (${clearedItems} items removed)\x1b[0m`;
    
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
    
  } catch (error) {
    lastStatusMessage = `\x1b[31m✗ Clear failed: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
    await ask({
      type: 'text',
      name: 'continue',
      message: '\x1b[90mPress Enter to continue...\x1b[0m'
    });
  }
}

// Function for Game Configuration menu
async function gameConfigurationMenu() {
  let continueLoop = true;
  
  while (continueLoop) {
    try {
      // Clear console and redisplay logo
      console.clear();
      
      // Redisplay centered logo using the global logo variable
      const terminalWidth = process.stdout.columns || 80;
      const lines = logo.split('\n');
      const centeredLogo = lines.map(line => {
        const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
        return ' '.repeat(padding) + line;
      }).join('\n');
      
      log(centeredLogo);
      log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
      
      // Display last status message if exists
      if (lastStatusMessage) {
        log(`\x1b[36m[BACKEND]\x1b[0m ${lastStatusMessage}`);
      }
      
      // Read current config
      const configPath = CONFIG_PATH;
      const config = ini.parse(fs.readFileSync(configPath, 'utf-8'));
      const rufusStage = config.RufusStage || '1';
      const waterLevel = config.WaterLevel || '1';
      const shouldUseWaterStorm = config.UseWaterStorm === 'True' || config.UseWaterStorm === true;
      const waterStormStatus = shouldUseWaterStorm ? '\x1b[32m[ON]\x1b[0m' : '\x1b[31m[OFF]\x1b[0m';
      
      section('Game Configuration');
      log(`\x1b[32m(1)\x1b[0m Rufus Week Stage (27.11) - \x1b[32mCurrent:\x1b[0m \x1b[33m${rufusStage}\x1b[0m`);
      log(`\x1b[32m(2)\x1b[0m Water Level (13.X) - \x1b[32mCurrent:\x1b[0m \x1b[33m${waterLevel}\x1b[0m`);
      log(`\x1b[32m(3)\x1b[0m Toggle Water Storm (12.61) ${waterStormStatus}`);
      log('\x1b[32m(BACK)\x1b[0m Return to other settings');
      rule();
      
      const response = await ask({
        type: 'text',
        name: 'choice',
        message: '\x1b[32mSelect an option (1/2/BACK):\x1b[0m',
        validate: (value: string) => {
          if (value.toLowerCase() === 'back') return true;
          const num = parseInt(value);
          return (num === 1 || num === 2 || num === 3) ? true : 'Please enter 1, 2, 3, or BACK';
        }
      });
      
      if (!response.choice || response.choice.toLowerCase() === 'back') {
        lastStatusMessage = '';
        continueLoop = false;
        continue;
      }
      
      const choice = response.choice;
      
      if (choice === '1') {
        // Rufus Week Stage
        const stageResponse = await ask({
          type: 'text',
          name: 'stage',
          message: '\x1b[32mEnter Rufus Week Stage (1-4):\x1b[0m',
          validate: (value: string) => {
            const num = parseInt(value);
            return (num >= 1 && num <= 4) ? true : 'Please enter a number between 1 and 4';
          }
        });
        
        if (stageResponse.stage) {
          config.RufusStage = stageResponse.stage;
          fs.writeFileSync(configPath, ini.stringify(config));
          lastStatusMessage = `\x1b[32m✓ Rufus Week Stage set to ${stageResponse.stage}!\x1b[0m`;
        }
      } else if (choice === '2') {
        // Water Level
        const levelResponse = await ask({
          type: 'text',
          name: 'level',
          message: '\x1b[32mEnter Water Level (1-8):\x1b[0m',
          validate: (value: string) => {
            const num = parseInt(value);
            return (num >= 1 && num <= 8) ? true : 'Please enter a number between 1 and 8';
          }
        });
        
        if (levelResponse.level) {
          config.WaterLevel = levelResponse.level;
          fs.writeFileSync(configPath, ini.stringify(config));
          lastStatusMessage = `\x1b[32m✓ Water Level set to ${levelResponse.level}!\x1b[0m`;
        }
      }
      else if (choice === '3') {
        // Toggle Water Storm
        const currentValue = config.UseWaterStorm === 'True' || config.UseWaterStorm === true;
        const newValue = currentValue ? 'False' : 'True';
        config.UseWaterStorm = newValue;
        fs.writeFileSync(configPath, ini.stringify(config));
        const statusText = newValue === 'True' ? '\x1b[32mON\x1b[0m' : '\x1b[31mOFF\x1b[0m';
        lastStatusMessage = `\x1b[32m✓ Water Storm toggled ${statusText}!\x1b[0m`;
      }
    } catch (error) {
      lastStatusMessage = `\x1b[31m✗ Failed to update configuration: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
      continueLoop = false;
    }
  }
}

// Function for Other Settings menu
async function otherSettingsMenu() {
  let continueLoop = true;
  
  while (continueLoop) {
    try {
      // Clear console and redisplay logo
      console.clear();
      
      // Redisplay centered logo using the global logo variable
      const terminalWidth = process.stdout.columns || 80;
      const lines = logo.split('\n');
      const centeredLogo = lines.map(line => {
        const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
        return ' '.repeat(padding) + line;
      }).join('\n');
      
      log(centeredLogo);
      log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
      
      // Display last status message if exists
      if (lastStatusMessage) {
        log(`\x1b[36m[BACKEND]\x1b[0m ${lastStatusMessage}`);
      }
      
      // Read current config
      const configPath = CONFIG_PATH;
      const config = ini.parse(fs.readFileSync(configPath, 'utf-8'));
      const arenaPointsEnabled = config.SaveArenaPoints === 'true' || config.SaveArenaPoints === true;
      const arenaStatus = arenaPointsEnabled ? '\x1b[32m[ON]\x1b[0m' : '\x1b[31m[OFF]\x1b[0m';
      
      section('Other Settings');
      log(`\x1b[32m(1)\x1b[0m Toggle Arena Point Saving ${arenaStatus}`);
      log('\x1b[32m(2)\x1b[0m Arena Leaderboard');
      log('\x1b[32m(3)\x1b[0m Game Configuration');
      log('\x1b[32m(4)\x1b[0m Custom Cosmetic Profiles');
      log('\x1b[32m(5)\x1b[0m Manage Data');
      log(`\x1b[32m(6)\x1b[0m Language: \x1b[33m${languageName()}\x1b[0m`);
      log('\x1b[32m(BACK)\x1b[0m Return to main menu');
      rule();
      
      const response = await ask({
        type: 'text',
        name: 'choice',
        message: '\x1b[32mSelect an option (1/2/3/4/5/6/BACK):\x1b[0m',
        validate: (value: string) => {
          if (value.toLowerCase() === 'back') return true;
          const num = parseInt(value);
          return (num >= 1 && num <= 6) ? true : 'Please enter 1, 2, 3, 4, 5, 6, or BACK';
        }
      });
      
      if (!response.choice || response.choice.toLowerCase() === 'back') {
        lastStatusMessage = '';
        continueLoop = false;
        continue;
      }
      
      const choice = response.choice;
      
      switch (choice) {
        case '1':
          // Toggle Arena Point Saving
          const newValue = !arenaPointsEnabled;
          config.SaveArenaPoints = newValue.toString();
          fs.writeFileSync(configPath, ini.stringify(config));
          lastStatusMessage = `\x1b[32m✓ Arena Point Saving ${newValue ? 'enabled' : 'disabled'}! ${newValue ? 'Players will keep their arena points.' : 'Players will start at 0 arena points.'}\x1b[0m`;
          break;
        case '2':
          // Show Arena Leaderboard
          await showArenaLeaderboard();
          lastStatusMessage = '';
          break;
        case '3':
          // Game Configuration
          await gameConfigurationMenu();
          lastStatusMessage = '';
          break;
        case '4':
          // Custom Cosmetic Profiles
          await customCosmeticProfilesMenu();
          lastStatusMessage = '';
          break;
        case '5':
          // Manage Data
          await manageDataMenu();
          lastStatusMessage = '';
          break;
        case '6':
          // Language
          switchLanguage();
          break;
        default:
          break;
      }
      
    } catch (error) {
      lastStatusMessage = `\x1b[31m✗ Failed to update settings: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
      continueLoop = false;
    }
  }
}

// Function for Custom Cosmetic Profiles menu
async function customCosmeticProfilesMenu() {
  let continueLoop = true;
  
  while (continueLoop) {
    try {
      // Clear console and redisplay logo
      console.clear();
      
      // Redisplay centered logo using the global logo variable
      const terminalWidth = process.stdout.columns || 80;
      const lines = logo.split('\n');
      const centeredLogo = lines.map(line => {
        const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
        return ' '.repeat(padding) + line;
      }).join('\n');
      
      log(centeredLogo);
      log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
      
      // Display last status message if exists
      if (lastStatusMessage) {
        log(`\x1b[36m[BACKEND]\x1b[0m ${lastStatusMessage}`);
      }
      
      // Get list of profile directories
      const profilesDir = path.join(ROOT, "static", "profiles");
      const profileDirs = fs.readdirSync(profilesDir).filter(item => {
        const itemPath = path.join(profilesDir, item);
        return fs.statSync(itemPath).isDirectory();
      });
      
      section('Custom Cosmetic Profiles');
      
      // Show profile accounts found
      if (profileDirs.length > 0) {
        log(`\x1b[90mFound ${profileDirs.length} profile(s)\x1b[0m\n`);
      }
      
      // Define presets
      const presets = [
        { id: '1', name: 'Latest Profile', folder: 'Latest Profile', version: '(v39+)' },
        { id: '2', name: 'Reboot X Retrac Profile', folder: 'Reboot X Retrac Profile', version: '(v14.40)' },
        { id: '3', name: 'Reboot X Stellar Profile', folder: 'Reboot X Stellar Profile', version: '(v12.41)' },
        { id: '4', name: 'Reboot X Tozo Profile', folder: 'Reboot X Tozo Profile', version: '(v12.41)' }
      ];
      
      // Display preset options
      for (const preset of presets) {
        log(`\x1b[32m(${preset.id})\x1b[0m ${preset.name} ${preset.version}`);
      }
      
      log('\x1b[32m(BACK)\x1b[0m Return to other settings');
      rule();
      
      const response = await ask({
        type: 'text',
        name: 'choice',
        message: '\x1b[32mSelect a preset to apply (1/2/3/4/BACK):\x1b[0m',
        validate: (value: string) => {
          if (value.toLowerCase() === 'back') return true;
          const num = parseInt(value);
          return (num >= 1 && num <= 4) ? true : 'Please enter 1, 2, 3, 4, or BACK';
        }
      });
      
      if (!response.choice || response.choice.toLowerCase() === 'back') {
        lastStatusMessage = '';
        continueLoop = false;
        continue;
      }
      
      const choice = response.choice;
      const selectedPreset = presets.find(p => p.id === choice);
      
      if (selectedPreset) {
        await applyCosmeticPreset(selectedPreset, profileDirs);
      }
      
    } catch (error) {
      lastStatusMessage = `\x1b[31m✗ Failed to manage cosmetic profiles: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
      continueLoop = false;
    }
  }
}

// Function to apply cosmetic preset to all profiles
async function applyCosmeticPreset(preset: { id: string, name: string, folder: string, version: string }, profileDirs: string[]) {
  try {
    const profilesDir = path.join(ROOT, "static", "profiles");
    const presetsDir = path.join(ROOT, "static", "athenaprofiles", "Profile Presets");
    const presetProfilePath = path.join(presetsDir, preset.folder, 'profile_athena.json');
    
    // Check if preset profile exists
    if (!fs.existsSync(presetProfilePath)) {
      lastStatusMessage = `\x1b[31m✗ Preset profile not found: ${preset.folder}\x1b[0m`;
      return;
    }
    
    // Check if any profiles exist
    if (profileDirs.length === 0) {
      lastStatusMessage = `\x1b[31m✗ No profiles found. Cannot apply presets.\x1b[0m`;
      return;
    }
    
    // Ask if applying to specific user or all
    console.clear();
    const terminalWidth = process.stdout.columns || 80;
    const lines = logo.split('\n');
    const centeredLogo = lines.map(line => {
      const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
      return ' '.repeat(padding) + line;
    }).join('\n');
    
    log(centeredLogo);
    log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
    section('Apply Preset To:');
    log('\x1b[32m(1)\x1b[0m Apply to a specific user');
    log('\x1b[32m(2)\x1b[0m Apply to all users');
    rule();
    
    const scopeResponse = await ask({
      type: 'text',
      name: 'scope',
      message: '\x1b[32mSelect (1 or 2):\x1b[0m',
      validate: (value: string) => {
        return (value === '1' || value === '2') ? true : 'Please enter 1 or 2';
      }
    });
    
    let targetProfiles: string[] = [];
    
    if (scopeResponse.scope === '1') {
      // Ask for specific user
      log('\n\x1b[33mAvailable profiles:\x1b[0m');
      profileDirs.forEach((dir, index) => {
        log(`\x1b[36m(${index + 1})\x1b[0m ${dir}`);
      });
      
      const userResponse = await ask({
        type: 'text',
        name: 'userIndex',
        message: '\x1b[32mSelect a profile number:\x1b[0m',
        validate: (value: string) => {
          const num = parseInt(value);
          return (num >= 1 && num <= profileDirs.length) ? true : `Please enter a number between 1 and ${profileDirs.length}`;
        }
      });
      
      const selectedIndex = parseInt(userResponse.userIndex) - 1;
      targetProfiles = [profileDirs[selectedIndex]];
    } else {
      // Apply to all
      targetProfiles = profileDirs;
    }
    
    // Show warning
    console.clear();
    log(centeredLogo);
    log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
    log('');
    log('\x1b[33m⚠  WARNING\x1b[0m');
    log('');
    const targetDisplay = targetProfiles.length === 1
      ? targetProfiles[0]
      : `${targetProfiles.length} profile(s)`;
    log(`\x1b[33mThis will replace profile_athena.json with the "${preset.name}" preset for ${targetDisplay}.\x1b[0m`);
    log(`\x1b[31mThe current profile_athena.json will be permanently deleted!\x1b[0m\n`);
    
    const confirmResponse = await ask({
      type: 'text',
      name: 'confirm',
      message: '\x1b[32mContinue? (Y/N):\x1b[0m',
      validate: (value: string) => {
        return (value.toUpperCase() === 'Y' || value.toUpperCase() === 'N') ? true : 'Please enter Y or N';
      }
    });
    
    if (confirmResponse.confirm?.toUpperCase() !== 'Y') {
      lastStatusMessage = `\x1b[33m⚠  Cancelled preset application\x1b[0m`;
      return;
    }
    
    let appliedCount = 0;
    let skippedCount = 0;
    
    for (const profileDir of targetProfiles) {
      const profilePath = path.join(profilesDir, profileDir, 'profile_athena.json');
      
      // Check if profile exists
      if (!fs.existsSync(profilePath)) {
        skippedCount++;
        continue;
      }
      
      // Replace profile with preset
      fs.copyFileSync(presetProfilePath, profilePath);
      appliedCount++;
    }
    
    if (appliedCount > 0) {
      lastStatusMessage = `\x1b[32m✓ Applied "${preset.name}" to ${appliedCount} profile(s)\x1b[0m`;
    } else {
      lastStatusMessage = `\x1b[33m⚠  No profiles were modified (${skippedCount} skipped)\x1b[0m`;
    }
    
  } catch (error) {
    lastStatusMessage = `\x1b[31m✗ Error applying preset: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
  }
}

// Function to manage data (export, import, clear)
async function manageDataMenu() {
  let continueLoop = true;
  
  while (continueLoop) {
    try {
      // Clear console and redisplay logo
      console.clear();
      
      // Redisplay centered logo using the global logo variable
      const terminalWidth = process.stdout.columns || 80;
      const lines = logo.split('\n');
      const centeredLogo = lines.map(line => {
        const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
        return ' '.repeat(padding) + line;
      }).join('\n');
      
      log(centeredLogo);
      log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
      
      section('Data Management');
      log('\x1b[32m(1)\x1b[0m Export Data');
      log('\x1b[32m(2)\x1b[0m Import Data');
      log('\x1b[32m(3)\x1b[0m Clear Exported Data');
      log('\x1b[32m(4)\x1b[0m Clear Backend Data');
      log('\x1b[32m(BACK)\x1b[0m Return to other settings');
      rule();
      
      const response = await ask({
        type: 'text',
        name: 'choice',
        message: '\x1b[32mSelect an option (1/2/3/4/BACK):\x1b[0m',
        validate: (value: string) => {
          if (value.toLowerCase() === 'back') return true;
          const num = parseInt(value);
          return (num === 1 || num === 2 || num === 3 || num === 4) ? true : 'Please enter 1, 2, 3, 4, or BACK';
        }
      });
      
      if (!response.choice || response.choice.toLowerCase() === 'back') {
        continueLoop = false;
        continue;
      }
      
      const choice = response.choice;
      
      switch (choice) {
        case '1':
          // Export Data
          await exportData();
          break;
        case '2':
          // Import Data
          await importData();
          break;
        case '3':
          // Clear Exported Data
          await clearExportedData();
          break;
        case '4':
          // Clear Backend Data
          await clearBackendData();
          break;
        default:
          break;
      }
      
    } catch (error) {
      log(`\x1b[31m✗ Error: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`);
      continueLoop = false;
    }
  }
}

// Function to modify CurveTables
async function modifyCurveTables() {
  let continueLoop = true;
  
  while (continueLoop) {
    try {
      // Clear console and redisplay logo
    console.clear();
    
    // Redisplay centered logo
    const terminalWidth = process.stdout.columns || 80;
    const logoLines = logo;
    
    const lines = logoLines.split('\n');
    const centeredLogo = lines.map(line => {
      const padding = Math.max(0, Math.floor((terminalWidth - line.replace(/\x1b\[[0-9;]*m/g, '').length) / 2));
      return ' '.repeat(padding) + line;
    }).join('\n');
    
    log(centeredLogo);
    log(`\x1b[36m[BACKEND]\x1b[0m Revive started on Port ${PORT}`);
    
    // Display last status message if exists
    if (lastStatusMessage) {
      log(`\x1b[36m[BACKEND]\x1b[0m ${lastStatusMessage}`);
    }
    
    const backupPath = path.join(ROOT, "responses", "modifications-backup.json");
    
    // Check if curvetables are toggled off
    if (fs.existsSync(backupPath)) {
      lastStatusMessage = '\x1b[33m✗ CurveTables are currently disabled. Toggle them on first to modify.\x1b[0m';
      return;
    }
    
    const curvesPath = path.join(ROOT, "responses", "curves.json");
    const iniPath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
    const curves = JSON.parse(fs.readFileSync(curvesPath, 'utf-8'));
    let content = fs.readFileSync(iniPath, 'utf-8');
    content = normalizeCurveTablePlacement(content);
    
    section('CurveTable Management');
    log('\x1b[32m(1)\x1b[0m Add CurveTable');
    log('\x1b[32m(2)\x1b[0m Delete CurveTable');
    log('\x1b[32m(3)\x1b[0m List Current Values');
    log('\x1b[32m(4)\x1b[0m Add Custom CurveTable');
    log('\x1b[32m(5)\x1b[0m Import CurveTables from .ini file');
    log('\x1b[32m(6)\x1b[0m Clear All CurveTables');
    log('\x1b[32m(BACK)\x1b[0m Return to main menu');
    rule();
    
    const actionResponse = await ask({
      type: 'text',
      name: 'action',
      message: '\x1b[32mSelect an option (1/2/3/4/5/6/BACK):\x1b[0m',
      validate: (value: string) => (['1', '2', '3', '4', '5', '6'].includes(value) || value.toLowerCase() === 'back') ? true : 'Please enter 1, 2, 3, 4, 5, 6, or BACK'
    });
    
    const action = actionResponse.action?.toLowerCase();

    if (!action || action === 'back') {
      lastStatusMessage = '';
      continueLoop = false;
      continue;
    }

    if (action === '4') {
      const nameResponse = await ask({
        type: 'text',
        name: 'name',
        message: '\x1b[32mEnter a name for the custom CurveTable:\x1b[0m',
        validate: (value: string) => value.trim().length > 0 ? true : 'Name cannot be empty'
      });

      if (!nameResponse.name) {
        lastStatusMessage = '\x1b[33mCancelled.\x1b[0m';
        continue;
      }

      let isStatic = false;
      let staticValue: string | undefined;
      let multiLine = false;
      let multiLines: string[] = [];

      const staticResponse = await ask({
        type: 'text',
        name: 'isStatic',
        message: `\x1b[32mIs this custom CurveTable static? (Y/N):\x1b[0m`,
        validate: (value: string) => ['y','Y','n','N'].includes(value) ? true : 'Please enter Y or N'
      });
      isStatic = staticResponse.isStatic && staticResponse.isStatic.toUpperCase() === 'Y';

      let curveString = '';
      let key = '';
      let value = '';
      let path_part = '';
      const pasteResponse = await ask({
        type: 'text',
        name: 'block',
        message: '\x1b[32mPaste CurveTable line(s) (comma or newline separated):\x1b[0m'
      });

      const rawBlock = pasteResponse.block || '';
      let parsedLines = rawBlock.split(/[\r\n,]+/).map((l: string) => l.trim()).filter(Boolean);
      // Fallback: if lines were pasted with no separators, split on repeated +CurveTable markers
      if (parsedLines.length <= 1 && rawBlock.includes('+CurveTable=')) {
        const byMarker = rawBlock.split(/(?=\+CurveTable=)/).map((l: string) => l.trim()).filter(Boolean);
        if (byMarker.length > parsedLines.length) parsedLines = byMarker;
      }

      if (parsedLines.length === 0) {
        lastStatusMessage = '\x1b[33mCancelled.\x1b[0m';
        continue;
      }

      multiLine = parsedLines.length > 1;
      if (multiLine) {
        multiLines = parsedLines;
        curveString = multiLines.join('\n');
      } else {
        curveString = parsedLines[0];
      }

      const match = parsedLines[0].match(/^\+CurveTable=(.+?);RowUpdate;(.+?);(\d+);(.+)$/);
      if (!match) {
        lastStatusMessage = '\x1b[31m✗ Invalid curvetable format. Expected: +CurveTable=/path;RowUpdate;key;0;value\x1b[0m';
        continue;
      }

      [, path_part, key, , value] = match;
      if (isStatic) staticValue = value;
      
      // Find next ID
      const maxId = Math.max(...Object.keys(curves).map(k => parseInt(k)).filter(n => !isNaN(n)), 0);
      const newId = String(maxId + 1);
      
      // Add to curves.json
      curves[newId] = {
        name: nameResponse.name,
        key: key,
        value: value,
        pathPart: path_part,
        type: isStatic ? 'static' : 'custom',
        isCustom: true,
        ...(isStatic && staticValue !== undefined ? { staticValue } : {}),
        ...(multiLine && multiLines.length > 0 ? { multiLines } : {})
      };
      
      fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
      
      // Add to INI file under the CurveTables section
      const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
      content = content.slice(0, insertPoint) + curveString + '\n' + content.slice(insertPoint);
      
      fs.writeFileSync(iniPath, content);
      lastStatusMessage = '\x1b[32m✓ Custom curvetable added successfully!\x1b[0m';
      
      // Continue loop to show submenu again
      continue;
    }
    
    if (action === '5') {
      // Import CurveTables from DefaultGame.ini
      await importCurveTables();
      
      // Wait for user to press enter before returning to submenu
      await ask({
        type: 'text',
        name: 'continue',
        message: '\x1b[90mPress Enter to continue...\x1b[0m'
      });
      
      // Continue loop to show submenu again
      continue;
    }
    
    if (action === '6') {
      // Clear all curvetables with confirmation
      const confirmResponse = await ask({
        type: 'text',
        name: 'confirm',
        message: '\x1b[31mAre you sure you want to delete ALL curvetables? (Y/N):\x1b[0m',
        validate: (value: string) => ['y', 'Y', 'n', 'N'].includes(value) ? true : 'Please enter Y or N'
      });
      
      if (!confirmResponse.confirm) {
        // User cancelled
        lastStatusMessage = '\x1b[33mCancelled.\x1b[0m';
        continue;
      }
      
      if (confirmResponse.confirm?.toUpperCase() === 'Y') {
        // Remove all CurveTable lines from INI
        content = content.replace(/^\+CurveTable=.*$/gm, '');
        content = content.replace(/^\s*\n/gm, '');
        fs.writeFileSync(iniPath, content);
        
        // Remove all custom curvetables from JSON
        const customEntries = Object.keys(curves).filter(key => curves[key].isCustom);
        customEntries.forEach(key => {
          delete curves[key];
        });
        fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
        
        lastStatusMessage = '\x1b[32m✓ All curvetables cleared!\x1b[0m';
      } else {
        lastStatusMessage = '\x1b[33mCancelled.\x1b[0m';
      }
      
      // Continue loop to show submenu again
      continue;
    }

    // List current CurveTable values without modifying anything
    if (action === '3') {
      const activeCurveRegex = /^\+CurveTable=(.+?);RowUpdate;(.+?);(\d+);(.+)$/gm;
      const activeMatches = [...content.matchAll(activeCurveRegex)];

      log('\n\x1b[33mList of CurveTables Enabled:\x1b[0m');
      if (activeMatches.length === 0) {
        log('\x1b[90m(no CurveTables found)\x1b[0m');
        await ask({
          type: 'text',
          name: 'continue',
          message: '\x1b[90mPress Enter to continue...\x1b[0m'
        });
        lastStatusMessage = '';
        continue;
      }

      // Group entries by key to handle multi-line curves
      const entriesMap = new Map<string, any>();
      
      activeMatches.forEach(match => {
        const [, pathPart, key, rowValue, value] = match;
        const curveEntry = Object.values(curves as Record<string, any>).find((c: any) => c.key === key);
        const nameLabel = curveEntry ? curveEntry.name : '';
        const isCustom = !!curveEntry?.isCustom;
        const isMultiLine = !!curveEntry?.multiLines;
        
        // Use key+pathPart as unique identifier for grouping
        const uniqueKey = `${pathPart}:${key}`;
        
        if (!entriesMap.has(uniqueKey)) {
          entriesMap.set(uniqueKey, { 
            pathPart, 
            key, 
            rowValue, 
            value, 
            nameLabel, 
            isCustom,
            isMultiLine,
            lineCount: 1
          });
        } else if (isMultiLine) {
          // For multi-line curves, just increment the count
          entriesMap.get(uniqueKey).lineCount++;
        }
      });

      const entries = Array.from(entriesMap.values());

      entries.forEach((entry, index) => {
        const displayName = entry.nameLabel || entry.key;
        const customTag = entry.isCustom ? ' \x1b[33m[CUSTOM]\x1b[0m' : '';
        log(`\x1b[36m(${index + 1})\x1b[0m ${displayName}${customTag}`);
      });
      log('\x1b[36m(BACK)\x1b[0m Go back');

      const detailResponse = await ask({
        type: 'text',
        name: 'detail',
        message: '\x1b[32mChoose a curve to view details:\x1b[0m',
        validate: (value: string) => {
          if (value.toLowerCase() === 'back') return true;
          const num = parseInt(value, 10);
          return num >= 1 && num <= entries.length ? true : `Enter 1-${entries.length} or BACK`;
        }
      });

      if (!detailResponse.detail || detailResponse.detail.toLowerCase() === 'back') {
        lastStatusMessage = '';
        continue;
      }

      const idx = parseInt(detailResponse.detail, 10) - 1;
      const entry = entries[idx];

      log('\n\x1b[33mCurveTable Details:\x1b[0m');
      
      // If it's a multi-line curve, show each line separately with full details
      if (entry.isMultiLine && entry.lineCount > 1) {
        // Find and display all matching lines
        const allLinesRegex = new RegExp(`^\\+CurveTable=${entry.pathPart.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&')};RowUpdate;${entry.key.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&')};(\\d+);(.+)$`, 'gm');
        const allMatches = [...content.matchAll(allLinesRegex)];
        allMatches.forEach((match, i) => {
          if (i > 0) log(''); // Add blank line between entries
          log(`\x1b[36mNAME \x1b[0m: ${entry.nameLabel} (${i + 1})`);
          log(`\x1b[32mKEY  \x1b[0m: ${entry.key}`);
          log(`\x1b[35mPATH \x1b[0m: ${entry.pathPart}`);
          log(`\x1b[33mVALUE\x1b[0m: ${match[2]}`);
        });
      } else {
        if (entry.nameLabel) {
          log(`\x1b[36mNAME \x1b[0m: ${entry.nameLabel}`);
        }
        log(`\x1b[32mKEY  \x1b[0m: ${entry.key}`);
        log(`\x1b[35mPATH \x1b[0m: ${entry.pathPart}`);
        log(`\x1b[33mVALUE\x1b[0m: ${entry.value}`);
      }

      await ask({
        type: 'text',
        name: 'continue',
        message: '\x1b[90mPress Enter to continue...\x1b[0m'
      });

      lastStatusMessage = '';
      continue;
    }
    
    // For Add (1) and Delete (2), show all curves including custom ones
    const allCurves = Object.entries(curves);
    
    log('\n\x1b[33mAvailable Curve Modifications:\x1b[0m');
    allCurves.forEach(([key, curve]: any) => {
      // Check if curve is currently in the INI file
      const escapedKey = curve.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`^\\+CurveTable=.*;RowUpdate;${escapedKey};0;.*$`, 'gm');
      const isInUse = regex.test(content);
      
      const usageLabel = isInUse ? '\x1b[32m[USED]\x1b[0m' : '\x1b[90m[UNUSED]\x1b[0m';
      const customLabel = curve.isCustom ? ' \x1b[33m[CUSTOM]\x1b[0m' : '';
      log(`\x1b[36m(${key})\x1b[0m ${curve.name} ${usageLabel}${customLabel}`);
    });
    log('\x1b[36m(BACK)\x1b[0m Go back');
    log('');
    
    const curveResponse = await ask({
      type: 'text',
      name: 'curve',
      message: '\x1b[32mChoose a curve:\x1b[0m',
      validate: (value: string) => {
        if (value.toLowerCase() === 'back') return true;
        return Object.keys(Object.fromEntries(allCurves)).includes(value) ? true : 'Please enter a valid curve number or BACK';
      }
    });
    
    if (!curveResponse.curve || curveResponse.curve?.toLowerCase() === 'back') {
      // Go back to submenu
      continue;
    }
    
    const selectedCurve = curves[curveResponse.curve];
    
    if (action === '2') {
      // Delete: Remove the CurveTable line and store it
      const escapedKey = selectedCurve.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`^\\+CurveTable=.*;RowUpdate;${escapedKey};\\d+;.*$`, 'gm');
      const matches = content.match(regex);

      if (matches && matches.length > 0) {
        // Store all deleted lines for restoration
        selectedCurve.deletedLine = matches.join('\n');
        selectedCurve.isDeleted = true;
        
        // Remove from INI file
        content = content.replace(regex, '').replace(/^\s*\n/gm, '');
        
        // Update curves.json to store the deleted state
        curves[curveResponse.curve] = selectedCurve;
        fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
        
        lastStatusMessage = '\x1b[32m✓ CurveTable removed successfully!\x1b[0m';
      } else {
        lastStatusMessage = '\x1b[33mCurveTable not found in INI file.\x1b[0m';
      }
    } else if (action === '1') {
      // Add/update: handle single-line and multi-line curves, respecting static curves without prompting
      if (selectedCurve.multiLines && selectedCurve.multiLines.length > 0) {
        let linesToUse = selectedCurve.multiLines as string[];

        // Allow updating multi-line content for non-static curves
        if (selectedCurve.type !== 'static') {
          const blockResponse = await ask({
            type: 'text',
            name: 'block',
            message: '\x1b[32mPaste new CurveTable lines (comma or newline separated, leave empty to reuse stored):\x1b[0m'
          });
          if (blockResponse.block && blockResponse.block.trim()) {
            let parsed = blockResponse.block
              .split(/[\r\n,]+/)
              .map((l: string) => l.trim())
              .filter(Boolean);

            if (parsed.length <= 1 && blockResponse.block.includes('+CurveTable=')) {
              const byMarker = blockResponse.block.split(/(?=\+CurveTable=)/).map((l: string) => l.trim()).filter(Boolean);
              if (byMarker.length > parsed.length) parsed = byMarker;
            }

            linesToUse = parsed;

            const firstMatch = linesToUse[0]?.match(/^\+CurveTable=(.+?);RowUpdate;(.+?);(\d+);(.+)$/);
            if (firstMatch) {
              selectedCurve.pathPart = firstMatch[1];
              selectedCurve.key = firstMatch[2];
              selectedCurve.value = firstMatch[4];
            }
            selectedCurve.multiLines = linesToUse;
            curves[curveResponse.curve] = selectedCurve;
            fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
          }
        }

        const escapedKey = selectedCurve.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`^\\+CurveTable=.*;RowUpdate;${escapedKey};\\d+;.*$`, 'gm');
        content = content.replace(regex, '').replace(/^\s*\n/gm, '');

        const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
        content = content.slice(0, insertPoint) + linesToUse.join('\n') + '\n' + content.slice(insertPoint);

        // Clear deleted state if it was previously deleted
        if (selectedCurve.isDeleted) {
          delete selectedCurve.isDeleted;
          delete selectedCurve.deletedLine;
          curves[curveResponse.curve] = selectedCurve;
          fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
        }

        lastStatusMessage = '\x1b[32m✓ CurveTable added/updated successfully!\x1b[0m';
      } else {
        // Single-line path (existing behavior) with static-value shortcut
        let newValue: string;
        if (selectedCurve.type === 'static') {
          newValue = selectedCurve.staticValue;
          log(`\x1b[32mUsing static value: ${newValue}\x1b[0m`);
        } else {
          const valueResponse = await ask({
            type: 'text',
            name: 'value',
            message: `\x1b[32mEnter new value for ${selectedCurve.name}:\x1b[0m`,
            validate: (value: string) => !isNaN(Number(value)) ? true : 'Please enter a valid number'
          });

          if (!valueResponse.value && valueResponse.value !== '0') {
            // User cancelled
            continue;
          }

          newValue = valueResponse.value;
        }

        const pathPart = selectedCurve.pathPart || '/Game/Athena/Balance/DataTables/AthenaGameData';
        const curveLine = `+CurveTable=${pathPart};RowUpdate;${selectedCurve.key};0;${newValue}`;
        const escapedKey = selectedCurve.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const existingLineRegex = new RegExp(`\\+CurveTable=.*;RowUpdate;${escapedKey};0;.*`, 'g');

        if (existingLineRegex.test(content)) {
          // Update existing
          content = content.replace(existingLineRegex, curveLine);
        } else {
          // Add new
          const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
          content = content.slice(0, insertPoint) + curveLine + '\n' + content.slice(insertPoint);
        }

        // Clear deleted state if it was previously deleted and restore all deleted lines
        if (selectedCurve.isDeleted) {
          if (selectedCurve.deletedLine) {
            const linesToRestore = selectedCurve.deletedLine.split('\n');
            const insertPoint = findInsertPoint(content, CURVE_TABLE_COMMENT);
            content = content.slice(0, insertPoint) + linesToRestore.join('\n') + '\n' + content.slice(insertPoint);
          }
          delete selectedCurve.isDeleted;
          delete selectedCurve.deletedLine;
          curves[curveResponse.curve] = selectedCurve;
          fs.writeFileSync(curvesPath, JSON.stringify(curves, null, 2));
        }

        lastStatusMessage = '\x1b[32m✓ CurveTable added/updated successfully!\x1b[0m';
      }
    }
    
      fs.writeFileSync(iniPath, content);
      
      // Continue loop to show submenu again after add/delete
      continue;
    } catch (error) {
      lastStatusMessage = `\x1b[31m✗ Failed to modify CurveTables: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
      continue;
    }
  }
}

// Function to toggle all curvetable modifications
async function toggleAllModifications() {
  try {
    const iniPath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
    const backupPath = path.join(ROOT, "responses", "modifications-backup.json");
    
    let content = fs.readFileSync(iniPath, 'utf-8');
    
    // Check if backup exists
    if (fs.existsSync(backupPath)) {
      // Restore from backup
      const backup = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
      
      // Restore curvetable lines
      if (backup.curveTableLines && backup.curveTableLines.length > 0) {
        backup.curveTableLines.forEach((line: string) => {
          content = content.replace(`;${line}`, line);
        });
      }
      
      fs.writeFileSync(iniPath, content);
      fs.unlinkSync(backupPath);
      lastStatusMessage = '\x1b[32m✓ CurveTables restored!\x1b[0m';
    } else {
      // Create backup and disable
      const activeLines = {
        curveTableLines: [] as string[]
      };
      
      // Find and backup curvetable lines
      const curveTableRegex = /^\+CurveTable=.*;RowUpdate;.*$/gm;
      const matches = [...content.matchAll(curveTableRegex)];
      matches.forEach(match => {
        const line = match[0];
        if (!line.startsWith(';')) {
          activeLines.curveTableLines.push(line);
          content = content.replace(new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'gm'), `;${line}`);
        }
      });
      
      fs.writeFileSync(iniPath, content);
      fs.writeFileSync(backupPath, JSON.stringify(activeLines, null, 2));
      lastStatusMessage = '\x1b[32m✓ CurveTables disabled! Backup created.\x1b[0m';
    }
  } catch (error) {
    lastStatusMessage = `\x1b[31m✗ Failed to toggle modifications: ${(error instanceof Error ? error.message : String(error))}\x1b[0m`;
  }
}

// Function to check if modifications are enabled
function areModificationsEnabled(): boolean {
  try {
    const backupPath = path.join(ROOT, "responses", "modifications-backup.json");
    return !fs.existsSync(backupPath);
  } catch {
    return true;
  }
}

// Change la langue (Français ⇄ English) et la sauvegarde dans config/config.ini
function switchLanguage() {
  toggleLanguage();
  resetTranslationCache();
  lastStatusMessage = `\x1b[32m✓ Language set to ${languageName()}!\x1b[0m`;
}

async function runInteractiveCLI() {
  while (true) {
    // Clear console and display menu content
    console.clear();
    displayMenuContent();
  
  const iniPath = path.join(ROOT, "static", "hotfixes", "DefaultGame.ini");
  const sniperPath = path.join(ROOT, "responses", "sniper.json");
  const backupPath = path.join(ROOT, "responses", "modifications-backup.json");
  const content = fs.readFileSync(iniPath, 'utf-8');
  const sniperData = JSON.parse(fs.readFileSync(sniperPath, 'utf-8'));
  const sniperSpreadLines = sniperData.lines;
  
  // Check if straight bloom is currently enabled
  const hasUncommentedSniperLines = sniperSpreadLines.some((line: string) => content.includes(line) && !content.includes(`;${line}`));
  const bloomStatus = hasUncommentedSniperLines ? '\x1b[32m[ON]\x1b[0m' : '\x1b[31m[OFF]\x1b[0m';
  
  // Check if curvetables are enabled
  const curveTablesEnabled = !fs.existsSync(backupPath);
  const curveTableStatus = curveTablesEnabled ? '\x1b[32m[ON]\x1b[0m' : '\x1b[31m[OFF]\x1b[0m';

  section('Available Modifications');
  log(`\x1b[32m(1)\x1b[0m Toggle Straight Bloom ${bloomStatus}`);
  log(`\x1b[32m(2)\x1b[0m Toggle CurveTables ${curveTableStatus}`);
  log('\x1b[32m(3)\x1b[0m Modify CurveTables');
  log('\x1b[32m(4)\x1b[0m Other Settings');
  log(`\x1b[32m(5)\x1b[0m Language: \x1b[33m${languageName()}\x1b[0m`);
  log('\x1b[32m(6)\x1b[0m Refresh');
  log('\x1b[32m(7)\x1b[0m Exit');
  rule();

  // Check if we should auto-refresh due to new status message
  if (shouldRefreshMenu) {
    shouldRefreshMenu = false;
    await new Promise(resolve => setTimeout(resolve, 50)); // Brief pause to show the message
    continue; // Restart loop to refresh display
  }

  const response = await ask({
    type: 'text',
    name: 'value',
    message: '\x1b[32mSelect an option (1/2/3/4/5/6/7):\x1b[0m',
    validate: (value: string) => {
      const num = parseInt(value);
      return (num >= 1 && num <= 7) ? true : 'Please enter a number between 1 and 7';
    }
  });

  const choice = response.value;

  switch (choice) {
    case '1':
      await toggleStraightBloom();
      break;
    case '2':
      await toggleAllModifications();
      break;
    case '3':
      await modifyCurveTables();
      break;
    case '4':
      await otherSettingsMenu();
      break;
    case '5':
      switchLanguage();
      break;
    case '6':
      // Just continue loop to refresh
      break;
    case '7':
      log('\x1b[90mExiting...\x1b[0m');
      process.exit(0);
      break;
  }

  // Loop continues to show menu again
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const DEFAULT_CONFIG = `RufusStage=4
WaterLevel=1
SaveArenaPoints=false
UseWaterStorm=False
Language=fr
`;

// Attend que l'utilisateur appuie sur Entrée (la fenêtre du .exe ne se ferme pas toute seule)
async function waitForEnter() {
  await ask({
    type: 'text',
    name: 'continue',
    message: '\x1b[90mPress Enter to continue...\x1b[0m'
  });
}

// Affiche une erreur claire puis attend Entrée avant de quitter
async function fatal(message: string, details?: string): Promise<never> {
  log('');
  log(`\x1b[31m✗ ${message}\x1b[0m`);
  if (details) log(`\x1b[90m${details}\x1b[0m`);
  log('');
  await waitForEnter();
  process.exit(1);
}

// Vérifie que les dossiers du backend sont bien à côté du .exe
async function checkInstallation() {
  if (!fs.existsSync(CONFIG_PATH)) {
    try {
      fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
      fs.writeFileSync(CONFIG_PATH, DEFAULT_CONFIG);
    } catch {
      // Géré plus bas si le fichier est vraiment introuvable
    }
  }

  const required = [
    'static/hotfixes/DefaultGame.ini',
    'static/profiles',
    'responses/sniper.json',
    'responses/curves.json',
    'config/config.ini',
  ];
  const missing = required.filter((item) => !fs.existsSync(path.join(ROOT, item)));

  if (missing.length > 0) {
    console.clear();
    log(centerBlock(logo));
    await fatal(
      'Required files are missing. Keep the static, responses, public and config folders next to the backend.',
      `Missing: ${missing.join(', ')}`
    );
  }
}

// Check for updates from GitHub
async function checkForUpdates() {
  console.clear();
  log(centerBlock(logo));

  try {
    // Wait a moment for server startup messages to display first
    await sleep(500);

    const update = await CheckForUpdate.checkForUpdate(VERSION);
    if (update.updateAvailable) {
      log(`\x1b[92m[UPDATE]\x1b[0m New version available: v${update.latestVersion} (current: v${VERSION})`);
      log(`\x1b[36mDownload here: ${RELEASES_URL}\x1b[0m`);
      await waitForEnter();
      return true;
    }

    log(`\x1b[32m✓\x1b[0m Backend is up to date (v${VERSION})`);
    log(`\x1b[90mContinuing in 1 second...\x1b[0m`);
    await sleep(1000);
    return true;
  } catch (error) {
    log(`\x1b[31m✗\x1b[0m Update check failed. Continuing...`);
    await sleep(2000);
    return true;
  }
}

// Start the server with Bun
const startServer = async () => {
  loadLanguage();
  await checkInstallation();

  const canContinue = await checkForUpdates();
  if (!canContinue) return;
  // Now clear and start the server
  console.clear();

  try {
    // Start matchmaking WebSocket server
    startMatchmakingWebSocket(5555);
    Bun.serve({
      port: PORT,
      fetch: app.fetch,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    log(centerBlock(logo));
    await fatal(
      `Could not start the backend on ports ${PORT} and 5555. Is another backend already running?`,
      reason
    );
  }

  // Wait for Bun's startup message to print
  await sleep(100);
  await runInteractiveCLI();
};

// Erreurs inattendues : on les affiche au lieu de fermer la fenêtre d'un coup
process.on('uncaughtException', (error) => {
  log(`\x1b[31m✗ Unexpected error: ${error instanceof Error ? error.message : String(error)}\x1b[0m`);
});
process.on('unhandledRejection', (reason) => {
  log(`\x1b[31m✗ Unexpected error: ${reason instanceof Error ? reason.message : String(reason)}\x1b[0m`);
});

// Main execution
startServer();
