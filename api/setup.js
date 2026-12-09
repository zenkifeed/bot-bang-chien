// Trang ⚙️ Cài đặt: kiểm tra cấu hình, tạo bảng database, đăng ký lệnh slash lên Discord.
import { json, requireAdmin, publicUrl } from '../lib/http.js';
import { env, discordApi, registerCommands } from '../lib/discord.js';
import { ensureSchema, q } from '../lib/db.js';

async function check(fn) {
  try { return { ok: true, detail: await fn() }; } catch (err) { return { ok: false, detail: err.message }; }
}

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const e = env();
  const base = publicUrl(request);

  const vars = Object.fromEntries([
    ['DISCORD_TOKEN', !!e.token], ['DISCORD_APPLICATION_ID', !!e.appId], ['DISCORD_PUBLIC_KEY', !!e.publicKey],
    ['GUILD_ID', !!e.guildId], ['ADMIN_PASSWORD', true],
  ]);

  const [db, bot, commands] = await Promise.all([
    check(async () => { await q('SELECT 1'); return 'Đã kết nối'; }),
    check(async () => {
      const me = await discordApi('GET', '/users/@me');
      if (e.guildId) await discordApi('GET', `/guilds/${e.guildId}`).catch(() => { throw new Error(`Token đúng (${me.username}) nhưng bot chưa được mời vào server ${e.guildId}`); });
      return me.username;
    }),
    check(async () => {
      if (!e.appId) throw new Error('Thiếu DISCORD_APPLICATION_ID');
      const path = e.guildId ? `/applications/${e.appId}/guilds/${e.guildId}/commands` : `/applications/${e.appId}/commands`;
      const list = await discordApi('GET', path);
      const names = list.map((c) => c.name);
      const need = ['dangky', 'hoso', 'diemdanh'];
      if (!need.every((n) => names.includes(n))) throw new Error('Chưa đăng ký lệnh');
      return names.map((n) => `/${n}`).join(' ');
    }),
  ]);

  return json({ vars, db, bot, commands, interactionsUrl: `${base}/api/interactions`, webUrl: base });
}

export async function POST(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const result = {};
  result.db = await check(async () => { await ensureSchema(); return 'Đã tạo bảng'; });
  result.commands = await check(async () => (await registerCommands()).map((c) => `/${c.name}`).join(' '));
  return json(result);
}
