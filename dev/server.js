// Chạy thử trên máy, không cần Vercel:  npm run dev   →  http://localhost:3000  (mật khẩu: demo)
// Không có DATABASE_URL thì dùng Postgres nhúng (PGlite) kèm dữ liệu mẫu, cứ vài giây có thêm người điểm danh.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
if (fs.existsSync(path.join(root, '.env')) && process.loadEnvFile) process.loadEnvFile(path.join(root, '.env'));
process.env.ADMIN_PASSWORD ||= 'demo';

const { setDriver, ensureSchema, dbUrl } = await import('../lib/db.js');
const store = await import('../lib/store.js');
const config = (await import('../config.js')).default;

if (!dbUrl()) {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite();
  setDriver((text, params) => pg.query(text, params).then((r) => r.rows));
  process.env.DEV_DB = 'pglite';
  await ensureSchema();
  await seed();
  console.log('[dev] Đang dùng database tạm trong bộ nhớ (dữ liệu mẫu, mất khi tắt).');
  if (!process.env.DISCORD_TOKEN) fakeDiscord();
}

// Discord giả cho dữ liệu mẫu, để thử nút "Đồng bộ Discord": vài người đã rời server,
// vài người còn ở server nhưng không xem được kênh 💬﹕chat⋅saber.
function fakeDiscord() {
  process.env.DISCORD_TOKEN = 'dev-fake';
  process.env.GUILD_ID ||= 'g';
  const VIEW = String(1 << 10);
  const guild = { id: 'g', owner_id: 'owner', roles: [
    { id: 'g', permissions: VIEW }, { id: 'saber', permissions: '0' }, { id: 'admin', permissions: '8' },
  ] };
  const channels = [
    { id: 'c1', type: 0, name: 'thong-bao', permission_overwrites: [] },
    { id: 'c2', type: 0, name: '💬﹕chat⋅saber', permission_overwrites: [
      { id: 'g', type: 0, allow: '0', deny: VIEW }, { id: 'saber', type: 0, allow: VIEW, deny: '0' },
      { id: '100040', type: 1, allow: '0', deny: VIEW }, // bị chặn riêng khỏi kênh
    ] },
  ];
  const left = new Set(['100005', '100017', '100052']);
  const noRole = new Set(['100030', '100044']);
  const members = Array.from({ length: 60 }, (_, i) => String(100000 + i)).filter((id) => !left.has(id))
    .map((id) => ({ user: { id }, roles: noRole.has(id) ? [] : id === '100001' ? ['admin'] : ['saber'] }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.hostname !== 'discord.com') return realFetch(url, init);
    const p = u.pathname.replace('/api/v10', '');
    const ok = (d) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const no = (code) => new Response(JSON.stringify({ message: 'Unknown', code }), { status: 404 });
    await new Promise((r) => setTimeout(r, 300));
    if (p === '/guilds/g') return ok(guild);
    if (p === '/guilds/g/channels') return ok(channels);
    if (p === '/guilds/g/members') return ok(members); // < 1000 → 1 trang
    return no(0);
  };
  console.log('[dev] Dùng Discord giả cho nút Đồng bộ (đặt DISCORD_TOKEN trong .env để dùng thật).');
}

async function seed() {
  const names = [
    'ĐộcCôCầuBại', 'TiểuLongNữ', 'PhongThanhDương', 'HànBăngTuyết', 'ThiênLong', 'BạchVũHồng', 'LãngTử',
    'MộngHồĐiệp', 'KiếmThánh', 'VôDanh', 'TuyếtNguyệt', 'HắcLong', 'XíchViêm', 'ThanhPhong', 'LạcHồng',
    'HuyếtSát', 'NgọcDiệp', 'TửLăng', 'BăngTâm', 'ThiếtHuyết', 'DạXoa', 'CuồngĐao', 'TiêuDao', 'MinhNguyệt',
    'LôiHỏa', 'HoaRơi', 'KimXà', 'BắcPhong', 'NamCung', 'ĐôngTà', 'TâyĐộc', 'VânTiêu', 'HưTrúc', 'ĐoànDự',
    'ZEREF', 'Zen', 'ThiênQuyền', 'Beoooo', 'darling ohayo', 'VũBách', 'Alexious', 'NguyệtVôPhàm', 'NamSĩTình',
    'SnakePaw', 'IvhAri', 'ĐườngTankk', 'DươngLamm', 'TiêuLang', 'Cafephile', 'XIAOBAI', 'TraiTàiGáiXỉu',
    'YaYao', 'GojoSatouru', 'tiêncá', 'NhấtHaLy', 'NgưCaLạc', 'SnakeOri', 'MiênSa', 'Gwyn', 'HanJenie',
  ];
  const uid = (i) => String(100000 + i);
  for (const [i, nickname] of names.entries()) {
    await store.upsertPlayer({ userId: uid(i), username: `user${i}`, nickname, monPhai: config.monPhai[(i * 5 + 1) % config.monPhai.length].id, role: config.playerRoles[i % config.playerRoles.length] });
  }
  const old = await store.createSession({ guildId: 'g', channelId: 'c', title: 'Bang chiến tuần trước', createdBy: 'admin' });
  for (let i = 0; i < 24; i++) await store.checkIn(old.id, uid(i));
  await store.setTeams(old.id, [{ members: Array.from({ length: 24 }, (_, i) => uid(i)) }]); // dữ liệu kiểu cũ → tự chuyển
  await store.setStatus(old.id, 'closed');

  const live = await store.createSession({
    guildId: 'g', channelId: 'c', title: 'Bang chiến tối T7 — 20h', createdBy: 'admin',
    closesAt: Date.now() + 60 * 60_000,
  });
  let next = 0;
  for (; next < 52; next++) await store.checkIn(live.id, uid(next));
  for (let i = names.length - 3; i < names.length; i++) await store.setAttendance(live.id, uid(i), 'busy'); // vài người báo bận
  setInterval(() => { if (next < names.length - 3) store.checkIn(live.id, uid(next++)); }, 5000);
}

// ---------------------------------------------------------------- mô phỏng Vercel
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const handlers = new Map();

async function apiHandler(name) {
  if (!handlers.has(name)) {
    const file = path.join(root, 'api', `${name}.js`);
    handlers.set(name, fs.existsSync(file) ? await import(pathToFileURL(file).href) : null);
  }
  return handlers.get(name);
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const m = url.pathname.match(/^\/api\/([\w-]+)$/);
    if (m) {
      const mod = await apiHandler(m[1]);
      const fn = mod?.[req.method];
      if (!fn) { res.writeHead(mod ? 405 : 404).end(); return; }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
      const response = await fn(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    let file = path.join(root, 'public', decodeURIComponent(url.pathname));
    if (!file.startsWith(path.join(root, 'public'))) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    console.error(err);
    res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: err.message }));
  }
}).listen(Number(process.env.PORT) || 3000, () => {
  console.log(`[dev] http://localhost:${Number(process.env.PORT) || 3000}  ·  mật khẩu: ${process.env.ADMIN_PASSWORD}`);
});
