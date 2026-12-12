// Giao tiếp với Discord: kiểm tra chữ ký, gọi REST API, dựng tin nhắn / form / lệnh.
import crypto from 'node:crypto';
import config from '../config.js';
import { teamMembers } from './teams.js';

const API = 'https://discord.com/api/v10';
export const EPHEMERAL = 64;
export const PERM_ADMINISTRATOR = 8n;
export const PERM_MANAGE_GUILD = 32n;

export const env = () => ({
  token: process.env.DISCORD_TOKEN || '',
  appId: process.env.DISCORD_APPLICATION_ID || '',
  publicKey: process.env.DISCORD_PUBLIC_KEY || '',
  guildId: process.env.GUILD_ID || '',
  adminRoleId: process.env.ADMIN_ROLE_ID || '',
  // Role được phép điểm danh (có thể nhiều role, cách nhau bằng dấu phẩy). Bỏ trống = ai cũng điểm danh được.
  memberRoleIds: (process.env.MEMBER_ROLE_ID || '').split(',').map((x) => x.trim()).filter(Boolean),
});

const MP = new Map(config.monPhai.map((m) => [m.id, m]));
export const mpName = (id) => MP.get(id)?.name ?? '—';
export const isMonPhai = (id) => MP.has(id);
export const isRole = (r) => (config.playerRoles || []).includes(r);
export const escapeMd = (s) => String(s ?? '').replace(/[\\*_~`|>]/g, '\\$&');

// ---------------------------------------------------------------- bảo mật
export function verifySignature(rawBody, signatureHex, timestamp, publicKeyHex) {
  try {
    if (!signatureHex || !timestamp || !publicKeyHex) return false;
    const key = crypto.createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(publicKeyHex, 'hex').toString('base64url') },
      format: 'jwk',
    });
    return crypto.verify(null, Buffer.from(timestamp + rawBody), key, Buffer.from(signatureHex, 'hex'));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- REST
export async function discordApi(method, path, body) {
  const { token } = env();
  if (!token) throw new Error('Thiếu DISCORD_TOKEN');
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bot ${token}`, ...(isForm || !body ? {} : { 'Content-Type': 'application/json' }) },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    if (res.status === 429) { // bị giới hạn tốc độ → chờ rồi thử lại
      const data = await res.json().catch(() => ({}));
      await new Promise((r) => setTimeout(r, Math.min(5000, (data.retry_after || 1) * 1000)));
      continue;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(`Discord ${res.status}: ${text.slice(0, 300)}`);
      err.status = res.status;
      try { err.code = JSON.parse(text).code; } catch { /* không phải JSON */ }
      throw err;
    }
    return res.status === 204 ? null : res.json();
  }
  throw new Error('Discord đang giới hạn tốc độ, thử lại sau');
}

// ---------------------------------------------------------------- lệnh slash
export function commandDefinitions() {
  const choices = config.monPhai.slice(0, 25).map((m) => ({ name: m.name, value: m.id }));
  return [
    {
      name: 'dangky', type: 1, contexts: [0],
      description: 'Đăng ký / cập nhật nickname và môn phái của bạn',
      options: [
        { type: 3, name: 'nickname', description: 'Tên nhân vật trong game', max_length: config.maxNicknameLength },
        { type: 3, name: 'monphai', description: 'Môn phái', choices },
        { type: 3, name: 'vaitro', description: 'Vai trò mong muốn', choices: (config.playerRoles || []).slice(0, 25).map((r) => ({ name: r, value: r })) },
      ],
    },
    {
      name: 'hoso', type: 1, contexts: [0],
      description: 'Xem nickname và môn phái bạn đã đăng ký',
    },
    {
      name: 'diemdanh', type: 1, contexts: [0], default_member_permissions: String(PERM_MANAGE_GUILD),
      description: 'Quản lý điểm danh (admin)',
      options: [
        {
          type: 1, name: 'mo', description: 'Mở một đợt điểm danh mới trong kênh này',
          options: [
            { type: 3, name: 'tieude', description: 'Tên đợt để phân biệt trên web, VD: Bang chiến T7 28/11', required: true, max_length: 100 },
            { type: 3, name: 'giotaptrung', description: 'Thời gian tập trung, VD: 19:30', max_length: 40 },
            { type: 4, name: 'thoigian', description: 'Tự đóng sau bao nhiêu phút (bỏ trống = không tự đóng)', min_value: 1, max_value: 10080 },
          ],
        },
        { type: 1, name: 'dong', description: 'Đóng đợt điểm danh đang mở gần nhất' },
        { type: 1, name: 'web', description: 'Lấy link trang web xếp đội' },
      ],
    },
    {
      name: 'dongbo', type: 1, contexts: [0], default_member_permissions: String(PERM_MANAGE_GUILD),
      description: 'Xóa khỏi danh sách những thành viên đã rời server / không còn xem được kênh chat (admin)',
    },
  ];
}

