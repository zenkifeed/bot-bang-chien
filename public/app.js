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
state.mode = 'session'; // 'session' = xếp đội cho đợt điểm danh · 'demo' = đội hình demo
const isDemo = () => state.mode === 'demo';
const curUrl = () => (isDemo() ? '/api/demo' : sessionUrl(state.cur.id));

async function flushSave() {
  if (state.saveTimer) { clearTimeout(state.saveTimer); await save(); }
}

async function loadDemo() {
  await flushSave();
  state.mode = 'demo';
  setCur(await api('GET', '/api/demo'));
  state.selected = null;
  render();
}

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
  await flushSave();
  state.mode = 'session';
  state.lastSessionId = id;
  setCur(await api('GET', sessionUrl(id)));
  state.selected = null;
  history.replaceState(null, '', `#${id}`);
  render();
}

async function reloadCurrent() {
  if (!state.cur) return;
  try {
    const data = await api('GET', curUrl());
    const text = JSON.stringify(data);
    if (text === state.lastJson) return; // không đổi gì → không vẽ lại
    setCur(data);
    render();
  } catch {
    if (!isDemo()) await loadSessions();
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
      } else if (state.tab === 'demo') {
        if (tick % 3 === 0) await reloadCurrent();
      } else if (state.tab === 'saban') {
        if (tick % 6 === 0) state.sessions = await api('GET', '/api/sessions');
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
  document.body.classList.toggle('demo-mode', isDemo());
  const has = !!state.cur;
  $('#empty').classList.toggle('hidden', isDemo() || has || state.sessions.length > 0);
  $('#sessionBody').classList.toggle('hidden', !has);
  $('.session-bar').classList.toggle('hidden', isDemo() || !state.sessions.length);
  if (!has) return;
  if (isDemo()) {
    renderStats();
    renderBoard();
    return;
  }
  $('#sessionSelect').value = state.cur.id;
  renderSessionHeader();
  renderStats();
  renderBoard();
}

function renderSessionSelect() {
  const sel = $('#sessionSelect');
  sel.replaceChildren(...state.sessions.map((s) => h('option', { value: s.id },
    `#${s.id} · ${s.title} · ${s.count} người${s.busy ? ` · ${s.busy} bận` : ''} · ${s.status === 'open' ? '🟢 đang mở' : '🔒 đã đóng'} · ${fmtTime(s.createdAt)}`)));
  if (state.cur) sel.value = state.cur.id;
  $('.session-bar').classList.toggle('hidden', isDemo() || !state.sessions.length);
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
    onclick: () => {
      state.filterMp = state.filterMp === m.id ? null : m.id;
      renderStats();
      renderBoard();
      document.querySelector('.board > #pool')?.scrollTo({ top: 0, behavior: 'smooth' }); // cuộn cột Dự bị lên đầu
    },
  }, h('i'), m.name, h('b', {}, counts[m.id] || 0)));
  const busy = (state.cur.busy || []).length;
  $('#stats').replaceChildren(
    h('div', { class: 'total' }, h('b', {}, state.cur.attendees.length), isDemo() ? 'thành viên' : 'người tham gia', busy ? h('span', { class: 'busy-total' }, ` · ${busy} báo bận`) : null),
    ...chips);
}

function renderBoard() {
  const c = state.cur;
  const byId = new Map(c.attendees.map((a) => [a.userId, a]));
  const assigned = new Set(c.teams.flatMap(teamMembers));
  const pool = c.attendees.filter((a) => !assigned.has(a.userId)).sort(byFilterThenMp);
  $('#pool').replaceChildren(poolColumn(pool));
  $('#teams').replaceChildren(...state.meta.groups.map((g, gi) => groupSection(g, gi, byId, pool)));
}

const teamMembers = (t) => t.slots.map((s) => s.userId).filter(Boolean);
// Đang lọc theo phái → người phái đó lên đầu danh sách
const byFilterThenMp = (a, b) => {
  const f = state.filterMp;
  if (f) {
    const d = (a.monPhai === f ? 0 : 1) - (b.monPhai === f ? 0 : 1);
    if (d) return d;
  }
  return byMp(a, b);
};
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

