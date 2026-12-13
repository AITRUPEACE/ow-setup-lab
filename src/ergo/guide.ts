// Step-by-step setup guide built from the computed layout: what to set,
// how to sit, a quick self-check for each step and what to change if it fails.
import type { Inputs, Layout } from './model';
import type { ViewName } from './scene';
import { fmtLen, load, save } from '../store';
import { stepDiagram } from './diagram';

const $ = (id: string) => document.getElementById(id)!;
const deg = (x: number) => `${Math.round(x)}°`;
const KEY = 'owlab:guide';

interface Step { id: string; view: ViewName; title: string; value: string; body: string; check: string; fix: string }

let done = new Set<string>(load<string[]>(KEY, []));
let total = 0;

export function initGuide(showView: (v: ViewName) => void) {
  const list = $('steps');
  list.addEventListener('change', (e) => {
    const cb = e.target as HTMLInputElement;
    const id = cb.dataset.step;
    if (!id) return;
    if (cb.checked) done.add(id); else done.delete(id);
    save(KEY, [...done]);
    cb.closest('.step')?.classList.toggle('done', cb.checked);
    progress();
  });
  list.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-view]');
    if (!b) return;
    showView(b.dataset.view as ViewName);
    document.getElementById('stage')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  $('guide-reset').addEventListener('click', () => {
    done = new Set();
    save(KEY, []);
    list.querySelectorAll<HTMLInputElement>('input[data-step]').forEach((c) => { c.checked = false; c.closest('.step')?.classList.remove('done'); });
    progress();
  });
}

function progress() {
  $('guide-progress').textContent = `${[...done].filter((d) => d !== '').length} of ${total} done`;
}

