// /api/session?id=<mã đợt>
//   GET                          → chi tiết + danh sách điểm danh
//   PUT    {teams}               → lưu cách xếp đội
//   DELETE                       → xóa đợt
//   POST   ?action=status {status:'open'|'closed'}
//   POST   ?action=remove {userId}
//   POST   ?action=post-teams {mention}
//   POST   ?action=post-image&mention=1  (thân là ảnh PNG)
//   POST   ?action=post-image&kind=board&name=…  (ảnh sa bàn chiến thuật)
import * as store from '../lib/store.js';
import { refreshSessionMessage, renderDeleted, postTeams, postTeamsImage, postBoardImage, discordApi } from '../lib/discord.js';
import { json, fail, readJson, requireAdmin, softly } from '../lib/http.js';

const idOf = (request) => new URL(request.url).searchParams.get('id');

async function load(request) {
  const denied = requireAdmin(request);
  if (denied) return { res: denied };
  await store.expireDue();
  const s = await store.getSession(idOf(request));
  if (!s) return { res: fail('Không tìm thấy đợt điểm danh', 404) };
  return { s };
}

export async function GET(request) {
  const { res, s } = await load(request);
  if (res) return res;
  return json(await store.viewSession(s));
}

export async function PUT(request) {
  const { res, s } = await load(request);
  if (res) return res;
  const body = await readJson(request);
  const saved = await store.setTeams(s.id, body.teams);
  return json(await store.viewSession(saved));
}

export async function DELETE(request) {
  const { res, s } = await load(request);
  if (res) return res;
  await store.deleteSession(s.id);
  if (s.messageId) {
    await softly(() => discordApi('PATCH', `/channels/${s.channelId}/messages/${s.messageId}`, renderDeleted(s.title)));
  }
  return json({ ok: true });
}

export async function POST(request) {
  const { res, s } = await load(request);
  if (res) return res;
  const params = new URL(request.url).searchParams;
  const action = params.get('action');

  if (action === 'post-image') {
    const png = new Uint8Array(await request.arrayBuffer());
    const isPng = png.length > 8 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47;
    if (!isPng) return fail('Ảnh không hợp lệ');
    if (png.length > 4 * 1024 * 1024) return fail('Ảnh quá lớn (tối đa 4MB)');
    try {
      if (params.get('kind') === 'board') await postBoardImage(s, png, String(params.get('name') || '').slice(0, 60));
      else await postTeamsImage(await store.viewSession(s.id), png, { mention: params.get('mention') === '1' });
      return json({ ok: true });
    } catch (err) {
      return fail(`Không gửi được lên Discord: ${err.message}`, 502);
    }
  }

  const body = await readJson(request);

  if (action === 'status') {
    if (!['open', 'closed'].includes(body.status)) return fail('Trạng thái không hợp lệ');
    const updated = await store.setStatus(s.id, body.status);
    const view = await store.viewSession(updated);
    const warn = await softly(() => refreshSessionMessage(view));
    return json({ ok: true, warn });
  }

  if (action === 'remove') {
    await store.checkOut(s.id, String(body.userId || ''), { force: true });
    const warn = await softly(async () => refreshSessionMessage(await store.viewSession(s.id)));
    return json({ ok: true, warn });
  }

  if (action === 'post-teams') {
    try {
      await postTeams(await store.viewSession(s.id), { mention: !!body.mention });
      return json({ ok: true });
    } catch (err) {
      return fail(`Không gửi được lên Discord: ${err.message}`, 502);
    }
  }

  return fail('Thao tác không hợp lệ');
}