// ---- cột "Dự bị" (người chưa có chỗ trong team)
function poolColumn(pool) {
  const col = h('div', { class: `col pool-col${state.selected ? ' target' : ''}` },
    h('div', { class: 'col-head' }, h('span', { class: 'col-title' }, 'Dự bị'), h('span', { class: 'count' }, pool.length)),
    mixBar(pool),
    h('div', { class: 'list' }, pool.length ? pool.map(card)
      : h('div', { class: 'placeholder' }, state.cur.attendees.length ? 'Không có ai dự bị' : 'Chưa có ai điểm danh')));
  const busy = (state.cur.busy || []).slice().sort(byFilterThenMp);
  if (busy.length) {
    col.append(
      h('div', { class: 'col-head busy-head' }, h('span', { class: 'col-title' }, '🙅 Báo bận'), h('span', { class: 'count' }, busy.length)),
      h('div', { class: 'list' }, busy.map((a) => h('div', {
        class: 'card busy', style: `--mp:${mpColor(a.monPhai)}`, title: `${a.nickname} báo bận lúc ${fmtTime(a.at)}`,
      },
        h('span', { class: 'nick' }, a.nickname),
        h('span', { class: 'mp' }, mpName(a.monPhai)),
        h('button', { class: 'rm', title: 'Gỡ khỏi đợt điểm danh', onclick: (e) => { e.stopPropagation(); removeAttendee(a); } }, '✕')))));
  }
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
    isDemo() ? null : h('button', { class: 'rm', title: 'Gỡ khỏi đợt điểm danh', onclick: (e) => { e.stopPropagation(); removeAttendee(a); } }, '✕'));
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
      h('span', { class: `tick${a ? ' on' : ''}`, title: a ? 'Đã có người' : 'Ô trống' }, '✓'),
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

// Đặt người vào ô. Nếu ô đã có người: kéo từ ô khác → đổi chỗ; kéo từ "Dự bị" → người cũ về "Dự bị".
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
  if (!pool.length) return toast('Danh sách dự bị đang trống.');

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
    ? `Đã xếp ${placed} người. Hết ô trống, còn ${pool.length - placed} người ở dự bị.`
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
    const saved = await api('PUT', curUrl(), { teams: state.cur.teams });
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
        out.push(`${i + 1}. ${a.nickname} (${mpName(a.monPhai)})${s.note ? ` — ${s.note}` : ''}`);
      });
    }
  });
  const assigned = new Set(c.teams.flatMap(teamMembers));
  const left = c.attendees.filter((a) => !assigned.has(a.userId)).sort(byMp);
  if (left.length) out.push('', `Dự bị (${left.length}): ${left.map((a) => `${a.nickname} (${mpName(a.monPhai)})`).join(', ')}`);
  const busy = (c.busy || []).slice().sort(byMp);
  if (busy.length) out.push('', `Báo bận (${busy.length}): ${busy.map((a) => `${a.nickname} (${mpName(a.monPhai)})`).join(', ')}`);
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

// ---------------------------------------------------------------- lấy xếp đội từ đợt trước
function openClone() {
  const others = state.sessions.filter((s) => s.id !== state.cur.id);
  if (!others.length && isDemo()) return toast('Chưa có đợt điểm danh nào để lấy đội hình.');
  const idx = state.sessions.findIndex((s) => s.id === state.cur.id);
  const older = state.sessions.slice(idx + 1); // danh sách đã xếp mới → cũ
  // Ở tab Xếp đội mặc định chọn Đội hình chính thức; ở tab Đội hình chính thức thì chọn đợt gần nhất
  const preferred = isDemo() ? (older[0] || others[0])?.id : 'demo';
  $('#cloneSource').replaceChildren(
    isDemo() ? null : h('option', { value: 'demo', ...(preferred === 'demo' ? { selected: true } : {}) }, '⭐ Đội hình chính thức'),
    ...others.map((s) => h('option', { value: s.id, ...(s.id === preferred ? { selected: true } : {}) },
      `#${s.id} · ${s.title} · ${s.count} người · ${fmtTime(s.createdAt)}`)));
  $('#cloneReplace').checked = false;
  $('#cloneDlg').showModal();
}

