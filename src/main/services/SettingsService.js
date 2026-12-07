import fs from 'node:fs/promises';
import path from 'node:path';
import log from 'electron-log/main.js';

const DEFAULT_SETTINGS = {
  soundEnabled: true,
  lastDirectory: null,
  lastSeenSeq: 0
};

export class SettingsService {
  constructor(app) {
    this.settingsPath = path.join(app.getPath('userData'), 'settings.json');
    this.settings = { ...DEFAULT_SETTINGS };
  }

  async load() {
    try {
      const raw = await fs.readFile(this.settingsPath, 'utf8');
      const parsed = JSON.parse(raw);
      this.settings = {
        soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
        lastDirectory: typeof parsed.lastDirectory === 'string' && parsed.lastDirectory.length > 0
          ? parsed.lastDirectory
          : null,
        lastSeenSeq: Number.isInteger(parsed.lastSeenSeq) && parsed.lastSeenSeq >= 0
          ? parsed.lastSeenSeq
          : DEFAULT_SETTINGS.lastSeenSeq
      };
    } catch (error) {
      if (error.code !== 'ENOENT') {
        log.warn('Failed to load settings, using defaults:', error.message);
      }
      this.settings = { ...DEFAULT_SETTINGS };
    }
    return this.getSettings();
  }

  getSettings() {
    return { ...this.settings };
  }

  async updateSettings(patch = {}) {
    const next = { ...this.settings };
    if (typeof patch.soundEnabled === 'boolean') {
      next.soundEnabled = patch.soundEnabled;
    }
    if (patch.lastDirectory === null || typeof patch.lastDirectory === 'string') {
      next.lastDirectory = patch.lastDirectory || null;
    }
    if (Number.isInteger(patch.lastSeenSeq) && patch.lastSeenSeq > next.lastSeenSeq) {
      next.lastSeenSeq = patch.lastSeenSeq;
    }

    this.settings = next;
    await this.saveAtomic(next);
    return this.getSettings();
  }

  async saveAtomic(data) {
    const dir = path.dirname(this.settingsPath);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${this.settingsPath}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmpPath, this.settingsPath);
  }
}
