import { json, authCookie } from '../lib/http.js';

export function POST(request) {
  return json({ ok: true }, 200, { 'Set-Cookie': authCookie(request, '', 0) });
}
