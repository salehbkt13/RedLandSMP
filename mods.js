window.RLMods = (() => {
  const $ = id => document.getElementById(id), R = window.redland;
  let type = 'mod', mode = 'lib', offset = 0, loading = false, web = null, ready = false;
  const done = new Set();
  const folder = t => t === 'resourcepack' ? 'resourcepacks' : t === 'shader' ? 'shaderpacks' : 'mods';
  const tname = { mod: 'مود', resourcepack: 'ریسورس‌پک', shader: 'شیدر' };
  const clean = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n || 0);
  const ver = () => $('mVer').value, loader = () => $('mLoader').value;

  function fillSelectors() {
    const cur = window.RL.current(), sel = $('mVer'), keep = sel.value || cur.mc;
    const ids = new Set(window.RL.allVersions.filter(v => v.type === 'release').map(v => v.id)); if (cur.mc) ids.add(cur.mc);
    sel.innerHTML = ''; [...ids].forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; sel.append(o); });
    sel.value = ids.has(keep) ? keep : (cur.mc || [...ids][0]);
    if (['fabric', 'forge', 'neoforge', 'quilt'].includes(cur.loader)) $('mLoader').value = cur.loader;
  }
  function updateUI() {
    $('mLoader').hidden = type !== 'mod';
    $('mTarget').textContent = `نصب برای: Minecraft ${ver()}${type === 'mod' ? ' · ' + loader() : ''} — فقط نسخه‌ی سازگار دانلود می‌شه.`;
    $('mFilters').hidden = mode === 'mine'; $('mFilters').style.display = mode === 'web' ? 'none' : '';
    $('mTarget').hidden = mode === 'mine';
  }
  function setMode(m) {
    mode = m; document.querySelectorAll('#mMode button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    $('mLib').hidden = m !== 'lib'; $('mWeb').hidden = m !== 'web'; $('mMine').hidden = m !== 'mine';
    if (m === 'web') openWeb(false); if (m === 'mine') loadInstalled(); if (m === 'lib' && !$('mGrid').children.length) search(true);
    updateUI();
  }
  function setType(t) {
    type = t; document.querySelectorAll('#mTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    R.setWebType(t); updateUI();
    if (mode === 'lib') search(true); if (mode === 'web') openWeb(true); if (mode === 'mine') loadInstalled();
  }

  async function search(reset) {
    if (loading) return; loading = true; const grid = $('mGrid');
    if (reset) { offset = 0; grid.innerHTML = '<div class="empty">در حال دریافت از Modrinth ...</div>'; }
    try {
      const r = await R.modSearch({ query: $('mQuery').value.trim(), type, version: ver(), loader: loader(), offset });
      if (reset) grid.innerHTML = '';
      if (!r.hits.length && reset) grid.innerHTML = '<div class="empty">چیزی برای این نسخه/لودر پیدا نشد. نسخه یا لودر دیگری امتحان کن.</div>';
      r.hits.forEach(m => grid.append(card(m)));
      offset += r.hits.length; $('mMore').hidden = offset >= r.total;
    } catch (e) { if (reset) grid.innerHTML = '<div class="empty">اتصال به Modrinth برقرار نشد. اینترنت را چک کن.</div>'; else toast(clean(e)); }
    loading = false;
  }
  function card(m) {
    const el = document.createElement('div'); el.className = 'm-card';
    const img = document.createElement('img'); img.src = m.icon || 'icon.png'; img.alt = ''; img.onerror = () => { img.src = 'icon.png'; };
    const body = document.createElement('div'); body.className = 'm-body';
    const t = document.createElement('b'); t.textContent = m.title;
    const a = document.createElement('small'); a.textContent = 'از ' + m.author + ' · ⬇ ' + fmt(m.downloads);
    const p = document.createElement('p'); p.textContent = m.desc;
    const tags = document.createElement('div'); tags.className = 'tags'; m.tags.forEach(x => { const s = document.createElement('span'); s.textContent = x; tags.append(s); });
    body.append(t, a, p, tags);
    const b = document.createElement('button'); b.className = 'primary'; b.textContent = done.has(m.id) ? '✓ نصب شد' : 'نصب';
    if (done.has(m.id)) b.disabled = true;
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'در حال دانلود ...';
      try { const x = await R.modInstall({ id: m.id, type, version: ver(), loader: type === 'mod' ? loader() : undefined }); done.add(m.id); b.textContent = '✓ نصب شد'; toast(`${m.title} نصب شد` + (x.installed.length > 1 ? ` (+${x.installed.length - 1} وابستگی)` : '')); }
      catch (e) { b.disabled = false; b.textContent = 'نصب'; toast(clean(e)); }
    };
    el.append(img, body, b); return el;
  }

  async function loadInstalled() {
    const k = folder(type), files = await R.listFiles(k), box = $('mInstalled'); box.innerHTML = '';
    if (!files.length) { box.innerHTML = `<div class="empty">هیچ ${tname[type]}ی نصب نشده.</div>`; return; }
    files.sort().forEach(f => {
      const off = /\.disabled$/i.test(f), el = document.createElement('div'); el.className = 'row' + (off ? ' off' : '');
      const s = document.createElement('span'); s.textContent = f.replace(/\.disabled$/i, ''); s.dir = 'ltr';
      const t = document.createElement('button'); t.className = 'ghost sm'; t.textContent = off ? 'فعال‌سازی' : 'غیرفعال'; t.onclick = async () => { await R.toggleFile(k, f); loadInstalled(); };
      const d = document.createElement('button'); d.className = 'ghost sm'; d.textContent = 'حذف'; d.onclick = async () => { await R.removeFile(k, f); loadInstalled(); };
      el.append(s, t, d); box.append(el);
    });
  }

  function webUrl() {
    const base = 'https://modrinth.com/' + (type === 'mod' ? 'mods' : type === 'resourcepack' ? 'resourcepacks' : 'shaders');
    const q = ['v=' + encodeURIComponent(ver())]; if (type === 'mod') q.push('g=' + encodeURIComponent('categories:' + loader()));
    return base + '?' + q.join('&');
  }
  function openWeb(force) {
    if (!web) {
      web = document.createElement('webview'); web.setAttribute('partition', 'persist:modrinth'); web.setAttribute('src', webUrl()); $('wHost').append(web);
    } else if (force) web.loadURL(webUrl());
  }
  $('wBack').onclick = () => web && web.canGoBack() && web.goBack();
  $('wFwd').onclick = () => web && web.canGoForward() && web.goForward();
  $('wReload').onclick = () => web && web.reload();
  $('wFilter').onclick = () => { if (web) web.loadURL(webUrl()); };
  $('wExt').onclick = () => window.open(web ? web.getURL() : webUrl());

  document.querySelectorAll('#mTabs button').forEach(b => b.onclick = () => setType(b.dataset.t));
  document.querySelectorAll('#mMode button').forEach(b => b.onclick = () => setMode(b.dataset.m));
  $('mSearch').onclick = () => search(true); $('mMore').onclick = () => search(false);
  $('mQuery').addEventListener('keydown', e => { if (e.key === 'Enter') search(true); });
  $('mVer').onchange = $('mLoader').onchange = () => { updateUI(); if (mode === 'lib') search(true); if (mode === 'web') openWeb(true); };
  $('mAddFile').onclick = async () => { const r = await R.installFiles(folder(type)); if (r.count) { toast(r.count + ' فایل اضافه شد'); loadInstalled(); } };
  $('mOpen').onclick = () => R.openFolder(folder(type));
  R.on('mods:downloaded', d => { toast(d.ok ? `${d.name} نصب شد ✅` : (d.why || 'دانلود ناموفق بود')); if (mode === 'mine') loadInstalled(); });

  function onShow() { fillSelectors(); updateUI(); if (!ready) { ready = true; R.setWebType(type); search(true); } else if (mode === 'lib') search(true); }
  return { onShow };
})();
