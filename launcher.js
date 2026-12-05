const $ = id => document.getElementById(id);
const RL = window.RL = { allVersions: [], installed: [], latest: '', auth: null, javaPath: '', sys: null };
let toastTimer, busy = false, logLines = [], saveTimer;
let SET = { global: {}, per: {} };
const NOTE_OFF = 'آفلاین: نام بازیکن از حساب ردلند می‌آید. برای تک‌نفره و سرورهایی که online-mode=false دارند (کرک). روی سرورهای پریمیوم کار نمی‌کند.';
const NOTE_ON = 'پریمیوم: ورود رسمی Microsoft و داشتن Minecraft Java لازم است.';
const clean = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3800); }
function log(m) { String(m).split('\n').forEach(l => l.trim() && logLines.push(l)); logLines = logLines.slice(-200); const b = $('logBox'); b.textContent = logLines.join('\n'); b.scrollTop = b.scrollHeight; }
const kind = () => document.querySelector('input[name="account"]:checked').value;
const infoOf = id => RL.installed.find(v => v.id === id);
const pkey = () => RLAcct.user ? 'u:' + RLAcct.user.id : 'guest';
const per = () => (SET.per[pkey()] = SET.per[pkey()] || {});
const playerName = () => kind() === 'microsoft' ? ((RL.auth && RL.auth.name) || '') : (RLAcct.name || '');
const boostPreset = () => { const v = $('boostPreset').value; return v === 'auto' ? ((RL.sys && RL.sys.rec) || 'mid') : v; };
function cfg() { return { name: playerName(), version: $('versionSelect').value, loader: $('loader').value, ram: $('ram').value, kind: kind(), auth: RL.auth, javaPath: RL.javaPath, server: $('server').value.trim(), boost: { on: !!per().boostOn, preset: boostPreset() } }; }
RL.current = () => {
  const c = cfg(), i = infoOf(c.version);
  if (i && i.custom) return { mc: i.mc, loader: i.loader };
  return { mc: c.version === 'latest-release' ? RL.latest : c.version, loader: (c.loader === 'fabric' || c.boost.on) ? 'fabric' : 'vanilla' };
};
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    SET.global = { showSnap: $('showSnap').checked, javaPath: RL.javaPath, kind: kind(), lastKey: pkey() };
    Object.assign(per(), { version: $('versionSelect').value, loader: $('loader').value, ram: $('ram').value, server: $('server').value.trim(), preset: $('boostPreset').value });
    window.redland.setSettings(SET);
  }, 400);
}
function refresh() {
  const c = cfg(), ms = c.kind === 'microsoft', i = infoOf(c.version), custom = i && i.custom, nm = c.name;
  $('loader').disabled = !!custom; if (custom) $('loader').value = 'vanilla';
  $('playerName').value = nm; $('skin').textContent = (nm || 'R').slice(0, 1).toUpperCase();
  $('pbLock').textContent = nm ? '🔒' : '👤'; $('pbUser').classList.toggle('empty', !nm);
  $('ramValue').textContent = c.ram;
  $('authNote').textContent = ms ? NOTE_ON : NOTE_OFF;
  $('msLogin').textContent = RL.auth ? `✔ متصل: ${RL.auth.name} (کلیک برای تغییر)` : 'ورود با حساب Microsoft ↗';
  renderBoost(); save();
}
function fillVersions() {
  const sel = $('versionSelect'), cur = sel.value, snap = $('showSnap').checked; sel.innerHTML = '';
  const grp = l => { const g = document.createElement('optgroup'); g.label = l; sel.append(g); return g; };
  const opt = (g, v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; g.append(o); };
  const official = new Set(RL.allVersions.map(v => v.id));
  opt(grp('پیشنهادی'), 'latest-release', 'آخرین نسخه پایدار' + (RL.latest ? ' · ' + RL.latest : ''));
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
    const s = document.createElement('span'); s.textContent = `${p.version} · ${p.loader} · ${p.ram}GB`;
    const u = document.createElement('button'); u.className = 'ghost sm'; u.textContent = 'انتخاب';
    u.onclick = () => { if (![...$('versionSelect').options].some(o => o.value === p.version)) { const o = document.createElement('option'); o.value = p.version; o.textContent = p.version; $('versionSelect').append(o); } $('versionSelect').value = p.version; $('loader').value = p.loader === 'fabric' ? 'fabric' : 'vanilla'; $('ram').value = p.ram; refresh(); toast('پروفایل بارگذاری شد'); };
    const d = document.createElement('button'); d.className = 'ghost sm'; d.textContent = '×'; d.onclick = async () => { await window.redland.removeProfile(p.id); loadProfiles(); };
    el.append(s, u, d); box.append(el);
  });
}

