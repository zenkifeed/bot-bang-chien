import * as store from '../lib/store.js';
import { json, requireAdmin } from '../lib/http.js';

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  return json(await store.listPlayers());
}
