// Coulomb's law with up to three point charges you can drag. Each arrow is
// the net force on that charge -- the vector sum of the pair forces -- drawn
// to one fixed scale, so halving a distance really does show four times the
// force. The faint grid shows the direction of the electric field.
const K = 8.9875e9, MU = 1e-6;
const sim = new Sim({
  name: 'coulombs-law',
  columns: ['r (m)', 'F between 1 and 2 (N, + repulsive)'],
});

sim.slider('q1', { label: 'Charge 1', unit: 'μC', min: -10, max: 10, step: 1, value: 5 });
sim.slider('q2', { label: 'Charge 2', unit: 'μC', min: -10, max: 10, step: 1, value: -5 });
sim.slider('q3', { label: 'Charge 3 (0 removes it)', unit: 'μC', min: -10, max: 10, step: 1, value: 0 });
sim.checkbox('pairs', { label: 'Also show each pair force (thin)', value: false });
sim.onChange = () => sim.render();         // charges keep their places

const scene = sim.canvas('Drag the charges. Orange: net force on each, 80 px per newton. Grey: field direction, darker where it is stronger.', 16 / 9);
const plot = sim.canvas('Force between charges 1 and 2 against their distance. Halve the distance (hollow dot) and the force is four times bigger.', 5 / 2);
sim.addReadouts({
  r: ['Distance 1 to 2', 'm', 3],
  F12: ['Force between 1 and 2', 'N', 3],
  kind: ['They'],
  net1: ['Net force on 1', 'N', 3],
  net2: ['Net force on 2', 'N', 3],
  net3: ['Net force on 3', 'N', 3],
});

const WIDTH = 2.4;                     // metres across the scene
let charges;
sim.setup = () => {
  charges = [{ x: 0.7, y: 0.65 }, { x: 1.5, y: 0.65 }, { x: 1.1, y: 0.25 }];
};
const q = i => sim.v[`q${i + 1}`] * MU;
const active = () => charges.map((ch, i) => ({ ...ch, i, q: q(i) })).filter(ch => ch.q !== 0);

/** Force on charge a from charge b, as [Fx, Fy] in newtons. */
function pairForce(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, r = Math.hypot(dx, dy);
  const F = K * a.q * b.q / (r * r);
  return [F * dx / r, F * dy / r];
}
function netForce(a) {
  return active().filter(b => b.i !== a.i).reduce(([fx, fy], b) => {
    const [px, py] = pairForce(a, b);
    return [fx + px, fy + py];
  }, [0, 0]);
}
const r12 = () => Math.hypot(charges[0].x - charges[1].x, charges[0].y - charges[1].y);
const F12 = r => K * q(0) * q(1) / (r * r);

// dragging, in metres
let drag = null;
const toWorld = e => {
  const box = scene.canvas.getBoundingClientRect();
  const s = scene.w / WIDTH;
  return [(e.clientX - box.left) / s, (box.bottom - e.clientY) / s];
};
scene.canvas.style.touchAction = 'none';
scene.canvas.style.cursor = 'grab';
scene.canvas.addEventListener('pointerdown', e => {
  const [x, y] = toWorld(e), s = scene.w / WIDTH;
  let best = null, bestD = 24 / s;
  for (const ch of active()) {
    const d = Math.hypot(ch.x - x, ch.y - y);
    if (d < bestD) { best = ch.i; bestD = d; }
  }
  if (best !== null) { drag = best; scene.canvas.setPointerCapture(e.pointerId); }
});
scene.canvas.addEventListener('pointermove', e => {
  if (drag === null) return;
  const [x, y] = toWorld(e), H = scene.h / (scene.w / WIDTH);
  charges[drag].x = Math.min(Math.max(x, 0.05), WIDTH - 0.05);
  charges[drag].y = Math.min(Math.max(y, 0.05), H - 0.05);
  sim.render();
});
scene.canvas.addEventListener('pointerup', () => { drag = null; });

const FREF = 1, PX = 80;                      // 1 N is drawn 80 px long