export async function registerCommands() {
  const { appId, guildId } = env();
  if (!appId) throw new Error('Thiếu DISCORD_APPLICATION_ID');
  const path = guildId ? `/applications/${appId}/guilds/${guildId}/commands` : `/applications/${appId}/commands`;
  return discordApi('PUT', path, commandDefinitions());
}

// ---------------------------------------------------------------- tin nhắn điểm danh
// '<:ten:123>' / '<a:ten:123>' → emoji riêng của server; còn lại là emoji thường
export function parseEmoji(e) {
  const m = /^<(a?):(\w+):(\d+)>$/.exec(String(e).trim());
  return m ? { name: m[2], id: m[3], ...(m[1] ? { animated: true } : {}) } : { name: String(e) };
}

// Đường dẫn ảnh banner (config.bannerImage: tên file trong thư mục public hoặc link đầy đủ)
function bannerUrl() {
  const img = config.bannerImage;
  if (!img) return null;
  if (/^https?:\/\//.test(img)) return img;
  const base = process.env.PUBLIC_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
  return base ? `${base.replace(/\/+$/, '')}/${img.replace(/^\/+/, '')}` : null;
}

export function renderSession(v) {
  const open = v.status === 'open';
  const n = v.attendees.length;
  const busy = (v.busy || []).length;
  const ann = config.announce || {};

  // Lưới số lượng: tên phái + emoji của phái + số người hiện tại
  const counts = new Map();
  for (const a of v.attendees) counts.set(a.monPhai, (counts.get(a.monPhai) || 0) + 1);
  const fields = config.monPhai.slice(0, 23).map((m) => ({
    name: m.name.slice(0, 256),
    value: `${m.emoji ? `${m.emoji} ` : ''}**${counts.get(m.id) || 0}**`,
    inline: true,
  }));
  const unknown = v.attendees.filter((a) => !isMonPhai(a.monPhai)).length;
  if (unknown) fields.push({ name: 'Chưa rõ phái', value: `❔ **${unknown}**`, inline: true });
  fields.push({ name: 'Báo bận', value: `🙅 **${busy}**`, inline: true });

  const lines = [`## ${ann.headingEmoji ? `${ann.headingEmoji} ` : ''}${ann.heading || 'XÁC NHẬN THAM GIA BANG CHIẾN'}`, ''];
  const meetTime = v.meetTime || ann.defaultMeetTime;
  if (meetTime) lines.push(`- **Thời gian tập trung bang chiến:** ${escapeMd(meetTime)}`);
  lines.push(open
    ? `- **Trạng thái:** 🟢 Đang mở${v.closesAt ? ` · tự đóng <t:${Math.floor(v.closesAt / 1000)}:R>` : ''}`
    : '- **Trạng thái:** 🔒 Đã đóng');
  if (ann.note) lines.push(...String(ann.note).split('\n').map((l) => `> ${l}`));
  lines.push('', `👥 **Tham gia: ${n} người** · 🙅 Báo bận: ${busy}`);

  const embed = {
    color: open ? 0x22c55e : 0x6b7280,
    ...(ann.author ? { author: { name: ann.author.slice(0, 256) } } : {}),
    description: lines.join('\n').slice(0, 4096),
    fields,
    footer: { text: `${v.title} · Mã đợt #${v.id}`.slice(0, 2048) },
    timestamp: new Date(v.createdAt).toISOString(),
  };
  const banner = bannerUrl();
  if (banner) embed.image = { url: banner };

  // Không có nút Đóng trên tin nhắn: admin đóng bằng /diemdanh dong hoặc trên web
  const btn = (id, label, style, emoji) => ({ type: 2, custom_id: `att:${id}:${v.id}`, label, style, ...(emoji ? { emoji: { name: emoji } } : {}) });
  const components = open ? [{
    type: 1,
    components: [
      btn('in', 'Điểm danh', 3, '✅'),
      btn('busy', 'Báo bận', 4, '🙅'),
      btn('edit', 'Sửa thông tin', 2, '✏️'),
    ],
  }] : [];

  // Tag role khi mở điểm danh (sửa tin nhắn về sau không tag lại)
  const ping = ann.pingRoleId ? { content: `<@&${ann.pingRoleId}>`, allowed_mentions: { roles: [ann.pingRoleId] } } : { allowed_mentions: { parse: [] } };
  return { ...ping, embeds: [embed], components };
}

export function renderDeleted(title) {
  return {
    embeds: [{ color: 0x6b7280, title: `🗑️ ${title}`.slice(0, 256), description: 'Đợt điểm danh này đã bị admin xóa.' }],
    components: [],
  };
}

export async function refreshSessionMessage(view) {
  if (!view?.messageId || !view.channelId) return;
  await discordApi('PATCH', `/channels/${view.channelId}/messages/${view.messageId}`, renderSession(view));
}

// ---------------------------------------------------------------- khung trạng thái riêng (chỉ người bấm thấy)
// Nút trên tin nhắn chung thì ai cũng thấy giống nhau, nên trạng thái của từng người hiện ở đây.
export function personalPanel(sessionId, status, player) {
  const who = player ? `**${escapeMd(player.nickname)}** — ${mpName(player.monPhai)}` : 'bạn';
  const content = status === 'busy'
    ? `🙅 Đã ghi nhận ${who} **báo bận** trận này.\n_Đổi ý thì bấm **Điểm danh** bên dưới._`
    : `✅ Đã ghi nhận ${who} **điểm danh** trận này.\n_Không đi được nữa thì bấm **Báo bận** bên dưới._`;
  const b = (custom_id, label, style, emoji, disabled = false) => ({ type: 2, custom_id, label, style, emoji: { name: emoji }, disabled });
  const components = [{
    type: 1,
    components: status === 'busy'
      ? [b(`att:in:${sessionId}`, 'Điểm danh', 3, '✅'), b(`noop:busy:${sessionId}`, 'Đã báo bận', 4, '🙅', true)]
      : [b(`noop:in:${sessionId}`, 'Đã điểm danh', 3, '✅', true), b(`att:busy:${sessionId}`, 'Báo bận', 4, '🙅')],
  }];
  return { content, flags: EPHEMERAL, components, allowed_mentions: { parse: [] } };
}

// ---------------------------------------------------------------- form đăng ký
export function registerModal(sessionId, { prevPlayer, suggestedName, mode = 'in' }) {
  const value = (prevPlayer?.nickname || suggestedName || '').slice(0, config.maxNicknameLength);
  const options = config.monPhai.slice(0, 25).map((m) => ({
    label: m.name,
    value: m.id,
    ...(m.emoji ? { emoji: parseEmoji(m.emoji) } : {}),
    ...(m.he ? { description: m.he } : {}),
    ...(prevPlayer?.monPhai === m.id ? { default: true } : {}),
  }));
  return {
    type: 9,
    data: {
      custom_id: `reg:${sessionId || 0}:${mode}`,
      title: prevPlayer ? 'Cập nhật thông tin' : 'Đăng ký bang chiến',
      components: [
        {
          type: 18, label: 'Nickname trong game',
          component: {
            type: 4, custom_id: 'nickname', style: 1, required: true, min_length: 1,
            max_length: config.maxNicknameLength, ...(value ? { value } : {}),
          },
        },
        {
          type: 18, label: 'Môn phái',
          component: { type: 3, custom_id: 'monphai', placeholder: 'Chọn môn phái…', required: true, options },
        },
        ...((config.playerRoles || []).length ? [{
          type: 18, label: 'Vai trò mong muốn',
          component: {
            // chỉ bắt buộc với người đăng ký lần đầu; người cũ sửa thông tin thì bỏ trống = giữ nguyên
            type: 3, custom_id: 'vaitro', placeholder: prevPlayer ? 'Bỏ trống nếu không đổi' : 'Chọn vai trò bạn muốn đánh…', required: !prevPlayer,
            options: config.playerRoles.slice(0, 25).map((r) => ({ label: r, value: r, ...(prevPlayer?.role === r ? { default: true } : {}) })),
          },
        }] : []),
      ],
    },
  };
}

// Lấy giá trị các ô trong form (hỗ trợ cả kiểu Label mới lẫn ActionRow cũ)
export function modalValues(data) {
  const out = {};
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.custom_id && ('value' in node || 'values' in node)) out[node.custom_id] = node.values ?? node.value;
    walk(node.component);
    walk(node.components);
  };
  walk(data?.components);
  return out;
}

