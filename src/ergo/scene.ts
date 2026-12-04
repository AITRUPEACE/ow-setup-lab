// Three.js view of the seated player and their station. Solid and X-ray
// modes come from solid.ts; the wire mode below is built from line geometry
// (lofted "ring and rail" tubes, box edges with a faint fill).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildSolid, skeleton } from './solid';
import { type Layout, type Vec3, add, sub, norm, scale, len } from './model';

const COL = {
  body: 0x5fe3ff,
  joint: 0xff9c1a,
  furniture: 0x7d8da3,
  fill: 0x8aa0bb,
  accent: 0xff9c1a,
  screen: 0x5fe3ff,
  dim: 0xd6e2f0,
  grid: 0x23303f,
};

type V = THREE.Vector3;
const V3 = (p: Vec3) => new THREE.Vector3(p.x, p.y, p.z);

export type ViewName = 'iso' | 'side' | 'behind' | 'top';
export type RenderMode = 'solid' | 'xray' | 'wire';

// which dimension callouts each camera shows (keeps labels from piling up)
const VIEW_DIMS: Record<ViewName, string[]> = {
  iso: ['seat', 'desk', 'mon', 'hands', 'scr'],
  side: ['seat', 'desk', 'eye', 'mon', 'scr'],
  behind: ['seat', 'desk', 'eye', 'hands', 'scr'],
  top: ['kb', 'mouse', 'hands', 'mon'],
};

export class StationScene {
  private renderer: THREE.WebGLRenderer;
  private labels: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private root = new THREE.Group();
  private dims = new THREE.Group();
  private ro: ResizeObserver;
  private running = true;
  private fmt: (cm: number) => string = (x) => `${x.toFixed(1)} cm`;
  private tween: { from: V; to: V; tFrom: V; tTo: V; t: number } | null = null;
  private view: ViewName = 'iso';
  private mode: RenderMode = 'solid';
  private last: Layout | null = null;
  private floor: THREE.Mesh;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'dim-layer';
    host.appendChild(this.labels.domElement);

