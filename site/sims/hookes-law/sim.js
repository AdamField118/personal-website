// A mass hanging from a spring: m x'' = -k x - b x', with x measured downward
// from equilibrium. Gravity only shifts the equilibrium, by Δ = mg/k.
const G = 9.81;
const sim = new Sim({
  name: 'hookes-law',
  columns: ['t (s)', 'x (m)', 'v (m/s)', 'a (m/s^2)', 'spring force (N)', 'KE (J)', 'PE (J)', 'E (J)'],
  sampleEvery: 0.01,
});

sim.slider('m', { label: 'Mass', unit: 'kg', min: 0.1, max: 2, step: 0.1, value: 0.5 });
sim.slider('k', { label: 'Spring constant k', unit: 'N/m', min: 10, max: 200, step: 5, value: 50 });
sim.slider('x0', { label: 'Pull below equilibrium', unit: 'cm', min: -20, max: 20, step: 1, value: 10 });
sim.slider('b', { label: 'Damping b', unit: 'kg/s', min: 0, max: 2, step: 0.05, value: 0 });

const scene = sim.canvas('The spring, to scale. Arrows: spring force (up) and weight (down).', 4 / 3);
const plot = sim.canvas('Displacement from equilibrium against time.', 5 / 2);
sim.addReadouts({
  x: ['Displacement x', 'cm', 1],
  v: ['Velocity', 'm/s', 3],
  F: ['Spring force', 'N', 2],
  stretch: ['Equilibrium stretch mg/k', 'cm', 1],
  T0: ['Period 2π√(m/k)', 's', 3],
  T: ['Measured period', 's', 3],
  E: ['Energy 1/2mv² + 1/2kx²', 'J', 4],
});

const L0 = 0.25;  // natural length of the spring, m
let x, v, lastCrossing, period;
const deriv = ([x, v]) => [v, (-sim.v.k * x - sim.v.b * v) / sim.v.m];

sim.setup = () => {
  x = sim.v.x0 / 100;
  v = 0;
  lastCrossing = null;
  period = NaN;
};

sim.step = dt => {
  const before = x;
  [x, v] = Sim.rk4([x, v], deriv, dt);
  if (before < 0 && x >= 0) {  // downward pass through equilibrium: one period since the last
    const t = sim.time + dt * (-before / (x - before));
    if (lastCrossing != null) period = t - lastCrossing;
    lastCrossing = t;
  }
};

const energy = () => 0.5 * sim.v.m * v * v + 0.5 * sim.v.k * x * x;
sim.sample = () => {
  const { m, k, b } = sim.v;
  const springForce = -k * (m * G / k + x);  // upward is negative: x points down
  return [sim.time, x, v, (-k * x - b * v) / m, -springForce, 0.5 * m * v * v, 0.5 * k * x * x, energy()];
};

function spring(ctx, x, y0, y1, turns, width) {
  const lead = 10, n = turns * 2;
  ctx.beginPath();
  ctx.moveTo(x, y0);
  ctx.lineTo(x, y0 + lead);
  for (let i = 1; i <= n; i++) {
    const y = y0 + lead + (y1 - y0 - 2 * lead) * (i - 0.5) / n;
    ctx.lineTo(x + (i % 2 ? width : -width), y);
  }
  ctx.lineTo(x, y1 - lead);
  ctx.lineTo(x, y1);
  ctx.stroke();
}

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const { m, k } = sim.v;
  const stretch = m * G / k;
  const size = 30 + 14 * Math.cbrt(m);           // block, px (not to scale)
  const top = 22, cx = w * 0.4;
  const scale = Math.min((h - top - size - 30) / (L0 + stretch + 0.21), 1200);  // lengths are to scale
  const Y = d => top + d * scale;                // distance below the ceiling -> pixels

  ctx.fillStyle = c.muted;
  ctx.fillRect(cx - 70, top - 10, 140, 10);

  // reference lines
  const line = (d, text, color) => {
    ctx.strokeStyle = color; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
    const x1 = Math.min(cx + 150, w - 84);           // leave room for the label on phones
    ctx.beginPath(); ctx.moveTo(cx - 90, Y(d)); ctx.lineTo(x1, Y(d)); ctx.stroke(); ctx.setLineDash([]);
    Sim.text(ctx, text, x1 + 4, Y(d) + 4, { color, size: 11 });
  };
  line(L0, 'natural length', c.muted);
  line(L0 + stretch, 'equilibrium', c.series[0]);

  const end = L0 + stretch + x;                  // spring's lower end = top of the block
  ctx.strokeStyle = c.fg; ctx.lineWidth = 2;
  spring(ctx, cx, top, Y(end), 12, 14);
  ctx.fillStyle = c.series[0];
  ctx.fillRect(cx - size / 2, Y(end), size, size);
  Sim.text(ctx, `${m.toFixed(1)} kg`, cx, Y(end) + size / 2 + 4, { color: c.bg, align: 'center', size: 11, weight: 600 });

  // forces, scaled so the weight is 50 px
  const fs = 50 / (m * G);
  const springForce = k * (stretch + x);
  const mid = Y(end) + size / 2;
  Sim.arrow(ctx, cx - size / 2 - 12, mid, cx - size / 2 - 12, mid - springForce * fs, c.series[2],
            { label: `spring ${springForce.toFixed(1)} N`, align: 'right' });
  Sim.arrow(ctx, cx + size / 2 + 12, mid, cx + size / 2 + 12, mid + m * G * fs, c.series[3],
            { label: `weight ${(m * G).toFixed(1)} N`, align: 'left' });

  // 10 cm scale bar
  ctx.strokeStyle = c.muted; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(16, h - 14); ctx.lineTo(16 + 0.1 * scale, h - 14); ctx.stroke();
  Sim.text(ctx, '10 cm', 16, h - 20, { color: c.muted });

  const T0 = 2 * Math.PI * Math.sqrt(m / k);
  const tMax = Math.max(5 * T0, sim.time);
  const amp = Math.max(Math.abs(sim.v.x0), 1);
  Sim.plot(plot, {
    colors: c,
    x: { label: 'Time (s)', min: 0, max: tMax },
    y: { label: 'Displacement (cm)', min: -amp * 1.15, max: amp * 1.15 },
    series: [{ points: sim.rows.map(r => [r[0], r[1] * 100]), color: c.series[0] }],
  });

  sim.show('x', x * 100);
  sim.show('v', v);
  sim.show('F', springForce);
  sim.show('stretch', stretch * 100);
  sim.show('T0', T0);
  sim.show('T', period);
  sim.show('E', energy());
};

sim.start();
