const { app, BrowserWindow, ipcMain, dialog, shell, session, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Client } = require('minecraft-launcher-core');
const { Auth } = require('msmc');
const { fixGameArgs } = require('./launchfix');

app.setAppUserModelId('ir.redlandsmp.launcher');
if (!app.requestSingleInstanceLock()) app.quit();

const root = process.platform === 'win32' ? path.join(app.getPath('appData'), '.minecraft')
  : process.platform === 'darwin' ? path.join(app.getPath('appData'), 'minecraft')
  : path.join(os.homedir(), '.minecraft');
const dataDir = () => app.getPath('userData');
const UA = 'REDLAND-Launcher/3.2 (redlandsmp.ir)';
const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const MR = 'https://api.modrinth.com/v2';

let win, running = false, webType = 'mod', manifestCache = null;
const send = (c, d) => { if (win && !win.isDestroyed()) win.webContents.send(c, d); };
const cleanName = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 100);
const jread = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const jwrite = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
const getJSON = async (url) => { const r = await fetch(url, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error('HTTP ' + r.status + ' ← ' + url); return r.json(); };
const sub = k => ({ mods: 'mods', resourcepacks: 'resourcepacks', shaderpacks: 'shaderpacks' }[k] || 'mods');
async function manifest() { if (!manifestCache) manifestCache = await getJSON(MANIFEST); return manifestCache; }

// خطاهای کتابخانه‌ی بازی دیگه برنامه رو با پنجره‌ی خطا نمی‌بندن
const crash = e => { running = false; send('launcher:error', String((e && e.message) || e)); };
process.on('uncaughtException', crash);
process.on('unhandledRejection', crash);

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 700, backgroundColor: '#09090d',
    title: 'REDLAND V3', icon: path.join(__dirname, 'icon.ico'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'app.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

app.whenReady().then(() => {
  const ok = ['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen'];
  session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(ok.includes(p)));
  session.defaultSession.setPermissionCheckHandler((_w, p) => ok.includes(p));

  // انتخاب صفحه برای اشتراک‌گذاری با پنجره‌ی خودمون
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 360, height: 210 } });
      const list = sources.filter(s => s.thumbnail && !s.thumbnail.isEmpty()).map(s => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
      const pick = await new Promise(res => {
        const h = (_e, p) => { clearTimeout(t); res(p); };
        const t = setTimeout(() => { ipcMain.removeListener('voice:picked', h); res(null); }, 60000);
        ipcMain.once('voice:picked', h); send('voice:pick', list);
      });
      const src = pick && sources.find(s => s.id === pick.id);
      if (!src) return cb({});
      const r = { video: src }; if (pick.audio && process.platform === 'win32') r.audio = 'loopback';
      cb(r);
    } catch { cb({}); }
  });

  // دانلود از سایت Modrinth داخل برنامه → مستقیم داخل .minecraft
  session.fromPartition('persist:modrinth').on('will-download', (_e, item) => {
    const name = path.basename(cleanName(item.getFilename())), low = name.toLowerCase();
    let kind = null;
    if (low.endsWith('.jar')) kind = 'mods';
    else if (low.endsWith('.zip')) kind = webType === 'shader' ? 'shaderpacks' : 'resourcepacks';
    if (!kind) { send('mods:downloaded', { name, ok: false, why: 'فرمت پشتیبانی نمی‌شود (فقط jar و zip)' }); item.cancel(); return; }
    const dest = path.join(root, kind); fs.mkdirSync(dest, { recursive: true });
    item.setSavePath(path.join(dest, name));
    item.once('done', (_ev, st) => send('mods:downloaded', { name, kind, ok: st === 'completed' }));
  });
  createWindow();
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });

