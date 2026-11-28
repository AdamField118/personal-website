// Light at a flat interface: Snell's law for the direction, Fresnel equations
// (unpolarized light) for how much is reflected and transmitted.
const sim = new Sim({
  name: 'reflection-and-refraction',
  columns: ['incident angle (deg)', 'refracted angle (deg)', 'Rs', 'Rp', 'R', 'T'],
});

const MATERIALS = [[1.0, 'vacuum/air'], [1.33, 'water'], [1.46, 'fused silica'], [1.52, 'glass'],
                   [1.77, 'sapphire'], [2.42, 'diamond']];
const angleInput = sim.slider('theta', { label: 'Incident angle θ₁', unit: '°', min: 0, max: 89, step: 1, value: 45 });
sim.slider('n1', { label: 'Upper medium n₁', min: 1, max: 2.5, step: 0.01, value: 1.0 });
sim.slider('n2', { label: 'Lower medium n₂', min: 1, max: 2.5, step: 0.01, value: 1.52 });
sim.onChange = () => sim.render();

const scene = sim.canvas('Drag on the picture to aim the ray. Line weight shows how much light each ray carries.', 16 / 10);
const plot = sim.canvas('Fraction of light reflected and transmitted at each angle, for these two media.', 5 / 2);
sim.addReadouts({
  t1: ['Incident angle θ₁', '°', 1],
  tr: ['Reflected angle', '°', 1],
  t2: ['Refracted angle θ₂', '°', 1],
  tc: ['Critical angle', '°', 1],
  R: ['Reflected R', '', 3],
  T: ['Transmitted T', '', 3],
});

const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const material = n => MATERIALS.reduce((a, b) => (Math.abs(b[0] - n) < Math.abs(a[0] - n) ? b : a))[1];

/** Snell + Fresnel at incidence angle t1 (radians). */
function optics(t1, n1, n2) {
  const s2 = n1 * Math.sin(t1) / n2;
  if (s2 >= 1) return { t2: NaN, Rs: 1, Rp: 1, R: 1, T: 0 };   // total internal reflection
  const t2 = Math.asin(s2), ci = Math.cos(t1), ct = Math.cos(t2);
  const rs = (n1 * ci - n2 * ct) / (n1 * ci + n2 * ct);
  const rp = (n2 * ci - n1 * ct) / (n2 * ci + n1 * ct);
  const R = (rs * rs + rp * rp) / 2;
  return { t2, Rs: rs * rs, Rp: rp * rp, R, T: 1 - R };
}

sim.data = () => {
  const rows = [];
  for (let a = 0; a <= 90; a += 0.5) {
    const o = optics(rad(a), sim.v.n1, sim.v.n2);
    rows.push([a, deg(o.t2), o.Rs, o.Rp, o.R, o.T]);
  }
  return rows;
};