// ---------------------------------------------------------------- gửi kết quả xếp đội
export async function postTeams(view, { mention = false } = {}) {
  const byId = new Map(view.attendees.map((a) => [a.userId, a]));
  const used = view.teams.filter((t) => teamMembers(t).length);
  if (!used.length) throw new Error('Chưa xếp ai vào team nào');
  const budget = Math.min(1024, Math.floor(4500 / used.length));

  const embeds = [];
  config.groups.forEach((g, gi) => {
    const teams = used.filter((t) => t.group === gi).slice(0, 25);
    if (!teams.length) return;
    const fields = teams.map((t) => {
      const lines = t.slots.filter((s) => s.userId && byId.has(s.userId)).map((s) => {
        const a = byId.get(s.userId);
        return `• **${escapeMd(a.nickname)}** — ${mpName(a.monPhai)}${s.note ? ` · _${escapeMd(s.note)}_` : ''}`;
      });
      let value = lines.join('\n');
      if (value.length > budget) value = `${value.slice(0, budget - 2)}\n…`;
      const tags = [t.lane && `Làn ${t.lane}`, t.role].filter(Boolean).join(' · ');
      return { name: `${t.name} (${lines.length}/${t.slots.length})${tags ? ` — ${tags}` : ''}`.slice(0, 256), value: value || '—', inline: true };
    });
    embeds.push({ color: gi === 0 ? 0xf59e0b : 0x38bdf8, title: `📋 ${g.name} — ${view.title}`.slice(0, 256), fields });
  });

  const assigned = new Set(view.teams.flatMap(teamMembers));
  const left = view.attendees.filter((a) => !assigned.has(a.userId));
  if (left.length && embeds.length) {
    embeds[embeds.length - 1].footer = { text: `Dự bị (${left.length}): ${left.map((a) => a.nickname).join(', ')}`.slice(0, 2048) };
  }

  const body = { embeds, allowed_mentions: { parse: [] } };
  if (mention) {
    const ids = [...assigned].slice(0, 100);
    let content = '';
    for (const uid of ids) {
      if (content.length + uid.length + 4 > 2000) break;
      content += `<@${uid}> `;
    }
    body.content = content.trim();
    body.allowed_mentions = { users: ids };
  }
  return discordApi('POST', `/channels/${view.channelId}/messages`, body);
}

