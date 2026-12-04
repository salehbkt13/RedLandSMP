const $ = id => document.getElementById(id);
const RL = window.RL = { allVersions: [], installed: [], latest: '', auth: null, javaPath: '' };
let toastTimer, busy = false, logLines = [], saveTimer;
const NOTE_OFF = 'آفلاین: فقط نام انتخاب می‌کنی. برای تک‌نفره و سرورهایی که online-mode=false دارند (کرک). روی سرورهای پریمیوم کار نمی‌کند.';
const NOTE_ON = 'پریمیوم: ورود رسمی Microsoft و داشتن Minecraft Java لازم است.';
const clean = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600); }
function log(m) { String(m).split('\n').forEach(l => l.trim() && logLines.push(l)); logLines = logLines.slice(-200); const b = $('logBox'); b.textContent = logLines.join('\n'); b.scrollTop = b.scrollHeight; }
const kind = () => document.querySelector('input[name="account"]:checked').value;
const infoOf = id => RL.installed.find(v => v.id === id);
function cfg() { return { name: $('playerName').value.trim(), version: $('versionSelect').value, loader: $('loader').value, ram: $('ram').value, kind: kind(), auth: RL.auth, javaPath: RL.javaPath, server: $('server').value.trim() }; }
RL.current = () => {
  const c = cfg(), i = infoOf(c.version);
  if (i && i.custom) return { mc: i.mc, loader: i.loader };
  return { mc: c.version === 'latest-release' ? RL.latest : c.version, loader: c.loader === 'fabric' ? 'fabric' : 'vanilla' };
};
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { const c = cfg(); window.redland.setSettings({ name: c.name, version: c.version, loader: c.loader, ram: c.ram, kind: c.kind, server: c.server, javaPath: c.javaPath, showSnap: $('showSnap').checked }); }, 400); }
function refresh() {
  const c = cfg(), ms = c.kind === 'microsoft', i = infoOf(c.version), custom = i && i.custom;
  $('loader').disabled = !!custom; if (custom) $('loader').value = 'vanilla';
  $('skin').textContent = (c.name || 'R').slice(0, 1).toUpperCase();
  $('ramValue').textContent = c.ram;
  $('authNote').textContent = ms ? NOTE_ON : NOTE_OFF;
  $('msLogin').textContent = auth_text();
  $('playerName').disabled = ms && !!RL.auth;
  save();
}
function auth_text() { return RL.auth ? `✔ متصل: ${RL.auth.name} (کلیک برای تغییر)` : 'ورود با حساب Microsoft ↗'; }
function fillVersions() {
  const sel = $('versionSelect'), cur = sel.value, snap = $('showSnap').checked; sel.innerHTML = '';
  const grp = l => { const g = document.createElement('optgroup'); g.label = l; sel.append(g); return g; };
  const opt = (g, v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; g.append(o); };
  const official = new Set(RL.allVersions.map(v => v.id));
  const g0 = grp('پیشنهادی'); opt(g0, 'latest-release', 'آخرین نسخه پایدار' + (RL.latest ? ' · ' + RL.latest : ''));
  const custom = RL.installed.filter(v => v.custom || !official.has(v.id));
  if (custom.length) { const g = grp('نصب‌شده (Forge / Fabric / ...)'); custom.forEach(v => opt(g, v.id, `${v.id}${v.loader !== 'vanilla' ? ' · ' + v.loader : ''}`)); }
  const have = new Set(RL.installed.map(v => v.id));
  const g1 = grp('نسخه‌های رسمی'); RL.allVersions.filter(v => v.type === 'release').forEach(v => opt(g1, v.id, (have.has(v.id) ? '✔ ' : '') + v.id));
  if (snap) { const g2 = grp('اسنپ‌شات'); RL.allVersions.filter(v => v.type === 'snapshot').forEach(v => opt(g2, v.id, (have.has(v.id) ? '✔ ' : '') + v.id)); }
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
}
async function loadVersions() {
  try { RL.installed = await window.redland.installed(); } catch {}
  try { const r = await window.redland.versions(); RL.allVersions = r.versions; RL.latest = r.latest; } catch { toast('فهرست نسخه‌ها دریافت نشد؛ فقط نسخه‌های نصب‌شده نمایش داده می‌شن.'); }
  fillVersions();
}
async function loadProfiles() {
  const list = await window.redland.profiles(), box = $('profileList'); box.innerHTML = '';
  if (!list.length) { box.innerHTML = '<div class="empty">پروفایلی ذخیره نشده.</div>'; return; }
  list.forEach(p => {
    const el = document.createElement('div'); el.className = 'row';
    const s = document.createElement('span'); s.textContent = `${p.name} · ${p.version} · ${p.loader}`;
    const u = document.createElement('button'); u.className = 'ghost sm'; u.textContent = 'انتخاب';
    u.onclick = () => { $('playerName').value = p.name; if (![...$('versionSelect').options].some(o => o.value === p.version)) { const o = document.createElement('option'); o.value = p.version; o.textContent = p.version; $('versionSelect').append(o); } $('versionSelect').value = p.version; $('loader').value = p.loader === 'fabric' ? 'fabric' : 'vanilla'; $('ram').value = p.ram; document.querySelector(`input[name="account"][value="${p.kind}"]`).checked = true; RL.auth = null; refresh(); toast('پروفایل بارگذاری شد'); };
    const d = document.createElement('button'); d.className = 'ghost sm'; d.textContent = '×'; d.onclick = async () => { await window.redland.removeProfile(p.id); loadProfiles(); };
    el.append(s, u, d); box.append(el);
  });
}