// aim by dragging: the angle from the normal to the pointer, upper half only
scene.canvas.addEventListener('pointerdown', e => { aim(e); scene.canvas.onpointermove = aim; });
addEventListener('pointerup', () => { scene.canvas.onpointermove = null; });
function aim(e) {
  const r = scene.canvas.getBoundingClientRect();
  const dx = e.clientX - r.left - scene.w / 2, dy = scene.h / 2 - (e.clientY - r.top);
  if (dy <= 0) return;
  const a = Math.round(Math.min(89, deg(Math.atan2(Math.abs(dx), dy))));
  angleInput.value = a;
  angleInput.dispatchEvent(new Event('input'));
}

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const { n1, n2 } = sim.v;
  const t1 = rad(sim.v.theta);
  const o = optics(t1, n1, n2);
  const ox = w / 2, oy = h / 2, L = Math.min(w, h) * 0.46;

  // media: darker for higher index
  const shade = n => `color-mix(in srgb, ${c.series[0]} ${Math.round((n - 1) / 1.5 * 30)}%, transparent)`;
  ctx.fillStyle = shade(n1); ctx.fillRect(0, 0, w, oy);
  ctx.fillStyle = shade(n2); ctx.fillRect(0, oy, w, h - oy);
  ctx.strokeStyle = c.fg; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, oy); ctx.lineTo(w, oy); ctx.stroke();
  Sim.text(ctx, `n₁ = ${n1.toFixed(2)} (${material(n1)})`, 12, 22, { color: c.fg });
  Sim.text(ctx, `n₂ = ${n2.toFixed(2)} (${material(n2)})`, 12, h - 12, { color: c.fg });

  // normal
  ctx.strokeStyle = c.muted; ctx.setLineDash([5, 5]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(ox, oy - L); ctx.lineTo(ox, oy + L); ctx.stroke(); ctx.setLineDash([]);

  const ray = (angle, len, color, weight, inbound) => {
    // angle measured from straight up, clockwise; inbound rays end at the origin
    const ex = ox + len * Math.sin(angle), ey = oy - len * Math.cos(angle);
    ctx.globalAlpha = 0.25 + 0.75 * weight;
    if (inbound) Sim.arrow(ctx, ex, ey, ox, oy, color, { width: 1 + 4 * weight, head: 12 });
    else Sim.arrow(ctx, ox, oy, ex, ey, color, { width: 1 + 4 * weight, head: 12 });
    ctx.globalAlpha = 1;
  };
  ray(-t1, L, c.series[1], 1, true);                      // incident, from the upper left
  ray(t1, L, c.series[1], o.R, false);                    // reflected, upper right
  if (!Number.isNaN(o.t2)) ray(Math.PI - o.t2, L, c.series[1], o.T, false);  // refracted, lower right

  // angle arcs
  const arc = (from, to, r, label, color, below) => {
    ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ox, oy, r, from, to, from > to); ctx.stroke();
    const mid = (from + to) / 2;
    Sim.text(ctx, label, ox + (r + 16) * Math.cos(mid), oy + (r + 16) * Math.sin(mid) + 4,
             { color, align: 'center', weight: 600 });
  };
  const up = -Math.PI / 2;
  if (sim.v.theta > 0.5) {
    arc(up - t1, up, 46, 'θ₁', c.fg);
    arc(up, up + t1, 62, 'θ₁', c.fg);
    if (!Number.isNaN(o.t2) && o.t2 > 0.005) arc(Math.PI / 2, Math.PI / 2 - o.t2, 46, 'θ₂', c.fg);
  }
  if (Number.isNaN(o.t2)) {
    Sim.text(ctx, 'Total internal reflection', ox + 14, oy + 28, { color: c.series[3], weight: 600 });
  }

  // Fresnel curves for these media, and where we are on them
  const R = [], T = [];
  for (let a = 0; a <= 90; a += 0.25) {
    const f = optics(rad(a), n1, n2);
    R.push([a, f.R]); T.push([a, f.T]);
  }
  const { X, Y } = Sim.plot(plot, {
    colors: c,
    x: { label: 'Incident angle θ₁ (°)', min: 0, max: 90 },
    y: { label: 'Fraction', min: 0, max: 1 },
    series: [{ points: R, color: c.series[3], label: 'Reflected R' }, { points: T, color: c.series[0], label: 'Transmitted T' }],
  });
  for (const [v, col] of [[o.R, c.series[3]], [o.T, c.series[0]]]) {
    plot.ctx.fillStyle = col;
    plot.ctx.beginPath(); plot.ctx.arc(X(sim.v.theta), Y(v), 4.5, 0, 2 * Math.PI); plot.ctx.fill();
  }

  sim.show('t1', sim.v.theta);
  sim.show('tr', sim.v.theta);
  sim.show('t2', Number.isNaN(o.t2) ? 'none (TIR)' : deg(o.t2));
  sim.show('tc', n1 > n2 ? deg(Math.asin(n2 / n1)) : 'none (n₁ ≤ n₂)');
  sim.show('R', o.R);
  sim.show('T', o.T);
};

sim.start();
