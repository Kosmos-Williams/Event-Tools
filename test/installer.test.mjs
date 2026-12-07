import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { APP_CONFIG, buildRoundedWindowShape } from '../build/app.config.js';
import { inspectDirectory, isAsciiPath } from '../src/main/services/DirectoryService.js';
import {
  buildCanonicalManifestPayload,
  buildCanonicalManifestPayloadV2,
  formatInstallError,
  InstallerService,
  isPermissionError,
  isRemoteManifestConfigured
} from '../src/main/services/InstallerService.js';
import { LauncherDetector } from '../src/main/utils/LauncherDetector.js';
import { SettingsService } from '../src/main/services/SettingsService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PAYLOAD_PATH = path.resolve(__dirname, '..', 'payload', 'eventtools.luac');
const DEFAULT_CONFIGS_DIR = path.resolve(__dirname, '..', 'payload', 'EventTools');

async function resolvePayloadFixtures(t) {
  if (fs.existsSync(DEFAULT_PAYLOAD_PATH) && fs.existsSync(DEFAULT_CONFIGS_DIR)) {
    return {
      payloadPath: DEFAULT_PAYLOAD_PATH,
      configsDir: DEFAULT_CONFIGS_DIR,
      minConfigs: 23,
      useMockSettings: false
    };
  }
  const fxDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_fx_'));
  t.after(async () => fsp.rm(fxDir, { recursive: true, force: true }));
  const payloadPath = path.join(fxDir, 'eventtools.luac');
  const configsDir = path.join(fxDir, 'EventTools');
  const realConfigsDir = path.resolve(__dirname, '..', 'scripts', 'EventTools');
  await fsp.mkdir(path.join(configsDir, 'events'), { recursive: true });
  await fsp.writeFile(payloadPath, Buffer.from(`\x1bLJ\x02-- mock luac\n${'x'.repeat(60000)}\n`, 'latin1'));
  if (fs.existsSync(realConfigsDir)) {
    await fsp.cp(realConfigsDir, configsDir, { recursive: true });
    return { payloadPath, configsDir, minConfigs: 23, useMockSettings: false };
  }
  await fsp.writeFile(
    path.join(configsDir, 'settings.json'),
    JSON.stringify(
      {
        upload: { bothostAutoSend: false, screensDir: '', autoShotEnabled: false },
        ui: { particles: { icon: 'DICE_D20' }, customColor: [1, 0.388, 0] }
      },
      null,
      2
    ),
    'utf8'
  );
  await fsp.writeFile(path.join(configsDir, 'teleports.json'), '{}', 'utf8');
  await fsp.writeFile(path.join(configsDir, 'events', '01_bitva_na_pulemetah.json'), '{"name":"Test"}', 'utf8');
  return { payloadPath, configsDir, minConfigs: 3, useMockSettings: true };
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function makeTestSigningPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const publicKeyHex = spki.subarray(spki.length - 64).toString('hex');
  return { publicKeyHex, privateKey };
}

