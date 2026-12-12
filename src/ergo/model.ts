// Ergonomic model: turns body measurements + gear into a full seated
// workstation layout. All lengths are centimetres, angles degrees.
//
// Coordinate frame (used by the 3D scene too):
//   x → player's right, y → up (floor = 0), z → forward toward the monitor.
//   Origin in x/z is the midpoint between the hip joints.
//
// Segment proportions follow Drillis & Contini (1966) and seated
// anthropometry tables (ANSUR II / Pheasant "Bodyspace"); soft-tissue
// sizes scale with BMI. The numbers are estimates meant as a starting
// point you fine-tune by feel, not a medical fitting.

export type AimStyle = 'arm' | 'hybrid' | 'wrist';
export type Posture = 'forward' | 'upright' | 'recline';
export type KbSize = 'full' | 'tkl' | '75' | '60';
export type Aspect = '16:9' | '16:10' | '21:9';
export type EyeLine = 'top' | 'third' | 'center';
export type DeskMode = 'adjustable' | 'fixed';

export interface Inputs {
  height: number; // standing height, barefoot
  weight: number; // kg
  inseam: number; // floor to crotch, barefoot
  torso: number; // seated shoulder height: seat surface → top of shoulder (acromion)
  arm: number; // top of shoulder (acromion) → wrist crease, arm straight
  autoInseam: boolean;
  autoTorso: boolean;
  autoArm: boolean;
  shoe: number; // shoe sole thickness (0 = socks / barefoot)
  style: AimStyle;
  posture: Posture;
  monitorIn: number; // diagonal, inches
  aspect: Aspect;
  eyeLine: EyeLine;
  screenAngle: number; // horizontal visual angle the screen should fill
  sens: number; // Overwatch in-game sensitivity
  dpi: number;
  kb: KbSize;
  deskMode: DeskMode;
  fixedDesk: number; // desk surface height if not adjustable
  deskThickness: number;
}

export const DEFAULT_INPUTS: Inputs = {
  height: 178,
  weight: 75,
  inseam: 82,
  torso: 60,
  arm: 59,
  autoInseam: true,
  autoTorso: true,
  autoArm: true,
  shoe: 0,
  style: 'hybrid',
  posture: 'upright',
  monitorIn: 24.5,
  aspect: '16:9',
  eyeLine: 'top',
  screenAngle: 46,
  sens: 5,
  dpi: 800,
  kb: 'tkl',
  deskMode: 'adjustable',
  fixedDesk: 74,
  deskThickness: 2.5,
};

/**
 * Best-practice bundles. A preset sets posture and screen placement only;
 * body measurements, aim style, sensitivity and gear stay as entered.
 */
export interface Preset {
  id: 'ergonomic' | 'competitive' | 'long';
  name: string;
  blurb: string;
  values: Pick<Inputs, 'posture' | 'eyeLine' | 'screenAngle'>;
}
export const PRESETS: Preset[] = [
  {
    id: 'ergonomic',
    name: 'Ergonomic standard',
    blurb: 'Office ergonomics guidance (ISO 9241-5, BIFMA): sit upright against the backrest, forearms level, top of the screen at eye level.',
    values: { posture: 'upright', eyeLine: 'top', screenAngle: 46 },
  },
  {
    id: 'competitive',
    name: 'Competitive',
    blurb: 'Esports style: lean in from the hips and pull the screen a little nearer so targets read bigger, top edge still at eye level. Best for ranked and scrims.',
    values: { posture: 'forward', eyeLine: 'top', screenAngle: 52 },
  },
  {
    id: 'long',
    name: 'Long sessions',
    blurb: 'Reclined against the backrest, screen top at eye level and set further back. Eases neck and eye strain over hours of play.',
    values: { posture: 'recline', eyeLine: 'top', screenAngle: 42 },
  },
];
export function matchPreset(i: Inputs): Preset | null {
  return PRESETS.find((p) => p.values.posture === i.posture && p.values.eyeLine === i.eyeLine && p.values.screenAngle === i.screenAngle) ?? null;
}

