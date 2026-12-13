// Small 2D posture diagrams for the setup guide, drawn from the same computed
// layout as the 3D view. Each step highlights the part it is about.
//   side:  looking at the player's right side (forward → right)
//   top:   looking down (player's right → right, forward → up)
//   back:  standing behind the player (player's right → right)
import { type Layout, type Vec3, add, sub, scale, solveTwoBone } from './model';
import { fmtLen } from '../store';

type Proj = (p: Vec3) => [number, number];
const side: Proj = (p) => [p.z, -p.y];
const top: Proj = (p) => [p.x, -p.z];
const back: Proj = (p) => [p.x, -p.y];
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const n = (x: number) => x.toFixed(1);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface El { tag: string; a: Record<string, string>; text?: string }

class Svg {
  els: El[] = [];
  minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity;
  pad = 8;
  label = '';
  constructor(public P: Proj) {}
  fit(...ps: Vec3[]) { for (const p of ps) { const [x, y] = this.P(p); this.minX = Math.min(this.minX, x); this.maxX = Math.max(this.maxX, x); this.minY = Math.min(this.minY, y); this.maxY = Math.max(this.maxY, y); } }
  private push(tag: string, a: Record<string, string | number>, text?: string) {
    const out: Record<string, string> = {};
    for (const k in a) out[k] = typeof a[k] === 'number' ? n(a[k] as number) : (a[k] as string);
    this.els.push({ tag, a: out, text });
  }
  line(a: Vec3, b: Vec3, cls: string, w?: number) {
    const [x1, y1] = this.P(a), [x2, y2] = this.P(b);
    this.push('line', { x1, y1, x2, y2, class: cls, ...(w ? { 'stroke-width': w } : {}) });
  }
  poly(ps: Vec3[], cls: string) {
    this.push('polygon', { points: ps.map((p) => this.P(p).map(n).join(',')).join(' '), class: cls });
  }
  circle(c: Vec3, r: number, cls: string) {
    const [x, y] = this.P(c);
    this.push('circle', { cx: x, cy: y, r, class: cls });
  }
  ellipse(c: Vec3, rx: number, ry: number, cls: string) {
    const [x, y] = this.P(c);
    this.push('ellipse', { cx: x, cy: y, rx, ry, class: cls });
  }
  text(at: Vec3, str: string, cls = 'lbl', anchor: 'start' | 'middle' | 'end' = 'middle', dx = 0, dy = 0) {
    const [x, y] = this.P(at);
    this.push('text', { x: x + dx, y: y + dy, 'text-anchor': anchor, class: cls }, str);
  }
  /** Dimension line with end ticks and a label beside its middle. */
  dim(a: Vec3, b: Vec3, label: string, anchor: 'start' | 'middle' | 'end' = 'start', dx = 3, dy = 0) {
    const [x1, y1] = this.P(a), [x2, y2] = this.P(b);
    const vert = Math.abs(x2 - x1) < Math.abs(y2 - y1);
    const t = 2.6;
    this.push('line', { x1, y1, x2, y2, class: 'dim' });
    for (const [x, y] of [[x1, y1], [x2, y2]]) {
      this.push('line', vert ? { x1: x - t, y1: y, x2: x + t, y2: y, class: 'dim' } : { x1: x, y1: y - t, x2: x, y2: y + t, class: 'dim' });
    }
    this.push('text', { x: (x1 + x2) / 2 + dx, y: (y1 + y2) / 2 + dy + 2.6, 'text-anchor': anchor, class: 'lbl hi' }, label);
  }
}

const attrs = (a: Record<string, string>) => Object.entries(a).map(([k, val]) => ` ${k}="${esc(val)}"`).join('');
const elStr = (e: El, inner = '') => (e.tag === 'text' ? `<text${attrs(e.a)}>${esc(e.text ?? '')}${inner}</text>` : `<${e.tag}${attrs(e.a)}>${inner}</${e.tag}>`);

