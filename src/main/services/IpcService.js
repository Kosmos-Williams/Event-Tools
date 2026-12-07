import fs from 'node:fs';
import path from 'node:path';
import { ipcMain, shell } from 'electron';
import { DirectoryService, inspectDirectory } from './DirectoryService.js';
import { GameSearchService } from './GameSearchService.js';

export class IpcService {
  constructor({ app, windowService, settingsService, installerService, logService }) {
    this.app = app;
    this.windowService = windowService;
    this.settingsService = settingsService;
    this.installerService = installerService;
    this.logService = logService;
  }

  registerHandlers() {
    ipcMain.handle('app:init', async () => {
      const settings = this.settingsService.getSettings();
      const detected = GameSearchService.findArizonaDirectory(settings.lastDirectory);
      const inspection = detected.path ? inspectDirectory(detected.path) : null;

      return {
        settings,
        detectedDirectory: detected.path,
        detectionSource: detected.source,
        inspection
      };
    });

    ipcMain.handle('directory:select', async () => {
      const mainWindow = this.windowService.getMainWindow();
      const currentSaved = this.settingsService.getSettings().lastDirectory;
      const selection = await DirectoryService.selectDirectoryDialog(mainWindow, currentSaved);
      this.windowService.refreshWindowFrame(true);

      if (!selection.canceled && selection.path) {
        await this.settingsService.updateSettings({ lastDirectory: selection.path });
      }

      return selection;
    });

    ipcMain.handle('directory:inspect', (_event, dirPath) => {
      return inspectDirectory(dirPath);
    });

    ipcMain.handle('installer:install', async (_event, directory) => {
      const mainWindow = this.windowService.getMainWindow();
      const currentSettings = this.settingsService.getSettings();
      const result = await this.installerService.install({
        directory,
        lastSeenSeq: currentSettings.lastSeenSeq,
        onProgress: payload => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('install-progress', payload);
          }
        }
      });

      const patch = { lastDirectory: path.resolve(directory) };
      if (Number.isInteger(result.manifestSeq)) {
        patch.lastSeenSeq = result.manifestSeq;
      }
      await this.settingsService.updateSettings(patch);
      return result;
    });

    ipcMain.handle('settings:get', () => this.settingsService.getSettings());

    ipcMain.handle('settings:update', (_event, patch) => {
      return this.settingsService.updateSettings(patch);
    });

    ipcMain.handle('logs:open', async () => {
      await this.logService.openLogsFolder();
      return { ok: true };
    });

    ipcMain.handle('directory:open', async (_event, directory) => {
      if (typeof directory !== 'string' || directory.trim().length === 0) {
        throw new Error('Директория не указана');
      }
      const resolved = path.resolve(directory);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        throw new Error('Указанный путь не является папкой');
      }
      const moonloaderDir = path.join(resolved, 'moonloader');
      const targetToOpen =
        fs.existsSync(moonloaderDir) && fs.statSync(moonloaderDir).isDirectory()
          ? moonloaderDir
          : resolved;
      if (!fs.statSync(targetToOpen).isDirectory()) {
        throw new Error('Указанный путь не является папкой');
      }
      const err = await shell.openPath(targetToOpen);
      if (err) {
        throw new Error(`Не удалось открыть папку: ${err}`);
      }
      return { ok: true };
    });

    ipcMain.on('window:minimize', () => {
      const win = this.windowService.getMainWindow();
      if (win && !win.isDestroyed()) {
        win.minimize();
      }
    });

    ipcMain.on('window:close', () => {
      const win = this.windowService.getMainWindow();
      if (win && !win.isDestroyed()) {
        win.close();
      }
    });
  }
}
