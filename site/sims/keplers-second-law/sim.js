// Kepler's second law: a planet on an ellipse (semi-major axis 1 AU) around the
// Sun. The year is cut into equal time slices; each shaded wedge is the area
// the Sun-planet line swept in one slice, measured geometrically from the
// planet's actual positions. They all come out the same, because gravity
// exerts no torque about the Sun and angular momentum is conserved.
const GM = 4 * Math.PI ** 2, A = 1, KMS = 4.740470;   // AU³/yr², AU, km/s per AU/yr
const sim = new Sim({
  name: 'keplers-second-law',
  columns: ['t (yr)', 'x (AU)', 'y (AU)', 'r (AU)', 'speed (km/s)', 'angular momentum per kg (AU^2/yr)', 'slice', 'area swept so far (AU^2)'],
  dt: 1e-5,
  sampleEvery: 1 / 1000,
  speed: 1 / 12,
});

sim.slider('e', { label: 'Eccentricity', min: 0, max: 0.9, step: 0.05, value: 0.6 });
sim.slider('n', { label: 'Time slices per orbit', min: 4, max: 24, step: 1, value: 12 });

const scene = sim.canvas('Each wedge is the area swept in the same amount of time: thin and long near aphelion, short and wide near perihelion.', 16 / 9);
const bars = sim.canvas('Area of each wedge, measured from the path. Dashed: πab / n, the area of the ellipse shared equally.', 5 / 2);
const speedPlot = sim.canvas('Speed through the year: fastest at perihelion, slowest at aphelion.', 5 / 2);
sim.addReadouts({
  r: ['Distance from the Sun', 'AU', 3],
  v: ['Speed', 'km/s', 2],
  ratio: ['Speed ratio perihelion / aphelion', '', 2],
  rate: ['Area swept per year', 'AU²', 4],
  expect: ['Expected wedge area πab / n', 'AU²', 4],
  spread: ['Wedge areas differ by', '%', 3],
});

let s, areas, pts, total, slice;
const b = () => A * Math.sqrt(1 - sim.v.e ** 2);

sim.setup = () => {
  const { e } = sim.v;
  s = [A * (1 - e), 0, 0, Math.sqrt(GM * (1 + e) / (A * (1 - e)))];   // at perihelion
  areas = Array(sim.v.n).fill(0);
  pts = Array.from({ length: sim.v.n }, () => []);
  pts[0].push([s[0], s[1]]);
  total = 0;
  slice = 0;
};

let steps = 0;
sim.step = dt => {
  const [x0, y0] = s;
  s = Sim.rk4(s, ([x, y, vx, vy]) => { const r3 = Math.hypot(x, y) ** 3; return [vx, vy, -GM * x / r3, -GM * y / r3]; }, dt);
  const dA = 0.5 * Math.abs(x0 * s[1] - s[0] * y0);     // the thin triangle Sun-old-new
  const k = Math.min(Math.floor((sim.time + dt / 2) / (1 / sim.v.n)), sim.v.n - 1);
  areas[k] += dA;
  total += dA;
  if (k !== slice) { pts[slice].push([x0, y0]); pts[k].push([x0, y0]); slice = k; }
  if (++steps % 20 === 0) pts[k].push([s[0], s[1]]);
  if (sim.time + dt >= 1 - 1e-9) { pts[k].push([s[0], s[1]]); sim.finish(); }
};

sim.sample = () => {
  const [x, y, vx, vy] = s;
  return [sim.time, x, y, Math.hypot(x, y), Math.hypot(vx, vy) * KMS, x * vy - y * vx, slice + 1, total];
};

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const { e, n } = sim.v;
  const cxe = -A * e;                                   // ellipse centre (Sun at the origin focus)
  const sc = Math.min((w - 40) / (2 * A), (h - 30) / (2 * b()));
  const ox = w / 2 - cxe * sc, oy = h / 2;
  const X = x => ox + x * sc, Y = y => oy - y * sc;

  // wedges
  pts.forEach((p, k) => {
    if (p.length < 2) return;
    ctx.fillStyle = `color-mix(in srgb, ${c.series[k % 2 ? 0 : 2]} ${k % 2 ? 30 : 30}%, transparent)`;
    ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    for (const [x, y] of p) ctx.lineTo(X(x), Y(y));
    ctx.closePath(); ctx.fill();
  });
  // the orbit
  ctx.strokeStyle = c.muted; ctx.lineWidth = 1.2; ctx.setLineDash([5, 5]);
  ctx.beginPath(); ctx.ellipse(X(cxe), Y(0), A * sc, b() * sc, 0, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);
  // Sun and planet
  ctx.fillStyle = c.series[1];
  ctx.beginPath(); ctx.arc(X(0), Y(0), 9, 0, 2 * Math.PI); ctx.fill();
  Sim.text(ctx, 'Sun', X(0), Y(0) + 24, { color: c.muted, align: 'center', size: 11 });
  const [x, y, vx, vy] = s, v = Math.hypot(vx, vy);
  ctx.strokeStyle = c.fg; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(x), Y(y)); ctx.stroke();
  Sim.arrow(ctx, X(x), Y(y), X(x) + vx * 3, Y(y) - vy * 3, c.series[3], { label: `${(v * KMS).toFixed(1)} km/s` });
  ctx.fillStyle = c.fg;
  ctx.beginPath(); ctx.arc(X(x), Y(y), 6, 0, 2 * Math.PI); ctx.fill();
  Sim.text(ctx, 'perihelion', X(A * (1 - e)) + 6, Y(0) - 8, { color: c.muted, size: 11 });
  Sim.text(ctx, 'aphelion', X(-A * (1 + e)) - 6, Y(0) - 8, { color: c.muted, align: 'right', size: 11 });

  // bar chart of the wedge areas
  const expect = Math.PI * A * b() / n;
  const P = Sim.plot(bars, {
    colors: c, x: { label: 'Time slice', min: 0.5, max: n + 0.5 }, y: { label: 'Area (AU²)', min: 0, max: expect * 1.35 },
    series: [{ points: [[0.5, expect], [n + 0.5, expect]], color: c.fg, dash: [6, 4], label: 'πab / n' }],
  });
  areas.forEach((a, k) => {
    if (!a) return;
    const bw = (P.X(1) - P.X(0)) * 0.7;
    bars.ctx.fillStyle = c.series[k % 2 ? 0 : 2];
    bars.ctx.fillRect(P.X(k + 1) - bw / 2, P.Y(a), bw, P.Y(0) - P.Y(a));
  });

  const t = sim.rows.map(r => r[0]);
  Sim.plot(speedPlot, {
    colors: c, x: { label: 'Time (yr)', min: 0, max: 1 }, y: { label: 'Speed (km/s)', zero: true },
    series: [{ points: sim.rows.map((r, i) => [t[i], r[4]]), color: c.series[3] }],
  });

  const done = areas.slice(0, sim.time >= 1 - 1e-9 ? n : slice);   // completed wedges only
  const mean = done.reduce((p, q) => p + q, 0) / done.length;
  sim.show('r', Math.hypot(x, y));
  sim.show('v', v * KMS);
  sim.show('ratio', (1 + e) / (1 - e));
  sim.show('rate', (x * vy - y * vx) / 2);
  sim.show('expect', expect);
  sim.show('spread', done.length > 1 ? 100 * (Math.max(...done) - Math.min(...done)) / mean : NaN);
};

sim.start();
