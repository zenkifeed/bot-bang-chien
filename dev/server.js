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