/* ---------- تنظیمات و پروفایل ---------- */
const settingsPath = () => path.join(dataDir(), 'settings.json');
const profilesPath = () => path.join(dataDir(), 'profiles.json');
ipcMain.handle('settings:get', () => jread(settingsPath(), {}));
ipcMain.handle('settings:set', (_e, s) => { jwrite(settingsPath(), s || {}); return true; });
ipcMain.handle('launcher:profiles', () => jread(profilesPath(), []));
ipcMain.handle('launcher:addProfile', (_e, p) => {
  const l = jread(profilesPath(), []);
  l.push({ id: Date.now().toString(36), name: String(p.name || '').slice(0, 16), kind: p.kind === 'microsoft' ? 'microsoft' : 'offline', version: cleanName(p.version), loader: p.loader || 'vanilla', ram: Math.max(2, Math.min(64, Number(p.ram) || 4)) });
  jwrite(profilesPath(), l); return l;
});
ipcMain.handle('launcher:removeProfile', (_e, id) => { const l = jread(profilesPath(), []).filter(p => p.id !== id); jwrite(profilesPath(), l); return l; });
ipcMain.handle('launcher:pickJava', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'انتخاب Java', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Java', extensions: ['exe'] }] : [] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('app:openExternal', (_e, u) => { if (/^https:\/\/(redlandsmp\.ir|github\.com\/salehbkt13)\b/i.test(String(u))) shell.openExternal(u); return true; });
ipcMain.handle('launcher:storage', () => ({ root, platform: process.platform, totalGB: Math.floor(os.totalmem() / 1073741824) }));
ipcMain.handle('launcher:openFolder', async (_e, kind) => { const d = kind ? path.join(root, sub(kind)) : root; fs.mkdirSync(d, { recursive: true }); await shell.openPath(d); return d; });

/* ---------- نسخه‌ها ---------- */
ipcMain.handle('launcher:versions', async () => {
  const j = await manifest();
  return { latest: j.latest.release, versions: j.versions.filter(v => v.type === 'release' || v.type === 'snapshot').map(v => ({ id: v.id, type: v.type })) };
});
function describe(id) {
  const f = path.join(root, 'versions', id, id + '.json');
  const j = jread(f, null); if (!j) return { id, mc: id, loader: 'vanilla', custom: false };
  const txt = (id + ' ' + (j.mainClass || '') + ' ' + (j.libraries || []).slice(0, 60).map(l => l.name).join(' ')).toLowerCase();
  const loader = /neoforge/.test(txt) ? 'neoforge' : /forge/.test(txt) ? 'forge' : /fabric/.test(txt) ? 'fabric' : /quilt/.test(txt) ? 'quilt' : 'vanilla';
  const guess = (id.match(/\d+\.\d+(\.\d+)?/) || [])[0];
  const mc = j.inheritsFrom || (loader === 'vanilla' ? id : (j.jar || guess || id));
  return { id, mc, loader, custom: !!j.inheritsFrom || loader !== 'vanilla' };
}
ipcMain.handle('launcher:installed', () => {
  try { return fs.readdirSync(path.join(root, 'versions'), { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(root, 'versions', d.name, d.name + '.json'))).map(d => describe(d.name)); } catch { return []; }
});

/* ---------- فایل‌ها ---------- */
ipcMain.handle('launcher:installFiles', async (_e, kind) => {
  const isMod = kind === 'mods';
  const r = await dialog.showOpenDialog(win, { title: 'انتخاب فایل', properties: ['openFile', 'multiSelections'], filters: [{ name: isMod ? 'Mods' : 'Packs', extensions: isMod ? ['jar'] : ['zip'] }] });
  if (r.canceled || !r.filePaths.length) return { count: 0 };
  const dest = path.join(root, sub(kind)); fs.mkdirSync(dest, { recursive: true });
  r.filePaths.forEach(f => fs.copyFileSync(f, path.join(dest, path.basename(f))));
  return { count: r.filePaths.length };
});
ipcMain.handle('launcher:listFiles', (_e, kind) => { try { return fs.readdirSync(path.join(root, sub(kind))).filter(f => /\.(jar|zip|disabled)$/i.test(f)); } catch { return []; } });
ipcMain.handle('launcher:removeFile', (_e, kind, name) => { const f = path.join(root, sub(kind), path.basename(String(name))); if (fs.existsSync(f)) fs.unlinkSync(f); return true; });
ipcMain.handle('launcher:toggleFile', (_e, kind, name) => {
  const d = path.join(root, sub(kind)), n = path.basename(String(name)), from = path.join(d, n);
  const to = path.join(d, /\.disabled$/i.test(n) ? n.replace(/\.disabled$/i, '') : n + '.disabled');
  if (fs.existsSync(from)) fs.renameSync(from, to); return true;
});
ipcMain.handle('mods:setWebType', (_e, t) => { webType = t; return true; });

/* ---------- Modrinth ---------- */
ipcMain.handle('mods:search', async (_e, { query, type, version, loader, offset }) => {
  const t = type || 'mod', facets = [[`project_type:${t}`]];
  if (version) facets.push([`versions:${version}`]);
  if (loader && t === 'mod') facets.push([`categories:${loader}`]);
  const j = await getJSON(`${MR}/search?query=${encodeURIComponent(query || '')}&limit=20&offset=${Number(offset) || 0}&index=relevance&facets=${encodeURIComponent(JSON.stringify(facets))}`);
  return { total: j.total_hits, hits: j.hits.map(h => ({ id: h.project_id, slug: h.slug, title: h.title, desc: h.description, icon: h.icon_url, downloads: h.downloads, author: h.author, tags: (h.display_categories || []).slice(0, 3) })) };
});
async function downloadTo(url, dest, onProg) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error('دانلود ناموفق: HTTP ' + r.status);
  const total = Number(r.headers.get('content-length')) || 0;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const ws = fs.createWriteStream(dest), reader = r.body.getReader();
  let got = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      got += value.length; if (!ws.write(value)) await new Promise(res => ws.once('drain', res));
      if (onProg) onProg(got, total);
    }
  } finally { await new Promise(res => ws.end(res)); }
}
ipcMain.handle('mods:install', async (_e, { id, type, version, loader }) => {
  const kind = type === 'resourcepack' ? 'resourcepacks' : type === 'shader' ? 'shaderpacks' : 'mods';
  const done = new Set(), installed = [];
  async function one(pid, depth) {
    if (done.has(pid)) return; done.add(pid);
    const q = [];
    if (version) q.push('game_versions=' + encodeURIComponent(JSON.stringify([version])));
    if (kind === 'mods' && loader) q.push('loaders=' + encodeURIComponent(JSON.stringify([loader])));
    const vs = await getJSON(`${MR}/project/${pid}/version${q.length ? '?' + q.join('&') : ''}`);
    if (!vs.length) { if (depth === 0) throw new Error(`نسخه‌ی سازگار با ${version || ''} ${kind === 'mods' ? loader : ''} پیدا نشد. ورژن یا لودر دیگری امتحان کن.`); return; }
    const v = vs[0], f = v.files.find(x => x.primary) || v.files[0];
    await downloadTo(f.url, path.join(root, kind, path.basename(f.filename)));
    installed.push(f.filename);
    if (kind === 'mods' && depth < 2) for (const d of v.dependencies || []) if (d.dependency_type === 'required' && d.project_id) await one(d.project_id, depth + 1);
  }
  await one(id, 0);
  return { installed };
});

