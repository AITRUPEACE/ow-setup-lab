// Shaded, solid version of the station: a clothed mannequin built from
// lofted surfaces plus modelled furniture and peripherals.
// Coordinates follow model.ts (cm; x = player's right, y up, z forward).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { type Layout, type Vec3, add, sub, norm, scale, len } from './model';

const T = (p: Vec3) => new THREE.Vector3(p.x, p.y, p.z);
const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const cross = (a: Vec3, b: Vec3): Vec3 => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

export const PALETTE = {
  skin: 0xc8977a,
  shirt: 0xdfe5ec,
  pants: 0x33425a,
  shoe: 0xe9e9e9,
  sole: 0x2a2a2a,
  hair: 0x2a1f19,
  headset: 0x17191d,
  accent: 0xe8862a,
  fabric: 0x22262d,
  chairTrim: 0xe8862a,
  metal: 0x9aa3ad,
  black: 0x121417,
  wood: 0x7d5c40,
  kbCase: 0x1c1f24,
  cap: 0x2c3038,
  pad: 0x14171b,
};

type Kind = 'body' | 'furniture' | 'accent';

/** Materials for one build. X-ray makes everything see-through. */
class Mats {
  private cache = new Map<string, THREE.Material>();
  constructor(readonly xray: boolean) {}
  std(color: number, kind: Kind, rough = 0.7, metal = 0, extra: THREE.MeshStandardMaterialParameters = {}) {
    const key = `${color}|${kind}|${rough}|${metal}|${extra.map ? (extra.map as THREE.Texture).uuid : ''}`;
    let m = this.cache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side: THREE.DoubleSide, ...extra });
      if (this.xray) {
        m.transparent = true;
        m.opacity = kind === 'body' ? 0.32 : kind === 'accent' ? 0.5 : 0.14;
        m.depthWrite = false;
      }
      this.cache.set(key, m);
    }
    return m;
  }
}

// ---------------------------------------------------------------- geometry
interface Ring { c: Vec3; ru: number; rw: number }

function frame(dir: Vec3, hint: Vec3) {
  let u = sub(hint, scale(dir, hint.x * dir.x + hint.y * dir.y + hint.z * dir.z));
  if (len(u) < 1e-3) u = Math.abs(dir.y) < 0.9 ? cross(dir, v3(0, 1, 0)) : cross(dir, v3(1, 0, 0));
  u = norm(u);
  return { u, w: norm(cross(dir, u)) };
}

