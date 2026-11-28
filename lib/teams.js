// Cấu trúc xếp đội: nhiều đoàn → mỗi đoàn nhiều team → mỗi team một số ô (slot).
// team = { id, name, group, lane, role, slots: [{ userId, note, ready }] }
import config from '../config.js';

const emptySlot = () => ({ userId: null, note: '', ready: false });

export function defaultLayout() {
  const teams = [];
  config.groups.forEach((g, gi) => {
    for (let k = 0; k < g.teams; k++) {
      teams.push({
        id: `g${gi + 1}t${k + 1}`, name: `Team ${k + 1}`, group: gi, lane: '', role: '',
        slots: Array.from({ length: config.teamSize }, emptySlot),
      });
    }
  });
  return teams;
}

// Làm sạch dữ liệu xếp đội. validIds: chỉ giữ những người đang có trong danh sách điểm danh.
// Dữ liệu kiểu cũ ({members: [...]}) được tự chuyển sang bố cục mới.
export function normalizeTeams(raw, validIds = null) {
  const list = Array.isArray(raw) ? raw : [];
  let teams;
  if (list.length && list.every((t) => Array.isArray(t?.slots))) {
    teams = list;
  } else {
    teams = defaultLayout();
    const legacy = list.flatMap((t) => (Array.isArray(t?.members) ? t.members : []));
    let i = 0;
    for (const t of teams) for (const s of t.slots) if (i < legacy.length) s.userId = String(legacy[i++]);
  }
  const seen = new Set();
  return teams.slice(0, 40).map((t, i) => ({
    id: String(t.id || `t${i + 1}`).slice(0, 40),
    name: String(t.name || '').trim().slice(0, 40) || `Team ${i + 1}`,
    group: Number.isInteger(t.group) && t.group >= 0 && t.group < config.groups.length ? t.group : 0,
    lane: String(t.lane || '').slice(0, 40),
    role: String(t.role || '').slice(0, 40),
    slots: (Array.isArray(t.slots) ? t.slots : []).slice(0, 12).map((s) => {
      let uid = s?.userId ? String(s.userId) : null;
      if (uid && ((validIds && !validIds.has(uid)) || seen.has(uid))) uid = null;
      if (uid) seen.add(uid);
      return { userId: uid, note: uid ? String(s?.note || '').slice(0, 80) : '', ready: uid ? !!s?.ready : false };
    }),
  }));
}

export const teamMembers = (t) => t.slots.map((s) => s.userId).filter(Boolean);