export function renderGuide(L: Layout, i: Inputs) {
  const r = L.results;
  const f = (cm: number) => fmtLen(cm);
  const topEye = Math.abs(r.screenTopVsEye) < 0.25 ? 'level with your eyes' : r.screenTopVsEye > 0 ? `${f(r.screenTopVsEye)} above your eyes` : `${f(-r.screenTopVsEye)} below your eyes`;
  const elbow = deg((r.elbowAngleL + r.elbowAngleR) / 2);

  const steps: Step[] = [
    {
      id: 'seat', view: 'side', title: 'Seat height', value: f(r.seatHeight),
      body: `Measure from the floor to the top of the seat cushion. Sit on it while someone measures, or press the foam down by hand, since it compresses 1–2 cm.${r.footrest > 0.5 ? ` Your fixed desk means the seat sits high, so put a ${f(r.footrest)} footrest under your feet first.` : ''}`,
      check: 'Sitting all the way back with feet flat, your thighs are level, your knees are about level with your hips, and 2–3 fingers fit between the seat front and the backs of your knees.',
      fix: 'Knees higher than hips: raise the seat 1 cm at a time. Pressure under your thighs or heels lifting: lower it.',
    },
    {
      id: 'back', view: 'side', title: 'Sit back, lumbar support at', value: f(r.lumbarHeight),
      body: `Slide your hips all the way to the back of the seat. Set the backrest to ${deg(r.backrestAngle)} from the seat and place the lumbar pillow so its centre is ${f(r.lumbarHeight)} above the seat, in the small of your back.${i.posture === 'forward' ? ' For the lean-in posture, sit back first, then tip forward from the hips about 5–10° with a straight back. Don’t push your head forward.' : i.posture === 'recline' ? ' Let the backrest carry your upper back. Your head should still sit over your shoulders.' : ''}`,
      check: 'Your lower back touches the support without arching, and your ears are roughly above your shoulders.',
      fix: 'Gap at your lower back: raise or thicken the lumbar support. It pushes you forward: lower it or use a thinner pillow.',
    },
    {
      id: 'arms', view: 'behind', title: 'Armrests at', value: f(r.armrestHeight),
      body: 'Measured from the floor to the top of the pad: flush with the desk or just under it, so the armrests slide under the desk edge. Bring them in so your elbows rest on the inner half of the pads.',
      check: 'With your elbows on the pads your shoulders stay relaxed and level.',
      fix: 'Shoulders shrug up: lower the armrests. Elbows hang in the air: raise them or move them inward.',
    },
    {
      id: 'desk', view: 'side', title: 'Desk height', value: f(r.deskHeight),
      body: `Floor to the top of the desk surface. Then sit, drop your shoulders and bend your elbows to about ${elbow}. ${i.style === 'arm' ? 'Your forearm should lie flat on the desk with the elbow just behind the edge, so the whole arm can glide.' : i.style === 'wrist' ? 'Your wrist should rest on the pad just past the desk edge, ready to pivot.' : 'Your forearm should rest on the desk from about mid-forearm forward.'}`,
      check: 'With your hands on the mouse and keys, your shoulders are down and your forearms are level or slope slightly down toward your hands.',
      fix: 'Shoulders lift or wrists bend upward: lower the desk 1–2 cm (or raise the chair and add a footrest). Forearms slope down steeply: raise the desk.',
    },
    {
      id: 'dist', view: 'side', title: 'Chair distance from the desk', value: f(Math.max(r.chestToEdge, 0)),
      body: 'Roll the chair in until your stomach is this far from the desk edge, measured while sitting in your playing posture.',
      check: 'Your elbows sit under or slightly in front of your shoulders. You aren’t reaching for the keys or the mouse.',
      fix: 'Reaching forward: roll in. Elbows end up behind your back: roll out.',
    },
    {
      id: 'kb', view: 'top', title: 'Keyboard', value: `${f(r.kbFromEdge)} in${r.kbAngle ? `, ${deg(r.kbAngle)}` : ''}`,
      body: `Put the keyboard’s front edge ${f(r.kbFromEdge)} from the desk edge, measured under WASD, with WASD ${f(r.wasdLeftOfCenter)} left of your body’s centre line (your belly button). ${r.kbAngle ? `Rotate it ${deg(r.kbAngle)} counter-clockwise, pivoting on WASD, so the right side moves away from you.` : 'Keep it flat. Your mouse has enough room.'}`,
      check: 'With your fingers on WASD your left wrist is straight, not bent sideways, and your left elbow stays near your side.',
      fix: 'Wrist bends outward: angle the keyboard more. Elbow flares out: bring the keyboard closer to the centre.',
    },
    {
      id: 'mouse', view: 'top', title: 'Mouse', value: `${f(r.mouseFromEdge)} in, ${f(r.mouseRightOfCenter)} right`,
      body: `Centre of the mouse ${f(r.mouseFromEdge)} from the desk edge and ${f(r.mouseRightOfCenter)} right of your centre line, so it sits about in front of your right shoulder. That makes your hands ${f(r.handSeparation)} apart (WASD to mouse). Keep ${f(r.cm360 / 2)} of clear pad to the left of the mouse.`,
      check: 'Do a fast 180° flick to the left in game. Your hand and mouse don’t touch the keyboard, and the mouse stays on the pad.',
      fix: 'You hit the keyboard: angle it more or slide it left. The mouse runs off the pad: use a bigger pad or raise your sensitivity a little.',
    },
    {
      id: 'mondist', view: 'side', title: 'Screen distance', value: f(r.monitorDistance),
      body: `Measure from your eyes to the centre of the screen (the crosshair). The screen surface ends up about ${f(r.monitorFromEdge)} from the desk edge, and it fills about ${deg(r.screenAngle)} of your view.`,
      check: 'From your normal position you can read the kill feed, abilities and ult charge by moving only your eyes.',
      fix: 'You turn your head to see the corners: push the screen back. HUD text is hard to read: bring it closer.',
    },
    {
      id: 'monh', view: 'side', title: 'Screen height and tilt', value: `${f(r.screenBottomAboveDesk)} up, ${deg(r.monitorTilt)} tilt`,
      body: `Raise the stand so the bottom of the screen is ${f(r.screenBottomAboveDesk)} above the desk. The top edge then sits ${topEye}. Tilt the top back ${deg(r.monitorTilt)} so the panel faces your eyes.`,
      check: `Looking at the crosshair, your eyes point slightly down (about ${deg(r.gaze)}) and your chin stays level.`,
      fix: 'Your chin lifts: lower the screen. You hunch to look at it: raise it. Glare or colour shift at the top: tilt it back more.',
    },
    {
      id: 'final', view: 'iso', title: 'Final check', value: '10 minutes',
      body: 'Play a match or the 2-minute aim warmup, then go through: feet flat, back supported, shoulders down, elbows bent about ' + elbow + ', wrists straight, eyes level with the top third of the screen or higher.',
      check: 'After 10 minutes you feel no tension in your neck, shoulders, forearms or wrists.',
      fix: 'Change one thing at a time by 1–2 cm and test again. Comfort beats the numbers. Then come back and enter your real measurements for a closer fit.',
    },
  ];

  total = steps.length;
  $('steps').innerHTML = steps.map((s) => {
    const isDone = done.has(s.id);
    return `<li class="step${isDone ? ' done' : ''}">
      <h3>${s.title} <b>${s.value}</b></h3>
      <figure class="step-fig">${stepDiagram(L, s.id)}</figure>
      <p>${s.body}</p>
      <p class="check">${s.check}</p>
      <p class="fix">${s.fix}</p>
      <div class="step-actions">
        <label><input type="checkbox" data-step="${s.id}"${isDone ? ' checked' : ''}> Done</label>
        <button type="button" data-view="${s.view}">Show in 3D</button>
      </div>
    </li>`;
  }).join('');
  progress();
}