// ---------------------------------------------------------------- gửi ẢNH xếp đội (ảnh do trang web vẽ)
export async function postTeamsImage(view, png, { mention = false } = {}) {
  const assigned = new Set(view.teams.flatMap(teamMembers));
  const left = view.attendees.filter((a) => !assigned.has(a.userId)).length;
  const busy = (view.busy || []).length;
  let content = `📋 **Xếp đội — ${escapeMd(view.title)}** · ${assigned.size} người${left ? ` · ${left} dự bị` : ''}${busy ? ` · ${busy} báo bận` : ''}`;
  let allowed = { parse: [] };
  if (mention) {
    const ids = [...assigned].slice(0, 100);
    const tags = [];
    for (const uid of ids) {
      if (content.length + tags.join(' ').length + uid.length + 5 > 2000) break;
      tags.push(`<@${uid}>`);
    }
    if (tags.length) content += `\n${tags.join(' ')}`;
    allowed = { users: ids };
  }
  const form = new FormData();
  form.append('payload_json', JSON.stringify({ content, allowed_mentions: allowed, attachments: [{ id: 0, filename: 'xep-doi.png' }] }));
  form.append('files[0]', new Blob([png], { type: 'image/png' }), 'xep-doi.png');
  return discordApi('POST', `/channels/${view.channelId}/messages`, form);
}

// Ảnh sa bàn chiến thuật gửi vào kênh của một đợt điểm danh
export async function postBoardImage(view, png, name) {
  const content = `🗺️ **Sa bàn chiến thuật${name ? ` — ${escapeMd(name)}` : ''}** · ${escapeMd(view.title)}`;
  const form = new FormData();
  form.append('payload_json', JSON.stringify({ content, allowed_mentions: { parse: [] }, attachments: [{ id: 0, filename: 'sa-ban.png' }] }));
  form.append('files[0]', new Blob([png], { type: 'image/png' }), 'sa-ban.png');
  return discordApi('POST', `/channels/${view.channelId}/messages`, form);
}
