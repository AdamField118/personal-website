// Capacitors in series and parallel, charging through a resistor R. The
// network acts like one capacitor C_eq, so the battery's charge grows as
// Q(t) = C_eq V (1 - e^(-t / R C_eq)); how that charge shares out depends on
// the wiring: in series every capacitor holds the same Q, in parallel each
// sees the same voltage.
const sim = new Sim({
  name: 'capacitors-in-series-and-parallel',
  columns: ['t (s)', 'current (A)', 'Q from battery (C)', 'Q1 (C)', 'V1 (V)', 'Q2 (C)', 'V2 (V)', 'Q3 (C)', 'V3 (V)', 'energy stored (J)'],
  dt: 1 / 1000,
  sampleEvery: 0.01,
});

const MODES = { series: 'All three in series', parallel: 'All three in parallel', mixed: 'C1 in series with C2 and C3 in parallel' };
sim.select('mode', { label: 'Wiring', options: MODES, value: 'series' });
sim.slider('V', { label: 'Battery voltage', unit: 'V', min: 1, max: 24, step: 0.5, value: 12 });
sim.slider('R', { label: 'Charging resistor R', unit: 'kΩ', min: 10, max: 500, step: 10, value: 100 });
sim.slider('C1', { label: 'C1', unit: 'μF', min: 1, max: 50, step: 1, value: 10 });
sim.slider('C2', { label: 'C2', unit: 'μF', min: 1, max: 50, step: 1, value: 20 });
sim.slider('C3', { label: 'C3', unit: 'μF', min: 1, max: 50, step: 1, value: 30 });

const scene = sim.canvas('Press Play to close the switch. Dots: the current, slowing as the capacitors fill. + and - show the charge on each plate.', 16 / 8, 1 / 1);
const qPlot = sim.canvas('Charge on each capacitor. In series all three carry the same charge, so their curves lie on top of each other.', 5 / 2);
const vPlot = sim.canvas('Voltage across each capacitor (grey dashed: the battery). In parallel they share one voltage.', 5 / 2);
sim.addReadouts({
  ceq: ['Equivalent capacitance', 'μF', 2],
  tau: ['Time constant R C_eq', 's', 3],
  qmax: ['Final charge C_eq V', 'μC', 1],
  I: ['Current now', 'mA', 4],
  E: ['Energy stored', 'mJ', 3],
  cs: ['If all in series', 'μF', 2],
  cp: ['If all in parallel', 'μF', 2],
});

const UF = 1e-6;
const series = (...cs) => 1 / cs.reduce((s, c) => s + 1 / c, 0);
const C = k => sim.v[`C${k}`] * UF;
function ceq() {
  const { mode } = sim.v;
  if (mode === 'series') return series(C(1), C(2), C(3));
  if (mode === 'parallel') return C(1) + C(2) + C(3);
  return series(C(1), C(2) + C(3));
}
const tau = () => sim.v.R * 1e3 * ceq();

/** Charge on each capacitor when the battery has pushed charge Q into the network. */
function shares(Q) {
  const { mode } = sim.v;
  if (mode === 'series') return [Q, Q, Q];
  if (mode === 'parallel') { const Vc = Q / ceq(); return [C(1) * Vc, C(2) * Vc, C(3) * Vc]; }
  const Vp = Q / (C(2) + C(3));
  return [Q, C(2) * Vp, C(3) * Vp];
}

let Q;   // charge delivered by the battery so far
sim.setup = () => { Q = 0; };
sim.step = dt => {
  // exact solution, so the result doesn't depend on the step size
  Q = ceq() * sim.v.V * (1 - Math.exp(-(sim.time + dt) / tau()));
  if (sim.time + dt >= 5 * tau() - 1e-9) sim.finish();
};
const current = () => (sim.v.V / (sim.v.R * 1e3)) * Math.exp(-sim.time / tau());

sim.sample = () => {
  const q = shares(Q);
  const Vs = q.map((x, k) => x / C(k + 1));
  const I = sim.time === 0 ? 0 : current();     // the switch closes as the clock starts
  return [sim.time, I, Q, q[0], Vs[0], q[1], Vs[1], q[2], Vs[2], 0.5 * Q * Q / ceq()];
};

