// Static and kinetic friction on an incline. A pull up the slope grows
// steadily from zero. Static friction matches whatever is needed to hold the
// block, up to μs N; past that the block slips and kinetic friction μk N takes
// over -- smaller, which is why things lurch when they break free.
const G = 9.81, RUN = 8, L = 4;   // ramp length, m
const sim = new Sim({
  name: 'friction-forces',
  columns: ['t (s)', 'applied (N)', 'friction (N, + up the slope)', 'normal (N)', 'gravity along slope (N)', 'x along slope (m)', 'v (m/s)', 'a (m/s^2)', 'state'],
  dt: 1 / 2000,
  sampleEvery: 0.01,
});

sim.slider('theta', { label: 'Incline angle', unit: '°', min: 0, max: 45, step: 1, value: 0 });
sim.slider('m', { label: 'Mass', unit: 'kg', min: 0.5, max: 10, step: 0.5, value: 2 });
const muS = sim.slider('muS', { label: 'Static μs', min: 0.05, max: 1, step: 0.05, value: 0.5 });
const muK = sim.slider('muK', { label: 'Kinetic μk (at most μs)', min: 0, max: 1, step: 0.05, value: 0.3 });
sim.slider('rate', { label: 'Pull grows at', unit: 'N/s', min: 0, max: 10, step: 0.5, value: 4 });

// kinetic friction can't exceed static: drag the other slider along
sim.onChange = key => {
  if (key === 'muS' && sim.v.muK > sim.v.muS) { muK.value = sim.v.muS; muK.dispatchEvent(new Event('input')); return; }
  if (key === 'muK' && sim.v.muK > sim.v.muS) { muS.value = sim.v.muK; muS.dispatchEvent(new Event('input')); return; }
  sim.reset();
};

const scene = sim.canvas('Forces along the slope: pull (orange), friction (red), and gravity\'s downhill part mg sin θ (grey).', 16 / 6, 4 / 3);
const plot = sim.canvas('Size of the pull and of friction. Dashed: the static limit μs N and the kinetic value μk N.', 5 / 2);
sim.addReadouts({
  status: ['Status'],
  F: ['Pull', 'N', 2],
  f: ['Friction (+ uphill)', 'N', 2],
  N: ['Normal force', 'N', 2],
  fs: ['Static limit', 'N', 2],
  fk: ['Kinetic friction', 'N', 2],
  slip: ['Slipped at pull', 'N', 2],
  repose: ['Angle of repose', '°', 1],
  v: ['Velocity (+ uphill)', 'm/s', 2],
});

let x, v, a, F, f, sliding, slipF, done;
const rad = () => sim.v.theta * Math.PI / 180;
const normal = () => sim.v.m * G * Math.cos(rad());
const downhill = () => sim.v.m * G * Math.sin(rad());

sim.setup = () => {
  x = 1.5;
  v = 0;
  sliding = false;
  slipF = NaN;
  done = '';
  forces();
};

/** Forces along the slope (up is +) at the current state. */
function forces() {
  const { m, muS, muK, rate } = sim.v;
  F = rate * sim.time;
  const driving = F - downhill(), N = normal();
  if (sliding) {
    f = -Math.sign(v) * muK * N;
  } else if (Math.abs(driving) <= muS * N + 1e-12) {
    f = -driving;                       // static: exactly what's needed to hold it
  } else {
    f = -Math.sign(driving) * muK * N;  // breaks free
    sliding = true;
    if (Number.isNaN(slipF)) slipF = F;
  }
  a = (driving + f) / m;
}

sim.step = dt => {
  forces();
  const vNew = v + a * dt;
  if (sliding && v !== 0 && Math.sign(vNew) !== Math.sign(v)) {
    // kinetic friction brings it to a stop; static friction decides what next
    x += v * dt / 2;
    v = 0;
    sliding = false;
  } else {
    x += (v + vNew) / 2 * dt;
    v = vNew;
  }
  if (x >= L - 0.4) done = 'reached the top of the ramp';
  if (x <= 0.9) done = 'slid to the bottom';
  if (done || sim.time + dt >= RUN - 1e-9) sim.finish();
};

sim.sample = () => {
  forces();
  return [sim.time, F, f, normal(), -downhill(), x, v, a, sliding ? 'kinetic' : 'static'];
};

