// Newton's third law: two carts on a frictionless track push or pull on each
// other. The forces are equal and opposite at every instant, so the momentum
// each gains is equal and opposite too, and the total stays zero.
const RUN = 4;
const sim = new Sim({
  name: 'newtons-third-law',
  columns: ['t (s)', 'xA (m)', 'vA (m/s)', 'F on A (N)', 'pA (kg m/s)', 'xB (m)', 'vB (m/s)', 'F on B (N)', 'pB (kg m/s)', 'total p (kg m/s)'],
  dt: 1 / 2000,
  sampleEvery: 0.01,
});

sim.select('mode', { label: 'Interaction', options: { push: 'Spring pushes them apart', pull: 'Attraction pulls them together' }, value: 'push' });
sim.slider('mA', { label: 'Mass of cart A', unit: 'kg', min: 0.5, max: 10, step: 0.5, value: 2 });
sim.slider('mB', { label: 'Mass of cart B', unit: 'kg', min: 0.5, max: 10, step: 0.5, value: 6 });
sim.slider('F', { label: 'Force between them', unit: 'N', min: 1, max: 30, step: 1, value: 12 });
sim.slider('tau', { label: 'Spring contact time', unit: 's', min: 0.1, max: 1, step: 0.05, value: 0.5 });

const scene = sim.canvas('Each arrow is the force the other cart exerts. Dashed: the centre of mass, which never moves.', 16 / 4.5, 16 / 10);
const forcePlot = sim.canvas('Force on each cart: mirror images (Newton\'s third law).', 5 / 2);
const momPlot = sim.canvas('Momentum of each cart and of the pair.', 5 / 2);
sim.addReadouts({
  FA: ['Force on A', 'N', 2],
  FB: ['Force on B', 'N', 2],
  aA: ['Acceleration of A', 'm/s²', 2],
  aB: ['Acceleration of B', 'm/s²', 2],
  pA: ['Momentum of A', 'kg m/s', 2],
  pB: ['Momentum of B', 'kg m/s', 2],
  p: ['Total momentum', 'kg m/s', 2],
});

const W = 0.5;  // cart width, m
let A, B, F, stuck;

sim.setup = () => {
  const gap = sim.v.mode === 'push' ? 0.4 : 4;
  A = { m: sim.v.mA, x: -gap / 2 - W / 2, v: 0 };
  B = { m: sim.v.mB, x: gap / 2 + W / 2, v: 0 };
  stuck = false;
  force();
  // the view spans where the carts will be at the end of the run
  const impulse = sim.v.mode === 'push' ? sim.v.F * sim.v.tau : 0;
  const reach = m => (impulse / m) * (RUN - sim.v.tau / 2);
  sim.span = Math.max(3, 1 + Math.max(reach(A.m), reach(B.m)) + gap / 2 + W);
};

function force() {
  // F is the force on B; A feels -F
  if (sim.v.mode === 'push') F = sim.time < sim.v.tau ? sim.v.F : 0;
  else F = stuck ? 0 : -sim.v.F;
}

sim.step = dt => {
  force();
  for (const [cart, f] of [[A, -F], [B, F]]) {
    cart.x += cart.v * dt + 0.5 * (f / cart.m) * dt * dt;
    cart.v += (f / cart.m) * dt;
  }
  if (sim.v.mode === 'pull' && !stuck && B.x - A.x <= W) {
    // they meet and stick: a perfectly inelastic collision conserves momentum
    const v = (A.m * A.v + B.m * B.v) / (A.m + B.m);
    A.v = B.v = v;
    const mid = (A.x + B.x) / 2;
    A.x = mid - W / 2; B.x = mid + W / 2;
    stuck = true;
    force();
  }
  if (sim.time + dt >= RUN - 1e-9) sim.finish();
};

sim.sample = () => {
  force();
  const pA = A.m * A.v, pB = B.m * B.v;
  return [sim.time, A.x, A.v, -F, pA, B.x, B.v, F, pB, pA + pB];
};