// One loop: hold wrong, ease to right, hold right, ease back.
const DUR = '6s';
const KEY_TIMES = '0;0.28;0.42;0.86;1';
const SPLINES = '0 0 1 1;.45 0 .2 1;0 0 1 1;.45 0 .2 1';
const morph = (attr: string, w: string, r: string) =>
  `<animate attributeName="${attr}" dur="${DUR}" repeatCount="indefinite" calcMode="spline" keyTimes="${KEY_TIMES}" keySplines="${SPLINES}" values="${w};${w};${r};${r};${w}"/>`;
const showIn = (phase: 'wrong' | 'right') =>
  morph('opacity', phase === 'wrong' ? '1' : '0', phase === 'wrong' ? '0' : '1');

function frame(W: Svg, R: Svg) {
  const minX = Math.min(W.minX, R.minX) - R.pad, minY = Math.min(W.minY, R.minY) - R.pad;
  const w = Math.max(W.maxX, R.maxX) + R.pad - minX, h0 = Math.max(W.maxY, R.maxY) + R.pad - minY;
  // reserve a strip along the top for the ✗/✓ badge so it never covers a label
  const band = 11 * Math.max(w / 380, h0 / 210) * 1.8;
  const h = h0 + band;
  return { minX, minY: minY - band, w, h, fs: 11 * Math.max(w / 380, h / 210) };
}

/** Static drawing (used when reduced motion is on). */
function still(R: Svg) {
  const f = frame(R, R);
  return `<svg viewBox="${n(f.minX)} ${n(f.minY)} ${n(f.w)} ${n(f.h)}" role="img" aria-label="${esc(R.label)}" class="posture" style="--fs:${n(f.fs)}px">${R.els.map((e) => elStr(e)).join('')}</svg>`;
}

/** Animate between two drawings with the same element structure. */
function animate(W: Svg, R: Svg, wrongMsg: string) {
  const f = frame(W, R);
  const out: string[] = [];
  const len = Math.max(W.els.length, R.els.length);
  for (let i = 0; i < len; i++) {
    const w = W.els[i], r = R.els[i];
    if (w && r && w.tag === r.tag && w.a.class === r.a.class && (w.text ?? '') === (r.text ?? '')) {
      let inner = '';
      const base = { ...r.a };
      for (const k of Object.keys(r.a)) if (k !== 'class' && w.a[k] !== undefined && w.a[k] !== r.a[k]) inner += morph(k, w.a[k], r.a[k]);
      out.push(elStr({ ...r, a: base }, inner));
    } else {
      // differs in text or structure: cross-fade the two versions
      if (w) out.push(elStr({ ...w, a: { ...w.a, class: `${w.a.class ?? ''}${w.tag === 'text' ? ' bad' : ''}`, opacity: '1' } }, showIn('wrong')));
      if (r) out.push(elStr({ ...r, a: { ...r.a, opacity: '0' } }, showIn('right')));
    }
  }
  // status badge, top-left
  const bx = f.minX + f.fs * 0.6, by = f.minY + f.fs * 1.3;
  out.push(`<text x="${n(bx)}" y="${n(by)}" class="badge bad" opacity="1">✗ ${esc(wrongMsg)}${showIn('wrong')}</text>`);
  out.push(`<text x="${n(bx)}" y="${n(by)}" class="badge good" opacity="0">✓ Right${showIn('right')}</text>`);
  return `<svg viewBox="${n(f.minX)} ${n(f.minY)} ${n(f.w)} ${n(f.h)}" role="img" aria-label="${esc(R.label)}: ${esc(wrongMsg)}, then the right way" class="posture" style="--fs:${n(f.fs)}px">${out.join('')}</svg>`;
}

type Hi = 'seat' | 'back' | 'arms' | 'desk' | 'dist' | 'kb' | 'mouse' | 'mondist' | 'monh' | 'final';

