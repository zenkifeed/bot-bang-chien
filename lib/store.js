// Các thao tác dữ liệu: thành viên, đợt điểm danh, danh sách điểm danh, xếp đội.
import { q } from './db.js';
import { defaultLayout, normalizeTeams } from './teams.js';

const num = (v) => (v == null ? null : Number(v));

function mapPlayer(r) {
  return {
    userId: r.user_id, username: r.username, nickname: r.nickname, monPhai: r.mon_phai, role: r.role ?? null,
    createdAt: num(r.created_at), updatedAt: num(r.updated_at),
    ...(r.removed_at != null ? { removedAt: num(r.removed_at) } : {}),
  };
}

function mapSession(r) {
  return {
    id: String(r.id), guildId: r.guild_id, channelId: r.channel_id, messageId: r.message_id,
    title: r.title, createdBy: r.created_by, createdAt: num(r.created_at), meetTime: r.meet_time ?? null,
    closesAt: num(r.closes_at), closedAt: num(r.closed_at), status: r.status,
    teams: Array.isArray(r.teams) ? r.teams : (typeof r.teams === 'string' ? JSON.parse(r.teams) : []),
    ...(r.count != null ? { count: Number(r.count) } : {}),
    ...(r.busy != null ? { busy: Number(r.busy) } : {}),
  };
}

const toId = (id) => {
  const n = Number.parseInt(id, 10);
  return Number.isFinite(n) && n > 0 ? n : -1;
};

// ---------------------------------------------------------------- thành viên
// Người đã bị xóa (removed_at có giá trị) coi như chưa đăng ký, nhưng hồ sơ vẫn giữ để khôi phục.
export async function getPlayer(userId) {
  const rows = await q('SELECT * FROM players WHERE user_id = $1 AND removed_at IS NULL', [userId]);
  return rows[0] ? mapPlayer(rows[0]) : null;
}

export async function listPlayers() {
  const rows = await q('SELECT * FROM players WHERE removed_at IS NULL ORDER BY lower(nickname)');
  return rows.map(mapPlayer);
}

export async function listRemovedPlayers() {
  const rows = await q('SELECT * FROM players WHERE removed_at IS NOT NULL ORDER BY lower(nickname)');
  return rows.map(mapPlayer);
}

// Đưa người đã bị xóa trở lại danh sách, giữ nguyên nickname / môn phái / vai trò cũ
export async function restorePlayers(userIds) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).map(String))].slice(0, 500);
  if (!ids.length) return 0;
  const rows = await q(
    'UPDATE players SET removed_at = NULL WHERE user_id = ANY($1::text[]) AND removed_at IS NOT NULL RETURNING user_id',
    [ids],
  );
  return rows.length;
}

// role: vai trò mong muốn. Truyền undefined để giữ nguyên vai trò cũ.
export async function upsertPlayer({ userId, username, nickname, monPhai, role }) {
  const now = Date.now();
  const keepRole = role === undefined;
  const rows = await q(
    `INSERT INTO players (user_id, username, nickname, mon_phai, role, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $6::text, $5, $5)
     ON CONFLICT (user_id) DO UPDATE
       SET username = EXCLUDED.username, nickname = EXCLUDED.nickname, mon_phai = EXCLUDED.mon_phai,
           role = CASE WHEN $7::boolean THEN players.role ELSE EXCLUDED.role END,
           updated_at = EXCLUDED.updated_at, removed_at = NULL
     RETURNING *`,
    [userId, username, nickname, monPhai, now, keepRole ? null : role, keepRole],
  );
  return mapPlayer(rows[0]);
}

