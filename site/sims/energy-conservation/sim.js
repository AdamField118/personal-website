// A ball dropped from rest. In flight, gravity converts potential energy into
// kinetic energy and back; air drag (F = k v²) and each bounce (restitution e)
// turn some of it into heat. Kinetic + potential + heat is always the start.
const G = 9.81;
const sim = new Sim({
  name: 'energy-conservation',
  columns: ['t (s)', 'height (m)', 'velocity (m/s)', 'KE (J)', 'PE (J)', 'KE + PE (J)', 'heat from drag (J)', 'heat from bounces (J)', 'total (J)'],
  dt: 1 / 4000,
  sampleEvery: 0.01,
});

sim.slider('h0', { label: 'Drop height', unit: 'm', min: 1, max: 20, step: 0.5, value: 10 });
sim.slider('m', { label: 'Mass', unit: 'kg', min: 0.1, max: 5, step: 0.1, value: 0.6 });
sim.slider('e', { label: 'Restitution e (1 perfect bounce)', min: 0, max: 1, step: 0.05, value: 0.8 });
sim.slider('k', { label: 'Air drag k (F = k v²)', unit: 'kg/m', min: 0, max: 0.05, step: 0.001, value: 0 });

const scene = sim.canvas('Left: the ball. Right: where its energy is now. The bars always add up to the starting energy.', 16 / 7);
const plot = sim.canvas('Energy against time. Dashed: kinetic + potential, which only drops when energy becomes heat.', 5 / 2);
sim.addReadouts({
  status: ['Status'],
  y: ['Height', 'm', 2],
  v: ['Velocity', 'm/s', 2],
  KE: ['Kinetic energy', 'J', 2],
  PE: ['Potential energy', 'J', 2],
  heat: ['Turned into heat', 'J', 2],
  bounces: ['Bounces', '', 0],
  peak: ['Last peak height', 'm', 2],
});

const RUN = 20;
let y, v, heatBounce, bounces, peak, atRest, E0;

sim.setup = () => {
  y = sim.v.h0;
  v = 0;
  heatBounce = 0;
  bounces = 0;
  peak = NaN;
  atRest = false;
  E0 = sim.v.m * G * y;
};

const accel = u => -G - (sim.v.k / sim.v.m) * u * Math.abs(u);

sim.step = dt => {
  if (!atRest) {
    const vBefore = v;
    [y, v] = Sim.rk4([y, v], ([, u]) => [u, accel(u)], dt);
    if (vBefore > 0 && v <= 0) peak = y;                  // top of a bounce
    if (y <= 0 && v < 0) {
      // bounce: reflect the overshoot and keep a fraction e of the speed
      const { m, e } = sim.v;
      const speed = Math.sqrt(Math.max(v * v + 2 * G * y, 0));   // speed at y = 0 (y is a small overshoot below it)
      heatBounce += 0.5 * m * speed * speed * (1 - e * e);
      v = e * speed;
      y = 0;
      bounces++;
      if (v < 0.05) {                                        // too small to see: it's resting
        heatBounce += 0.5 * m * v * v;
        v = 0;
        atRest = true;
      }
    }
  }
  if (atRest || sim.time + dt >= RUN - 1e-9) sim.finish();
};

function energies() {
  const { m } = sim.v;
  const KE = 0.5 * m * v * v, PE = m * G * y;
  const heatDrag = Math.max(E0 - KE - PE - heatBounce, 0);
  return { KE, PE, heatDrag, heatBounce };
}