function signManifest(manifest, privateKey) {
  const full = {
    platform: 'pc',
    seq: 13,
    min_version: '1.0.6.1',
    issued_at: 1796320000,
    releases: [{ version: manifest.version ?? '1.2.0', date: manifest.date ?? '28.11.2026', notes: ['Release note'] }],
    ...manifest
  };
  const payloadV1 = Buffer.from(buildCanonicalManifestPayload(full), 'utf8');
  const payloadV2 = Buffer.from(buildCanonicalManifestPayloadV2(full), 'utf8');
  return {
    ...full,
    signature: crypto.sign('sha256', payloadV1, { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('hex'),
    signature_v2: crypto.sign('sha256', payloadV2, { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('hex')
  };
}

test('isAsciiPath validates ASCII vs Cyrillic paths', () => {
  assert.equal(isAsciiPath('C:\\SAMP2'), true);
  assert.equal(isAsciiPath('D:\\Arizona Games\\bin\\arizona'), true);
  assert.equal(isAsciiPath('C:\\Игры\\Arizona'), false);
  assert.equal(isAsciiPath(''), false);
  assert.equal(isAsciiPath(null), false);
});

test('DirectoryService.inspectDirectory detects script, MoonLoader, and core libraries', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_inspect_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  await fsp.writeFile(path.join(tmpDir, 'gta_sa.exe'), 'mock');

  const initial = inspectDirectory(tmpDir);
  assert.equal(initial.exists, true);
  assert.equal(initial.isAscii, true);
  assert.equal(initial.looksLikeGameDir, true);
  assert.equal(initial.isInstalled, false);
  assert.equal(initial.hasMoonLoader, false);
  assert.deepEqual(initial.missingDeps, ['imgui', 'SAMP.Lua', 'encoding']);

  await fsp.writeFile(path.join(tmpDir, 'MoonLoader.asi'), 'mock');
  await fsp.mkdir(path.join(tmpDir, 'moonloader', 'lib', 'samp'), { recursive: true });
  await fsp.writeFile(path.join(tmpDir, 'moonloader', 'lib', 'imgui.lua'), '');
  await fsp.writeFile(path.join(tmpDir, 'moonloader', 'lib', 'encoding.lua'), '');
  await fsp.writeFile(path.join(tmpDir, 'moonloader', 'lib', 'samp', 'events.lua'), '');
  await fsp.writeFile(path.join(tmpDir, 'moonloader', 'eventtools.luac'), 'compiled');

  const complete = inspectDirectory(tmpDir);
  assert.equal(complete.hasMoonLoader, true);
  assert.equal(complete.isInstalled, true);
  assert.deepEqual(complete.missingDeps, []);
});

test('InstallerService.install copies payload identically, preserves user config, and backs up old & legacy scripts', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_install_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const { payloadPath, configsDir, minConfigs } = await resolvePayloadFixtures(t);
  const installer = new InstallerService();
  const progressEvents = [];

  const firstRun = await installer.install({
    directory: tmpDir,
    payloadPath,
    configsPayloadDir: configsDir,
    onProgress: evt => progressEvents.push(evt.progress)
  });

  assert.equal(firstRun.success, true);
  assert.equal(firstRun.action, 'installed');
  assert.equal(progressEvents.at(-1), 100);

  const installedLuac = path.join(tmpDir, 'moonloader', 'eventtools.luac');
  const settingsPath = path.join(tmpDir, 'moonloader', 'EventTools', 'settings.json');
  const teleportsPath = path.join(tmpDir, 'moonloader', 'EventTools', 'teleports.json');
  const sampleEventPath = path.join(tmpDir, 'moonloader', 'EventTools', 'events', '01_bitva_na_pulemetah.json');
  const statsPath = path.join(tmpDir, 'moonloader', 'EventTools', 'stats.json');
  assert.equal(fs.existsSync(installedLuac), true);
  assert.equal(sha256File(installedLuac), sha256File(payloadPath));
  assert.equal(fs.statSync(installedLuac).size, fs.statSync(payloadPath).size);
  assert.equal(firstRun.settingsInstalled, true);
  assert.equal(firstRun.configsInstalled >= minConfigs, true);
  assert.equal(fs.existsSync(settingsPath), true);
  assert.equal(fs.existsSync(teleportsPath), true);
  assert.equal(fs.existsSync(sampleEventPath), true);
  assert.equal(fs.existsSync(statsPath), false);

  const installedSettings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  assert.equal(installedSettings.upload.bothostAutoSend, false);
  assert.equal(installedSettings.upload.screensDir, '');
  assert.equal(installedSettings.upload.autoShotEnabled, false);
  assert.equal(installedSettings.ui.particles.icon, 'DICE_D20');
  assert.deepEqual(installedSettings.ui.customColor, [1, 0.388, 0]);

  // Simulate user data + existing eventtools.luac/.lua + legacy eventhelper.lua/.luac
  const luaPath = path.join(tmpDir, 'moonloader', 'eventtools.lua');
  const legacyLua = path.join(tmpDir, 'moonloader', 'eventhelper.lua');
  const legacyLuac = path.join(tmpDir, 'moonloader', 'eventhelper.luac');
  await fsp.writeFile(settingsPath, '{"kept":true}', 'utf8');
  await fsp.writeFile(sampleEventPath, '{"customEvent":true}', 'utf8');
  await fsp.writeFile(luaPath, '-- old lua et', 'utf8');
  await fsp.writeFile(legacyLua, '-- legacy lua', 'utf8');
  await fsp.writeFile(legacyLuac, 'legacy_luac', 'utf8');
  await fsp.writeFile(installedLuac, 'old_compiled_et', 'utf8');

  const secondRun = await installer.install({
    directory: tmpDir,
    payloadPath,
    configsPayloadDir: configsDir
  });

  assert.equal(secondRun.action, 'updated');
  assert.equal(secondRun.settingsInstalled, false);
  assert.equal(secondRun.configsInstalled, 0);
  assert.equal(sha256File(installedLuac), sha256File(payloadPath));
  assert.equal(fs.readFileSync(settingsPath, 'utf8'), '{"kept":true}');
  assert.equal(fs.readFileSync(sampleEventPath, 'utf8'), '{"customEvent":true}');
  assert.equal(fs.existsSync(luaPath), false);
  assert.equal(fs.existsSync(legacyLua), false);
  assert.equal(fs.existsSync(legacyLuac), false);
  assert.equal(
    fs.readFileSync(path.join(tmpDir, 'moonloader', 'EventTools', 'backups', 'eventtools.luac.bak'), 'utf8'),
    'old_compiled_et'
  );
  assert.equal(
    fs.readFileSync(path.join(tmpDir, 'moonloader', 'EventTools', 'backups', 'eventtools.lua.bak'), 'utf8'),
    '-- old lua et'
  );
  assert.equal(
    fs.readFileSync(path.join(tmpDir, 'moonloader', 'EventTools', 'backups', 'eventhelper.lua.bak'), 'utf8'),
    '-- legacy lua'
  );
  assert.equal(
    fs.readFileSync(path.join(tmpDir, 'moonloader', 'EventTools', 'backups', 'eventhelper.luac.bak'), 'utf8'),
    'legacy_luac'
  );
});

test('InstallerService downloads signed remote R2 script and EventTools configs when signature and SHA-256 match', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_r2_ok_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const { publicKeyHex, privateKey } = makeTestSigningPair();
  const fakeRemoteScript = Buffer.from(`-- Event Tools remote\n${'x'.repeat(60000)}\n`, 'utf8');
  const expectedSha = sha256Buffer(fakeRemoteScript);
  const remoteSettingsBuf = Buffer.from('{"remote":true}\n', 'utf8');
  const remoteEventBuf = Buffer.from('{"name":"TestEvent"}\n', 'utf8');
  const signedManifest = signManifest(
    {
      version: '1.2.0',
      date: '28.11.2026',
      url: 'https://cdn.example.r2.dev/releases/eventtools_1.2.0.luac',
      sha256: expectedSha,
      size: fakeRemoteScript.length,
      configs: [
        {
          path: 'settings.json',
          url: 'https://cdn.example.r2.dev/EventTools/settings.json',
          sha256: sha256Buffer(remoteSettingsBuf),
          size: remoteSettingsBuf.length
        },
        {
          path: 'events/01_test.json',
          url: 'https://cdn.example.r2.dev/EventTools/events/01_test.json',
          sha256: sha256Buffer(remoteEventBuf),
          size: remoteEventBuf.length
        }
      ]
    },
    privateKey
  );

  const mockFetch = async url => {
    if (url.includes('manifest.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => signedManifest
      };
    }
    if (url.includes('eventtools_1.2.0.luac')) {
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => fakeRemoteScript
      };
    }
    if (url.includes('/EventTools/settings.json')) {
      return { ok: true, status: 200, arrayBuffer: async () => remoteSettingsBuf };
    }
    if (url.includes('/EventTools/events/01_test.json')) {
      return { ok: true, status: 200, arrayBuffer: async () => remoteEventBuf };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  assert.equal(isRemoteManifestConfigured('https://YOUR-R2-DOMAIN.r2.dev/manifest.json'), false);
  assert.equal(isRemoteManifestConfigured('https://cdn.example.r2.dev/manifest.json'), true);

  const installer = new InstallerService();
  const res = await installer.install({
    directory: tmpDir,
    manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
    publicKeyHex,
    fetchImpl: mockFetch
  });

  assert.equal(res.payloadSource, 'remote');
  assert.equal(res.configSource, 'remote');
  assert.equal(res.configsInstalled, 2);
  assert.equal(res.settingsInstalled, true);
  assert.equal(res.sha256, expectedSha);
  assert.equal(sha256File(path.join(tmpDir, 'moonloader', 'eventtools.luac')), expectedSha);
  assert.equal(fs.readFileSync(path.join(tmpDir, 'moonloader', 'EventTools', 'settings.json'), 'utf8'), '{"remote":true}\n');
  assert.equal(fs.readFileSync(path.join(tmpDir, 'moonloader', 'EventTools', 'events', '01_test.json'), 'utf8'), '{"name":"TestEvent"}\n');
});

test('InstallerService aborts on remote config SHA-256 mismatch without writing payload', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_r2_badcfg_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const { publicKeyHex, privateKey } = makeTestSigningPair();
  const fakeRemoteScript = Buffer.from(`-- Event Tools ok\n${'z'.repeat(60000)}\n`, 'utf8');
  const remoteSettingsBuf = Buffer.from('{"corrupted":true}\n', 'utf8');
  const signedManifest = signManifest(
    {
      version: '1.2.0',
      date: '28.11.2026',
      url: 'https://cdn.example.r2.dev/releases/eventtools_1.2.0.luac',
      sha256: sha256Buffer(fakeRemoteScript),
      size: fakeRemoteScript.length,
      configs: [
        {
          path: 'settings.json',
          url: 'https://cdn.example.r2.dev/EventTools/settings.json',
          sha256: 'f'.repeat(64),
          size: remoteSettingsBuf.length
        }
      ]
    },
    privateKey
  );

  const mockFetch = async url => {
    if (url.includes('manifest.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => signedManifest
      };
    }
    if (url.includes('eventtools_1.2.0.luac')) {
      return { ok: true, status: 200, arrayBuffer: async () => fakeRemoteScript };
    }
    if (url.includes('/EventTools/settings.json')) {
      return { ok: true, status: 200, arrayBuffer: async () => remoteSettingsBuf };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const installer = new InstallerService();
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: mockFetch
    }),
    /SHA-256/i
  );
  assert.equal(fs.existsSync(path.join(tmpDir, 'moonloader', 'eventtools.luac')), false);
});

