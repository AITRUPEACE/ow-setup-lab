import { compute, cmPer360, DEFAULT_INPUTS, estimateFromHeight, PRESETS, matchPreset, type Inputs, type Layout } from './model';
import { StationScene, type ViewName, type RenderMode } from './scene';
import { load, save, prefs, setSens, onSens, onUnits, toDisp, fromDisp, massToDisp, massFromDisp, lenUnit, massUnit, fmtLen } from '../store';
import { renderGuide, initGuide } from './guide';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type NumKey = 'height' | 'inseam' | 'torso' | 'arm' | 'shoe' | 'fixedDesk';
const LEN_FIELDS: [string, NumKey][] = [
  ['in-height', 'height'], ['in-inseam', 'inseam'], ['in-torso', 'torso'], ['in-arm', 'arm'], ['in-shoe', 'shoe'], ['in-fixed', 'fixedDesk'],
];
const AUTO: [string, 'autoInseam' | 'autoTorso' | 'autoArm', 'inseam' | 'torso' | 'arm'][] = [
  ['auto-inseam', 'autoInseam', 'inseam'], ['auto-torso', 'autoTorso', 'torso'], ['auto-arm', 'autoArm', 'arm'],
];

export function initSetup() {
  let state: Inputs = load('owlab:inputs', DEFAULT_INPUTS);
  state.sens = prefs.sens;
  state.dpi = prefs.dpi;
  let scene: StationScene | null = null;
  let renderMode = load<{ mode: RenderMode }>('owlab:render', { mode: 'solid' }).mode;
  let layout: Layout | null = null;
  let raf = 0;

  const stage = $('stage');
  const ensureScene = () => {
    if (scene) return scene;
    try {
      scene = new StationScene(stage);
      scene.setMode(renderMode);
      scene.setFormatter((cm) => fmtLen(cm));
    } catch {
      stage.insertAdjacentHTML('beforeend', '<p class="stage-error">WebGL is unavailable in this browser, so the 3D view is off. All numbers below still work.</p>');
    }
    return scene;
  };

  // -------- fields --------
  const fillFields = () => {
    const est = estimateFromHeight(state.height);
    for (const [id, key] of LEN_FIELDS) {
      const el = $<HTMLInputElement>(id);
      let val = state[key];
      if (key === 'inseam' && state.autoInseam) val = est.inseam;
      if (key === 'torso' && state.autoTorso) val = est.torso;
      if (key === 'arm' && state.autoArm) val = est.arm;
      if (document.activeElement !== el) el.value = String(round(toDisp(val)));
    }
    const w = $<HTMLInputElement>('in-weight');
    if (document.activeElement !== w) w.value = String(round(massToDisp(state.weight)));
    for (const [id, flag, key] of AUTO) {
      const cb = $<HTMLInputElement>(id);
      cb.checked = state[flag];
      $<HTMLInputElement>(`in-${key}`).readOnly = state[flag];
      $<HTMLInputElement>(`in-${key}`).classList.toggle('est', state[flag]);
    }
    setIf('in-sens', state.sens);
    setIf('in-dpi', state.dpi);
    $<HTMLInputElement>('in-monitor').value = String(state.monitorIn);
    $<HTMLSelectElement>('in-aspect').value = state.aspect;
    $<HTMLSelectElement>('in-kb').value = state.kb;
    $<HTMLSelectElement>('in-eyeline').value = state.eyeLine;
    $<HTMLInputElement>('in-angle').value = String(state.screenAngle);
    $('angle-out').textContent = `${state.screenAngle}°`;
    $('fixed-row').hidden = state.deskMode !== 'fixed';
    document.querySelectorAll<HTMLElement>('[data-u="len"]').forEach((e) => (e.textContent = lenUnit()));
    document.querySelectorAll<HTMLElement>('[data-u="mass"]').forEach((e) => (e.textContent = massUnit()));
    syncSeg('style', state.style);
    syncSeg('posture', state.posture);
    syncSeg('deskMode', state.deskMode);
  };
  const setIf = (id: string, v: number) => { const el = $<HTMLInputElement>(id); if (document.activeElement !== el) el.value = String(v); };

  for (const [id, key] of LEN_FIELDS) {
    $<HTMLInputElement>(id).addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.readOnly) return;
      const x = parseFloat(el.value);
      if (!Number.isFinite(x)) return;
      const cm = fromDisp(x);
      const lim: Record<NumKey, [number, number]> = { height: [120, 230], inseam: [50, 115], torso: [40, 80], arm: [35, 85], shoe: [0, 8], fixedDesk: [50, 110] };
      const [lo, hi] = lim[key];
      if (cm < lo || cm > hi) { el.setAttribute('aria-invalid', 'true'); return; }
      el.removeAttribute('aria-invalid');
      state[key] = cm;
      update(key === 'height');
    });
  }
  $<HTMLInputElement>('in-weight').addEventListener('input', (e) => {
    const x = parseFloat((e.target as HTMLInputElement).value);
    const kg = massFromDisp(x);
    if (Number.isFinite(kg) && kg >= 30 && kg <= 250) { state.weight = kg; update(); }
  });
  for (const [id, flag, key] of AUTO) {
    $<HTMLInputElement>(id).addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      if (!on) state[key] = estimateFromHeight(state.height)[key]; // start manual entry from the estimate
      state[flag] = on;
      update(true);
      if (!on) $<HTMLInputElement>(`in-${key}`).focus();
    });
  }
  $<HTMLInputElement>('in-sens').addEventListener('input', (e) => setSens(parseFloat((e.target as HTMLInputElement).value), prefs.dpi));
  $<HTMLInputElement>('in-dpi').addEventListener('input', (e) => setSens(prefs.sens, parseFloat((e.target as HTMLInputElement).value)));
  onSens(() => { state.sens = prefs.sens; state.dpi = prefs.dpi; update(); });
  onUnits(() => update(true));
  $<HTMLInputElement>('in-monitor').addEventListener('input', (e) => {
    const x = parseFloat((e.target as HTMLInputElement).value);
    if (x >= 13 && x <= 49) { state.monitorIn = x; update(); }
  });
  $<HTMLSelectElement>('in-aspect').addEventListener('change', (e) => { state.aspect = (e.target as HTMLSelectElement).value as Inputs['aspect']; update(); });
  $<HTMLSelectElement>('in-kb').addEventListener('change', (e) => { state.kb = (e.target as HTMLSelectElement).value as Inputs['kb']; update(); });
  $<HTMLSelectElement>('in-eyeline').addEventListener('change', (e) => { state.eyeLine = (e.target as HTMLSelectElement).value as Inputs['eyeLine']; update(); });
  $<HTMLInputElement>('in-angle').addEventListener('input', (e) => { state.screenAngle = parseFloat((e.target as HTMLInputElement).value); update(); });

  bindSeg('style', (v) => { state.style = v as Inputs['style']; update(); });
  bindSeg('posture', (v) => { state.posture = v as Inputs['posture']; update(); });
  bindSeg('deskMode', (v) => {
    state.deskMode = v as Inputs['deskMode'];
    update(true);
  });
  bindSeg('render', (v) => {
    renderMode = v as RenderMode;
    save('owlab:render', { mode: renderMode });
    ensureScene()?.setMode(renderMode);
  });
  syncSeg('render', renderMode);
    bindSeg('view', (v) => { ensureScene()?.setView(v as ViewName); syncSeg('view', v); });
  syncSeg('view', 'iso');
  $<HTMLInputElement>('toggle-dims').addEventListener('change', (e) => scene?.setDimsVisible((e.target as HTMLInputElement).checked));

  // -------- presets --------
  const presetBox = $('presets');
  presetBox.innerHTML = PRESETS.map((p) => `<button type="button" class="preset" data-preset="${p.id}" role="radio"><b>${p.name}</b><span>${p.blurb}</span></button>`).join('');
  presetBox.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-preset]');
    const p = PRESETS.find((x) => x.id === b?.dataset.preset);
    if (!p) return;
    Object.assign(state, p.values);
    update(true);
  });
  const syncPreset = () => {
    const cur = matchPreset(state);
    presetBox.querySelectorAll<HTMLElement>('[data-preset]').forEach((b) => {
      const on = b.dataset.preset === cur?.id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    $('preset-note').textContent = cur
      ? 'Presets set posture and screen placement. Your aim style, sensitivity and gear stay as you set them.'
      : 'Custom: you changed posture or screen placement below. Pick a preset to go back to a best-practice setup.';
  };

  // -------- height chart --------
  $('htable').addEventListener('click', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-h]');
    if (!tr) return;
    state.height = parseFloat(tr.dataset.h!);
    update(true);
    $<HTMLInputElement>('in-height').focus();
  });

  initGuide((v) => { ensureScene()?.setView(v); syncSeg('view', v); });

  $('btn-reset').addEventListener('click', () => {
    state = { ...DEFAULT_INPUTS, sens: prefs.sens, dpi: prefs.dpi };
    update(true);
  });
  $('btn-copy').addEventListener('click', async () => {
    if (!layout) return;
    const status = $('copy-status');
    try {
      await navigator.clipboard.writeText(summaryText(layout));
      status.textContent = 'Copied';
    } catch {
      status.textContent = 'Copy blocked by the browser';
    }
    setTimeout(() => (status.textContent = ''), 2200);
  });

  function update(refill = false) {
    save('owlab:inputs', state);
    if (refill) fillFields();
    $('edpi-line').textContent = `eDPI ${Math.round(state.sens * state.dpi)} · ${cmPer360(state.sens, state.dpi).toFixed(1)} cm per 360°`;
    $('fixed-row').hidden = state.deskMode !== 'fixed';
    syncPreset();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(render);
  }

  function render() {
    layout = compute(state, (cm) => fmtLen(cm));
    const sc = ensureScene();
    sc?.setFormatter((cm) => fmtLen(cm));
    sc?.update(layout);
    renderResults(layout);
    renderChart(state);
    renderGuide(layout, state);
  }

  fillFields();
  update();
}