sim.sample = () => {
  const { KE, PE, heatDrag } = energies();
  return [sim.time, y, v, KE, PE, KE + PE, heatDrag, heatBounce, KE + PE + heatDrag + heatBounce];
};

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const { h0 } = sim.v;

  // the drop: a vertical scale on the left
  const top = 18, ground = h - 28, colW = Math.min(w * 0.38, 260);
  const Y = m => ground - (m / h0) * (ground - top - 14);
  ctx.strokeStyle = c.muted; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(50, ground); ctx.lineTo(colW, ground); ctx.stroke();
  ctx.lineWidth = 1;
  const ticks = Sim.ticks(0, h0, 5);
  Sim.tickLabels(ticks).forEach((label, i) => {
    ctx.beginPath(); ctx.moveTo(44, Y(ticks[i])); ctx.lineTo(50, Y(ticks[i])); ctx.stroke();
    Sim.text(ctx, `${label} m`, 40, Y(ticks[i]) + 4, { color: c.muted, align: 'right', size: 11 });
  });
  ctx.beginPath(); ctx.moveTo(50, Y(0)); ctx.lineTo(50, Y(h0)); ctx.stroke();
  // starting height
  ctx.setLineDash([4, 4]); ctx.strokeStyle = c.muted;
  ctx.beginPath(); ctx.moveTo(50, Y(h0)); ctx.lineTo(colW, Y(h0)); ctx.stroke();
  ctx.setLineDash([]);
  const r = 10, bx = (50 + colW) / 2 + 10;
  ctx.fillStyle = c.series[0];
  ctx.beginPath(); ctx.arc(bx, Y(y) - r, r, 0, 2 * Math.PI); ctx.fill();
  if (Math.abs(v) > 0.05) {
    Sim.arrow(ctx, bx + 22, Y(y) - r, bx + 22, Y(y) - r - v * 3, c.series[2], { label: `${Math.abs(v).toFixed(1)} m/s`, align: 'left' });
  }

  // energy bars on the right
  const { KE, PE, heatDrag } = energies();
  const bars = [
    [scene.narrow ? 'KE' : 'Kinetic', KE, c.series[2]], [scene.narrow ? 'PE' : 'Potential', PE, c.series[0]],
    [scene.narrow ? 'Drag' : 'Heat (drag)', heatDrag, c.series[1]], [scene.narrow ? 'Bounce' : 'Heat (bounces)', heatBounce, c.series[3]],
    ['Total', KE + PE + heatDrag + heatBounce, c.fg],
  ];
  const x0 = colW + 30, x1 = w - 12, n = bars.length;
  const gap = 12, bw = (x1 - x0 - gap * (n - 1)) / n;
  const B = e => ground - (e / E0) * (ground - top - 14);
  ctx.strokeStyle = c.muted; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x0 - 6, ground); ctx.lineTo(x1, ground); ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(x0 - 6, B(E0)); ctx.lineTo(x1, B(E0)); ctx.stroke();
  ctx.setLineDash([]);
  Sim.text(ctx, `starting energy ${E0.toFixed(1)} J`, x0, B(E0) - 4, { color: c.muted, size: 11 });
  bars.forEach(([label, e, color], i) => {
    const bx0 = x0 + i * (bw + gap);
    ctx.fillStyle = color;
    ctx.fillRect(bx0, B(e), bw, ground - B(e));
    Sim.text(ctx, label, bx0 + bw / 2, ground + 16, { color: c.muted, align: 'center', size: 11 });
    if (label !== 'Total' && e / E0 > 0.005) Sim.text(ctx, e.toFixed(1), bx0 + bw / 2, B(e) - 4, { color: c.fg, align: 'center', size: 11 });
  });

  const t = sim.rows.map(r => r[0]);
  const series = (col, color, label, dash) => ({ points: sim.rows.map((r, i) => [t[i], r[col]]), color, label, dash });
  Sim.plot(plot, {
    colors: c,
    x: { label: 'Time (s)', min: 0, max: Math.max(4, sim.time) },
    y: { label: 'Energy (J)', min: 0, max: E0 * 1.08 },
    series: [series(3, c.series[2], 'Kinetic'), series(4, c.series[0], 'Potential'), series(5, c.fg, 'Kinetic + potential', [6, 4])],
  });

  sim.show('status', atRest ? 'at rest' : sim.time === 0 ? 'ready to drop' : v > 0 ? 'rising' : 'falling');
  sim.show('y', y);
  sim.show('v', v);
  sim.show('KE', KE);
  sim.show('PE', PE);
  sim.show('heat', heatDrag + heatBounce);
  sim.show('bounces', bounces);
  sim.show('peak', bounces && !atRest ? peak : NaN);
};

sim.start();