// Xóa thành viên: ẩn hồ sơ (giữ lại để khôi phục) + gỡ khỏi mọi đợt điểm danh. Trả về số người đã xóa và các đợt đang mở bị ảnh hưởng.
export async function deletePlayers(userIds) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).map(String))].slice(0, 500);
  if (!ids.length) return { deleted: 0, openSessions: [] };
  const affected = await q(
    `SELECT DISTINCT s.* FROM sessions s JOIN attendees a ON a.session_id = s.id
     WHERE a.user_id = ANY($1::text[]) AND s.status = 'open'`,
    [ids],
  );
  await q('DELETE FROM attendees WHERE user_id = ANY($1::text[])', [ids]);
  const rows = await q(
    'UPDATE players SET removed_at = $2 WHERE user_id = ANY($1::text[]) AND removed_at IS NULL RETURNING user_id',
    [ids, Date.now()],
  );
  return { deleted: rows.length, openSessions: affected.map(mapSession) };
}

// ---------------------------------------------------------------- đợt điểm danh
export async function createSession({ guildId, channelId, title, createdBy, closesAt = null, meetTime = null }) {
  const teams = defaultLayout();
  const rows = await q(
    `INSERT INTO sessions (guild_id, channel_id, title, created_by, created_at, closes_at, status, teams, meet_time)
     VALUES ($1, $2, $3, $4, $5, $6, 'open', $7::jsonb, $8::text) RETURNING *`,
    [guildId, channelId, title, createdBy, Date.now(), closesAt, JSON.stringify(teams), meetTime],
  );
  return mapSession(rows[0]);
}