/** Population-average estimates from standing height. */
export function estimateFromHeight(h: number) {
  return {
    inseam: round1(0.462 * h),
    torso: round1(0.338 * h),
    arm: round1(0.332 * h),
  };
}

/** Overwatch yaw is 0.0066° per count per sensitivity point. */
export const OW_YAW = 0.0066;
export function cmPer360(sens: number, dpi: number) {
  return (360 / (sens * dpi * OW_YAW)) * 2.54;
}

export interface Vec3 { x: number; y: number; z: number }
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export const KEYBOARDS: Record<KbSize, { name: string; w: number; d: number; wasdFromLeft: number }> = {
  full: { name: 'Full size', w: 44, d: 14, wasdFromLeft: 6.2 },
  tkl: { name: 'TKL (87%)', w: 36, d: 14, wasdFromLeft: 6.2 },
  '75': { name: '75%', w: 31.5, d: 13, wasdFromLeft: 6.2 },
  '60': { name: '60%', w: 29.5, d: 10.5, wasdFromLeft: 6.2 },
};
/** Distance from the keyboard's front edge to the centre of the WASD cluster. */
const WASD_FROM_FRONT = 5.5;
const KB_HEIGHT = 3.2; // keycap top above desk (avg low-profile-ish board)
const PAD_T = 0.4; // mousepad thickness
const MOUSE = { w: 6.4, l: 12.2, h: 4 };

export interface Body {
  H: number;
  bmi: number;
  soft: number; // soft-tissue scale (1 = average build)
  footH: number; // ankle joint above sole
  footLen: number;
  thigh: number;
  shank: number;
  popliteal: number; // seated popliteal height, barefoot
  thighThick: number;
  hipAboveSeat: number;
  hipHalf: number; // half distance between hip joints
  hipBreadth: number; // seated hip breadth (soft tissue)
  torsoSeg: number; // hip-joint centre → shoulder-joint centre
  shoulderHalf: number; // half distance between shoulder joints
  biacromial: number;
  upperArm: number;
  forearm: number;
  hand: number;
  forearmR: number;
  buttockBack: number; // buttock surface behind hip joint
  abdomenFront: number; // abdomen surface in front of hip joint (seated, upright)
  chestDepth: number;
  buttockKnee: number;
  neckToEye: number; // shoulder-joint level → eye level
  eyeForward: number; // eye ahead of shoulder line
  headR: number;
}

export interface Layout {
  body: Body;
  // joints
  hip: Vec3; // midpoint
  hipL: Vec3; hipR: Vec3;
  kneeL: Vec3; kneeR: Vec3;
  ankleL: Vec3; ankleR: Vec3;
  shoulder: Vec3; // midpoint
  shoulderL: Vec3; shoulderR: Vec3;
  elbowL: Vec3; elbowR: Vec3;
  wristL: Vec3; wristR: Vec3;
  eye: Vec3;
  lean: number; // torso lean, + forward
  // furniture
  seatH: number;
  idealSeatH: number;
  idealDeskH: number;
  deskH: number;
  footrest: number;
  deskEdgeZ: number;
  armrestH: number; // above floor
  seatDepth: number;
  seatWidth: number;
  seatFrontZ: number;
  backrestAngle: number; // from horizontal seat, e.g. 100°
  lumbarAboveSeat: number;
  // peripherals
  kb: { size: KbSize; w: number; d: number; angle: number; wasd: Vec3; center: Vec3; wasdLocal: { x: number; z: number }; flatFits: boolean; fits: boolean };
  mouse: Vec3;
  pad: { w: number; d: number; center: Vec3; name: string };
  swipeNeed: number;
  cm360: number;
  // monitor
  screen: { w: number; h: number; center: Vec3; tilt: number; dist: number; gaze: number; hAngle: number; bottomAboveDesk: number; topVsEye: number };
  // headline measurements
  results: Results;
  warnings: string[];
}

