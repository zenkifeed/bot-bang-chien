// Sa bàn chiến thuật 3D — bản đồ bang chiến đặt trên bàn cát, cắm cờ đỏ / xanh cho từng team.
// Chỉ tải khi mở tab "Sa bàn" (app.js gọi import('./sa-ban.js')).
import * as THREE from './vendor/three.js';
import { OrbitControls } from './vendor/three.js';

// ---------------------------------------------------------------- bản đồ
const MAP = { img: 'sa-ban.jpg', w: 950, h: 531 };
const BW = 20; // chiều rộng bàn (đơn vị 3D)
const BD = (BW * MAP.h) / MAP.w; // chiều sâu
const TOP = 0; // mặt bàn

// Vị trí tháp lấy từ ảnh (pixel trên ảnh 950×531)
const TOWERS = {
  red: [[390, 73], [213, 115], [115, 227], [161, 269], [272, 275], [401, 284], [111, 311], [216, 419], [381, 462]],
  blue: [[563, 75], [735, 129], [829, 251], [553, 285], [680, 285], [788, 290], [823, 330], [722, 435], [560, 464]],
};
const CORES = { red: [62, 262], blue: [884, 280] };
const PLACES = [
  { name: 'Kho vũ khí', at: [245, 222] },
  { name: 'Lò rèn', at: [262, 303] },
  { name: 'Xưởng gỗ', at: [742, 206] },
  { name: 'Kho lương', at: [708, 324] },
  { name: 'Nhà chính Đỏ', at: [62, 236] },
  { name: 'Nhà chính Xanh', at: [884, 252] },
];
const COLOR = {
  red: { main: 0xd9363e, dark: 0x8f1d22, css: '#d9363e', name: 'Đỏ' },
  blue: { main: 0x1fa6d6, dark: 0x0f5f86, css: '#1592c4', name: 'Xanh' },
};

const px = ([x, y]) => new THREE.Vector3((x / MAP.w - 0.5) * BW, TOP, (y / MAP.h - 0.5) * BD);
const toUV = (v) => ({ x: clamp(v.x / BW + 0.5), y: clamp(v.z / BD + 0.5) });
const fromUV = (x, y) => new THREE.Vector3((x - 0.5) * BW, TOP, (y - 0.5) * BD);
const clamp = (v) => Math.min(0.985, Math.max(0.015, v));
const uid = () => Math.random().toString(36).slice(2, 10);

// ---------------------------------------------------------------- trạng thái
let ctx; // { api, h, toast, meta, sessions }
let ui = {};
let renderer, scene, camera, controls, clock;
let mapMesh, flagLayer, arrowLayer, labelLayer;
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP);
const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();

const S = {
  boards: [],
  board: null,       // { id, name, data: { flags, arrows, our, source } }
  teams: [],         // team của nguồn đội hình đang chọn
  selected: null,    // { kind: 'flag'|'arrow', id }
  tool: 'move',      // move | arrow-red | arrow-blue
  holding: null,     // cờ đang "cầm" để chạm vào bàn mà đặt (cho điện thoại): { side, teamId }
  drag: null,
  showPlaces: true,
  saveTimer: null,
  running: false,
  undo: [],          // ảnh chụp dữ liệu trước mỗi thao tác (Ctrl+Z)
  redo: [],          // (Ctrl+Y)
  snap: null,        // dữ liệu sau thao tác gần nhất
  lastTag: null,
};
const flagObjs = new Map();
const arrowObjs = new Map();

// ---------------------------------------------------------------- khởi tạo
export async function init(c) {
  ctx = c;
  const { h } = ctx;
  ui = {
    root: document.getElementById('tab-saban'),
    stage: document.getElementById('sabanStage'),
    boardSel: document.getElementById('sbBoard'),
    name: document.getElementById('sbName'),
    source: document.getElementById('sbSource'),
    teams: document.getElementById('sbTeams'),
    detail: document.getElementById('sbDetail'),
    save: document.getElementById('sbSaveState'),
    hint: document.getElementById('sbHint'),
  };
  buildScene();
  bindUi(h);
  await loadBoards();
}

export function show() {
  if (!renderer) return;
  S.running = true;
  resize();
  renderer.setAnimationLoop(frame);
}

export function hide() {
  S.running = false;
  renderer?.setAnimationLoop(null);
  flushSave();
}

