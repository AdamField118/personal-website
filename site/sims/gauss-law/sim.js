// Gauss's law, checked numerically. The circle is the cross-section of a
// Gaussian sphere; the sim integrates E · dA over the whole sphere (not just
// the circle you see) and compares it with Q_enclosed / ε0.
const K = 8.9875e9, EPS0 = 8.8541878e-12, NANO = 1e-9;
const sim = new Sim({
  name: 'gauss-law',
  columns: ['sphere radius (m)', 'flux, numerical (N m^2/C)', 'Q_enc / eps0 (N m^2/C)', 'Q enclosed (nC)'],
});

sim.slider('q1', { label: 'Charge 1', unit: 'nC', min: -5, max: 5, step: 0.5, value: 2 });
sim.slider('q2', { label: 'Charge 2', unit: 'nC', min: -5, max: 5, step: 0.5, value: -1 });
sim.slider('q3', { label: 'Charge 3', unit: 'nC', min: -5, max: 5, step: 0.5, value: 3 });
sim.slider('R', { label: 'Sphere radius', unit: 'm', min: 0.1, max: 1.2, step: 0.01, value: 0.55 });
sim.onChange = () => sim.render();

const scene = sim.canvas('Drag the charges or the sphere\'s centre. Arrows on the surface: field through it, green outward, red inward.', 16 / 9);
const plot = sim.canvas('Flux through a sphere at the same centre, against its radius. It only changes when the surface passes a charge.', 5 / 2);
sim.addReadouts({
  qin: ['Charge inside', 'nC', 2],
  qout: ['Charge outside', 'nC', 2],
  gauss: ['Q_inside / ε₀', 'N·m²/C', 1],
  flux: ['∮ E · dA (numerical)', 'N·m²/C', 1],
});

const WIDTH = 3;   // metres across the scene
let charges, centre;
sim.setup = () => {
  charges = [{ x: 1.2, y: 0.85 }, { x: 1.65, y: 1.0 }, { x: 2.35, y: 0.6 }];
  centre = { x: 1.4, y: 0.85 };
};
const q = i => sim.v[`q${i + 1}`] * NANO;
const list = () => charges.map((ch, i) => ({ ...ch, q: q(i) })).filter(ch => ch.q !== 0);

/** ∮ E · dA over a sphere (centre in the plane z = 0) by midpoint quadrature in cos θ and φ. */
function flux(cx, cy, R, n = 48) {
  let total = 0;
  const cs = list();
  for (let a = 0; a < n; a++) {
    const u = -1 + (a + 0.5) * 2 / n, s = Math.sqrt(1 - u * u);
    for (let b = 0; b < 2 * n; b++) {
      const phi = (b + 0.5) * Math.PI / n;
      const nx = s * Math.cos(phi), ny = s * Math.sin(phi), nz = u;
      const px = cx + R * nx, py = cy + R * ny, pz = R * nz;
      for (const ch of cs) {
        const dx = px - ch.x, dy = py - ch.y, dz = pz, r2 = dx * dx + dy * dy + dz * dz;
        total += K * ch.q * (dx * nx + dy * ny + dz * nz) / (r2 * Math.sqrt(r2));
      }
    }
  }
  return total * R * R * (2 / n) * (Math.PI / n);   // dA = R² du dφ
}
const enclosed = (cx, cy, R) => list().filter(ch => Math.hypot(ch.x - cx, ch.y - cy) < R).reduce((s, ch) => s + ch.q, 0);

// dragging
let drag = null, cachedKey = '', cachedRows = [];
const toWorld = e => {
  const box = scene.canvas.getBoundingClientRect(), s = scene.w / WIDTH;
  return [(e.clientX - box.left) / s, (box.bottom - e.clientY) / s];
};
scene.canvas.style.touchAction = 'none';
scene.canvas.style.cursor = 'grab';
scene.canvas.addEventListener('pointerdown', e => {
  const [x, y] = toWorld(e), s = scene.w / WIDTH;
  const targets = [...charges.map((ch, i) => (q(i) ? ch : null)), centre];
  let best = null, bestD = 24 / s;
  targets.forEach((t, i) => {
    if (!t) return;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d < bestD) { best = t; bestD = d; }
  });
  if (best) { drag = best; scene.canvas.setPointerCapture(e.pointerId); }
});
scene.canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  const [x, y] = toWorld(e), H = scene.h / (scene.w / WIDTH);
  drag.x = Math.min(Math.max(x, 0.05), WIDTH - 0.05);
  drag.y = Math.min(Math.max(y, 0.05), H - 0.05);
  sim.render();
});
scene.canvas.addEventListener('pointerup', () => { if (drag) { drag = null; sim.render(); } });