export interface Results {
  seatHeight: number;
  deskHeight: number;
  footrest: number;
  armrestHeight: number;
  eyeHeight: number;
  eyeAboveDesk: number;
  monitorDistance: number; // eye → screen centre
  monitorFromEdge: number; // desk edge → screen surface
  screenTopVsEye: number; // + = above eye
  screenBottomAboveDesk: number;
  monitorTilt: number;
  gaze: number;
  screenAngle: number;
  kbFromEdge: number; // desk edge → keyboard front edge (at WASD)
  wasdFromEdge: number;
  mouseFromEdge: number; // desk edge → mouse centre
  handSeparation: number; // WASD centre ↔ mouse centre
  mouseRightOfCenter: number;
  wasdLeftOfCenter: number;
  kbAngle: number;
  kbShiftFlat: number; // how far left a flat keyboard would have to move instead
  chestToEdge: number;
  seatDepth: number;
  seatWidth: number;
  lumbarHeight: number;
  backrestAngle: number;
  kneeAngle: number;
  hipAngle: number;
  elbowAngleL: number;
  elbowAngleR: number;
  thighClearance: number;
  deskDepthMin: number;
  deskWidthMin: number;
  cm360: number;
  padWidth: number;
  padName: string;
}

const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
function round1(x: number) { return Math.round(x * 10) / 10; }

export function sub(a: Vec3, b: Vec3): Vec3 { return v(a.x - b.x, a.y - b.y, a.z - b.z); }
export function add(a: Vec3, b: Vec3): Vec3 { return v(a.x + b.x, a.y + b.y, a.z + b.z); }
export function scale(a: Vec3, s: number): Vec3 { return v(a.x * s, a.y * s, a.z * s); }
export function len(a: Vec3) { return Math.hypot(a.x, a.y, a.z); }
export function norm(a: Vec3): Vec3 { const l = len(a) || 1; return scale(a, 1 / l); }
export function dot(a: Vec3, b: Vec3) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function angleAt(p: Vec3, a: Vec3, b: Vec3) {
  const u = norm(sub(a, p)), w = norm(sub(b, p));
  return deg(Math.acos(clamp(dot(u, w), -1, 1)));
}

/** Two-bone IK: returns the middle joint for root S reaching target T. */
export function solveTwoBone(S: Vec3, T: Vec3, a: number, b: number, pole: Vec3): Vec3 {
  const toT = sub(T, S);
  const d = clamp(len(toT), Math.abs(a - b) + 0.01, a + b - 0.01);
  const dir = norm(toT);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const p = norm(sub(pole, scale(dir, dot(pole, dir))));
  return add(S, add(scale(dir, a * cosA), scale(p, a * sinA)));
}

export function buildBody(i: Inputs): Body {
  const H = i.height;
  const est = estimateFromHeight(H);
  const inseam = i.autoInseam ? est.inseam : i.inseam;
  const torso = i.autoTorso ? est.torso : i.torso;
  const arm = i.autoArm ? est.arm : i.arm;
  const bmi = i.weight / (H / 100) ** 2;
  const fat = clamp(bmi / 22.5, 0.75, 1.9);
  const soft = Math.sqrt(fat);

  const footH = 0.039 * H;
  const hipStanding = inseam + 0.055 * H;
  const leg = hipStanding - footH;
  const thigh = leg * 0.5;
  const shank = leg * 0.5;
  const popliteal = shank + footH - 0.026 * H;
  const hipAboveSeat = 0.053 * H * Math.sqrt(soft);
  const torsoSeg = torso - hipAboveSeat - 0.02 * H;
  const biacromial = 0.23 * H * fat ** 0.15;
  const buttockBack = 0.075 * H * soft;
  return {
    H, bmi, soft,
    footH,
    footLen: 0.152 * H,
    thigh, shank, popliteal,
    thighThick: 0.088 * H * soft,
    hipAboveSeat,
    hipHalf: 0.05 * H,
    hipBreadth: 0.21 * H * fat ** 0.8,
    torsoSeg,
    shoulderHalf: biacromial / 2 - 0.012 * H,
    biacromial,
    // acromion→elbow minus the humeral head offset below the acromion
    upperArm: arm * 0.56 - 0.02 * H,
    forearm: arm * 0.44,
    hand: 0.108 * H,
    forearmR: 0.017 * H * soft,
    buttockBack,
    abdomenFront: -buttockBack + 0.135 * H * fat,
    chestDepth: 0.135 * H * soft,
    buttockKnee: buttockBack + thigh + 0.03 * H,
    neckToEye: 0.134 * H,
    eyeForward: 0.05 * H,
    headR: 0.058 * H,
  };
}

