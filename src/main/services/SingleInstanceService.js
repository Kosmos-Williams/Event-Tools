export class SingleInstanceService {
  constructor(app) {
    this.app = app;
  }

  requestLock(getMainWindow) {
    const gotLock = this.app.requestSingleInstanceLock();
    if (!gotLock) {
      return false;
    }

    this.app.on('second-instance', () => {
      const win = getMainWindow();
      if (!win || win.isDestroyed()) {
        return;
      }
      if (win.isMinimized()) {
        win.restore();
      }
      win.focus();
    });

    return true;
  }
}
