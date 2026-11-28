// Trang web xếp đội — JavaScript thuần, không cần build.
const $ = (s) => document.querySelector(s);

const state = {
  meta: null,
  sessions: [],
  cur: null,          // đợt điểm danh đang xem (kèm attendees + teams)
  selected: null,     // userId của thẻ đang được chọn (chế độ chạm để chuyển)
  filterMp: null,
  search: '',
  saveTimer: null,
  saving: false,
  reloadPending: false,
  tab: 'arrange',
  players: [],
};

// ---------------------------------------------------------------- tiện ích
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && url !== '/api/login') { showLogin(); throw new Error('Chưa đăng nhập'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'value') el.value = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer;
function toast(msg, isErr = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show${isErr ? ' err' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 2600);
}

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
const mpOf = (id) => state.meta.monPhai.find((m) => m.id === id);
const mpName = (id) => mpOf(id)?.name || 'Chưa rõ';
const mpColor = (id) => mpOf(id)?.color || '#64748b';
const mpIndex = (id) => { const i = state.meta.monPhai.findIndex((m) => m.id === id); return i < 0 ? 999 : i; };
const byMp = (a, b) => mpIndex(a.monPhai) - mpIndex(b.monPhai) || a.nickname.localeCompare(b.nickname, 'vi');
const fmtTime = (ts) => new Date(ts).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

// ---------------------------------------------------------------- đăng nhập
function showLogin() {
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  setTimeout(() => $('#pw').focus(), 50);
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginErr').textContent = '';
  try {
    await api('POST', '/api/login', { password: $('#pw').value });
    $('#pw').value = '';
    init();
  } catch (err) {
    $('#loginErr').textContent = err.message;
  }
});

$('#logout').addEventListener('click', async () => {
  await api('POST', '/api/logout').catch(() => {});
  location.reload();
});

// ---------------------------------------------------------------- tải dữ liệu
async function init() {
  try { state.meta = await api('GET', '/api/meta'); } catch { return; }
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  renderSetupStatus();
  await loadSessions(location.hash.slice(1));
  startPolling();
  if (state.meta.missing.length) openSetup();
}

function renderSetupStatus() {
  const el = $('#botStatus');
  const missing = state.meta.missing || [];
  el.textContent = missing.length ? '⚠️ Chưa cài đặt xong' : '⚙️ Cài đặt';
  el.className = `pill clickable ${missing.length ? 'bad' : ''}`;
}

const sessionUrl = (id, extra = '') => `/api/session?id=${encodeURIComponent(id)}${extra}`;

async function loadSessions(preferId) {
  state.sessions = await api('GET', '/api/sessions');
  state.knownIds = new Set(state.sessions.map((s) => s.id));
  renderSessionSelect();
  const ids = state.sessions.map((s) => s.id);
  const id = [preferId, state.cur?.id, ids[0]].find((x) => x && ids.includes(x));
  if (id) await loadSession(id);
  else { state.cur = null; render(); }
}

async function refreshList() {
  state.sessions = await api('GET', '/api/sessions');
  const fresh = state.sessions.filter((s) => !state.knownIds?.has(s.id));
  state.knownIds = new Set(state.sessions.map((s) => s.id));
  renderSessionSelect();
  if (fresh.length) {
    toast(`🔔 Có đợt điểm danh mới: ${fresh[0].title}`);
    if (!state.cur) await loadSession(fresh[0].id);
  }
  if (state.cur && !state.knownIds.has(state.cur.id)) {
    toast('Đợt điểm danh này đã bị xóa');
    state.cur = null;
    await loadSessions();
  }
}

function setCur(data) {
  state.cur = data;
  state.lastJson = JSON.stringify(data);
}

async function loadSession(id) {
  if (state.saveTimer) { clearTimeout(state.saveTimer); await save(); }
  setCur(await api('GET', sessionUrl(id)));
  state.selected = null;
  history.replaceState(null, '', `#${id}`);
  render();
}

