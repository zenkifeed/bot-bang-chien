// Xử lý mọi tương tác Discord gửi tới (lệnh slash, nút bấm, form).
// Discord yêu cầu trả lời trong 3 giây, nên việc phụ (cập nhật tin nhắn khác) chạy nền qua `later`.
import config from '../config.js';
import * as store from './store.js';
import {
  env, EPHEMERAL, PERM_ADMINISTRATOR, PERM_MANAGE_GUILD, mpName, isMonPhai, escapeMd,
  renderSession, refreshSessionMessage, registerModal, modalValues, discordApi, isRole, personalPanel,
} from './discord.js';
import { previewSync, applySync, REASONS } from './sync.js';

const reply = (content) => ({ type: 4, data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } } });
const update = (view) => ({ type: 7, data: renderSession(view) });
const isEphemeral = (msg) => !!msg && (Number(msg.flags || 0) & EPHEMERAL) !== 0;

// Trả về khung trạng thái riêng: bấm từ khung riêng → sửa luôn khung đó; bấm từ tin nhắn chung → gửi khung mới
function panel(i, sessionId, status, player) {
  return { type: isEphemeral(i.message) ? 7 : 4, data: personalPanel(sessionId, status, player) };
}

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

// Ai là admin của bot:
//  - Có đặt ADMIN_ROLE_ID → CHỈ người có role đó (an toàn kể cả khi server cấp quyền rộng cho mọi người)
//  - Không đặt → người có quyền Administrator hoặc Manage Server
function isAdmin(i) {
  const { adminRoleId } = env();
  if (adminRoleId) return (i.member?.roles || []).includes(adminRoleId);
  let perms = 0n;
  try { perms = BigInt(i.member?.permissions || 0); } catch {}
  return (perms & PERM_ADMINISTRATOR) !== 0n || (perms & PERM_MANAGE_GUILD) !== 0n;
}

const NO_ADMIN = '⛔ Chỉ admin mới dùng được lệnh này.';

// Có đặt MEMBER_ROLE_ID → chỉ người có role đó (hoặc admin) mới đăng ký / điểm danh / báo bận được
function isMember(i) {
  const { memberRoleIds } = env();
  if (!memberRoleIds.length || isAdmin(i)) return true;
  return (i.member?.roles || []).some((r) => memberRoleIds.includes(r));
}

function notMember() {
  const roles = env().memberRoleIds.map((id) => `<@&${id}>`).join(' hoặc ');
  return reply(`⛔ Chỉ thành viên có role ${roles} mới điểm danh được. Liên hệ admin bang để được cấp role.`);
}

// Cập nhật tin nhắn điểm danh của các đợt đang mở có người này (khi họ đổi tên / phái)
async function refreshForUser(userId, exceptId) {
  for (const s of await store.openSessionsWithUser(userId)) {
    if (s.id !== exceptId) await refreshSessionMessage(await store.viewSession(s));
  }
}

async function refreshExpired(list) {
  for (const s of list) await refreshSessionMessage(await store.viewSession(s));
}

// ------------------------------------------------ đồng bộ thành viên (/dongbo)
// Discord chỉ chờ 3 giây, việc hỏi danh sách thành viên có thể lâu hơn → trả lời "đang xử lý"
// rồi sửa lại tin nhắn khi xong.
const editOriginal = (token, data) =>
  discordApi('PATCH', `/webhooks/${env().appId}/${token}/messages/@original`, { allowed_mentions: { parse: [] }, ...data });

function syncList(list, max = 30) {
  const lines = list.slice(0, max).map((r) =>
    `• **${escapeMd(r.nickname)}** — ${mpName(r.monPhai)} · _${REASONS[r.reason] || r.reason}_`);
  if (list.length > max) lines.push(`… và ${list.length - max} người khác`);
  return lines.join('\n');
}