sim.draw = () => {
  const c = sim.colors;
  const { ctx, w, h } = scene;
  const th = rad(), cos = Math.cos(th), sin = Math.sin(th);

  // ramp geometry: bottom-left corner at (ox, oy), slope rises to the right
  const s = Math.min((w - 200) / (L * cos), (h - 80) / Math.max(L * sin, 0.01));
  const ox = 70, oy = h - 22;
  const P = d => [ox + d * s * cos, oy - d * s * sin];   // point d metres up the slope
  ctx.fillStyle = c.rule;
  ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(...P(L)); ctx.lineTo(P(L)[0], oy); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = c.muted; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(ox - 40, oy); ctx.lineTo(w - 10, oy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(...P(L)); ctx.stroke();
  if (sim.v.theta) {
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(ox, oy, 34, -th, 0); ctx.stroke();
    Sim.text(ctx, `${sim.v.theta}°`, ox + 40, oy - 6, { color: c.muted, size: 11 });
  }

  // the block, in slope coordinates
  const [bx, by] = P(x), bw = 54, bh = 34;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(-th);
  ctx.fillStyle = c.series[0];
  ctx.fillRect(-bw / 2, -bh, bw, bh);
  Sim.text(ctx, `${sim.v.m} kg`, 0, -bh / 2 + 4, { color: c.bg, align: 'center', size: 11, weight: 600 });
  ctx.restore();

  // forces: scaled so the full weight mg would be 70 px
  const k = 70 / (sim.v.m * G);
  const along = (x0, y0, mag, off) => [x0 + off * -sin, y0 - off * cos, x0 + off * -sin + mag * k * cos, y0 - off * cos - mag * k * sin];
  const front = [bx + (bw / 2) * cos, by - (bw / 2) * sin], back = [bx - (bw / 2) * cos, by + (bw / 2) * sin];
  if (F > 0) {
    const [x0, y0] = front;
    Sim.arrow(ctx, ...along(x0, y0, F, bh * 0.6), c.series[1]);
  }
  if (Math.abs(f) > 1e-9) {
    const [x0, y0] = f > 0 ? front : back;
    Sim.arrow(ctx, ...along(x0, y0, f, 4), c.series[3]);
  }
  if (downhill() > 1e-9) {
    const [x0, y0] = back;
    Sim.arrow(ctx, ...along(x0, y0, -downhill(), bh * 0.6), c.muted);
  }

  // a legend instead of labels at the arrow tips, which ran off the edge on phones
  [[`pull ${F.toFixed(1)} N`, c.series[1]], [`friction ${Math.abs(f).toFixed(1)} N`, c.series[3]],
   [`mg sin θ ${downhill().toFixed(1)} N`, c.muted]].forEach(([text, color], i) => {
    ctx.fillStyle = color; ctx.fillRect(12, 12 + i * 18, 14, 4);
    Sim.text(ctx, text, 32, 18 + i * 18, { color: c.fg, size: 12, weight: 600 });
  });

  const { muS, muK } = sim.v, N = normal();
  const t = sim.rows.map(r => r[0]);
  const top = Math.max(muS * N, ...sim.rows.map(r => Math.max(r[1], Math.abs(r[2]))), sim.v.rate * RUN * 0.5) * 1.1;
  Sim.plot(plot, {
    colors: c,
    x: { label: 'Time (s)', min: 0, max: RUN },
    y: { label: 'Force (N)', min: 0, max: top },
    series: [
      { points: [[0, muS * N], [RUN, muS * N]], color: c.muted, dash: [6, 4], label: 'μs N' },
      { points: [[0, muK * N], [RUN, muK * N]], color: c.muted, dash: [2, 3], label: 'μk N' },
      { points: sim.rows.map((r, i) => [t[i], r[1]]), color: c.series[1], label: 'Pull' },
      { points: sim.rows.map((r, i) => [t[i], Math.abs(r[2])]), color: c.series[3], label: 'Friction' },
    ],
  });

  const state = done || (sliding ? (v > 0 ? 'sliding up the slope' : 'sliding down the slope')
                                 : F > 0 || downhill() > 0 ? 'held by static friction' : 'at rest');
  sim.show('status', state);
  sim.show('F', F);
  sim.show('f', Math.abs(f) < 1e-9 ? 0 : f);
  sim.show('N', N);
  sim.show('fs', muS * N);
  sim.show('fk', muK * N);
  sim.show('slip', slipF);
  sim.show('repose', Math.atan(muS) * 180 / Math.PI);
  sim.show('v', v);
};

sim.start();
