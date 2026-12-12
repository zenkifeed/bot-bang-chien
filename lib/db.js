// Kết nối database. Trên Vercel dùng Neon Postgres (biến DATABASE_URL do Neon tự thêm).
// Khi chạy thử trên máy (npm run dev) thì dev/server.js gắn một Postgres nhúng (PGlite).
import { neon } from '@neondatabase/serverless';

let driver = null;

export function setDriver(fn) {
  driver = fn;
}

export function dbUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
}

function getDriver() {
  if (driver) return driver;
  const url = dbUrl();
  if (!url) throw new Error('Chưa kết nối database (thiếu biến DATABASE_URL). Xem hướng dẫn bước "Tạo database".');
  const sql = neon(url);
  driver = (text, params) => sql.query(text, params);
  return driver;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS players (
     user_id    TEXT PRIMARY KEY,
     username   TEXT,
     nickname   TEXT NOT NULL,
     mon_phai   TEXT NOT NULL,
     created_at BIGINT NOT NULL,
     updated_at BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     id         SERIAL PRIMARY KEY,
     guild_id   TEXT,
     channel_id TEXT,
     message_id TEXT,
     title      TEXT NOT NULL,
     created_by TEXT,
     created_at BIGINT NOT NULL,
     closes_at  BIGINT,
     closed_at  BIGINT,
     status     TEXT NOT NULL DEFAULT 'open',
     teams      JSONB NOT NULL DEFAULT '[]'::jsonb)`,
  `CREATE TABLE IF NOT EXISTS demo_lineup (
     id         INTEGER PRIMARY KEY,
     teams      JSONB NOT NULL DEFAULT '[]'::jsonb,
     updated_at BIGINT)`,
  `CREATE TABLE IF NOT EXISTS attendees (
     session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
     user_id    TEXT NOT NULL,
     at         BIGINT NOT NULL,
     status     TEXT NOT NULL DEFAULT 'in',
     PRIMARY KEY (session_id, user_id))`,
  // nâng cấp database cũ: thêm cột trạng thái (in = tham gia, busy = báo bận)
  `ALTER TABLE attendees ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'in'`,
  // vai trò mong muốn của thành viên
  `ALTER TABLE players ADD COLUMN IF NOT EXISTS role TEXT`,
  // giờ tập trung của đợt điểm danh
  `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS meet_time TEXT`,
  // xóa thành viên = ẩn (giữ hồ sơ để lệnh đồng bộ khôi phục được nếu họ vẫn ở kênh chat)
  `ALTER TABLE players ADD COLUMN IF NOT EXISTS removed_at BIGINT`,
  // sa bàn chiến thuật: mỗi dòng là một phương án (vị trí cờ, mũi tên)
  `CREATE TABLE IF NOT EXISTS boards (
     id         SERIAL PRIMARY KEY,
     name       TEXT NOT NULL,
     data       JSONB NOT NULL DEFAULT '{}'::jsonb,
     created_at BIGINT NOT NULL,
     updated_at BIGINT NOT NULL)`,
];

export async function ensureSchema() {
  const run = getDriver();
  for (const stmt of SCHEMA) await run(stmt, []);
}

// Chạy 1 câu SQL, trả về mảng dòng. Nếu bảng chưa có thì tự tạo rồi chạy lại.
export async function q(text, params = []) {
  const run = getDriver();
  try {
    return await run(text, params);
  } catch (err) {
    if (err?.code === '42P01' || err?.code === '42703') { // thiếu bảng / thiếu cột → tạo rồi chạy lại
      await ensureSchema();
      return run(text, params);
    }
    throw err;
  }
}