// Carts are drawn 70 px wide, growing outward from their inner (facing) edges,
// which are placed to scale -- so the gap between them is always true.
function cart(ctx, X, y, k, color, label, c, side) {
  const inner = X(k.x - side * W / 2), h = 34;
  const x0 = side < 0 ? inner - 70 : inner, x1 = x0 + 70;
  ctx.fillStyle = color;
  ctx.fillRect(x0, y - h - 8, x1 - x0, h);
  ctx.fillStyle = c.fg;
  for (const wx of [x0 + 9, x1 - 9]) { ctx.beginPath(); ctx.arc(wx, y - 5, 5, 0, 2 * Math.PI); ctx.fill(); }
  Sim.text(ctx, `${label}  ${k.m} kg`, (x0 + x1) / 2, y - h / 2 - 4, { color: c.bg, align: 'center', size: 11, weight: 600 });
}

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const X = m => w / 2 + m / sim.span * (w / 2 - 90);
  const y = h - 40;
  Sim.ground(ctx, X, y, -sim.span, sim.span, c, w);

  // centre of mass
  const xcm = (A.m * A.x + B.m * B.x) / (A.m + B.m);
  ctx.strokeStyle = c.muted; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(X(xcm), 8); ctx.lineTo(X(xcm), y); ctx.stroke(); ctx.setLineDash([]);

  // the spring or the pull between them
  const ax = X(A.x + W / 2), bx = X(B.x - W / 2), sy = y - 25;
  if (sim.v.mode === 'push' && F) {
    ctx.strokeStyle = c.fg; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ax, sy);
    for (let i = 1; i < 10; i++) ctx.lineTo(ax + (bx - ax) * i / 10, sy + (i % 2 ? -7 : 7));
    ctx.lineTo(bx, sy); ctx.stroke();
  } else if (sim.v.mode === 'pull' && !stuck) {
    ctx.strokeStyle = c.muted; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(ax, sy); ctx.lineTo(bx, sy); ctx.stroke(); ctx.setLineDash([]);
  }
  cart(ctx, X, y, A, c.series[3], 'A', c, -1);
  cart(ctx, X, y, B, c.series[0], 'B', c, 1);

  if (F) {
    const fs = 60 / sim.v.F, ay = y - 62;
    const xa = X(A.x + W / 2) - 35, xb = X(B.x - W / 2) + 35;   // cart centres as drawn
    Sim.arrow(ctx, xa, ay, xa - F * fs, ay, c.series[3], { label: `${Math.abs(F)} N`, align: F > 0 ? 'right' : 'left' });
    Sim.arrow(ctx, xb, ay, xb + F * fs, ay, c.series[0], { label: `${Math.abs(F)} N`, align: F > 0 ? 'left' : 'right' });
  }

  const t = sim.rows.map(r => r[0]);
  const series = (col, color, label) => ({ points: sim.rows.map((r, i) => [t[i], r[col]]), color, label });
  Sim.plot(forcePlot, {
    colors: c, x: { label: 'Time (s)', min: 0, max: RUN }, y: { label: 'Force (N)', min: -sim.v.F * 1.15, max: sim.v.F * 1.15 },
    series: [series(3, c.series[3], 'On A'), series(7, c.series[0], 'On B')],
  });
  const pMax = sim.v.mode === 'push' ? sim.v.F * sim.v.tau : sim.v.F * 2;
  Sim.plot(momPlot, {
    colors: c, x: { label: 'Time (s)', min: 0, max: RUN }, y: { label: 'Momentum (kg m/s)', zero: true, min: -pMax * 1.15, max: pMax * 1.15 },
    series: [series(4, c.series[3], 'A'), series(8, c.series[0], 'B'), { ...series(9, c.fg, 'Total'), dash: [6, 4] }],
  });

  sim.show('FA', -F);
  sim.show('FB', F);
  sim.show('aA', -F / A.m);
  sim.show('aB', F / B.m);
  const tidy = p => (Math.abs(p) < 1e-9 ? 0 : p);   // hide floating-point dust
  sim.show('pA', tidy(A.m * A.v));
  sim.show('pB', tidy(B.m * B.v));
  sim.show('p', tidy(A.m * A.v + B.m * B.v));
};

sim.start();