// ---------------------------------------------------------------- dựng cảnh 3D
function buildScene() {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  ui.stage.append(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe8e2d4);
  scene.fog = new THREE.Fog(0xe8e2d4, 38, 70);

  camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 6;
  controls.maxDistance = 34;
  controls.maxPolarAngle = THREE.MathUtils.degToRad(78);
  controls.screenSpacePanning = false;
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  setView('3d', false);

  scene.add(new THREE.HemisphereLight(0xfff6e5, 0x6b5a3e, 1.15));
  const sun = new THREE.DirectionalLight(0xffefd2, 2.1);
  sun.position.set(-9, 16, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  // Bàn gỗ + viền
  const wood = new THREE.MeshStandardMaterial({ color: 0x6e4a2b, roughness: 0.75 });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x4a301b, roughness: 0.8 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(BW + 1.6, 1.2, BD + 1.6), woodDark);
  base.position.y = TOP - 0.62;
  base.receiveShadow = true;
  scene.add(base);
  const rim = 0.45;
  for (const [w, d, x, z] of [
    [BW + 1.6, rim, 0, -(BD / 2 + rim / 2 + 0.12)], [BW + 1.6, rim, 0, BD / 2 + rim / 2 + 0.12],
    [rim, BD + 0.7, -(BW / 2 + rim / 2 + 0.12), 0], [rim, BD + 0.7, BW / 2 + rim / 2 + 0.12, 0],
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.32, d), wood);
    m.position.set(x, TOP + 0.1, z);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  }
  const legGeo = new THREE.BoxGeometry(0.8, 6, 0.8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, woodDark);
    leg.position.set(sx * (BW / 2 - 0.4), TOP - 4.2, sz * (BD / 2 - 0.4));
    scene.add(leg);
  }

  // Mặt bản đồ (vân nổi lấy từ chính ảnh)
  const tex = new THREE.TextureLoader().load(MAP.img, () => (S.needsRender = true));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  mapMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(BW, BD),
    new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 2.2, roughness: 0.92 }),
  );
  mapMesh.rotation.x = -Math.PI / 2;
  mapMesh.position.y = TOP;
  mapMesh.receiveShadow = true;
  scene.add(mapMesh);

  // Tháp + nhà chính
  for (const sideKey of ['red', 'blue']) {
    for (const p of TOWERS[sideKey]) scene.add(makeTower(sideKey, px(p)));
    scene.add(makeCore(sideKey, px(CORES[sideKey])));
  }

  labelLayer = new THREE.Group();
  for (const pl of PLACES) {
    const s = textSprite(pl.name, { bg: 'rgba(40,28,14,.72)', fg: '#ffe9b8', size: 30 });
    s.position.copy(px(pl.at)).setY(TOP + 0.55);
    s.scale.multiplyScalar(0.8);
    labelLayer.add(s);
  }
  scene.add(labelLayer);

  flagLayer = new THREE.Group();
  arrowLayer = new THREE.Group();
  scene.add(arrowLayer, flagLayer);

  clock = new THREE.Clock();
  new ResizeObserver(() => resize()).observe(ui.stage);

  const el = renderer.domElement;
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('dblclick', onDblClick);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  el.addEventListener('drop', onDrop);
}

function std(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });
}

function makeTower(sideKey, at) {
  const c = COLOR[sideKey];
  const g = new THREE.Group();
  const stone = std(0x9a8f80, { roughness: 0.9 });
  const parts = [
    [new THREE.CylinderGeometry(0.34, 0.4, 0.14, 8), stone, 0.07],
    [new THREE.CylinderGeometry(0.2, 0.27, 0.72, 8), std(c.main), 0.5],
    [new THREE.CylinderGeometry(0.29, 0.22, 0.12, 8), std(c.dark), 0.92],
    [new THREE.ConeGeometry(0.33, 0.36, 8), std(c.dark), 1.16],
  ];
  for (const [geo, mat, y] of parts) {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.castShadow = true;
    g.add(m);
  }
  g.position.copy(at);
  return g;
}

function makeCore(sideKey, at) {
  const c = COLOR[sideKey];
  const g = new THREE.Group();
  const add = (geo, mat, y, rotY = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.rotation.y = rotY;
    m.castShadow = true;
    g.add(m);
  };
  add(new THREE.BoxGeometry(1.5, 0.22, 1.5), std(0x8c8174, { roughness: 0.9 }), 0.11);
  add(new THREE.BoxGeometry(1.05, 0.7, 1.05), std(0xe8dcc4), 0.57);
  add(new THREE.ConeGeometry(0.98, 0.62, 4), std(c.dark), 1.23, Math.PI / 4);
  add(new THREE.BoxGeometry(1.08, 0.16, 1.08), std(c.main), 0.86);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6), std(0x2b2b2b));
  pole.position.y = 1.9;
  g.add(pole);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.3), std(c.main, { side: THREE.DoubleSide }));
  banner.position.set(0.25, 2.15, 0);
  g.add(banner);
  g.position.copy(at);
  return g;
}