    this.camera = new THREE.PerspectiveCamera(38, 1, 1, 2000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 80;
    this.controls.maxDistance = 600;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.addEventListener('start', () => (this.tween = null));

    const grid = new THREE.GridHelper(400, 40, COL.grid, COL.grid);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.7;
    grid.position.set(0, 0.05, 40);

    // lighting: soft sky fill, a shadow-casting key light, a cool rim from behind,
    // and a faint room reflection so metal and plastic read as materials
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    this.scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x241a12, 1.1));
    const key = new THREE.DirectionalLight(0xfff1e0, 2.4);
    key.position.set(-160, 300, -90);
    key.target.position.set(0, 60, 40);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -170; key.shadow.camera.right = 170;
    key.shadow.camera.top = 170; key.shadow.camera.bottom = -170;
    key.shadow.camera.near = 50; key.shadow.camera.far = 700;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.6;
    key.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(0x7fd8ff, 1.1);
    rim.position.set(180, 160, 260);
    this.scene.add(key, key.target, rim);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: 0x111820, roughness: 0.95 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.z = 40;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);
    // The model uses x = player's right with z forward, which is left-handed.
    // Mirroring x puts the mouse hand on the correct side in three's right-handed world.
    this.root.scale.x = -1;
    this.dims.scale.x = -1;
    this.scene.add(grid, this.root, this.dims);
    this.setView('iso', true);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.step();
    };
    loop();
  }

  setFormatter(f: (cm: number) => string) { this.fmt = f; }
  setMode(m: RenderMode) { this.mode = m; if (this.last) this.update(this.last); }
  setDimsVisible(on: boolean) { this.dims.visible = on; this.labels.domElement.style.display = on ? '' : 'none'; }

  setView(view: ViewName, instant = false) {
    const target = new THREE.Vector3(0, 82, 28);
    const pos = {
      iso: new THREE.Vector3(-215, 170, -150),
      side: new THREE.Vector3(-330, 95, 28),
      behind: new THREE.Vector3(0, 215, -195),
      top: new THREE.Vector3(0, 360, 39),
    }[view];
    if (view === 'top') target.set(0, 60, 40);
    if (view === 'behind') target.set(0, 72, 40);
    this.view = view;
    this.applyDimFilter();
    if (instant) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
      return;
    }
    this.tween = { from: this.camera.position.clone(), to: pos, tFrom: this.controls.target.clone(), tTo: target, t: 0 };
  }

  private applyDimFilter() {
    const show = VIEW_DIMS[this.view];
    for (const c of this.dims.children) c.visible = show.includes(c.name);
  }

  dispose() { this.running = false; this.ro.disconnect(); this.renderer.dispose(); }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private step() {
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + 0.045);
      const e = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - (-2 * tw.t + 2) ** 2 / 2;
      this.camera.position.lerpVectors(tw.from, tw.to, e);
      this.controls.target.lerpVectors(tw.tFrom, tw.tTo, e);
      if (tw.t >= 1) this.tween = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }

  // ------------------------------------------------------------------
  update(L: Layout) {
    clear(this.root);
    clear(this.dims);
    const body = new LineBuilder();
    const furn = new LineBuilder();
    const accent = new LineBuilder();
    this.last = L;
    if (this.mode === 'wire') {
      buildBody(body, L);
      buildFurniture(furn, accent, this.root, L);
      this.root.add(body.mesh(COL.body, 0.85), furn.mesh(COL.furniture, 0.9), accent.mesh(COL.accent, 1));
      this.root.add(joints(L));
    } else {
      this.root.add(buildSolid(L, this.mode === 'xray'));
      if (this.mode === 'xray') this.root.add(skeleton(L));
    }
    this.buildDims(L);
    this.applyDimFilter();
  }

  private buildDims(L: Layout) {
    const r = L.results;
    const f = this.fmt;
    const sideX = L.seatWidth / 2 + 14;
    const deskEdge = L.deskEdgeZ;
    // seat height (at seat front, right side)
    this.dim(v3(sideX, 0, L.seatFrontZ - 6), v3(sideX, L.seatH, L.seatFrontZ - 6), `Seat ${f(r.seatHeight)}`, 'seat', false, 0.35);
    // desk height at desk edge, further right
    const dx = L.kb.wasd.x - 24;
    this.dim(v3(dx, 0, deskEdge), v3(dx, L.deskH, deskEdge), `Desk ${f(r.deskHeight)}`, 'desk', false, 0.7);
    // eye height
    this.dim(v3(-34, 0, L.eye.z - 10), v3(-34, L.eye.y, L.eye.z - 10), `Eyes ${f(r.eyeHeight)}`, 'eye', false, 0.88);
    // eye to screen
    const c = L.screen.center;
    this.dim(L.eye, c, `${f(r.monitorDistance)} to screen`, 'mon', true);
    // keyboard front edge from desk edge (at WASD x)
    const y = L.deskH + 0.3;
    const kbFront = deskEdge + r.kbFromEdge;
    this.dim(v3(L.kb.wasd.x, y, deskEdge), v3(L.kb.wasd.x, y, kbFront), `KB ${f(r.kbFromEdge)}`, 'kb');
    // mouse from desk edge
    this.dim(v3(L.mouse.x + 9, y, deskEdge), v3(L.mouse.x + 9, y, L.mouse.z), `Mouse ${f(r.mouseFromEdge)}`, 'mouse');
    // hand separation
    const hy = L.deskH + 14;
    this.dim(v3(L.kb.wasd.x, hy, L.mouse.z + 10), v3(L.mouse.x, hy, L.mouse.z + 10), `Hands ${f(r.handSeparation)}`, 'hands');
    // screen bottom above desk
    const bz = c.z + 6;
    const bottomY = L.deskH + r.screenBottomAboveDesk;
    if (r.screenBottomAboveDesk > 2) this.dim(v3(L.screen.w / 2 + 6, L.deskH, bz), v3(L.screen.w / 2 + 6, bottomY, bz), `Screen ${f(r.screenBottomAboveDesk)} up`, 'scr');
  }

  private dim(a: Vec3, b: Vec3, text: string, kind: string, dashed = false, at = 0.5) {
    const grp = new THREE.Group();
    grp.name = kind;
    this.dims.add(grp);
    const pts = [V3(a), V3(b)];
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const m = dashed
      ? new THREE.LineDashedMaterial({ color: COL.accent, dashSize: 3, gapSize: 2.2, transparent: true, opacity: 0.95 })
      : new THREE.LineBasicMaterial({ color: COL.dim, transparent: true, opacity: 0.75 });
    const line = new THREE.Line(g, m);
    if (dashed) line.computeLineDistances();
    grp.add(line);
    if (!dashed) {
      // end caps perpendicular-ish to the line
      const d = norm(sub(b, a));
      const cap = Math.abs(d.y) > 0.9 ? v3(2.5, 0, 0) : v3(0, 2.5, 0);
      const caps = new LineBuilder();
      caps.seg(sub(a, cap), add(a, cap));
      caps.seg(sub(b, cap), add(b, cap));
      grp.add(caps.mesh(COL.dim, 0.75));
    }
    const el = document.createElement('div');
    el.className = `dim dim-${kind}`;
    el.textContent = text;
    const lab = new CSS2DObject(el);
    lab.position.copy(V3(a)).lerp(V3(b), at);
    grp.add(lab);
  }
}