export async function getSession(id) {
  const rows = await q('SELECT * FROM sessions WHERE id = $1', [toId(id)]);
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function listSessions() {
  const rows = await q(
    `SELECT s.*,
       (SELECT count(*) FROM attendees a WHERE a.session_id = s.id AND a.status = 'in') AS count,
       (SELECT count(*) FROM attendees a WHERE a.session_id = s.id AND a.status = 'busy') AS busy
     FROM sessions s ORDER BY s.created_at DESC LIMIT 200`,
  );
  return rows.map(mapSession);
}

export async function latestOpen(guildId, channelId) {
  const rows = await q(
    `SELECT * FROM sessions WHERE guild_id = $1 AND status = 'open'
     ORDER BY (channel_id = $2) DESC, created_at DESC LIMIT 1`,
    [guildId, channelId],
  );
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function setMessageIfMissing(id, messageId) {
  await q('UPDATE sessions SET message_id = $2 WHERE id = $1 AND message_id IS NULL', [toId(id), messageId]);
}

// Đóng các đợt đã quá giờ tự đóng. Trả về các đợt vừa bị đóng (để cập nhật tin nhắn Discord).
export async function expireDue() {
  const rows = await q(
    `UPDATE sessions SET status = 'closed', closed_at = closes_at
     WHERE status = 'open' AND closes_at IS NOT NULL AND closes_at <= $1::bigint RETURNING *`,
    [Date.now()],
  );
  return rows.map(mapSession);
}

// Ghi trạng thái của 1 người trong đợt: 'in' (tham gia) hoặc 'busy' (báo bận).
// Trả về 'ok' (mới ghi / vừa đổi trạng thái), 'already' (đã ở trạng thái đó), 'closed', 'notfound'.
export async function setAttendance(id, userId, status = 'in') {
  if (!['in', 'busy'].includes(status)) throw new Error('Trạng thái không hợp lệ');
  const now = Date.now();
  const rows = await q(
    `INSERT INTO attendees (session_id, user_id, at, status)
     SELECT $1::int, $2::text, $3::bigint, $4::text WHERE EXISTS (
       SELECT 1 FROM sessions WHERE id = $1::int AND status = 'open' AND (closes_at IS NULL OR closes_at > $3::bigint))
     ON CONFLICT (session_id, user_id) DO UPDATE SET status = EXCLUDED.status, at = EXCLUDED.at
       WHERE attendees.status <> EXCLUDED.status
     RETURNING user_id`,
    [toId(id), userId, now, status],
  );
  if (rows.length) return 'ok';
  const s = await getSession(id);
  if (!s) return 'notfound';
  if (s.status !== 'open' || (s.closesAt && s.closesAt <= now)) return 'closed';
  return 'already';
}

export const checkIn = (id, userId) => setAttendance(id, userId, 'in');

export async function checkOut(id, userId, { force = false } = {}) {
  const rows = await q(
    `DELETE FROM attendees WHERE session_id = $1 AND user_id = $2
       AND ($3::boolean OR EXISTS (SELECT 1 FROM sessions WHERE id = $1 AND status = 'open'))
     RETURNING user_id`,
    [toId(id), userId, force],
  );
  return rows.length ? 'ok' : 'notin';
}

export async function setStatus(id, status) {
  if (!['open', 'closed'].includes(status)) throw new Error('Trạng thái không hợp lệ');
  const now = Date.now();
  const rows = await q(
    `UPDATE sessions SET
       status = $2::text,
       closed_at = CASE WHEN $2::text = 'closed' THEN $3::bigint ELSE NULL END,
       closes_at = CASE WHEN $2::text = 'open' AND closes_at IS NOT NULL AND closes_at <= $3::bigint THEN NULL ELSE closes_at END
     WHERE id = $1 RETURNING *`,
    [toId(id), status, now],
  );
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function setTeams(id, teams) {
  const att = await q(`SELECT user_id FROM attendees WHERE session_id = $1 AND status = 'in'`, [toId(id)]);
  const clean = normalizeTeams(teams, new Set(att.map((r) => r.user_id)));
  const rows = await q('UPDATE sessions SET teams = $2::jsonb WHERE id = $1 RETURNING *', [toId(id), JSON.stringify(clean)]);
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function deleteSession(id) {
  const rows = await q('DELETE FROM sessions WHERE id = $1 RETURNING *', [toId(id)]);
  return rows[0] ? mapSession(rows[0]) : null;
}

// Các đợt đang mở mà người này đã điểm danh (để cập nhật tin nhắn khi họ đổi tên/phái)
export async function openSessionsWithUser(userId) {
  const rows = await q(
    `SELECT s.* FROM sessions s JOIN attendees a ON a.session_id = s.id
     WHERE a.user_id = $1 AND s.status = 'open'`,
    [userId],
  );
  return rows.map(mapSession);
}

// Đợt điểm danh kèm danh sách người (nickname, môn phái)
export async function viewSession(idOrSession) {
  const s = typeof idOrSession === 'object' ? idOrSession : await getSession(idOrSession);
  if (!s) return null;
  const rows = await q(
    `SELECT a.user_id, a.at, a.status, p.nickname, p.mon_phai, p.username, p.role
     FROM attendees a LEFT JOIN players p ON p.user_id = a.user_id
     WHERE a.session_id = $1 ORDER BY a.at, a.user_id`,
    [toId(s.id)],
  );
  const people = rows.map((r) => ({
    userId: r.user_id,
    nickname: r.nickname ?? '(chưa đăng ký)',
    monPhai: r.mon_phai ?? null,
    role: r.role ?? null,
    username: r.username ?? '',
    at: num(r.at),
    status: r.status || 'in',
  }));
  const attendees = people.filter((p) => p.status === 'in');
  const busy = people.filter((p) => p.status === 'busy');
  const teams = normalizeTeams(s.teams, new Set(attendees.map((a) => a.userId)));
  return { ...s, teams, attendees, busy };
}

// ---------------------------------------------------------------- đội hình chính thức
// Đội hình cố định của bang, xếp từ toàn bộ thành viên đã đăng ký, không gắn với đợt điểm danh nào.
// (tên kỹ thuật vẫn là "demo" để giữ dữ liệu đã lưu)
export async function getDemo() {
  const [rows, players] = await Promise.all([
    q('SELECT * FROM demo_lineup WHERE id = 1'),
    listPlayers(),
  ]);
  const attendees = players.map((p) => ({
    userId: p.userId, nickname: p.nickname, monPhai: p.monPhai, role: p.role,
    username: p.username, at: p.updatedAt, status: 'in',
  }));
  const raw = rows[0]?.teams;
  const saved = Array.isArray(raw) ? raw : (typeof raw === 'string' ? JSON.parse(raw) : null);
  const teams = normalizeTeams(saved && saved.length ? saved : defaultLayout(), new Set(attendees.map((a) => a.userId)));
  return {
    id: 'demo', title: 'Đội hình chính thức', status: 'open', demo: true,
    updatedAt: rows[0] ? num(rows[0].updated_at) : null, createdAt: Date.now(),
    teams, attendees, busy: [],
  };
}

export async function setDemoTeams(teams) {
  const ids = new Set((await q('SELECT user_id FROM players WHERE removed_at IS NULL')).map((r) => r.user_id));
  const clean = normalizeTeams(teams, ids);
  await q(
    `INSERT INTO demo_lineup (id, teams, updated_at) VALUES (1, $1::jsonb, $2)
     ON CONFLICT (id) DO UPDATE SET teams = EXCLUDED.teams, updated_at = EXCLUDED.updated_at`,
    [JSON.stringify(clean), Date.now()],
  );
  return getDemo();
}

// ---------------------------------------------------------------- sa bàn chiến thuật
// data = { flags: [{id, side, x, y, label, teamId}], arrows: [{id, side, x1, y1, x2, y2}] }
// x, y tính theo tỉ lệ bản đồ (0..1) nên không phụ thuộc kích thước màn hình.
const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));
const side = (v) => (v === 'red' ? 'red' : 'blue');
const sid = (v, i) => String(v || `x${i}`).replace(/[^\w-]/g, '').slice(0, 24) || `x${i}`;

export function cleanBoard(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const flags = (Array.isArray(d.flags) ? d.flags : []).slice(0, 120).map((f, i) => ({
    id: sid(f?.id, i), side: side(f?.side), x: clamp01(f?.x), y: clamp01(f?.y),
    label: String(f?.label || '').trim().slice(0, 30),
    teamId: f?.teamId ? String(f.teamId).slice(0, 40) : null,
  }));
  const arrows = (Array.isArray(d.arrows) ? d.arrows : []).slice(0, 120).map((a, i) => ({
    id: sid(a?.id, i), side: side(a?.side),
    x1: clamp01(a?.x1), y1: clamp01(a?.y1), x2: clamp01(a?.x2), y2: clamp01(a?.y2),
  }));
  return { flags, arrows, our: side(d.our), source: d.source ? String(d.source).slice(0, 20) : 'demo' };
}

const mapBoard = (r) => ({
  id: String(r.id), name: r.name, createdAt: num(r.created_at), updatedAt: num(r.updated_at),
  ...(r.data !== undefined ? { data: cleanBoard(typeof r.data === 'string' ? JSON.parse(r.data) : r.data) } : {}),
});

export async function listBoards() {
  const rows = await q('SELECT id, name, created_at, updated_at FROM boards ORDER BY updated_at DESC');
  return rows.map(mapBoard);
}

export async function getBoard(id) {
  const rows = await q('SELECT * FROM boards WHERE id = $1', [toId(id)]);
  return rows[0] ? mapBoard(rows[0]) : null;
}

export async function saveBoard({ id, name, data }) {
  const now = Date.now();
  const clean = JSON.stringify(cleanBoard(data));
  const title = String(name || '').trim().slice(0, 60) || 'Phương án';
  const rows = id
    ? await q('UPDATE boards SET name = $2, data = $3::jsonb, updated_at = $4 WHERE id = $1 RETURNING *', [toId(id), title, clean, now])
    : await q('INSERT INTO boards (name, data, created_at, updated_at) VALUES ($1, $2::jsonb, $3, $3) RETURNING *', [title, clean, now]);
  return rows[0] ? mapBoard(rows[0]) : null;
}

export async function deleteBoard(id) {
  const rows = await q('DELETE FROM boards WHERE id = $1 RETURNING id', [toId(id)]);
  return rows.length > 0;
}