// Chữ nổi (sprite) vẽ bằng canvas
function textSprite(text, { bg = 'rgba(0,0,0,.6)', fg = '#fff', size = 34, sub = '', border = null } = {}) {
  const pad = 14;
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const font = `700 ${size}px system-ui, "Segoe UI", Arial, sans-serif`;
  const subFont = `500 ${Math.round(size * 0.62)}px system-ui, "Segoe UI", Arial, sans-serif`;
  g.font = font;
  let w = g.measureText(text).width;
  if (sub) { g.font = subFont; w = Math.max(w, g.measureText(sub).width); }
  const hgt = size + (sub ? size * 0.78 : 0) + pad * 1.2;
  c.width = Math.ceil(w + pad * 2);
  c.height = Math.ceil(hgt);
  g.fillStyle = bg;
  roundRect(g, 1, 1, c.width - 2, c.height - 2, 14);
  g.fill();
  if (border) { g.lineWidth = 4; g.strokeStyle = border; g.stroke(); }
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.font = font;
  g.fillText(text, c.width / 2, pad * 0.6);
  if (sub) { g.font = subFont; g.globalAlpha = 0.9; g.fillText(sub, c.width / 2, pad * 0.6 + size * 1.08); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const k = 0.0085;
  sp.scale.set(c.width * k, c.height * k, 1);
  sp.renderOrder = 10;
  return sp;
}

function roundRect(g, x, y, w, hh, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hh, r);
  g.arcTo(x + w, y + hh, x, y + hh, r);
  g.arcTo(x, y + hh, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ---------------------------------------------------------------- cờ
const CLOTH_W = 0.78;
const CLOTH_H = 0.5;

function makeFlag(f) {
  const c = COLOR[f.side];
  const g = new THREE.Group();
  g.userData = { kind: 'flag', id: f.id };
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.08, 20), std(c.main, { roughness: 0.4 }));
  ring.position.y = 0.04;
  ring.castShadow = true;
  g.add(ring);
  const glow = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.56, 32),
    new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.02;
  glow.visible = false;
  g.add(glow);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.5, 8), std(0x3a2a1a));
  pole.position.y = 0.79;
  pole.castShadow = true;
  g.add(pole);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), std(0xe3b341, { metalness: 0.6, roughness: 0.3 }));
  knob.position.y = 1.56;
  g.add(knob);
  const clothGeo = new THREE.PlaneGeometry(CLOTH_W, CLOTH_H, 12, 4);
  clothGeo.translate(CLOTH_W / 2, 0, 0);
  const cloth = new THREE.Mesh(clothGeo, std(c.main, { side: THREE.DoubleSide, roughness: 0.85 }));
  cloth.position.set(0.03, 1.27, 0);
  cloth.castShadow = true;
  cloth.userData.base = clothGeo.attributes.position.array.slice();
  cloth.userData.phase = Math.random() * 6;
  g.add(cloth);
  // mọi phần của cờ đều bấm được
  g.traverse((o) => { if (o.isMesh) o.userData.pick = { kind: 'flag', id: f.id }; });
  // chạm vùng rộng hơn cái cột cho dễ bấm
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.7, 8), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 0.85;
  hit.userData.pick = { kind: 'flag', id: f.id };
  g.add(hit);
  g.userData.parts = { glow, cloth };
  return g;
}

function flagText(f) {
  const t = f.teamId ? S.teams.find((x) => x.id === f.teamId) : null;
  if (t) return { title: f.label || teamTitle(t), sub: teamSub(t) };
  return { title: f.label || `Cờ ${COLOR[f.side].name}`, sub: '' };
}

function setFlagLabel(obj, f) {
  if (obj.userData.label) { obj.remove(obj.userData.label); obj.userData.label.material.map.dispose(); }
  const { title, sub } = flagText(f);
  const sp = textSprite(title, { bg: f.side === 'red' ? 'rgba(150,24,30,.92)' : 'rgba(10,92,132,.92)', fg: '#fff', size: 32, sub });
  sp.position.y = 2.05;
  sp.userData.pick = { kind: 'flag', id: f.id };
  obj.add(sp);
  obj.userData.label = sp;
}

function syncFlags() {
  const flags = S.board?.data.flags || [];
  const seen = new Set();
  for (const f of flags) {
    seen.add(f.id);
    let obj = flagObjs.get(f.id);
    if (!obj || obj.userData.side !== f.side) {
      if (obj) flagLayer.remove(obj);
      obj = makeFlag(f);
      obj.userData.side = f.side;
      flagObjs.set(f.id, obj);
      flagLayer.add(obj);
    }
    obj.position.copy(fromUV(f.x, f.y));
    setFlagLabel(obj, f);
    obj.userData.parts.glow.visible = S.selected?.kind === 'flag' && S.selected.id === f.id;
  }
  for (const [id, obj] of flagObjs) if (!seen.has(id)) { flagLayer.remove(obj); flagObjs.delete(id); }
}

// ---------------------------------------------------------------- mũi tên
function arrowGeometry(len) {
  const L = Math.max(len, 0.4);
  const hw = 0.26; const w = 0.085; const hl = Math.min(0.55, L * 0.45);
  const sh = new THREE.Shape();
  sh.moveTo(0, -w); sh.lineTo(L - hl, -w); sh.lineTo(L - hl, -hw); sh.lineTo(L, 0);
  sh.lineTo(L - hl, hw); sh.lineTo(L - hl, w); sh.lineTo(0, w); sh.closePath();
  const geo = new THREE.ShapeGeometry(sh);
  geo.rotateX(-Math.PI / 2); // nằm trên mặt bàn, hướng theo trục +x
  return geo;
}

function placeArrow(obj, a) {
  const p1 = fromUV(a.x1, a.y1);
  const p2 = fromUV(a.x2, a.y2);
  const len = p1.distanceTo(p2);
  obj.geometry.dispose();
  obj.geometry = arrowGeometry(len);
  obj.position.copy(p1).setY(TOP + 0.03);
  obj.rotation.y = -Math.atan2(p2.z - p1.z, p2.x - p1.x);
}