// ---------------------------------------------------------------------
function v3(x: number, y: number, z: number): Vec3 { return { x, y, z }; }

function clear(g: THREE.Object3D) {
  for (const c of [...g.children]) {
    g.remove(c);
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.();
      if (o instanceof CSS2DObject) o.element.remove();
    });
  }
}

class LineBuilder {
  pos: number[] = [];
  seg(a: Vec3, b: Vec3) { this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z); }
  poly(pts: Vec3[], closed = false) {
    for (let i = 0; i < pts.length - 1; i++) this.seg(pts[i], pts[i + 1]);
    if (closed && pts.length > 2) this.seg(pts[pts.length - 1], pts[0]);
  }
  mesh(color: number, opacity: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
  }
}

function cross(a: Vec3, b: Vec3): Vec3 { return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }

/** Frame for a segment: returns two unit axes perpendicular to dir, u near `hint`. */
function frame(dir: Vec3, hint: Vec3) {
  let u = sub(hint, scale(dir, hint.x * dir.x + hint.y * dir.y + hint.z * dir.z));
  if (len(u) < 1e-3) u = Math.abs(dir.y) < 0.9 ? cross(dir, v3(0, 1, 0)) : cross(dir, v3(1, 0, 0));
  u = norm(u);
  const w = norm(cross(dir, u));
  return { u, w };
}

interface Ring { c: Vec3; ru: number; rw: number }

/** Lofted wire tube through rings sharing one frame. */
function loft(lb: LineBuilder, rings: Ring[], dir: Vec3, hint: Vec3, rails = 10) {
  const { u, w } = frame(dir, hint);
  const ringPts = rings.map((r) => {
    const pts: Vec3[] = [];
    for (let k = 0; k < rails; k++) {
      const a = (k / rails) * Math.PI * 2;
      pts.push(add(r.c, add(scale(u, Math.cos(a) * r.ru), scale(w, Math.sin(a) * r.rw))));
    }
    return pts;
  });
  for (const pts of ringPts) lb.poly(pts, true);
  for (let k = 0; k < rails; k++) for (let i = 0; i < ringPts.length - 1; i++) lb.seg(ringPts[i][k], ringPts[i + 1][k]);
}

/** Limb between two joints with a muscle bulge profile. */
function limb(lb: LineBuilder, a: Vec3, b: Vec3, r0: number, r1: number, bulge: number, hint: Vec3, flat = 1, n = 7) {
  const d = sub(b, a);
  const dir = norm(d);
  const rings: Ring[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const r = r0 + (r1 - r0) * t + bulge * Math.sin(Math.PI * Math.min(1, t * 1.25));
    rings.push({ c: add(a, scale(d, t)), ru: r, rw: r * flat });
  }
  loft(lb, rings, dir, hint, 10);
}

function ellipsoid(lb: LineBuilder, c: Vec3, rx: number, ry: number, rz: number, lat = 7, lon = 12) {
  for (let i = 1; i < lat; i++) {
    const phi = (i / lat) * Math.PI;
    const pts: Vec3[] = [];
    for (let k = 0; k < lon; k++) {
      const th = (k / lon) * Math.PI * 2;
      pts.push(v3(c.x + rx * Math.sin(phi) * Math.cos(th), c.y + ry * Math.cos(phi), c.z + rz * Math.sin(phi) * Math.sin(th)));
    }
    lb.poly(pts, true);
  }
  for (let k = 0; k < lon; k++) {
    const th = (k / lon) * Math.PI * 2;
    const pts: Vec3[] = [];
    for (let i = 0; i <= lat; i++) {
      const phi = (i / lat) * Math.PI;
      pts.push(v3(c.x + rx * Math.sin(phi) * Math.cos(th), c.y + ry * Math.cos(phi), c.z + rz * Math.sin(phi) * Math.sin(th)));
    }
    lb.poly(pts);
  }
}

