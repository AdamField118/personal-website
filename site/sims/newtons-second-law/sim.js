// Newton's second law: the same force pulls two carts of different mass for
// five seconds. Each accelerates at a = F_net / m.
const G = 9.81, RUN = 5;
const sim = new Sim({
  name: 'newtons-second-law',
  columns: ['t (s)', 'x1 (m)', 'v1 (m/s)', 'a1 (m/s^2)', 'x2 (m)', 'v2 (m/s)', 'a2 (m/s^2)'],
  dt: 1 / 1000,
  sampleEvery: 0.02,
});

sim.slider('F', { label: 'Force on each cart', unit: 'N', min: 0, max: 40, step: 1, value: 20 });
sim.slider('m1', { label: 'Mass of cart 1', unit: 'kg', min: 0.5, max: 10, step: 0.5, value: 2 });
sim.slider('m2', { label: 'Mass of cart 2', unit: 'kg', min: 0.5, max: 10, step: 0.5, value: 4 });
sim.slider('mu', { label: 'Friction μ', min: 0, max: 0.5, step: 0.05, value: 0 });

const scene = sim.canvas('Both carts feel the same pull (orange). Red: friction, if any.', 16 / 7, 4 / 3);
const plot = sim.canvas('Velocity against time. The slope of each line is that cart\'s acceleration.', 5 / 2);
sim.addReadouts({
  a1: ['Cart 1: F_net / m₁', 'm/s²', 2],
  a2: ['Cart 2: F_net / m₂', 'm/s²', 2],
  v1: ['Cart 1 velocity', 'm/s', 2],
  v2: ['Cart 2 velocity', 'm/s', 2],
  ratio: ['a₁ / a₂', '', 3],
});

const carts = [{}, {}];
function accel(m) {
  const { F, mu } = sim.v;
  const net = F - mu * m * G;          // a cart at rest stays put until the pull beats friction
  return { a: net > 0 ? net / m : 0, friction: net > 0 ? mu * m * G : F };
}

sim.setup = () => {
  carts.forEach((cart, i) => {
    cart.m = sim.v[`m${i + 1}`];
    Object.assign(cart, { x: 0, v: 0 }, accel(cart.m));
    cart.xEnd = 0.5 * cart.a * RUN * RUN;    // where it will be when the run ends
  });
};

sim.step = dt => {
  for (const cart of carts) {
    cart.x += cart.v * dt + 0.5 * cart.a * dt * dt;
    cart.v += cart.a * dt;
  }
  if (sim.time + dt >= RUN - 1e-9) sim.finish();   // the clock adds dt after this step
};

sim.sample = () => [sim.time, ...carts.flatMap(c => [c.x, c.v, c.a])];

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const far = Math.max(2, ...carts.map(k => k.xEnd)) * 1.06;
  const X = m => 70 + (m / far) * (w - 170);   // room on the right for the force arrow
  const lanes = [h * 0.36, h * 0.78];
  const fs = 50 / Math.max(sim.v.F, 1);      // the pull is drawn 50 px long

  carts.forEach((cart, i) => {
    const y = lanes[i];
    Sim.ground(ctx, X, y, 0, far, c, w);
    const bw = 30 + 6 * Math.cbrt(cart.m) * 3, bh = 30, bx = X(cart.x);
    ctx.fillStyle = c.series[i === 0 ? 0 : 4];
    ctx.fillRect(bx - bw, y - bh - 6, bw, bh);
    ctx.fillStyle = c.fg;
    for (const wx of [bx - bw + 8, bx - 8]) { ctx.beginPath(); ctx.arc(wx, y - 4, 4, 0, 2 * Math.PI); ctx.fill(); }
    Sim.text(ctx, `${cart.m} kg`, bx - bw / 2, y - bh / 2 - 2, { color: c.bg, align: 'center', size: 11, weight: 600 });
    Sim.text(ctx, `Cart ${i + 1}`, 8, y - bh - 14, { color: c.muted, size: 12 });   // above the lane, clear of the cart
    Sim.arrow(ctx, bx, y - bh / 2 - 6, bx + sim.v.F * fs, y - bh / 2 - 6, c.series[1], { label: `${sim.v.F} N` });
    if (cart.friction && sim.v.mu) {
      Sim.arrow(ctx, bx - bw, y - 2, bx - bw - cart.friction * fs, y - 2, c.series[3], { label: `${cart.friction.toFixed(1)} N` });
    }
  });

  Sim.plot(plot, {
    colors: c,
    x: { label: 'Time (s)', min: 0, max: RUN },
    y: { label: 'Velocity (m/s)', min: 0, max: Math.max(1, ...carts.map(k => k.a * RUN)) * 1.05 },
    series: [
      { points: sim.rows.map(r => [r[0], r[2]]), color: c.series[0], label: `Cart 1 (${carts[0].m} kg)` },
      { points: sim.rows.map(r => [r[0], r[5]]), color: c.series[4], label: `Cart 2 (${carts[1].m} kg)` },
    ],
  });

  sim.show('a1', carts[0].a);
  sim.show('a2', carts[1].a);
  sim.show('v1', carts[0].v);
  sim.show('v2', carts[1].v);
  sim.show('ratio', carts[1].a ? carts[0].a / carts[1].a : NaN);
};

sim.start();