const sweep = n => {
  const rows = [];
  for (let R = 0.05; R <= 1.5001; R += 0.01) {
    const Qin = enclosed(centre.x, centre.y, R);
    rows.push([+R.toFixed(2), flux(centre.x, centre.y, R, n), Qin / EPS0, Qin / NANO]);
  }
  return rows;
};
sim.data = () => sweep(64);

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const s = w / WIDTH, X = m => m * s, Y = m => h - m * s;
  const R = sim.v.R, cs = list();

  // field direction grid, faint
  const step = Math.max(34, w / 22);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = c.muted;
  for (let py = step / 2; py < h; py += step) {
    for (let px = step / 2; px < w; px += step) {
      const x = px / s, y = (h - py) / s;
      let ex = 0, ey = 0, near = false;
      for (const ch of cs) {
        const dx = x - ch.x, dy = y - ch.y, r2 = dx * dx + dy * dy, r = Math.sqrt(r2);
        if (r * s < 18) near = true;
        ex += K * ch.q * dx / (r2 * r); ey += K * ch.q * dy / (r2 * r);
      }
      const E = Math.hypot(ex, ey);
      if (near || !E) continue;
      ctx.globalAlpha = Math.min(Math.max((Math.log10(E) - 1) / 3, 0.06), 0.5);
      const ux = ex / E, uy = -ey / E, len = step * 0.34;
      ctx.beginPath(); ctx.moveTo(px - ux * len, py - uy * len); ctx.lineTo(px + ux * len, py + uy * len); ctx.stroke();
      ctx.beginPath(); ctx.arc(px + ux * len, py + uy * len, 1.6, 0, 2 * Math.PI); ctx.fillStyle = c.muted; ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // the sphere, shaded, with E·n arrows around its equator
  ctx.fillStyle = `color-mix(in srgb, ${c.series[2]} 8%, transparent)`;
  ctx.strokeStyle = c.series[2]; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(X(centre.x), Y(centre.y), R * s, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  ctx.fillStyle = c.series[2];
  ctx.beginPath(); ctx.arc(X(centre.x), Y(centre.y), 4, 0, 2 * Math.PI); ctx.fill();
  const N = 24;
  for (let k = 0; k < N; k++) {
    const a = (k + 0.5) / N * 2 * Math.PI, nx = Math.cos(a), ny = Math.sin(a);
    const x = centre.x + R * nx, y = centre.y + R * ny;
    let En = 0, close = false;
    for (const ch of cs) {
      const dx = x - ch.x, dy = y - ch.y, r2 = dx * dx + dy * dy;
      if (Math.sqrt(r2) * s < 10) close = true;
      En += K * ch.q * (dx * nx + dy * ny) / (r2 * Math.sqrt(r2));
    }
    if (close) continue;
    // arrow length from a signed log scale so weak and strong fields both show
    const len = Math.sign(En) * Math.min(Math.max(Math.log10(Math.abs(En) + 1) - 0.5, 0) * 12, 40);
    if (Math.abs(len) < 2) continue;
    Sim.arrow(ctx, X(x), Y(y), X(x) + len * nx, Y(y) - len * ny, En > 0 ? c.series[2] : c.series[3], { width: 2, head: 6 });
  }

  // charges
  charges.forEach((ch, i) => {
    const nc = sim.v[`q${i + 1}`];
    if (!nc) return;
    ctx.fillStyle = nc > 0 ? c.series[3] : c.series[0];
    ctx.beginPath(); ctx.arc(X(ch.x), Y(ch.y), 15, 0, 2 * Math.PI); ctx.fill();
    Sim.text(ctx, `${nc > 0 ? '+' : ''}${nc}`, X(ch.x), Y(ch.y) + 4, { color: c.bg, align: 'center', size: 11, weight: 700 });
  });
  ctx.strokeStyle = c.muted; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(10, h - 22); ctx.lineTo(10 + s / 2, h - 22); ctx.stroke();
  Sim.text(ctx, '0.5 m', 10 + s / 4, h - 8, { color: c.muted, align: 'center', size: 11 });

  // flux against radius
  // the sweep doesn't depend on the slider radius: cache it, and go coarse mid-drag
  const n = drag ? 16 : 64, key = JSON.stringify([centre, charges, sim.v.q1, sim.v.q2, sim.v.q3, n]);
  if (key !== cachedKey) { cachedRows = sweep(n); cachedKey = key; }
  const rows = cachedRows;
  const P = Sim.plot(plot, {
    colors: c,
    x: { label: 'Sphere radius (m)', min: 0, max: 1.5 },
    y: { label: 'Flux (N·m²/C)', zero: true, max: Math.max(...rows.map(r => r[2]), 0) * 1.3 || 50 },   // headroom for the legend
    series: [
      { points: rows.map(r => [r[0], r[2]]), color: c.fg, label: 'Q_inside / ε₀', dash: [6, 4] },
      { points: rows.map(r => [r[0], r[1]]), color: c.series[2], label: 'Numerical ∮ E · dA' },
    ],
  });
  const Fnow = flux(centre.x, centre.y, R);
  plot.ctx.fillStyle = c.series[2];
  plot.ctx.beginPath(); plot.ctx.arc(P.X(R), P.Y(Fnow), 5, 0, 2 * Math.PI); plot.ctx.fill();

  const Qin = enclosed(centre.x, centre.y, R), Qall = cs.reduce((t, ch) => t + ch.q, 0);
  sim.show('qin', Qin / NANO);
  sim.show('qout', (Qall - Qin) / NANO);
  sim.show('gauss', Qin / EPS0);
  sim.show('flux', Fnow);
};

sim.start();