/** Closed lofted surface through elliptical (or superelliptical) rings. */
function loftGeo(rings: Ring[], u: Vec3, w: Vec3, rails = 22, p = 1) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const r of rings) {
    for (let k = 0; k < rails; k++) {
      const a = (k / rails) * Math.PI * 2;
      let cu = Math.cos(a), sw = Math.sin(a);
      if (p !== 1) { cu = Math.sign(cu) * Math.abs(cu) ** p; sw = Math.sign(sw) * Math.abs(sw) ** p; }
      const q = add(r.c, add(scale(u, cu * r.ru), scale(w, sw * r.rw)));
      pos.push(q.x, q.y, q.z);
    }
  }
  const n = rings.length;
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < rails; k++) {
    const a = i * rails + k, b = i * rails + ((k + 1) % rails), c = a + rails, d = b + rails;
    idx.push(a, b, c, b, d, c);
  }
  // end caps
  const s = pos.length / 3; pos.push(rings[0].c.x, rings[0].c.y, rings[0].c.z);
  const e = s + 1; const last = rings[n - 1].c; pos.push(last.x, last.y, last.z);
  for (let k = 0; k < rails; k++) {
    idx.push(s, (k + 1) % rails, k);
    const o = (n - 1) * rails;
    idx.push(e, o + k, o + ((k + 1) % rails));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Tapered limb with a muscle bulge between two joints. */
function limbGeo(a: Vec3, b: Vec3, r0: number, r1: number, bulge: number, hint: Vec3, flat = 1, n = 12) {
  const d = sub(b, a);
  const { u, w } = frame(norm(d), hint);
  const rings: Ring[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const r = r0 + (r1 - r0) * t + bulge * Math.sin(Math.PI * Math.min(1, t * 1.2));
    rings.push({ c: add(a, scale(d, t)), ru: r, rw: r * flat });
  }
  return loftGeo(rings, u, w);
}

/** 1D Catmull-Rom through keyed values. */
function spline(keys: number[][], col: number, t: number) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const k0 = keys[Math.max(i - 1, 0)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(i + 2, keys.length - 1)];
  const s = Math.min(1, Math.max(0, (t - k1[0]) / (k2[0] - k1[0])));
  const p0 = k0[col], p1 = k1[col], p2 = k2[col], p3 = k3[col];
  return 0.5 * (2 * p1 + (-p0 + p2) * s + (2 * p0 - 5 * p1 + 4 * p2 - p3) * s * s + (-p0 + 3 * p1 - 3 * p2 + p3) * s * s * s);
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, at?: Vec3) {
  const o = new THREE.Mesh(g, m);
  if (at) o.position.copy(T(at));
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}
function sphere(group: THREE.Object3D, c: Vec3, r: number, m: THREE.Material, sy = 1, sz = 1, sx = 1) {
  const o = mesh(new THREE.SphereGeometry(1, 24, 16), m, c);
  o.scale.set(r * sx, r * sy, r * sz);
  group.add(o);
  return o;
}
function rbox(group: THREE.Object3D, size: [number, number, number], at: Vec3, m: THREE.Material, radius = 1, rot?: [number, number, number]) {
  const r = Math.min(radius, Math.min(...size) / 2 - 0.01);
  const o = mesh(new RoundedBoxGeometry(size[0], size[1], size[2], 3, Math.max(r, 0.01)), m, at);
  if (rot) o.rotation.set(...rot);
  group.add(o);
  return o;
}
function cyl(group: THREE.Object3D, a: Vec3, b: Vec3, r: number, m: THREE.Material, seg = 16) {
  const d = sub(b, a);
  const o = mesh(new THREE.CylinderGeometry(r, r, len(d), seg), m, add(a, scale(d, 0.5)));
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), T(norm(d)));
  group.add(o);
  return o;
}

// ---------------------------------------------------------------- textures
let woodTex: THREE.CanvasTexture | null = null;
function wood() {
  if (woodTex) return woodTex;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b08a66';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 140; i++) {
    const y = Math.random() * 512;
    g.strokeStyle = `rgba(${70 + Math.random() * 40},${45 + Math.random() * 25},${25 + Math.random() * 15},${0.08 + Math.random() * 0.18})`;
    g.lineWidth = 0.6 + Math.random() * 2.4;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x * 0.012 + i) * 3 + (Math.random() - 0.5) * 2);
    g.stroke();
  }
  woodTex = new THREE.CanvasTexture(c);
  woodTex.colorSpace = THREE.SRGBColorSpace;
  woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
  woodTex.anisotropy = 4;
  return woodTex;
}