/* ---------- Java ---------- */
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { windowsHide: true, maxBuffer: 1 << 24 }, (e, so, se) => e ? rej(new Error(se || e.message)) : res(so)));
function findJava(dir) {
  const exe = process.platform === 'win32' ? 'javaw.exe' : 'java';
  const walk = (d, n) => { if (n > 4) return null; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isFile() && e.name === exe && path.basename(d) === 'bin') return p; if (e.isDirectory()) { const r = walk(p, n + 1); if (r) return r; } } return null; };
  try { return walk(dir, 0); } catch { return null; }
}
function fallbackJava(mc) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(mc || ''); if (!m) return 21;
  if (+m[1] !== 1) return 25;
  const minor = +m[2], patch = +(m[3] || 0);
  if (minor < 17) return 8; if (minor === 17) return 17;
  if (minor < 20 || (minor === 20 && patch < 5)) return 17; return 21;
}
async function javaMajorFor(mc) {
  try { const m = await manifest(); const v = m.versions.find(x => x.id === mc); if (v) { const vj = await getJSON(v.url); if (vj.javaVersion) return vj.javaVersion.majorVersion; } } catch {}
  return fallbackJava(mc);
}
async function ensureJava(major) {
  const dir = path.join(root, 'redland-java', String(major));
  let j = fs.existsSync(dir) && findJava(dir); if (j) return j;
  const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x64', ext = process.platform === 'win32' ? 'zip' : 'tar.gz';
  const tmp = path.join(os.tmpdir(), `redland-java-${major}.${ext}`);
  let last = -1;
  await downloadTo(`https://api.adoptium.net/v3/binary/latest/${major}/ga/${osName}/${arch}/jre/hotspot/normal/eclipse`, tmp, (g, t) => {
    const pct = t ? Math.round(g / t * 100) : 0; if (pct !== last) { last = pct; send('launcher:progress', { label: `دانلود Java ${major} (فقط یک‌بار)`, pct }); }
  });
  send('launcher:progress', { label: 'نصب Java ...', pct: 100 });
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  if (ext === 'zip') await run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${tmp.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}' -Force`]);
  else await run('tar', ['-xzf', tmp, '-C', dir]);
  try { fs.unlinkSync(tmp); } catch {}
  j = findJava(dir);
  if (!j) throw new Error('نصب Java ناموفق بود. از تنظیمات، مسیر Java را دستی انتخاب کن.');
  if (process.platform !== 'win32') fs.chmodSync(j, 0o755);
  return j;
}