function draw(L: Layout, hi: Hi) {
  if (hi === 'kb' || hi === 'mouse') return topView(L, hi);
  if (hi === 'arms') return backView(L);
  return sideView(L, hi);
}

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function stepDiagram(L: Layout, id: string): string {
  const hi = id as Hi;
  const R = draw(L, hi);
  const wrong = wrongPose(L, hi);
  if (!wrong || reduceMotion()) return still(R);
  return animate(draw(wrong.L, hi), R, wrong.msg);
}

// ------------------------------------------------------------------ wrong poses
// Each step shows the most common mistake, made by moving the furniture or body
// away from the computed layout, then re-solving arms and legs so hands stay on
// the keyboard and mouse and feet stay on the floor.
const rad = (d: number) => (d * Math.PI) / 180;
function angleAt(p: Vec3, a: Vec3, b: Vec3) {
  const u = sub(a, p), w = sub(b, p);
  const c = (u.x * w.x + u.y * w.y + u.z * w.z) / (Math.hypot(u.x, u.y, u.z) * Math.hypot(w.x, w.y, w.z));
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}
function move(W: Layout, keys: (keyof Layout)[], d: Vec3) {
  for (const k of keys) { const p = W[k] as Vec3; (W as unknown as Record<string, Vec3>)[k] = add(p, d); }
}
const UPPER: (keyof Layout)[] = ['shoulder', 'shoulderL', 'shoulderR', 'eye'];
const HIPS: (keyof Layout)[] = ['hip', 'hipL', 'hipR'];
/** Tip the upper body forward (+) or back (−) about the hip. */
function lean(W: Layout, deg: number) {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
  for (const k of UPPER) {
    const p = W[k] as Vec3;
    const dy = p.y - W.hip.y, dz = p.z - W.hip.z;
    (W as unknown as Record<string, Vec3>)[k] = v(p.x, W.hip.y + dy * c - dz * s, W.hip.z + dz * c + dy * s);
  }
}
function solveArms(W: Layout) {
  const b = W.body;
  W.elbowL = solveTwoBone(W.shoulderL, W.wristL, b.upperArm, b.forearm, v(-0.35, -1, -0.25));
  W.elbowR = solveTwoBone(W.shoulderR, W.wristR, b.upperArm, b.forearm, v(0.35, -1, -0.25));
}
function solveLegs(W: Layout) {
  const b = W.body;
  W.kneeL = solveTwoBone(W.hipL, W.ankleL, b.thigh, b.shank, v(0, 0.4, 1));
  W.kneeR = solveTwoBone(W.hipR, W.ankleR, b.thigh, b.shank, v(0, 0.4, 1));
}
function refresh(W: Layout) {
  const r = W.results;
  r.seatHeight = W.seatH;
  r.deskHeight = W.deskH;
  r.armrestHeight = W.armrestH;
  r.kneeAngle = angleAt(W.kneeR, W.hipR, W.ankleR);
  r.hipAngle = angleAt(W.hip, W.shoulder, v(0, W.kneeR.y, W.kneeR.z));
  r.elbowAngleL = angleAt(W.elbowL, W.shoulderL, W.wristL);
  r.elbowAngleR = angleAt(W.elbowR, W.shoulderR, W.wristR);
  r.monitorDistance = Math.hypot(W.screen.center.x - W.eye.x, W.screen.center.y - W.eye.y, W.screen.center.z - W.eye.z);
}

