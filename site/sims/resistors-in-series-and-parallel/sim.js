// Resistors in series and parallel: a battery drives three resistors wired one
// of three ways. Every wire is part of one closed circuit; the moving dots are
// the (conventional) current, their speed proportional to the current in that
// wire, so you can see it split at junctions and rejoin.
const sim = new Sim({
  name: 'resistors-in-series-and-parallel',
  columns: ['element', 'resistance (ohm)', 'voltage (V)', 'current (A)', 'power (W)'],
  dt: 1 / 60,
});

const MODES = { series: 'All three in series', parallel: 'All three in parallel', mixed: 'R1 in series with R2 and R3 in parallel' };
sim.select('mode', { label: 'Wiring', options: MODES, value: 'series' });
sim.slider('V', { label: 'Battery voltage', unit: 'V', min: 1, max: 24, step: 0.5, value: 12 });
sim.slider('R1', { label: 'R1', unit: 'Ω', min: 1, max: 100, step: 1, value: 10 });
sim.slider('R2', { label: 'R2', unit: 'Ω', min: 1, max: 100, step: 1, value: 20 });
sim.slider('R3', { label: 'R3', unit: 'Ω', min: 1, max: 100, step: 1, value: 30 });
sim.onChange = () => sim.render();

const scene = sim.canvas('Dots show the current: faster dots, more current. It splits at a junction and rejoins after.', 16 / 8, 1 / 1);
const bars = sim.canvas('Voltage across and current through each resistor.', 5 / 2);
sim.addReadouts({
  req: ['Equivalent resistance', 'Ω', 2],
  I: ['Current from battery', 'A', 3],
  P: ['Power delivered', 'W', 2],
  rs: ['If all in series', 'Ω', 2],
  rp: ['If all in parallel', 'Ω', 2],
});

const par = (...rs) => 1 / rs.reduce((s, r) => s + 1 / r, 0);

/** Solve the circuit: equivalent resistance and each resistor's V and I. */
function solve() {
  const { mode, V, R1, R2, R3 } = sim.v;
  if (mode === 'series') {
    const Req = R1 + R2 + R3, I = V / Req;
    return { Req, I, parts: [[R1, I * R1, I], [R2, I * R2, I], [R3, I * R3, I]] };
  }
  if (mode === 'parallel') {
    const Req = par(R1, R2, R3);
    return { Req, I: V / Req, parts: [[R1, V, V / R1], [R2, V, V / R2], [R3, V, V / R3]] };
  }
  const Rp = par(R2, R3), Req = R1 + Rp, I = V / Req, Vp = I * Rp;
  return { Req, I, parts: [[R1, I * R1, I], [R2, Vp, Vp / R2], [R3, Vp, Vp / R3]] };
}

sim.data = () => {
  const { Req, I, parts } = solve();
  return [
    ...parts.map(([R, V, i], k) => [`R${k + 1}`, R, V, i, V * i]),
    ['equivalent', Req, sim.v.V, I, sim.v.V * I],
  ];
};

let phase = 0;
sim.step = dt => { phase += dt; };
sim.setup = () => { phase = 0; };

/** Wires (polylines with their current) and resistor positions for the chosen wiring. */
function circuit(w, h) {
  const { I, parts } = solve();
  const L = 60, Rx = w - 50, T = 36, B = h - 36, mid = (T + B) / 2;
  const batTop = mid - 14, batBot = mid + 14;
  const i = k => parts[k][2];
  if (sim.v.mode === 'series') {
    return {
      wires: [{ path: [[L, batTop], [L, T], [Rx, T], [Rx, B], [L, B], [L, batBot]], I }],
      resistors: [[0, (L + Rx) / 2, T, false], [1, Rx, mid, true], [2, (L + Rx) / 2, B, false]],
    };
  }
  if (sim.v.mode === 'parallel') {
    const xs = [L + (Rx - L) * 0.35, L + (Rx - L) * 0.67, Rx];
    return {
      wires: [
        { path: [[L, batTop], [L, T], [xs[0], T]], I },
        { path: [[xs[0], T], [xs[1], T]], I: i(1) + i(2) },
        { path: [[xs[1], T], [xs[2], T]], I: i(2) },
        ...xs.map((x, k) => ({ path: [[x, T], [x, B]], I: i(k) })),
        { path: [[xs[2], B], [xs[1], B]], I: i(2) },
        { path: [[xs[1], B], [xs[0], B]], I: i(1) + i(2) },
        { path: [[xs[0], B], [L, B], [L, batBot]], I },
      ],
      resistors: xs.map((x, k) => [k, x, mid, true]),
      junctions: [[xs[0], T], [xs[1], T], [xs[0], B], [xs[1], B]],
    };
  }
  const x2 = L + (Rx - L) * 0.62;
  return {
    wires: [
      { path: [[L, batTop], [L, T], [x2, T]], I },
      { path: [[x2, T], [Rx, T]], I: i(2) },
      { path: [[x2, T], [x2, B]], I: i(1) },
      { path: [[Rx, T], [Rx, B], [x2, B]], I: i(2) },
      { path: [[x2, B], [L, B], [L, batBot]], I },
    ],
    resistors: [[0, (L + x2) / 2, T, false], [1, x2, mid, true], [2, Rx, mid, true]],
    junctions: [[x2, T], [x2, B]],
  };
}

