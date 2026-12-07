import fs from 'node:fs';
import path from 'node:path';
import log from 'electron-log/main.js';
import { APP_CONFIG } from '../../../build/app.config.js';
import { DriveScanner } from '../utils/DriveScanner.js';
import { LauncherDetector } from '../utils/LauncherDetector.js';

const SKIPPED_DIRS = new Set([
  'windows',
  'programdata',
  '$recycle.bin',
  'system volume information',
  'node_modules',
  '.git',
  'appdata',
  'recovery',
  'perflogs'
]);

export class GameSearchService {
  static looksLikeGameDirectory(dirPath) {
    if (!dirPath) {
      return false;
    }

    try {
      if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
        return false;
      }
      const entries = new Set(fs.readdirSync(dirPath).map(name => name.toLowerCase()));
      return entries.has('gta_sa.exe') || entries.has('moonloader') || entries.has('arizona');
    } catch {
      return false;
    }
  }

  static searchRecursive(dir, depth, maxDepth) {
    if (depth > maxDepth) {
      return null;
    }

    const detected = LauncherDetector.detectLauncherDirectory(dir);
    if (detected) {
      return detected;
    }

    if (depth === maxDepth) {
      return null;
    }

    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const lower = entry.name.toLowerCase();
      if (SKIPPED_DIRS.has(lower) || lower.startsWith('.')) {
        continue;
      }

      const found = GameSearchService.searchRecursive(
        path.join(dir, entry.name),
        depth + 1,
        maxDepth
      );
      if (found) {
        return found;
      }
    }

    return null;
  }

  static findArizonaDirectory(savedDir = null) {
    if (savedDir && GameSearchService.looksLikeGameDirectory(savedDir)) {
      log.info('Arizona directory resolved from saved settings:', savedDir);
      return { path: path.resolve(savedDir), source: 'saved' };
    }

    const fromLauncherConfig = LauncherDetector.readArizonaLauncherSettings();
    if (fromLauncherConfig) {
      log.info('Arizona directory resolved from arizona-launcher config:', fromLauncherConfig);
      return { path: fromLauncherConfig, source: 'launcher-config' };
    }

    for (const candidate of LauncherDetector.getCommonArizonaPaths()) {
      if (GameSearchService.looksLikeGameDirectory(candidate)) {
        log.info('Arizona directory resolved from common path:', candidate);
        return { path: candidate, source: 'common' };
      }
    }

    const drives = DriveScanner.getAvailableDrives();
    const maxDepth = APP_CONFIG.gameSearch.maxDepth;
    for (const drive of drives) {
      const found = GameSearchService.searchRecursive(drive, 0, maxDepth);
      if (found) {
        log.info('Arizona directory resolved via drive scan:', found);
        return { path: found, source: 'scan' };
      }
    }

    log.info('Arizona directory not found automatically');
    return { path: null, source: null };
  }
}
