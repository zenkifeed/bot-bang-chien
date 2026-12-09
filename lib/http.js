// Tiện ích cho các API của trang web: trả JSON, đăng nhập bằng cookie, chạy việc nền.
import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

export const fail = (message, status = 400) => json({ error: message }, status);

export async function readJson(request) {
  try { return await request.json(); } catch { return {}; }
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
export const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

export const adminPassword = () => process.env.ADMIN_PASSWORD || '';

// Token đăng nhập ổn định giữa các lần chạy (serverless không giữ bộ nhớ)
export function authToken() {
  const secret = process.env.SESSION_SECRET || process.env.DISCORD_TOKEN || 'bang-chien';
  return crypto.createHmac('sha256', secret).update(`admin:${adminPassword()}`).digest('hex');
}

function cookies(request) {
  const out = {};
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

// Trả về Response 401 nếu chưa đăng nhập, null nếu hợp lệ
export function requireAdmin(request) {
  if (!adminPassword()) return fail('Chưa đặt biến môi trường ADMIN_PASSWORD trên Vercel', 503);
  const c = cookies(request).bc_auth;
  return c && safeEqual(c, authToken()) ? null : fail('Chưa đăng nhập', 401);
}

export function authCookie(request, value, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `bc_auth=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function publicUrl(request) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return new URL(request.url).origin;
}

// Chạy việc nền sau khi đã trả lời (Vercel giữ hàm sống tới khi xong)
export function later(promise) {
  const p = Promise.resolve(promise).catch((err) => console.warn('[nền]', err?.message || err));
  try { waitUntil(p); } catch { /* chạy trên máy: không cần */ }
  return p;
}

// Lỗi gọi Discord không được làm hỏng thao tác trên web
export async function softly(fn) {
  try { await fn(); return null; } catch (err) { console.warn('[discord]', err.message); return err.message; }
}