sim.data = () => {
  const rows = [];
  for (let r = 0.05; r <= 2.0001; r += 0.01) rows.push([+r.toFixed(2), F12(r)]);
  return rows;
};

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const s = w / WIDTH;
  const X = m => m * s, Y = m => h - m * s;
  const list = active();

  // field direction grid
  const step = Math.max(34, w / 22);
  ctx.lineWidth = 1.2;
  for (let py = step / 2; py < h; py += step) {
    for (let px = step / 2; px < w; px += step) {
      const x = px / s, y = (h - py) / s;
      let ex = 0, ey = 0, near = false;
      for (const ch of list) {
        const dx = x - ch.x, dy = y - ch.y, r2 = dx * dx + dy * dy, r = Math.sqrt(r2);
        if (r * s < 18) near = true;
        ex += K * ch.q * dx / (r2 * r); ey += K * ch.q * dy / (r2 * r);
      }
      const E = Math.hypot(ex, ey);
      if (near || !E) continue;
      // darkness from log |E|: 1e4 V/m faint, 1e7 V/m dark
      const alpha = Math.min(Math.max((Math.log10(E) - 4) / 3, 0.06), 0.55);
      const ux = ex / E, uy = -ey / E, len = step * 0.36;
      ctx.strokeStyle = ctx.fillStyle = c.muted;
      ctx.globalAlpha = alpha;
      ctx.beginPath(); ctx.moveTo(px - ux * len, py - uy * len); ctx.lineTo(px + ux * len, py + uy * len); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px + ux * len, py + uy * len);
      ctx.lineTo(px + ux * len - 4 * ux - 3 * uy, py + uy * len - 4 * uy + 3 * ux);
      ctx.lineTo(px + ux * len - 4 * ux + 3 * uy, py + uy * len - 4 * uy - 3 * ux);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // forces
  const draw = (ch, [fx, fy], color, width, label) => {
    const F = Math.hypot(fx, fy);
    if (!F) return;
    const len = Math.min(PX * F / FREF, 260);
    Sim.arrow(ctx, X(ch.x), Y(ch.y), X(ch.x) + len * fx / F, Y(ch.y) - len * fy / F, color, { width, label });
  };
  for (const ch of list) {
    if (sim.v.pairs) {
      for (const other of list) if (other.i !== ch.i) draw(ch, pairForce(ch, other), c.fg, 1.5);
    }
    const net = netForce(ch);
    draw(ch, net, c.series[1], 3, `${Math.hypot(...net).toFixed(2)} N`);
  }

  // charges on top
  for (const ch of list) {
    const color = ch.q > 0 ? c.series[3] : c.series[0];
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(X(ch.x), Y(ch.y), 15, 0, 2 * Math.PI); ctx.fill();
    const uc = sim.v[`q${ch.i + 1}`];
    Sim.text(ctx, `${uc > 0 ? '+' : ''}${uc}`, X(ch.x), Y(ch.y) + 4, { color: c.bg, align: 'center', size: 12, weight: 700 });
    Sim.text(ctx, `${ch.i + 1}`, X(ch.x) - 20, Y(ch.y) - 14, { color: c.fg, align: 'center', size: 11, weight: 600 });
  }
  Sim.text(ctx, '1 m', 10 + s / 2, h - 10, { color: c.muted, align: 'center', size: 11 });
  ctx.strokeStyle = c.muted; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(10, h - 22); ctx.lineTo(10 + s, h - 22); ctx.stroke();

  // F against r for the pair 1-2
  const r = r12(), both = q(0) !== 0 && q(1) !== 0;
  const curve = [];
  for (let x = 0.1; x <= 2.0001; x += 0.01) curve.push([x, Math.abs(F12(x))]);
  const top = both ? Math.abs(F12(Math.max(r / 2, 0.1))) * 1.25 : 1;
  const series = [{ points: both ? curve : [], color: c.series[1], label: '|F| = k|q₁q₂| / r²' }];
  const P = Sim.plot(plot, {
    colors: c, x: { label: 'Distance r (m)', min: 0, max: 2 }, y: { label: 'Force (N)', min: 0, max: top }, series,
  });
  if (both && r <= 2) {
    const PXp = P.X, PYp = P.Y;
    const pc = plot.ctx;
    pc.fillStyle = c.series[1];
    pc.beginPath(); pc.arc(PXp(r), PYp(Math.abs(F12(r))), 5, 0, 2 * Math.PI); pc.fill();
    Sim.text(pc, `now: ${Math.abs(F12(r)).toFixed(2)} N`, PXp(r) + 9, PYp(Math.abs(F12(r))) - 6, { color: c.fg, size: 11 });
    if (r / 2 >= 0.1) {
      pc.strokeStyle = c.series[1]; pc.lineWidth = 2;
      pc.beginPath(); pc.arc(PXp(r / 2), PYp(Math.abs(F12(r / 2))), 5, 0, 2 * Math.PI); pc.stroke();
      Sim.text(pc, `at r/2: ${Math.abs(F12(r / 2)).toFixed(2)} N`, PXp(r / 2) + 9, PYp(Math.abs(F12(r / 2))) + 4, { color: c.fg, size: 11 });
    }
  }

  sim.show('r', r);
  sim.show('F12', both ? Math.abs(F12(r)) : 0);
  sim.show('kind', !both ? 'don\'t interact (one is neutral)' : q(0) * q(1) > 0 ? 'repel' : 'attract');
  for (let i = 0; i < 3; i++) {
    const ch = list.find(x => x.i === i);
    sim.show(`net${i + 1}`, ch ? Math.hypot(...netForce(ch)) : NaN);
  }
};

sim.start();
