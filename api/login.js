import { json, fail, readJson, safeEqual, adminPassword, authToken, authCookie } from '../lib/http.js';

export async function POST(request) {
  if (!adminPassword()) return fail('Chưa đặt biến môi trường ADMIN_PASSWORD trên Vercel', 503);
  const body = await readJson(request);
  if (safeEqual(String(body.password ?? ''), adminPassword())) {
    return json({ ok: true }, 200, { 'Set-Cookie': authCookie(request, authToken(), 60 * 60 * 24 * 30) });
  }
  await new Promise((r) => setTimeout(r, 800)); // chống dò mật khẩu
  return fail('Sai mật khẩu', 401);
}
