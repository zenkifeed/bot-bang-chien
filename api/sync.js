// /api/sync — đồng bộ danh sách thành viên với Discord
//   GET                       → xem trước: ai đã rời server / không xem được kênh chat của bang
//   POST {userIds, restoreIds} → kiểm tra lại với Discord rồi xóa / khôi phục những người được chọn
import { previewSync, applySync } from '../lib/sync.js';
import { json, fail, readJson, requireAdmin } from '../lib/http.js';

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    return json(await previewSync());
  } catch (err) {
    return fail(err.message, 502);
  }
}

export async function POST(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJson(request);
  const removeIds = Array.isArray(body.userIds) ? body.userIds : [];
  const restoreIds = Array.isArray(body.restoreIds) ? body.restoreIds : [];
  if (!removeIds.length && !restoreIds.length) return fail('Chưa chọn ai');
  try {
    const r = await applySync(undefined, { removeIds, restoreIds });
    return json({ ok: true, deleted: r.deleted, restored: r.restored, removed: r.removed, warn: r.warn });
  } catch (err) {
    return fail(err.message, 502);
  }
}
