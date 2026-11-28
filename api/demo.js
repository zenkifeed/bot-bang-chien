// /api/demo — đội hình demo (xếp thử bằng toàn bộ thành viên, không cần đợt điểm danh)
//   GET            → đội hình demo + danh sách thành viên
//   PUT {teams}    → lưu
import * as store from '../lib/store.js';
import { json, readJson, requireAdmin } from '../lib/http.js';

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  return json(await store.getDemo());
}

export async function PUT(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJson(request);
  return json(await store.setDemoTeams(body.teams));
}
