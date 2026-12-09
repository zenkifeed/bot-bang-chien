import * as store from '../lib/store.js';
import { refreshSessionMessage } from '../lib/discord.js';
import { json, requireAdmin, later } from '../lib/http.js';

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const expired = await store.expireDue();
  for (const s of expired) later((async () => refreshSessionMessage(await store.viewSession(s)))());
  const list = await store.listSessions();
  return json(list.map(({ id, title, status, createdAt, closesAt, count }) => ({ id, title, status, createdAt, closesAt, count })));
}
