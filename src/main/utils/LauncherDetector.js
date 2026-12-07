import fs from 'node:fs';
import path from 'node:path';

export class LauncherDetector {
  static getDefaultConfigPath() {
    const appData = process.env.APPDATA;
    if (!appData) {
      return null;
    }
    return path.join(appData, 'arizona-launcher', 'settings.json');
  }

  static readArizonaLauncherSettings(configPath = LauncherDetector.getDefaultConfigPath()) {
    if (!configPath) {
      return null;
    }

    try {
      if (!fs.existsSync(configPath)) {
        return null;
      }
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      const gamePath = parsed?.arizona?.gamePath;
      if (typeof gamePath === 'string' && gamePath.trim().length > 0) {
        const resolved = path.resolve(gamePath.trim());
        if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
          return resolved;
        }
      }
    } catch {
      return null;
    }

    return null;
  }

  static detectLauncherDirectory(dir) {
    try {
      const launcherExe = path.join(dir, 'Arizona Games Launcher.exe');
      if (!fs.existsSync(launcherExe)) {
        return null;
      }

      const binArizona = path.join(dir, 'bin', 'arizona');
      if (fs.existsSync(binArizona) && fs.statSync(binArizona).isDirectory()) {
        return binArizona;
      }
    } catch {
      return null;
    }

    return null;
  }

  static getCommonArizonaPaths() {
    return [
      'C:\\Arizona Games Launcher\\bin\\arizona',
      'D:\\Arizona Games Launcher\\bin\\arizona',
      'C:\\Games\\Arizona Games Launcher\\bin\\arizona',
      'D:\\Games\\Arizona Games Launcher\\bin\\arizona',
      'E:\\Arizona Games Launcher\\bin\\arizona',
      'E:\\Games\\Arizona Games Launcher\\bin\\arizona'
    ];
  }
}