/* ---- ناوبری و تنظیمات ---- */
document.querySelectorAll('.nav').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.nav').forEach(x => x.classList.remove('active')); b.classList.add('active');
  document.querySelectorAll('.view').forEach(v => v.classList.remove('show')); $('view-' + b.dataset.view).classList.add('show');
  if (b.dataset.view === 'mods' && window.RLMods) window.RLMods.onShow();
  if (b.dataset.view === 'voice' && window.RLVoice) window.RLVoice.onShow();
}));
function openSettings(tab) { $('setModal').hidden = false; setTab(tab || 'rl'); if (!RL.sys) loadSys(); }
function setTab(t) { document.querySelectorAll('#setTabs button').forEach(b => b.classList.toggle('on', b.dataset.p === t)); $('pane-rl').hidden = t !== 'rl'; $('pane-gen').hidden = t !== 'gen'; }
window.openSettings = openSettings;
document.querySelectorAll('#setTabs button').forEach(b => b.onclick = () => setTab(b.dataset.p));
$('logToggle').onclick = () => { const b = $('logBox'); b.hidden = !b.hidden; $('logToggle').textContent = (b.hidden ? '▾' : '▴') + ' گزارش اجرا'; };
$('openSettings').onclick = () => openSettings('rl');
$('pbUser').onclick = () => { if (!playerName() && kind() === 'offline') openSettings('rl'); };
$('setClose').onclick = () => { $('setModal').hidden = true; };
$('setModal').addEventListener('mousedown', e => { if (e.target.id === 'setModal') $('setModal').hidden = true; });
['ram', 'versionSelect', 'loader', 'server', 'boostPreset'].forEach(i => $(i).addEventListener('input', refresh));
$('showSnap').onchange = () => { fillVersions(); refresh(); };
document.querySelectorAll('input[name="account"]').forEach(r => r.onchange = () => { RL.auth = null; refresh(); });
$('pickJava').onclick = async () => { RL.javaPath = await window.redland.pickJava() || RL.javaPath; $('javaPath').value = RL.javaPath; save(); };
$('clearJava').onclick = () => { RL.javaPath = ''; $('javaPath').value = ''; save(); };
$('redlandServer').onclick = () => { $('server').value = 'redlandsmp.ir'; refresh(); toast('بازی مستقیم وارد redlandsmp.ir می‌شه'); };
$('openRoot').onclick = () => window.redland.openFolder('');
$('saveProfile').onclick = async () => { await window.redland.addProfile(cfg()); loadProfiles(); toast('ذخیره شد'); };
async function msLogin() {
  const b = $('msLogin'); try { b.disabled = true; b.textContent = 'در انتظار ورود ...'; RL.auth = await window.redland.microsoftLogin(); toast('حساب Microsoft متصل شد'); return true; }
  catch (e) { toast('ورود ناموفق: ' + clean(e)); return false; } finally { b.disabled = false; refresh(); }
}
$('msLogin').onclick = msLogin;