function makeArrow(a) {
  const mat = new THREE.MeshBasicMaterial({
    color: COLOR[a.side].main, transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2,
  });
  const m = new THREE.Mesh(arrowGeometry(1), mat);
  m.userData.pick = { kind: 'arrow', id: a.id };
  m.renderOrder = 2;
  return m;
}

function syncArrows() {
  const arrows = S.board?.data.arrows || [];
  const seen = new Set();
  for (const a of arrows) {
    seen.add(a.id);
    let obj = arrowObjs.get(a.id);
    if (!obj || obj.userData.side !== a.side) {
      if (obj) arrowLayer.remove(obj);
      obj = makeArrow(a);
      obj.userData.side = a.side;
      arrowObjs.set(a.id, obj);
      arrowLayer.add(obj);
    }
    placeArrow(obj, a);
    const sel = S.selected?.kind === 'arrow' && S.selected.id === a.id;
    obj.material.color.setHex(sel ? 0xffc928 : COLOR[a.side].main);
  }
  for (const [id, obj] of arrowObjs) if (!seen.has(id)) { arrowLayer.remove(obj); arrowObjs.delete(id); }
}

// ---------------------------------------------------------------- vòng lặp vẽ
function frame() {
  const dt = clock.getDelta();
  const t = clock.elapsedTime;
  controls.update(dt);
  for (const obj of flagObjs.values()) {
    const { cloth, glow } = obj.userData.parts;
    const pos = cloth.geometry.attributes.position;
    const base = cloth.userData.base;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3];
      const k = x / CLOTH_W;
      pos.array[i * 3 + 2] = Math.sin(x * 7 - t * 4.2 + cloth.userData.phase) * 0.07 * k;
      pos.array[i * 3 + 1] = base[i * 3 + 1] - k * k * 0.05;
    }
    pos.needsUpdate = true;
    cloth.geometry.computeVertexNormals();
    if (glow.visible) glow.material.opacity = 0.6 + Math.sin(t * 5) * 0.3;
  }
  renderer.render(scene, camera);
}

function resize() {
  if (!renderer) return;
  const r = ui.stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
}

export function setView(kind, animate = true) {
  const to = kind === 'top'
    ? { pos: new THREE.Vector3(0, 21.5, 0.01), target: new THREE.Vector3(0, 0, 0) }
    : { pos: new THREE.Vector3(0, 13.5, 15), target: new THREE.Vector3(0, 0, 0.9) };
  if (!animate) {
    camera.position.copy(to.pos);
    controls.target.copy(to.target);
    controls.update();
    return;
  }
  const fromPos = camera.position.clone();
  const fromTarget = controls.target.clone();
  const start = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - start) / 600);
    const e = 1 - (1 - k) ** 3;
    camera.position.lerpVectors(fromPos, to.pos, e);
    controls.target.lerpVectors(fromTarget, to.target, e);
    if (k < 1) requestAnimationFrame(step);
  };
  step();
}

// ---------------------------------------------------------------- chuột / chạm
function setPointer(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
}

function pickAt(e) {
  setPointer(e);
  const hits = ray.intersectObjects([...flagLayer.children, ...arrowLayer.children], true);
  const hit = hits.find((x) => x.object.userData.pick);
  return hit ? hit.object.userData.pick : null;
}

function boardPoint(e) {
  setPointer(e);
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(ground, p)) return null;
  if (Math.abs(p.x) > BW / 2 || Math.abs(p.z) > BD / 2) return null;
  return p;
}

function onDown(e) {
  if (e.button !== 0) return;
  const pick = pickAt(e);
  S.down = { x: e.clientX, y: e.clientY, pick };
  if (S.tool.startsWith('arrow')) {
    const p = boardPoint(e);
    if (!p) return;
    const uv = toUV(p);
    const a = { id: uid(), side: S.tool === 'arrow-red' ? 'red' : 'blue', x1: uv.x, y1: uv.y, x2: uv.x, y2: uv.y };
    S.board.data.arrows.push(a);
    S.drag = { kind: 'arrow', id: a.id };
    controls.enabled = false;
    renderer.domElement.setPointerCapture(e.pointerId);
    syncArrows();
    return;
  }
  if (S.holding) {
    const p = boardPoint(e);
    if (p) { addFlag(S.holding.side, toUV(p), S.holding.teamId); setHolding(null); }
    S.down = null;
    return;
  }
  if (pick?.kind === 'flag') {
    select(pick);
    S.drag = { kind: 'flag', id: pick.id, moved: false };
    controls.enabled = false;
    renderer.domElement.setPointerCapture(e.pointerId);
  }
}

function onMove(e) {
  if (!S.drag) {
    if (e.buttons === 0) renderer.domElement.style.cursor = S.holding || S.tool !== 'move' ? 'crosshair' : (pickAt(e) ? 'pointer' : 'grab');
    return;
  }
  const p = boardPoint(e);
  if (!p) return;
  const uv = toUV(p);
  if (S.drag.kind === 'flag') {
    const f = S.board.data.flags.find((x) => x.id === S.drag.id);
    if (!f) return;
    f.x = uv.x; f.y = uv.y;
    S.drag.moved = true;
    flagObjs.get(f.id)?.position.copy(fromUV(f.x, f.y));
  } else {
    const a = S.board.data.arrows.find((x) => x.id === S.drag.id);
    if (!a) return;
    a.x2 = uv.x; a.y2 = uv.y;
    placeArrow(arrowObjs.get(a.id), a);
  }
}

