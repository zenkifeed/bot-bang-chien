// /api/players
//   GET                      → danh sách thành viên đã đăng ký
//   DELETE {userIds: [...]}  → xóa thành viên (gỡ luôn khỏi các đợt điểm danh)
import * as store from '../lib/store.js';
import { refreshSessionMessage } from '../lib/discord.js';
import { json, fail, readJson, requireAdmin, softly } from '../lib/http.js';

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  return json(await store.listPlayers());
}

export async function DELETE(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJson(request);
  if (!Array.isArray(body.userIds) || !body.userIds.length) return fail('Chưa chọn thành viên nào');
  const { deleted, openSessions } = await store.deletePlayers(body.userIds);
  // cập nhật tin nhắn điểm danh của các đợt đang mở có những người này
  let warn = null;
  for (const s of openSessions) warn = (await softly(async () => refreshSessionMessage(await store.viewSession(s)))) || warn;
  return json({ ok: true, deleted, warn });
}