test('InstallerService aborts on remote SHA-256 mismatch without writing payload', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_r2_badhash_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const { publicKeyHex, privateKey } = makeTestSigningPair();
  const fakeRemoteScript = Buffer.from(`-- corrupted\n${'y'.repeat(60000)}\n`, 'utf8');
  const wrongSha = '0'.repeat(64);
  const signedManifest = signManifest(
    {
      version: '1.2.0',
      date: '28.11.2026',
      url: 'https://cdn.example.r2.dev/releases/eventtools_1.2.0.luac',
      sha256: wrongSha,
      size: fakeRemoteScript.length
    },
    privateKey
  );

  const mockFetch = async url => {
    if (url.includes('manifest.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => signedManifest
      };
    }
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => fakeRemoteScript
    };
  };

  const installer = new InstallerService();
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: mockFetch
    }),
    /SHA-256/i
  );
  assert.equal(fs.existsSync(path.join(tmpDir, 'moonloader', 'eventtools.luac')), false);
});

test('InstallerService aborts on invalid manifest signature or off-origin URL without writing payload', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_r2_badsig_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const { publicKeyHex, privateKey } = makeTestSigningPair();
  const fakeRemoteScript = Buffer.from(`-- signed check\n${'s'.repeat(60000)}\n`, 'utf8');
  const tamperedManifest = signManifest(
    {
      version: '1.2.0',
      date: '28.11.2026',
      url: 'https://cdn.example.r2.dev/releases/eventtools_1.2.0.luac',
      sha256: sha256Buffer(fakeRemoteScript),
      size: fakeRemoteScript.length
    },
    privateKey
  );
  tamperedManifest.sha256 = 'a'.repeat(64);

  const installer = new InstallerService();
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => tamperedManifest })
    }),
    /подпис/i
  );

  const offOriginManifest = signManifest(
    {
      version: '1.2.0',
      date: '28.11.2026',
      url: 'https://evil.example.org/releases/eventtools_1.2.0.luac',
      sha256: sha256Buffer(fakeRemoteScript),
      size: fakeRemoteScript.length
    },
    privateKey
  );

  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => offOriginManifest })
    }),
    /домен/i
  );
  assert.equal(fs.existsSync(path.join(tmpDir, 'moonloader', 'eventtools.luac')), false);
});