function onUp(e) {
  const d = S.drag;
  S.drag = null;
  controls.enabled = true;
  if (d) {
    try { renderer.domElement.releasePointerCapture(e.pointerId); } catch { /* đã nhả */ }
    if (d.kind === 'arrow') {
      const a = S.board.data.arrows.find((x) => x.id === d.id);
      const short = a && Math.hypot((a.x2 - a.x1) * BW, (a.y2 - a.y1) * BD) < 0.5;
      if (short) S.board.data.arrows = S.board.data.arrows.filter((x) => x.id !== d.id);
      else select({ kind: 'arrow', id: d.id });
      syncArrows();
      changed();
    } else if (d.moved) changed();
    return;
  }
  // bấm (không kéo) vào chỗ trống → bỏ chọn
  const down = S.down;
  S.down = null;
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  const pick = pickAt(e);
  select(pick);
}

function onDblClick(e) {
  const pick = pickAt(e);
  if (pick?.kind === 'flag') {
    select(pick);
    setTimeout(() => ui.detail.querySelector('input[name=label]')?.focus(), 30);
  }
}

function onDrop(e) {
  e.preventDefault();
  let info;
  try { info = JSON.parse(e.dataTransfer.getData('application/x-saban') || 'null'); } catch { info = null; }
  if (!info) return;
  const p = boardPoint(e);
  if (!p) return;
  addFlag(info.side, toUV(p), info.teamId || null);
}

document.addEventListener('keydown', (e) => {
  if (!S.running || !S.selected) return;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); }
  if (e.key === 'Escape') select(null);
});

// ---------------------------------------------------------------- thao tác dữ liệu
function addFlag(side, uv, teamId) {
  if (!S.board) return;
  const flags = S.board.data.flags;
  if (teamId) {
    const old = flags.find((f) => f.teamId === teamId);
    if (old) { old.x = uv.x; old.y = uv.y; old.side = side; syncFlags(); select({ kind: 'flag', id: old.id }); changed(); return; }
  }
  const n = flags.filter((f) => f.side === side && !f.teamId).length + 1;
  const f = { id: uid(), side, x: uv.x, y: uv.y, label: teamId ? '' : `${side === 'red' ? 'Đỏ' : 'Xanh'} ${n}`, teamId };
  flags.push(f);
  syncFlags();
  select({ kind: 'flag', id: f.id });
  changed();
}

function removeSelected() {
  const sel = S.selected;
  if (!sel || !S.board) return;
  if (sel.kind === 'flag') S.board.data.flags = S.board.data.flags.filter((f) => f.id !== sel.id);
  else S.board.data.arrows = S.board.data.arrows.filter((a) => a.id !== sel.id);
  S.selected = null;
  syncFlags(); syncArrows(); renderDetail(); renderTeams();
  changed();
}

function select(sel) {
  S.selected = sel;
  for (const [id, obj] of flagObjs) obj.userData.parts.glow.visible = sel?.kind === 'flag' && sel.id === id;
  syncArrows();
  renderDetail();
}

function setHolding(h) {
  S.holding = h;
  if (h) setTool('move');
  ui.root.querySelectorAll('[data-hold]').forEach((b) => b.classList.toggle('on', !!h && b.dataset.hold === `${h.side}:${h.teamId || ''}`));
  ui.hint.textContent = h ? `Chạm vào bản đồ để cắm cờ ${COLOR[h.side].name.toLowerCase()}${h.teamId ? '' : ''} · Esc để hủy` : defaultHint();
  renderTeams();
}

function setTool(tool) {
  S.tool = tool;
  if (tool !== 'move') S.holding = null;
  ui.root.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  ui.hint.textContent = tool.startsWith('arrow')
    ? 'Kéo trên bản đồ để vẽ mũi tên hướng đi · Bấm ✋ Di chuyển để quay lại'
    : defaultHint();
}

const defaultHint = () => 'Kéo team hoặc cờ từ cột trái thả vào bản đồ · Kéo cờ để di chuyển · Chuột trái xoay, chuột phải kéo bản đồ, lăn chuột để zoom · Delete xóa cờ đang chọn · Ctrl+Z hoàn tác';

// ---------------------------------------------------------------- lưu
// tag: các thay đổi liên tiếp cùng tag (VD gõ tên một lá cờ) gộp thành một bước hoàn tác
function changed(tag = null) {
  const now = JSON.stringify(S.board.data);
  if (now !== S.snap) {
    const merge = tag && tag === S.lastTag && Date.now() - S.lastAt < 1500;
    if (!merge && S.snap != null) {
      S.undo.push(S.snap);
      if (S.undo.length > 100) S.undo.shift();
    }
    S.snap = now;
    S.redo = [];
    S.lastTag = tag;
    S.lastAt = Date.now();
    updateUndoButtons();
  }
  scheduleSave();
}