const screenTex = new Map<string, THREE.CanvasTexture>();
/** A generic arena shot with a crosshair and HUD, so the screen reads as "in game". */
function screen(aspect: number) {
  const key = aspect.toFixed(2);
  const hit = screenTex.get(key);
  if (hit) return hit;
  const W = 1024, H = Math.round(W / aspect);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#4f8fd6'); sky.addColorStop(1, '#bfe1f5');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  // distant blocks
  g.fillStyle = '#8fa9c2';
  for (let i = 0; i < 14; i++) { const x = (i / 14) * W + Math.sin(i * 7) * 30; const h = H * (0.1 + ((i * 37) % 11) / 60); g.fillRect(x, H * 0.62 - h, W / 18, h); }
  g.fillStyle = '#d9c7a6';
  g.beginPath(); g.moveTo(0, H * 0.62); g.lineTo(W, H * 0.62); g.lineTo(W, H); g.lineTo(0, H); g.fill();
  g.strokeStyle = 'rgba(120,95,60,.35)'; g.lineWidth = 2;
  for (let i = -10; i <= 10; i++) { g.beginPath(); g.moveTo(W / 2 + i * 20, H * 0.62); g.lineTo(W / 2 + i * 160, H); g.stroke(); }
  // a structure on the left, an opponent silhouette right of centre
  g.fillStyle = '#e8e2d6'; g.fillRect(W * 0.08, H * 0.3, W * 0.18, H * 0.34);
  g.fillStyle = '#c84a3a'; g.fillRect(W * 0.08, H * 0.27, W * 0.18, H * 0.04);
  g.fillStyle = '#c0392b';
  g.beginPath(); g.ellipse(W * 0.6, H * 0.47, W * 0.012, H * 0.025, 0, 0, Math.PI * 2); g.fill();
  g.fillRect(W * 0.588, H * 0.495, W * 0.024, H * 0.09);
  // crosshair
  g.strokeStyle = '#4dff6a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(W / 2 - 14, H / 2); g.lineTo(W / 2 - 4, H / 2); g.moveTo(W / 2 + 4, H / 2); g.lineTo(W / 2 + 14, H / 2);
  g.moveTo(W / 2, H / 2 - 14); g.lineTo(W / 2, H / 2 - 4); g.moveTo(W / 2, H / 2 + 4); g.lineTo(W / 2, H / 2 + 14); g.stroke();
  // HUD
  g.fillStyle = 'rgba(255,255,255,.9)';
  for (let i = 0; i < 10; i++) g.fillRect(40 + i * 18, H - 52, 14, 22);
  g.fillStyle = 'rgba(255,255,255,.85)'; g.font = 'bold 34px sans-serif'; g.textAlign = 'right';
  g.fillText('30 / 30', W - 40, H - 30);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(W / 2 - 90, 20, 180, 30);
  g.fillStyle = '#fff'; g.font = 'bold 20px sans-serif'; g.textAlign = 'center'; g.fillText('2 : 14', W / 2, 42);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  screenTex.set(key, t);
  return t;
}

