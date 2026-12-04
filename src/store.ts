// localStorage wrapper that never throws (sandboxed frames may refuse storage).
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return typeof fallback === 'object' && fallback && !Array.isArray(fallback) ? { ...fallback, ...v } : v;
  } catch {
    return fallback;
  }
}
export function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

export type Units = 'metric' | 'imperial';
export const prefs = load('owlab:prefs', { units: 'metric' as Units, sens: 5, dpi: 800, cal: 1, raw: true, xhair: 'cross', sound: true });
export function savePrefs() { save('owlab:prefs', prefs); }

// shared sensitivity listeners (setup tab and aim tab stay in sync)
const sensListeners: (() => void)[] = [];
export function onSens(f: () => void) { sensListeners.push(f); }
export function setSens(sens: number, dpi: number) {
  if (Number.isFinite(sens) && sens > 0) prefs.sens = sens;
  if (Number.isFinite(dpi) && dpi > 0) prefs.dpi = dpi;
  savePrefs();
  sensListeners.forEach((f) => f());
}

const unitListeners: (() => void)[] = [];
export function onUnits(f: () => void) { unitListeners.push(f); }
export function setUnits(u: Units) { prefs.units = u; savePrefs(); unitListeners.forEach((f) => f()); }

export const toDisp = (cm: number) => (prefs.units === 'metric' ? cm : cm / 2.54);
export const fromDisp = (x: number) => (prefs.units === 'metric' ? x : x * 2.54);
export const massToDisp = (kg: number) => (prefs.units === 'metric' ? kg : kg * 2.20462);
export const massFromDisp = (x: number) => (prefs.units === 'metric' ? x : x / 2.20462);
export const lenUnit = () => (prefs.units === 'metric' ? 'cm' : 'in');
export const massUnit = () => (prefs.units === 'metric' ? 'kg' : 'lb');
export function fmtLen(cm: number, digits?: number) {
  const d = digits ?? (prefs.units === 'metric' ? 1 : 1);
  return `${toDisp(cm).toFixed(d)} ${lenUnit()}`;
}