async function runClone() {
  const srcId = $('#cloneSource').value;
  const replace = $('#cloneReplace').checked;
  const btn = $('#cloneGo');
  btn.disabled = true;
  try {
    await flushSave();
    const src = await api('GET', srcId === 'demo' ? '/api/demo' : sessionUrl(srcId));
    const c = state.cur;
    if (replace) c.teams.forEach((t) => { t.slots = t.slots.map(empty); });
    const attending = new Set(c.attendees.map((a) => a.userId));
    const busyNow = new Set((c.busy || []).map((a) => a.userId));
    const placedNow = new Set(c.teams.flatMap(teamMembers));
    let placed = 0;
    const missing = [];
    const busyOld = [];
    const srcNames = new Map([...src.attendees, ...(src.busy || [])].map((a) => [a.userId, a.nickname]));
    for (const st of src.teams) {
      const t = c.teams.find((x) => x.id === st.id) || c.teams.find((x) => x.group === st.group && x.name === st.name);
      if (!t) continue;
      t.name = st.name; t.lane = st.lane; t.role = st.role;
      st.slots.forEach((ss, si) => {
        if (!ss.userId) return;
        if (busyNow.has(ss.userId)) { busyOld.push(srcNames.get(ss.userId) || '?'); return; }
        if (!attending.has(ss.userId)) { missing.push(srcNames.get(ss.userId) || '?'); return; }
        if (placedNow.has(ss.userId)) return;
        const at = si < t.slots.length && !t.slots[si].userId ? si : t.slots.findIndex((x) => !x.userId);
        if (at < 0) return;
        t.slots[at] = { userId: ss.userId, note: ss.note || '', ready: false };
        placedNow.add(ss.userId);
        placed++;
      });
    }
    $('#cloneDlg').close();
    renderBoard();
    scheduleSave();
    toast(placed ? `Đã xếp ${placed} người theo ${srcId === 'demo' ? 'đội hình chính thức' : `đợt #${srcId}`}` : 'Đã chép team/làn/vai trò. Không có người mới để thêm.');
    const list = (arr) => `${arr.slice(0, 5).join(', ')}${arr.length > 5 ? '…' : ''}`;
    const notes = [];
    if (busyOld.length) notes.push(`🙅 ${busyOld.length} người báo bận, ô của họ để trống: ${list(busyOld)}.`);
    if (missing.length) notes.push(`⏳ ${missing.length} người chưa điểm danh: ${list(missing)}. Khi họ điểm danh, bấm lại nút này để tự thêm vào.`);
    notes.forEach((n, k) => setTimeout(() => toast(n), 2700 * (k + 1)));
  } catch (err) { toast(err.message, true); }
  finally { btn.disabled = false; }
}

// ---------------------------------------------------------------- ảnh xếp đội (vẽ bằng canvas)
const IMG_FONT = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

function mixHex(a, b, t) {
  const p = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v * (1 - t) + y[i] * t).toString(16).padStart(2, '0')).join('')}`;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

function wrapText(ctx, text, maxW) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function pill(ctx, text, xRight, y, bg, fg) {
  ctx.font = `600 12px ${IMG_FONT}`;
  const w = ctx.measureText(text).width + 16;
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.roundRect(xRight - w, y, w, 22, 11); ctx.fill();
  ctx.fillStyle = fg;
  ctx.fillText(text, xRight - w + 8, y + 15);
  return w;
}

async function renderTeamsImage() {
  const c = state.cur;
  const byId = new Map(c.attendees.map((a) => [a.userId, a]));
  const groups = state.meta.groups
    .map((g, gi) => ({ g, teams: c.teams.filter((t) => t.group === gi) }))
    .filter((x) => x.teams.some((t) => teamMembers(t).length));
  if (!groups.length) throw new Error('Chưa xếp ai vào team nào');
  const assigned = new Set(c.teams.flatMap(teamMembers));
  const left = c.attendees.filter((a) => !assigned.has(a.userId)).sort(byMp);

  const S = 1.5;                       // độ nét
  const PAD = 32, COLS = 5, GAP = 14, CARD_W = 290;
  const W = PAD * 2 + COLS * CARD_W + (COLS - 1) * GAP;
  const ROW_H = 46, ROW_GAP = 6, CARD_HEAD = 64;
  const maxSlots = Math.max(...c.teams.map((t) => t.slots.length));
  const CARD_H = CARD_HEAD + maxSlots * (ROW_H + ROW_GAP) + 6;
  const HEADER = 116, GROUP_HEAD = 46;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = `14px ${IMG_FONT}`;
  const leftText = left.map((a) => `${a.nickname} (${mpName(a.monPhai)})`).join(' · ');
  const leftLines = left.length ? wrapText(ctx, leftText, W - PAD * 2) : [];
  const busyList = (c.busy || []).slice().sort(byMp);
  const busyLines = busyList.length ? wrapText(ctx, busyList.map((a) => `${a.nickname} (${mpName(a.monPhai)})`).join(' · '), W - PAD * 2) : [];
  const FOOT = (left.length ? 34 + leftLines.length * 22 : 0) + (busyList.length ? 34 + busyLines.length * 22 : 0) + 44;
  const H = HEADER + groups.reduce((n, x) => n + GROUP_HEAD + Math.ceil(x.teams.length / COLS) * (CARD_H + GAP), 0) + FOOT;

  canvas.width = Math.round(W * S);
  canvas.height = Math.round(H * S);
  ctx.scale(S, S);
  ctx.textBaseline = 'alphabetic';

  // nền + huy hiệu mờ
  ctx.fillStyle = '#eef1f5';
  ctx.fillRect(0, 0, W, H);
  const emblem = await loadImage('bg.svg');
  if (emblem) {
    const size = Math.min(W, H) * 0.8;
    ctx.globalAlpha = 0.07;
    ctx.drawImage(emblem, (W - size) / 2, (H - size) / 2, size, size);
    ctx.globalAlpha = 1;
  }

  // tiêu đề
  ctx.fillStyle = '#1f2532';
  ctx.font = `800 32px ${IMG_FONT}`;
  ctx.fillText(fitText(ctx, c.title, W - PAD * 2 - 380), PAD, 56);
  ctx.font = `15px ${IMG_FONT}`;
  ctx.fillStyle = '#6b7385';
  const stamp = new Date().toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
  const sub = `${c.attendees.length} người tham gia · ${assigned.size} đã xếp${(c.busy || []).length ? ` · ${c.busy.length} báo bận` : ''} · ${stamp}`;
  ctx.fillText(sub, W - PAD - ctx.measureText(sub).width, 54);

  // chú thích màu phái
  const counts = {};
  for (const a of c.attendees) counts[a.monPhai] = (counts[a.monPhai] || 0) + 1;
  let lx = PAD;
  ctx.font = `600 14px ${IMG_FONT}`;
  for (const m of state.meta.monPhai) {
    const label = `${m.name} ${counts[m.id] || 0}`;
    const w = ctx.measureText(label).width + 30;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(lx, 74, w, 26, 13); ctx.fill();
    ctx.strokeStyle = '#d9dee6'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = m.color;
    ctx.beginPath(); ctx.arc(lx + 13, 87, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f2532';
    ctx.fillText(label, lx + 22, 92);
    lx += w + 8;
  }

  let y = HEADER;
  for (const { g, teams } of groups) {
    // tên đoàn
    const filled = teams.reduce((n, t) => n + teamMembers(t).length, 0);
    const cap = teams.reduce((n, t) => n + t.slots.length, 0);
    ctx.font = `800 20px ${IMG_FONT}`;
    ctx.fillStyle = '#b45309';
    ctx.fillText(g.name.toUpperCase(), PAD, y + 26);
    const nameW = ctx.measureText(g.name.toUpperCase()).width;
    ctx.font = `600 14px ${IMG_FONT}`;
    const capText = `${filled}/${cap}`;
    const capW = ctx.measureText(capText).width;
    ctx.fillStyle = '#6b7385';
    ctx.fillText(capText, W - PAD - capW, y + 25);
    const grad = ctx.createLinearGradient(PAD + nameW + 14, 0, W - PAD - capW - 14, 0);
    grad.addColorStop(0, 'rgba(217,119,6,.6)'); grad.addColorStop(1, 'rgba(217,119,6,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(PAD + nameW + 14, y + 19, W - PAD * 2 - nameW - capW - 28, 2);
    y += GROUP_HEAD;

    teams.forEach((t, ti) => {
      const cx = PAD + (ti % COLS) * (CARD_W + GAP);
      const cy = y + Math.floor(ti / COLS) * (CARD_H + GAP);
      // thẻ team
      ctx.save();
      ctx.shadowColor = 'rgba(16,24,40,.08)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
      ctx.fillStyle = 'rgba(255,255,255,.94)';
      ctx.beginPath(); ctx.roundRect(cx, cy, CARD_W, CARD_H, 12); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#d9dee6'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(cx + 0.5, cy + 0.5, CARD_W - 1, CARD_H - 1, 12); ctx.stroke();

      const members = teamMembers(t).map((id) => byId.get(id)).filter(Boolean);
      ctx.font = `800 17px ${IMG_FONT}`;
      ctx.fillStyle = '#1f2532';
      let px = cx + CARD_W - 12;
      if (t.role) px -= pill(ctx, t.role, px, cy + 12, '#fdf3e2', '#b45309') + 6;
      if (t.lane) px -= pill(ctx, t.lane, px, cy + 12, '#e8f0fe', '#1d4ed8') + 6;
      ctx.font = `800 17px ${IMG_FONT}`;
      ctx.fillStyle = '#1f2532';
      ctx.fillText(fitText(ctx, t.name.toUpperCase(), px - cx - 60), cx + 12, cy + 29);
      ctx.font = `600 13px ${IMG_FONT}`;
      ctx.fillStyle = '#6b7385';
      ctx.fillText(`${members.length}/${t.slots.length}`, cx + 12, cy + 50);
      // thanh tỉ lệ phái
      const bx = cx + 52, bw = CARD_W - 64;
      ctx.fillStyle = '#eef1f5';
      ctx.beginPath(); ctx.roundRect(bx, cy + 43, bw, 5, 3); ctx.fill();
      let off = 0;
      for (const m of state.meta.monPhai) {
        const n = members.filter((a) => a.monPhai === m.id).length;
        if (!n) continue;
        const w = (bw * n) / Math.max(1, members.length);
        ctx.fillStyle = m.color;
        ctx.fillRect(bx + off, cy + 43, w, 5);
        off += w;
      }

      // các ô
      t.slots.forEach((slot, si) => {
        const rx = cx + 10, ry = cy + CARD_HEAD + si * (ROW_H + ROW_GAP), rw = CARD_W - 20;
        const a = slot.userId ? byId.get(slot.userId) : null;
        if (!a) {
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = '#cfd5de';
          ctx.beginPath(); ctx.roundRect(rx + 0.5, ry + 0.5, rw - 1, ROW_H - 1, 8); ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = `13px ${IMG_FONT}`;
          ctx.fillStyle = '#a0a7b4';
          ctx.fillText('Trống', rx + 14, ry + 28);
          return;
        }
        const col = mpColor(a.monPhai);
        ctx.fillStyle = mixHex(col, '#ffffff', 0.84);
        ctx.beginPath(); ctx.roundRect(rx, ry, rw, ROW_H, 8); ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.roundRect(rx, ry, 5, ROW_H, [8, 0, 0, 8]); ctx.fill();

        const right = rx + rw - 10;
        ctx.font = `600 12px ${IMG_FONT}`;
        const mp = mpName(a.monPhai);
        const mpW = ctx.measureText(mp).width;
        ctx.fillStyle = mixHex(col, '#111827', 0.45);
        ctx.fillText(mp, right - mpW, slot.note ? ry + 20 : ry + 28);

        ctx.font = `700 16px ${IMG_FONT}`;
        ctx.fillStyle = '#1f2532';
        ctx.fillText(fitText(ctx, a.nickname, right - mpW - rx - 24), rx + 14, slot.note ? ry + 20 : ry + 29);
        if (slot.note) {
          ctx.font = `italic 12px ${IMG_FONT}`;
          ctx.fillStyle = '#5b6474';
          ctx.fillText(fitText(ctx, slot.note, right - rx - 20), rx + 14, ry + 37);
        }
      });
    });
    y += Math.ceil(teams.length / COLS) * (CARD_H + GAP);
  }

  // danh sách dự bị
  if (left.length) {
    ctx.font = `700 15px ${IMG_FONT}`;
    ctx.fillStyle = '#1f2532';
    ctx.fillText(`Dự bị (${left.length})`, PAD, y + 22);
    ctx.font = `14px ${IMG_FONT}`;
    ctx.fillStyle = '#5b6474';
    leftLines.forEach((line, i) => ctx.fillText(line, PAD, y + 46 + i * 22));
    y += 34 + leftLines.length * 22;
  }
  if (busyList.length) {
    ctx.font = `700 15px ${IMG_FONT}`;
    ctx.fillStyle = '#b91c1c';
    ctx.fillText(`Báo bận (${busyList.length})`, PAD, y + 22);
    ctx.font = `14px ${IMG_FONT}`;
    ctx.fillStyle = '#5b6474';
    busyLines.forEach((line, i) => ctx.fillText(line, PAD, y + 46 + i * 22));
    y += 34 + busyLines.length * 22;
  }
  ctx.font = `12px ${IMG_FONT}`;
  ctx.fillStyle = '#a0a7b4';
  const brand = 'Bang Chiến · bảng xếp đội';
  ctx.fillText(brand, W - PAD - ctx.measureText(brand).width, H - 16);

  return canvas;
}

const canvasToBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

async function downloadImage() {
  try {
    if (state.saveTimer) { clearTimeout(state.saveTimer); await save(); }
    const blob = await canvasToBlob(await renderTeamsImage());
    const a = h('a', { href: URL.createObjectURL(blob), download: `xep-doi-${state.cur.id}.png` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (err) { toast(err.message, true); }
}

// ---------------------------------------------------------------- tab Thành viên
async function loadPlayers() {
  state.players = await api('GET', '/api/players');
  renderPlayers();
}

state.pickedPlayers = new Set();

function visiblePlayers() {
  const q = fold($('#playerSearch').value);
  const f = state.playerFilterMp;
  return state.players.filter((p) => (!f || p.monPhai === f) && (!q || fold(p.nickname).includes(q) || fold(p.username).includes(q)));
}

// Tổng hợp số thành viên theo môn phái và vai trò mong muốn
function renderPlayerSummary() {
  const total = state.players.length;
  const counts = {};
  const roles = {};
  for (const p of state.players) {
    counts[p.monPhai] = (counts[p.monPhai] || 0) + 1;
    roles[p.role || ''] = (roles[p.role || ''] || 0) + 1;
  }
  const max = Math.max(1, ...Object.values(counts));
  const cards = state.meta.monPhai.map((m) => {
    const n = counts[m.id] || 0;
    const pct = total ? Math.round((n / total) * 100) : 0;
    return h('button', {
      class: `pcard${state.playerFilterMp === m.id ? ' active' : ''}${n ? '' : ' zero'}`,
      style: `--mp:${m.color}`,
      title: state.playerFilterMp === m.id ? 'Bấm để bỏ lọc' : `Lọc thành viên ${m.name}`,
      onclick: () => { state.playerFilterMp = state.playerFilterMp === m.id ? null : m.id; renderPlayers(); },
    },
      h('div', { class: 'pcard-top' }, h('span', { class: 'pname' }, m.name), h('span', { class: 'ppct' }, `${pct}%`)),
      h('div', { class: 'pnum' }, n),
      h('div', { class: 'pbar' }, h('span', { style: `width:${(n / max) * 100}%` })));
  });
  const roleChips = [...(state.meta.playerRoles || []), ''].filter((r) => r || roles['']).map((r) =>
    h('span', { class: 'rchip' }, h('b', {}, roles[r] || 0), ` ${r || 'Chưa chọn'}`));
  $('#playerSummary').replaceChildren(
    h('div', { class: 'psum-head' },
      h('span', {}, h('b', {}, total), ' thành viên · ', h('b', {}, Object.keys(counts).filter((k) => counts[k]).length), ` / ${state.meta.monPhai.length} phái`),
      h('span', { class: 'rchips' }, h('span', { class: 'muted' }, 'Vai trò mong muốn:'), ...roleChips)),
    h('div', { class: 'pgrid' }, cards));
}

function renderPlayers() {
  renderPlayerSummary();
  const rows = visiblePlayers();
  const picked = state.pickedPlayers;
  for (const id of [...picked]) if (!state.players.some((p) => p.userId === id)) picked.delete(id);
  const f = state.playerFilterMp ? ` · đang lọc ${mpName(state.playerFilterMp)}` : '';
  $('#playerCount').textContent = `${rows.length} / ${state.players.length} thành viên đã đăng ký${f}`;
  $('#playerRows').replaceChildren(...rows.map((p, i) => h('tr', { class: picked.has(p.userId) ? 'picked' : '' },
    h('td', { class: 'chk-col' }, h('input', {
      type: 'checkbox', ...(picked.has(p.userId) ? { checked: true } : {}),
      onchange: (e) => { if (e.target.checked) picked.add(p.userId); else picked.delete(p.userId); renderPlayers(); },
    })),
    h('td', { class: 'muted' }, i + 1),
    h('td', {}, h('b', {}, p.nickname)),
    h('td', {}, h('span', { class: 'mp', style: `--mp:${mpColor(p.monPhai)}` }, mpName(p.monPhai))),
    h('td', {}, p.role ? h('span', { class: 'role' }, p.role) : h('span', { class: 'muted' }, '—')),
    h('td', { class: 'muted' }, p.username ? `@${p.username}` : ''),
    h('td', { class: 'muted' }, fmtTime(p.updatedAt)),
    h('td', { class: 'act-col' }, h('button', { class: 'icon', title: 'Xóa thành viên', onclick: () => deletePlayers([p]) }, '🗑')))));
  const btn = $('#deletePlayers');
  btn.classList.toggle('hidden', !picked.size);
  btn.textContent = `🗑 Xóa ${picked.size} thành viên đã chọn`;
  const all = $('#selectAllPlayers');
  all.checked = rows.length > 0 && rows.every((p) => picked.has(p.userId));
  all.indeterminate = !all.checked && rows.some((p) => picked.has(p.userId));
}

async function deletePlayers(list) {
  if (!list.length) return;
  const names = list.slice(0, 8).map((p) => p.nickname).join(', ') + (list.length > 8 ? ` và ${list.length - 8} người khác` : '');
  if (!confirm(`Xóa ${list.length} thành viên: ${names}?\n\nHọ bị ẩn khỏi danh sách và gỡ khỏi mọi đợt điểm danh. `
    + 'Hồ sơ vẫn được giữ: nếu họ còn xem được kênh chat của bang thì lần bấm "Đồng bộ Discord" sau sẽ khôi phục. '
    + 'Họ cũng có thể tự đăng ký lại bằng /dangky hoặc nút Điểm danh.')) return;
  try {
    const r = await api('DELETE', '/api/players', { userIds: list.map((p) => p.userId) });
    for (const p of list) state.pickedPlayers.delete(p.userId);
    toast(`Đã xóa ${r.deleted} thành viên`);
    if (r.warn) toast(`Đã xóa, nhưng chưa cập nhật được tin nhắn Discord: ${r.warn}`, true);
    await loadPlayers();
    if (state.cur) await reloadCurrent().catch(() => {});
  } catch (err) { toast(err.message, true); }
}

// ---------------------------------------------------------------- đồng bộ với Discord
const SYNC_REASON = { left: 'Đã rời server', noaccess: 'Không xem được kênh', back: 'Vẫn ở kênh' };

async function openSync() {
  const body = $('#syncBody');
  const close = () => $('#syncDlg').close();
  body.replaceChildren(h('p', { class: 'muted' }, '⏳ Đang hỏi Discord danh sách thành viên…'));
  $('#syncDlg').showModal();
  let p;
  try { p = await api('GET', '/api/sync'); } catch (err) {
    body.replaceChildren(h('p', { class: 'sync-err' }, `⚠️ ${err.message}`),
      h('div', { class: 'dlg-actions' }, h('button', { class: 'ghost', onclick: close }, 'Đóng')));
    return;
  }
  const head = h('p', {}, 'Kênh kiểm tra: ', h('b', {}, `#${p.channel.name}`), ` · ${p.total} người đăng ký · `,
    h('b', {}, p.keep), ' người còn ở server và xem được kênh.');
  if (!p.remove.length && !p.restore.length) {
    body.replaceChildren(head, h('p', { class: 'sync-ok' }, '✅ Danh sách đã khớp, không cần thay đổi.'),
      h('div', { class: 'dlg-actions' }, h('button', { class: 'primary', onclick: close }, 'Xong')));
    return;
  }
  const pickRemove = new Set(p.remove.map((r) => r.userId));
  const pickRestore = new Set(p.restore.map((r) => r.userId));
  const go = h('button', { class: 'primary' });
  const refresh = () => {
    const parts = [pickRestore.size && `khôi phục ${pickRestore.size}`, pickRemove.size && `xóa ${pickRemove.size}`].filter(Boolean);
    go.textContent = parts.length ? `✅ Xác nhận: ${parts.join(' · ')}` : 'Chưa chọn ai';
    go.disabled = !parts.length;
    go.classList.toggle('danger-fill', pickRemove.size > 0);
  };
  const rowsOf = (list, picked) => list.map((r) => h('label', { class: 'sync-row' },
    h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) picked.add(r.userId); else picked.delete(r.userId); refresh(); } }),
    h('b', {}, r.nickname),
    h('span', { class: 'mp', style: `--mp:${mpColor(r.monPhai)}` }, mpName(r.monPhai)),
    h('span', { class: 'muted' }, r.username ? `@${r.username}` : ''),
    h('span', { class: `sync-reason ${r.reason}` }, SYNC_REASON[r.reason] || r.reason)));
  const sections = [];
  if (p.restore.length) {
    sections.push(h('h3', { class: 'sync-h back' }, `♻️ Khôi phục ${p.restore.length} người`),
      h('p', { class: 'muted small-text' }, 'Từng bị xóa nhưng vẫn ở server và xem được kênh. Đưa trở lại danh sách với nickname, môn phái, vai trò cũ.'),
      h('div', { class: 'sync-list' }, rowsOf(p.restore, pickRestore)));
  }
  if (p.remove.length) {
    sections.push(h('h3', { class: 'sync-h' }, `🗑 Xóa ${p.remove.length} người`),
      h('p', { class: 'muted small-text' }, 'Đã rời server hoặc không xem được kênh. Ẩn khỏi danh sách và gỡ khỏi các đợt điểm danh; nếu họ quay lại kênh, lần đồng bộ sau sẽ khôi phục.'),
      h('div', { class: 'sync-list' }, rowsOf(p.remove, pickRemove)));
  }
  go.addEventListener('click', async () => {
    go.disabled = true;
    go.textContent = '⏳ Đang áp dụng…';
    try {
      const r = await api('POST', '/api/sync', { userIds: [...pickRemove], restoreIds: [...pickRestore] });
      for (const x of r.removed) state.pickedPlayers.delete(x.userId);
      toast([r.restored && `Đã khôi phục ${r.restored}`, r.deleted && `đã xóa ${r.deleted}`].filter(Boolean).join(', ') + ' thành viên');
      if (r.warn) toast(`Chưa cập nhật được tin nhắn Discord: ${r.warn}`, true);
      close();
      await loadPlayers();
      if (state.cur) await reloadCurrent().catch(() => {});
    } catch (err) { toast(err.message, true); refresh(); }
  });
  refresh();
  body.replaceChildren(head, ...sections,
    h('div', { class: 'dlg-actions' }, h('button', { class: 'ghost', onclick: close }, 'Hủy'), go));
}