function round(x: number) { return Math.round(x * 10) / 10; }

function bindSeg(name: string, fn: (v: string) => void) {
  document.querySelectorAll<HTMLElement>(`.seg[data-name="${name}"] button`).forEach((b) =>
    b.addEventListener('click', () => { fn(b.dataset.v!); syncSeg(name, b.dataset.v!); }),
  );
}
export function syncSeg(name: string, value: string) {
  document.querySelectorAll<HTMLElement>(`.seg[data-name="${name}"] button`).forEach((b) => {
    const on = b.dataset.v === value;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}
export { bindSeg };

// ---------------------------------------------------------------------
const deg = (x: number) => `${Math.round(x)}°`;
const signed = (cm: number) => (Math.abs(cm) < 0.25 ? 'level with' : cm > 0 ? `${fmtLen(cm)} above` : `${fmtLen(-cm)} below`);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function renderResults(L: Layout) {
  const r = L.results;
  const f = (cm: number) => fmtLen(cm);
  $('headline').innerHTML = [
    ['Seat height', f(r.seatHeight), 'floor to seat top'],
    ['Desk height', f(r.deskHeight), 'floor to desk surface'],
    ['Eyes to screen', f(r.monitorDistance), `screen fills ${deg(r.screenAngle)}`],
    ['Keyboard angle', r.kbAngle ? deg(r.kbAngle) : 'Flat', r.kbAngle ? 'rotated about WASD' : 'mouse swing is clear'],
  ].map(([k, v, s]) => `<div class="big"><span>${k}</span><b>${v}</b><small>${s}</small></div>`).join('');

  const w = L.warnings;
  $('warnings').innerHTML = w.length ? w.map((x) => `<p>${esc(x)}</p>`).join('') : '';

  const groups: { title: string; rows: [string, string, string?][] }[] = [
    {
      title: 'Chair',
      rows: [
        ['Seat height', f(r.seatHeight), 'Compressed cushion, floor to top. Feet flat, thighs level.'],
        ...(r.footrest > 0.5 ? [['Footrest', f(r.footrest), 'Needed because the desk is fixed.'] as [string, string, string]] : []),
        ['Armrests', f(r.armrestHeight), 'Floor to pad top: flush with the desk so they slide under.'],
        ['Seat depth', `≤ ${f(r.seatDepth)}`, 'Leaves 2–3 fingers between seat front and the backs of your knees.'],
        ['Seat width', `≥ ${f(r.seatWidth)}`],
        ['Lumbar support', f(r.lumbarHeight), 'Centre of the curve above the seat surface.'],
        ['Backrest angle', deg(r.backrestAngle), 'Measured from the seat.'],
        ['Sit with stomach', f(Math.max(r.chestToEdge, 0)), 'from the desk edge.'],
      ],
    },
    {
      title: 'Desk',
      rows: [
        ['Desk height', f(r.deskHeight), 'Floor to the top surface.'],
        ['Eyes above desk', f(r.eyeAboveDesk)],
        ['Thigh clearance', f(Math.max(r.thighClearance, 0)), 'Gap between thigh tops and the desk underside.'],
        ['Minimum depth', f(r.deskDepthMin), 'Front edge to the back of the monitor stand.'],
        ['Minimum width', f(r.deskWidthMin), 'Keyboard, mousepad and swing room.'],
      ],
    },
    {
      title: 'Monitor',
      rows: [
        ['Eyes to screen', f(r.monitorDistance), 'Measured to the crosshair.'],
        ['Screen from desk edge', f(r.monitorFromEdge)],
        ['Top edge', `${signed(r.screenTopVsEye)} eyes`],
        ['Bottom edge', `${f(r.screenBottomAboveDesk)} above desk`],
        ['Tilt back', deg(r.monitorTilt), 'Panel square to your line of sight.'],
        ['Crosshair gaze', `${deg(r.gaze)} below level`],
        ['Horizontal view', deg(r.screenAngle), 'How much of your vision the screen covers.'],
      ],
    },
    {
      title: 'Keyboard & mouse',
      rows: [
        ['Keyboard front edge', `${f(r.kbFromEdge)} in`, 'From desk edge, measured below WASD.'],
        ['WASD centre', `${f(r.wasdFromEdge)} in`],
        ['Mouse centre', `${f(r.mouseFromEdge)} in`],
        ['Hand separation', f(r.handSeparation), 'WASD centre to mouse centre.'],
        ['WASD', `${f(r.wasdLeftOfCenter)} left`, 'Of your body’s centre line.'],
        ['Mouse', `${f(r.mouseRightOfCenter)} right`, 'Of your body’s centre line.'],
        ['Keyboard angle', r.kbAngle ? `${deg(r.kbAngle)} CCW` : 'Flat', r.kbShiftFlat > 0.5 ? `Or keep it flat and slide it ${f(r.kbShiftFlat)} further left.` : undefined],
      ],
    },
    {
      title: 'Sensitivity & pad',
      rows: [
        ['cm per 360°', `${r.cm360.toFixed(1)} cm`, `${(r.cm360 / 2.54).toFixed(1)} in`],
        ['180° turn', `${(r.cm360 / 2).toFixed(1)} cm`, 'Swing room kept clear left of the mouse.'],
        ['Mousepad', r.padName, `Needs ≥ ${Math.round(r.cm360 + 12)} cm across for a full 180° either way.`],
      ],
    },
    {
      title: 'Joint angles',
      rows: [
        ['Knees', deg(r.kneeAngle), 'Aim for 90–110°.'],
        ['Hips', deg(r.hipAngle), 'Aim for 95–115°.'],
        ['Left elbow', deg(r.elbowAngleL), 'Aim for 90–110°.'],
        ['Right elbow', deg(r.elbowAngleR), 'Aim for 90–120°.'],
      ],
    },
  ];
  $('cards').innerHTML = groups.map((g) => `
    <article class="card"><h3>${g.title}</h3><dl>${g.rows.map(([k, v, n]) => `<div><dt>${k}</dt><dd>${v}</dd>${n ? `<p>${n}</p>` : ''}</div>`).join('')}</dl></article>`).join('');
}

/** ft′in″ in imperial, cm in metric. */
export function fmtHeight(cm: number) {
  if (prefs.units === 'metric') return `${Math.round(cm)} cm`;
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)}′${inches % 12}″`;
}

function renderChart(state: Inputs) {
  const bmi = state.weight / (state.height / 100) ** 2;
  const grid = prefs.units === 'metric'
    ? Array.from({ length: 11 }, (_, i) => 150 + i * 5)
    : Array.from({ length: 11 }, (_, i) => (59 + i * 2) * 2.54);
  const rows = grid.map((h) => ({ h, you: false, inp: { ...state, height: h, weight: bmi * (h / 100) ** 2, autoInseam: true, autoTorso: true, autoArm: true, deskMode: 'adjustable' as const } }));
  // the user's own row uses their real measurements
  const mine = { h: state.height, you: true, inp: { ...state, deskMode: 'adjustable' as const } };
  const near = rows.reduce((a, r) => (Math.abs(r.h - state.height) < Math.abs(a.h - state.height) ? r : a), rows[0]);
  if (Math.abs(near.h - state.height) < 0.6) { near.you = true; near.inp = mine.inp; } else rows.push(mine);
  rows.sort((a, b) => a.h - b.h);
  const f = (cm: number) => fmtLen(cm, prefs.units === 'metric' ? 0 : 1);
  const body = rows.map(({ h, you, inp }) => {
    const r = compute(inp).results;
    return `<tr data-h="${h.toFixed(1)}"${you ? ' class="you"' : ''}><td>${fmtHeight(h)}</td><td>${f(r.seatHeight)}</td><td>${f(r.deskHeight)}</td><td>${f(r.armrestHeight)}</td><td>${f(r.eyeHeight)}</td><td>${f(r.eyeHeight + r.screenTopVsEye)}</td></tr>`;
  }).join('');
  $('htable').innerHTML = `<thead><tr><th>Body height</th><th>Seat</th><th>Desk</th><th>Armrests</th><th>Eyes</th><th>Screen top</th></tr></thead><tbody>${body}</tbody>`;
  const p = matchPreset(state);
  $('hchart-note').textContent = `All heights from the floor, for the ${p ? p.name : 'custom'} setup, ${state.style === 'arm' ? 'arm' : state.style === 'wrist' ? 'wrist' : 'hybrid'} aim and an adjustable desk. Other rows use average proportions at your build. Click a row to try that height.`;
}

function summaryText(L: Layout) {
  const r = L.results;
  const f = (cm: number) => fmtLen(cm);
  return [
    'My OW station',
    `Seat height: ${f(r.seatHeight)}${r.footrest > 0.5 ? ` (footrest ${f(r.footrest)})` : ''}`,
    `Desk height: ${f(r.deskHeight)}`,
    `Armrests: ${f(r.armrestHeight)}`,
    `Monitor: ${f(r.monitorDistance)} from eyes, top edge ${signed(r.screenTopVsEye)} eyes, tilt ${deg(r.monitorTilt)}`,
    `Keyboard: front edge ${f(r.kbFromEdge)} from desk edge, angled ${r.kbAngle}°`,
    `Mouse: ${f(r.mouseFromEdge)} from desk edge, hands ${f(r.handSeparation)} apart`,
    `Sens: ${r.cm360.toFixed(1)} cm/360, pad ${r.padName}`,
  ].join('\n');
}