function syncPreviewMessage(p) {
  const head = `🔄 **Đồng bộ thành viên với kênh <#${p.channel.id}>**\n`
    + `Đang có **${p.total}** người đăng ký · còn ở server và xem được kênh: **${p.keep}**`;
  if (!p.remove.length && !p.restore.length) return { content: `${head}\n\n✅ Danh sách đã khớp, không cần thay đổi.`, components: [] };
  const parts = [head];
  if (p.restore.length) parts.push(`♻️ Sẽ **khôi phục ${p.restore.length}** người từng bị xóa nhưng vẫn xem được kênh (giữ nickname / phái cũ):\n${syncList(p.restore)}`);
  if (p.remove.length) parts.push(`🗑️ Sẽ **xóa ${p.remove.length}** người khỏi danh sách thành viên (gỡ luôn khỏi các đợt điểm danh):\n${syncList(p.remove)}`);
  parts.push('_Bấm xác nhận để áp dụng._');
  const label = [p.restore.length && `khôi phục ${p.restore.length}`, p.remove.length && `xóa ${p.remove.length}`].filter(Boolean).join(' · ');
  return {
    content: parts.join('\n\n').slice(0, 1990),
    components: [{
      type: 1,
      components: [
        { type: 2, style: p.remove.length ? 4 : 3, label: `Xác nhận: ${label}`, emoji: { name: '✅' }, custom_id: 'sync:apply' },
        { type: 2, style: 2, label: 'Hủy', custom_id: 'sync:cancel' },
      ],
    }],
  };
}

function syncResultMessage(r) {
  if (!r.deleted && !r.restored) return { content: `✅ Danh sách đã khớp với <#${r.channel.id}>, không cần thay đổi.`, components: [] };
  const parts = [`✅ Đã đồng bộ với <#${r.channel.id}> — còn **${r.total - r.deleted + r.restored}** thành viên.`];
  if (r.restored) parts.push(`♻️ Đã khôi phục **${r.restored}** người:\n${syncList(r.restoredList)}`);
  if (r.deleted) parts.push(`🗑️ Đã xóa **${r.deleted}** người:\n${syncList(r.removed)}`);
  if (r.warn) parts.push(`⚠️ Chưa cập nhật được tin nhắn điểm danh: ${r.warn}`);
  return { content: parts.join('\n\n').slice(0, 1990), components: [] };
}

const syncError = (err) => ({ content: `⚠️ Không đồng bộ được: ${String(err?.message || err).slice(0, 1500)}`, components: [] });

