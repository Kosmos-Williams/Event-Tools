export const APP_CONFIG = {
  window: {
    width: 1000,
    height: 600,
    cornerRadius: 15,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    thickFrame: false,
    hasShadow: false,
    roundedCorners: false,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  },
  gameSearch: {
    maxDepth: 4
  },
  payload: {
    fileName: 'eventtools.luac',
    targetRelativePath: 'moonloader/eventtools.luac',
    dataDirName: 'EventTools',
    scriptDisplayName: 'Event Tools',
    manifestUrl: 'https://files.arzcode.cc/manifest.json',
    expectedPlatform: 'pc',
    minVersion: '1.0.6.1',
    minSeq: 13,
    releasePublicKeyHex: 'ec2ee5502c20bb8db52d822285a80297550d2bcb908964ac76f1a409f5cf57130d860589a2efe480b69d5aec406378b1e817c681945619ed01344312a296bceb'
  }
};

export function buildRoundedWindowShape(width, height, radius) {
  const rects = [];
  for (let y = 0; y < radius; y += 1) {
    const dy = radius - (y + 0.5);
    const inset = Math.max(0, Math.floor(radius - Math.sqrt(radius * radius - dy * dy)));
    rects.push({ x: inset, y, width: width - inset * 2, height: 1 });
  }
  if (height > radius * 2) {
    rects.push({ x: 0, y: radius, width, height: height - radius * 2 });
  }
  for (let i = 0; i < radius; i += 1) {
    const y = height - radius + i;
    const dy = i + 0.5;
    const inset = Math.max(0, Math.floor(radius - Math.sqrt(radius * radius - dy * dy)));
    rects.push({ x: inset, y, width: width - inset * 2, height: 1 });
  }
  return rects;
}