function scheduleSave() {
  ui.save.textContent = 'Đang lưu…';
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(save, 700);
}

// ---------------------------------------------------------------- hoàn tác / làm lại
function resetHistory() {
  S.undo = [];
  S.redo = [];
  S.snap = JSON.stringify(S.board.data);
  S.lastTag = null;
  updateUndoButtons();
}

function updateUndoButtons() {
  const u = ui.root.querySelector('#sbUndo');
  const r = ui.root.querySelector('#sbRedo');
  if (u) u.disabled = !S.undo.length;
  if (r) r.disabled = !S.redo.length;
}

async function stepHistory(back) {
  if (!S.board || S.drag) return;
  const from = back ? S.undo : S.redo;
  const to = back ? S.redo : S.undo;
  if (!from.length) { ctx.toast(back ? 'Không còn thao tác nào để hoàn tác' : 'Không còn thao tác nào để làm lại'); return; }
  to.push(S.snap);
  S.snap = from.pop();
  S.lastTag = null;
  const prevSource = S.board.data.source;
  S.board.data = JSON.parse(S.snap);
  if (S.board.data.source !== prevSource) { renderSourceSelect(); await loadTeams(); }
  ui.root.querySelectorAll('[data-our]').forEach((b) => b.classList.toggle('on', b.dataset.our === S.board.data.our));
  syncFlags(); syncArrows(); renderTeams(); renderDetail();
  updateUndoButtons();
  scheduleSave();
}

async function save() {
  clearTimeout(S.saveTimer);
  S.saveTimer = null;
  if (!S.board) return;
  try {
    const b = await ctx.api('PUT', '/api/board', { id: S.board.id, name: S.board.name, data: S.board.data });
    S.board.updatedAt = b.updatedAt;
    ui.save.textContent = '✓ Đã lưu';
    const item = S.boards.find((x) => x.id === b.id);
    if (item) item.name = b.name;
  } catch (err) {
    ui.save.textContent = '⚠️ Chưa lưu được';
    ctx.toast(err.message, true);
  }
}

function flushSave() {
  if (S.saveTimer) save();
}

async function loadBoards(preferId) {
  S.boards = (await ctx.api('GET', '/api/board')).boards;
  if (!S.boards.length) {
    const b = await ctx.api('PUT', '/api/board', { name: 'Phương án 1', data: { flags: [], arrows: [], our: 'blue', source: 'demo' } });
    S.boards = [b];
  }
  const id = [preferId, S.board?.id, S.boards[0]?.id].find((x) => x && S.boards.some((b) => b.id === x));
  renderBoardSelect(id);
  await openBoard(id);
}

async function openBoard(id) {
  flushSave();
  S.board = await ctx.api('GET', `/api/board?id=${encodeURIComponent(id)}`);
  S.selected = null;
  resetHistory();
  ui.name.value = S.board.name;
  ui.boardSel.value = S.board.id;
  ui.save.textContent = '';
  renderSourceSelect();
  await loadTeams();
  syncFlags(); syncArrows(); renderDetail();
  ui.root.querySelectorAll('[data-our]').forEach((b) => b.classList.toggle('on', b.dataset.our === S.board.data.our));
}

function renderBoardSelect(id) {
  const { h } = ctx;
  ui.boardSel.replaceChildren(...S.boards.map((b) => h('option', { value: b.id }, b.name)));
  if (id) ui.boardSel.value = id;
}

// ---------------------------------------------------------------- nguồn đội hình + danh sách team
function renderSourceSelect() {
  const { h } = ctx;
  const opts = [h('option', { value: 'demo' }, '⭐ Đội hình chính thức')];
  for (const s of ctx.sessions()) opts.push(h('option', { value: s.id }, `${s.status === 'open' ? '🟢' : '⚪'} ${s.title} (#${s.id})`));
  ui.source.replaceChildren(...opts);
  const want = S.board.data.source || 'demo';
  ui.source.value = [...ui.source.options].some((o) => o.value === want) ? want : 'demo';
}

async function loadTeams() {
  const src = ui.source.value || 'demo';
  let view;
  try {
    view = await ctx.api('GET', src === 'demo' ? '/api/demo' : `/api/session?id=${encodeURIComponent(src)}`);
  } catch (err) {
    ctx.toast(err.message, true);
    view = { teams: [], attendees: [] };
  }
  const people = new Map(view.attendees.map((a) => [a.userId, a]));
  S.teams = view.teams.map((t) => ({
    ...t,
    members: t.slots.map((s) => people.get(s.userId)).filter(Boolean),
  }));
  S.sessionId = src === 'demo' ? null : src;
  ui.root.querySelector('#sbPost').disabled = !S.sessionId;
  renderTeams();
}

const groupName = (g) => ctx.meta.groups[g]?.name || `Đoàn ${g + 1}`;
const groupShort = (g) => `Đ${g + 1}`;
const teamTitle = (t) => `${groupShort(t.group)} · ${t.name}`;
const teamSub = (t) => [t.lane, t.role, `${t.members.length} người`].filter(Boolean).join(' · ');

