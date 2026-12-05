/* حساب ردلند: همان حساب سایت (Supabase). نام ماینکرفت از ثبت‌نام سایت می‌آید و در لانچر ثابت است. */
window.RLAcct = (() => {
  const SB_URL = 'https://eubprnsoixtuxccdqapb.supabase.co';
  const SB_KEY = 'sb_publishable_IxyeZbGAdkU8lmEmPJCPyA_1RFAwqJm';
  const RE = /^[A-Za-z0-9_]{3,16}$/;
  let sb = null, user = null, name = '', ready = false; const subs = [];
  const emit = () => subs.forEach(f => { try { f({ user, name }); } catch {} });
  const faMsg = e => {
    const m = String((e && e.message) || e);
    if (/Invalid login/i.test(m)) return 'ایمیل یا رمز عبور اشتباه است.';
    if (/not confirmed/i.test(m)) return 'ایمیل هنوز تأیید نشده؛ لینک تأیید را در ایمیلت بزن.';
    if (/rate limit|too many/i.test(m)) return 'تلاش‌های زیاد؛ چند دقیقه بعد دوباره امتحان کن.';
    if (/fetch|network/i.test(m)) return 'اتصال اینترنت یا سرور برقرار نیست.';
    return m;
  };
  async function resolveName() {
    name = ''; if (!user || !sb) return;
    try { const { data, error } = await sb.from('player_names').select('mc_name').eq('user_id', user.id).maybeSingle(); if (!error && data && data.mc_name) name = data.mc_name; } catch {}
    if (!name) { const m = user.user_metadata && user.user_metadata.mc_name; if (m && RE.test(m)) name = m; }
    if (name) { try { await sb.from('player_names').insert({ user_id: user.id, mc_name: name }); } catch {} } // اگر جدول یکتایی ساخته شده باشد ثبت می‌شود
  }
  async function init() {
    if (ready) return; ready = true;
    if (!window.supabase) return;
    sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    try { const { data } = await sb.auth.getSession(); user = data.session ? data.session.user : null; } catch {}
    await resolveName(); emit();
    sb.auth.onAuthStateChange((_e, s) => { setTimeout(async () => { user = s ? s.user : null; await resolveName(); emit(); }, 0); });
  }
  async function login(email, password) {
    if (!sb) throw new Error('سرویس حساب در دسترس نیست.');
    const { data, error } = await sb.auth.signInWithPassword({ email: String(email).trim().toLowerCase(), password });
    if (error) throw new Error(faMsg(error)); user = data.user; await resolveName(); emit(); return user;
  }
  async function logout() { if (sb) { try { await sb.auth.signOut(); } catch {} } user = null; name = ''; emit(); }
  async function available(n) { try { const { data, error } = await sb.rpc('mc_name_available', { p_name: n }); return error ? null : data === true; } catch { return null; } }
  async function setName(n) {
    n = String(n || '').trim();
    if (!user) throw new Error('اول وارد حساب شو.');
    if (name) throw new Error('نام ماینکرفت قبلاً ثبت شده و قابل تغییر نیست.');
    if (!RE.test(n)) throw new Error('نام باید ۳ تا ۱۶ حرف انگلیسی، عدد یا _ باشد.');
    if ((await available(n)) === false) throw new Error('این نام قبلاً ثبت شده؛ نام دیگری انتخاب کن.');
    const { error: e1 } = await sb.from('player_names').insert({ user_id: user.id, mc_name: n });
    if (e1 && e1.code === '23505') throw new Error('این نام قبلاً ثبت شده؛ نام دیگری انتخاب کن.');
    const { error: e2 } = await sb.auth.updateUser({ data: { mc_name: n } });
    if (e2) throw new Error(faMsg(e2));
    name = n; emit(); return n;
  }
  return { init, login, logout, setName, onChange: f => subs.push(f), get user() { return user; }, get name() { return name; }, RE };
})();
