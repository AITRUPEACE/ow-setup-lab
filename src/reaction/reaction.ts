// Reaction time trainer: simple visual, go/no-go (choice) and audio cue.
import { load, save } from '../store';
import { bindSeg, syncSeg } from '../ergo/ui';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Mode = 'visual' | 'choice' | 'audio';
const TRIALS = 10;
const HINTS: Record<Mode, string> = {
  visual: 'Wait for green, then click or press Space. Ten tries per session.',
  choice: 'Green means click. Orange means hold still: clicking it counts as an error. Trains the trigger discipline you need for peeks.',
  audio: 'The pad stays dark. Click on the beep. Sound reaction is usually 30–50 ms quicker than sight.',
};

interface Session { at: number; mode: Mode; avg: number; best: number; median: number; errors: number }

export function initReaction(isActive: () => boolean) {
  const pad = $('react-pad');
  const big = $('react-big'), small = $('react-small');
  let mode: Mode = load<{ mode: Mode }>('owlab:rmode', { mode: 'visual' }).mode;
  let history: Session[] = load<Session[]>('owlab:rhist', []);
  if (!Array.isArray(history)) history = [];
  let times: number[] = [];
  let errors = 0;
  let state: 'idle' | 'wait' | 'go' | 'nogo' | 'result' | 'early' | 'done' = 'idle';
  let t0 = 0;
  let timer = 0;
  let audio: AudioContext | null = null;

  const setPad = (cls: string, b: string, s: string) => {
    pad.className = `react-pad ${cls}`;
    big.textContent = b;
    small.textContent = s;
  };

  function arm() {
    clearTimeout(timer);
    state = 'wait';
    setPad('wait', mode === 'audio' ? 'Listen…' : 'Wait…', mode === 'choice' ? 'Green: click. Orange: don’t.' : 'Don’t click yet.');
    const delay = 1200 + Math.random() * 2600;
    timer = window.setTimeout(fire, delay);
  }

  function fire() {
    const nogo = mode === 'choice' && Math.random() < 0.3;
    requestAnimationFrame(() => {
      t0 = performance.now();
      if (nogo) {
        state = 'nogo';
        setPad('nogo', 'Hold', '');
        timer = window.setTimeout(() => {
          if (state !== 'nogo') return;
          setPad('result', 'Good hold', 'Click to continue.');
          state = 'result';
        }, 1000);
        return;
      }
      state = 'go';
      if (mode === 'audio') { beep(); setPad('wait go-audio', 'Click!', ''); }
      else setPad('go', 'Click!', '');
    });
  }

  function press(ts: number) {
    ensureAudio();
    if (state === 'idle' || state === 'result' || state === 'early') {
      if (times.length >= TRIALS) { resetSession(); }
      arm();
      return;
    }
    if (state === 'done') { resetSession(); arm(); return; }
    if (state === 'wait') {
      clearTimeout(timer);
      state = 'early';
      setPad('early', 'Too soon', 'Click to try again.');
      return;
    }
    if (state === 'nogo') {
      clearTimeout(timer);
      errors++;
      state = 'result';
      setPad('early', 'That was orange', 'Error counted. Click to continue.');
      renderStats();
      return;
    }
    if (state === 'go') {
      const rt = ts - t0;
      times.push(rt);
      renderStats();
      if (times.length >= TRIALS) {
        const s = stats(times);
        history.push({ at: Date.now(), mode, avg: s.avg, best: s.best, median: s.median, errors });
        history = history.slice(-200);
        save('owlab:rhist', history);
        renderHistory();
        state = 'done';
        setPad('result', `${Math.round(s.avg)} ms average`, `${rating(s.median)} · best ${Math.round(s.best)} ms. Click for a new session.`);
      } else {
        state = 'result';
        setPad('result', `${Math.round(rt)} ms`, `${rating(rt)} · ${times.length}/${TRIALS}. Click to keep going.`);
      }
    }
  }

  pad.addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); press(e.timeStamp); } });
  window.addEventListener('keydown', (e) => {
    if (!isActive() || e.repeat) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || (tag === 'button' && document.activeElement !== pad)) return;
      e.preventDefault();
      press(e.timeStamp);
    }
  });

  bindSeg('rmode', (v) => { mode = v as Mode; save('owlab:rmode', { mode }); syncSeg('rmode', mode); $('rmode-hint').textContent = HINTS[mode]; resetSession(); renderHistory(); });
  syncSeg('rmode', mode);
  $('rmode-hint').textContent = HINTS[mode];
  $('react-reset').addEventListener('click', () => resetSession());
  $('react-clear').addEventListener('click', (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Click again to clear'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = 'Clear history'; }, 2500); return; }
    history = history.filter((h) => h.mode !== mode);
    save('owlab:rhist', history);
    b.dataset.confirm = ''; b.textContent = 'Clear history';
    renderHistory();
  });

  function resetSession() {
    clearTimeout(timer);
    times = []; errors = 0; state = 'idle';
    setPad('', 'Click to start', mode === 'audio' ? 'Click when you hear the beep.' : mode === 'choice' ? 'Click on green, hold on orange.' : 'Click or press Space when the screen turns green.');
    renderStats();
  }

  // ---------- stats + charts ----------
  function renderStats() {
    const s = stats(times);
    const cells: [string, string][] = [
      ['Last', times.length ? `${Math.round(times[times.length - 1])} ms` : '–'],
      ['Average', times.length ? `${Math.round(s.avg)} ms` : '–'],
      ['Median', times.length ? `${Math.round(s.median)} ms` : '–'],
      ['Best', times.length ? `${Math.round(s.best)} ms` : '–'],
      ['Consistency', times.length > 1 ? `±${Math.round(s.sd)} ms` : '–'],
      [mode === 'choice' ? 'Errors' : 'Tries', mode === 'choice' ? String(errors) : `${times.length}/${TRIALS}`],
    ];
    $('react-stats').innerHTML = cells.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    drawBars();
  }

  const svg = $('react-svg') as unknown as SVGSVGElement;
  const hsvg = $('react-hist') as unknown as SVGSVGElement;
  function drawBars() {
    const W = svg.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    const pad = { l: 34, r: 8, t: 10, b: 18 };
    const max = Math.max(400, ...times) * 1.05;
    const y = (ms: number) => pad.t + (1 - ms / max) * (H - pad.t - pad.b);
    const bw = (W - pad.l - pad.r) / TRIALS;
    let out = '';
    for (const ms of [100, 200, 300, 400]) if (ms < max) out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(ms)}" y2="${y(ms)}" class="gl"/><text x="${pad.l - 6}" y="${y(ms) + 4}" class="ax" text-anchor="end">${ms}</text>`;
    times.forEach((ms, i) => {
      const x = pad.l + i * bw + bw * 0.18;
      out += `<rect x="${x}" y="${y(ms)}" width="${bw * 0.64}" height="${Math.max(0, H - pad.b - y(ms))}" rx="2" class="bar"/>`;
    });
    if (times.length) {
      const a = stats(times).avg;
      out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(a)}" y2="${y(a)}" class="avg"/>`;
    } else out += `<text x="${W / 2}" y="${H / 2}" class="ax" text-anchor="middle">Your tries appear here</text>`;
    svg.innerHTML = out;
  }
  function renderHistory() {
    const W = hsvg.clientWidth, H = hsvg.clientHeight;
    if (!W || !H) return;
    const hs = history.filter((h) => h.mode === mode).slice(-30);
    if (hs.length < 2) {
      hsvg.innerHTML = `<text x="${W / 2}" y="${H / 2 + 4}" class="ax" text-anchor="middle">${hs.length ? 'One session saved. Finish another to see a trend.' : 'Finish a 10-try session to start a trend.'}</text>`;
      return;
    }
    const pad = { l: 34, r: 10, t: 10, b: 16 };
    const vals = hs.map((h) => h.avg);
    const lo = Math.min(...vals) - 15, hi = Math.max(...vals) + 15;
    const x = (i: number) => pad.l + (i / (hs.length - 1)) * (W - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const path = hs.map((h, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(h.avg).toFixed(1)}`).join('');
    const best = Math.min(...vals);
    hsvg.innerHTML = `<text x="${pad.l - 6}" y="${y(hi - 15) + 4}" class="ax" text-anchor="end">${Math.round(hi - 15)}</text><text x="${pad.l - 6}" y="${y(lo + 15) + 4}" class="ax" text-anchor="end">${Math.round(lo + 15)}</text>
      <path d="${path}" class="trend"/>${hs.map((h, i) => `<circle cx="${x(i)}" cy="${y(h.avg)}" r="${h.avg === best ? 4.5 : 3}" class="${h.avg === best ? 'pt best' : 'pt'}"><title>${new Date(h.at).toLocaleDateString()} · ${Math.round(h.avg)} ms</title></circle>`).join('')}`;
  }
  const ro = new ResizeObserver(() => { drawBars(); renderHistory(); });
  ro.observe(svg);
  ro.observe(hsvg);

  function ensureAudio() {
    if (!audio) { try { audio = new AudioContext(); } catch { audio = null; } }
    audio?.resume().catch(() => {});
  }
  function beep() {
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 1000;
    g.gain.setValueAtTime(0.25, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.18);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.2);
  }

  resetSession();
  renderHistory();
  return { onHide: () => { if (state === 'wait' || state === 'go' || state === 'nogo') resetSession(); } };
}

function stats(xs: number[]) {
  if (!xs.length) return { avg: 0, median: 0, best: 0, sd: 0 };
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
  const s = [...xs].sort((a, b) => a - b);
  const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - avg) ** 2, 0) / xs.length);
  return { avg, median, best: s[0], sd };
}
function rating(ms: number) {
  if (ms < 170) return 'Elite';
  if (ms < 200) return 'Very fast';
  if (ms < 240) return 'Above average';
  if (ms < 290) return 'Average';
  return 'Slow: shake out your hands';
}
