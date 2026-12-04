// Aim warmup: a small 3D arena whose camera turns exactly like Overwatch
// (0.0066° per mouse count per sensitivity point, 70.53° vertical FOV,
// which is 103° horizontal at 16:9).
import * as THREE from 'three';
import { prefs, savePrefs, setSens, onSens, load, save } from '../store';
import { cmPer360, OW_YAW } from '../ergo/model';
import { bindSeg, syncSeg } from '../ergo/ui';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const VFOV = 70.53;
const EYE = 1.6;
const ORANGE = 0xff9c1a;

type DrillId = 'track' | 'flick' | 'micro' | 'react';
const DRILLS: Record<DrillId, { name: string; metric: string; lowerBetter?: boolean; unit: string }> = {
  track: { name: 'Track', metric: 'On target', unit: '%' },
  flick: { name: 'Flick', metric: 'Hits', unit: '' },
  micro: { name: 'Micro', metric: 'Hits', unit: '' },
  react: { name: 'Reflex', metric: 'Avg time to hit', unit: 'ms', lowerBetter: true },
};
const DURATION = 30;

interface Target { mesh: THREE.Group; hit: THREE.Mesh; r: number; born: number; vx?: number; flipAt?: number; hopT?: number; baseY?: number }
interface RunStats { id: DrillId; score: number; shots: number; hits: number; onTime: number; fireTime: number; reacts: number[]; misses: number }