async function reloadCurrent() {
  if (!state.cur) return;
  try {
    const data = await api('GET', sessionUrl(state.cur.id));
    const text = JSON.stringify(data);
    if (text === state.lastJson) return; // không đổi gì → không vẽ lại
    setCur(data);
    render();
  } catch {
    await loadSessions();
  }
}

// Không tải lại khi đang lưu, đang kéo thả hoặc đang gõ tên đội, tránh mất thao tác
function busy() {
  const el = document.activeElement;
  const typing = el && el.closest?.('.board') && ['INPUT', 'SELECT'].includes(el.tagName);
  return state.saving || state.saveTimer || state.dragging || typing;
}

function requestReload() {
  if (busy()) { state.reloadPending = true; return; }
  reloadCurrent();
}

document.addEventListener('focusout', (e) => {
  if (e.target.closest?.('.board') && state.reloadPending && !state.saveTimer) {
    state.reloadPending = false;
    setTimeout(reloadCurrent, 50);
  }
});

// ---------------------------------------------------------------- tự làm mới
function startPolling() {
  let tick = 0;
  const live = $('#live');
  setInterval(async () => {
    if (document.hidden || busy()) return;
    tick++;
    try {
      if (state.tab === 'arrange') {
        await reloadCurrent();
        if (tick % 3 === 0) await refreshList();
      } else if (tick % 3 === 0) {
        await loadPlayers();
      }
      live.classList.add('on');
    } catch {
      live.classList.remove('on');
    }
  }, 4000);
  live.classList.add('on');
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reloadCurrent().catch(() => {}); });
}

// ---------------------------------------------------------------- cài đặt
async function openSetup() {
  const dlg = $('#setup');
  if (!dlg.open) dlg.showModal();
  const body = $('#setupBody');
  body.replaceChildren(h('p', { class: 'muted' }, 'Đang kiểm tra…'));
  let st;
  try { st = await api('GET', '/api/setup'); } catch (err) { body.replaceChildren(h('p', { class: 'err' }, err.message)); return; }

  const row = (ok, title, detail) => h('div', { class: `check ${ok ? 'ok' : 'bad'}` },
    h('span', { class: 'mark' }, ok ? '✅' : '❌'), h('div', {}, h('b', {}, title), detail ? h('div', { class: 'muted small-text' }, detail) : null));
  const missingVars = Object.entries(st.vars).filter(([, v]) => !v).map(([k]) => k);

  body.replaceChildren(
    h('h3', {}, '1. Biến môi trường trên Vercel'),
    row(!missingVars.length, missingVars.length ? `Còn thiếu: ${missingVars.join(', ')}` : 'Đủ cả', 'Vercel → Project → Settings → Environment Variables. Thêm xong phải Redeploy.'),
    h('h3', {}, '2. Database'),
    row(st.db.ok, st.db.ok ? 'Database đã kết nối' : 'Chưa kết nối database', st.db.ok ? null : st.db.detail),
    h('h3', {}, '3. Bot Discord'),
    row(st.bot.ok, st.bot.ok ? `Bot: ${st.bot.detail}` : 'Bot chưa sẵn sàng', st.bot.ok ? null : st.bot.detail),
    row(st.commands.ok, st.commands.ok ? `Lệnh đã đăng ký: ${st.commands.detail}` : 'Chưa đăng ký lệnh slash', st.commands.ok ? null : st.commands.detail),
    h('button', { class: 'primary', id: 'doSetup', onclick: runSetup }, st.commands.ok ? '🔄 Đăng ký lại lệnh Discord' : '🚀 Tạo database & đăng ký lệnh Discord'),
    h('h3', {}, '4. Interactions Endpoint URL'),
    h('p', { class: 'muted small-text' }, 'Dán link này vào Discord Developer Portal → General Information → Interactions Endpoint URL → Save Changes.'),
    h('div', { class: 'copy-row' }, h('code', {}, st.interactionsUrl), h('button', { onclick: () => copyText(st.interactionsUrl, 'Đã copy link') }, 'Copy')),
  );
}