/** Wires (with the charge that has flowed through each) and component positions. */
function circuit(w, h) {
  const q = shares(Q);
  const L = 60, Rx = w - 50, T = 40, B = h - 40;
  const batTop = T + (B - T) * 0.25 - 14, batBot = batTop + 28, rY = T + (B - T) * 0.7;
  const main = [[L, batTop], [L, T]];
  const back = [[L, B], [L, batBot]];
  if (sim.v.mode === 'series') {
    return {
      wires: [{ path: [...main, [Rx, T], [Rx, B], ...back], q: Q }],
      caps: [[0, (L + Rx) / 2, T, false, -1], [1, Rx, (T + B) / 2, true, -1], [2, (L + Rx) / 2, B, false, 1]],
      rY,
    };
  }
  if (sim.v.mode === 'parallel') {
    const xs = [L + (Rx - L) * 0.35, L + (Rx - L) * 0.67, Rx];
    return {
      wires: [
        { path: [...main, [xs[0], T]], q: Q }, { path: [[xs[0], T], [xs[1], T]], q: q[1] + q[2] }, { path: [[xs[1], T], [xs[2], T]], q: q[2] },
        ...xs.map((x, k) => ({ path: [[x, T], [x, B]], q: q[k] })),
        { path: [[xs[2], B], [xs[1], B]], q: q[2] }, { path: [[xs[1], B], [xs[0], B]], q: q[1] + q[2] }, { path: [[xs[0], B], ...back], q: Q },
      ],
      caps: xs.map((x, k) => [k, x, (T + B) / 2, true, -1]),
      junctions: [[xs[0], T], [xs[1], T], [xs[0], B], [xs[1], B]],
      rY,
    };
  }
  const x2 = L + (Rx - L) * 0.62;
  return {
    wires: [
      { path: [...main, [x2, T]], q: Q }, { path: [[x2, T], [Rx, T]], q: q[2] }, { path: [[x2, T], [x2, B]], q: q[1] },
      { path: [[Rx, T], [Rx, B], [x2, B]], q: q[2] }, { path: [[x2, B], ...back], q: Q },
    ],
    caps: [[0, (L + x2) / 2, T, false, -1], [1, x2, (T + B) / 2, true, -1], [2, Rx, (T + B) / 2, true, -1]],
    junctions: [[x2, T], [x2, B]],
    rY,
  };
}