test('InstallerService rejects when remote R2 request fails due to network error without falling back to bundled files', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_r2_offline_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const mockFetch = async () => {
    throw new Error('ENOTFOUND cdn.example.r2.dev');
  };

  const installer = new InstallerService();
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      fetchImpl: mockFetch
    }),
    /ENOTFOUND/i
  );

  assert.equal(fs.existsSync(path.join(tmpDir, 'moonloader', 'eventtools.luac')), false);
  assert.equal(fs.existsSync(path.join(tmpDir, 'moonloader', 'EventTools', 'settings.json')), false);
});

test('InstallerService.install rejects non-ASCII paths before modifying disk', async t => {
  const { payloadPath } = await resolvePayloadFixtures(t);
  const tmpBase = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_cyr_'));
  const cyrillicDir = path.join(tmpBase, 'Игры', 'Arizona');
  await fsp.mkdir(cyrillicDir, { recursive: true });
  t.after(async () => fsp.rm(tmpBase, { recursive: true, force: true }));

  const installer = new InstallerService();
  await assert.rejects(
    () => installer.install({ directory: cyrillicDir, payloadPath }),
    /кириллицу/i
  );
  assert.equal(fs.existsSync(path.join(cyrillicDir, 'moonloader')), false);
});

test('LauncherDetector.readArizonaLauncherSettings reads arizona.gamePath when valid', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_cfg_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const gameDir = path.join(tmpDir, 'ArizonaGame');
  const cfgPath = path.join(tmpDir, 'settings.json');
  await fsp.mkdir(gameDir, { recursive: true });
  await fsp.writeFile(cfgPath, JSON.stringify({ arizona: { gamePath: gameDir } }), 'utf8');

  assert.equal(LauncherDetector.readArizonaLauncherSettings(cfgPath), gameDir);
});

