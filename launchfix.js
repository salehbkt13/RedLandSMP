/* اگر کتابخانه‌ی اجرا (MCLC) برای نسخه‌های Forge/NeoForge/سفارشی آرگومان‌های اصلی بازی (--username و ...) را نیندازد،
   ماینکرفت خودش اسم Player123 می‌گذارد. این ماژول آرگومان‌ها را درست قبل از اجرا بررسی و کامل می‌کند. */
const path = require('path');
const fs = require('fs');
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function fixGameArgs(args, c, log) {
  const say = log || (() => {});
  const i = args.indexOf('--username');
  if (i >= 0) {
    if (args[i + 1] !== c.name) { say(`نام بازیکن اصلاح شد: ${args[i + 1]} ← ${c.name}`); args[i + 1] = c.name; }
    else say(`نام بازیکن در بازی: ${c.name}`);
    return 'ok';
  }
  // --username اصلاً نیست: آرگومان‌های نسخه‌ی پایه را اضافه می‌کنیم
  const dirs = [path.join(c.root, 'versions', c.custom || c.number, c.number + '.json'), path.join(c.root, 'versions', c.number, c.number + '.json')];
  let parent = null; for (const f of dirs) { parent = jread(f); if (parent) break; }
  const type = (c.auth.meta && c.auth.meta.type) || 'mojang';
  const legacy = parent && (parent.assets === 'legacy' || parent.assets === 'pre-1.6');
  const assetsRoot = legacy ? path.join(c.root, 'resources') : path.join(c.root, 'assets');
  const F = {
    '${auth_player_name}': c.name, '${auth_uuid}': c.auth.uuid, '${auth_access_token}': c.auth.access_token, '${auth_session}': c.auth.access_token,
    '${auth_xuid}': (c.auth.meta && c.auth.meta.xuid) || c.auth.access_token, '${user_properties}': c.auth.user_properties || '{}', '${user_type}': type,
    '${version_name}': c.number, '${game_directory}': c.root, '${assets_root}': assetsRoot, '${game_assets}': assetsRoot,
    '${assets_index_name}': c.custom || c.number, '${version_type}': c.type, '${clientid}': c.auth.client_token || c.auth.access_token
  };
  let tokens = [];
  if (parent) tokens = parent.minecraftArguments ? parent.minecraftArguments.split(' ') : ((parent.arguments && parent.arguments.game) || []).filter(x => typeof x === 'string');
  if (!tokens.length) tokens = ['--username', '${auth_player_name}', '--uuid', '${auth_uuid}', '--accessToken', '${auth_access_token}', '--userType', '${user_type}'];
  const res = tokens.map(t => (F[t] !== undefined ? F[t] : t));
  for (let k = 0; k < res.length; k++) {
    const t = res[k];
    if (!/^--/.test(t)) continue;
    const hasVal = k + 1 < res.length && !/^--/.test(res[k + 1]);
    if (!args.includes(t)) { args.push(t); if (hasVal) args.push(res[k + 1]); }
    if (hasVal) k++;
  }
  say(`آرگومان‌های بازی ناقص بود و کامل شد؛ نام بازیکن: ${c.name}`);
  return 'fixed';
}
module.exports = { fixGameArgs };