/** A capacitor across a wire; plus = -1 puts the + plate on the local -x side (top or left). */
function drawCap(ctx, x, y, vertical, plus, frac, c, label) {
  const gap = 10, plate = 34;
  ctx.save();
  ctx.translate(x, y);
  if (vertical) ctx.rotate(Math.PI / 2);
  ctx.fillStyle = c.bg; ctx.fillRect(-gap / 2, -6, gap, 12);
  ctx.strokeStyle = c.fg; ctx.lineWidth = 3;
  for (const sx of [-gap / 2, gap / 2]) { ctx.beginPath(); ctx.moveTo(sx, -plate / 2); ctx.lineTo(sx, plate / 2); ctx.stroke(); }
  // charges: up to 5 signs per plate, in proportion to the charge
  const n = Math.round(frac * 5);
  for (let k = 0; k < n; k++) {
    const yy = -plate / 2 + (k + 0.5) * plate / 5;
    for (const [sx, sign, col] of [[plus * (gap / 2 + 7), '+', c.series[3]], [-plus * (gap / 2 + 7), '-', c.series[0]]]) {
      ctx.save(); ctx.translate(sx, yy); if (vertical) ctx.rotate(-Math.PI / 2);
      Sim.text(ctx, sign, 0, 4, { color: col, align: 'center', size: 12, weight: 700 });
      ctx.restore();
    }
  }
  ctx.restore();
  const below = !vertical && y < scene.h / 2;
  label.forEach((line, k) => Sim.text(ctx, line, vertical ? x - 26 : x, vertical ? y - 4 + k * 14 : below ? y + 34 + k * 14 : y - 26 - (label.length - 1 - k) * 14,
    { color: k ? c.muted : c.fg, align: vertical ? 'right' : 'center', size: 11, weight: k ? 400 : 600 }));
}

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const { wires, caps, junctions = [], rY } = circuit(w, h);
  const q = shares(Q), qFinal = shares(ceq() * sim.v.V), qBig = Math.max(...qFinal);
  const L = 60;

  ctx.strokeStyle = c.fg; ctx.lineWidth = 2;
  for (const { path } of wires) {
    ctx.beginPath(); ctx.moveTo(...path[0]);
    for (const p of path.slice(1)) ctx.lineTo(...p);
    ctx.stroke();
  }
  ctx.fillStyle = c.fg;
  for (const [x, y] of junctions) { ctx.beginPath(); ctx.arc(x, y, 4, 0, 2 * Math.PI); ctx.fill(); }

  // dots move with the charge that has passed: the main wire's dots travel 10 gaps in all
  if (sim.time > 0) {
    ctx.fillStyle = c.series[1];
    const Qf = ceq() * sim.v.V;
    for (const { path, q: qw } of wires) {
      const segs = path.slice(1).map((p, k) => [path[k], p, Math.hypot(p[0] - path[k][0], p[1] - path[k][1])]);
      const total = segs.reduce((s, x) => s + x[2], 0);
      const off = (240 * qw / Qf) % 24;
      for (let d = off; d < total; d += 24) {
        let rem = d;
        for (const [a, b, len] of segs) {
          if (rem <= len) {
            const f = rem / len;
            ctx.beginPath(); ctx.arc(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 3, 0, 2 * Math.PI); ctx.fill();
            break;
          }
          rem -= len;
        }
      }
    }
  }

  for (const [k, x, y, vertical, plus] of caps) {
    drawCap(ctx, x, y, vertical, plus, q[k] / qBig, c,
      scene.narrow ? [`C${'123'[k]} ${(q[k] / UF).toFixed(0)} μC`]
                   : [`C${'123'[k]} = ${sim.v[`C${k + 1}`]} μF`, `${(q[k] / UF).toFixed(1)} μC, ${(q[k] / C(k + 1)).toFixed(2)} V`]);
  }

  // battery (top of the left wire) and the charging resistor (below it)
  const T = 40, B = h - 40, batMid = T + (B - T) * 0.25;
  ctx.fillStyle = c.bg; ctx.fillRect(L - 20, batMid - 12, 40, 24);
  ctx.strokeStyle = c.fg;
  ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(L - 16, batMid - 6); ctx.lineTo(L + 16, batMid - 6); ctx.stroke();
  ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(L - 8, batMid + 6); ctx.lineTo(L + 8, batMid + 6); ctx.stroke();
  Sim.text(ctx, '+', L + 20, batMid - 4, { color: c.fg, size: 14, weight: 700 });
  Sim.text(ctx, `${sim.v.V} V`, L - 22, batMid + 4, { color: c.fg, align: 'right', size: 12, weight: 600 });
  ctx.fillStyle = c.bg; ctx.fillRect(L - 10, rY - 25, 20, 50);
  ctx.strokeStyle = c.fg; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(L, rY - 23);
  for (let k = 1; k < 8; k++) ctx.lineTo(L + (k % 2 ? -8 : 8), rY - 23 + k * 46 / 8);
  ctx.lineTo(L, rY + 23); ctx.stroke();
  Sim.text(ctx, `R = ${sim.v.R} kΩ`, L + 14, rY - 2, { color: c.fg, size: 11, weight: 600 });
  Sim.text(ctx, `${(sim.time === 0 ? 0 : current() * 1000).toFixed(3)} mA`, L + 14, rY + 12, { color: c.series[1], size: 11 });

  const RUN = 5 * tau(), t = sim.rows.map(r => r[0]);
  const s = (col, k, scale) => ({ points: sim.rows.map((r, i) => [t[i], r[col] * scale]), color: c.series[[0, 2, 4][k]], label: `C${'123'[k]}`, dash: [null, [8, 4], [2, 3]][k] || undefined });   // dashes keep equal curves visible
  Sim.plot(qPlot, {
    colors: c, x: { label: 'Time (s)', min: 0, max: RUN }, y: { label: 'Charge (μC)', min: 0, max: qBig / UF * 1.4 },
    series: [s(3, 0, 1e6), s(5, 1, 1e6), s(7, 2, 1e6)],
  });
  Sim.plot(vPlot, {
    colors: c, x: { label: 'Time (s)', min: 0, max: RUN }, y: { label: 'Voltage (V)', min: 0, max: sim.v.V * 1.5 },
    series: [{ points: [[0, sim.v.V], [RUN, sim.v.V]], color: c.muted, dash: [6, 4], label: 'Battery' }, s(4, 0, 1), s(6, 1, 1), s(8, 2, 1)],
  });

  sim.show('ceq', ceq() / UF);
  sim.show('tau', tau());
  sim.show('qmax', ceq() * sim.v.V / UF);
  sim.show('I', sim.time === 0 ? 0 : current() * 1000);
  sim.show('E', 0.5 * Q * Q / ceq() * 1000);
  sim.show('cs', series(C(1), C(2), C(3)) / UF);
  sim.show('cp', (C(1) + C(2) + C(3)) / UF);
};

sim.start();