function renderTeams() {
  const { h } = ctx;
  const our = S.board?.data.our || 'blue';
  const placed = new Set((S.board?.data.flags || []).map((f) => f.teamId).filter(Boolean));
  const groups = new Map();
  for (const t of S.teams) {
    if (!groups.has(t.group)) groups.set(t.group, []);
    groups.get(t.group).push(t);
  }
  const blocks = [];
  for (const [g, list] of groups) {
    blocks.push(h('div', { class: 'sb-group' }, groupName(g)));
    for (const t of list) {
      const holdKey = `${our}:${t.id}`;
      const chip = h('div', {
        class: `sb-team ${placed.has(t.id) ? 'placed' : ''} ${S.holding && `${S.holding.side}:${S.holding.teamId}` === holdKey ? 'on' : ''}`,
        draggable: 'true',
        style: `--side:${COLOR[our].css}`,
        title: t.members.length ? t.members.map((m) => m.nickname).join(', ') : 'Chưa có ai trong team',
        dataset: { hold: holdKey },
        ondragstart: (e) => {
          e.dataTransfer.setData('application/x-saban', JSON.stringify({ side: our, teamId: t.id }));
          e.dataTransfer.effectAllowed = 'copy';
        },
        onclick: () => {
          const existing = S.board.data.flags.find((f) => f.teamId === t.id);
          if (existing) { select({ kind: 'flag', id: existing.id }); return; }
          setHolding(S.holding?.teamId === t.id ? null : { side: our, teamId: t.id });
        },
      },
      h('span', { class: 'sb-flag' }),
      h('span', { class: 'sb-tname' }, t.name),
      h('span', { class: 'sb-tmeta' }, [t.lane, t.role].filter(Boolean).join(' · ') || ''),
      h('span', { class: 'sb-tcount' }, placed.has(t.id) ? '✓' : t.members.length));
      blocks.push(chip);
    }
  }
  if (!blocks.length) blocks.push(h('p', { class: 'muted small-text' }, 'Nguồn này chưa có team nào.'));
  ui.teams.replaceChildren(...blocks);
}

// ---------------------------------------------------------------- ô chi tiết của cờ / mũi tên đang chọn
function renderDetail() {
  const { h } = ctx;
  const sel = S.selected;
  ui.detail.classList.toggle('hidden', !sel || !S.board);
  if (!sel || !S.board) { ui.detail.replaceChildren(); return; }
  const closeBtn = h('button', { class: 'icon sb-close', title: 'Bỏ chọn (Esc)', onclick: () => select(null) }, '✕');
  if (sel.kind === 'arrow') {
    const a = S.board.data.arrows.find((x) => x.id === sel.id);
    if (!a) return select(null);
    ui.detail.replaceChildren(
      h('div', { class: 'sb-dhead' }, `➜ Mũi tên ${COLOR[a.side].name.toLowerCase()}`, closeBtn),
      h('button', { class: 'danger', onclick: removeSelected }, '🗑 Xóa mũi tên'),
    );
    return;
  }
  const f = S.board.data.flags.find((x) => x.id === sel.id);
  if (!f) return select(null);
  const team = f.teamId ? S.teams.find((t) => t.id === f.teamId) : null;
  const label = h('input', {
    name: 'label', value: f.label, maxlength: '30',
    placeholder: team ? teamTitle(team) : 'Tên cờ (VD: Địch đi rừng)',
    oninput: (e) => { f.label = e.target.value; setFlagLabel(flagObjs.get(f.id), f); changed(`label:${f.id}`); },
  });
  const sideBtns = ['blue', 'red'].map((sd) => h('button', {
    class: `sb-side ${f.side === sd ? 'on' : ''}`, style: `--side:${COLOR[sd].css}`,
    onclick: () => { f.side = sd; syncFlags(); renderDetail(); changed(); },
  }, `🚩 ${COLOR[sd].name}`));
  const teamSel = h('select', {
    onchange: (e) => {
      const v = e.target.value || null;
      const other = v && S.board.data.flags.find((x) => x.teamId === v && x.id !== f.id);
      if (other) other.teamId = null;
      f.teamId = v;
      syncFlags(); renderDetail(); renderTeams(); changed();
    },
  }, h('option', { value: '' }, '— Không gắn team —'), ...S.teams.map((t) => h('option', { value: t.id }, teamTitle(t))));
  teamSel.value = f.teamId || '';
  const members = team
    ? h('ul', { class: 'sb-members' }, team.members.length
      ? team.members.map((m) => h('li', {}, h('i', { style: `background:${ctx.mpColor(m.monPhai)}` }), m.nickname, h('span', { class: 'muted' }, ctx.mpName(m.monPhai))))
      : h('li', { class: 'muted' }, 'Team chưa có ai'))
    : null;
  ui.detail.replaceChildren(
    h('div', { class: 'sb-dhead' }, team ? teamTitle(team) : 'Lá cờ', closeBtn),
    h('label', { class: 'sb-field' }, 'Tên hiển thị', label),
    h('div', { class: 'sb-field' }, 'Màu', h('div', { class: 'sb-row' }, sideBtns)),
    h('label', { class: 'sb-field' }, 'Gắn với team', teamSel),
    members,
    h('button', { class: 'danger', onclick: removeSelected }, '🗑 Gỡ cờ'),
  );
}