// ---------------------------------------------------------------- body
function buildBody(group: THREE.Group, L: Layout, M: Mats) {
  const b = L.body, H = b.H, s = b.soft;
  const P = PALETTE;
  const skin = M.std(P.skin, 'body', 0.62);
  const shirt = M.std(P.shirt, 'body', 0.85);
  const pants = M.std(P.pants, 'body', 0.9);
  const shoe = M.std(P.shoe, 'body', 0.6);
  const sole = M.std(P.sole, 'body', 0.9);
  const hair = M.std(P.hair, 'body', 0.95);
  const headset = M.std(P.headset, 'body', 0.45, 0.2);
  const accent = M.std(P.accent, 'accent', 0.5);
  const up = v3(0, 1, 0), fwd = v3(0, 0, 1), xAxis = v3(1, 0, 0);

  // ---- torso: pelvis (pants) and shirt as two lofts on the same spine
  const spine = sub(L.shoulder, L.hip);
  const sdir = norm(spine);
  const { u, w } = frame(sdir, xAxis);
  // t, half width, half depth, forward offset
  const keys = [
    [-0.1, b.hipBreadth * 0.4, 0.068 * H * s, -0.012 * H],
    [0.08, b.hipBreadth * 0.5, 0.076 * H * s, -0.004 * H],
    [0.3, 0.085 * H * s, 0.07 * H * s ** 1.4, 0.008 * H * s],
    [0.55, 0.09 * H * s, 0.07 * H * s ** 1.2, 0.012 * H],
    [0.8, 0.1 * H * s ** 0.6, 0.066 * H * s, 0.012 * H],
    [0.97, b.shoulderHalf + 0.012 * H, 0.054 * H * s, 0.004 * H],
    [1.06, 0.05 * H, 0.035 * H, 0.0],
  ];
  const ringsAt = (t0: number, t1: number, n: number, grow = 1): Ring[] => {
    const out: Ring[] = [];
    for (let i = 0; i <= n; i++) {
      const t = t0 + ((t1 - t0) * i) / n;
      const c = add(add(L.hip, scale(spine, t)), scale(fwd, spline(keys, 3, t)));
      out.push({ c, ru: spline(keys, 1, t) * grow, rw: spline(keys, 2, t) * grow });
    }
    return out;
  };
  group.add(mesh(loftGeo(ringsAt(-0.1, 0.2, 8), u, w, 26, 0.8), pants));
  group.add(mesh(loftGeo(ringsAt(0.12, 1.06, 18, 1.02), u, w, 26, 0.78), shirt));

  // ---- neck & head
  const headC = add(L.eye, v3(0, 0.012 * H, -0.045 * H));
  const neckBase = add(L.shoulder, v3(0, 0.02 * H, 0.008 * H));
  const neckTop = add(headC, v3(0, -0.05 * H, -0.012 * H));
  group.add(mesh(limbGeo(neckBase, neckTop, 0.03 * H * s ** 0.4, 0.027 * H, 0, xAxis, 1, 4), skin));
  const hx = 0.044 * H, hy = 0.062 * H, hz = 0.054 * H;
  sphere(group, headC, hx, skin, hy / hx, hz / hx);
  // jaw / chin
  sphere(group, add(headC, v3(0, -0.035 * H, 0.022 * H)), 0.03 * H, skin, 0.8, 1.05, 1.05);
  // hair cap: upper back part of a slightly larger shell
  const hairG = new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const hairM = mesh(hairG, hair, add(headC, v3(0, 0.004 * H, -0.004 * H)));
  hairM.scale.set(hx * 1.06, hy * 1.04, hz * 1.07);
  hairM.rotation.x = -0.35; // sweep toward the back of the head
  group.add(hairM);
  // eyes, nose
  for (const ex of [-0.017 * H, 0.017 * H]) sphere(group, v3(ex, L.eye.y, L.eye.z + 0.3), 0.0045 * H, M.std(0x1b1b1b, 'body', 0.3));
  sphere(group, v3(0, L.eye.y - 0.016 * H, L.eye.z + 0.012 * H), 0.007 * H, skin, 1.5, 1.2);
  // headset: band over the top, cups over the ears
  const band = mesh(new THREE.TorusGeometry(hx * 1.12, 0.006 * H, 8, 32, Math.PI), headset, add(headC, v3(0, 0.004 * H, -0.006 * H)));
  band.scale.set(1, hy / hx, 1);
  group.add(band);
  for (const sx of [-1, 1]) {
    const cup = cyl(group, add(headC, v3(sx * hx * 0.98, -0.006 * H, -0.006 * H)), add(headC, v3(sx * hx * 1.18, -0.006 * H, -0.006 * H)), 0.024 * H, headset, 20);
    cup.scale.set(1, 1, 1.2);
    cyl(group, add(headC, v3(sx * hx * 1.17, -0.006 * H, -0.006 * H)), add(headC, v3(sx * hx * 1.2, -0.006 * H, -0.006 * H)), 0.016 * H, accent, 20);
  }
  // mic boom on the left cup
  cyl(group, add(headC, v3(-hx * 1.12, -0.012 * H, 0)), add(headC, v3(-0.02 * H, -0.05 * H, 0.05 * H)), 0.0025 * H, headset, 8);

  // ---- legs
  for (const side of [-1, 1]) {
    const hip = side < 0 ? L.hipL : L.hipR, knee = side < 0 ? L.kneeL : L.kneeR, ankle = side < 0 ? L.ankleL : L.ankleR;
    const rThigh = 0.042 * H * s;
    sphere(group, hip, rThigh * 0.95, pants);
    group.add(mesh(limbGeo(hip, knee, rThigh, 0.029 * H * s ** 0.5, 0.006 * H * s, up, 1, 12), pants));
    sphere(group, knee, 0.03 * H * s ** 0.5, pants);
    group.add(mesh(limbGeo(knee, ankle, 0.028 * H * s ** 0.5, 0.02 * H, 0.006 * H * s ** 0.5, fwd, 1, 10), pants));
    // shoe: flat sole, rounded toe
    const soleY = ankle.y - b.footH;
    const heelZ = ankle.z - 0.035 * H;
    const footLen = b.footLen + 0.02 * H;
    const dir = v3(side * 0.06, 0, 1);
    const { u: fu, w: fw } = frame(norm(dir), v3(1, 0, 0));
    const shoeRings: Ring[] = [];
    const prof = [[0, 0.024, 0.034], [0.12, 0.03, 0.045], [0.35, 0.03, 0.04], [0.6, 0.033, 0.03], [0.85, 0.03, 0.022], [1, 0.016, 0.012]];
    for (const [t, hw, hh] of prof) {
      const c = add(v3(ankle.x, soleY + hh * H, heelZ), scale(dir, footLen * t));
      shoeRings.push({ c, ru: hw * H, rw: hh * H });
    }
    group.add(mesh(loftGeo(shoeRings, fu, fw, 22, 0.7), shoe));
    rbox(group, [0.068 * H, 0.012 * H, footLen * 0.98], v3(ankle.x + side * 0.005 * H, soleY + 0.006 * H, heelZ + footLen * 0.49), sole, 0.5);
    sphere(group, ankle, 0.021 * H, pants);
  }

  // ---- arms
  for (const side of [-1, 1]) {
    const sh = side < 0 ? L.shoulderL : L.shoulderR, el = side < 0 ? L.elbowL : L.elbowR, wr = side < 0 ? L.wristL : L.wristR;
    const rUp = 0.023 * H * s ** 0.8;
    sphere(group, sh, rUp * 1.3, shirt);
    group.add(mesh(limbGeo(sh, el, rUp * 1.05, b.forearmR * 0.95, 0.007 * H * s, fwd, 1, 10), skin));
    // short sleeve
    const sleeveEnd = add(sh, scale(sub(el, sh), 0.5));
    group.add(mesh(limbGeo(sh, sleeveEnd, rUp * 1.32, rUp * 1.25, 0.002 * H, fwd, 1, 4), shirt));
    sphere(group, el, b.forearmR * 0.98, skin);
    group.add(mesh(limbGeo(el, wr, b.forearmR, 0.013 * H, 0.006 * H * s ** 0.5, up, 0.85, 10), skin));
    // hand: flat palm toward the key/mouse, fingers curling down
    const target = side < 0 ? L.kb.wasd : L.mouse;
    const fdir = norm(v3(target.x - wr.x, 0, target.z - wr.z + 0.001));
    const width = norm(cross(v3(0, 1, 0), fdir));
    const palmEnd = add(wr, add(scale(fdir, b.hand * 0.52), v3(0, side < 0 ? 0.4 : 1.6, 0)));
    group.add(mesh(limbGeo(wr, palmEnd, 0.022 * H, 0.026 * H, 0.002 * H, width, 0.42, 6), skin));
    const tip = add(palmEnd, add(scale(fdir, b.hand * 0.42), v3(0, side < 0 ? -2.4 : -1.4, 0)));
    group.add(mesh(limbGeo(palmEnd, tip, 0.024 * H, 0.016 * H, 0.001 * H, width, 0.36, 6), skin));
    // thumb on the inner side
    const thumbBase = add(wr, add(scale(fdir, b.hand * 0.22), scale(width, -side * 0.018 * H)));
    const thumbTip = add(thumbBase, add(scale(fdir, b.hand * 0.3), add(scale(width, -side * 0.012 * H), v3(0, -1.2, 0))));
    group.add(mesh(limbGeo(thumbBase, thumbTip, 0.008 * H, 0.0055 * H, 0, up, 1, 4), skin));
    sphere(group, wr, 0.014 * H, skin, 0.75, 1, 1.1);
  }
}