function buildBody(lb: LineBuilder, L: Layout) {
  const b = L.body;
  const H = b.H;
  const s = b.soft;
  const up = v3(0, 1, 0);
  const fwd = v3(0, 0, 1);

  // torso loft from pelvis to shoulders
  const spine = sub(L.shoulder, L.hip);
  const sdir = norm(spine);
  const sections: [number, number, number, number][] = [
    // t, half width, half depth, forward offset
    [-0.08, b.hipBreadth * 0.42, 0.075 * H * s, -0.012 * H],
    [0.08, b.hipBreadth * 0.5, 0.076 * H * s, -0.004 * H],
    [0.3, 0.085 * H * s, 0.07 * H * s ** 1.4, 0.008 * H * s],
    [0.55, 0.09 * H * s, 0.07 * H * s ** 1.2, 0.012 * H],
    [0.8, 0.1 * H * s ** 0.6, 0.066 * H * s, 0.012 * H],
    [0.97, b.shoulderHalf + 0.012 * H, 0.052 * H * s, 0.004 * H],
  ];
  const rings: Ring[] = sections.map(([t, hw, hd, f]) => ({ c: add(add(L.hip, scale(spine, t)), scale(fwd, f)), ru: hw, rw: hd }));
  loft(lb, rings, sdir, v3(1, 0, 0), 14);

  // neck + head
  const headC = add(L.eye, v3(0, 0.012 * H, -0.045 * H));
  const neckTop = add(headC, v3(0, -0.07 * H, -0.01 * H));
  limb(lb, add(L.shoulder, v3(0, 0.01 * H, 0.012 * H)), neckTop, 0.032 * H * s ** 0.5, 0.028 * H, 0, v3(1, 0, 0), 1, 3);
  ellipsoid(lb, headC, 0.044 * H, 0.062 * H, 0.054 * H);
  // eyes marker (small cross)
  for (const ex of [-0.018 * H, 0.018 * H]) {
    const e = v3(ex, L.eye.y, L.eye.z);
    lb.seg(add(e, v3(-0.6, 0, 0)), add(e, v3(0.6, 0, 0)));
  }

  // legs
  for (const side of [-1, 1]) {
    const hipJ = side < 0 ? L.hipL : L.hipR;
    const knee = side < 0 ? L.kneeL : L.kneeR;
    const ankle = side < 0 ? L.ankleL : L.ankleR;
    limb(lb, hipJ, knee, 0.04 * H * s, 0.028 * H * s ** 0.5, 0.007 * H * s, up, 1, 8);
    limb(lb, knee, ankle, 0.026 * H * s ** 0.5, 0.015 * H, 0.009 * H * s ** 0.5, fwd, 1, 7);
    // foot
    const heel = add(ankle, v3(0, -b.footH * 0.7, -0.035 * H));
    const toe = add(heel, v3(side * 1.2, -b.footH * 0.2, b.footLen));
    limb(lb, heel, toe, 0.022 * H, 0.016 * H, 0.006 * H, up, 0.55, 5);
  }

  // arms
  for (const side of [-1, 1]) {
    const sh = side < 0 ? L.shoulderL : L.shoulderR;
    const el = side < 0 ? L.elbowL : L.elbowR;
    const wr = side < 0 ? L.wristL : L.wristR;
    const r = 0.022 * H * s ** 0.8;
    limb(lb, sh, el, r * 1.05, b.forearmR * 0.9, 0.008 * H * s, fwd, 1, 7);
    limb(lb, el, wr, b.forearmR, 0.012 * H, 0.007 * H * s ** 0.5, up, 0.85, 7);
    // hand: palm toward target, fingers draped down
    const target = side < 0 ? L.kb.wasd : L.mouse;
    const flatDir = norm(v3(target.x - wr.x, 0, target.z - wr.z + 0.001));
    const palmEnd = add(wr, add(scale(flatDir, b.hand * 0.55), v3(0, side < 0 ? 0.3 : 1.2, 0)));
    limb(lb, wr, palmEnd, 0.022 * H, 0.025 * H, 0, up, 0.35, 3);
    const tip = add(palmEnd, add(scale(flatDir, b.hand * 0.42), v3(0, side < 0 ? -2.2 : -1.6, 0)));
    limb(lb, palmEnd, tip, 0.022 * H, 0.012 * H, 0.002 * H, up, 0.3, 3);
  }
}