/* ---------- Fabric ---------- */
async function ensureFabric(mc) {
  send('launcher:progress', { label: 'آماده‌سازی Fabric ...', pct: 0 });
  const list = await getJSON(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}`);
  if (!list.length) throw new Error(`Fabric برای نسخه ${mc} موجود نیست.`);
  const pick = list.find(x => x.loader.stable) || list[0];
  const id = `fabric-loader-${pick.loader.version}-${mc}`, file = path.join(root, 'versions', id, id + '.json');
  if (!fs.existsSync(file)) jwrite(file, await getJSON(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}/${pick.loader.version}/profile/json`));
  return id;
}

/* ---------- Microsoft و آفلاین ---------- */
ipcMain.handle('launcher:microsoftLogin', async () => {
  const xbox = await new Auth('select_account').launch('electron');
  const token = await xbox.getMinecraft();
  if (!token || !token.profile || !token.mcToken) throw new Error('این حساب Minecraft Java ندارد یا ورود کامل نشد.');
  return { name: token.profile.name, authorization: token.mclc() };
});
// UUID ثابت برای حالت آفلاین (مثل خود ماینکرفت) تا اینونتوری و دیتای سرور هر بار نپره
function offlineAuth(name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name).digest(); h[6] = (h[6] & 0x0f) | 0x30; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString('hex'), uuid = `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  return { access_token: uuid, client_token: uuid, uuid, name, user_properties: '{}', meta: { type: 'mojang', demo: false } };
}


/* ---------- REDLAND Boost (افزایش FPS) ---------- */
const BOOST_MODS = [['sodium', 'sodium'], ['lithium', 'lithium'], ['ferrite-core', 'ferritecore'], ['immediatelyfast', 'immediatelyfast'], ['entityculling', 'entityculling'], ['modernfix', 'modernfix']];
const AIKAR = ['-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=200', '-XX:+UnlockExperimentalVMOptions', '-XX:+DisableExplicitGC', '-XX:G1NewSizePercent=30', '-XX:G1MaxNewSizePercent=40', '-XX:G1HeapRegionSize=8M', '-XX:G1ReservePercent=20', '-XX:G1HeapWastePercent=5', '-XX:G1MixedGCCountTarget=4', '-XX:InitiatingHeapOccupancyPercent=15', '-XX:G1MixedGCLiveThresholdPercent=90', '-XX:G1RSetUpdatingPauseTimePercent=5', '-XX:SurvivorRatio=32', '-XX:+PerfDisableSharedMem', '-XX:MaxTenuringThreshold=1'];
const PRESETS = {
  low:  { rd: 6,  sd: 5,  particles: 2, fast: true,  shadows: 'false', blend: 0, ao: false, clouds: 'false', scale: '0.5' },
  mid:  { rd: 10, sd: 8,  particles: 1, fast: true,  shadows: 'false', blend: 1, ao: true,  clouds: null,    scale: '0.75' },
  high: { rd: 12, sd: 10, particles: 1, fast: false, shadows: 'true',  blend: 2, ao: true,  clouds: null,    scale: '1.0' }
};
const norm = x => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
function applyOptions(preset) {
  const f = path.join(root, 'options.txt');
  if (!fs.existsSync(f)) return { ok: false, why: 'فایل options.txt هنوز ساخته نشده؛ یک‌بار بازی را اجرا و ببند، بعد دوباره Boost را بزن.' };
  const bak = f + '.redland-backup'; if (!fs.existsSync(bak)) fs.copyFileSync(f, bak);
  const P = PRESETS[preset] || PRESETS.mid, raw = fs.readFileSync(f, 'utf8'), lines = raw.split(/\r?\n/), idx = new Map();
  lines.forEach((l, i) => { const k = l.indexOf(':'); if (k > 0) idx.set(l.slice(0, k), i); });
  const get = k => idx.has(k) ? lines[idx.get(k)].slice(k.length + 1) : null;
  const set = (k, v, create) => { if (idx.has(k)) { const q = /^".*"$/.test(get(k)); lines[idx.get(k)] = k + ':' + (q ? '"' + v + '"' : v); } else if (create) { idx.set(k, lines.length); lines.push(k + ':' + v); } };
  set('renderDistance', P.rd, true); if (idx.has('simulationDistance')) set('simulationDistance', P.sd);
  set('maxFps', '260', true); set('enableVsync', 'false', true);
  if (P.fast) {
    if (idx.has('graphicsMode')) set('graphicsMode', /^"?\d"?$/.test(get('graphicsMode')) ? '0' : 'fast');
    else if (idx.has('fancyGraphics')) set('fancyGraphics', 'false');
  }
  if (idx.has('particles')) set('particles', /^"?\d"?$/.test(get('particles')) ? String(P.particles) : (P.particles === 2 ? 'minimal' : 'decreased'));
  if (idx.has('entityShadows')) set('entityShadows', P.shadows);
  if (idx.has('biomeBlendRadius')) set('biomeBlendRadius', P.blend);
  if (idx.has('ao')) set('ao', /^"?(true|false)"?$/.test(get('ao')) ? String(P.ao) : (P.ao ? '2' : '0'));
  if (P.clouds && idx.has('renderClouds') && /^"?(true|false|fast)"?$/.test(get('renderClouds'))) set('renderClouds', P.clouds);
  if (idx.has('entityDistanceScaling')) set('entityDistanceScaling', P.scale);
  const out = lines.join('\n'); if (out !== raw) fs.writeFileSync(f, out);
  return { ok: true };
}
async function boostModVersion(slug, mc) {
  const q = 'game_versions=' + encodeURIComponent(JSON.stringify([mc])) + '&loaders=' + encodeURIComponent(JSON.stringify(['fabric']));
  const vs = await getJSON(`${MR}/project/${slug}/version?${q}`);
  return vs[0] || null;
}
async function ensureBoostMods(mc) {
  const dir = path.join(root, 'redland-boost', mc); fs.mkdirSync(dir, { recursive: true });
  const modsDir = path.join(root, 'mods');
  const have = () => [...(fs.existsSync(modsDir) ? fs.readdirSync(modsDir) : []), ...fs.readdirSync(dir)].map(norm).join('|');
  const added = [];
  let n = 0;
  for (const [slug, token] of BOOST_MODS) {
    n++; send('launcher:progress', { label: `آماده‌سازی مودهای عملکرد (${n}/${BOOST_MODS.length}) ...`, pct: Math.round(n / BOOST_MODS.length * 100) });
    if (have().includes(token)) continue;
    try {
      const v = await boostModVersion(slug, mc); if (!v) continue;
      const f = v.files.find(x => x.primary) || v.files[0];
      await downloadTo(f.url, path.join(dir, path.basename(f.filename))); added.push(f.filename);
      for (const d of v.dependencies || []) {
        if (d.dependency_type !== 'required' || !d.project_id) continue;
        try {
          const pr = await getJSON(`${MR}/project/${d.project_id}`); const tk = norm(pr.slug);
          if (have().includes(tk)) continue;
          const dv = await boostModVersion(pr.slug, mc); if (!dv) continue;
          const df = dv.files.find(x => x.primary) || dv.files[0];
          await downloadTo(df.url, path.join(dir, path.basename(df.filename)));
        } catch {}
      }
    } catch (e) { send('launcher:log', `Boost: ${slug} برای ${mc} نصب نشد (${e.message})`); }
  }
  return fs.readdirSync(dir).filter(x => x.endsWith('.jar')).map(x => path.join(dir, x));
}
function setGpuPref(javaPath) {
  if (process.platform !== 'win32') return;
  for (const p of new Set([javaPath, javaPath.replace(/javaw\.exe$/i, 'java.exe')]))
    try { execFile('reg', ['add', 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences', '/v', p, '/t', 'REG_SZ', '/d', 'GpuPreference=2;', '/f'], { windowsHide: true }, () => {}); } catch {}
}
ipcMain.handle('boost:system', async () => {
  let gpu = 'نامشخص';
  try { const g = await app.getGPUInfo('basic'); const d = (g.gpuDevice || []).find(x => x.active) || (g.gpuDevice || [])[0]; if (d) { const v = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x8086: 'Intel' }[d.vendorId] || ('0x' + Number(d.vendorId).toString(16)); gpu = v + (g.auxAttributes && g.auxAttributes.glRenderer ? ' · ' + g.auxAttributes.glRenderer : ''); } } catch {}
  const cores = os.cpus().length, ram = Math.round(os.totalmem() / 1073741824), discrete = /NVIDIA|AMD/.test(gpu);
  const rec = cores >= 8 && ram >= 16 && discrete ? 'high' : (cores >= 4 && ram >= 8 ? 'mid' : 'low');
  const f = path.join(root, 'options.txt');
  return { cores, ram, gpu, rec, hasOptions: fs.existsSync(f), hasBackup: fs.existsSync(f + '.redland-backup') };
});
ipcMain.handle('boost:apply', (_e, preset) => applyOptions(preset));
ipcMain.handle('boost:restore', () => {
  const f = path.join(root, 'options.txt'), bak = f + '.redland-backup';
  if (!fs.existsSync(bak)) return { ok: false, why: 'نسخه پشتیبانی پیدا نشد.' };
  fs.copyFileSync(bak, f); return { ok: true };
});

/* ---------- اجرا ---------- */
ipcMain.handle('launcher:launch', async (_e, d) => {
  if (running) throw new Error('بازی در حال اجراست.');
  running = true;
  try {
    let version = cleanName(d.version);
    if (!version || version === 'latest-release') version = (await manifest()).latest.release;
    const name = String(d.name || '').trim();
    if (d.kind !== 'microsoft' && !/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('نام باید ۳ تا ۱۶ حرف انگلیسی/عدد/آندرلاین باشد.');
    let authorization;
    if (d.kind === 'microsoft') { if (!d.auth || !d.auth.authorization) throw new Error('ابتدا با Microsoft وارد شو.'); authorization = d.auth.authorization; }
    else authorization = offlineAuth(name);
    fs.mkdirSync(root, { recursive: true });

    const info = describe(version), ver = {};
    const boostOn = !!(d.boost && d.boost.on);
    const wantFabric = d.loader === 'fabric' || (boostOn && !info.custom);       // Boost روی نسخه‌ی ساده خودش Fabric می‌گذارد
    if (info.custom) { ver.number = info.mc; ver.custom = version; }            // Forge / Fabric / NeoForge نصب‌شده
    else if (wantFabric) { ver.number = version; ver.custom = await ensureFabric(version); info.mc = version; info.loader = 'fabric'; }
    else ver.number = version;
    ver.type = /^\d+(\.\d+)+$/.test(ver.number) ? 'release' : 'snapshot';

    const javaPath = d.javaPath || await ensureJava(await javaMajorFor(info.mc));
    const ram = Math.max(2, Math.min(64, Number(d.ram) || 4));
    const launcher = new Client();
    launcher.on('debug', e => send('launcher:log', String(e)));
    launcher.on('data', e => send('launcher:log', String(e)));
    launcher.on('arguments', args => { try { fixGameArgs(args, { name: authorization.name, auth: authorization, root, number: ver.number, custom: ver.custom, type: ver.type }, m => send('launcher:log', m)); } catch (e) { send('launcher:log', 'بررسی آرگومان‌ها: ' + e.message); } });
    launcher.on('progress', e => send('launcher:progress', e));
    launcher.on('download-status', e => send('launcher:dl', e));
    launcher.on('close', code => { running = false; send('launcher:closed', code); });
    const customArgs = ['-Dfile.encoding=UTF-8'];
    if (boostOn) {
      let preset = d.boost.preset; if (!PRESETS[preset]) preset = 'mid';
      customArgs.push(...AIKAR);
      const r = applyOptions(preset); send('launcher:log', 'Boost: ' + (r.ok ? 'تنظیمات گرافیک بهینه شد (' + preset + ')' : r.why));
      if (info.loader === 'fabric') {
        try { const jars = await ensureBoostMods(info.mc); if (jars.length) { customArgs.push('-Dfabric.addMods=' + jars.join(path.delimiter)); send('launcher:log', `Boost: ${jars.length} مود عملکرد فعال شد`); } } catch (e) { send('launcher:log', 'Boost mods: ' + e.message); }
      } else send('launcher:log', 'Boost: این نسخه Fabric نیست؛ فقط تنظیمات بازی و Java بهینه شد.');
      setGpuPref(javaPath);
    }
    const opts = { authorization, root, javaPath, version: ver, memory: { max: `${ram}G`, min: boostOn ? `${Math.max(2, Math.floor(ram / 2))}G` : '1G' }, customArgs };
    if (d.server) { const [host, port] = String(d.server).split(':'); opts.server = { host, port: port || '25565' }; }
    send('launcher:status', `آماده‌سازی ${version} ...`);
    const proc = await launcher.launch(opts);
    if (!proc) throw new Error('اجرای بازی ناموفق بود؛ گزارش اجرا را ببین.');
    if (boostOn) { try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_HIGH); } catch {} }
    send('launcher:status', 'بازی در حال اجراست ✅');
    return { started: true };
  } catch (e) { running = false; throw e; }
});