// ---------------------------------------------------------------- station
function buildStation(group: THREE.Group, L: Layout, M: Mats) {
  const P = PALETTE;
  const fabric = M.std(P.fabric, 'furniture', 0.95);
  const trim = M.std(P.chairTrim, 'furniture', 0.7);
  const bolster = M.std(0x2b3038, 'furniture', 0.95);
  const metal = M.std(P.metal, 'furniture', 0.3, 0.85);
  const black = M.std(P.black, 'furniture', 0.55, 0.1);
  const plastic = M.std(0x24272c, 'furniture', 0.6);

  // ---- chair
  const seatT = 8;
  const seatBack = L.seatFrontZ - L.seatDepth;
  const seatMidZ = (seatBack + L.seatFrontZ) / 2;
  rbox(group, [L.seatWidth, seatT, L.seatDepth], v3(0, L.seatH - seatT / 2, seatMidZ), fabric, 3);
  for (const sx of [-1, 1]) {
    rbox(group, [4, seatT + 0.6, L.seatDepth - 2], v3(sx * (L.seatWidth / 2 - 1), L.seatH - seatT / 2 + 0.3, seatMidZ), bolster, 2);
    rbox(group, [0.8, 0.8, L.seatDepth - 4], v3(sx * (L.seatWidth / 2 - 3.1), L.seatH + 0.35, seatMidZ), trim, 0.35);
  }
  rbox(group, [L.seatWidth * 0.7, 3, L.seatDepth * 0.6], v3(0, L.seatH - seatT - 1.5, seatMidZ), plastic, 1);
  const recline = ((L.backrestAngle - 90) * Math.PI) / 180;
  const backH = Math.max(70, L.shoulder.y - L.seatH + 30);
  const back = new THREE.Group();
  back.position.set(0, L.seatH + 1, seatBack - 3.5);
  back.rotation.x = -recline;
  group.add(back);
  const bw = L.seatWidth - 2;
  rbox(back, [bw, backH, 7], v3(0, backH / 2, 0), fabric, 3);
  for (const sx of [-1, 1]) {
    rbox(back, [5, backH * 0.9, 8.5], v3(sx * (bw / 2 - 1), backH * 0.47, 0.8), bolster, 2.4);
    rbox(back, [0.9, backH * 0.86, 0.9], v3(sx * (bw / 2 - 3.4), backH * 0.47, 5.0), trim, 0.4);
  }
  // logo-free accent stripe across the back
  rbox(back, [bw * 0.5, 1.2, 0.8], v3(0, backH * 0.72, -3.6), trim, 0.4);
  // headrest pillow and lumbar pillow
  rbox(back, [bw * 0.5, 9, 6], v3(0, backH - 12, 5.5), fabric, 3);
  rbox(back, [bw * 0.62, 10, 6], v3(0, L.lumbarAboveSeat, 5.5), M.std(0x2d333b, 'furniture', 0.95), 3);
  // mechanism, gas lift and 5-star base with casters
  const baseY = 8;
  cyl(group, v3(0, baseY, seatMidZ), v3(0, L.seatH - seatT - 3, seatMidZ), 2.5, metal);
  cyl(group, v3(0, baseY, seatMidZ), v3(0, baseY + 14, seatMidZ), 3.6, black);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + Math.PI / 2;
    const end = v3(Math.cos(a) * 32, 6, seatMidZ + Math.sin(a) * 32);
    cyl(group, v3(0, baseY, seatMidZ), end, 1.8, black, 10);
    sphere(group, v3(end.x, 3, end.z), 3, plastic, 1, 1, 0.7);
  }
  // armrests
  for (const sx of [-1, 1]) {
    const x = sx * (L.seatWidth / 2 + 3);
    rbox(group, [7, 3, 26], v3(x, L.armrestH - 1.5, seatMidZ + 3), M.std(0x1a1d21, 'furniture', 0.85), 1.4);
    cyl(group, v3(x, L.seatH - seatT, seatMidZ + 1), v3(x, L.armrestH - 3, seatMidZ + 1), 1.8, black);
    rbox(group, [3.4, 3, 14], v3(x, L.seatH - seatT - 1, seatMidZ + 1), black, 1);
  }

  // ---- footrest
  if (L.footrest > 0.5) {
    const fr = rbox(group, [48, L.footrest, 36], v3(0, L.footrest / 2, L.ankleL.z + 4), M.std(0x2d333b, 'furniture', 0.8), 1.5);
    fr.receiveShadow = true;
  }

  // ---- desk
  const deskT = 2.5;
  const depth = Math.max(L.results.deskDepthMin + 4, 70);
  const width = Math.max(L.results.deskWidthMin + 20, 140);
  const deskCX = (L.kb.wasd.x + L.mouse.x) / 2;
  const deskCZ = L.deskEdgeZ + depth / 2;
  const tex = wood();
  tex.repeat.set(width / 120, 1);
  rbox(group, [width, deskT, depth], v3(deskCX, L.deskH - deskT / 2, deskCZ), M.std(0xffffff, 'furniture', 0.55, 0, { map: tex }), 0.8);
  for (const sx of [-1, 1]) {
    const x = deskCX + sx * (width / 2 - 8);
    rbox(group, [5, L.deskH - deskT - 3, 5], v3(x, (L.deskH - deskT - 3) / 2 + 3, deskCZ), black, 0.6);
    rbox(group, [6, 3, depth - 6], v3(x, 1.5, deskCZ), black, 0.8);
    rbox(group, [5, 3, depth - 14], v3(x, L.deskH - deskT - 1.5, deskCZ), black, 0.6);
  }
  rbox(group, [width - 16, 4, 3], v3(deskCX, L.deskH - deskT - 5, deskCZ + depth / 2 - 8), black, 0.6);

  // ---- mousepad, mouse, swipe zone
  const padTop = L.deskH + 0.4;
  rbox(group, [L.pad.w, 0.4, L.pad.d], v3(L.pad.center.x, L.deskH + 0.2, L.pad.center.z), M.std(P.pad, 'furniture', 1), 0.19);
  const zone = new THREE.Mesh(new THREE.PlaneGeometry(L.swipeNeed, 13), new THREE.MeshBasicMaterial({ color: P.accent, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
  zone.rotation.x = -Math.PI / 2;
  zone.position.set(L.mouse.x - L.swipeNeed / 2, padTop + 0.05, L.mouse.z);
  zone.name = 'swipe';
  group.add(zone);
  const mouseG = new THREE.Group();
  mouseG.position.set(L.mouse.x, padTop, L.mouse.z);
  group.add(mouseG);
  const shell = mesh(new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), M.std(0x16181b, 'furniture', 0.45));
  shell.scale.set(3.2, 3.8, 6.1);
  mouseG.add(shell);
  const wheel = cyl(mouseG, v3(-0.4, 3.3, 3.2), v3(0.4, 3.3, 3.2), 0.6, M.std(P.accent, 'accent', 0.5), 12);
  wheel.castShadow = false;

  // ---- keyboard with keycaps
  const kb = L.kb;
  const kbG = new THREE.Group();
  kbG.position.set(kb.wasd.x, L.deskH, kb.wasd.z);
  kbG.rotation.y = -(kb.angle * Math.PI) / 180;
  group.add(kbG);
  const left = -kb.wasdLocal.x, front = -kb.wasdLocal.z;
  rbox(kbG, [kb.w, 2.2, kb.d], v3(left + kb.w / 2, 1.1, front + kb.d / 2), M.std(P.kbCase, 'furniture', 0.5, 0.2), 0.8);
  const pitch = 1.905, cap = 1.6, capH = 1.0;
  const rows = Math.max(4, Math.min(6, Math.floor((kb.d - 1.6) / pitch)));
  const cols = Math.floor((kb.w - 1.6) / pitch);
  const capGeo = new RoundedBoxGeometry(cap, capH, cap, 2, 0.25);
  const capMat = M.std(P.cap, 'furniture', 0.6);
  const inst = new THREE.InstancedMesh(capGeo, capMat, rows * cols);
  inst.castShadow = true;
  const m4 = new THREE.Matrix4();
  const wasdKeys = [v3(-0.3 * pitch, 0, 0.5 * pitch), v3(-pitch, 0, -0.5 * pitch), v3(0, 0, -0.5 * pitch), v3(pitch, 0, -0.5 * pitch)];
  const orange = new THREE.Color(P.accent), grey = new THREE.Color(P.cap);
  let n = 0;
  const x0 = left + (kb.w - cols * pitch) / 2 + pitch / 2;
  const z0 = front + (kb.d - rows * pitch) / 2 + pitch / 2;
  const spaceFrom = 3, spaceTo = Math.min(cols - 4, 9);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (r === 0 && c > spaceFrom && c <= spaceTo) continue; // spacebar
    const x = x0 + c * pitch, z = z0 + r * pitch;
    m4.makeTranslation(x, 2.2 + capH / 2, z);
    inst.setMatrixAt(n, m4);
    const isWasd = wasdKeys.some((k) => Math.abs(k.x - x) < pitch / 2 && Math.abs(k.z - z) < pitch / 2);
    inst.setColorAt(n, isWasd ? orange : grey);
    n++;
  }
  inst.count = n;
  kbG.add(inst);
  const spaceW = (spaceTo - spaceFrom) * pitch - 0.3;
  rbox(kbG, [spaceW, capH, cap], v3(x0 + (spaceFrom + 1) * pitch + spaceW / 2 - pitch / 2 + 0.15, 2.2 + capH / 2, z0), capMat, 0.25);

  // ---- monitor
  const s = L.screen;
  const tilt = (s.tilt * Math.PI) / 180;
  const mon = new THREE.Group();
  mon.position.set(s.center.x, s.center.y, s.center.z);
  mon.rotation.x = tilt;
  group.add(mon);
  rbox(mon, [s.w + 1.6, s.h + 1.6, 2.2], v3(0, 0, 1.1), black, 0.6);
  rbox(mon, [s.w * 0.55, s.h * 0.55, 3.5], v3(0, -s.h * 0.05, 3.2), black, 1.2);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshBasicMaterial({ map: screen(s.w / s.h), toneMapped: false, side: THREE.DoubleSide, transparent: M.xray, opacity: M.xray ? 0.45 : 1 }));
  scr.position.z = -0.02;
  // seen from the player's side the root's x-mirror makes the image read the right way round
  mon.add(scr);
  // stand
  const backZ = s.center.z + 6;
  rbox(group, [6, s.center.y - L.deskH, 2.5], v3(0, (s.center.y + L.deskH) / 2, backZ), M.std(0x2a2d32, 'furniture', 0.4, 0.5), 0.8);
  rbox(group, [26, 1.2, 20], v3(0, L.deskH + 0.6, backZ - 3), M.std(0x2a2d32, 'furniture', 0.4, 0.5), 0.5);
}