test('Window config disables native non-client frame/shadow and builds symmetric rounded shape', () => {
  assert.equal(APP_CONFIG.window.frame, false);
  assert.equal(APP_CONFIG.window.transparent, true);
  assert.equal(APP_CONFIG.window.thickFrame, false);
  assert.equal(APP_CONFIG.window.hasShadow, false);
  assert.equal(APP_CONFIG.window.roundedCorners, false);

  const shape = buildRoundedWindowShape(1000, 600, 15);
  assert.equal(shape.length, 31);
  assert.equal(shape[0].y, 0);
  assert.ok(shape[0].x >= 10 && shape[0].width < 1000);
  assert.deepEqual(shape[15], { x: 0, y: 15, width: 1000, height: 570 });
  assert.equal(shape.at(-1).y, 599);
  assert.equal(shape.at(-1).x, shape[0].x);
  assert.equal(APP_CONFIG.window.webPreferences.sandbox, true);
});

test('InstallerService enforces V2 signature_v2, platform match, anti-rollback, and fail-closed pubkey', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_r2_v2sec_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const { publicKeyHex, privateKey } = makeTestSigningPair();
  const fakeScript = Buffer.from(`-- V2 sec\n${'v'.repeat(60000)}\n`, 'utf8');
  const baseManifest = {
    version: '1.2.0',
    date: '03.12.2026',
    url: 'https://cdn.example.r2.dev/releases/eventtools_1.2.0.luac',
    sha256: sha256Buffer(fakeScript),
    size: fakeScript.length,
    releases: [{ version: '1.2.0', date: '03.12.2026', notes: ['Initial note'] }]
  };
  const installer = new InstallerService();

  // Tampered changelog notes
  const badNotes = signManifest(baseManifest, privateKey);
  badNotes.releases[0].notes[0] = 'Phishing link!';
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => badNotes })
    }),
    /подпис/i
  );

  // Wrong platform (mobile manifest fed to PC installer)
  const wrongPlatform = signManifest({ ...baseManifest, platform: 'mobile' }, privateKey);
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => wrongPlatform })
    }),
    /платформ/i
  );

  // Rollback version even with valid signature
  const rollbackVer = signManifest({
    ...baseManifest,
    version: '1.0.0',
    url: 'https://cdn.example.r2.dev/releases/eventtools_1.0.0.luac'
  }, privateKey);
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => rollbackVer })
    }),
    /откат/i
  );

  // Rollback seq even with valid signature and higher version
  const rollbackSeq = signManifest({ ...baseManifest, seq: 5 }, privateKey);
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => rollbackSeq })
    }),
    /откат/i
  );

  // Missing signature_v2 (V1-only downgrade)
  const v1Only = signManifest(baseManifest, privateKey);
  delete v1Only.signature_v2;
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => v1Only })
    }),
    /подпис/i
  );

  // Empty publicKeyHex (fail-closed)
  const validSigned = signManifest(baseManifest, privateKey);
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex: '',
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => validSigned })
    }),
    /ключ/i
  );
  assert.equal(fs.existsSync(path.join(tmpDir, 'moonloader', 'eventtools.luac')), false);
});


