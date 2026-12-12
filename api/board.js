// /api/board — sa bàn chiến thuật (các phương án xếp cờ)
//   GET                 → danh sách phương án
//   GET ?id=1           → một phương án (kèm vị trí cờ, mũi tên)
//   PUT {id?, name, data} → lưu (không có id = tạo mới)
//   DELETE ?id=1        → xóa
import * as store from '../lib/store.js';
import { json, fail, readJson, requireAdmin } from '../lib/http.js';

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return json({ boards: await store.listBoards() });
  const board = await store.getBoard(id);
  return board ? json(board) : fail('Không tìm thấy phương án', 404);
}

export async function PUT(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJson(request);
  const board = await store.saveBoard({ id: body.id, name: body.name, data: body.data });
  return board ? json(board) : fail('Không tìm thấy phương án', 404);
}

export async function DELETE(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get('id');
  return (await store.deleteBoard(id)) ? json({ ok: true }) : fail('Không tìm thấy phương án', 404);
}