// ---------------------------------------------------------------- nút bấm
function bindUi() {
  const $r = (s) => ui.root.querySelector(s);
  ui.boardSel.addEventListener('change', () => openBoard(ui.boardSel.value));
  ui.name.addEventListener('input', () => {
    S.board.name = ui.name.value;
    const opt = ui.boardSel.selectedOptions[0];
    if (opt) opt.textContent = ui.name.value || 'Phương án';
    changed();
  });
  ui.source.addEventListener('change', async () => {
    S.board.data.source = ui.source.value;
    await loadTeams();
    syncFlags(); renderDetail();
    changed();
  });
  $r('#sbNew').addEventListener('click', async () => {
    flushSave();
    const b = await ctx.api('PUT', '/api/board', {
      name: `Phương án ${S.boards.length + 1}`,
      data: { flags: [], arrows: [], our: S.board?.data.our || 'blue', source: S.board?.data.source || 'demo' },
    });
    S.boards.unshift(b);
    renderBoardSelect(b.id);
    await openBoard(b.id);
    ui.name.select();
  });
  $r('#sbCopy').addEventListener('click', async () => {
    flushSave();
    const b = await ctx.api('PUT', '/api/board', { name: `${S.board.name} (bản sao)`, data: S.board.data });
    S.boards.unshift(b);
    renderBoardSelect(b.id);
    await openBoard(b.id);
    ctx.toast('Đã nhân bản phương án');
  });
  $r('#sbDelete').addEventListener('click', async () => {
    if (!confirm(`Xóa phương án "${S.board.name}"?`)) return;
    clearTimeout(S.saveTimer); S.saveTimer = null;
    await ctx.api('DELETE', `/api/board?id=${encodeURIComponent(S.board.id)}`);
    S.board = null;
    await loadBoards();
  });
  $r('#sbClear').addEventListener('click', () => {
    if (!confirm('Gỡ hết cờ và mũi tên trên bản đồ?')) return;
    S.board.data.flags = []; S.board.data.arrows = [];
    select(null); syncFlags(); syncArrows(); renderTeams(); changed();
  });
  ui.root.querySelectorAll('[data-our]').forEach((b) => b.addEventListener('click', () => {
    S.board.data.our = b.dataset.our;
    ui.root.querySelectorAll('[data-our]').forEach((x) => x.classList.toggle('on', x === b));
    // đổi màu luôn cờ của các team mình
    for (const f of S.board.data.flags) if (f.teamId) f.side = b.dataset.our;
    syncFlags(); renderTeams(); renderDetail(); changed();
  }));
  ui.root.querySelectorAll('[data-free]').forEach((b) => {
    const side = b.dataset.free;
    b.addEventListener('dragstart', (e) => e.dataTransfer.setData('application/x-saban', JSON.stringify({ side })));
    b.addEventListener('click', () => setHolding(S.holding && !S.holding.teamId && S.holding.side === side ? null : { side, teamId: null }));
  });
  ui.root.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => { setHolding(null); setTool(b.dataset.tool); }));
  $r('#sbView3d').addEventListener('click', () => setView('3d'));
  $r('#sbViewTop').addEventListener('click', () => setView('top'));
  $r('#sbPlaces').addEventListener('change', (e) => { labelLayer.visible = e.target.checked; });
  $r('#sbDownload').addEventListener('click', async () => {
    const blob = await snapshot();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sa-ban-${(S.board.name || 'phuong-an').replace(/[^\p{L}\p{N}]+/gu, '-')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $r('#sbPost').addEventListener('click', async (e) => {
    if (!S.sessionId) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const blob = await snapshot();
      const res = await fetch(`/api/session?id=${encodeURIComponent(S.sessionId)}&action=post-image&kind=board&name=${encodeURIComponent(S.board.name)}`, {
        method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || res.statusText);
      ctx.toast('Đã gửi sa bàn lên Discord');
    } catch (err) { ctx.toast(err.message, true); } finally { btn.disabled = false; }
  });
  document.addEventListener('keydown', (e) => { if (S.running && e.key === 'Escape') { setHolding(null); setTool('move'); } });
  $r('#sbUndo').addEventListener('click', () => stepHistory(true));
  $r('#sbRedo').addEventListener('click', () => stepHistory(false));
  // Ctrl+Z hoàn tác · Ctrl+Y / Ctrl+Shift+Z làm lại (đang gõ trong ô chữ thì để trình duyệt tự xử lý)
  document.addEventListener('keydown', (e) => {
    if (!S.running || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); stepHistory(true); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); stepHistory(false); }
  });
  setTool('move');
}

// Ảnh chụp sa bàn (bỏ viền chọn cho sạch)
async function snapshot() {
  const sel = S.selected;
  select(null);
  renderer.render(scene, camera);
  const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/png'));
  if (sel) select(sel);
  return blob;
}

// để kiểm thử / gỡ lỗi trong console
export const _debug = { S, setView, frame: () => frame() };