function joints(L: Layout) {
  const pts = [L.hipL, L.hipR, L.kneeL, L.kneeR, L.ankleL, L.ankleR, L.shoulderL, L.shoulderR, L.elbowL, L.elbowR, L.wristL, L.wristR, L.eye];
  const g = new THREE.BufferGeometry().setFromPoints(pts.map(V3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: COL.joint, size: 5, sizeAttenuation: false }));
}

function box(group: THREE.Object3D, size: [number, number, number], pos: Vec3, rot: [number, number, number] = [0, 0, 0], color = COL.furniture, fill = 0.05) {
  const g = new THREE.BoxGeometry(...size);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  const o = new THREE.Group();
  o.add(edges);
  if (fill > 0) {
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: COL.fill, transparent: true, opacity: fill, depthWrite: false, side: THREE.DoubleSide }));
    o.add(m);
  }
  o.position.set(pos.x, pos.y, pos.z);
  o.rotation.set(...rot);
  group.add(o);
  return o;
}

function buildFurniture(lb: LineBuilder, acc: LineBuilder, group: THREE.Object3D, L: Layout) {
  const seatT = 7;
  const seatBack = L.seatFrontZ - L.seatDepth;
  const seatMidZ = (seatBack + L.seatFrontZ) / 2;
  // seat cushion
  box(group, [L.seatWidth, seatT, L.seatDepth], v3(0, L.seatH - seatT / 2, seatMidZ));
  // backrest, reclined about its bottom
  const recline = ((L.backrestAngle - 90) * Math.PI) / 180; // matches the torso lean for upright/reclined
  const backH = Math.max(62, L.shoulder.y - L.seatH + 18);
  const back = new THREE.Group();
  back.position.set(0, L.seatH + 2, seatBack - 3);
  back.rotation.x = -recline;
  group.add(back);
  box(back, [L.seatWidth - 2, backH, 6], v3(0, backH / 2, 0));
  // lumbar pad (accent)
  box(back, [L.seatWidth * 0.6, 9, 3], v3(0, L.lumbarAboveSeat, 4.5), [0, 0, 0], COL.accent, 0.08);
  // gas lift + base
  const baseY = 9;
  lb.seg(v3(0, baseY, seatMidZ), v3(0, L.seatH - seatT, seatMidZ));
  lb.seg(v3(1.5, baseY, seatMidZ), v3(1.5, L.seatH - seatT, seatMidZ));
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + Math.PI / 2;
    const end = v3(Math.cos(a) * 32, 5, seatMidZ + Math.sin(a) * 32);
    lb.seg(v3(0, baseY, seatMidZ), end);
    lb.seg(end, v3(end.x, 0, end.z));
  }
  // armrests
  for (const sx of [-1, 1]) {
    const x = sx * (L.seatWidth / 2 + 3);
    box(group, [6, 2.5, 26], v3(x, L.armrestH - 1.25, seatMidZ + 4));
    lb.seg(v3(x, L.seatH - seatT, seatMidZ + 2), v3(x, L.armrestH - 2.5, seatMidZ + 2));
  }

  // footrest
  if (L.footrest > 0.5) box(group, [46, L.footrest, 34], v3(0, L.footrest / 2, (L.ankleL.z + 4)), [0, 0, 0], COL.accent, 0.08);

  // desk
  const deskT = 2.5;
  const depth = Math.max(L.results.deskDepthMin + 4, 70);
  const width = Math.max(L.results.deskWidthMin + 20, 140);
  const deskCX = (L.kb.wasd.x + L.mouse.x) / 2;
  const deskCZ = L.deskEdgeZ + depth / 2;
  box(group, [width, deskT, depth], v3(deskCX, L.deskH - deskT / 2, deskCZ), [0, 0, 0], COL.furniture, 0.07);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = deskCX + sx * (width / 2 - 5), z = deskCZ + sz * (depth / 2 - 5);
    lb.seg(v3(x, 0, z), v3(x, L.deskH - deskT, z));
  }
  // desk front edge highlight
  acc.seg(v3(deskCX - width / 2, L.deskH, L.deskEdgeZ), v3(deskCX + width / 2, L.deskH, L.deskEdgeZ));

  // mousepad
  box(group, [L.pad.w, 0.4, L.pad.d], v3(L.pad.center.x, L.deskH + 0.2, L.pad.center.z), [0, 0, 0], COL.furniture, 0.1);
  // mouse
  box(group, [6.4, 3.8, 12], v3(L.mouse.x, L.deskH + 0.4 + 1.9, L.mouse.z), [0, 0, 0], COL.accent, 0.12);
  // swipe zone (180° turn) as dashed outline on pad
  const sy = L.deskH + 0.6;
  const x0 = L.mouse.x - L.swipeNeed, x1 = L.mouse.x;
  const z0 = L.mouse.z - 6.5, z1 = L.mouse.z + 6.5;
  for (let x = x0; x < x1; x += 3) {
    acc.seg(v3(x, sy, z0), v3(Math.min(x + 1.5, x1), sy, z0));
    acc.seg(v3(x, sy, z1), v3(Math.min(x + 1.5, x1), sy, z1));
  }
  acc.seg(v3(x0, sy, z0), v3(x0, sy, z1));

  // keyboard (rotated about Y around WASD; three's rotation.y is CCW seen from above with -z forward,
  // our +angle moves the right side toward +z, which is a negative rotation around Y)
  const kb = L.kb;
  const kbG = new THREE.Group();
  kbG.position.set(kb.wasd.x, L.deskH, kb.wasd.z);
  kbG.rotation.y = -(kb.angle * Math.PI) / 180;
  group.add(kbG);
  const cx = kb.w / 2 - kb.wasdLocal.x, cz = kb.d / 2 - kb.wasdLocal.z;
  box(kbG, [kb.w, 3, kb.d], v3(cx, 1.5, cz), [0, 0, 0], COL.furniture, 0.1);
  // key rows
  const rows = Math.round(kb.d / 2.1);
  const kl = new LineBuilder();
  for (let r = 1; r < rows; r++) {
    const z = -kb.wasdLocal.z + (r / rows) * kb.d;
    kl.seg(v3(-kb.wasdLocal.x + 0.8, 3.05, z), v3(kb.w - kb.wasdLocal.x - 0.8, 3.05, z));
  }
  kbG.add(kl.mesh(COL.furniture, 0.45));
  // WASD keys
  const wl = new LineBuilder();
  const k = 1.75;
  const keys: [number, number][] = [[0, 1], [-1, 0], [0, 0], [1, 0]];
  for (const [kx, kz] of keys) {
    const x = kx * 1.9 + (kz ? 0 : 0), z = kz * 1.9;
    wl.poly([v3(x - k / 2, 3.1, z - k / 2), v3(x + k / 2, 3.1, z - k / 2), v3(x + k / 2, 3.1, z + k / 2), v3(x - k / 2, 3.1, z + k / 2)], true);
  }
  kbG.add(wl.mesh(COL.accent, 1));

  // monitor
  const s = L.screen;
  const tilt = (s.tilt * Math.PI) / 180;
  const mon = new THREE.Group();
  mon.position.set(s.center.x, s.center.y, s.center.z);
  mon.rotation.x = tilt; // +x rotation moves the top edge toward +z (leans back)
  group.add(mon);
  box(mon, [s.w + 2, s.h + 2, 2.5], v3(0, 0, 1.25), [0, 0, 0], COL.furniture, 0.05);
  // screen surface grid
  const sl = new LineBuilder();
  const nx = 8, ny = 5;
  for (let i = 0; i <= nx; i++) { const x = -s.w / 2 + (i / nx) * s.w; sl.seg(v3(x, -s.h / 2, -0.05), v3(x, s.h / 2, -0.05)); }
  for (let j = 0; j <= ny; j++) { const y = -s.h / 2 + (j / ny) * s.h; sl.seg(v3(-s.w / 2, y, -0.05), v3(s.w / 2, y, -0.05)); }
  mon.add(sl.mesh(COL.screen, 0.35));
  // crosshair
  const ch = new LineBuilder();
  ch.seg(v3(-2.4, 0, -0.1), v3(2.4, 0, -0.1));
  ch.seg(v3(0, -2.4, -0.1), v3(0, 2.4, -0.1));
  mon.add(ch.mesh(COL.accent, 1));
  // stand: neck from panel back to desk, base plate
  const backZ = s.center.z + 6;
  lb.seg(v3(-2, L.deskH, backZ), v3(-2, s.center.y, backZ));
  lb.seg(v3(2, L.deskH, backZ), v3(2, s.center.y, backZ));
  box(group, [26, 1.2, 20], v3(0, L.deskH + 0.6, backZ - 2), [0, 0, 0], COL.furniture, 0.05);

  // eye level line to screen plane
  for (let z = L.eye.z; z < s.center.z; z += 4) acc.seg(v3(0, L.eye.y, z), v3(0, L.eye.y, Math.min(z + 2, s.center.z)));
}

export { COL };
