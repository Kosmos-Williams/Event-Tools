import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow } from 'electron';
import { APP_CONFIG, buildRoundedWindowShape } from '../../../build/app.config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

export class WindowService {
  constructor() {
    this.mainWindow = null;
  }

  refreshWindowFrame(redrawContent = false) {
    const win = this.mainWindow;
    if (!win || win.isDestroyed()) {
      return;
    }
    const { width, height, cornerRadius } = APP_CONFIG.window;
    if (typeof win.setShape === 'function') {
      win.setShape(buildRoundedWindowShape(width, height, cornerRadius));
    }
    if (typeof win.setBackgroundColor === 'function') {
      win.setBackgroundColor('#00000000');
    }
    if (redrawContent && !win.webContents.isDestroyed()) {
      win.webContents.invalidate();
    }
  }

  createMainWindow() {
    const preloadPath = path.join(PROJECT_ROOT, 'src', 'main', 'preload.cjs');
    const iconPath = path.join(PROJECT_ROOT, 'build', 'icons', 'icon.ico');
    const rendererHtml = path.join(PROJECT_ROOT, 'src', 'renderer', 'index.html');

    this.mainWindow = new BrowserWindow({
      ...APP_CONFIG.window,
      icon: iconPath,
      webPreferences: {
        ...APP_CONFIG.window.webPreferences,
        preload: preloadPath
      }
    });

    this.mainWindow.setMenuBarVisibility(false);
    this.refreshWindowFrame(false);

    this.mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.mainWindow.webContents.on('will-navigate', event => {
      event.preventDefault();
    });

    this.mainWindow.once('ready-to-show', () => {
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.refreshWindowFrame(false);
        this.mainWindow.show();
      }
    });

    this.mainWindow.on('show', () => this.refreshWindowFrame(false));
    this.mainWindow.on('restore', () => this.refreshWindowFrame(true));
    this.mainWindow.on('focus', () => this.refreshWindowFrame(false));

    this.mainWindow.on('closed', () => {
      this.mainWindow = null;
    });

    this.mainWindow.loadFile(rendererHtml);
    return this.mainWindow;
  }

  getMainWindow() {
    return this.mainWindow;
  }
}
