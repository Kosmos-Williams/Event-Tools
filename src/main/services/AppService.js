import log from 'electron-log/main.js';
import { InstallerService } from './InstallerService.js';
import { IpcService } from './IpcService.js';
import { LogService } from './LogService.js';
import { SettingsService } from './SettingsService.js';
import { SingleInstanceService } from './SingleInstanceService.js';
import { WindowService } from './WindowService.js';

export class AppService {
  constructor(app) {
    this.app = app;
    this.logService = new LogService(app);
    this.singleInstanceService = new SingleInstanceService(app);
    this.settingsService = new SettingsService(app);
    this.windowService = new WindowService();
    this.installerService = new InstallerService();
    this.ipcService = new IpcService({
      app: this.app,
      windowService: this.windowService,
      settingsService: this.settingsService,
      installerService: this.installerService,
      logService: this.logService
    });
  }

  async start() {
    this.logService.initialize();

    process.on('uncaughtException', error => {
      log.error('Uncaught exception:', error);
    });
    process.on('unhandledRejection', reason => {
      log.error('Unhandled rejection:', reason);
    });

    const lockAcquired = this.singleInstanceService.requestLock(() =>
      this.windowService.getMainWindow()
    );
    if (!lockAcquired) {
      log.info('Second instance detected, exiting');
      this.app.quit();
      return;
    }

    await this.app.whenReady();
    await this.settingsService.load();
    this.ipcService.registerHandlers();
    this.windowService.createMainWindow();

    this.app.on('activate', () => {
      if (!this.windowService.getMainWindow()) {
        this.windowService.createMainWindow();
      }
    });

    this.app.on('window-all-closed', () => {
      this.app.quit();
    });
  }
}
