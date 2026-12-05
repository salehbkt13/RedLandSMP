/* REDLAND Voice — WebRTC mesh + Supabase Realtime (سیگنالینگ) */
window.RLVoice = (() => {
  const $ = id => document.getElementById(id);
  const SB_URL = 'https://eubprnsoixtuxccdqapb.supabase.co';
  const SB_KEY = 'sb_publishable_IxyeZbGAdkU8lmEmPJCPyA_1RFAwqJm';
  const MAX = 8, LOUNGE = { code: 'PREDLANDLOUNGE', name: 'REDLAND Lounge' };
  // چند STUN مستقل + TURN رله (اگر شبکه NAT سخت داشته باشد یا گوگل فیلتر باشد، TURN تنها راه شنیدن صداست)
  const STUN = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.nextcloud.com:443', 'stun:stun.sipgate.net:3478', 'stun:global.stun.twilio.com:3478'];
  const TURN_DEFAULT = [{ urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp', 'turns:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }];
  function customTurn() {
    try { const v = (store.get('rl_turn') || '').trim(); if (!v) return []; const [u, user, cred] = v.split('|').map(x => x.trim()); if (!/^turns?:/i.test(u || '')) return []; return [{ urls: u, username: user || undefined, credential: cred || undefined }]; } catch { return []; }
  }
  const iceServers = () => [{ urls: STUN }, ...customTurn(), ...TURN_DEFAULT];
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', EMOJI = ['👍', '😂', '❤️', '🔥', '👏', '😮', '🎉', '😢'];
  const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => ALPHA[b % ALPHA.length]).join('');
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const msg = t => { $('vMsg').textContent = t || ''; if (t && window.toast) window.toast(t); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  let sb, lobby, ch, inited = false, permAsked = false;
  const me = { id: store.get('rl_uid') || (crypto.randomUUID ? crypto.randomUUID() : rnd(16)), name: '' };
  store.set('rl_uid', me.id);
  let room = null, members = new Map(), peers = new Map(), banned = new Set(), tiles = new Map(), first = true, joining = false;
  let localStream = null, micTrack = null, micId = '', spkId = '', screenStream = null;
  let muted = false, deaf = false, forced = false, hand = false, joinedAt = 0, ns = true, unread = 0, timerId = null, startedAt = 0;
  let ac = null, speakTimer = null; const meters = new Map(); const out = new Map();

  /* ---------- شروع ---------- */
  function init() {
    if (inited) return; inited = true;
    if (!window.supabase) { msg('کتابخانه ارتباط بارگذاری نشد.'); return; }
    sb = window.supabase.createClient(SB_URL, SB_KEY, { realtime: { params: { eventsPerSecond: 40 } } });
    lobby = sb.channel('rl-voice-lobby', { config: { presence: { key: me.id } } });
    lobby.on('presence', { event: 'sync' }, renderLobby).subscribe();
    renderLobby();
  }
  function renderLobby() {
    const rooms = new Map([[LOUNGE.code, { code: LOUNGE.code, name: LOUNGE.name, n: 0 }]]);
    if (lobby) Object.values(lobby.presenceState()).forEach(a => { const m = a[0]; if (m && m.pub && m.room) { const r = rooms.get(m.room) || { code: m.room, name: m.rname, n: 0 }; r.n++; rooms.set(m.room, r); } });
    const box = $('vPublicList'); box.innerHTML = '';
    rooms.forEach(r => {
      const el = document.createElement('div'); el.className = 'pub-card';
      const ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = (r.name || '?').slice(0, 1).toUpperCase();
      const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = r.name; const s = document.createElement('small'); s.textContent = r.n ? r.n + ' نفر آنلاین' : 'خالی — اولین نفر باش'; d.append(b, s);
      const j = document.createElement('button'); j.className = 'primary'; j.textContent = 'ورود'; j.onclick = () => join(r.code, true, r.name, 'join');
      el.append(ic, d, j); box.append(el);
    });
  }
  async function listDevices(ask) {
    if (ask && !permAsked) { permAsked = true; try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch {} }
    let devs = []; try { devs = await navigator.mediaDevices.enumerateDevices(); } catch {}
    const fill = (sel, k, cur) => { sel.innerHTML = ''; devs.filter(d => d.kind === k).forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || (k === 'audioinput' ? 'میکروفون ' : 'خروجی ') + (i + 1); sel.append(o); }); if ([...sel.options].some(o => o.value === cur)) sel.value = cur; };
    fill($('vMicLobby'), 'audioinput', micId); fill($('vMic'), 'audioinput', micId); fill($('vSpk'), 'audiooutput', spkId);
    if (!micId && $('vMicLobby').value) micId = $('vMicLobby').value;
  }
  function onShow() { init(); syncName(); if (!$('vName').value) $('vName').value = store.get('rl_vname') || ((document.getElementById('playerName') || {}).value) || ''; if (!room) listDevices(true); }

  /* ---------- میکروفون ---------- */
  const getMic = () => navigator.mediaDevices.getUserMedia({ audio: { deviceId: micId ? { exact: micId } : undefined, echoCancellation: ns, noiseSuppression: ns, autoGainControl: ns } });
  function useMic(s) {
    if (localStream) localStream.getTracks().forEach(t => t.stop());
    localStream = s; micTrack = s.getAudioTracks()[0]; meters.delete('me'); watch('me', s); applyMute();
    peers.forEach(p => p.audioSender && p.audioSender.replaceTrack(micTrack).catch(() => {}));
  }
  async function switchMic() { try { useMic(await getMic()); } catch { msg('تغییر میکروفون ناموفق بود.'); } }

  /* ---------- تشخیص صحبت و صدا ---------- */
  function ctx() { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; }
  function watch(id, stream) {
    try { const c = ctx(), an = c.createAnalyser(); an.fftSize = 512; c.createMediaStreamSource(stream).connect(an); meters.set(id, { an, buf: new Uint8Array(an.fftSize) }); if (!speakTimer) speakTimer = setInterval(tick, 140); } catch {}
  }
  function tick() {
    meters.forEach((m, id) => {
      m.an.getByteTimeDomainData(m.buf); let s = 0; for (const v of m.buf) { const x = (v - 128) / 128; s += x * x; }
      const mine = id === 'me', on = Math.sqrt(s / m.buf.length) > 0.035 && !(mine && (muted || deaf || forced));
      const t = tiles.get(mine ? me.id : id); if (t) t.el.classList.toggle('speaking', on);
      if (mine && $('vLevel')) $('vLevel').style.width = Math.min(100, Math.round(Math.sqrt(s / m.buf.length) * 400)) + '%';
    });
  }
  function beep(f) { if (deaf) return; try { const c = ctx(), t = c.currentTime; f.forEach((hz, i) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = hz; g.gain.setValueAtTime(0.06, t + i * 0.11); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.11 + 0.2); o.connect(g).connect(c.destination); o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.22); }); } catch {} }

  /* ---------- سیگنالینگ ---------- */
  function sig(to, p) {
    if (!ch) return; let o = out.get(to); if (!o) { o = { c: [], t: null }; out.set(to, o); }
    const flush = () => { clearTimeout(o.t); o.t = null; if (o.c.length) { ch.send({ type: 'broadcast', event: 'sig', payload: { from: me.id, to, c: o.c } }); o.c = []; } };
    if (p.c) { o.c.push(p.c); if (!o.t) o.t = setTimeout(flush, 120); } else { flush(); ch.send({ type: 'broadcast', event: 'sig', payload: { from: me.id, to, d: p.d } }); }
  }
  async function tune(sender) { try { const pr = sender.getParameters(); if (!pr.encodings || !pr.encodings.length) pr.encodings = [{}]; pr.encodings[0].maxBitrate = 3000000; await sender.setParameters(pr); } catch {} }
  function addScreenTo(p) { if (!screenStream) return; p.sShare = []; screenStream.getTracks().forEach(t => { const s = p.pc.addTrack(t, screenStream); p.sShare.push(s); if (t.kind === 'video') tune(s); }); }
  function createPeer(id) {
    if (peers.has(id) || id === me.id) return peers.get(id);
    const pc = new RTCPeerConnection({ iceServers: iceServers(), iceCandidatePoolSize: 2 });
    const p = { id, pc, polite: me.id > id, making: false, ignore: false, q: Promise.resolve(), vol: 1, audio: null, sAudio: null, sShare: [], pend: [], state: 'connecting', route: '', t0: Date.now() };
    peers.set(id, p);
    const tr = pc.addTransceiver('audio', { direction: 'sendrecv' }); p.audioSender = tr.sender; // بدون stream → صدای میکروفون
    if (micTrack) tr.sender.replaceTrack(micTrack).catch(() => {});
    addScreenTo(p);
    pc.onicecandidate = e => { if (e.candidate) sig(id, { c: e.candidate.toJSON() }); };
    pc.onnegotiationneeded = async () => { try { p.making = true; await pc.setLocalDescription(); sig(id, { d: pc.localDescription.toJSON() }); } catch {} finally { p.making = false; } };
    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') { p.state = 'ok'; detectRoute(p); }
      else if (st === 'failed') { p.state = 'fail'; try { pc.restartIce(); } catch {} const n = (members.get(id) || {}).name || 'یک نفر'; msg(`اتصال صدا با ${n} برقرار نشد (احتمالاً فیلترینگ/NAT). از ⚙ تنظیمات یک سرور TURN اضافه کن.`); }
      else if (st === 'disconnected') p.state = 'wait'; else p.state = 'connecting';
      updStatus(id);
    };
    pc.ontrack = e => {
      const isScreen = e.track.kind === 'video' || e.streams.length > 0;
      if (e.track.kind === 'audio' && !isScreen) {
        const st = new MediaStream([e.track]);
        if (!p.audio) { p.audio = new Audio(); p.audio.autoplay = true; }
        p.audio.srcObject = st; p.audio.volume = p.vol; p.audio.muted = deaf;
        if (spkId && p.audio.setSinkId) p.audio.setSinkId(spkId).catch(() => {});
        p.audio.play().catch(() => { $('vAudioBanner').hidden = false; }); meters.delete(id); watch(id, st);
      } else if (e.track.kind === 'audio') {
        if (!p.sAudio) { p.sAudio = new Audio(); p.sAudio.autoplay = true; }
        p.sAudio.srcObject = new MediaStream([e.track]); p.sAudio.muted = deaf; if (spkId && p.sAudio.setSinkId) p.sAudio.setSinkId(spkId).catch(() => {}); p.sAudio.play().catch(() => {});
        e.track.onmute = () => { p.sAudio.srcObject = null; }; e.track.onunmute = () => { p.sAudio.srcObject = new MediaStream([e.track]); p.sAudio.play().catch(() => {}); };
      } else {
        const v = document.createElement('video'); v.autoplay = true; v.playsInline = true; v.muted = true; v.srcObject = new MediaStream([e.track]);
        const name = (members.get(id) || {}).name || 'کاربر';
        e.track.onmute = () => removeScreen(id); e.track.onended = () => removeScreen(id); e.track.onunmute = () => showScreen(id, v, name);
      }
    };
    return p;
  }
  async function detectRoute(p) {
    try {
      const stats = await p.pc.getStats(); let pair = null; const cands = {};
      stats.forEach(r => { if (r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))) pair = r; if (r.type === 'local-candidate' || r.type === 'remote-candidate') cands[r.id] = r; });
      if (pair) { const l = cands[pair.localCandidateId], r = cands[pair.remoteCandidateId]; p.route = (l && l.candidateType === 'relay') || (r && r.candidateType === 'relay') ? 'رله' : 'مستقیم'; updStatus(p.id); }
    } catch {}
  }
  function updStatus(id) {
    const t = tiles.get(id), p = peers.get(id); if (!t || !t.st) return;
    const m = { ok: ['🟢', 'متصل' + (p && p.route ? ' · ' + p.route : '')], fail: ['🔴', 'اتصال ناموفق'], wait: ['🟡', 'قطع‌وصل'], connecting: ['🟡', 'در حال اتصال'] }[(p && p.state) || 'connecting'];
    t.st.textContent = m[0] + ' ' + m[1];
  }
  function closePeer(id) {
    const p = peers.get(id); if (!p) return;
    try { p.pc.close(); } catch {} [p.audio, p.sAudio].forEach(a => { if (a) a.srcObject = null; });
    meters.delete(id); removeScreen(id); peers.delete(id); out.delete(id);
  }
  function onSig(pl) {
    if (!pl || pl.to !== me.id || banned.has(pl.from)) return;
    const p = createPeer(pl.from); if (!p) return;
    p.q = p.q.then(async () => {
      const pc = p.pc;
      try {
        if (pl.d) {
          const collision = pl.d.type === 'offer' && (p.making || pc.signalingState !== 'stable'); p.ignore = !p.polite && collision; if (p.ignore) return;
          await pc.setRemoteDescription(pl.d);
          while (p.pend.length) { try { await pc.addIceCandidate(p.pend.shift()); } catch {} }
          if (pl.d.type === 'offer') { await pc.setLocalDescription(); sig(p.id, { d: pc.localDescription.toJSON() }); }
        }
        if (pl.c) for (const c of pl.c) { if (!pc.remoteDescription) { p.pend.push(c); continue; } try { await pc.addIceCandidate(c); } catch (e) { if (!p.ignore) console.warn(e); } }
      } catch (e) { console.warn('sig', e); }
    });
  }

  /* ---------- اتاق ---------- */
  function leaderId() { let b = null; members.forEach(m => { if (!b || m.joinedAt < b.joinedAt || (m.joinedAt === b.joinedAt && m.id < b.id)) b = m; }); return b ? b.id : null; }
  const track = () => { if (ch) ch.track({ id: me.id, name: me.name, joinedAt, muted: muted || forced, deaf, hand, sharing: !!screenStream }); };
  const send = (event, payload) => ch && ch.send({ type: 'broadcast', event, payload: Object.assign({ from: me.id }, payload) });

  async function join(code, isPub, rname, mode) {
    if (joining || room) return;
    me.name = ($('vName').value || '').trim().slice(0, 20);
    if (!me.name) { msg('اول یک نام نمایشی وارد کن.'); $('vName').focus(); return; }
    store.set('rl_vname', me.name); init(); if (!sb) return;
    if (sessionStorage.getItem('rl_ban_' + code)) { msg('از این گروه اخراج شده‌ای.'); return; }
    joining = true; msg('در حال اتصال ...');
    micId = $('vMicLobby').value || micId;
    try { const s = await getMic(); localStream = s; micTrack = s.getAudioTracks()[0]; } catch { msg('میکروفون در دسترس نیست؛ فقط شنونده‌ای (بعداً با دکمه میکروفون دوباره امتحان کن).'); }
    room = { code, pub: isPub, name: rname || code }; members = new Map(); banned = new Set(); joinedAt = Date.now(); first = true; muted = deaf = forced = hand = false;
    ch = sb.channel('rl-v-' + code, { config: { presence: { key: me.id }, broadcast: { self: false } } });
    ch.on('broadcast', { event: 'sig' }, ({ payload }) => onSig(payload))
      .on('broadcast', { event: 'kick' }, ({ payload }) => {
        if (!payload || payload.from !== leaderId()) return;
        if (payload.to === me.id) { try { sessionStorage.setItem('rl_ban_' + code, '1'); } catch {} leave(); msg('لیدر تو را از گروه اخراج کرد.'); } else { banned.add(payload.to); closePeer(payload.to); }
      })
      .on('broadcast', { event: 'fmute' }, ({ payload }) => {
        if (!payload || payload.from !== leaderId() || payload.to !== me.id) return;
        forced = !!payload.on; applyMute(); track(); msg(forced ? 'لیدر میکروفون تو را بست.' : 'لیدر میکروفونت را آزاد کرد.');
      })
      .on('broadcast', { event: 'lead' }, ({ payload }) => {
        if (!payload || payload.from !== leaderId() || payload.to !== me.id) return;
        let min = joinedAt; members.forEach(m => { if (m.joinedAt < min) min = m.joinedAt; }); joinedAt = min - 1; track(); msg('تو لیدر گروه شدی 👑');
      })
      .on('broadcast', { event: 'chat' }, ({ payload }) => payload && addChat(payload.name, payload.text, false))
      .on('broadcast', { event: 'react' }, ({ payload }) => payload && floatReact(payload.from, payload.e))
      .on('presence', { event: 'sync' }, onSync);
    const ok = await new Promise(res => { const t = setTimeout(() => res(false), 10000); ch.subscribe(s => { if (s === 'SUBSCRIBED') { clearTimeout(t); res(true); } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { clearTimeout(t); res(false); } }); });
    if (!ok) { joining = false; leave(); msg('اتصال به سرور ویس برقرار نشد.'); return; }
    track();
    const waitMs = mode === 'join' && !isPub ? 3000 : 700;
    for (let t = 0; t < waitMs; t += 250) { await sleep(250); if (!room) return; if (mode === 'join' && !isPub && members.size > 1) break; }
    joining = false; if (!room) return;
    const order = [...members.values()].sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1)).map(m => m.id);
    if (mode === 'join' && !isPub && order.length <= 1) { leave(); msg('گروهی با این کد پیدا نشد.'); return; }
    if (order.indexOf(me.id) >= MAX) { leave(); msg(`گروه پر است (حداکثر ${MAX} نفر).`); return; }
    if (isPub && lobby) lobby.track({ room: code, rname: room.name, pub: true });
    $('vLobby').hidden = true; $('vRoom').hidden = false;
    $('vRoomName').textContent = room.name; $('vRoomCode').textContent = isPub ? 'عمومی' : code; $('vCopy').style.pointerEvents = isPub ? 'none' : '';
    $('vChat').innerHTML = ''; unread = 0; setBadge(); msg(''); startedAt = Date.now(); clearInterval(timerId); timerId = setInterval(updTimer, 1000); updTimer();
    await listDevices(false); applyMute(); if (micTrack) watch('me', localStream); renderPeers(); addChat('', 'به گروه پیوستی. خوش اومدی!', true);
  }
  function onSync() {
    if (!ch) return;
    const now = new Map(); Object.values(ch.presenceState()).forEach(a => { const m = a[0]; if (m && m.id) now.set(m.id, m); });
    if (!joining && !first) {
      now.forEach((m, id) => { if (id !== me.id && !members.has(id)) { addChat('', m.name + ' وارد شد', true); beep([660, 880]); } });
      members.forEach((m, id) => { if (!now.has(id)) { addChat('', m.name + ' خارج شد', true); beep([520, 380]); } });
    }
    if (!joining) first = false;
    members = now;
    now.forEach((_m, id) => { if (id !== me.id && !banned.has(id)) createPeer(id); });
    [...peers.keys()].forEach(id => { if (!now.has(id)) closePeer(id); });
    renderPeers();
  }
  function leave() {
    const wasPub = room && room.pub;
    [...peers.keys()].forEach(closePeer); peers.clear();
    if (screenStream) { screenStream.getTracks().forEach(t => t.stop()); screenStream = null; }
    if (localStream) localStream.getTracks().forEach(t => t.stop());
    localStream = null; micTrack = null; meters.clear(); clearInterval(speakTimer); speakTimer = null; clearInterval(timerId);
    if (ch) { try { ch.untrack(); } catch {} try { sb.removeChannel(ch); } catch {} ch = null; }
    if (wasPub && lobby) lobby.track({});
    room = null; members = new Map(); tiles.clear(); joining = false; $('vPeers').innerHTML = ''; $('vScreens').innerHTML = ''; $('vStage').classList.remove('has-screen'); $('vSide').hidden = true;
    $('vRoom').hidden = true; $('vLobby').hidden = false; ['vShare', 'vHand', 'vMute', 'vDeaf'].forEach(i => $(i).classList.remove('on', 'active'));
  }
  function updTimer() { const s = Math.floor((Date.now() - startedAt) / 1000), m = Math.floor(s / 60); $('vTimer').textContent = String(Math.floor(m / 60) ? Math.floor(m / 60) + ':' : '') + String(m % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }

  /* ---------- کنترل‌ها ---------- */
  function applyMute() {
    const off = muted || deaf || forced;
    if (micTrack) micTrack.enabled = !off;
    peers.forEach(p => { if (p.audio) p.audio.muted = deaf; if (p.sAudio) p.sAudio.muted = deaf; });
    $('vMute').classList.toggle('on', off); $('vMute').firstChild.textContent = off ? '🔇' : '🎙'; $('vMute').lastChild.textContent = forced ? 'بسته توسط لیدر' : off ? 'بی‌صدا' : 'میکروفون';
    $('vDeaf').classList.toggle('on', deaf); $('vDeaf').firstChild.textContent = deaf ? '🔕' : '🎧';
  }
  $('vMute').onclick = async () => {
    if (forced) return msg('لیدر میکروفون تو را بسته است.');
    if (!micTrack) { try { useMic(await getMic()); } catch { return msg('به میکروفون دسترسی نیست. دسترسی ویندوز را بررسی کن.'); } }
    muted = !muted; if (!muted) deaf = false; applyMute(); track();
  };
  $('vDeaf').onclick = () => { deaf = !deaf; applyMute(); track(); };
  $('vHand').onclick = () => { hand = !hand; $('vHand').classList.toggle('active', hand); track(); };
  $('vLeave').onclick = leave;
  $('vMic').onchange = e => { micId = e.target.value; $('vMicLobby').value = micId; if (room) switchMic(); };
  $('vMicLobby').onchange = e => { micId = e.target.value; };
  $('vSpk').onchange = e => { spkId = e.target.value; peers.forEach(p => [p.audio, p.sAudio].forEach(a => a && a.setSinkId && a.setSinkId(spkId).catch(() => {}))); };
  $('vNS').onchange = e => { ns = e.target.checked; if (room && micTrack) switchMic(); };
  $('vCopy').onclick = () => { if (!room || room.pub) return; navigator.clipboard.writeText(room.code).then(() => window.toast('کد کپی شد: ' + room.code)).catch(() => window.toast(room.code)); };
  const pops = [['vSetBtn', 'vSet'], ['vReactBtn', 'vReact']];
  pops.forEach(([b, p]) => { $(b).onclick = e => { e.stopPropagation(); const open = $(p).hidden; pops.forEach(([, x]) => $(x).hidden = true); $(p).hidden = !open; }; $(p).onclick = e => e.stopPropagation(); });
  document.addEventListener('click', () => { pops.forEach(([, x]) => $(x).hidden = true); document.querySelectorAll('.v-menu').forEach(m => m.remove()); });
  $('vMuteAll').onclick = () => members.forEach(m => m.id !== me.id && send('fmute', { to: m.id, on: true }));
  $('vUnmuteAll').onclick = () => members.forEach(m => m.id !== me.id && send('fmute', { to: m.id, on: false }));

  /* ---------- اشتراک صفحه ---------- */
  function showPicker(list) {
    const grid = $('pickGrid'); grid.innerHTML = ''; $('pickModal').hidden = false;
    const close = p => { $('pickModal').hidden = true; window.redland.pickResult(p); };
    list.forEach(s => { const d = document.createElement('div'); d.className = 'pick-item'; const i = document.createElement('img'); i.src = s.thumb; const n = document.createElement('small'); n.textContent = s.name; d.append(i, n); d.onclick = () => close({ id: s.id, audio: $('pickAudio').checked }); grid.append(d); });
    $('pickClose').onclick = () => close(null);
  }
  window.redland.on('voice:pick', showPicker);
  $('vShare').onclick = async () => {
    if (!room) return; if (screenStream) return stopShare();
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
      const v = screenStream.getVideoTracks()[0]; v.onended = stopShare;
      peers.forEach(addScreenTo);
      const el = document.createElement('video'); el.autoplay = true; el.muted = true; el.srcObject = screenStream; showScreen(me.id, el, 'صفحه‌ی تو');
      $('vShare').classList.add('active'); track();
    } catch { if (screenStream) screenStream.getTracks().forEach(t => t.stop()); screenStream = null; }
  };
  function stopShare() {
    if (!screenStream) return; screenStream.getTracks().forEach(t => t.stop());
    peers.forEach(p => { (p.sShare || []).forEach(s => { try { p.pc.removeTrack(s); } catch {} }); p.sShare = []; });
    screenStream = null; removeScreen(me.id); $('vShare').classList.remove('active'); track();
  }
  function showScreen(id, video, name) {
    let box = document.querySelector(`.v-screen[data-id="${id}"]`);
    if (!box) { box = document.createElement('div'); box.className = 'v-screen'; box.dataset.id = id; const l = document.createElement('small'); l.textContent = '🖥 ' + name; const f = document.createElement('button'); f.className = 'fs'; f.textContent = '⛶'; f.onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else box.requestFullscreen().catch(() => {}); }; box.append(l, f, video); $('vScreens').append(box); }
    $('vStage').classList.add('has-screen'); video.play && video.play().catch(() => {});
  }
  function removeScreen(id) { const b = document.querySelector(`.v-screen[data-id="${id}"]`); if (b) b.remove(); if (!$('vScreens').children.length) $('vStage').classList.remove('has-screen'); }

  /* ---------- نمایش اعضا ---------- */
  function buildTile(id) {
    const el = document.createElement('div'); el.className = 'v-tile'; el.dataset.id = id;
    const av = document.createElement('div'); av.className = 'v-av'; const nm = document.createElement('span'); nm.className = 'v-name'; const bd = document.createElement('div'); bd.className = 'v-badges';
    const stl = document.createElement('small'); stl.className = 'v-st'; el.append(av, nm, bd, stl); const t = { el, av, nm, bd, st: stl };
    if (id !== me.id) {
      const vol = document.createElement('input'); vol.type = 'range'; vol.min = 0; vol.max = 1; vol.step = 0.05; vol.value = 1; vol.title = 'صدای این فرد';
      vol.oninput = () => { const p = peers.get(id); if (p) { p.vol = Number(vol.value); if (p.audio) p.audio.volume = p.vol; if (p.sAudio) p.sAudio.volume = p.vol; } };
      const mb = document.createElement('button'); mb.className = 'v-menu-btn'; mb.textContent = '⋮'; mb.hidden = true;
      mb.onclick = e => { e.stopPropagation(); const old = el.querySelector('.v-menu'); document.querySelectorAll('.v-menu').forEach(m => m.remove()); if (old) return; el.append(menu(id)); };
      el.append(vol, mb); t.vol = vol; t.mb = mb;
    }
    return t;
  }
  function menu(id) {
    const m = document.createElement('div'); m.className = 'v-menu'; const mem = members.get(id) || {};
    const add = (txt, fn, cls) => { const b = document.createElement('button'); b.textContent = txt; if (cls) b.className = cls; b.onclick = () => { m.remove(); fn(); }; m.append(b); };
    add('🔇 بستن میکروفون', () => send('fmute', { to: id, on: true })); add('🎙 آزاد کردن میکروفون', () => send('fmute', { to: id, on: false }));
    add('👑 انتقال لیدری', () => { if (confirm('لیدری به ' + mem.name + ' منتقل شود؟')) send('lead', { to: id }); });
    add('🚫 اخراج', () => { if (confirm(mem.name + ' اخراج شود؟')) { send('kick', { to: id }); banned.add(id); closePeer(id); members.delete(id); renderPeers(); } }, 'dng');
    return m;
  }
  function renderPeers() {
    const box = $('vPeers'), lead = leaderId(), iLead = lead === me.id, seen = new Set();
    [...members.values()].sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1)).forEach(m => {
      seen.add(m.id); let t = tiles.get(m.id); if (!t) { t = buildTile(m.id); tiles.set(m.id, t); }
      t.av.textContent = (m.name || '?').slice(0, 1).toUpperCase(); t.nm.textContent = (m.id === lead ? '👑 ' : '') + m.name + (m.id === me.id ? ' (تو)' : '');
      t.st.hidden = m.id === me.id; if (m.id !== me.id) updStatus(m.id);
      t.bd.textContent = [m.hand ? '✋' : '', m.muted ? '🔇' : '', m.deaf ? '🔕' : '', m.sharing ? '🖥' : ''].filter(Boolean).join(' ');
      if (t.mb) t.mb.hidden = !iLead; box.append(t.el);
    });
    tiles.forEach((t, id) => { if (!seen.has(id)) { t.el.remove(); tiles.delete(id); } });
    $('vCount').textContent = members.size + ' نفر'; $('vRoomType').textContent = (room && room.pub ? 'گروه عمومی' : 'گروه خصوصی') + (iLead ? ' · تو لیدری 👑' : '');
    $('vAlone').hidden = members.size > 1; $('vLeaderTools').hidden = !iLead;
  }

  /* ---------- چت و واکنش ---------- */
  function setBadge() { $('vBadge').hidden = !unread; $('vBadge').textContent = unread; }
  function addChat(name, text, sys, mine) {
    const d = document.createElement('div');
    if (sys) { d.className = 'msg sys'; d.textContent = text; }
    else {
      d.className = 'msg' + (mine ? ' me' : ''); const b = document.createElement('b'); b.textContent = name; const t = document.createElement('span'); t.textContent = String(text).slice(0, 400);
      const tm = document.createElement('small'); const n = new Date(); tm.textContent = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0'); d.append(b, t, tm);
      if (!mine && $('vSide').hidden) { unread++; setBadge(); }
    }
    const c = $('vChat'); c.append(d); c.scrollTop = c.scrollHeight;
  }
  function sendChat() { const i = $('vChatIn'), t = i.value.trim(); if (!t || !ch) return; send('chat', { name: me.name, text: t }); addChat(me.name, t, false, true); i.value = ''; }
  $('vChatSend').onclick = sendChat; $('vChatIn').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
  $('vChatBtn').onclick = () => { $('vSide').hidden = !$('vSide').hidden; if (!$('vSide').hidden) { unread = 0; setBadge(); $('vChat').scrollTop = 1e9; $('vChatIn').focus(); } };
  $('vChatClose').onclick = () => { $('vSide').hidden = true; };
  function floatReact(id, e) { const t = tiles.get(id); if (!t) return; const s = document.createElement('div'); s.className = 'v-react'; s.textContent = String(e).slice(0, 4); t.el.append(s); setTimeout(() => s.remove(), 1900); }
  EMOJI.forEach(e => {
    const b1 = document.createElement('button'); b1.textContent = e; b1.onclick = () => { send('react', { e }); floatReact(me.id, e); $('vReact').hidden = true; }; $('vReact').append(b1);
    const b2 = document.createElement('button'); b2.textContent = e; b2.onclick = () => { $('vChatIn').value += e; $('vChatIn').focus(); }; $('vEmojis').append(b2);
  });

  $('vCreatePriv').onclick = () => join(rnd(6), false, 'گروه خصوصی', 'create');
  $('vJoinCode').onclick = () => { const c = $('vCode').value.trim().toUpperCase(); if (c.length < 4) return msg('کد را درست وارد کن.'); join(c, false, 'گروه خصوصی', 'join'); };
  $('vCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('vJoinCode').click(); });
  $('vCreatePub').onclick = () => { const n = $('vPubName').value.trim(); if (!n) return msg('برای گروه عمومی اسم بنویس.'); join('P' + rnd(7), true, n.slice(0, 24), 'create'); };
  window.addEventListener('beforeunload', () => { try { if (ch) ch.untrack(); } catch {} });
  /* ---------- نام از حساب ردلند، تست اتصال، باز کردن قفل صدا ---------- */
  function syncName() {
    const n = (window.RLAcct && window.RLAcct.name) || '', el = $('vName');
    if (n) { el.value = n; el.readOnly = true; el.title = 'نام از حساب ردلند می‌آید'; } else { el.readOnly = false; el.title = ''; }
  }
  $('vAudioBanner').onclick = () => { ctx(); peers.forEach(p => [p.audio, p.sAudio].forEach(a => a && a.play && a.play().catch(() => {}))); $('vAudioBanner').hidden = true; };
  document.addEventListener('pointerdown', () => { if (!$('vAudioBanner').hidden) $('vAudioBanner').click(); }, true);
  $('vTurn').value = store.get('rl_turn') || '';
  $('vTurn').onchange = e => { store.set('rl_turn', e.target.value.trim()); window.toast('سرور TURN ذخیره شد؛ از اتاق بیرون بیا و دوباره وارد شو.'); };
  async function iceTest(out) {
    out.textContent = 'در حال تست ...';
    const found = { host: 0, srflx: 0, relay: 0 };
    try {
      const pc = new RTCPeerConnection({ iceServers: iceServers() }); pc.createDataChannel('t');
      pc.onicecandidate = e => { if (e.candidate) { const m = /typ (\w+)/.exec(e.candidate.candidate); if (m && found[m[1]] !== undefined) found[m[1]]++; } };
      await pc.setLocalDescription(await pc.createOffer());
      await new Promise(res => { const t = setTimeout(res, 6000); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } }; });
      pc.close();
    } catch (e) { out.textContent = 'تست انجام نشد: ' + e.message; return; }
    const line = `STUN: ${found.srflx ? '✔' : '✘'} · TURN: ${found.relay ? '✔' : '✘'} · محلی: ${found.host ? '✔' : '✘'}`;
    const adv = found.relay ? ' — اتصال با رله ممکن است.' : found.srflx ? ' — اتصال مستقیم ممکن است، ولی رله ندارد.' : ' — هیچ سرور STUN/TURN در دسترس نیست؛ فقط داخل یک شبکه کار می‌کند. یک TURN اضافه کن.';
    out.textContent = line + adv;
  }
  $('vTest').onclick = () => iceTest($('vTestOut')); $('vTestLobby').onclick = () => iceTest($('vTestOutLobby'));
  return { onShow, syncName };
})();
