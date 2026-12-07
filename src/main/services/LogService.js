import path from 'node:path';
import log from 'electron-log/main.js';
import { shell } from 'electron';

export class LogService {
  constructor(app) {
    this.app = app;
    this.logDir = path.join(this.app.getPath('userData'), 'logs');
  }

  initialize() {
    log.initialize();
    log.transports.file.level = 'info';
    log.transports.file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}';
    log.transports.file.resolvePathFn = () => path.join(this.logDir, 'main.log');
    log.transports.console.level = 'info';
    log.info('LogService initialized', { logDir: this.logDir });
    return log;
  }

  getLogDirectory() {
    return this.logDir;
  }

  async openLogsFolder() {
    const errorMessage = await shell.openPath(this.logDir);
    if (errorMessage) {
      throw new Error(`Не удалось открыть папку логов: ${errorMessage}`);
    }
  }
}
