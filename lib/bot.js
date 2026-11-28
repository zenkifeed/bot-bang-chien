// Xử lý mọi tương tác Discord gửi tới (lệnh slash, nút bấm, form).
// Discord yêu cầu trả lời trong 3 giây, nên việc phụ (cập nhật tin nhắn khác) chạy nền qua `later`.
import config from '../config.js';
import * as store from './store.js';
import {
  env, EPHEMERAL, PERM_ADMINISTRATOR, PERM_MANAGE_GUILD, mpName, isMonPhai, escapeMd,
  renderSession, refreshSessionMessage, registerModal, modalValues, discordApi,
} from './discord.js';

const reply = (content) => ({ type: 4, data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } } });
const update = (view) => ({ type: 7, data: renderSession(view) });

function optionsOf(data) {
  const out = {};
  let sub = null;
  for (const o of data?.options || []) {
    if (o.type === 1) {
      sub = o.name;
      for (const so of o.options || []) out[so.name] = so.value;
    } else out[o.name] = o.value;
  }
  return { sub, opts: out };
}

function isAdmin(i, session) {
  const user = i.member?.user || i.user;
  if (session && user?.id === session.createdBy) return true;
  let perms = 0n;
  try { perms = BigInt(i.member?.permissions || 0); } catch {}
  if (perms & PERM_ADMINISTRATOR || perms & PERM_MANAGE_GUILD) return true;
  const { adminRoleId } = env();
  return !!adminRoleId && (i.member?.roles || []).includes(adminRoleId);
}

// Cập nhật tin nhắn điểm danh của các đợt đang mở có người này (khi họ đổi tên / phái)
async function refreshForUser(userId, exceptId) {
  for (const s of await store.openSessionsWithUser(userId)) {
    if (s.id !== exceptId) await refreshSessionMessage(await store.viewSession(s));
  }
}

// Nếu form được mở từ chính tin nhắn điểm danh thì tin đó sẽ được cập nhật trực tiếp, không cần làm lại
function fromSessionMsgId(i, sid) {
  const ok = i.message && (i.message.components || []).some((row) =>
    (row.components || []).some((c) => String(c.custom_id || '').endsWith(`:${sid}`)));
  return ok ? sid : null;
}

async function refreshExpired(list) {
  for (const s of list) await refreshSessionMessage(await store.viewSession(s));
}