export async function handleInteraction(i, { publicUrl, later }) {
  const user = i.member?.user || i.user;
  const expired = await store.expireDue();
  if (expired.length) later(refreshExpired(expired));

  // ------------------------------------------------ lệnh slash
  if (i.type === 2) {
    const name = i.data?.name;
    const { sub, opts } = optionsOf(i.data);

    if (name === 'dangky') {
      if (!isMember(i)) return notMember();
      const nickname = String(opts.nickname || '').trim();
      const monPhai = opts.monphai;
      const role = opts.vaitro;
      if (!nickname || !monPhai) {
        const prevPlayer = await store.getPlayer(user.id);
        return registerModal(0, { prevPlayer, suggestedName: i.member?.nick || user.global_name || user.username });
      }
      if (!isMonPhai(monPhai)) return reply('Môn phái không hợp lệ.');
      if (role && !isRole(role)) return reply('Vai trò không hợp lệ.');
      const p = await store.upsertPlayer({ userId: user.id, username: user.username, nickname, monPhai, role: role || undefined });
      later(refreshForUser(user.id));
      return reply(`✅ Đã lưu: **${escapeMd(nickname)}** — ${mpName(monPhai)}${p.role ? ` · ${p.role}` : ''}`);
    }

    if (name === 'hoso') {
      const p = await store.getPlayer(user.id);
      return reply(p
        ? `🪪 **${escapeMd(p.nickname)}** — ${mpName(p.monPhai)} · Vai trò: **${p.role || 'chưa chọn'}**\n_Muốn sửa? Dùng \`/dangky\`._`
        : 'Bạn chưa đăng ký. Dùng `/dangky` hoặc bấm **Điểm danh** ở một đợt đang mở.');
    }

    if (name === 'dongbo') {
      if (!isAdmin(i)) return reply(NO_ADMIN);
      later((async () => {
        let data;
        try { data = syncPreviewMessage(await previewSync(i.guild_id)); } catch (err) { data = syncError(err); }
        await editOriginal(i.token, data);
      })());
      return { type: 5, data: { flags: EPHEMERAL } }; // "Bot đang suy nghĩ…"
    }

    if (name === 'diemdanh') {
      if (!isAdmin(i)) return reply(NO_ADMIN);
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
        const meetTime = String(opts.giotaptrung || '').trim() || null;
        const s = await store.createSession({
          guildId: i.guild_id, channelId: i.channel_id, title, createdBy: user.id, meetTime,
          closesAt: minutes ? Date.now() + minutes * 60_000 : null,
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
    if (ns === 'sync') {
      if (!isAdmin(i)) return reply(NO_ADMIN);
      if (action === 'cancel') return { type: 7, data: { content: 'Đã hủy đồng bộ, không thay đổi gì.', components: [] } };
      if (action === 'apply') {
        later((async () => {
          let data;
          try { data = syncResultMessage(await applySync(i.guild_id)); } catch (err) { data = syncError(err); }
          await editOriginal(i.token, data);
        })());
        return { type: 7, data: { content: '⏳ Đang kiểm tra lại với Discord và áp dụng…', components: [] } };
      }
      return reply('Nút không xác định.');
    }
    if (ns !== 'att') return reply('Nút không xác định.');
    if (i.message?.id && !isEphemeral(i.message)) later(store.setMessageIfMissing(sid, i.message.id));
    // Cập nhật số lượng trên tin nhắn điểm danh chung (chạy nền)
    const refreshPublic = () => later((async () => refreshSessionMessage(await store.viewSession(sid)))());

    const s = await store.getSession(sid);
    if (!s) return reply('Đợt điểm danh này không còn tồn tại.');

    if (action === 'close') { // nút cũ trên các tin nhắn tạo trước bản này
      if (!isAdmin(i)) return reply('⛔ Chỉ admin mới đóng được điểm danh (dùng `/diemdanh dong`).');
      return update(await store.viewSession(await store.setStatus(s.id, 'closed')));
    }

    if (!isMember(i)) return notMember();

    if (action === 'edit') {
      const prevPlayer = await store.getPlayer(user.id);
      return registerModal(s.id, { prevPlayer, mode: 'edit', suggestedName: i.member?.nick || user.global_name || user.username });
    }

    if (s.status !== 'open') {
      if (isEphemeral(i.message)) return reply('🔒 Đợt điểm danh này đã đóng.');
      return update(await store.viewSession(s)); // làm mới tin nhắn → hiện "Đã đóng"
    }

    if (action === 'in') {
      const p = await store.getPlayer(user.id);
      if (!p) return registerModal(s.id, { suggestedName: i.member?.nick || user.global_name || user.username });
      const r = await store.checkIn(s.id, user.id);
      if (r === 'ok') refreshPublic();
      return panel(i, s.id, 'in', p);
    }

    if (action === 'busy') {
      const p = await store.getPlayer(user.id);
      if (!p) return registerModal(s.id, { mode: 'busy', suggestedName: i.member?.nick || user.global_name || user.username });
      const r = await store.setAttendance(s.id, user.id, 'busy');
      if (r === 'ok') refreshPublic();
      return panel(i, s.id, 'busy', p);
    }

    if (action === 'out') {
      const r = await store.checkOut(s.id, user.id);
      if (r !== 'ok') return reply('Bạn chưa điểm danh đợt này.');
      refreshPublic();
      return reply('👋 Đã hủy điểm danh.');
    }
    return reply('Nút không xác định.');
  }

  // ------------------------------------------------ form đăng ký
  if (i.type === 5) {
    const [ns, sid = '0', mode = 'in'] = String(i.data?.custom_id || '').split(':');
    if (ns !== 'reg') return reply('Form không xác định.');
    if (!isMember(i)) return notMember();
    const values = modalValues(i.data);
    const nickname = String(values.nickname || '').trim();
    const monPhai = Array.isArray(values.monphai) ? values.monphai[0] : values.monphai;
    const role = Array.isArray(values.vaitro) ? values.vaitro[0] : values.vaitro;
    if (!nickname || !isMonPhai(monPhai)) return reply('Thông tin không hợp lệ, thử lại nhé.');
    if (role && !isRole(role)) return reply('Vai trò không hợp lệ, thử lại nhé.');

    await store.upsertPlayer({ userId: user.id, username: user.username, nickname, monPhai, role: role || undefined });
    let result = null;
    if (sid !== '0' && (mode === 'in' || mode === 'busy')) result = await store.setAttendance(sid, user.id, mode);
    later(refreshForUser(user.id)); // cập nhật số lượng trên các tin nhắn điểm danh đang mở

    if (result === 'ok' || result === 'already') {
      return { type: 4, data: personalPanel(sid, mode, { nickname, monPhai }) };
    }
    let msg = `✅ Đã lưu: **${escapeMd(nickname)}** — ${mpName(monPhai)}${role ? ` · ${role}` : ''}`;
    if (result === 'ok' || result === 'already') msg += mode === 'busy' ? '\n🙅 Đã báo bận.' : '\n✅ Đã điểm danh.';
    else if (result === 'closed') msg += '\n⚠️ Đợt điểm danh đã đóng.';
    return reply(msg);
  }

  return reply('Không hỗ trợ.');
}