async function runSetup() {
  const btn = $('#doSetup');
  btn.disabled = true;
  btn.textContent = 'Đang chạy…';
  try {
    const r = await api('POST', '/api/setup');
    if (r.db.ok && r.commands.ok) toast('✅ Đã tạo database và đăng ký lệnh');
    else toast(`Có lỗi: ${!r.db.ok ? r.db.detail : r.commands.detail}`, true);
  } catch (err) { toast(err.message, true); }
  state.meta = await api('GET', '/api/meta');
  renderSetupStatus();
  openSetup();
}

$('#botStatus').addEventListener('click', openSetup);
$('#closeSetup').addEventListener('click', () => $('#setup').close());

// ---------------------------------------------------------------- render
function render() {
  const has = !!state.cur;
  $('#empty').classList.toggle('hidden', has || state.sessions.length > 0);
  $('#sessionBody').classList.toggle('hidden', !has);
  $('.session-bar').classList.toggle('hidden', !state.sessions.length);
  if (!has) return;
  $('#sessionSelect').value = state.cur.id;
  renderSessionHeader();
  renderStats();
  renderBoard();
}

function renderSessionSelect() {
  const sel = $('#sessionSelect');
  sel.replaceChildren(...state.sessions.map((s) => h('option', { value: s.id },
    `#${s.id} · ${s.title} · ${s.count} người · ${s.status === 'open' ? '🟢 đang mở' : '🔒 đã đóng'} · ${fmtTime(s.createdAt)}`)));
  if (state.cur) sel.value = state.cur.id;
  $('.session-bar').classList.toggle('hidden', !state.sessions.length);
}

function renderSessionHeader() {
  const c = state.cur;
  const open = c.status === 'open';
  const st = $('#sessionStatus');
  st.textContent = open ? `🟢 Đang mở${c.closesAt ? ` · tự đóng lúc ${fmtTime(c.closesAt)}` : ''}` : `🔒 Đã đóng${c.closedAt ? ` lúc ${fmtTime(c.closedAt)}` : ''}`;
  st.className = `pill ${open ? 'ok' : ''}`;
  $('#toggleStatus').textContent = open ? '🔒 Đóng điểm danh' : '🔓 Mở lại';
}

function renderStats() {
  const counts = {};
  for (const a of state.cur.attendees) counts[a.monPhai] = (counts[a.monPhai] || 0) + 1;
  const chips = state.meta.monPhai.map((m) => h('button', {
    class: `chip${state.filterMp === m.id ? ' active' : ''}${counts[m.id] ? '' : ' zero'}`,
    style: `--mp:${m.color}`,
    title: m.he ? `Hệ ${m.he}` : null,
    onclick: () => { state.filterMp = state.filterMp === m.id ? null : m.id; renderStats(); renderBoard(); },
  }, h('i'), m.name, h('b', {}, counts[m.id] || 0)));
  $('#stats').replaceChildren(h('div', { class: 'total' }, h('b', {}, state.cur.attendees.length), 'người điểm danh'), ...chips);
}

function renderBoard() {
  const c = state.cur;
  const byId = new Map(c.attendees.map((a) => [a.userId, a]));
  const assigned = new Set(c.teams.flatMap(teamMembers));
  const pool = c.attendees.filter((a) => !assigned.has(a.userId)).sort(byMp);
  $('#pool').replaceChildren(poolColumn(pool));
  $('#teams').replaceChildren(...state.meta.groups.map((g, gi) => groupSection(g, gi, byId, pool)));
}

const teamMembers = (t) => t.slots.map((s) => s.userId).filter(Boolean);
const isDim = (a) => {
  const q = fold(state.search);
  return (state.filterMp && a.monPhai !== state.filterMp) || (q && !fold(a.nickname).includes(q));
};

// ---- kéo thả: dữ liệu mang theo là userId
function dragSource(el, uid) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', uid);
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
    state.dragging = true;
  });
  el.addEventListener('dragend', () => { el.classList.remove('dragging'); state.dragging = false; });
}

function dropTarget(el, onDrop) {
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('over');
    const uid = e.dataTransfer.getData('text/plain');
    if (uid) onDrop(uid);
  });
}

