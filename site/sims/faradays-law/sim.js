// Faraday's law: a bar magnet (a magnetic dipole m) moves along the axis of a
// thin N-turn coil of radius a. The flux through each turn is exactly
//   Φ(z) = μ0 m a² / (2 (a² + z²)^(3/2)),
// and the EMF is -N dΦ/dt. The coil, an ammeter and a resistor form one closed
// circuit, so the current is EMF / R (the coil's self-inductance is ignored).
const MU0 = 4e-7 * Math.PI, A = 0.03;   // coil radius, m
const sim = new Sim({
  name: 'faradays-law',
  columns: ['t (s)', 'magnet position z (m)', 'magnet velocity (m/s)', 'flux per turn (Wb)', 'flux linkage N*flux (Wb)', 'EMF (V)', 'current (A)'],
  dt: 1 / 4000,
  sampleEvery: 0.005,
});

sim.select('mode', {
  label: 'Motion',
  options: { pass: 'Push it through the coil', oscillate: 'Swing it back and forth', drag: 'Drag it yourself (press Play first)' },
  value: 'pass',
});
sim.slider('speed', { label: 'Speed', unit: 'm/s', min: 0.05, max: 1, step: 0.05, value: 0.2 });
sim.slider('m', { label: 'Magnet strength m', unit: 'A m²', min: 0.2, max: 3, step: 0.1, value: 1 });
sim.slider('N', { label: 'Turns in the coil', min: 10, max: 500, step: 10, value: 200 });
sim.slider('R', { label: 'Circuit resistance', unit: 'Ω', min: 1, max: 100, step: 1, value: 10 });
sim.checkbox('flip', { label: 'Flip the magnet (south pole first)', value: false });

const scene = sim.canvas('The dark arrow on the front turn is the induced current. The meter reads the current in the closed circuit.', 16 / 6, 4 / 3);
const fluxPlot = sim.canvas('Flux linkage NΦ through the coil.', 5 / 2);
const emfPlot = sim.canvas('Induced EMF = -N dΦ/dt: it follows the slope of the flux curve, with the sign flipped.', 5 / 2);
sim.addReadouts({
  z: ['Magnet position', 'cm', 1],
  v: ['Velocity', 'm/s', 2],
  link: ['Flux linkage NΦ', 'mWb', 3],
  emf: ['EMF', 'mV', 2],
  I: ['Current', 'mA', 2],
  lenz: ['Near coil face'],
});

const Z0 = 0.2;   // the magnet travels from -Z0 to +Z0
let z, v, target, RUN;
const moment = () => (sim.v.flip ? -1 : 1) * sim.v.m;
const phi = zz => MU0 * moment() * A * A / (2 * (A * A + zz * zz) ** 1.5);
const dphidz = zz => -3 * MU0 * moment() * A * A * zz / (2 * (A * A + zz * zz) ** 2.5);
const emf = () => -sim.v.N * dphidz(z) * v;

sim.setup = () => {
  const { mode, speed } = sim.v;
  z = mode === 'oscillate' ? 0 : -Z0;
  v = mode === 'drag' ? 0 : speed;
  target = z;
  RUN = mode === 'pass' ? 2 * Z0 / speed : mode === 'oscillate' ? 2 * 2 * Math.PI * (0.12 / speed) : 60;
};

sim.step = dt => {
  const { mode, speed } = sim.v;
  const t = sim.time + dt;
  if (mode === 'pass') {
    z = -Z0 + speed * t; v = speed;
  } else if (mode === 'oscillate') {
    const w = speed / 0.12;               // amplitude 12 cm
    z = 0.12 * Math.sin(w * t); v = speed * Math.cos(w * t);
  } else {
    // follow the pointer smoothly, so the velocity is well defined
    const zNew = z + (target - z) * (1 - Math.exp(-dt / 0.03));
    v = (zNew - z) / dt; z = zNew;
  }
  if (t >= RUN - 1e-9) sim.finish();
};

sim.sample = () => {
  const e = emf();
  return [sim.time, z, v, phi(z), sim.v.N * phi(z), e, e / sim.v.R];
};