function wrongPose(L: Layout, hi: Hi): { L: Layout; msg: string } | null {
  const W: Layout = structuredClone(L);
  const H = W.body.H;
  let msg = '';
  switch (hi) {
    case 'seat': {
      const d = -10;
      W.seatH += d; W.armrestH += d;
      move(W, [...HIPS, ...UPPER], v(0, d, 0));
      solveLegs(W); solveArms(W);
      msg = 'Seat too low: knees above hips';
      break;
    }
    case 'back':
    case 'final': {
      move(W, HIPS, v(0, -1.5, 7)); // hips slide forward
      move(W, UPPER, v(0, -1.5, 7));
      lean(W, 20);
      move(W, ['eye'], v(0, -0.01 * H, 0.025 * H)); // head pokes forward
      solveLegs(W); solveArms(W);
      if (hi === 'final') { W.screen.center = add(W.screen.center, v(0, -14, 0)); W.screen.tilt = 0; }
      msg = hi === 'final' ? 'Slumped, screen low' : 'Slumped: lower back off the support';
      break;
    }
    case 'arms': {
      W.armrestH += 9;
      move(W, ['shoulderL', 'shoulderR', 'shoulder'], v(0, 4, 0));
      move(W, ['elbowL', 'elbowR'], v(0, 8, 0));
      msg = 'Armrests too high: shoulders shrug';
      break;
    }
    case 'desk': {
      const d = 9;
      W.deskH += d;
      move(W, ['wristL', 'wristR', 'mouse'], v(0, d, 0));
      W.kb.wasd = add(W.kb.wasd, v(0, d, 0));
      move(W, ['shoulderL', 'shoulderR', 'shoulder'], v(0, 3, 0));
      solveArms(W);
      msg = 'Desk too high: shoulders and wrists lift';
      break;
    }
    case 'dist': {
      const d = -14;
      W.seatFrontZ += d;
      move(W, [...HIPS, ...UPPER, 'kneeL', 'kneeR', 'ankleL', 'ankleR'], v(0, 0, d));
      lean(W, 16);
      solveArms(W);
      W.results.chestToEdge += -d - 0.12 * H * Math.sin(rad(16));
      msg = 'Too far back: reaching and leaning';
      break;
    }
    case 'kb': {
      W.kb.angle = 0;
      W.kb.wasd = add(W.kb.wasd, v(7, 0, 0));
      W.wristL = add(W.wristL, v(7, 0, 0));
      W.results.wasdLeftOfCenter -= 7;
      solveArms(W);
      msg = 'Flat and central: blocks the mouse swing';
      break;
    }
    case 'mouse': {
      const d = 15;
      W.mouse = add(W.mouse, v(d, 0, 0));
      W.wristR = add(W.wristR, v(d, 0, 0));
      W.results.handSeparation += d;
      W.results.mouseRightOfCenter += d;
      solveArms(W);
      msg = 'Mouse too far out: shoulder strain';
      break;
    }
    case 'mondist': {
      const near = 36;
      const c = W.screen.center, e = W.eye;
      const k = near / Math.hypot(c.x - e.x, c.y - e.y, c.z - e.z);
      W.screen.center = add(e, scale(sub(c, e), k));
      msg = 'Too close: HUD corners out of view';
      break;
    }
    case 'monh': {
      W.screen.center = add(W.screen.center, v(0, -16, 0));
      W.screen.tilt = 0;
      W.results.screenBottomAboveDesk -= 16;
      W.results.monitorTilt = 0;
      move(W, ['eye'], v(0, -0.012 * H, 0.02 * H)); // neck bends to look down
      msg = 'Screen too low: neck bends down';
      break;
    }
    default:
      return null;
  }
  refresh(W);
  return { L: W, msg };
}

