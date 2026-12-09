// Đồng bộ danh sách thành viên với Discord:
// ai đã rời server, hoặc còn ở server nhưng không xem được kênh chat của bang (config.syncChannelName
// hoặc SYNC_CHANNEL_ID) — tức là không tag được ở kênh đó — thì bị xóa khỏi danh sách thành viên.
import config from '../config.js';
import * as store from './store.js';
import { env, discordApi, refreshSessionMessage, PERM_ADMINISTRATOR } from './discord.js';

const PERM_VIEW_CHANNEL = 1n << 10n;
const big = (v) => { try { return BigInt(v || 0); } catch { return 0n; } };

export const REASONS = { left: 'Đã rời server', noaccess: 'Không xem được kênh', back: 'Vẫn ở kênh' };

// ---------------------------------------------------------------- kênh cần kiểm tra
// So tên kênh chỉ theo chữ và số, bỏ emoji / ký tự trang trí: "💬﹕chat⋅saber" → "chatsaber"
export const channelKey = (name) => String(name || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

async function findChannel(guildId) {
  const id = (process.env.SYNC_CHANNEL_ID || '').trim();
  if (id) return discordApi('GET', `/channels/${id}`);
  const want = channelKey(config.syncChannelName);
  if (!want) throw new Error('Chưa cấu hình kênh để đồng bộ (syncChannelName trong config.js hoặc biến SYNC_CHANNEL_ID).');
  const channels = await discordApi('GET', `/guilds/${guildId}/channels`);
  const text = channels.filter((c) => c.type === 0 || c.type === 5); // kênh chữ / kênh thông báo
  const found = text.find((c) => channelKey(c.name) === want) || text.find((c) => channelKey(c.name).includes(want));
  if (!found) {
    throw new Error(`Không tìm thấy kênh "${config.syncChannelName}". Kiểm tra lại tên kênh, cho bot quyền xem kênh, `
      + 'hoặc đặt biến môi trường SYNC_CHANNEL_ID = ID của kênh.');
  }
  return found;
}

// ---------------------------------------------------------------- thành viên server
// Cách nhanh: lấy cả danh sách (cần bật "Server Members Intent" cho bot).
// Chưa bật thì hỏi từng người một (chậm hơn nhưng không cần bật gì).
async function fetchMembers(guildId, userIds) {
  try {
    const map = new Map();
    let after = '0';
    for (let page = 0; page < 50; page++) {
      const list = await discordApi('GET', `/guilds/${guildId}/members?limit=1000&after=${after}`);
      for (const m of list) map.set(m.user.id, m);
      if (list.length < 1000) break;
      after = list[list.length - 1].user.id;
    }
    if (!map.size) throw Object.assign(new Error('Discord trả về danh sách rỗng'), { status: 403 });
    return map;
  } catch (err) {
    if (err.status !== 403) throw err;
  }
  const map = new Map();
  const queue = [...userIds];
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        map.set(id, await discordApi('GET', `/guilds/${guildId}/members/${id}`));
      } catch (err) {
        if (err.status === 404) map.set(id, null); // không còn trong server
        else throw err; // lỗi khác → dừng hẳn, không xóa nhầm ai
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  for (const [id, m] of map) if (!m) map.delete(id);
  return map;
}

// ---------------------------------------------------------------- quyền xem kênh (theo đúng cách Discord tính)
export function canViewChannel(member, guild, channel) {
  const uid = member.user?.id;
  if (uid && uid === guild.owner_id) return true;
  const rolePerms = new Map((guild.roles || []).map((r) => [r.id, big(r.permissions)]));
  let perms = rolePerms.get(guild.id) || 0n; // @everyone
  for (const r of member.roles || []) perms |= rolePerms.get(r) || 0n;
  if ((perms & PERM_ADMINISTRATOR) !== 0n) return true;

  const ow = channel.permission_overwrites || [];
  const everyone = ow.find((o) => o.id === guild.id);
  if (everyone) perms = (perms & ~big(everyone.deny)) | big(everyone.allow);
  let allow = 0n;
  let deny = 0n;
  for (const o of ow) {
    if (Number(o.type) === 0 && o.id !== guild.id && (member.roles || []).includes(o.id)) {
      allow |= big(o.allow);
      deny |= big(o.deny);
    }
  }
  perms = (perms & ~deny) | allow;
  const own = ow.find((o) => Number(o.type) === 1 && o.id === uid);
  if (own) perms = (perms & ~big(own.deny)) | big(own.allow);
  return (perms & PERM_VIEW_CHANNEL) !== 0n;
}

// ---------------------------------------------------------------- xem trước
// remove: đang trong danh sách nhưng đã rời server / không xem được kênh
// restore: từng bị xóa nhưng vẫn ở server và xem được kênh → khôi phục hồ sơ cũ
export async function previewSync(fallbackGuildId) {
  const guildId = env().guildId || fallbackGuildId;
  if (!guildId) throw new Error('Chưa đặt biến môi trường GUILD_ID (ID server Discord) trên Vercel.');
  const [players, removed] = await Promise.all([store.listPlayers(), store.listRemovedPlayers()]);
  const [guild, channel] = await Promise.all([discordApi('GET', `/guilds/${guildId}`), findChannel(guildId)]);
  const members = await fetchMembers(guildId, [...players, ...removed].map((p) => p.userId));
  const sees = (id) => {
    const m = members.get(id);
    return !m ? 'left' : canViewChannel(m, guild, channel) ? null : 'noaccess';
  };
  const pick = (p, reason) => ({ userId: p.userId, nickname: p.nickname, monPhai: p.monPhai, username: p.username, reason });

  const remove = [];
  for (const p of players) {
    const reason = sees(p.userId);
    if (reason) remove.push(pick(p, reason));
  }
  const restore = removed.filter((p) => !sees(p.userId)).map((p) => pick(p, 'back'));
  return {
    channel: { id: channel.id, name: channel.name },
    total: players.length,
    keep: players.length - remove.length,
    remove,
    restore,
  };
}

// Áp dụng. Luôn kiểm tra lại từ Discord ngay lúc làm; removeIds / restoreIds (nếu có) giới hạn
// chỉ những người được chọn trên web.
export async function applySync(fallbackGuildId, { removeIds = null, restoreIds = null } = {}) {
  const pre = await previewSync(fallbackGuildId);
  const only = (list, ids) => (Array.isArray(ids) ? list.filter((r) => new Set(ids.map(String)).has(r.userId)) : list);
  const remove = only(pre.remove, removeIds);
  const restore = only(pre.restore, restoreIds);
  // Chặn trường hợp cấu hình sai (VD nhầm kênh) làm xóa sạch danh sách
  if (pre.total >= 5 && remove.length >= pre.total * 0.9) {
    throw new Error(`Định xóa ${remove.length}/${pre.total} thành viên — có vẻ nhầm kênh hoặc bot thiếu quyền. `
      + 'Đã dừng, chưa xóa ai. Kiểm tra lại kênh đồng bộ rồi thử lại.');
  }
  const restored = await store.restorePlayers(restore.map((r) => r.userId));
  let deleted = 0;
  let warn = null;
  if (remove.length) {
    const r = await store.deletePlayers(remove.map((x) => x.userId));
    deleted = r.deleted;
    for (const s of r.openSessions) {
      try { await refreshSessionMessage(await store.viewSession(s)); } catch (err) { warn = err.message; }
    }
  }
  return { ...pre, removed: remove, restoredList: restore, deleted, restored, warn };
}
