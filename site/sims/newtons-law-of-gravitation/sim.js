// Newton's cannon: launch a satellite sideways from some height above the
// Earth and let F = G M m / r² do the rest. Too slow and it falls back; at the
// circular speed it falls around the Earth forever; past escape speed it
// leaves. The dashed curve is the orbit predicted from the launch conditions.
const GM = 3.986004e14, RE = 6.371e6;     // Earth: m³/s², m
const sim = new Sim({
  name: 'newtons-law-of-gravitation',
  columns: ['t (s)', 'x (m)', 'y (m)', 'vx (m/s)', 'vy (m/s)', 'r (m)', 'speed (m/s)', 'gravity force (N)', 'KE per kg (J/kg)', 'PE per kg (J/kg)', 'energy per kg (J/kg)'],
});

sim.slider('alt', { label: 'Launch altitude', unit: 'km', min: 200, max: 20000, step: 100, value: 400 });
sim.slider('v', { label: 'Launch speed', unit: 'km/s', min: 3, max: 12, step: 0.01, value: 7.67 });
sim.slider('m', { label: 'Satellite mass', unit: 'kg', min: 100, max: 5000, step: 100, value: 1000 });

const scene = sim.canvas('Launched sideways from the top. Earth to scale. Arrows: velocity (green) and gravity\'s pull (red). Dashed: the orbit predicted from the launch.', 16 / 10);
const altPlot = sim.canvas('Altitude against time. Flat means a circular orbit.', 5 / 2);
const ePlot = sim.canvas('Energy per kilogram. Kinetic and potential trade off; their sum stays fixed.', 5 / 2);
sim.addReadouts({
  status: ['Status'],
  h: ['Altitude', 'km', 0],
  speed: ['Speed', 'km/s', 3],
  F: ['Gravity on the satellite', 'N', 0],
  g: ['g at this height', 'm/s²', 3],
  vc: ['Circular speed at launch', 'km/s', 3],
  ve: ['Escape speed at launch', 'km/s', 3],
  T: ['Orbital period', 'min', 1],
});

let s, done, plan;
const r0 = () => RE + sim.v.alt * 1e3;
const accel = ([x, y]) => { const r3 = Math.hypot(x, y) ** 3; return [-GM * x / r3, -GM * y / r3]; };

/** The orbit fixed by the launch: energy, eccentricity, period, apoapsis... */
function orbit() {
  const r = r0(), v = sim.v.v * 1e3;
  const E = v * v / 2 - GM / r, h = r * v, p = h * h / GM;
  const e = Math.abs(p / r - 1);                 // launched sideways: r0 is an apsis
  const a = E < 0 ? -GM / (2 * E) : Infinity;
  return { E, p, e, a, T: E < 0 ? 2 * Math.PI * Math.sqrt(a ** 3 / GM) : Infinity, peri: p / (1 + e), apo: e < 1 ? p / (1 - e) : Infinity,
           // periapsis direction: up (where we launch) when faster than circular
           periUp: v * v >= GM / r };
}

sim.setup = () => {
  s = [0, r0(), sim.v.v * 1e3, 0];               // launched from the top, heading right
  done = '';
  plan = orbit();
  // pace the clock: one orbit (or the escape) takes about 8 real seconds
  const span = Number.isFinite(plan.T) ? plan.T : 6 * RE / (sim.v.v * 1e3);
  sim.speed = span / 8;
  sim.dt = span / 40000;
  sim.sampleEvery = span / 500;
};

sim.step = dt => {
  s = Sim.rk4(s, ([x, y, vx, vy]) => [vx, vy, ...accel([x, y])], dt);
  const r = Math.hypot(s[0], s[1]);
  if (r < RE) done = 'hit the ground';
  else if (!Number.isFinite(plan.T) && r > 12 * RE) done = 'escaped';
  else if (Number.isFinite(plan.T) && sim.time + dt >= plan.T - 1e-6) done = 'one full orbit, back where it started';
  if (done) sim.finish();
};