// ---- cột "Chưa xếp"
function poolColumn(pool) {
  const col = h('div', { class: `col pool-col${state.selected ? ' target' : ''}` },
    h('div', { class: 'col-head' }, h('span', { class: 'col-title' }, 'Chưa xếp'), h('span', { class: 'count' }, pool.length)),
    mixBar(pool),
    h('div', { class: 'list' }, pool.length ? pool.map(card)
      : h('div', { class: 'placeholder' }, state.cur.attendees.length ? 'Đã xếp hết 🎉' : 'Chưa có ai điểm danh')));
  dropTarget(col, (uid) => unassign(uid));
  col.addEventListener('click', (e) => {
    if (state.selected && !e.target.closest('.card, input, button, select')) unassign(state.selected);
  });
  return col;
}

function card(a) {
  const el = h('div', {
    class: `card${state.selected === a.userId ? ' selected' : ''}${isDim(a) ? ' dim' : ''}`,
    style: `--mp:${mpColor(a.monPhai)}`,
    title: `${a.nickname}${a.username ? ` · @${a.username}` : ''} · điểm danh lúc ${fmtTime(a.at)}`,
  },
    h('span', { class: 'nick' }, a.nickname),
    h('span', { class: 'mp' }, mpName(a.monPhai)),
    h('button', { class: 'rm', title: 'Gỡ khỏi đợt điểm danh', onclick: (e) => { e.stopPropagation(); removeAttendee(a); } }, '✕'));
  dragSource(el, a.userId);
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    state.selected = state.selected === a.userId ? null : a.userId;
    renderBoard();
  });
  return el;
}

function mixBar(members) {
  const counts = new Map();
  for (const a of members) counts.set(a.monPhai, (counts.get(a.monPhai) || 0) + 1);
  return h('div', { class: 'mix' }, [...counts].sort((a, b) => mpIndex(a[0]) - mpIndex(b[0])).map(([mp, n]) =>
    h('span', { style: `flex:${n};background:${mpColor(mp)}`, title: `${mpName(mp)}: ${n}` })));
}

// ---- khung Đoàn
function groupSection(g, gi, byId, pool) {
  const teams = state.cur.teams.filter((t) => t.group === gi);
  const total = teams.reduce((n, t) => n + teamMembers(t).length, 0);
  const cap = teams.reduce((n, t) => n + t.slots.length, 0);
  return h('section', { class: 'group' },
    h('div', { class: 'group-head' }, h('span', { class: 'group-name' }, g.name.toUpperCase()), h('span', { class: 'group-line' }), h('span', { class: 'count' }, `${total}/${cap}`)),
    h('div', { class: 'group-grid' }, teams.map((t) => teamCard(t, byId, pool))));
}

function pickSelect(value, placeholder, options, onChange, cls) {
  return h('select', { class: `${cls}${value ? ' chosen' : ''}`, onchange: (e) => onChange(e.target.value) },
    h('option', { value: '' }, placeholder),
    options.map((o) => h('option', { value: o, ...(o === value ? { selected: true } : {}) }, o)),
    value && !options.includes(value) ? h('option', { value, selected: true }, value) : null);
}

function teamCard(t, byId, pool) {
  const members = teamMembers(t).map((id) => byId.get(id)).filter(Boolean);
  return h('div', { class: 'team' },
    h('div', { class: 'team-head' },
      h('input', {
        class: 'team-name', value: t.name, maxlength: 40, title: 'Bấm để đổi tên team',
        onchange: (e) => { t.name = e.target.value.trim() || t.name; scheduleSave(); },
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
      }),
      pickSelect(t.lane, 'Làn?', state.meta.lanes, (v) => { t.lane = v; scheduleSave(); renderBoard(); }, 'mini')),
    h('div', { class: 'team-role' },
      h('span', { class: 'muted' }, 'VAI TRÒ ĐỘI:'),
      pickSelect(t.role, 'Chưa chọn', state.meta.teamRoles, (v) => { t.role = v; scheduleSave(); renderBoard(); }, 'mini')),
    h('div', { class: 'team-meta' }, mixBar(members), h('span', { class: 'count' }, `${members.length}/${t.slots.length}`)),
    h('div', { class: 'slots' }, t.slots.map((slot, si) => slotRow(t, si, byId, pool))));
}