// ------------------------------------------------------------------ side
function sideView(L: Layout, hi: Hi) {
  const s = new Svg(side);
  const b = L.body, H = b.H, r = L.results;
  const f = (cm: number) => fmtLen(cm);
  const on = (k: Hi | Hi[]) => ((Array.isArray(k) ? k : [k]).includes(hi) ? ' hi' : '');

  // chair
  const seatBack = L.seatFrontZ - L.seatDepth;
  const seatMid = (seatBack + L.seatFrontZ) / 2;
  const recl = ((L.backrestAngle - 90) * Math.PI) / 180;
  const backH = Math.max(70, L.shoulder.y - L.seatH + 30);
  const bb = v(0, L.seatH + 1, seatBack - 3.5);
  const bt = v(0, bb.y + backH * Math.cos(recl), bb.z - backH * Math.sin(recl));
  const desk = L.deskEdgeZ;
  const deskDepth = Math.max(r.deskDepthMin + 4, 70);
  const sc = L.screen;
  s.fit(v(0, 0, bt.z - 6), v(0, 0, sc.center.z + 16), v(0, L.eye.y + 0.08 * H, 0), v(0, sc.center.y + sc.h / 2, 0));

  s.line(v(0, 0, bt.z - 10), v(0, 0, sc.center.z + 22), 'floor');
  // base, post
  s.line(v(0, 3, seatMid - 28), v(0, 3, seatMid + 28), 'furn', 3);
  s.line(v(0, 4, seatMid), v(0, L.seatH - 8, seatMid), 'furn', 3.2);
  // backrest + lumbar
  s.line(bb, bt, `furn back${on('back')}`, 7);
  const lum = v(0, bb.y + L.lumbarAboveSeat * Math.cos(recl), bb.z - L.lumbarAboveSeat * Math.sin(recl) + 5);
  s.circle(lum, 4.2, `furn-fill${on('back')}`);
  // seat
  s.poly([v(0, L.seatH, seatBack), v(0, L.seatH, L.seatFrontZ), v(0, L.seatH - 7, L.seatFrontZ), v(0, L.seatH - 7, seatBack)], `furn-fill${on('seat')}`);
  // armrest
  s.line(v(0, L.armrestH, seatMid - 9), v(0, L.armrestH, seatMid + 15), 'furn', 2.5);
  // footrest
  if (L.footrest > 0.5) s.poly([v(0, 0, L.ankleR.z - 18), v(0, L.footrest, L.ankleR.z - 18), v(0, L.footrest, L.ankleR.z + 20), v(0, 0, L.ankleR.z + 20)], 'furn-fill hi');

  // desk
  s.poly([v(0, L.deskH, desk), v(0, L.deskH, desk + deskDepth), v(0, L.deskH - 2.5, desk + deskDepth), v(0, L.deskH - 2.5, desk)], `furn-fill${on(['desk', 'dist'])}`);
  s.line(v(0, 0, desk + deskDepth / 2), v(0, L.deskH - 2.5, desk + deskDepth / 2), 'furn', 3);
  // keyboard + mouse on desk
  const kbFront = desk + r.kbFromEdge;
  s.poly([v(0, L.deskH, kbFront), v(0, L.deskH + 3, kbFront + 1), v(0, L.deskH + 3, kbFront + L.kb.d), v(0, L.deskH, kbFront + L.kb.d)], 'furn-fill');

  // monitor
  const g = (sc.tilt * Math.PI) / 180;
  const half = sc.h / 2;
  const mt = v(0, sc.center.y + half * Math.cos(g), sc.center.z + half * Math.sin(g));
  const mb = v(0, sc.center.y - half * Math.cos(g), sc.center.z - half * Math.sin(g));
  s.line(mt, mb, `furn mon${on(['monh', 'mondist'])}`, 2.6);
  s.line(v(0, L.deskH, sc.center.z + 6), v(0, sc.center.y, sc.center.z + 6), 'furn', 2.4);
  s.line(v(0, L.deskH + 0.6, sc.center.z - 4), v(0, L.deskH + 0.6, sc.center.z + 14), 'furn', 1.6);

  // body (right side, nearest the viewer)
  const t = (a: Vec3, c: Vec3, w: number, cls = 'body') => s.line(a, c, cls, w);
  const foot = v(0, L.ankleR.y - b.footH, L.ankleR.z + b.footLen * 0.75);
  const heel = v(0, L.ankleR.y - b.footH * 0.6, L.ankleR.z - 0.03 * H);
  t(heel, foot, 0.04 * H, 'body shoe');
  t(L.ankleR, L.kneeR, 0.055 * H * b.soft);
  t(L.kneeR, L.hipR, 0.08 * H * b.soft, `body${on('seat')}`);
  const torsoW = 0.13 * H * b.soft;
  const tm = v(0, (L.hip.y + L.shoulder.y) / 2, (L.hip.z + L.shoulder.z) / 2 + 0.015 * H);
  t(v(0, L.hip.y - 0.02 * H, L.hip.z - 0.01 * H), tm, torsoW, 'body shirt');
  t(tm, v(0, L.shoulder.y, L.shoulder.z), torsoW * 0.92, 'body shirt');
  const headC = v(0, L.eye.y + 0.012 * H, L.eye.z - 0.045 * H);
  t(v(0, L.shoulder.y, L.shoulder.z + 0.005 * H), v(0, headC.y - 0.05 * H, headC.z - 0.01 * H), 0.05 * H);
  s.circle(headC, 0.058 * H, 'head');
  s.circle(v(0, L.eye.y, L.eye.z), 0.8, 'eye');
  t(L.shoulderR, L.elbowR, 0.045 * H, 'body shirt');
  t(L.elbowR, L.wristR, 0.036 * H, `body${on('desk')}`);
  t(L.wristR, v(0, L.mouse.y + 3, L.mouse.z + 4), 0.026 * H);

  // annotations
  if (hi === 'seat' || hi === 'final') s.dim(v(0, 0, L.seatFrontZ + 3), v(0, L.seatH, L.seatFrontZ + 3), f(r.seatHeight), 'start', 3);
  if (hi === 'seat' || hi === 'final') s.text(L.kneeR, `${Math.round(r.kneeAngle)}°`, 'lbl ang', 'start', 5, -5);
  if (hi === 'back') {
    s.dim(v(0, L.seatH, bb.z - 9), v(0, L.seatH + L.lumbarAboveSeat, bb.z - 9), f(r.lumbarHeight), 'end', -3);
    s.text(L.hip, `hip ${Math.round(r.hipAngle)}°`, 'lbl ang', 'start', 6, 8);
    s.text(bt, `${Math.round(r.backrestAngle)}°`, 'lbl ang', 'end', -5, 4);
  }
  if (hi === 'desk' || hi === 'final') {
    s.dim(v(0, 0, desk + deskDepth - 6), v(0, L.deskH, desk + deskDepth - 6), f(r.deskHeight), 'end', -3);
    s.text(L.elbowR, `${Math.round(r.elbowAngleR)}°`, 'lbl ang', 'end', -4, 10);
  }
  if (hi === 'dist') {
    const az = desk - Math.max(r.chestToEdge, 0);
    const y = L.deskH - 9;
    s.dim(v(0, y, az), v(0, y, desk), f(Math.max(r.chestToEdge, 0)), 'middle', 0, 9);
  }
  if (hi === 'mondist' || hi === 'final') {
    s.line(L.eye, sc.center, 'sight');
    if (hi === 'mondist') s.text(v(0, (L.eye.y + sc.center.y) / 2, (L.eye.z + sc.center.z) / 2), f(r.monitorDistance), 'lbl hi', 'middle', 0, -5);
  }
  if (hi === 'monh') {
    s.line(L.eye, v(0, L.eye.y, mt.z + 4), 'sight');
    s.text(v(0, L.eye.y, mt.z + 4), 'eye level', 'lbl', 'start', 2, 2.5);
    s.dim(v(0, L.deskH, mb.z - 6), v(0, mb.y, mb.z - 6), f(r.screenBottomAboveDesk), 'end', -3);
    s.text(mb, `tilt ${Math.round(r.monitorTilt)}°`, 'lbl ang', 'start', 4, 6);
  }
  if (hi === 'final') s.text(L.hip, `${Math.round(r.hipAngle)}°`, 'lbl ang', 'start', 6, 8);
  s.pad = 8; s.label = 'Side view of your sitting posture';
  return s;
}

