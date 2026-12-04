import { compute, DEFAULT_INPUTS, type Inputs } from '../src/ergo/model';
const cases: Partial<Inputs>[] = [
  {},
  { height: 160, weight: 55 },
  { height: 195, weight: 110, style: 'arm', sens: 3, dpi: 800 },
  { style: 'wrist', sens: 10, dpi: 1600, kb: '60' },
  { deskMode: 'fixed', fixedDesk: 74 },
  { monitorIn: 27, eyeLine: 'third' },
  { aspect: '21:9', monitorIn: 34 },
];
for (const c of cases) {
  const L = compute({ ...DEFAULT_INPUTS, ...c });
  const r = L.results;
  const f = (x: number) => x.toFixed(1);
  console.log(JSON.stringify(c));
  console.log(`  seat ${f(r.seatHeight)} desk ${f(r.deskHeight)} foot ${f(r.footrest)} eye ${f(r.eyeHeight)} dist ${f(r.monitorDistance)} fromEdge ${f(r.monitorFromEdge)} botAboveDesk ${f(r.screenBottomAboveDesk)} gaze ${f(r.gaze)}`);
  console.log(`  kbEdge ${f(r.kbFromEdge)} mouseEdge ${f(r.mouseFromEdge)} sep ${f(r.handSeparation)} kbAngle ${r.kbAngle} chest ${f(r.chestToEdge)} knee ${f(r.kneeAngle)} hip ${f(r.hipAngle)} elbow ${f(r.elbowAngleL)}/${f(r.elbowAngleR)} thighClr ${f(r.thighClearance)} cm360 ${f(r.cm360)} pad ${r.padName} depth ${f(r.deskDepthMin)} width ${f(r.deskWidthMin)}`);
  if (L.warnings.length) console.log('  WARN', L.warnings.join(' | '));
}