/* ---- ناوبری ---- */
document.querySelectorAll('.nav').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.nav').forEach(x => x.classList.remove('active')); b.classList.add('active');
  document.querySelectorAll('.view').forEach(v => v.classList.remove('show')); $('view-' + b.dataset.view).classList.add('show');
  if (b.dataset.view === 'mods' && window.RLMods) window.RLMods.onShow();
  if (b.dataset.view === 'voice' && window.RLVoice) window.RLVoice.onShow();
}));
$('logToggle').onclick = () => { const b = $('logBox'); b.hidden = !b.hidden; $('logToggle').textContent = (b.hidden ? '▾' : '▴') + ' گزارش اجرا'; };
$('openSettings').onclick = () => { $('setModal').hidden = false; };
$('setClose').onclick = () => { $('setModal').hidden = true; };
$('setModal').addEventListener('mousedown', e => { if (e.target.id === 'setModal') $('setModal').hidden = true; });
['ram', 'playerName', 'versionSelect', 'loader', 'server'].forEach(i => $(i).addEventListener('input', refresh));
$('showSnap').onchange = () => { fillVersions(); refresh(); };
document.querySelectorAll('input[name="account"]').forEach(r => r.onchange = () => { RL.auth = null; refresh(); });
$('pickJava').onclick = async () => { RL.javaPath = await window.redland.pickJava() || RL.javaPath; $('javaPath').value = RL.javaPath; save(); };
$('clearJava').onclick = () => { RL.javaPath = ''; $('javaPath').value = ''; save(); };
$('redlandServer').onclick = () => { $('server').value = 'redlandsmp.ir'; refresh(); toast('بازی مستقیم وارد redlandsmp.ir می‌شه'); };
$('openRoot').onclick = () => window.redland.openFolder('');
$('saveProfile').onclick = async () => { await window.redland.addProfile(cfg()); loadProfiles(); toast('ذخیره شد'); };

async function msLogin() {
  const b = $('msLogin'); try { b.disabled = true; b.textContent = 'در انتظار ورود ...'; RL.auth = await window.redland.microsoftLogin(); $('playerName').value = RL.auth.name; toast('حساب Microsoft متصل شد'); return true; }
  catch (e) { toast('ورود ناموفق: ' + clean(e)); return false; } finally { b.disabled = false; refresh(); }
}
$('msLogin').onclick = msLogin;