sim.sample = () => {
  const [x, y, vx, vy] = s, r = Math.hypot(x, y), v = Math.hypot(vx, vy);
  return [sim.time, x, y, vx, vy, r, v, GM * sim.v.m / (r * r), v * v / 2, -GM / r, v * v / 2 - GM / r];
};

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const reach = Math.min(Math.max(plan.apo, r0()) * 1.12, 8 * RE);
  const sc = Math.min(w, h) / 2 / reach;
  const cx = w / 2, cy = h / 2;
  const X = x => cx + x * sc, Y = y => cy - y * sc;

  // the Earth
  ctx.fillStyle = `color-mix(in srgb, ${c.series[0]} 35%, ${c.bg})`;
  ctx.beginPath(); ctx.arc(cx, cy, RE * sc, 0, 2 * Math.PI); ctx.fill();
  Sim.text(ctx, 'Earth', cx, cy + 4, { color: c.fg, align: 'center', size: 12, weight: 600 });

  // predicted conic: r(φ) = p / (1 + e cos(φ - φp))
  const phiP = plan.periUp ? Math.PI / 2 : -Math.PI / 2;
  ctx.strokeStyle = c.muted; ctx.setLineDash([5, 5]); ctx.lineWidth = 1.2; ctx.beginPath();
  let pen = false;
  for (let k = 0; k <= 720; k++) {
    const phi = k / 720 * 2 * Math.PI, den = 1 + plan.e * Math.cos(phi - phiP);
    const r = den > 0.02 ? plan.p / den : Infinity;
    if (!Number.isFinite(r) || r > 20 * RE || r < RE) { pen = false; continue; }   // only the part above ground
    const px = X(r * Math.cos(phi)), py = Y(r * Math.sin(phi));
    if (pen) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    pen = true;
  }
  ctx.stroke(); ctx.setLineDash([]);

  // the path so far
  ctx.strokeStyle = c.series[1]; ctx.lineWidth = 2; ctx.beginPath();
  sim.rows.forEach((r, i) => (i ? ctx.lineTo(X(r[1]), Y(r[2])) : ctx.moveTo(X(r[1]), Y(r[2]))));
  ctx.lineTo(X(s[0]), Y(s[1])); ctx.stroke();

  const [x, y, vx, vy] = s, r = Math.hypot(x, y), v = Math.hypot(vx, vy), g = GM / (r * r);
  const sx = X(x), sy = Y(y);
  Sim.arrow(ctx, sx, sy, sx + vx / 1000 * 7, sy - vy / 1000 * 7, c.series[2], { label: `${(v / 1000).toFixed(2)} km/s` });
  Sim.arrow(ctx, sx, sy, sx - x / r * g * 6, sy + y / r * g * 6, c.series[3], { label: `${g.toFixed(2)} m/s²` });
  ctx.fillStyle = c.fg; ctx.beginPath(); ctx.arc(sx, sy, 4.5, 0, 2 * Math.PI); ctx.fill();

  const tMax = Number.isFinite(plan.T) && plan.peri >= RE ? plan.T / 60 : Math.max(sim.time / 60, 1);   // a crash ends early
  const t = sim.rows.map(row => row[0] / 60);
  Sim.plot(altPlot, {
    colors: c, x: { label: 'Time (min)', min: 0, max: tMax }, y: { label: 'Altitude (km)', zero: true },
    series: [{ points: sim.rows.map((row, i) => [t[i], (row[5] - RE) / 1000]), color: c.series[1] }],
  });
  const MJ = 1e-6;
  Sim.plot(ePlot, {
    colors: c, x: { label: 'Time (min)', min: 0, max: tMax }, y: { label: 'Energy (MJ/kg)', zero: true },
    series: [
      { points: sim.rows.map((row, i) => [t[i], row[8] * MJ]), color: c.series[2], label: 'Kinetic' },
      { points: sim.rows.map((row, i) => [t[i], row[9] * MJ]), color: c.series[0], label: 'Potential' },
      { points: sim.rows.map((row, i) => [t[i], row[10] * MJ]), color: c.fg, label: 'Total', dash: [6, 4] },
    ],
  });

  const vc = Math.sqrt(GM / r0()), ve = Math.sqrt(2 * GM / r0());
  const kind = plan.E >= 0 ? 'escape' : plan.peri < RE ? 'falls back to Earth' : Math.abs(sim.v.v * 1e3 - vc) < 0.005 * vc ? 'circular orbit' : 'elliptical orbit';
  sim.show('status', done || kind);
  sim.show('h', Math.max(r - RE, 0) / 1000);
  sim.show('speed', v / 1000);
  sim.show('F', g * sim.v.m);
  sim.show('g', g);
  sim.show('vc', vc / 1000);
  sim.show('ve', ve / 1000);
  sim.show('T', plan.peri < RE ? NaN : plan.T / 60);
};

sim.start();