function slotRow(t, si, byId, pool) {
  const slot = t.slots[si];
  const a = slot.userId ? byId.get(slot.userId) : null;
  const choices = [...(a ? [a] : []), ...pool];

  const select = h('select', {
    class: 'member',
    title: a ? `${a.nickname} · ${mpName(a.monPhai)}` : 'Chọn người hoặc kéo thả vào đây',
    onchange: (e) => (e.target.value ? placeInSlot(e.target.value, t, si) : clearSlot(t, si)),
  },
    h('option', { value: '' }, a ? '— Bỏ trống —' : '— Trống —'),
    choices.map((m) => h('option', { value: m.userId, ...(a && m.userId === a.userId ? { selected: true } : {}) },
      a && m.userId === a.userId ? m.nickname : `${m.nickname} · ${mpName(m.monPhai)}`)));

  const row = h('div', {
    class: `slot${a ? '' : ' vacant'}${a && isDim(a) ? ' dim' : ''}${state.selected ? ' target' : ''}`,
    style: a ? `--mp:${mpColor(a.monPhai)}` : '',
  },
    h('div', { class: 'slot-main' },
      h('label', { class: `tick${slot.ready ? ' on' : ''}`, title: 'Đánh dấu đã xác nhận' },
        h('input', { type: 'checkbox', ...(slot.ready ? { checked: true } : {}), disabled: !a, onchange: (e) => { slot.ready = e.target.checked; scheduleSave(); renderBoard(); } }),
        '✓'),
      select,
      a ? h('span', { class: 'grip', title: 'Kéo để chuyển' }, '⠿') : null,
      h('button', { class: 'icon trash', title: 'Bỏ khỏi ô', disabled: !a, onclick: (e) => { e.stopPropagation(); clearSlot(t, si); } }, '🗑')),
    a ? h('div', { class: 'slot-sub' },
      h('span', { class: 'mp' }, mpName(a.monPhai)),
      h('input', {
        class: 'note', value: slot.note, maxlength: 80, placeholder: 'Kỹ năng/Skill…',
        onchange: (e) => { slot.note = e.target.value.trim(); scheduleSave(); },
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
      })) : null);

  if (a) dragSource(row, a.userId);
  dropTarget(row, (uid) => placeInSlot(uid, t, si));
  row.addEventListener('click', (e) => {
    if (state.selected && !e.target.closest('input, button, select')) placeInSlot(state.selected, t, si);
  });
  return row;
}

// ---------------------------------------------------------------- thao tác xếp đội
function findSlot(uid) {
  for (const t of state.cur.teams) {
    const si = t.slots.findIndex((s) => s.userId === uid);
    if (si >= 0) return { t, si };
  }
  return null;
}

const empty = () => ({ userId: null, note: '', ready: false });

// Đặt người vào ô. Nếu ô đã có người: kéo từ ô khác → đổi chỗ; kéo từ "Chưa xếp" → người cũ về "Chưa xếp".
function placeInSlot(uid, t, si) {
  const target = t.slots[si];
  if (target.userId === uid) { state.selected = null; renderBoard(); return; }
  const from = findSlot(uid);
  if (from) {
    const src = from.t.slots[from.si];
    from.t.slots[from.si] = target.userId ? { ...target } : empty();
    t.slots[si] = { ...src };
  } else {
    t.slots[si] = { userId: uid, note: '', ready: false };
  }
  state.selected = null;
  renderBoard();
  scheduleSave();
}

function clearSlot(t, si) {
  t.slots[si] = empty();
  renderBoard();
  scheduleSave();
}

function unassign(uid) {
  const from = findSlot(uid);
  state.selected = null;
  if (from) { from.t.slots[from.si] = empty(); scheduleSave(); }
  renderBoard();
}

