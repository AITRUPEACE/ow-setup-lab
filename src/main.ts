import './style.css';
import { initSetup } from './ergo/ui';
import { initAim } from './aim/aim';
import { initReaction } from './reaction/reaction';
import { prefs, setUnits, type Units } from './store';

type View = 'setup' | 'aim' | 'reaction';
const VIEWS: View[] = ['setup', 'aim', 'reaction'];
let current: View = 'setup';

const aim = initAim(() => current === 'aim');
const reaction = initReaction(() => current === 'reaction');
initSetup();

function show(v: View) {
  if (current === 'aim' && v !== 'aim') aim?.onHide();
  if (current === 'reaction' && v !== 'reaction') reaction.onHide();
  current = v;
  for (const id of VIEWS) document.getElementById(`view-${id}`)!.hidden = id !== v;
  document.querySelectorAll<HTMLElement>('.tabs a').forEach((a) => {
    const on = a.dataset.view === v;
    a.classList.toggle('on', on);
    a.setAttribute('aria-selected', String(on));
  });
}
const fromHash = () => {
  const h = location.hash.replace('#', '') as View;
  show(VIEWS.includes(h) ? h : 'setup');
};
window.addEventListener('hashchange', fromHash);
fromHash();

const syncUnits = () =>
  document.querySelectorAll<HTMLElement>('[data-units]').forEach((b) => {
    const on = b.dataset.units === prefs.units;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
document.querySelectorAll<HTMLElement>('[data-units]').forEach((b) =>
  b.addEventListener('click', () => { setUnits(b.dataset.units as Units); syncUnits(); }),
);
syncUnits();