// ---------------------------------------------------------------- sa bàn 3D (tải khi mở tab)
async function openSaban() {
  if (!state.saban) {
    $('#sbHint').textContent = '⏳ Đang tải sa bàn 3D…';
    if (!state.sessions.length) state.sessions = await api('GET', '/api/sessions').catch(() => []);
    const mod = await import('./sa-ban.js');
    await mod.init({ api, h, toast, meta: state.meta, mpColor, mpName, sessions: () => state.sessions });
    state.saban = mod;
  }
  state.saban.show();
}

// ---------------------------------------------------------------- sự kiện nút
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', async () => {
  if (state.tab === b.dataset.tab) return;
  await flushSave();
  state.tab = b.dataset.tab;
  state.selected = null;
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  $('#tab-arrange').classList.toggle('hidden', state.tab === 'players' || state.tab === 'saban');
  $('#tab-players').classList.toggle('hidden', state.tab !== 'players');
  $('#tab-saban').classList.toggle('hidden', state.tab !== 'saban');
  if (state.tab !== 'saban') state.saban?.hide();
  try {
    if (state.tab === 'saban') await openSaban();
    else if (state.tab === 'players') await loadPlayers();
    else if (state.tab === 'demo') await loadDemo();
    else { state.mode = 'session'; state.cur = null; await loadSessions(state.lastSessionId); }
  } catch (err) { toast(err.message, true); }
}));

