// A one-dimensional collision between two balls. The coefficient of
// restitution e sets how bouncy it is: momentum is always conserved, kinetic
// energy only when e = 1.
const sim = new Sim({
  name: 'momentum-and-collisions',
  columns: ['t (s)', 'x1 (m)', 'v1 (m/s)', 'p1 (kg m/s)', 'KE1 (J)', 'x2 (m)', 'v2 (m/s)', 'p2 (kg m/s)', 'KE2 (J)', 'total p (kg m/s)', 'total KE (J)'],
  dt: 1 / 2000,
  sampleEvery: 0.01,
});

sim.slider('m1', { label: 'Mass of ball 1', unit: 'kg', min: 0.5, max: 10, step: 0.5, value: 2 });
sim.slider('v1', { label: 'Velocity of ball 1', unit: 'm/s', min: -5, max: 5, step: 0.1, value: 3 });
sim.slider('m2', { label: 'Mass of ball 2', unit: 'kg', min: 0.5, max: 10, step: 0.5, value: 4 });
sim.slider('v2', { label: 'Velocity of ball 2', unit: 'm/s', min: -5, max: 5, step: 0.1, value: -1 });
sim.slider('e', { label: 'Restitution e (1 elastic, 0 sticky)', min: 0, max: 1, step: 0.05, value: 1 });

const scene = sim.canvas('Arrows show each ball\'s velocity.', 16 / 4.5, 4 / 3);
const momPlot = sim.canvas('Momentum: the total (dashed) never changes.', 5 / 2);
const kePlot = sim.canvas('Kinetic energy: the total drops in the collision unless e = 1.', 5 / 2);
sim.addReadouts({
  status: ['Status'],
  pBefore: ['Momentum before', 'kg·m/s', 2],
  pAfter: ['Momentum after', 'kg·m/s', 2],
  keBefore: ['KE before', 'J', 2],
  keAfter: ['KE after', 'J', 2],
  keLost: ['KE lost', '%', 1],
});

const radius = m => 0.25 * Math.cbrt(m);
let b1, b2, collided, RUN, view;

/** Velocities just after a collision with restitution e. */
function bounce(m1, u1, m2, u2, e) {
  const p = m1 * u1 + m2 * u2, M = m1 + m2;
  return [(p + m2 * e * (u2 - u1)) / M, (p + m1 * e * (u1 - u2)) / M];
}

sim.setup = () => {
  const { m1, v1, m2, v2, e } = sim.v;
  b1 = { m: m1, x: -2, v: v1, r: radius(m1) };
  b2 = { m: m2, x: 2, v: v2, r: radius(m2) };
  collided = false;
  // plan the run: when (if ever) they meet, and where everyone ends up
  const gap = b2.x - b1.x - b1.r - b2.r, closing = v1 - v2;
  const tc = closing > 0 ? gap / closing : Infinity;
  RUN = Number.isFinite(tc) ? Math.min(Math.max(2.5 * tc, 3), 10) : 3;
  const [w1, w2] = bounce(m1, v1, m2, v2, e);
  const at = (b, w, t) => (t <= tc ? b.x + b.v * t : b.x + b.v * tc + w * (t - tc));
  const xs = [b1.x, b2.x, at(b1, w1, RUN), at(b2, w2, RUN)];
  view = [Math.min(-3, ...xs) - 1.2, Math.max(3, ...xs) + 1.2];   // room for arrow labels
};

sim.step = dt => {
  for (const b of [b1, b2]) b.x += b.v * dt;
  if (!collided && b2.x - b1.x <= b1.r + b2.r && b1.v > b2.v) {
    [b1.v, b2.v] = bounce(b1.m, b1.v, b2.m, b2.v, sim.v.e);
    collided = true;
  }
  if (collided && sim.v.e === 0) b2.x = Math.max(b2.x, b1.x + b1.r + b2.r);  // stuck together
  if (sim.time + dt >= RUN - 1e-9) sim.finish();
};

const ke = b => 0.5 * b.m * b.v * b.v;
sim.sample = () => [sim.time, b1.x, b1.v, b1.m * b1.v, ke(b1), b2.x, b2.v, b2.m * b2.v, ke(b2),
                    b1.m * b1.v + b2.m * b2.v, ke(b1) + ke(b2)];

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const span = view[1] - view[0];
  const X = m => 20 + (m - view[0]) / span * (w - 40);
  const s = (w - 40) / span;  // px per metre
  const y = h - 42;
  Sim.ground(ctx, X, y, view[0], view[1], c, w);
  const top = y - 2 * Math.max(b1.r, b2.r) * s;
  const stuck = collided && Math.abs(b1.v - b2.v) < 1e-9;
  [[b1, c.series[0], 0], [b2, c.series[1], 1]].forEach(([b, color, i]) => {
    const r = b.r * s, cy = y - r;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(X(b.x), cy, r, 0, 2 * Math.PI); ctx.fill();
    if (r >= 14) Sim.text(ctx, `${b.m} kg`, X(b.x), cy + 4, { color: c.bg, align: 'center', size: 11, weight: 600 });   // too small to label on phones
    // one arrow per ball, on its own row so the labels never collide
    if (stuck && i === 1) return;
    const ay = top - 14 - 20 * i, x0 = stuck ? (X(b1.x) + X(b2.x)) / 2 : X(b.x);
    if (Math.abs(b.v) > 1e-9) {
      Sim.arrow(ctx, x0, ay, x0 + b.v * 20, ay, stuck ? c.fg : color,
                { label: `${stuck ? 'together ' : ''}${b.v.toFixed(2)} m/s`, align: b.v < 0 ? 'right' : 'left' });
    }
  });

  const t = sim.rows.map(r => r[0]);
  const series = (col, color, label, dash) => ({ points: sim.rows.map((r, i) => [t[i], r[col]]), color, label, dash });
  Sim.plot(momPlot, {
    colors: c, x: { label: 'Time (s)', min: 0, max: RUN }, y: { label: 'Momentum (kg·m/s)', zero: true },
    series: [series(3, c.series[0], 'Ball 1'), series(7, c.series[1], 'Ball 2'), series(9, c.fg, 'Total', [6, 4])],
  });
  Sim.plot(kePlot, {
    colors: c, x: { label: 'Time (s)', min: 0, max: RUN }, y: { label: 'Kinetic energy (J)', zero: true },
    series: [series(4, c.series[0], 'Ball 1'), series(8, c.series[1], 'Ball 2'), series(10, c.fg, 'Total', [6, 4])],
  });

  const { m1, v1, m2, v2, e } = sim.v;
  const [w1, w2] = bounce(m1, v1, m2, v2, e);
  const meet = v1 > v2;
  const keB = 0.5 * m1 * v1 * v1 + 0.5 * m2 * v2 * v2;
  const keA = meet ? 0.5 * m1 * w1 * w1 + 0.5 * m2 * w2 * w2 : keB;
  sim.show('status', !meet ? 'these balls never meet' : collided ? 'after the collision' : 'approaching');
  sim.show('pBefore', m1 * v1 + m2 * v2);
  sim.show('pAfter', meet ? m1 * w1 + m2 * w2 : m1 * v1 + m2 * v2);
  sim.show('keBefore', keB);
  sim.show('keAfter', keA);
  const lost = keB ? 100 * (keB - keA) / keB : 0;
  sim.show('keLost', Math.abs(lost) < 1e-9 ? 0 : lost);
};

sim.start();