/* ---- اجرا ---- */
function setBusy(b, text) { busy = b; $('playBtn').disabled = b; $('playBtn').textContent = b ? (text || 'در حال اجرا ...') : '▶ بازی'; }
function setProgress(text, pct) {
  $('progressArea').classList.add('show'); if (text) $('progressText').textContent = text;
  const p = $('progressBar'); if (pct == null) { p.parentNode.classList.add('indet'); $('progressPct').textContent = ''; } else { p.parentNode.classList.remove('indet'); p.style.width = pct + '%'; $('progressPct').textContent = pct + '%'; }
}
$('playBtn').onclick = async () => {
  if (busy) return;
  try {
    if (kind() === 'microsoft' && !RL.auth && !(await msLogin())) return;
    setBusy(true, 'در حال آماده‌سازی ...'); setProgress('آماده‌سازی ...', null); log('— شروع اجرا —');
    await window.redland.launch(cfg()); setBusy(true, 'در حال اجرا ...');
  } catch (e) { setBusy(false); $('progressArea').classList.remove('show'); toast(clean(e)); log('خطا: ' + clean(e)); }
};
const TYPES = { assets: 'دانلود منابع بازی', classes: 'دانلود کتابخانه‌ها', natives: 'فایل‌های سیستمی', 'classes-custom': 'کتابخانه‌های لودر', 'classes-maven-custom': 'کتابخانه‌های لودر', forge: 'نصب Forge' };
window.redland.on('launcher:status', s => { setProgress(s, null); log(s); });
window.redland.on('launcher:log', log);
window.redland.on('launcher:progress', p => {
  if (!p) return;
  if (p.label) return setProgress(p.label, p.pct);
  const t = Number(p.total) || 0, k = Number(p.task) || 0; setProgress(TYPES[p.type] || p.type || 'در حال دانلود', t ? Math.min(100, Math.round(k / t * 100)) : null);
});
window.redland.on('launcher:dl', d => { if (d && d.name) { $('progressText').textContent = 'دانلود ' + String(d.name).split('/').pop(); } });
window.redland.on('launcher:closed', code => {
  setBusy(false); $('progressArea').classList.remove('show');
  if (code && code !== 0) { toast('بازی با خطا بسته شد (کد ' + code + '). گزارش اجرا را ببین.'); $('logBox').hidden = false; } else toast('بازی بسته شد');
});
window.redland.on('launcher:error', e => { setBusy(false); $('progressArea').classList.remove('show'); toast(clean(e)); log('خطا: ' + clean(e)); $('logBox').hidden = false; });

/* ---- وضعیت سرور ---- */
async function serverStatus() {
  try {
    const r = await fetch('https://api.mcstatus.io/v2/status/java/redlandsmp.ir'); const j = await r.json();
    if (j.online) { $('srvDot').className = 'dot on'; $('srvStat').textContent = `آنلاین · ${j.players ? j.players.online : 0}/${j.players ? j.players.max : '?'} بازیکن` + (j.version ? ' · ' + j.version.name_clean : ''); }
    else { $('srvDot').className = 'dot off'; $('srvStat').textContent = 'آفلاین'; }
  } catch { $('srvStat').textContent = 'وضعیت نامشخص'; }
}

(async () => {
  const [s, st] = await Promise.all([window.redland.getSettings(), window.redland.storage()]);
  $('rootPath').textContent = st.root; $('ram').max = Math.max(4, Math.min(32, Math.floor(st.totalGB * 0.75)));
  if (s.name) $('playerName').value = s.name; else $('playerName').value = 'Player' + Math.floor(Math.random() * 900 + 100);
  if (s.ram) $('ram').value = s.ram; if (s.server) $('server').value = s.server; if (s.javaPath) { RL.javaPath = s.javaPath; $('javaPath').value = s.javaPath; }
  $('showSnap').checked = !!s.showSnap; if (s.kind) document.querySelector(`input[name="account"][value="${s.kind}"]`).checked = true;
  await Promise.all([loadVersions(), loadProfiles()]);
  if (s.version && [...$('versionSelect').options].some(o => o.value === s.version)) $('versionSelect').value = s.version;
  if (s.loader) $('loader').value = s.loader;
  refresh(); serverStatus(); log('پوشه ماینکرفت: ' + st.root);
})();