function drawResistor(ctx, x, y, vertical, c, label) {
  const len = 46, amp = 8;
  ctx.save();
  ctx.translate(x, y);
  if (vertical) ctx.rotate(Math.PI / 2);
  ctx.fillStyle = c.bg;
  ctx.fillRect(-len / 2 - 2, -amp - 2, len + 4, 2 * amp + 4);   // hide the wire under it
  ctx.strokeStyle = c.fg; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-len / 2, 0);
  for (let k = 1; k < 8; k++) ctx.lineTo(-len / 2 + k * len / 8, k % 2 ? -amp : amp);
  ctx.lineTo(len / 2, 0); ctx.stroke();
  ctx.restore();
  // labels sit inside the loop: left of vertical resistors, below the top wire, above the bottom one
  const below = !vertical && y < scene.h / 2;
  label.forEach((line, k) => Sim.text(ctx, line, vertical ? x - 14 : x, vertical ? y - 8 + k * 14 : below ? y + 24 + k * 14 : y - 16 - (label.length - 1 - k) * 14,
    { color: k ? c.muted : c.fg, align: vertical ? 'right' : 'center', size: 11, weight: k ? 400 : 600 }));
}

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const { wires, resistors, junctions = [] } = circuit(w, h);
  const { Req, I, parts } = solve();

  ctx.strokeStyle = c.fg; ctx.lineWidth = 2;
  for (const { path } of wires) {
    ctx.beginPath(); ctx.moveTo(...path[0]);
    for (const p of path.slice(1)) ctx.lineTo(...p);
    ctx.stroke();
  }
  ctx.fillStyle = c.fg;
  for (const [x, y] of junctions) { ctx.beginPath(); ctx.arc(x, y, 4, 0, 2 * Math.PI); ctx.fill(); }

  // current dots: 60 px/s per ampere, spaced 24 px
  ctx.fillStyle = c.series[1];
  for (const { path, I: iw } of wires) {
    const segs = path.slice(1).map((p, k) => [path[k], p, Math.hypot(p[0] - path[k][0], p[1] - path[k][1])]);
    const total = segs.reduce((s, x) => s + x[2], 0);
    const off = (phase * 60 * iw) % 24;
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

  for (const [k, x, y, vertical] of resistors) {
    const [R, V, i] = parts[k];
    // on a phone the bars below carry the volts and amps
    drawResistor(ctx, x, y, vertical, c, scene.narrow ? [`R${'123'[k]} ${R} Ω`] : [`R${'123'[k]} = ${R} Ω`, `${V.toFixed(2)} V, ${i.toFixed(3)} A`]);
  }

  // battery: long plate +, short plate -
  const L = 60, mid = h / 2;
  ctx.fillStyle = c.bg; ctx.fillRect(L - 20, mid - 12, 40, 24);
  ctx.strokeStyle = c.fg;
  ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(L - 16, mid - 6); ctx.lineTo(L + 16, mid - 6); ctx.stroke();
  ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(L - 8, mid + 6); ctx.lineTo(L + 8, mid + 6); ctx.stroke();
  Sim.text(ctx, '+', L + 22, mid - 2, { color: c.fg, size: 14, weight: 700 });
  Sim.text(ctx, `${sim.v.V} V`, L - 22, mid + 4, { color: c.fg, align: 'right', size: 12, weight: 600 });
  Sim.text(ctx, `${I.toFixed(3)} A`, L + 8, 26, { color: c.series[1], size: 11, weight: 600 });

  // voltage and current per resistor
  const { ctx: b, w: bw, h: bh } = bars;
  const maxV = sim.v.V, maxI = Math.max(...parts.map(p => p[2]));
  const m = { l: 70, r: 16, t: 14, b: 14 }, rowH = (bh - m.t - m.b) / 3;
  const half = (bw - m.l - m.r - 120) / 2, gap = 60;   // room after each bar for its value
  Sim.text(b, bars.narrow ? 'Voltage' : `Voltage (of the battery's ${maxV} V)`, m.l, m.t + 2, { color: c.muted, size: 11 });
  Sim.text(b, 'Current', m.l + half + gap, m.t + 2, { color: c.muted, size: 11 });
  parts.forEach(([R, V, i], k) => {
    const y = m.t + 12 + k * rowH, hh = rowH * 0.5;
    Sim.text(b, `R${'123'[k]}`, m.l - 10, y + hh / 2 + 8, { color: c.fg, align: 'right', size: 12, weight: 600 });
    b.fillStyle = c.series[0]; b.fillRect(m.l, y + 6, half * V / maxV, hh);
    b.fillStyle = c.series[1]; b.fillRect(m.l + half + gap, y + 6, half * i / maxI, hh);
    Sim.text(b, `${V.toFixed(2)} V`, m.l + half * V / maxV + 4, y + 6 + hh / 2 + 4, { color: c.fg, size: 11 });
    Sim.text(b, `${i.toFixed(3)} A`, m.l + half + gap + half * i / maxI + 4, y + 6 + hh / 2 + 4, { color: c.fg, size: 11 });
  });

  sim.show('req', Req);
  sim.show('I', I);
  sim.show('P', sim.v.V * I);
  sim.show('rs', sim.v.R1 + sim.v.R2 + sim.v.R3);
  sim.show('rp', par(sim.v.R1, sim.v.R2, sim.v.R3));
};

sim.start();
sim.play();      // the current flows from the start; Pause freezes the dots