/* ---- حساب ردلند ---- */
function renderAcct() {
  const u = RLAcct.user, n = RLAcct.name;
  $('acctOut').hidden = !!u; $('acctIn').hidden = !u;
  if (u) {
    $('acName').textContent = n || 'نام ثبت نشده'; $('acMail').textContent = u.email || ''; $('acAv').textContent = (n || u.email || 'R').slice(0, 1).toUpperCase();
    $('acSetBox').hidden = !!n;
  }
}
function applyPer() {
  const p = per();
  if (p.version && [...$('versionSelect').options].some(o => o.value === p.version)) $('versionSelect').value = p.version;
  if (p.loader) $('loader').value = p.loader; if (p.ram) $('ram').value = p.ram; $('server').value = p.server || ''; $('boostPreset').value = p.preset || 'auto';
}
RLAcct.onChange(() => { renderAcct(); applyPer(); refresh(); if (window.RLVoice && window.RLVoice.syncName) window.RLVoice.syncName(); });
$('acLogin').onclick = async () => {
  const b = $('acLogin'); $('acMsg').textContent = '';
  try { b.disabled = true; b.textContent = 'در حال ورود ...'; await RLAcct.login($('acEmail').value, $('acPass').value); $('acPass').value = ''; toast(RLAcct.name ? 'وارد شدی؛ نام بازیکن: ' + RLAcct.name : 'وارد شدی؛ حالا نام ماینکرفتت را ثبت کن.'); }
  catch (e) { $('acMsg').textContent = clean(e); } finally { b.disabled = false; b.textContent = 'ورود'; }
};
$('acPass').addEventListener('keydown', e => { if (e.key === 'Enter') $('acLogin').click(); });
$('acLogout').onclick = async () => { await RLAcct.logout(); toast('از حساب خارج شدی'); };
$('acSignup').onclick = () => window.redland.openExternal('https://redlandsmp.ir');
$('acSetBtn').onclick = async () => { try { await RLAcct.setName($('acSetName').value); toast('نام ثبت شد: ' + RLAcct.name); } catch (e) { $('acMsg').textContent = clean(e); } };

/* ---- REDLAND Boost ---- */
const PNAME = { low: 'ضعیف', mid: 'متوسط', high: 'قوی' };
async function loadSys() {
  try { RL.sys = await window.redland.boostSystem(); $('boostSys').textContent = `CPU: ${RL.sys.cores} هسته · RAM: ${RL.sys.ram}GB · GPU: ${RL.sys.gpu} · پروفایل پیشنهادی: ${PNAME[RL.sys.rec]}`; }
  catch { $('boostSys').textContent = 'اطلاعات سیستم در دسترس نیست.'; }
}
function renderBoost() {
  const on = !!per().boostOn;
  $('boostState').textContent = on ? 'فعال ✅' : 'خاموش'; $('boostState').classList.toggle('on', on);
  $('boostBtn').textContent = on ? '✔ Boost فعال است (کلیک برای خاموش کردن)' : '🚀 فعال‌سازی Boost'; $('boostBtn').classList.toggle('on', on);
  $('playBtn').classList.toggle('boosted', on);
}
$('boostBtn').onclick = async () => {
  const p = per(); p.boostOn = !p.boostOn; renderBoost(); refresh();
  if (p.boostOn) {
    if (!RL.sys) await loadSys();
    let r = { ok: false, why: '' }; try { r = await window.redland.boostApply(boostPreset()); } catch (e) { r.why = clean(e); }
    toast(r.ok ? 'Boost فعال شد؛ تنظیمات گرافیک بهینه شد. موقع اجرا مودها و Java هم بهینه می‌شوند.' : 'Boost فعال شد. ' + (r.why || ''));
  } else toast('Boost خاموش شد.');
};
$('boostRestore').onclick = async () => { const r = await window.redland.boostRestore(); toast(r.ok ? 'تنظیمات گرافیک قبلی برگشت.' : r.why); };

