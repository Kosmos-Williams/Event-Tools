import fs from 'node:fs';
import path from 'node:path';

export function isAsciiPath(dirPath) {
  if (typeof dirPath !== 'string' || dirPath.trim().length === 0) {
    return false;
  }
  return /^[\x20-\x7E]+$/.test(dirPath.trim());
}

function findEntryCaseInsensitive(dirPath, targetName) {
  try {
    const lowerTarget = targetName.toLowerCase();
    const entries = fs.readdirSync(dirPath);
    const match = entries.find(name => name.toLowerCase() === lowerTarget);
    return match ? path.join(dirPath, match) : null;
  } catch {
    return null;
  }
}

export function inspectDirectory(dirPath) {
  const emptyResult = {
    path: dirPath || null,
    exists: false,
    isAscii: false,
    looksLikeGameDir: false,
    isInstalled: false,
    installedFile: null,
    hasMoonLoader: false,
    missingDeps: ['imgui', 'SAMP.Lua', 'encoding']
  };

  if (typeof dirPath !== 'string' || dirPath.trim().length === 0) {
    return emptyResult;
  }

  const resolved = path.resolve(dirPath.trim());
  const ascii = isAsciiPath(resolved);

  let exists = false;
  try {
    exists = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory();
  } catch {
    exists = false;
  }

  if (!exists) {
    return { ...emptyResult, path: resolved, isAscii: ascii };
  }

  let rootEntries = new Set();
  try {
    rootEntries = new Set(fs.readdirSync(resolved).map(name => name.toLowerCase()));
  } catch {
    // Keep empty set
  }

  const looksLikeGameDir =
    rootEntries.has('gta_sa.exe') ||
    rootEntries.has('arizona') ||
    rootEntries.has('moonloader');

  const hasMoonLoader = rootEntries.has('moonloader.asi');
  const moonloaderDir = findEntryCaseInsensitive(resolved, 'moonloader');

  let installedFile = null;
  if (moonloaderDir) {
    const etLuacFile = findEntryCaseInsensitive(moonloaderDir, 'eventtools.luac');
    const etLuaFile = findEntryCaseInsensitive(moonloaderDir, 'eventtools.lua');
    const legacyLuaFile = findEntryCaseInsensitive(moonloaderDir, 'eventhelper.lua');
    const legacyLuacFile = findEntryCaseInsensitive(moonloaderDir, 'eventhelper.luac');
    installedFile = etLuacFile || etLuaFile || legacyLuaFile || legacyLuacFile;
  }

  const missingDeps = [];
  const libDir = moonloaderDir ? findEntryCaseInsensitive(moonloaderDir, 'lib') : null;

  const hasImgui = Boolean(
    libDir &&
    (findEntryCaseInsensitive(libDir, 'imgui.lua') ||
      findEntryCaseInsensitive(libDir, 'MoonImGui.dll'))
  );
  if (!hasImgui) {
    missingDeps.push('imgui');
  }

  let hasSampEvents = false;
  if (libDir) {
    const sampDir = findEntryCaseInsensitive(libDir, 'samp');
    if (sampDir && findEntryCaseInsensitive(sampDir, 'events.lua')) {
      hasSampEvents = true;
    }
  }
  if (!hasSampEvents) {
    missingDeps.push('SAMP.Lua');
  }

  const hasEncoding = Boolean(libDir && findEntryCaseInsensitive(libDir, 'encoding.lua'));
  if (!hasEncoding) {
    missingDeps.push('encoding');
  }

  return {
    path: resolved,
    exists: true,
    isAscii: ascii,
    looksLikeGameDir,
    isInstalled: Boolean(installedFile),
    installedFile,
    hasMoonLoader,
    missingDeps
  };
}

export class DirectoryService {
  static async selectDirectoryDialog(parentWindow, defaultPath = null) {
    const { dialog } = await import('electron');
    const options = {
      title: 'Выберите корневую папку Arizona RP',
      properties: ['openDirectory']
    };

    if (defaultPath && fs.existsSync(defaultPath)) {
      options.defaultPath = defaultPath;
    }

    const result = await dialog.showOpenDialog(parentWindow, options);
    if (result.canceled || !result.filePaths?.length) {
      return { canceled: true, path: null, inspection: null };
    }

    const selectedPath = path.resolve(result.filePaths[0]);
    return {
      canceled: false,
      path: selectedPath,
      inspection: inspectDirectory(selectedPath)
    };
  }
}
