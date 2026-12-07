import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_CONFIG } from '../../../build/app.config.js';
import { inspectDirectory, isAsciiPath } from './DirectoryService.js';

let cachedLogger = null;
async function getLogger() {
  if (!cachedLogger && process.versions.electron) {
    const mod = await import('electron-log/main.js');
    cachedLogger = mod.default;
  }
  return cachedLogger;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

class IntegrityError extends Error {
  constructor(message) {
    super(message);
    this.name = 'IntegrityError';
    this.isIntegrityError = true;
  }
}

export function isPermissionError(error) {
  return error?.code === 'EACCES' || error?.code === 'EPERM' || error?.code === 'EROFS';
}

export function formatInstallError(error, fallbackDir = '') {
  if (isPermissionError(error)) {
    const displayPath = error?.path ? path.dirname(error.path) : fallbackDir;
    const targetText = displayPath ? `папку "${displayPath}"` : 'выбранную папку';
    return new Error(
      `Нет прав на запись в ${targetText}.\nЗапустите установщик от имени администратора (ПКМ по файлу → «Запуск от имени администратора»).`
    );
  }
  if (error?.code === 'EBUSY') {
    const fileText = error?.path ? ` ("${error.path}")` : '';
    return new Error(
      `Файл занят другим процессом${fileText}.\nЗакройте игру и лаунчер Arizona RP или запустите установщик от имени администратора.`
    );
  }
  return error;
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function findEntryCaseInsensitiveSync(dirPath, targetName) {
  if (!fs.existsSync(dirPath)) {
    return null;
  }
  const lower = targetName.toLowerCase();
  const match = fs.readdirSync(dirPath).find(name => name.toLowerCase() === lower);
  return match ? path.join(dirPath, match) : null;
}

function findRelativePathCaseInsensitiveSync(baseDir, parts) {
  let cur = baseDir;
  for (const part of parts) {
    const next = findEntryCaseInsensitiveSync(cur, part);
    if (!next) {
      return null;
    }
    cur = next;
  }
  return cur;
}

function parseSafeConfigRelPath(relPath) {
  if (typeof relPath !== 'string' || relPath.trim().length === 0) {
    throw new IntegrityError('Пустой путь конфигурации в манифесте');
  }
  const normalized = relPath.trim().replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.includes(':') || normalized.includes('\0')) {
    throw new IntegrityError(`Недопустимый путь конфигурации: ${relPath}`);
  }
  const parts = normalized.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || !/^[a-zA-Z0-9._-]+$/.test(p))) {
    throw new IntegrityError(`Небезопасный путь конфигурации: ${relPath}`);
  }
  return { relPosix: parts.join('/'), parts };
}

export function isRemoteManifestConfigured(manifestUrl) {
  if (typeof manifestUrl !== 'string') {
    return false;
  }
  const trimmed = manifestUrl.trim();
  return /^https:\/\//i.test(trimmed) && !trimmed.includes('YOUR-R2-DOMAIN');
}

