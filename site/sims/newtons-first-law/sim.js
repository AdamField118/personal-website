// Newton's first law: push a block for a while, then let go and watch what it
// does with no applied force. Friction (if any) is the only force left.
const G = 9.81;
const sim = new Sim({
  name: 'newtons-first-law',
  columns: ['t (s)', 'x (m)', 'v (m/s)', 'a (m/s^2)', 'applied force (N)', 'friction (N)', 'net force (N)'],
  dt: 1 / 1000,
  sampleEvery: 0.02,
});

const SURFACES = { 0: 'Frictionless (μ = 0)', 0.03: 'Ice (μ = 0.03)', 0.3: 'Wood on wood (μ = 0.3)', 0.7: 'Rubber on concrete (μ = 0.7)' };
sim.select('mu', { label: 'Surface', options: SURFACES, value: '0' });
sim.slider('m', { label: 'Mass', unit: 'kg', min: 0.5, max: 10, step: 0.5, value: 2 });
sim.slider('F', { label: 'Push force', unit: 'N', min: 0, max: 50, step: 1, value: 10 });
sim.slider('tPush', { label: 'Push for', unit: 's', min: 0, max: 3, step: 0.1, value: 1 });
sim.slider('v0', { label: 'Starting velocity', unit: 'm/s', min: 0, max: 5, step: 0.1, value: 0 });

const scene = sim.canvas('The camera follows the block. Arrows: push (orange), friction (red), velocity (green).', 16 / 4.5, 16 / 10);
const plot = sim.canvas('Velocity against time. A flat line means no net force.', 5 / 2);
sim.addReadouts({
  status: ['Status'],
  x: ['Position', 'm', 2],
  v: ['Velocity', 'm/s', 2],
  a: ['Acceleration', 'm/s²', 2],
  Fnet: ['Net force', 'N', 2],
});

let x, v, a, applied, friction;
const mu = () => +sim.v.mu;

function forces() {
  const { m, F } = sim.v;
  applied = sim.time < sim.v.tPush ? F : 0;
  const fMax = mu() * m * G;
  if (Math.abs(v) < 1e-9) {
    // at rest: friction cancels the push up to its maximum
    friction = Math.abs(applied) <= fMax ? -applied : -Math.sign(applied) * fMax;
  } else {
    friction = -Math.sign(v) * fMax;
  }
  a = (applied + friction) / m;
}

sim.setup = () => {
  x = 0;
  v = sim.v.v0;
  forces();
};

sim.step = dt => {
  forces();
  const vNew = v + a * dt;
  // friction stops a sliding block; it never reverses it
  if (applied === 0 && v !== 0 && Math.sign(vNew) !== Math.sign(v)) {
    x += v * dt / 2;
    v = 0;
    forces();
  } else {
    x += (v + vNew) / 2 * dt;
    v = vNew;
  }
  if (sim.time > sim.v.tPush && v === 0) sim.finish();
  if (sim.time > 60) sim.finish();
};

sim.sample = () => [sim.time, x, v, a, applied, friction, applied + friction];

function status() {
  if (sim.time < sim.v.tPush && sim.v.F > 0) return v === 0 ? 'pushed, but held by friction' : 'being pushed';
  if (v === 0) return 'at rest';
  if (Math.abs(friction) > 0) return 'slowing: friction is the only force';
  return 'constant velocity: no net force';
}

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const span = 12;                                 // metres across the view
  const left = x - span * 0.4;                     // room behind the block for the arrows
  const X = m => (m - left) / span * w;
  const groundY = h - 40;

  // surface texture shows friction
  if (mu() > 0) {
    ctx.fillStyle = `color-mix(in srgb, ${c.series[1]} ${Math.round(mu() * 40)}%, transparent)`;
    ctx.fillRect(0, groundY, w, 8);
  }
  Sim.ground(ctx, X, groundY, left, left + span, c, w);

  const bw = 56, bh = 38, bx = X(x), by = groundY - bh;
  ctx.fillStyle = c.series[0];
  ctx.fillRect(bx - bw / 2, by, bw, bh);
  Sim.text(ctx, `${sim.v.m} kg`, bx, by + bh / 2 + 4, { color: c.bg, align: 'center', size: 11, weight: 600 });

  const fs = 3;  // px per newton
  const cy = by + 10;                              // push near the top, friction near the bottom
  if (applied) Sim.arrow(ctx, bx - bw / 2 - 4 - applied * fs, cy, bx - bw / 2 - 4, cy, c.series[1], { label: `push ${applied.toFixed(0)} N`, align: 'right' });
  if (friction) {
    // drawn at the surface, from the block's trailing edge
    const fx = bx + Math.sign(friction) * bw / 2, fy = groundY - 8;
    Sim.arrow(ctx, fx, fy, fx + friction * fs, fy, c.series[3], { label: `friction ${Math.abs(friction).toFixed(1)} N` });
  }
  if (v) Sim.arrow(ctx, bx, by - 14, bx + v * 12, by - 14, c.series[2], { label: `${v.toFixed(2)} m/s` });

  const tMax = Math.max(sim.v.tPush * 2, 8, sim.time);
  Sim.plot(plot, {
    colors: c,
    x: { label: 'Time (s)', min: 0, max: tMax },
    y: { label: 'Velocity (m/s)', zero: true },
    series: [{ points: sim.rows.map(r => [r[0], r[2]]), color: c.series[2] }],
  });

  sim.show('status', status());
  sim.show('x', x);
  sim.show('v', v);
  sim.show('a', a);
  sim.show('Fnet', applied + friction);
};

sim.start();