export function initAim(isActive: () => boolean) {
  const canvas = $<HTMLCanvasElement>('aim-canvas');
  const stageEl = $('aim-stage');
  const overlay = $('aim-overlay');
  const menu = $('aim-menu');
  const summary = $('aim-summary');
  const hud = $('aim-hud');
  const xhair = $('crosshair');

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch {
    menu.innerHTML = '<h2>WebGL unavailable</h2><p>This browser cannot draw the 3D arena, so the aim drills are off. The reaction trainer still works.</p>';
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c1219);
  scene.fog = new THREE.Fog(0x0c1219, 25, 60);
  const camera = new THREE.PerspectiveCamera(VFOV, 16 / 9, 0.05, 200);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, EYE, 0);
  buildArena(scene);

  const targetGeo = new THREE.SphereGeometry(1, 20, 14);
  const targetWire = new THREE.WireframeGeometry(new THREE.SphereGeometry(1.02, 10, 7));
  const targetMat = new THREE.MeshBasicMaterial({ color: ORANGE });
  const wireMat = new THREE.LineBasicMaterial({ color: 0xffe2b8, transparent: true, opacity: 0.55 });
  const ray = new THREE.Raycaster();

  let yaw = 0, pitch = 0;
  let locked = false;
  let mouseNdc = new THREE.Vector2(0, 0);
  let firing = false;
  let targets: Target[] = [];
  let effects: { m: THREE.LineSegments; t: number }[] = [];
  let queue: DrillId[] = [];
  let results: RunStats[] = [];
  let cur: RunStats | null = null;
  let phase: 'menu' | 'countdown' | 'run' | 'paused' | 'summary' = 'menu';
  let tCount = 0, elapsed = 0, last = performance.now();
  let reactNextAt = 0;
  let audio: AudioContext | null = null;
  const bests = load<Record<string, number>>('owlab:aimbests', {});

  // ---------- settings panel ----------
  const sensEl = $<HTMLInputElement>('aim-sens'), dpiEl = $<HTMLInputElement>('aim-dpi');
  const calEl = $<HTMLInputElement>('aim-cal');
  const syncSettings = () => {
    if (document.activeElement !== sensEl) sensEl.value = String(prefs.sens);
    if (document.activeElement !== dpiEl) dpiEl.value = String(prefs.dpi);
    calEl.value = String(prefs.cal);
    $('aim-cal-out').textContent = `×${prefs.cal.toFixed(2)}`;
    $('aim-cm360').textContent = `${cmPer360(prefs.sens, prefs.dpi).toFixed(1)} cm per 360° · eDPI ${Math.round(prefs.sens * prefs.dpi)}`;
    $<HTMLInputElement>('aim-raw').checked = prefs.raw;
    $<HTMLInputElement>('aim-sound').checked = prefs.sound;
    xhair.className = `crosshair x-${prefs.xhair}`;
    syncSeg('xhair', prefs.xhair);
  };
  sensEl.addEventListener('input', () => setSens(parseFloat(sensEl.value), prefs.dpi));
  dpiEl.addEventListener('input', () => setSens(prefs.sens, parseFloat(dpiEl.value)));
  calEl.addEventListener('input', () => { prefs.cal = parseFloat(calEl.value); savePrefs(); syncSettings(); });
  $<HTMLInputElement>('aim-raw').addEventListener('change', (e) => { prefs.raw = (e.target as HTMLInputElement).checked; savePrefs(); });
  $<HTMLInputElement>('aim-sound').addEventListener('change', (e) => { prefs.sound = (e.target as HTMLInputElement).checked; savePrefs(); });
  bindSeg('xhair', (v) => { prefs.xhair = v; savePrefs(); syncSettings(); });
  onSens(syncSettings);
  syncSettings();
  renderBests();

  // ---------- pointer lock ----------
  const requestLock = async () => {
    if (document.pointerLockElement === canvas) return;
    try {
      const opts = prefs.raw ? ({ unadjustedMovement: true } as any) : undefined;
      // Chromium returns a promise; other browsers return undefined
      await (canvas.requestPointerLock as any).call(canvas, opts);
    } catch {
      try { await (canvas.requestPointerLock as any).call(canvas); } catch { /* fall back to cursor aim */ }
    }
  };
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    stageEl.classList.toggle('locked', locked);
    if (!locked && phase === 'run') pause();
  });
  document.addEventListener('mousemove', (e) => {
    if (locked) {
      const k = prefs.sens * OW_YAW * prefs.cal * (Math.PI / 180);
      yaw -= e.movementX * k;
      pitch -= e.movementY * k;
      pitch = Math.max(-1.55, Math.min(1.55, pitch));
    } else if (phase === 'run' || phase === 'countdown') {
      const r = canvas.getBoundingClientRect();
      mouseNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      xhair.style.left = `${e.clientX - r.left}px`;
      xhair.style.top = `${e.clientY - r.top}px`;
    }
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (phase === 'paused') { resume(); return; }
    if (phase !== 'run') return;
    firing = true;
    shoot();
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) firing = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  overlay.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-drill],[data-act]');
    if (!b) { if (phase === 'paused') resume(); return; }
    if (b.dataset.drill) start(b.dataset.drill === 'warmup' ? ['track', 'flick', 'micro', 'react'] : [b.dataset.drill as DrillId]);
    if (b.dataset.act === 'menu') showMenu();
    if (b.dataset.act === 'resume') resume();
    if (b.dataset.act === 'again') start(results.map((r) => r.id));
  });
  window.addEventListener('keydown', (e) => {
    if (!isActive()) return;
    if (e.key === 'Escape' && phase === 'paused') showMenu();
  });

  // ---------- flow ----------
  function start(ids: DrillId[]) {
    ensureAudio();
    queue = [...ids];
    results = [];
    requestLock();
    nextDrill();
  }
  function nextDrill() {
    clearTargets();
    const id = queue.shift();
    if (!id) return finish();
    cur = { id, score: 0, shots: 0, hits: 0, onTime: 0, fireTime: 0, reacts: [], misses: 0 };
    yaw = 0; pitch = 0;
    phase = 'countdown';
    tCount = performance.now();
    overlay.hidden = false;
    menu.hidden = true;
    summary.hidden = false;
    summary.innerHTML = `<div class="count"><span>${DRILLS[id].name}</span><b id="count-n">3</b><small>${hintFor(id)}</small></div>`;
    hud.hidden = false;
    $('hud-drill').textContent = DRILLS[id].name;
    $('hud-score-k').textContent = DRILLS[id].metric;
    xhair.style.left = ''; xhair.style.top = '';
  }
  function beginRun() {
    phase = 'run';
    overlay.hidden = true;
    elapsed = 0;
    if (!cur) return;
    if (cur.id === 'track') spawnTracker();
    if (cur.id === 'flick') for (let i = 0; i < 3; i++) spawnStatic(0.42, 24, [-4, 12]);
    if (cur.id === 'micro') for (let i = 0; i < 3; i++) spawnStatic(0.2, 9, [0, 8]);
    if (cur.id === 'react') reactNextAt = performance.now() + 700;
  }
  function pause() {
    phase = 'paused';
    firing = false;
    overlay.hidden = false;
    menu.hidden = true;
    summary.hidden = false;
    summary.innerHTML = `<h2>Paused</h2><p>Click the arena to resume. Press Esc again to quit.</p><div class="row-btns"><button type="button" class="primary" data-act="resume">Resume</button><button type="button" data-act="menu">Quit</button></div>`;
  }
  function resume() {
    requestLock();
    phase = 'run';
    overlay.hidden = true;
    last = performance.now();
  }
  function showMenu() {
    phase = 'menu';
    clearTargets();
    hud.hidden = true;
    overlay.hidden = false;
    menu.hidden = false;
    summary.hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function finish() {
    phase = 'summary';
    hud.hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
    overlay.hidden = false;
    menu.hidden = true;
    summary.hidden = false;
    const rows = results.map((r) => {
      const d = DRILLS[r.id];
      const pb = bests[r.id];
      const isPb = pb === undefined || (d.lowerBetter ? r.score < pb : r.score > pb);
      if (isPb && Number.isFinite(r.score) && r.score > 0) bests[r.id] = r.score;
      const acc = r.id === 'track' ? (r.fireTime ? (r.onTime / r.fireTime) * 100 : 0) : r.shots ? (r.hits / r.shots) * 100 : 0;
      return `<tr><td>${d.name}</td><td class="n">${fmtScore(r.id, r.score)}${isPb && r.score > 0 ? ' <em>best</em>' : ''}</td><td class="n">${acc.toFixed(0)}%</td><td class="n">${pb !== undefined ? fmtScore(r.id, pb) : '–'}</td></tr>`;
    }).join('');
    save('owlab:aimbests', bests);
    renderBests();
    summary.innerHTML = `<h2>${results.length > 1 ? 'Warmup done' : 'Drill done'}</h2>
      <table class="sum"><thead><tr><th>Drill</th><th class="n">Score</th><th class="n">Accuracy</th><th class="n">Previous best</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row-btns"><button type="button" class="primary" data-act="again">Run again</button><button type="button" data-act="menu">Drills</button></div>`;
  }

  // ---------- targets ----------
  function makeTarget(r: number, pos: THREE.Vector3): Target {
    const g = new THREE.Group();
    const m = new THREE.Mesh(targetGeo, targetMat);
    const w = new THREE.LineSegments(targetWire, wireMat);
    g.add(m, w);
    g.scale.setScalar(r);
    g.position.copy(pos);
    scene.add(g);
    const t = { mesh: g, hit: m, r, born: performance.now() };
    targets.push(t);
    return t;
  }
  function dirPos(yawDeg: number, pitchDeg: number, dist: number) {
    const y = (yawDeg * Math.PI) / 180, p = (pitchDeg * Math.PI) / 180;
    return new THREE.Vector3(-Math.sin(y) * Math.cos(p) * dist, EYE + Math.sin(p) * dist, -Math.cos(y) * Math.cos(p) * dist);
  }
  function spawnStatic(r: number, spread: number, pitchRange: [number, number]) {
    const dist = 12;
    for (let tries = 0; tries < 30; tries++) {
      const p = dirPos(rand(-spread, spread), rand(...pitchRange), dist);
      if (targets.every((t) => t.mesh.position.distanceTo(p) > (t.r + r) * 2.2)) { makeTarget(r, p); return; }
    }
    makeTarget(r, dirPos(rand(-spread, spread), rand(...pitchRange), dist));
  }
  function spawnTracker() {
    const t = makeTarget(0.45, new THREE.Vector3(0, EYE, -13));
    t.vx = 5.5 * (Math.random() < 0.5 ? -1 : 1);
    t.flipAt = performance.now() + rand(200, 800);
    t.hopT = -1;
    t.baseY = EYE;
  }
  function clearTargets() {
    for (const t of targets) scene.remove(t.mesh);
    targets = [];
  }
  function burst(at: THREE.Vector3, r: number) {
    const geo = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(r * 1.2, 1));
    const m = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 1 }));
    m.position.copy(at);
    scene.add(m);
    effects.push({ m, t: 0 });
  }

  function aimRay() {
    ray.setFromCamera(locked ? new THREE.Vector2(0, 0) : mouseNdc, camera);
    const hits = ray.intersectObjects(targets.map((t) => t.hit), false);
    return hits.length ? targets.find((t) => t.hit === hits[0].object) ?? null : null;
  }

  function shoot() {
    if (!cur) return;
    if (cur.id === 'track') return; // tracking scores continuously
    cur.shots++;
    const t = aimRay();
    if (!t) { cur.misses++; blip(false); return; }
    cur.hits++;
    blip(true);
    burst(t.mesh.position, t.r);
    scene.remove(t.mesh);
    targets = targets.filter((x) => x !== t);
    if (cur.id === 'flick') { cur.score++; spawnStatic(0.42, 24, [-4, 12]); }
    if (cur.id === 'micro') { cur.score++; spawnStatic(0.2, 9, [0, 8]); }
    if (cur.id === 'react') {
      cur.reacts.push(performance.now() - t.born);
      reactNextAt = performance.now() + rand(350, 1100);
    }
  }

  // ---------- loop ----------
  const resize = () => {
    const w = stageEl.clientWidth, h = stageEl.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(stageEl);

  function frame(now: number) {
    requestAnimationFrame(frame);
    if (!isActive()) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    camera.rotation.set(locked ? pitch : 0, locked ? yaw : 0, 0);

    if (phase === 'countdown') {
      const left = 3 - Math.floor((now - tCount) / 1000);
      const n = document.getElementById('count-n');
      if (n) n.textContent = String(Math.max(left, 1));
      if (now - tCount >= 3000) beginRun();
    }
    if (phase === 'run' && cur) {
      elapsed += dt;
      updateDrill(now, dt);
      if (elapsed >= DURATION) {
        if (cur.id === 'track') cur.score = (cur.onTime / DURATION) * 100;
        if (cur.id === 'react') cur.score = cur.reacts.length ? avg(cur.reacts) : 0;
        results.push(cur);
        cur = null;
        if (queue.length) nextDrill(); else finish();
      } else updateHud();
    }
    for (const e of effects) {
      e.t += dt;
      e.m.scale.setScalar(1 + e.t * 6);
      (e.m.material as THREE.LineBasicMaterial).opacity = Math.max(0, 1 - e.t * 4);
    }
    effects = effects.filter((e) => { if (e.t > 0.3) { scene.remove(e.m); e.m.geometry.dispose(); return false; } return true; });
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  function updateDrill(now: number, dt: number) {
    if (!cur) return;
    if (cur.id === 'track') {
      const t = targets[0];
      if (!t) return;
      if (now >= t.flipAt!) { t.vx = -t.vx!; t.flipAt = now + rand(180, 850); }
      t.mesh.position.x += t.vx! * dt;
      if (Math.abs(t.mesh.position.x) > 6) { t.mesh.position.x = Math.sign(t.mesh.position.x) * 6; t.vx = -t.vx!; }
      // occasional hop, like a strafing player jumping
      if (t.hopT! < 0 && Math.random() < dt * 0.35) t.hopT = 0;
      if (t.hopT! >= 0) {
        t.hopT! += dt;
        const k = t.hopT! / 0.62;
        t.mesh.position.y = t.baseY! + Math.sin(Math.min(k, 1) * Math.PI) * 1.1;
        if (k >= 1) t.hopT = -1;
      }
      const on = aimRay() === t;
      if (firing) {
        cur.fireTime += dt;
        if (on) cur.onTime += dt;
      }
      targetMat.color.setHex(on && firing ? 0xffd08a : ORANGE);
    } else targetMat.color.setHex(ORANGE);
    if (cur.id === 'react') {
      if (!targets.length && now >= reactNextAt) {
        const t = makeTarget(0.38, dirPos(rand(-35, 35), rand(-5, 15), 12));
        t.born = now;
      }
      const t = targets[0];
      if (t && now - t.born > 1600) {
        scene.remove(t.mesh);
        targets = [];
        cur.misses++;
        reactNextAt = now + rand(350, 1100);
      }
    }
  }

  function updateHud() {
    if (!cur) return;
    $('hud-time').textContent = `${Math.max(0, DURATION - elapsed).toFixed(1)}s`;
    let score = '', acc = '';
    if (cur.id === 'track') {
      score = `${((cur.onTime / Math.max(elapsed, 0.01)) * 100).toFixed(0)}%`;
      acc = cur.fireTime ? `${((cur.onTime / cur.fireTime) * 100).toFixed(0)}%` : '–';
    } else if (cur.id === 'react') {
      score = cur.reacts.length ? `${avg(cur.reacts).toFixed(0)} ms` : '–';
      acc = cur.shots ? `${((cur.hits / cur.shots) * 100).toFixed(0)}%` : '–';
    } else {
      score = String(cur.score);
      acc = cur.shots ? `${((cur.hits / cur.shots) * 100).toFixed(0)}%` : '–';
    }
    $('hud-score').textContent = score;
    $('hud-acc').textContent = acc;
  }

  function renderBests() {
    $('aim-bests').innerHTML = (Object.keys(DRILLS) as DrillId[]).map((id) =>
      `<div><span>${DRILLS[id].name}</span><b>${bests[id] !== undefined ? fmtScore(id, bests[id]) : '–'}</b></div>`).join('');
  }

  // ---------- sound ----------
  function ensureAudio() {
    if (audio) { audio.resume().catch(() => {}); return; }
    try { audio = new AudioContext(); } catch { audio = null; }
  }
  function blip(hit: boolean) {
    if (!prefs.sound || !audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = hit ? 'triangle' : 'sine';
    o.frequency.value = hit ? 880 : 180;
    g.gain.setValueAtTime(hit ? 0.12 : 0.05, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + (hit ? 0.09 : 0.06));
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.1);
  }

  return { onHide: () => { if (phase === 'run') pause(); if (document.pointerLockElement) document.exitPointerLock(); } };
}

function hintFor(id: DrillId) {
  return {
    track: 'Hold fire and stay on the strafing target.',
    flick: 'Click each target. A new one appears for every kill.',
    micro: 'Small, close targets. Stay precise, not fast.',
    react: 'A target pops up. Hit it before it vanishes.',
  }[id];
}
function fmtScore(id: DrillId, s: number) {
  if (id === 'track') return `${s.toFixed(0)}%`;
  if (id === 'react') return `${s.toFixed(0)} ms`;
  return String(Math.round(s));
}
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function buildArena(scene: THREE.Scene) {
  const mat = new THREE.LineBasicMaterial({ color: 0x23384d });
  const floor = new THREE.GridHelper(80, 40, 0x2d4a63, 0x1b2b3a);
  scene.add(floor);
  const wall = (w: number, h: number, step: number) => {
    const pts: number[] = [];
    for (let x = -w / 2; x <= w / 2; x += step) pts.push(x, 0, 0, x, h, 0);
    for (let y = 0; y <= h; y += step) pts.push(-w / 2, y, 0, w / 2, y, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return new THREE.LineSegments(g, mat);
  };
  const back = wall(60, 16, 2); back.position.z = -22; scene.add(back);
  const left = wall(44, 16, 2); left.rotation.y = Math.PI / 2; left.position.set(-30, 0, 0); scene.add(left);
  const right = wall(44, 16, 2); right.rotation.y = -Math.PI / 2; right.position.set(30, 0, 0); scene.add(right);
  // distance markers on the floor
  const ring = new THREE.LineBasicMaterial({ color: 0x3a5b78 });
  for (const r of [6, 12, 18]) {
    const pts: THREE.Vector3[] = [];
    for (let a = -70; a <= 70; a += 4) pts.push(new THREE.Vector3(-Math.sin((a * Math.PI) / 180) * r, 0.01, -Math.cos((a * Math.PI) / 180) * r));
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ring));
  }
}