async function removeAttendee(a) {
  if (!confirm(`Gỡ "${a.nickname}" khỏi đợt điểm danh này?`)) return;
  try {
    const r = await api('POST', sessionUrl(state.cur.id, '&action=remove'), { userId: a.userId });
    toast(`Đã gỡ ${a.nickname}`);
    if (r.warn) toast(`Đã gỡ, nhưng chưa cập nhật được tin nhắn Discord: ${r.warn}`, true);
    await reloadCurrent();
  } catch (err) { toast(err.message, true); }
}

// Xếp những người chưa có chỗ vào các ô trống, ưu tiên team đang ít người cùng phái nhất → đội nào cũng đa dạng phái.
function autoBalance() {
  const c = state.cur;
  const assigned = new Set(c.teams.flatMap(teamMembers));
  const byId = new Map(c.attendees.map((a) => [a.userId, a]));
  const pool = c.attendees.filter((a) => !assigned.has(a.userId))
    .map((a) => ({ a, r: Math.random() }))
    .sort((x, y) => mpIndex(x.a.monPhai) - mpIndex(y.a.monPhai) || x.r - y.r)
    .map((x) => x.a);
  if (!pool.length) return toast('Không còn ai chưa xếp.');

  let placed = 0;
  for (const a of pool) {
    let best = null;
    c.teams.forEach((t, order) => {
      const free = t.slots.findIndex((s) => !s.userId);
      if (free < 0) return;
      const ms = teamMembers(t).map((id) => byId.get(id)).filter(Boolean);
      const same = ms.filter((m) => m.monPhai === a.monPhai).length;
      const score = [same, ms.length, order];
      if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && (score[1] < best.score[1] || (score[1] === best.score[1] && score[2] < best.score[2])))) {
        best = { t, free, score };
      }
    });
    if (!best) break;
    best.t.slots[best.free] = { userId: a.userId, note: '', ready: false };
    placed++;
  }
  renderBoard();
  scheduleSave();
  toast(placed < pool.length
    ? `Đã xếp ${placed} người. Hết ô trống, còn ${pool.length - placed} người chưa xếp.`
    : `Đã xếp ${placed} người vào các ô trống theo môn phái`);
}

function scheduleSave() {
  $('#saveState').textContent = 'Đang lưu…';
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(save, 500);
}

async function save() {
  state.saveTimer = null;
  if (!state.cur) return;
  state.saving = true;
  try {
    const saved = await api('PUT', sessionUrl(state.cur.id), { teams: state.cur.teams });
    if (!state.saveTimer && saved.id === state.cur.id) state.lastJson = JSON.stringify(saved);
    $('#saveState').textContent = 'Đã lưu ✓';
  } catch (err) {
    $('#saveState').textContent = 'Lưu lỗi!';
    toast(`Lưu thất bại: ${err.message}`, true);
  } finally {
    state.saving = false;
    if (state.reloadPending && !state.saveTimer) { state.reloadPending = false; reloadCurrent(); }
  }
}

function teamsText() {
  const c = state.cur;
  const byId = new Map(c.attendees.map((a) => [a.userId, a]));
  const out = [`⚔️ ${c.title}`];
  state.meta.groups.forEach((g, gi) => {
    const teams = c.teams.filter((t) => t.group === gi && teamMembers(t).length);
    if (!teams.length) return;
    out.push('', `═══ ${g.name.toUpperCase()} ═══`);
    for (const t of teams) {
      const tags = [t.lane && `Làn ${t.lane}`, t.role].filter(Boolean).join(' · ');
      const rows = t.slots.filter((s) => s.userId && byId.has(s.userId));
      out.push('', `【${t.name}】${tags ? ` ${tags}` : ''} (${rows.length}/${t.slots.length})`);
      rows.forEach((s, i) => {
        const a = byId.get(s.userId);
        out.push(`${i + 1}. ${a.nickname} (${mpName(a.monPhai)})${s.note ? ` — ${s.note}` : ''}${s.ready ? ' ✓' : ''}`);
      });
    }
  });
  const assigned = new Set(c.teams.flatMap(teamMembers));
  const left = c.attendees.filter((a) => !assigned.has(a.userId)).sort(byMp);
  if (left.length) out.push('', `Chưa xếp (${left.length}): ${left.map((a) => `${a.nickname} (${mpName(a.monPhai)})`).join(', ')}`);
  return out.join('\n');
}