async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      method: 'GET',
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      signal: controller.signal
    });
  } catch (err) {
    const reason = err?.name === 'AbortError' ? 'таймаут ожидания' : (err?.message || 'ошибка сети');
    throw new Error(`Нет подключения к серверу обновлений (${reason}). Проверьте интернет.`);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchVerifiedBuffer({
  fetchImpl,
  url,
  expectedSha,
  expectedSize = 0,
  expectedOrigin = null,
  minSize = 0,
  label = 'файла',
  timeoutMs = 30000
}) {
  const cleanUrl = typeof url === 'string' ? url.trim() : '';
  const cleanSha = typeof expectedSha === 'string' ? expectedSha.trim().toLowerCase() : '';
  if (!/^https:\/\//i.test(cleanUrl)) {
    throw new Error(`Указана некорректная HTTPS ссылка для ${label}`);
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(cleanUrl);
  } catch {
    throw new Error(`Указан некорректный URL для ${label}`);
  }
  if (expectedOrigin && parsedUrl.origin !== expectedOrigin) {
    throw new IntegrityError(`Запрещённый домен для ${label}: ${parsedUrl.origin}`);
  }
  if (!/^[a-f0-9]{64}$/.test(cleanSha)) {
    throw new IntegrityError(`Отсутствует корректная контрольная сумма SHA-256 для ${label}`);
  }

  const sep = cleanUrl.includes('?') ? '&' : '?';
  const res = await fetchWithTimeout(fetchImpl, `${cleanUrl}${sep}t=${Date.now()}`, timeoutMs);
  if (!res?.ok) {
    throw new Error(`Не удалось скачать ${label}: HTTP ${res?.status ?? 'error'}`);
  }
  if (expectedOrigin && typeof res.url === 'string' && res.url.length > 0) {
    let finalOrigin = '';
    try {
      finalOrigin = new URL(res.url).origin;
    } catch {
      throw new IntegrityError(`Некорректный адрес перенаправления для ${label}`);
    }
    if (finalOrigin !== expectedOrigin) {
      throw new IntegrityError(`Недопустимое перенаправление на домен ${finalOrigin}`);
    }
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (minSize > 0 && buffer.length < minSize) {
    throw new IntegrityError(`Скачанный ${label} повреждён (размер ${buffer.length} байт)`);
  }
  const expSizeNum = Number.isFinite(Number(expectedSize)) ? Number(expectedSize) : 0;
  if (expSizeNum > 0 && buffer.length !== expSizeNum) {
    throw new IntegrityError(
      `Размер ${label} (${buffer.length}) не совпадает с манифестом (${expSizeNum})`
    );
  }

  const actualSha = sha256(buffer).toLowerCase();
  if (actualSha !== cleanSha) {
    throw new IntegrityError(`Контрольная сумма SHA-256 ${label} не совпадает`);
  }

  return { buffer, sha256: actualSha };
}

export function compareVersions(a, b) {
  const parseVer = raw => {
    const s = String(raw ?? '').trim().toLowerCase();
    const mTag = /[a-z]/.exec(s);
    const coreStr = mTag ? s.slice(0, mTag.index) : s;
    const preStr = mTag ? s.slice(mTag.index) : '';
    const core = (coreStr.match(/\d+/g) || []).map(x => Number.parseInt(x, 10) || 0);
    if (core.length === 0) core.push(0);
    let stage = 4;
    let preNum = 0;
    if (preStr) {
      if (preStr.includes('alpha') || /^a[\d\s\-_.]*$/.test(preStr)) stage = 1;
      else if (preStr.includes('beta') || /^b[\d\s\-_.]*$/.test(preStr)) stage = 2;
      else if (preStr.includes('rc')) stage = 3;
      else stage = 2;
      const mPre = /(\d+)/.exec(preStr);
      preNum = mPre ? Number.parseInt(mPre[1], 10) || 0 : 0;
    }
    return { core, stage, preNum };
  };
  const va = parseVer(a);
  const vb = parseVer(b);
  const n = Math.max(va.core.length, vb.core.length);
  for (let i = 0; i < n; i += 1) {
    const na = va.core[i] ?? 0;
    const nb = vb.core[i] ?? 0;
    if (na !== nb) return na > nb ? 1 : -1;
  }
  if (va.stage !== vb.stage) return va.stage > vb.stage ? 1 : -1;
  if (va.preNum !== vb.preNum) return va.preNum > vb.preNum ? 1 : -1;
  return 0;
}

export function buildCanonicalManifestPayload(manifest) {
  const cfgs = Array.isArray(manifest?.configs) ? manifest.configs : [];
  const expSize = Number.isFinite(Number(manifest?.size)) ? Math.floor(Number(manifest.size)) : 0;
  const lines = [
    'EVENTTOOLS_MANIFEST_V1',
    `version=${String(manifest?.version ?? '')}`,
    `date=${String(manifest?.date ?? '')}`,
    `url=${String(manifest?.url ?? '')}`,
    `sha256=${String(manifest?.sha256 ?? '').toLowerCase()}`,
    `size=${expSize}`,
    `configs=${cfgs.length}`
  ];
  for (const c of cfgs) {
    const cSize = Number.isFinite(Number(c?.size)) ? Math.floor(Number(c.size)) : 0;
    lines.push(
      `${String(c?.path ?? '')}|${String(c?.sha256 ?? '').toLowerCase()}|${cSize}|${String(c?.url ?? '')}`
    );
  }
  return lines.join('\n');
}

export function buildCanonicalManifestPayloadV2(manifest) {
  const cfgs = Array.isArray(manifest?.configs) ? manifest.configs : [];
  const rels = Array.isArray(manifest?.releases) ? manifest.releases : [];
  const seq = Number.isFinite(Number(manifest?.seq)) ? Math.floor(Number(manifest.seq)) : 0;
  const issuedAt = Number.isFinite(Number(manifest?.issued_at)) ? Math.floor(Number(manifest.issued_at)) : 0;
  const expSize = Number.isFinite(Number(manifest?.size)) ? Math.floor(Number(manifest.size)) : 0;
  const lines = [
    'EVENTTOOLS_MANIFEST_V2',
    `platform=${String(manifest?.platform ?? '')}`,
    `seq=${seq}`,
    `version=${String(manifest?.version ?? '')}`,
    `min_version=${String(manifest?.min_version ?? '')}`,
    `date=${String(manifest?.date ?? '')}`,
    `issued_at=${issuedAt}`,
    `url=${String(manifest?.url ?? '')}`,
    `sha256=${String(manifest?.sha256 ?? '').toLowerCase()}`,
    `size=${expSize}`,
    `configs=${cfgs.length}`
  ];
  for (const c of cfgs) {
    const cSize = Number.isFinite(Number(c?.size)) ? Math.floor(Number(c.size)) : 0;
    lines.push(
      `${String(c?.path ?? '')}|${String(c?.sha256 ?? '').toLowerCase()}|${cSize}|${String(c?.url ?? '')}`
    );
  }
  lines.push(`releases=${rels.length}`);
  for (const r of rels) {
    const notes = Array.isArray(r?.notes) ? r.notes : [];
    const notesHash = sha256(Buffer.from(notes.map(x => String(x ?? '')).join('\n'), 'utf8')).toLowerCase();
    lines.push(`${String(r?.version ?? '')}|${String(r?.date ?? '')}|${notesHash}`);
  }
  return lines.join('\n');
}

export function verifyManifestSignature(
  manifest,
  publicKeyHex = APP_CONFIG.payload.releasePublicKeyHex,
  {
    expectedPlatform = APP_CONFIG.payload.expectedPlatform ?? 'pc',
    minVersion = APP_CONFIG.payload.minVersion ?? '1.0.6.1',
    minSeq = APP_CONFIG.payload.minSeq ?? 13
  } = {}
) {
  const cleanPub = typeof publicKeyHex === 'string' ? publicKeyHex.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{128}$/.test(cleanPub)) {
    throw new IntegrityError('Отсутствует или некорректен встроенный публичный ключ');
  }
  if (!manifest || typeof manifest !== 'object') {
    throw new IntegrityError('Некорректный формат манифеста');
  }
  if (expectedPlatform && String(manifest?.platform ?? '') !== expectedPlatform) {
    throw new IntegrityError('Манифест предназначен для другой платформы');
  }
  const sigHex = typeof manifest?.signature_v2 === 'string' ? manifest.signature_v2.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{128}$/.test(sigHex)) {
    throw new IntegrityError('Отсутствует цифровая подпись V2 манифеста');
  }

  const p256SpkiPrefix = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d03010703420004', 'hex');
  const spkiDer = Buffer.concat([p256SpkiPrefix, Buffer.from(cleanPub, 'hex')]);
  const keyObj = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
  const payload = Buffer.from(buildCanonicalManifestPayloadV2(manifest), 'utf8');
  const sigBuf = Buffer.from(sigHex, 'hex');
  const valid = crypto.verify('sha256', payload, { key: keyObj, dsaEncoding: 'ieee-p1363' }, sigBuf);
  if (!valid) {
    throw new IntegrityError('Неверная цифровая подпись манифеста — обновление отклонено');
  }

  const seqNum = Number(manifest?.seq);
  if (!Number.isInteger(seqNum) || seqNum < minSeq) {
    throw new IntegrityError(`Устаревший номер релиза seq=${String(manifest?.seq ?? '')} (защита от отката)`);
  }
  if (minVersion && compareVersions(manifest?.version, minVersion) < 0) {
    throw new IntegrityError(`Отклонено: устаревшая версия ${String(manifest?.version ?? '')} (защита от отката)`);
  }
}