/* ---- اجرا ---- */
function setBusy(b, text) { busy = b; $('playBtn').disabled = b; $('playBtn').textContent = b ? (text || 'در حال اجرا ...') : '▶ بازی'; }
function setProgress(text, pct) {
  $('progressArea').classList.add('show'); if (text) $('progressText').textContent = text;
  const p = $('progressBar'); if (pct == null) { p.parentNode.classList.add('indet'); $('progressPct').textContent = ''; } else { p.parentNode.classList.remove('indet'); p.style.width = pct + '%'; $('progressPct').textContent = pct + '%'; }
}
$('playBtn').onclick = async () => {
  if (busy) return;
  try {
    if (kind() === 'microsoft') { if (!RL.auth && !(await msLogin())) return; }
    else if (!RLAcct.user) { toast('برای بازی با نام دلخواه، اول وارد حساب ردلند شو (یا در سایت ثبت‌نام کن).'); openSettings('rl'); return; }
    else if (!RLAcct.name) { toast('نام ماینکرفت حسابت ثبت نشده؛ همین‌جا ثبتش کن.'); openSettings('rl'); return; }
    setBusy(true, 'در حال آماده‌سازی ...'); setProgress('آماده‌سازی ...', null); log('— شروع اجرا با نام ' + playerName() + ' —');
    await window.redland.launch(cfg()); setBusy(true, 'در حال اجرا ...');
  } catch (e) { setBusy(false); $('progressArea').classList.remove('show'); toast(clean(e)); log('خطا: ' + clean(e)); }
};
const TYPES = { assets: 'دانلود منابع بازی', classes: 'دانلود کتابخانه‌ها', natives: 'فایل‌های سیستمی', 'classes-custom': 'کتابخانه‌های لودر', 'classes-maven-custom': 'کتابخانه‌های لودر', forge: 'نصب Forge' };
window.redland.on('launcher:status', s => { setProgress(s, null); log(s); });
window.redland.on('launcher:log', log);
window.redland.on('launcher:progress', p => {
  if (!p) return; if (p.label) return setProgress(p.label, p.pct);
  const t = Number(p.total) || 0, k = Number(p.task) || 0; setProgress(TYPES[p.type] || p.type || 'در حال دانلود', t ? Math.min(100, Math.round(k / t * 100)) : null);
});
window.redland.on('launcher:dl', d => { if (d && d.name) $('progressText').textContent = 'دانلود ' + String(d.name).split('/').pop(); });
window.redland.on('launcher:closed', code => {
  setBusy(false); $('progressArea').classList.remove('show');
  if (code && code !== 0) { toast('بازی با خطا بسته شد (کد ' + code + '). گزارش اجرا را ببین.'); $('logBox').hidden = false; } else toast('بازی بسته شد');
});
window.redland.on('launcher:error', e => { setBusy(false); $('progressArea').classList.remove('show'); toast(clean(e)); log('خطا: ' + clean(e)); $('logBox').hidden = false; });

async function serverStatus() {
  try {
    const j = await (await fetch('https://api.mcstatus.io/v2/status/java/redlandsmp.ir')).json();
    if (j.online) { $('srvDot').className = 'dot on'; $('srvStat').textContent = `آنلاین · ${j.players ? j.players.online : 0}/${j.players ? j.players.max : '?'} بازیکن` + (j.version ? ' · ' + j.version.name_clean : ''); }
    else { $('srvDot').className = 'dot off'; $('srvStat').textContent = 'آفلاین'; }
  } catch { $('srvStat').textContent = 'وضعیت نامشخص'; }
}

(async () => {
  const [s, st] = await Promise.all([window.redland.getSettings(), window.redland.storage()]);
  if (s && s.per) SET = { global: s.global || {}, per: s.per };
  $('rootPath').textContent = st.root; $('ram').max = Math.max(4, Math.min(32, Math.floor(st.totalGB * 0.75)));
  const g = SET.global || {};
  if (g.javaPath) { RL.javaPath = g.javaPath; $('javaPath').value = g.javaPath; }
  $('showSnap').checked = !!g.showSnap; if (g.kind) document.querySelector(`input[name="account"][value="${g.kind}"]`).checked = true;
  await Promise.all([loadVersions(), loadProfiles()]);
  await RLAcct.init(); renderAcct(); applyPer(); refresh(); serverStatus(); loadSys();
  log('پوشه ماینکرفت: ' + st.root);
})();