const STYLE = {
  // upper-arm forward flexion, desk edge position along forearm,
  // left/right hand spread relative to shoulder joints
  arm: { flex: 22, edgeAlong: 0.25, spreadL: 0.95, spreadR: 1.25 },
  hybrid: { flex: 16, edgeAlong: 0.55, spreadL: 0.9, spreadR: 1.1 },
  wrist: { flex: 10, edgeAlong: 0.82, spreadL: 0.85, spreadR: 1.0 },
} as const;

// lean: torso angle from vertical (+ forward). Backrest matches the lean
// when you sit back into it.
const POSTURE = {
  forward: { lean: 6, backrest: 98 },
  upright: { lean: -8, backrest: 98 },
  recline: { lean: -18, backrest: 108 },
} as const;

export function screenSize(diagIn: number, aspect: Aspect) {
  const [aw, ah] = aspect.split(':').map(Number);
  const diag = diagIn * 2.54;
  const k = diag / Math.hypot(aw, ah);
  return { w: aw * k, h: ah * k };
}

export function compute(i: Inputs, fmtCm: (cm: number) => string = defaultFmt): Layout {
  const b = buildBody(i);
  const H = b.H;
  const st = STYLE[i.style];
  const po = POSTURE[i.posture];
  const warnings: string[] = [];

  // ---------- chair & legs ----------
  const idealSeatH = b.popliteal + i.shoe - 1;
  const hipY0 = idealSeatH + b.hipAboveSeat; // relative to ideal seat

  // ---------- torso & head ----------
  const lean = po.lean;
  const torsoDir = v(0, Math.cos(rad(lean)), Math.sin(rad(lean)));
  const headLean = lean * 0.4;
  const shoulderRel = scale(torsoDir, b.torsoSeg); // from hip
  const eyeRel = add(shoulderRel, v(0, b.neckToEye * Math.cos(rad(headLean)), b.eyeForward + b.neckToEye * Math.sin(rad(headLean))));

  // ---------- arms → ideal desk ----------
  const flex = rad(st.flex);
  const elbowRelY = shoulderRel.y - b.upperArm * Math.cos(flex);
  const idealDeskH = hipY0 + elbowRelY - b.forearmR - PAD_T;

  // ---------- fixed desk: shift chair to match ----------
  let seatH = idealSeatH;
  let footrest = 0;
  let deskH = idealDeskH;
  if (i.deskMode === 'fixed') {
    deskH = i.fixedDesk;
    const delta = deskH - idealDeskH;
    seatH = idealSeatH + delta;
    if (delta > 0.5) footrest = delta;
    if (delta < -2) {
      warnings.push(`Your desk is ${fmtCm(-delta)} lower than ideal, so the seat drops by the same amount to keep elbows level with it. Knees will sit above your hips. A keyboard tray or an adjustable desk fixes this.`);
    }
  }

  const floorY = footrest; // where the soles rest
  const hip = v(0, seatH + b.hipAboveSeat, 0);
  const hipL = v(-b.hipHalf, hip.y, 0), hipR = v(b.hipHalf, hip.y, 0);
  const shankTilt = rad(8);
  const ankleY = floorY + i.shoe + b.footH;
  const kneeY = ankleY + b.shank * Math.cos(shankTilt);
  const dyThigh = clamp(kneeY - hip.y, -b.thigh * 0.9, b.thigh * 0.9);
  const kneeZ = Math.sqrt(b.thigh ** 2 - dyThigh ** 2);
  const ankleZ = kneeZ + b.shank * Math.sin(shankTilt);
  const kneeL = v(-b.hipHalf - 1, hip.y + dyThigh, kneeZ), kneeR = v(b.hipHalf + 1, hip.y + dyThigh, kneeZ);
  const ankleL = v(-b.hipHalf - 2, ankleY, ankleZ), ankleR = v(b.hipHalf + 2, ankleY, ankleZ);

  const shoulder = add(hip, shoulderRel);
  const shoulderL = v(-b.shoulderHalf, shoulder.y, shoulder.z);
  const shoulderR = v(b.shoulderHalf, shoulder.y, shoulder.z);
  const eye = add(hip, eyeRel);

  // nominal elbow (used for the layout), IK refines it later
  const elbowNomZ = shoulder.z + b.upperArm * Math.sin(flex);

  // ---------- hand targets ----------
  const xL = -b.shoulderHalf * st.spreadL;
  const xR = b.shoulderHalf * st.spreadR;
  const elbowXL = -b.shoulderHalf * 1.05, elbowXR = b.shoulderHalf * 1.08;
  const reach = (dx: number) => Math.sqrt(Math.max(b.forearm ** 2 - dx * dx, 0));
  const wristLZ = elbowNomZ + reach(xL - elbowXL) * 0.97;
  const wristRZ = elbowNomZ + reach(xR - elbowXR);
  const wristL = v(xL, deskH + KB_HEIGHT + 1.2, wristLZ);
  const wristR = v(xR, deskH + PAD_T + 2.2, wristRZ);
  const wasd = v(xL, deskH + KB_HEIGHT, wristLZ + 0.48 * b.hand);
  const mouse = v(xR, deskH + PAD_T, wristRZ + 0.36 * b.hand);

  // ---------- desk edge ----------
  const deskEdgeZ = elbowNomZ + st.edgeAlong * b.forearm;

  // IK elbows (pole: down, out, back)
  const elbowL = solveTwoBone(shoulderL, wristL, b.upperArm, b.forearm, v(-0.35, -1, -0.25));
  const elbowR = solveTwoBone(shoulderR, wristR, b.upperArm, b.forearm, v(0.35, -1, -0.25));

  // ---------- chair geometry ----------
  const seatDepth = b.buttockKnee - 0.045 * H;
  const seatBackZ = -b.buttockBack - 1;
  const seatFrontZ = seatBackZ + seatDepth;
  const seatWidth = b.hipBreadth + 6;
  const armrestH = deskH - 0.5;
  const lumbarAboveSeat = 0.12 * H;

  // abdomen front moves with lean a little
  const abdomenZ = b.abdomenFront + Math.sin(rad(lean)) * 0.12 * H;
  const chestToEdge = deskEdgeZ - abdomenZ;
  if (chestToEdge < 3) {
    const tip = i.style === 'arm'
      ? 'Hybrid aim moves the desk edge further along your forearm and frees room.'
      : 'Sit a touch more upright or angle the chair slightly toward the mouse side for room.';
    warnings.push(chestToEdge <= 0.5
      ? `At this arm position your stomach reaches the desk edge. ${tip}`
      : `Only ${fmtCm(chestToEdge)} between your stomach and the desk edge. ${tip}`);
  }

  // ---------- sensitivity & mouse space ----------
  const cm360 = cmPer360(i.sens, i.dpi);
  const swipeNeed = clamp(cm360 / 2, 8, 48); // a 180° turn to the left
  const padNeed = cm360 + MOUSE.w + 6;
  const pad = padNeed <= 32 ? { w: 32, d: 27, name: 'Medium (32×27)' }
    : padNeed <= 45 ? { w: 45, d: 40, name: 'Large (45×40)' }
    : padNeed <= 50 ? { w: 50, d: 42, name: 'XL square (50×42)' }
    : { w: 90, d: 40, name: 'Desk mat (90×40)' };
  // pad sits under the mouse, front edge never hanging off the desk
  const padCenter = v(pad.w >= 90 ? xR - 22 : xR - 2, deskH, Math.max(deskEdgeZ + pad.d / 2 + 0.5, Math.min(mouse.z + 3, deskEdgeZ + pad.d / 2 + 10)));

  // ---------- keyboard angle solver ----------
  const kbSpec = KEYBOARDS[i.kb];
  const wasdLocal = { x: kbSpec.wasdFromLeft, z: WASD_FROM_FRONT };
  const laneHalf = 6.5; // mouse + fingertips half-depth
  const swipeRect = { x0: mouse.x - swipeNeed - MOUSE.w / 2, x1: mouse.x + MOUSE.w / 2, z0: mouse.z - laneHalf, z1: mouse.z + laneHalf };
  const corners = (ang: number) => {
    const c = Math.cos(rad(ang)), s = Math.sin(rad(ang));
    const xs = [-wasdLocal.x, kbSpec.w - wasdLocal.x];
    const zs = [-wasdLocal.z, kbSpec.d - wasdLocal.z];
    const pts: { x: number; z: number }[] = [];
    for (const lx of xs) for (const lz of zs) pts.push({ x: wasd.x + lx * c - lz * s, z: wasd.z + lx * s + lz * c });
    return [pts[0], pts[2], pts[3], pts[1]];
  };
  const hits = (ang: number) => polyRectOverlap(corners(ang), swipeRect);
  let kbAngle = 0;
  const flatFits = !hits(0);
  let fits = flatFits;
  if (!flatFits) {
    for (let a = 1; a <= 70; a++) if (!hits(a)) { kbAngle = a; fits = true; break; }
    if (!fits) {
      kbAngle = 45;
      warnings.push(`Even angled 70° your ${kbSpec.name} keyboard sits in the mouse's swipe path (${fmtCm(swipeNeed)} needed for a 180°). Use a smaller board, push the keyboard further left, or raise sensitivity.`);
    }
  }
  if (fits && !flatFits && kbAngle > 40) warnings.push(`A ${kbAngle}° keyboard angle is steep. A 60–75% board would let you run it flatter.`);
  const kbShiftFlat = flatFits ? 0 : Math.max(...corners(0).map((p) => p.x)) - swipeRect.x0;
  const kbCenterLocal = { x: kbSpec.w / 2 - wasdLocal.x, z: kbSpec.d / 2 - wasdLocal.z };
  const ca = Math.cos(rad(kbAngle)), sa = Math.sin(rad(kbAngle));
  const kbCenter = v(wasd.x + kbCenterLocal.x * ca - kbCenterLocal.z * sa, deskH, wasd.z + kbCenterLocal.x * sa + kbCenterLocal.z * ca);

  // ---------- monitor ----------
  const scr = screenSize(i.monitorIn, i.aspect);
  const refW = i.aspect === '21:9' ? (scr.h * 16) / 9 : scr.w;
  let dist = refW / 2 / Math.tan(rad(i.screenAngle / 2));
  dist = clamp(dist, 45, 120);
  const eyeAboveCentreFrac = i.eyeLine === 'top' ? 0.5 : i.eyeLine === 'third' ? 1 / 6 : 0;
  const gaze = deg(Math.atan((scr.h * eyeAboveCentreFrac) / dist));
  const g = rad(gaze);
  const center = v(0, eye.y - dist * Math.sin(g), eye.z + dist * Math.cos(g));
  const halfH = scr.h / 2;
  const topY = center.y + halfH * Math.cos(g);
  const bottomY = center.y - halfH * Math.cos(g);
  const bottomAboveDesk = bottomY - deskH;
  const topVsEye = topY - eye.y;
  if (bottomAboveDesk < 1) warnings.push(`At this distance the screen's bottom edge would sit ${bottomAboveDesk < 0 ? 'below' : 'on'} the desk. Lower the eye line setting or sit further back.`);
  if (bottomAboveDesk > 30) warnings.push(`The screen needs to be ${fmtCm(bottomAboveDesk)} above the desk, more than most stands reach. Use a monitor arm or a riser.`);
  const screenFrontZ = center.z - halfH * Math.sin(g);
  const monitorFromEdge = screenFrontZ - deskEdgeZ;
  const deskDepthMin = center.z + 22 - deskEdgeZ;
  const kbPts = corners(kbAngle);
  const leftMost = Math.min(...kbPts.map((p) => p.x), padCenter.x - pad.w / 2);
  const rightMost = Math.max(...kbPts.map((p) => p.x), padCenter.x + pad.w / 2);
  const deskWidthMin = Math.max(rightMost - leftMost + 10, scr.w + 10);

  const hAngle = deg(2 * Math.atan(scr.w / 2 / dist));

  // under-desk thigh clearance
  const thighTop = seatH + b.thighThick + 1.5;
  const thighClearance = deskH - i.deskThickness - thighTop;
  if (thighClearance < 2) warnings.push(`Thigh clearance under the desk is only ${fmtCm(Math.max(thighClearance, 0))}. Use a thinner desktop or remove any drawer/crossbar above your knees.`);
  if (footrest > 0.5) warnings.push(`Fixed desk: raise your seat ${fmtCm(footrest)} above ideal and use a ${fmtCm(footrest)} footrest so feet stay planted.`);

  const kneeAngle = angleAt(kneeL, hipL, ankleL);
  const hipAngle = angleAt(hip, shoulder, v(0, kneeL.y, kneeL.z));
  const elbowAngleL = angleAt(elbowL, shoulderL, wristL);
  const elbowAngleR = angleAt(elbowR, shoulderR, wristR);

  const kbFront = wasd.z - WASD_FROM_FRONT * Math.cos(rad(kbAngle));
  const results: Results = {
    seatHeight: seatH,
    deskHeight: deskH,
    footrest,
    armrestHeight: armrestH,
    eyeHeight: eye.y,
    eyeAboveDesk: eye.y - deskH,
    monitorDistance: dist,
    monitorFromEdge,
    screenTopVsEye: topVsEye,
    screenBottomAboveDesk: bottomAboveDesk,
    monitorTilt: gaze,
    gaze,
    screenAngle: hAngle,
    kbFromEdge: kbFront - deskEdgeZ,
    wasdFromEdge: wasd.z - deskEdgeZ,
    mouseFromEdge: mouse.z - deskEdgeZ,
    handSeparation: mouse.x - wasd.x,
    mouseRightOfCenter: mouse.x,
    wasdLeftOfCenter: -wasd.x,
    kbAngle,
    kbShiftFlat,
    chestToEdge,
    seatDepth,
    seatWidth,
    lumbarHeight: lumbarAboveSeat,
    backrestAngle: po.backrest,
    kneeAngle,
    hipAngle,
    elbowAngleL,
    elbowAngleR,
    thighClearance,
    deskDepthMin,
    deskWidthMin,
    cm360,
    padWidth: pad.w,
    padName: pad.name,
  };

  return {
    body: b,
    hip, hipL, hipR, kneeL, kneeR, ankleL, ankleR,
    shoulder, shoulderL, shoulderR, elbowL, elbowR, wristL, wristR, eye, lean,
    seatH, idealSeatH, idealDeskH, deskH, footrest, deskEdgeZ, armrestH,
    seatDepth, seatWidth, seatFrontZ, backrestAngle: po.backrest, lumbarAboveSeat,
    kb: { size: i.kb, w: kbSpec.w, d: kbSpec.d, angle: kbAngle, wasd, center: kbCenter, wasdLocal, flatFits, fits },
    mouse,
    pad: { w: pad.w, d: pad.d, center: padCenter, name: pad.name },
    swipeNeed,
    cm360,
    screen: { w: scr.w, h: scr.h, center, tilt: gaze, dist, gaze, hAngle, bottomAboveDesk, topVsEye },
    results,
    warnings,
  };
}

function defaultFmt(x: number) { return `${x.toFixed(1)} cm`; }

/** Separating-axis test between a convex quad and an axis-aligned rectangle (x/z plane). */
function polyRectOverlap(poly: { x: number; z: number }[], r: { x0: number; x1: number; z0: number; z1: number }) {
  const rect = [{ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }];
  const axes: { x: number; z: number }[] = [{ x: 1, z: 0 }, { x: 0, z: 1 }];
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k], q = poly[(k + 1) % poly.length];
    axes.push({ x: -(q.z - p.z), z: q.x - p.x });
  }
  for (const ax of axes) {
    const proj = (pts: { x: number; z: number }[]) => {
      let mn = Infinity, mx = -Infinity;
      for (const p of pts) { const d = p.x * ax.x + p.z * ax.z; mn = Math.min(mn, d); mx = Math.max(mx, d); }
      return [mn, mx];
    };
    const [a0, a1] = proj(poly), [b0, b1] = proj(rect);
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}