export async function fetchRemoteScript({
  manifestUrl,
  fetchImpl = globalThis.fetch,
  publicKeyHex = APP_CONFIG.payload.releasePublicKeyHex,
  expectedPlatform = APP_CONFIG.payload.expectedPlatform ?? 'pc',
  minVersion = APP_CONFIG.payload.minVersion ?? '1.0.6.1',
  minSeq = APP_CONFIG.payload.minSeq ?? 13,
  onProgress = null
}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('HTTP клиент недоступен');
  }

  const expectedOrigin = new URL(manifestUrl).origin;
  const sep = manifestUrl.includes('?') ? '&' : '?';
  const manifestRes = await fetchWithTimeout(fetchImpl, `${manifestUrl}${sep}t=${Date.now()}`, 12000);
  if (!manifestRes?.ok) {
    throw new Error(`Сервер обновлений вернул HTTP ${manifestRes?.status ?? 'error'}`);
  }
  if (typeof manifestRes.url === 'string' && manifestRes.url.length > 0) {
    let finalOrigin = '';
    try {
      finalOrigin = new URL(manifestRes.url).origin;
    } catch {
      throw new IntegrityError('Некорректный адрес перенаправления манифеста');
    }
    if (finalOrigin !== expectedOrigin) {
      throw new IntegrityError(`Недопустимое перенаправление манифеста на ${finalOrigin}`);
    }
  }

  const manifest = await manifestRes.json();
  verifyManifestSignature(manifest, publicKeyHex, { expectedPlatform, minVersion, minSeq });

  if (typeof onProgress === 'function') {
    await onProgress({ progress: 25, stage: 'Загрузка актуального скрипта...' });
  }

  const verified = await fetchVerifiedBuffer({
    fetchImpl,
    url: manifest?.url,
    expectedSha: manifest?.sha256,
    expectedSize: manifest?.size,
    expectedOrigin,
    minSize: 50000,
    label: 'скрипта',
    timeoutMs: 30000
  });

  return {
    buffer: verified.buffer,
    sha256: verified.sha256,
    source: 'remote',
    expectedOrigin,
    manifestSeq: Number(manifest?.seq),
    configs: Array.isArray(manifest?.configs) ? manifest.configs : null
  };
}