test('Window sandbox stays enabled with CommonJS preload.cjs (no ESM import syntax)', () => {
  assert.equal(APP_CONFIG.window.webPreferences.sandbox, true);
  const preloadCjsPath = path.resolve(__dirname, '..', 'src', 'main', 'preload.cjs');
  const preloadJsPath = path.resolve(__dirname, '..', 'src', 'main', 'preload.js');
  const windowSvcPath = path.resolve(__dirname, '..', 'src', 'main', 'services', 'WindowService.js');
  assert.equal(fs.existsSync(preloadCjsPath), true);
  assert.equal(fs.existsSync(preloadJsPath), false);
  const preloadSrc = fs.readFileSync(preloadCjsPath, 'utf8');
  assert.match(preloadSrc, /require\(['"]electron['"]\)/);
  assert.doesNotMatch(preloadSrc, /^\s*import\s+/m);
  const windowSvcSrc = fs.readFileSync(windowSvcPath, 'utf8');
  assert.match(windowSvcSrc, /'preload\.cjs'/);
  assert.doesNotMatch(windowSvcSrc, /'preload\.js'/);
});

test('isPermissionError and formatInstallError report clear admin/busy instructions', () => {
  assert.equal(isPermissionError({ code: 'EPERM' }), true);
  assert.equal(isPermissionError({ code: 'EACCES' }), true);
  assert.equal(isPermissionError({ code: 'EROFS' }), true);
  assert.equal(isPermissionError({ code: 'ENOENT' }), false);
  assert.equal(isPermissionError(null), false);

  const permErr = Object.assign(new Error('operation not permitted'), {
    code: 'EPERM',
    path: 'C:\\Program Files\\Arizona\\moonloader\\eventtools.luac'
  });
  const formattedPerm = formatInstallError(permErr, 'C:\\Program Files\\Arizona');
  assert.match(formattedPerm.message, /от имени администратора/i);
  assert.match(formattedPerm.message, /C:\\Program Files\\Arizona\\moonloader/);

  const accessErr = Object.assign(new Error('permission denied'), { code: 'EACCES' });
  const formattedAccess = formatInstallError(accessErr, 'C:\\Protected\\Arizona');
  assert.match(formattedAccess.message, /от имени администратора/i);
  assert.match(formattedAccess.message, /C:\\Protected\\Arizona/);

  const busyErr = Object.assign(new Error('resource busy'), {
    code: 'EBUSY',
    path: 'C:\\Arizona\\moonloader\\eventtools.luac'
  });
  const formattedBusy = formatInstallError(busyErr);
  assert.match(formattedBusy.message, /занят/i);
  assert.match(formattedBusy.message, /от имени администратора/i);

  const genericErr = new Error('network failed');
  assert.equal(formatInstallError(genericErr, 'C:\\Arizona'), genericErr);
});

test('InstallerService.install rejects EPERM and EACCES with admin guidance without leaving temp files', async t => {
  const { payloadPath } = await resolvePayloadFixtures(t);
  const installer = new InstallerService();

  // Case 1: EPERM during root writability probe
  const tmpPerm = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_eperm_'));
  t.after(async () => fsp.rm(tmpPerm, { recursive: true, force: true }));

  const origWriteFile = fsp.writeFile;
  t.mock.method(fsp, 'writeFile', async (filePath, ...rest) => {
    if (String(filePath).startsWith(tmpPerm)) {
      throw Object.assign(new Error(`EPERM: operation not permitted, open '${filePath}'`), {
        code: 'EPERM',
        path: String(filePath)
      });
    }
    return origWriteFile(filePath, ...rest);
  });

  await assert.rejects(
    () => installer.install({ directory: tmpPerm, payloadPath }),
    /от имени администратора/i
  );
  assert.deepEqual(fs.readdirSync(tmpPerm), []);

  // Case 2: EACCES when moonloader subfolder exists and probe fails there
  const tmpAccess = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_eacces_'));
  const moonloaderDir = path.join(tmpAccess, 'moonloader');
  await fsp.mkdir(moonloaderDir, { recursive: true });
  t.after(async () => fsp.rm(tmpAccess, { recursive: true, force: true }));

  t.mock.restoreAll();
  t.mock.method(fsp, 'writeFile', async (filePath, ...rest) => {
    if (String(filePath).startsWith(moonloaderDir)) {
      throw Object.assign(new Error(`EACCES: permission denied, open '${filePath}'`), {
        code: 'EACCES',
        path: String(filePath)
      });
    }
    return origWriteFile(filePath, ...rest);
  });

  await assert.rejects(
    () => installer.install({ directory: tmpAccess, payloadPath }),
    /от имени администратора/i
  );
  assert.deepEqual(fs.readdirSync(moonloaderDir), []);
});

test('Renderer main.js defines formatErrorMessage stripping Electron IPC prefix', () => {
  const rendererMainPath = path.resolve(__dirname, '..', 'src', 'renderer', 'assets', 'js', 'main.js');
  const src = fs.readFileSync(rendererMainPath, 'utf8');
  assert.match(src, /function formatErrorMessage\(/);
  assert.match(src, /Error invoking remote method/);
});

test('InstallerService enforces stateful lastSeenSeq anti-rollback and SettingsService stores it monotonically', async t => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'et_seq_state_'));
  t.after(async () => fsp.rm(tmpDir, { recursive: true, force: true }));

  const { publicKeyHex, privateKey } = makeTestSigningPair();
  const fakeScript = Buffer.from(`-- Seq test\n${'q'.repeat(60000)}\n`, 'utf8');
  const makeRemoteFetch = seq => {
    const manifest = signManifest(
      {
        seq,
        version: '1.2.0',
        date: '06.12.2026',
        url: `https://cdn.example.r2.dev/releases/eventtools_1.2.0_${seq}.luac`,
        sha256: sha256Buffer(fakeScript),
        size: fakeScript.length
      },
      privateKey
    );
    return async url => {
      if (url.includes('manifest.json')) {
        return { ok: true, status: 200, json: async () => manifest };
      }
      return { ok: true, status: 200, arrayBuffer: async () => fakeScript };
    };
  };

  const installer = new InstallerService();
  // Downgrade to seq=14 when lastSeenSeq=15 is rejected
  await assert.rejects(
    () => installer.install({
      directory: tmpDir,
      manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
      publicKeyHex,
      lastSeenSeq: 15,
      fetchImpl: makeRemoteFetch(14)
    }),
    /откат/i
  );

  // Reinstall at equal seq=15 succeeds and returns manifestSeq=15
  const okRes = await installer.install({
    directory: tmpDir,
    manifestUrl: 'https://cdn.example.r2.dev/manifest.json',
    publicKeyHex,
    lastSeenSeq: 15,
    fetchImpl: makeRemoteFetch(15)
  });
  assert.equal(okRes.manifestSeq, 15);

  const userDataDir = path.join(tmpDir, 'userData');
  const fakeApp = { getPath: () => userDataDir };
  const settingsSvc = new SettingsService(fakeApp);
  await settingsSvc.load();
  assert.equal(settingsSvc.getSettings().lastSeenSeq, 0);
  await settingsSvc.updateSettings({ lastSeenSeq: 15 });
  assert.equal(settingsSvc.getSettings().lastSeenSeq, 15);
  await settingsSvc.updateSettings({ lastSeenSeq: 14 });
  assert.equal(settingsSvc.getSettings().lastSeenSeq, 15);
});

test('Renderer index.html removes unsafe-inline/inline handlers and IpcService checks isDirectory', () => {
  const htmlPath = path.resolve(__dirname, '..', 'src', 'renderer', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.doesNotMatch(html, /unsafe-inline/i);
  assert.doesNotMatch(html, /\bonclick\s*=/i);
  assert.doesNotMatch(html, /\bstyle\s*=/i);

  const mainJs = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'renderer', 'assets', 'js', 'main.js'), 'utf8');
  for (const id of ['folder-selector', 'install-button', 'open-logs-button', 'minimize-button', 'close-button']) {
    assert.match(mainJs, new RegExp(id));
  }

  const ipcSrc = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'main', 'services', 'IpcService.js'), 'utf8');
  assert.match(ipcSrc, /isDirectory\(\)/);
});