async function copyText(text, msg = 'Đã copy danh sách đội') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(msg);
}

// ---------------------------------------------------------------- tab Thành viên
async function loadPlayers() {
  state.players = await api('GET', '/api/players');
  renderPlayers();
}

function renderPlayers() {
  const q = fold($('#playerSearch').value);
  const rows = state.players.filter((p) => !q || fold(p.nickname).includes(q) || fold(p.username).includes(q));
  $('#playerCount').textContent = `${rows.length} / ${state.players.length} thành viên đã đăng ký`;
  $('#playerRows').replaceChildren(...rows.map((p, i) => h('tr', {},
    h('td', { class: 'muted' }, i + 1),
    h('td', {}, h('b', {}, p.nickname)),
    h('td', {}, h('span', { class: 'mp', style: `--mp:${mpColor(p.monPhai)}` }, mpName(p.monPhai))),
    h('td', { class: 'muted' }, p.username ? `@${p.username}` : ''),
    h('td', { class: 'muted' }, fmtTime(p.updatedAt)))));
}

// ---------------------------------------------------------------- sự kiện nút
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  state.tab = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  $('#tab-arrange').classList.toggle('hidden', state.tab !== 'arrange');
  $('#tab-players').classList.toggle('hidden', state.tab !== 'players');
  if (state.tab === 'players') loadPlayers();
}));

$('#sessionSelect').addEventListener('change', (e) => loadSession(e.target.value));
$('#search').addEventListener('input', (e) => { state.search = e.target.value; renderBoard(); });
$('#playerSearch').addEventListener('input', renderPlayers);
$('#autoBalance').addEventListener('click', autoBalance);
$('#resetTeams').addEventListener('click', () => {
  if (!state.cur.teams.some((t) => teamMembers(t).length) || !confirm('Đưa tất cả về mục Chưa xếp? (Làn và vai trò đội vẫn giữ)')) return;
  state.cur.teams.forEach((t) => { t.slots = t.slots.map(empty); });
  renderBoard();
  scheduleSave();
});
$('#copyText').addEventListener('click', () => copyText(teamsText()));

$('#postDiscord').addEventListener('click', async () => {
  const mention = $('#mention').checked;
  if (!confirm(`Gửi kết quả xếp đội vào kênh Discord${mention ? ' và TAG tất cả thành viên đã xếp' : ''}?`)) return;
  const btn = $('#postDiscord');
  btn.disabled = true;
  try {
    if (state.saveTimer) { clearTimeout(state.saveTimer); await save(); }
    await api('POST', sessionUrl(state.cur.id, '&action=post-teams'), { mention });
    toast('✅ Đã gửi lên Discord');
  } catch (err) { toast(err.message, true); }
  finally { btn.disabled = false; }
});

$('#toggleStatus').addEventListener('click', async () => {
  const next = state.cur.status === 'open' ? 'closed' : 'open';
  try {
    const r = await api('POST', sessionUrl(state.cur.id, '&action=status'), { status: next });
    if (r.warn) toast(`Đã đổi trạng thái, nhưng chưa cập nhật được tin nhắn Discord: ${r.warn}`, true);
    await reloadCurrent();
  }
  catch (err) { toast(err.message, true); }
});

$('#deleteSession').addEventListener('click', async () => {
  if (!confirm(`Xóa hẳn đợt "${state.cur.title}" cùng danh sách điểm danh và cách xếp đội? Không hoàn tác được.`)) return;
  try {
    const id = state.cur.id;
    state.cur = null;
    await api('DELETE', sessionUrl(id));
    await loadSessions();
  } catch (err) { toast(err.message, true); }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.selected) { state.selected = null; renderBoard(); }
});

init();