export class InstallerService {
  constructor() {
    this.isInstalling = false;
  }

  resolvePayloadPath(customPayloadPath = null) {
    const candidates = [];
    if (customPayloadPath) {
      candidates.push(path.resolve(customPayloadPath));
    }
    if (process.resourcesPath) {
      candidates.push(path.join(process.resourcesPath, 'payload', APP_CONFIG.payload.fileName));
    }
    candidates.push(path.join(PROJECT_ROOT, 'payload', APP_CONFIG.payload.fileName));

    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }

    throw new Error(`Файл скрипта ${APP_CONFIG.payload.fileName} не найден в ресурсах установщика`);
  }

  resolvePayloadDataDir(customDataDir = null) {
    const candidates = [];
    if (customDataDir) {
      candidates.push(path.resolve(customDataDir));
    }
    if (process.resourcesPath) {
      candidates.push(path.join(process.resourcesPath, 'payload', APP_CONFIG.payload.dataDirName));
    }
    candidates.push(path.join(PROJECT_ROOT, 'payload', APP_CONFIG.payload.dataDirName));

    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        return candidate;
      }
    }
    return null;
  }

  collectBundledConfigPlan(dataDir, customDataDir = null) {
    const payloadDataDir = this.resolvePayloadDataDir(customDataDir);
    if (!payloadDataDir) {
      return [];
    }

    const plan = [];
    const walk = (curDir, relParts) => {
      const entries = fs.readdirSync(curDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const nextParts = [...relParts, entry.name];
        const fullPath = path.join(curDir, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath, nextParts);
        } else if (entry.isFile()) {
          if (!findRelativePathCaseInsensitiveSync(dataDir, nextParts)) {
            plan.push({
              parsed: parseSafeConfigRelPath(nextParts.join('/')),
              buffer: fs.readFileSync(fullPath)
            });
          }
        }
      }
    };
    walk(payloadDataDir, []);
    return plan;
  }

  async collectRemoteConfigPlan(remoteConfigs, dataDir, fetchImpl, expectedOrigin = null) {
    const plan = [];
    for (const entry of remoteConfigs) {
      const parsed = parseSafeConfigRelPath(entry?.path);
      if (findRelativePathCaseInsensitiveSync(dataDir, parsed.parts)) {
        continue;
      }
      const verified = await fetchVerifiedBuffer({
        fetchImpl,
        url: entry?.url,
        expectedSha: entry?.sha256,
        expectedSize: entry?.size,
        expectedOrigin,
        label: `конфига ${parsed.relPosix}`,
        timeoutMs: 15000
      });
      plan.push({ parsed, buffer: verified.buffer });
    }
    return plan;
  }

  async emitProgress(onProgress, progress, stage) {
    if (typeof onProgress === 'function') {
      await onProgress({ progress, stage });
    }
  }

  async ensureWritableDirectory(dirPath) {
    const probeFile = path.join(dirPath, `.et_write_check_${process.pid}_${Date.now()}.tmp`);
    try {
      await fsp.writeFile(probeFile, 'ok', 'utf8');
    } catch (error) {
      if (isPermissionError(error) || error?.code === 'EBUSY') {
        throw formatInstallError(error, dirPath);
      }
      throw new Error(`Нет прав на запись в папку "${dirPath}": ${error.message}`);
    } finally {
      await fsp.rm(probeFile, { force: true }).catch(() => {});
    }
  }

  async install({
    directory,
    payloadPath = null,
    configsPayloadDir = null,
    manifestUrl = APP_CONFIG.payload.manifestUrl,
    publicKeyHex = APP_CONFIG.payload.releasePublicKeyHex,
    expectedPlatform = APP_CONFIG.payload.expectedPlatform ?? 'pc',
    minVersion = APP_CONFIG.payload.minVersion ?? '1.0.6.1',
    minSeq = APP_CONFIG.payload.minSeq ?? 13,
    lastSeenSeq = 0,
    fetchImpl = globalThis.fetch,
    onProgress = null
  }) {
    if (this.isInstalling) {
      throw new Error('Установка уже выполняется');
    }

    this.isInstalling = true;
    let targetRoot = '';
    let tempTargetPath = null;

    try {
      if (typeof directory !== 'string' || directory.trim().length === 0) {
        throw new Error('Не выбрана директория для установки');
      }

      targetRoot = path.resolve(directory.trim());
      await this.emitProgress(onProgress, 10, 'Проверка директории...');

      if (!fs.existsSync(targetRoot) || !fs.statSync(targetRoot).isDirectory()) {
        throw new Error(`Указанная папка не существует: ${targetRoot}`);
      }

      if (!isAsciiPath(targetRoot)) {
        throw new Error(
          'Путь к игре содержит кириллицу или недопустимые символы. Укажите путь, состоящий только из латинских букв и цифр.'
        );
      }

      await this.ensureWritableDirectory(targetRoot);

      const moonloaderDir =
        findEntryCaseInsensitiveSync(targetRoot, 'moonloader') ||
        path.join(targetRoot, 'moonloader');
      if (fs.existsSync(moonloaderDir) && fs.statSync(moonloaderDir).isDirectory()) {
        await this.ensureWritableDirectory(moonloaderDir);
      }
      const dataDir =
        findEntryCaseInsensitiveSync(moonloaderDir, APP_CONFIG.payload.dataDirName) ||
        path.join(moonloaderDir, APP_CONFIG.payload.dataDirName);
      const backupsDir = path.join(dataDir, 'backups');

      let sourceBuffer = null;
      let sourceHash = '';
      let payloadSource = 'remote';
      let configPlan = [];
      let configSource = 'none';
      let manifestSeq = null;

      if (payloadPath) {
        const resolvedPayload = this.resolvePayloadPath(payloadPath);
        sourceBuffer = await fsp.readFile(resolvedPayload);
        sourceHash = sha256(sourceBuffer);
        payloadSource = 'local';
        if (configsPayloadDir) {
          configPlan = this.collectBundledConfigPlan(dataDir, configsPayloadDir);
          configSource = configPlan.length > 0 ? 'local' : 'none';
        }
      } else {
        if (!isRemoteManifestConfigured(manifestUrl)) {
          throw new Error('Сервер обновлений не настроен');
        }
        const effectiveMinSeq = Math.max(
          Number(minSeq) || 0,
          Number.isInteger(lastSeenSeq) && lastSeenSeq > 0 ? lastSeenSeq : 0
        );
        await this.emitProgress(onProgress, 18, 'Подключение к серверу Event Tools...');
        const remote = await fetchRemoteScript({
          manifestUrl,
          fetchImpl,
          publicKeyHex,
          expectedPlatform,
          minVersion,
          minSeq: effectiveMinSeq,
          onProgress
        });
        sourceBuffer = remote.buffer;
        sourceHash = remote.sha256;
        manifestSeq = Number.isInteger(remote.manifestSeq) ? remote.manifestSeq : null;
        if (Array.isArray(remote.configs) && remote.configs.length > 0) {
          await this.emitProgress(onProgress, 32, 'Загрузка конфигов EventTools...');
          configPlan = await this.collectRemoteConfigPlan(remote.configs, dataDir, fetchImpl, remote.expectedOrigin);
          configSource = 'remote';
        }
      }

      await this.emitProgress(onProgress, 40, 'Подготовка папки MoonLoader...');

      await fsp.mkdir(moonloaderDir, { recursive: true });
      await fsp.mkdir(dataDir, { recursive: true });

      await this.emitProgress(onProgress, 60, 'Проверка установленных файлов...');

      const existingEtLuac = findEntryCaseInsensitiveSync(moonloaderDir, 'eventtools.luac');
      const existingEtLua = findEntryCaseInsensitiveSync(moonloaderDir, 'eventtools.lua');
      const existingLegacyLua = findEntryCaseInsensitiveSync(moonloaderDir, 'eventhelper.lua');
      const existingLegacyLuac = findEntryCaseInsensitiveSync(moonloaderDir, 'eventhelper.luac');

      const targetLuaPath = existingEtLuac || path.join(moonloaderDir, APP_CONFIG.payload.fileName);
      let action = 'installed';

      const backupAndRemove = async (filePath, bakName) => {
        if (!filePath) return;
        action = 'updated';
        await fsp.mkdir(backupsDir, { recursive: true });
        const bakPath = path.join(backupsDir, bakName);
        await fsp.rm(bakPath, { force: true }).catch(() => {});
        await fsp.rename(filePath, bakPath);
      };

      let existingBackupPath = null;
      if (existingEtLuac) {
        action = 'updated';
        await fsp.mkdir(backupsDir, { recursive: true });
        existingBackupPath = path.join(backupsDir, 'eventtools.luac.bak');
        await fsp.copyFile(existingEtLuac, existingBackupPath);
      }
      await backupAndRemove(existingEtLua, 'eventtools.lua.bak');
      await backupAndRemove(existingLegacyLua, 'eventhelper.lua.bak');
      await backupAndRemove(existingLegacyLuac, 'eventhelper.luac.bak');

      await this.emitProgress(onProgress, 80, 'Копирование Event Tools...');

      tempTargetPath = `${targetLuaPath}.tmp`;
      await fsp.writeFile(tempTargetPath, sourceBuffer);
      try {
        await fsp.rename(tempTargetPath, targetLuaPath);
      } catch (renameErr) {
        if (renameErr?.code !== 'EPERM' && renameErr?.code !== 'EEXIST') {
          throw renameErr;
        }
        await fsp.copyFile(tempTargetPath, targetLuaPath);
        await fsp.rm(tempTargetPath, { force: true }).catch(() => {});
      }
      tempTargetPath = null;

      await this.emitProgress(onProgress, 100, 'Проверка целостности...');

      const writtenBuffer = await fsp.readFile(targetLuaPath);
      const writtenHash = sha256(writtenBuffer);
      if (writtenBuffer.length !== sourceBuffer.length || writtenHash !== sourceHash) {
        if (existingBackupPath && fs.existsSync(existingBackupPath)) {
          await fsp.copyFile(existingBackupPath, targetLuaPath).catch(() => {});
        }
        throw new Error('Ошибка проверки целостности установленного скрипта');
      }

      let configsInstalled = 0;
      let settingsInstalled = false;
      for (const item of configPlan) {
        const destPath = path.join(dataDir, ...item.parsed.parts);
        await fsp.mkdir(path.dirname(destPath), { recursive: true });
        await fsp.writeFile(destPath, item.buffer);
        configsInstalled += 1;
        if (item.parsed.relPosix.toLowerCase() === 'settings.json') {
          settingsInstalled = true;
        }
      }

      const inspection = inspectDirectory(targetRoot);
      const log = await getLogger();
      log?.info('Event Tools installation completed', {
        action,
        payloadSource,
        configSource,
        configsInstalled,
        settingsInstalled,
        targetLuaPath,
        bytes: writtenBuffer.length,
        sha256: writtenHash,
        hasMoonLoader: inspection.hasMoonLoader,
        missingDeps: inspection.missingDeps
      });

      return {
        success: true,
        action,
        payloadSource,
        configSource,
        configsInstalled,
        settingsInstalled,
        manifestSeq,
        targetPath: targetLuaPath,
        moonloaderDir,
        bytes: writtenBuffer.length,
        sha256: writtenHash,
        hasMoonLoader: inspection.hasMoonLoader,
        missingDeps: inspection.missingDeps
      };
    } catch (error) {
      const log = await getLogger();
      log?.error('Event Tools installation failed:', error);
      throw formatInstallError(error, targetRoot);
    } finally {
      if (tempTargetPath) {
        await fsp.rm(tempTargetPath, { force: true }).catch(() => {});
      }
      this.isInstalling = false;
    }
  }
}
