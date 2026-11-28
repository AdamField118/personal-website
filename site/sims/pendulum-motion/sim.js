// Simple pendulum with optional linear damping, integrated with RK4.
//   θ'' = -(g/L) sin θ - (b/m) θ'
const sim = new Sim({
  name: 'pendulum',
  columns: ['t (s)', 'theta (rad)', 'omega (rad/s)', 'x (m)', 'y (m)', 'KE (J)', 'PE (J)', 'E (J)'],
  sampleEvery: 0.01,
});

const GRAVITY = { 9.81: 'Earth (9.81 m/s²)', 1.62: 'Moon (1.62 m/s²)', 3.71: 'Mars (3.71 m/s²)', 24.79: 'Jupiter (24.79 m/s²)' };
sim.slider('L', { label: 'Length', unit: 'm', min: 0.5, max: 5, step: 0.1, value: 2 });
sim.slider('m', { label: 'Mass', unit: 'kg', min: 0.1, max: 5, step: 0.1, value: 1 });
sim.slider('theta0', { label: 'Release angle', unit: '°', min: 5, max: 170, step: 1, value: 30 });
sim.slider('b', { label: 'Damping b', unit: 'kg/s', min: 0, max: 1, step: 0.01, value: 0 });
sim.select('g', { label: 'Gravity', options: GRAVITY, value: '9.81' });

const scene = sim.canvas('The pendulum, drawn to scale. Green: velocity.', 4 / 3);
const plot = sim.canvas('Angle against time. Dashed: the small-angle prediction θ₀ cos(2πt/T₀).', 5 / 2);
sim.addReadouts({
  angle: ['Angle', '°', 1],
  omega: ['Angular velocity', 'rad/s', 2],
  T0: ['Small-angle period T₀', 's', 3],
  T: ['Measured period', 's', 3],
  KE: ['Kinetic energy', 'J', 3],
  PE: ['Potential energy', 'J', 3],
  E: ['Total energy', 'J', 3],
});

let theta, omega, lastCrossing, period;
const g = () => +sim.v.g;
const accel = (th, om) => -(g() / sim.v.L) * Math.sin(th) - (sim.v.b / sim.v.m) * om;

sim.setup = () => {
  theta = sim.v.theta0 * Math.PI / 180;
  omega = 0;
  lastCrossing = null;
  period = NaN;
};

sim.step = dt => {
  const k1t = omega,                 k1o = accel(theta, omega);
  const k2t = omega + k1o * dt / 2,  k2o = accel(theta + k1t * dt / 2, omega + k1o * dt / 2);
  const k3t = omega + k2o * dt / 2,  k3o = accel(theta + k2t * dt / 2, omega + k2o * dt / 2);
  const k4t = omega + k3o * dt,      k4o = accel(theta + k3t * dt, omega + k3o * dt);
  const before = theta;
  theta += (k1t + 2 * k2t + 2 * k3t + k4t) * dt / 6;
  omega += (k1o + 2 * k2o + 2 * k3o + k4o) * dt / 6;
  if (before < 0 && theta >= 0) {  // upward zero crossing: one full period since the last
    const t = sim.time + dt * (-before / (theta - before));
    if (lastCrossing != null) period = t - lastCrossing;
    lastCrossing = t;
  }
};

const energies = () => {
  const { L, m } = sim.v;
  const KE = 0.5 * m * (L * omega) ** 2;
  const PE = m * g() * L * (1 - Math.cos(theta));
  return [KE, PE, KE + PE];
};

sim.sample = () => {
  const { L } = sim.v;
  return [sim.time, theta, omega, L * Math.sin(theta), -L * Math.cos(theta), ...energies()];
};

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const { L, m } = sim.v;
  // Frame the full swing: half-width L·sin θ₀ (or L past 90°), height L plus
  // L·|cos θ₀| above the pivot past 90°. The 1 m bar shows the scale.
  const th0r = sim.v.theta0 * Math.PI / 180;
  const above = Math.max(0, -Math.cos(th0r)) * L;
  const halfWidth = (th0r > Math.PI / 2 ? 1 : Math.sin(th0r)) * L;
  const scale = Math.min((w / 2 - 40) / halfWidth, (h - 70) / (L + above), 260);
  const px = w / 2, py = 35 + above * scale;
  const bx = px + L * scale * Math.sin(theta), by = py + L * scale * Math.cos(theta);

  // swing arc and the vertical
  const th0 = sim.v.theta0 * Math.PI / 180;
  ctx.strokeStyle = c.rule;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.arc(px, py, L * scale, Math.PI / 2 - th0, Math.PI / 2 + th0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py + L * scale + 20); ctx.stroke();
  ctx.setLineDash([]);

  // support, rod, bob
  ctx.fillStyle = c.muted;
  ctx.fillRect(px - 40, py - 6, 80, 6);
  ctx.strokeStyle = c.fg; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(bx, by); ctx.stroke();
  const r = 8 + 6 * Math.cbrt(m);
  ctx.fillStyle = c.series[1];
  ctx.beginPath(); ctx.arc(bx, by, r, 0, 2 * Math.PI); ctx.fill();

  // angle arc
  ctx.strokeStyle = c.series[0]; ctx.lineWidth = 1.5;
  const a0 = Math.PI / 2, a1 = Math.PI / 2 - theta;
  ctx.beginPath(); ctx.arc(px, py, 34, Math.min(a0, a1), Math.max(a0, a1)); ctx.stroke();
  Sim.text(ctx, `${(theta * 180 / Math.PI).toFixed(1)}°`, px + (theta >= 0 ? 8 : -8), py + 52,
           { color: c.series[0], align: theta >= 0 ? 'left' : 'right' });

  // velocity: tangent to the arc, 0.25 s worth of motion
  const v = omega * L, vs = 0.25 * scale;
  Sim.arrow(ctx, bx, by, bx + v * Math.cos(theta) * vs, by - v * Math.sin(theta) * vs, c.series[2]);

  // 1 m scale bar
  ctx.strokeStyle = c.muted; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(16, h - 16); ctx.lineTo(16 + scale, h - 16); ctx.stroke();
  Sim.text(ctx, '1 m', 16 + scale / 2, h - 22, { color: c.muted, align: 'center' });

  // plot: recorded angle, with the small-angle solution for comparison
  const T0 = 2 * Math.PI * Math.sqrt(L / g());
  const tMax = Math.max(4 * T0, sim.time);
  const ideal = [];
  for (let i = 0; i <= 400; i++) {
    const t = tMax * i / 400;
    ideal.push([t, sim.v.theta0 * Math.cos(2 * Math.PI * t / T0)]);
  }
  Sim.plot(plot, {
    colors: c,
    x: { label: 'Time (s)', min: 0, max: tMax },
    y: { label: 'Angle (°)', min: -sim.v.theta0 * 1.1, max: sim.v.theta0 * 1.1 },
    series: [
      { points: ideal, color: c.muted, dash: [5, 4], label: 'Small-angle' },
      { points: sim.rows.map(r => [r[0], r[1] * 180 / Math.PI]), color: c.series[0], label: 'Simulated' },
    ],
  });

  const [KE, PE, E] = energies();
  sim.show('angle', theta * 180 / Math.PI);
  sim.show('omega', omega);
  sim.show('T0', T0);
  sim.show('T', period);
  sim.show('KE', KE);
  sim.show('PE', PE);
  sim.show('E', E);
};

sim.start();