// geometry shared by drawing and dragging
const layout = () => {
  const { w, h } = scene;
  const s = (w - 40) / (2 * Z0 + 0.08);    // px per metre
  return { s, X: zz => w / 2 + zz * s, axisY: h * 0.3 };
};
scene.canvas.style.touchAction = 'none';
scene.canvas.addEventListener('pointerdown', e => { if (sim.v.mode === 'drag') { scene.canvas.setPointerCapture(e.pointerId); move(e); } });
scene.canvas.addEventListener('pointermove', e => { if (sim.v.mode === 'drag' && e.buttons) move(e); });
function move(e) {
  const box = scene.canvas.getBoundingClientRect(), { s } = layout();
  target = Math.min(Math.max((e.clientX - box.left - scene.w / 2) / s, -Z0), Z0);
  if (!sim.running) { z = target; sim.render(); }
}

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const { s, X, axisY } = layout();
  const r = A * s;                       // coil radius in px
  const I = emf() / sim.v.R;

  // the coil: a few drawn rings stand for N turns, back halves first
  const rings = 7, pitch = Math.min(6, r / 4), x0 = X(0) - (rings - 1) * pitch / 2;
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = c.series[1];
  for (let k = 0; k < rings; k++) {
    ctx.globalAlpha = 0.45;
    ctx.beginPath(); ctx.ellipse(x0 + k * pitch, axisY, r * 0.28, r, 0, Math.PI / 2, 3 * Math.PI / 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // the magnet: S half blue, N half red; m points from S to N
  const L = 0.06 * s, H = 0.018 * s, mx = X(z);
  const nRight = !sim.v.flip;
  ctx.fillStyle = nRight ? c.series[0] : c.series[3];
  ctx.fillRect(mx - L / 2, axisY - H / 2, L / 2, H);
  ctx.fillStyle = nRight ? c.series[3] : c.series[0];
  ctx.fillRect(mx, axisY - H / 2, L / 2, H);
  Sim.text(ctx, nRight ? 'S' : 'N', mx - L / 4, axisY + 4, { color: '#fff', align: 'center', size: 12, weight: 700 });
  Sim.text(ctx, nRight ? 'N' : 'S', mx + L / 4, axisY + 4, { color: '#fff', align: 'center', size: 12, weight: 700 });
  if (Math.abs(v) > 1e-3) Sim.arrow(ctx, mx, axisY - r - 10, mx + Math.sign(v) * Math.min(Math.abs(v) * 80, 70), axisY - r - 10, c.fg, { label: `${Math.abs(v).toFixed(2)} m/s` });

  // front halves of the coil, over the magnet, with current arrows
  ctx.strokeStyle = c.series[1]; ctx.lineWidth = 2.5;
  for (let k = 0; k < rings; k++) {
    ctx.beginPath(); ctx.ellipse(x0 + k * pitch, axisY, r * 0.28, r, 0, -Math.PI / 2, Math.PI / 2); ctx.stroke();
  }
  const Imax = sim.v.N * 6e-4 * sim.v.m * sim.v.speed / sim.v.R;   // about the peak current: max dΦ/dz ≈ 6e-4 Wb/m per A m²
  if (Math.abs(I) > Imax * 0.02) {
    // positive current circulates right-handed about +z: up on the near side
    // drawn on the front of the outermost turn, so it rides on the wire itself
    const dir = I > 0 ? -1 : 1, xa = x0 + (rings - 1) * pitch + r * 0.28;
    Sim.arrow(ctx, xa, axisY - dir * r * 0.45, xa, axisY + dir * r * 0.45, c.fg, { width: 3 });
    Sim.text(ctx, scene.narrow ? `${Math.abs(I * 1000).toFixed(1)} mA ${I > 0 ? 'up' : 'down'}` : `induced ${Math.abs(I * 1000).toFixed(1)} mA, flowing ${I > 0 ? 'up' : 'down'} on the near side`, x0 - r * 0.28 - 8, axisY - r + 4, { color: c.fg, align: 'right', size: 11 });
  }

  // the circuit: coil ends -> down to an ammeter and a resistor, closed loop
  const left = x0 - 2, right = x0 + (rings - 1) * pitch + 2, bottom = axisY + r;
  const wireY = h - 38, meterX = X(-0.09), resX = X(0.09);
  ctx.strokeStyle = c.fg; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(left, bottom); ctx.lineTo(left, bottom + 14); ctx.lineTo(meterX, bottom + 14); ctx.lineTo(meterX, wireY - 22);
  ctx.moveTo(meterX, wireY + 22); ctx.lineTo(meterX, wireY + 28); ctx.lineTo(resX, wireY + 28); ctx.lineTo(resX, wireY + 12);
  ctx.moveTo(resX, wireY - 12); ctx.lineTo(resX, bottom + 14); ctx.lineTo(right, bottom + 14); ctx.lineTo(right, bottom);
  ctx.stroke();
  // resistor zigzag (vertical)
  ctx.beginPath(); ctx.moveTo(resX, wireY + 12);
  for (let k = 1; k <= 6; k++) ctx.lineTo(resX + (k % 2 ? 7 : -7), wireY + 12 - k * 4);
  ctx.lineTo(resX, wireY - 12); ctx.stroke();
  Sim.text(ctx, `${sim.v.R} Ω`, resX + 14, wireY + 4, { color: c.muted, size: 11 });
  // ammeter: needle swings with the current
  ctx.fillStyle = c.bg; ctx.strokeStyle = c.fg;
  ctx.beginPath(); ctx.arc(meterX, wireY, 22, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  const ang = Math.max(-1, Math.min(1, I / (Imax || 1))) * 1.1;
  ctx.strokeStyle = c.series[3]; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(meterX, wireY + 10); ctx.lineTo(meterX + 26 * Math.sin(ang), wireY + 10 - 26 * Math.cos(ang)); ctx.stroke();
  Sim.text(ctx, 'A', meterX, wireY + 19, { color: c.muted, align: 'center', size: 10, weight: 700 });
  Sim.text(ctx, `${(I * 1000).toFixed(1)} mA`, meterX - 30, wireY + 4, { color: c.fg, align: 'right', size: 12, weight: 600 });
  if (sim.v.mode === 'drag' && !sim.running) Sim.text(ctx, 'Press Play, then drag the magnet sideways.', 12, 18, { color: c.muted, size: 12 });

  const t = sim.rows.map(row => row[0]);
  const tMax = Math.max(RUN === 60 ? 5 : RUN, sim.time);
  Sim.plot(fluxPlot, {
    colors: c, x: { label: 'Time (s)', min: 0, max: tMax }, y: { label: 'NΦ (mWb)', zero: true },
    series: [{ points: sim.rows.map((row, i) => [t[i], row[4] * 1000]), color: c.series[0] }],
  });
  Sim.plot(emfPlot, {
    colors: c, x: { label: 'Time (s)', min: 0, max: tMax }, y: { label: 'EMF (mV)', zero: true },
    series: [{ points: sim.rows.map((row, i) => [t[i], row[5] * 1000]), color: c.series[3] }],
  });

  const tidy = x => (Math.abs(x) < 1e-6 ? 0 : x);   // hide floating-point dust
  sim.show('z', z * 100);
  sim.show('v', tidy(v));
  sim.show('link', sim.v.N * phi(z) * 1000);
  sim.show('emf', tidy(emf() * 1000));
  sim.show('I', tidy(I * 1000));
  // Lenz: approaching (flux magnitude growing) -> the near face repels the magnet's facing pole
  const growing = dphidz(z) * v * moment() > 1e-12, shrinking = dphidz(z) * v * moment() < -1e-12;
  const facing = (z < 0) === !sim.v.flip ? 'N' : 'S';   // the magnet pole nearer the coil
  const opp = { N: 'S', S: 'N' };
  sim.show('lenz', growing ? `${facing}, repels the magnet` : shrinking ? `${opp[facing]}, attracts the magnet` : 'no current');
};

sim.start();