$('#sessionSelect').addEventListener('change', (e) => loadSession(e.target.value));
$('#search').addEventListener('input', (e) => { state.search = e.target.value; renderBoard(); });
$('#playerSearch').addEventListener('input', renderPlayers);
$('#selectAllPlayers').addEventListener('change', (e) => {
  for (const p of visiblePlayers()) { if (e.target.checked) state.pickedPlayers.add(p.userId); else state.pickedPlayers.delete(p.userId); }
  renderPlayers();
});
$('#syncPlayers').addEventListener('click', openSync);
$('#deletePlayers').addEventListener('click', () => deletePlayers(state.players.filter((p) => state.pickedPlayers.has(p.userId))));
$('#autoBalance').addEventListener('click', autoBalance);
$('#resetTeams').addEventListener('click', () => {
  if (!state.cur.teams.some((t) => teamMembers(t).length) || !confirm('Đưa tất cả về danh sách Dự bị? (Làn và vai trò đội vẫn giữ)')) return;
  state.cur.teams.forEach((t) => { t.slots = t.slots.map(empty); });
  renderBoard();
  scheduleSave();
});
$('#copyText').addEventListener('click', () => copyText(teamsText()));
$('#downloadImage').addEventListener('click', downloadImage);
$('#cloneTeams').addEventListener('click', openClone);
$('#cloneGo').addEventListener('click', runClone);
$('#cloneCancel').addEventListener('click', () => $('#cloneDlg').close());

$('#postDiscord').addEventListener('click', async () => {
  const mention = $('#mention').checked;
  if (!confirm(`Gửi ảnh xếp đội vào kênh Discord${mention ? ' và TAG tất cả thành viên đã xếp' : ''}?`)) return;
  const btn = $('#postDiscord');
  btn.disabled = true;
  try {
    if (state.saveTimer) { clearTimeout(state.saveTimer); await save(); }
    const blob = await canvasToBlob(await renderTeamsImage());
    const res = await fetch(sessionUrl(state.cur.id, `&action=post-image${mention ? '&mention=1' : ''}`), {
      method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { showLogin(); throw new Error('Chưa đăng nhập'); }
    if (!res.ok) throw new Error(data.error || res.statusText);
    toast('✅ Đã gửi ảnh xếp đội lên Discord');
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