export async function handleInteraction(i, { publicUrl, later }) {
  const user = i.member?.user || i.user;
  const expired = await store.expireDue();
  if (expired.length) later(refreshExpired(expired));

  // ------------------------------------------------ lệnh slash
  if (i.type === 2) {
    const name = i.data?.name;
    const { sub, opts } = optionsOf(i.data);

    if (name === 'dangky') {
      const nickname = String(opts.nickname || '').trim();
      const monPhai = opts.monphai;
      if (!nickname || !monPhai) {
        const prevPlayer = await store.getPlayer(user.id);
        return registerModal(0, { prevPlayer, suggestedName: i.member?.nick || user.global_name || user.username });
      }
      if (!isMonPhai(monPhai)) return reply('Môn phái không hợp lệ.');
      await store.upsertPlayer({ userId: user.id, username: user.username, nickname, monPhai });
      later(refreshForUser(user.id));
      return reply(`✅ Đã lưu: **${escapeMd(nickname)}** — ${mpName(monPhai)}`);
    }

    if (name === 'hoso') {
      const p = await store.getPlayer(user.id);
      return reply(p
        ? `🪪 **${escapeMd(p.nickname)}** — ${mpName(p.monPhai)}\n_Muốn sửa? Dùng \`/dangky\`._`
        : 'Bạn chưa đăng ký. Dùng `/dangky` hoặc bấm **Điểm danh** ở một đợt đang mở.');
    }

    if (name === 'diemdanh') {
      if (sub === 'web') return reply(`🔗 Trang xếp đội: ${publicUrl}`);

      if (sub === 'dong') {
        const s = await store.latestOpen(i.guild_id, i.channel_id);
        if (!s) return reply('Không có đợt điểm danh nào đang mở.');
        const closed = await store.setStatus(s.id, 'closed');
        const view = await store.viewSession(closed);
        later(refreshSessionMessage(view));
        return reply(`🔒 Đã đóng **${escapeMd(s.title)}** (#${s.id}) — ${view.attendees.length} người.\nXếp đội: ${publicUrl}/#${s.id}`);
      }

      if (sub === 'mo') {
        const title = String(opts.tieude || '').trim() || 'Bang chiến';
        const minutes = Number(opts.thoigian) || 0;
        const s = await store.createSession({
          guildId: i.guild_id, channelId: i.channel_id, title, createdBy: user.id,
          closesAt: minutes ? Date.now() + minutes * 60_000 : null, teamCount: config.defaultTeamCount,
        });
        // Tin nhắn điểm danh chính là câu trả lời của lệnh này. Lấy ID của nó sau khi gửi xong.
        later((async () => {
          const { appId } = env();
          for (let k = 0; k < 4; k++) {
            await new Promise((r) => setTimeout(r, 1200));
            try {
              const msg = await discordApi('GET', `/webhooks/${appId}/${i.token}/messages/@original`);
              if (msg?.id) return store.setMessageIfMissing(s.id, msg.id);
            } catch { /* thử lại */ }
          }
        })());
        return { type: 4, data: renderSession({ ...s, attendees: [] }) };
      }
    }
    return reply('Lệnh không xác định.');
  }

  // ------------------------------------------------ nút bấm
  if (i.type === 3) {
    const [ns, action, sid] = String(i.data?.custom_id || '').split(':');
    if (ns !== 'att') return reply('Nút không xác định.');
    if (i.message?.id) later(store.setMessageIfMissing(sid, i.message.id));

    const s = await store.getSession(sid);
    if (!s) return reply('Đợt điểm danh này không còn tồn tại.');

    if (action === 'close') {
      if (!isAdmin(i, s)) return reply('⛔ Chỉ admin mới đóng được điểm danh.');
      return update(await store.viewSession(await store.setStatus(s.id, 'closed')));
    }

    if (action === 'edit') {
      const prevPlayer = await store.getPlayer(user.id);
      return registerModal(s.id, { prevPlayer, mode: 'edit', suggestedName: i.member?.nick || user.global_name || user.username });
    }

    if (s.status !== 'open') return update(await store.viewSession(s)); // làm mới tin nhắn → hiện "Đã đóng"

    if (action === 'in') {
      const p = await store.getPlayer(user.id);
      if (!p) return registerModal(s.id, { suggestedName: i.member?.nick || user.global_name || user.username });
      const r = await store.checkIn(s.id, user.id);
      if (r === 'already') return reply(`Bạn đã điểm danh rồi: **${escapeMd(p.nickname)}** — ${mpName(p.monPhai)}\n_Sai thông tin? Bấm **Sửa thông tin**._`);
      return update(await store.viewSession(s.id)); // danh sách mới hiện ngay trên tin nhắn
    }

    if (action === 'out') {
      const r = await store.checkOut(s.id, user.id);
      if (r !== 'ok') return reply('Bạn chưa điểm danh đợt này.');
      return update(await store.viewSession(s.id));
    }
    return reply('Nút không xác định.');
  }

  // ------------------------------------------------ form đăng ký
  if (i.type === 5) {
    const [ns, sid = '0', mode = 'in'] = String(i.data?.custom_id || '').split(':');
    if (ns !== 'reg') return reply('Form không xác định.');
    const values = modalValues(i.data);
    const nickname = String(values.nickname || '').trim();
    const monPhai = Array.isArray(values.monphai) ? values.monphai[0] : values.monphai;
    if (!nickname || !isMonPhai(monPhai)) return reply('Thông tin không hợp lệ, thử lại nhé.');

    await store.upsertPlayer({ userId: user.id, username: user.username, nickname, monPhai });
    let result = null;
    if (sid !== '0' && mode === 'in') result = await store.checkIn(sid, user.id);
    later(refreshForUser(user.id, fromSessionMsgId(i, sid)));

    // Form mở từ nút trên tin nhắn điểm danh → cập nhật luôn tin nhắn đó
    const fromSessionMsg = fromSessionMsgId(i, sid) !== null;
    if (sid !== '0' && fromSessionMsg) {
      const view = await store.viewSession(sid);
      if (view) return update(view);
    }
    let msg = `✅ Đã lưu: **${escapeMd(nickname)}** — ${mpName(monPhai)}`;
    if (result === 'ok' || result === 'already') msg += '\n✅ Đã điểm danh.';
    else if (result === 'closed') msg += '\n⚠️ Đợt điểm danh đã đóng.';
    return reply(msg);
  }

  return reply('Không hỗ trợ.');
}