// ------------------------------------------------------------------ top
function topView(L: Layout, hi: Hi) {
  const s = new Svg(top);
  const r = L.results, b = L.body, H = b.H;
  const f = (cm: number) => fmtLen(cm);
  const desk = L.deskEdgeZ;
  const kb = L.kb;
  const a = (kb.angle * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  const corner = (lx: number, lz: number) => v(kb.wasd.x + lx * ca - lz * sa, 0, kb.wasd.z + lx * sa + lz * ca);
  const L0 = -kb.wasdLocal.x, F0 = -kb.wasdLocal.z;
  const kbPts = [corner(L0, F0), corner(L0 + kb.w, F0), corner(L0 + kb.w, F0 + kb.d), corner(L0, F0 + kb.d)];
  const padL = L.pad.center.x - L.pad.w / 2, padR = L.pad.center.x + L.pad.w / 2;
  const xl = Math.min(...kbPts.map((p) => p.x), padL) - 8, xr = Math.max(...kbPts.map((p) => p.x), padR) + 8;
  s.fit(v(xl, 0, desk - 0.2 * H), v(xr, 0, Math.max(L.mouse.z, ...kbPts.map((p) => p.z)) + 14));

  // desk surface and edge
  s.poly([v(xl, 0, desk), v(xr, 0, desk), v(xr, 0, desk + 60), v(xl, 0, desk + 60)], 'desk-top');
  s.line(v(xl, 0, desk), v(xr, 0, desk), 'edge');
  // pad + swipe zone
  s.poly([v(padL, 0, L.pad.center.z - L.pad.d / 2), v(padR, 0, L.pad.center.z - L.pad.d / 2), v(padR, 0, L.pad.center.z + L.pad.d / 2), v(padL, 0, L.pad.center.z + L.pad.d / 2)], 'pad');
  s.poly([v(L.mouse.x - L.swipeNeed, 0, L.mouse.z - 6.5), v(L.mouse.x, 0, L.mouse.z - 6.5), v(L.mouse.x, 0, L.mouse.z + 6.5), v(L.mouse.x - L.swipeNeed, 0, L.mouse.z + 6.5)], 'swipe');
  s.poly(kbPts, `furn-fill${hi === 'kb' ? ' hi' : ''}`);
  // mouse
  s.ellipse(L.mouse, 3.2, 6, `furn-fill${hi === 'mouse' ? ' hi' : ''}`);

  // shoulders, arms, head
  const sh = (p: Vec3) => v(p.x, 0, p.z);
  s.line(sh(L.shoulderL), sh(L.shoulderR), 'body shirt', 0.1 * H);
  s.line(sh(L.shoulderL), sh(L.elbowL), 'body shirt', 0.045 * H);
  s.line(sh(L.shoulderR), sh(L.elbowR), 'body shirt', 0.045 * H);
  s.line(sh(L.elbowL), sh(L.wristL), 'body', 0.036 * H);
  s.line(sh(L.elbowR), sh(L.wristR), 'body', 0.036 * H);
  s.line(sh(L.wristL), sh(kb.wasd), 'body', 0.04 * H);
  s.line(sh(L.wristR), sh(L.mouse), 'body', 0.04 * H);
  s.circle(v(0, 0, L.eye.z - 0.045 * H), 0.05 * H, 'head');
  s.line(v(0, 0, desk - 0.2 * H), v(0, 0, desk + 50), 'centre');
  s.text(v(0, 0, desk - 0.2 * H), 'centre line', 'lbl', 'start', 2, -1);

  if (hi === 'kb') {
    const kbFront = desk + r.kbFromEdge;
    s.dim(v(kb.wasd.x, 0, desk), v(kb.wasd.x, 0, kbFront), f(r.kbFromEdge), 'end', -4);
    s.text(kbPts[2], kb.angle ? `${Math.round(kb.angle)}°` : 'flat', 'lbl ang', 'start', 3, 0);
    s.dim(v(kb.wasd.x, 0, desk - 6), v(0, 0, desk - 6), f(r.wasdLeftOfCenter), 'middle', 0, 7);
  }
  if (hi === 'mouse') {
    s.dim(v(L.mouse.x + 8, 0, desk), v(L.mouse.x + 8, 0, L.mouse.z), f(r.mouseFromEdge), 'start', 3);
    const y = Math.max(L.mouse.z, ...kbPts.map((p) => p.z)) + 8;
    s.fit(v(kb.wasd.x, 0, y + 9)); // room for the label above the line
    s.dim(v(kb.wasd.x, 0, y), v(L.mouse.x, 0, y), `hands ${f(r.handSeparation)}`, 'middle', 0, -5);
    s.text(v(L.mouse.x - L.swipeNeed / 2, 0, L.mouse.z - 6.5), '180° swing', 'lbl', 'middle', 0, 7);
  }
  s.pad = 6; s.label = 'Top view of your keyboard and mouse';
  return s;
}

// ------------------------------------------------------------------ back
function backView(L: Layout) {
  const s = new Svg(back);
  const r = L.results, b = L.body, H = b.H;
  const f = (cm: number) => fmtLen(cm);
  const sw = L.seatWidth / 2;
  const deskL = Math.min(L.kb.wasd.x - 30, -60), deskR = Math.max(L.mouse.x + 30, 60);
  s.fit(v(deskL, 0, 0), v(deskR, 0, 0), v(0, L.eye.y + 0.08 * H, 0));
  s.line(v(deskL - 6, 0, 0), v(deskR + 6, 0, 0), 'floor');
  // desk (behind the player)
  s.poly([v(deskL, L.deskH, 0), v(deskR, L.deskH, 0), v(deskR, L.deskH - 2.5, 0), v(deskL, L.deskH - 2.5, 0)], 'furn-fill');
  s.line(v(deskL + 6, 0, 0), v(deskL + 6, L.deskH - 2.5, 0), 'furn', 3);
  s.line(v(deskR - 6, 0, 0), v(deskR - 6, L.deskH - 2.5, 0), 'furn', 3);
  // legs and feet
  for (const [hip, knee, ank] of [[L.hipL, L.kneeL, L.ankleL], [L.hipR, L.kneeR, L.ankleR]]) {
    s.line(hip, knee, 'body', 0.08 * H * b.soft);
    s.line(knee, ank, 'body', 0.055 * H);
  }
  // chair seat, post, armrests
  s.poly([v(-sw, L.seatH, 0), v(sw, L.seatH, 0), v(sw, L.seatH - 7, 0), v(-sw, L.seatH - 7, 0)], 'furn-fill');
  s.line(v(0, 4, 0), v(0, L.seatH - 7, 0), 'furn', 3.2);
  s.line(v(-30, 3, 0), v(30, 3, 0), 'furn', 3);
  // torso, arms, head
  s.poly([v(-b.hipBreadth / 2, L.seatH, 0), v(b.hipBreadth / 2, L.seatH, 0), v(b.shoulderHalf + 4, L.shoulder.y + 2, 0), v(-b.shoulderHalf - 4, L.shoulder.y + 2, 0)], 'body-fill shirt');
  for (const [shp, el, wr] of [[L.shoulderL, L.elbowL, L.wristL], [L.shoulderR, L.elbowR, L.wristR]]) {
    s.line(shp, el, 'body shirt', 0.045 * H);
    s.line(el, wr, 'body', 0.036 * H);
  }
  s.line(v(0, L.shoulder.y, 0), v(0, L.eye.y - 0.04 * H, 0), 'body', 0.05 * H);
  s.circle(v(0, L.eye.y + 0.012 * H, 0), 0.05 * H, 'head');
  for (const sx of [-1, 1]) {
    const x = sx * (sw + 3);
    s.line(v(x, L.seatH - 7, 0), v(x, L.armrestH - 2.5, 0), 'furn', 2.4);
    s.poly([v(x - 3.5, L.armrestH, 0), v(x + 3.5, L.armrestH, 0), v(x + 3.5, L.armrestH - 2.5, 0), v(x - 3.5, L.armrestH - 2.5, 0)], 'furn-fill hi');
  }
  const x = sw + 10;
  s.dim(v(x, 0, 0), v(x, L.armrestH, 0), f(r.armrestHeight), 'start', 3);
  s.line(v(-sw - 12, L.deskH, 0), v(sw + 12, L.deskH, 0), 'sight');
  s.text(v(-sw - 12, L.deskH, 0), 'desk top', 'lbl', 'end', -2, 2.5);
  s.pad = 8; s.label = 'View from behind: armrest height';
  return s;
}