export function buildSolid(L: Layout, xray: boolean) {
  const M = new Mats(xray);
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'body';
  buildBody(body, L, M);
  const station = new THREE.Group();
  buildStation(station, L, M);
  g.add(station, body);
  if (xray) g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = false; } });
  return g;
}

/** Skeleton lines and joint markers for X-ray mode. */
export function skeleton(L: Layout) {
  const bones: [Vec3, Vec3][] = [
    [L.hipL, L.hipR], [L.hipL, L.kneeL], [L.kneeL, L.ankleL], [L.hipR, L.kneeR], [L.kneeR, L.ankleR],
    [L.hip, L.shoulder], [L.shoulderL, L.shoulderR], [L.shoulderL, L.elbowL], [L.elbowL, L.wristL],
    [L.shoulderR, L.elbowR], [L.elbowR, L.wristR], [L.shoulder, L.eye],
  ];
  const pos: number[] = [];
  for (const [a, b] of bones) pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const grp = new THREE.Group();
  const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x5fe3ff, depthTest: false, transparent: true }));
  lines.renderOrder = 10;
  grp.add(lines);
  const jm = new THREE.MeshBasicMaterial({ color: 0xff9c1a, depthTest: false, transparent: true });
  for (const p of [L.hipL, L.hipR, L.kneeL, L.kneeR, L.ankleL, L.ankleR, L.shoulderL, L.shoulderR, L.elbowL, L.elbowR, L.wristL, L.wristR, L.eye, L.hip, L.shoulder]) {
    const j = new THREE.Mesh(new THREE.SphereGeometry(1.3, 10, 8), jm);
    j.position.copy(T(p));
    j.renderOrder = 11;
    grp.add(j);
  }
  return grp;
}
