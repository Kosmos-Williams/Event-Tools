import fs from 'node:fs';

export class DriveScanner {
  static getAvailableDrives() {
    const drives = [];
    for (let code = 65; code <= 90; code += 1) {
      const drivePath = `${String.fromCharCode(code)}:\\`;
      try {
        if (fs.existsSync(drivePath)) {
          drives.push(drivePath);
        }
      } catch {
        // Ignore inaccessible drives
      }
    }
    return drives;
  }
}
