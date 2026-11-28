/* Shared scaffolding for the simulations.
 *
 * A simulation's sim.js makes a Sim, adds controls, canvases and readouts,
 * and fills in a few hooks:
 *
 *   const sim = new Sim({ name: 'pendulum', columns: ['t (s)', 'theta (rad)'] });
 *   sim.slider('L', { label: 'Length', unit: 'm', min: 0.5, max: 5, step: 0.1, value: 2 });
 *   const view = sim.canvas('Pendulum', 4 / 3);
 *   sim.setup  = () => { ... initial state from sim.v ... };   // on load, Reset, control change
 *   sim.step   = dt => { ... advance physics by dt seconds ... };   // omit for static sims
 *   sim.sample = () => [sim.time, theta];   // one CSV row, taken every sim.sampleEvery seconds
 *   sim.draw   = () => { ... draw every canvas, set readouts ... };
 *   sim.start();
 *
 * Static sims (no step) supply sim.data = () => rows for their CSV instead.
 * Every sim gets the same action row: Play/Pause (if it moves), Reset, and
 * Download CSV. Canvases are sized in CSS pixels, drawn crisply on high-DPI
 * screens, and redrawn in the site's light or dark colors.
 */
'use strict';

const Sim = (() => {
  const darkQuery = matchMedia('(prefers-color-scheme: dark)');
  const SERIES = {
    light: ['#1f6fd1', '#d9480f', '#2b8a3e', '#c2255c', '#7048e8', '#0c8599'],
    dark:  ['#74b0ff', '#ff8a4c', '#69db7c', '#f783ac', '#b197fc', '#3bc9db'],
  };

  let uid = 0;
  const newId = () => `sim-control-${++uid}`;   // ties each control to its visible label

  function el(tag, props = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    e.append(...children);
    return e;
  }

  /** Format a number for display: fixed digits, or exponent when tiny or huge. */
  function fmt(x, digits = 2) {
    if (typeof x !== 'number') return String(x);
    if (!Number.isFinite(x)) return '—';
    const a = Math.abs(x);
    if (a !== 0 && (a >= 1e5 || a < 10 ** -digits)) return x.toExponential(Math.max(digits, 1));
    return x.toFixed(digits);
  }

  class Sim {
    constructor({ name, columns = [], dt = 1 / 1000, sampleEvery = 0.02, speed = 1 }) {
      Object.assign(this, { name, columns, dt, sampleEvery, speed });
      this.v = {};          // current control values, by key
      this.rows = [];       // recorded CSV rows
      this.time = 0;        // simulated seconds since setup
      this.running = false;
      this.views = [];
      this.readout = {};

      this.root = document.getElementById('simulation-container');
      this.root.className = 'sim';
      this.stage = el('div', { class: 'sim-stage' });
      this.controls = el('div', { class: 'sim-controls' });
      this.actions = el('div', { class: 'sim-actions' });
      this.readouts = el('dl', { class: 'sim-readouts' });
      this.root.append(this.stage, el('div', { class: 'sim-panel' }, this.controls, this.actions, this.readouts));

      this.colors = this.readColors();
      darkQuery.addEventListener('change', () => { this.colors = this.readColors(); this.render(); });
    }

    readColors() {
      const css = getComputedStyle(document.documentElement);
      const get = name => css.getPropertyValue(name).trim();
      return {
        fg: get('--fg'), muted: get('--muted'), bg: get('--bg'), rule: get('--rule'), accent: get('--accent'),
        series: SERIES[darkQuery.matches ? 'dark' : 'light'],
      };
    }

    // ── Canvases ────────────────────────────────────────────────────────

    /** A canvas with a caption; draw on view.ctx in CSS pixels (view.w × view.h).
        narrowAspect, if given, is used when the canvas is under 560 px wide (phones),
        where a wide, short scene would be too small to read; view.narrow says which. */
    canvas(caption, aspect = 16 / 9, narrowAspect = aspect) {
      // screen readers get the caption as the canvas's name
      const canvas = el('canvas', caption ? { role: 'img', 'aria-label': caption } : {});
      let applied = aspect;
      canvas.style.aspectRatio = aspect;
      const figure = el('figure', {}, canvas);
      if (caption) figure.append(el('figcaption', {}, caption));
      this.stage.append(figure);
      const view = { canvas, ctx: canvas.getContext('2d'), w: 0, h: 0, narrow: false };
      new ResizeObserver(() => {
        view.narrow = canvas.clientWidth < 560;
        const want = view.narrow ? narrowAspect : aspect;
        if (want !== applied) { applied = want; canvas.style.aspectRatio = want; return; }   // observed again once it resizes
        const dpr = window.devicePixelRatio || 1;
        view.w = canvas.clientWidth;
        view.h = canvas.clientHeight;
        canvas.width = Math.round(view.w * dpr);
        canvas.height = Math.round(view.h * dpr);
        view.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.render();
      }).observe(canvas);
      this.views.push(view);
      return view;
    }

    // ── Controls ────────────────────────────────────────────────────────

    slider(key, { label, unit = '', min, max, step, value, digits }) {
      digits ??= Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
      const id = newId();
      const input = el('input', { type: 'range', min, max, step, value, id, 'aria-labelledby': `${id}-label` });
      const output = el('output', { for: id, 'aria-hidden': 'true' });
      const show = () => {
        output.textContent = `${fmt(+input.value, digits)}${unit ? ' ' + unit : ''}`;
        input.setAttribute('aria-valuetext', output.textContent);   // read the value with its unit
      };
      input.addEventListener('input', () => { this.v[key] = +input.value; show(); this.changed(key); });
      this.v[key] = +value;
      show();
      this.controls.append(el('label', { class: 'slider', for: id }, el('span', { id: `${id}-label` }, label), output, input));
      return input;
    }

    select(key, { label, options, value }) {
      const id = newId();
      const select = el('select', { id, 'aria-labelledby': `${id}-label` });
      for (const [v, text] of Object.entries(options)) select.append(el('option', { value: v }, text));
      select.value = value;
      select.addEventListener('change', () => { this.v[key] = select.value; this.changed(key); });
      this.v[key] = value;
      this.controls.append(el('label', { class: 'select', for: id }, el('span', { id: `${id}-label` }, label), select));
      return select;
    }

    checkbox(key, { label, value = false }) {
      const id = newId();
      const box = el('input', { type: 'checkbox', id, 'aria-labelledby': `${id}-label` });
      box.checked = value;
      box.addEventListener('change', () => { this.v[key] = box.checked; this.changed(key); });
      this.v[key] = value;
      this.controls.append(el('label', { class: 'checkbox', for: id }, box, el('span', { id: `${id}-label` }, label)));
      return box;
    }

    /** Called when a control changes. By default a sim restarts from its new settings. */
    changed(key) {
      if (this.onChange) this.onChange(key);
      else this.reset();
    }

    // ── Readouts ────────────────────────────────────────────────────────

    /** Declare readouts: { key: [label, unit, digits] }. */
    addReadouts(spec) {
      for (const [key, [label, unit = '', digits = 2]] of Object.entries(spec)) {
        const dd = el('dd');
        this.readouts.append(el('dt', {}, label), dd);
        this.readout[key] = { dd, unit, digits };
      }
    }

    show(key, value) {
      const r = this.readout[key];
      if (typeof value !== 'number') r.dd.textContent = value;
      else if (!Number.isFinite(value)) r.dd.textContent = '—';
      else r.dd.textContent = `${fmt(value, r.digits)}${r.unit ? ' ' + r.unit : ''}`;
    }

    // ── Running ─────────────────────────────────────────────────────────

    button(label, onClick, primary = false) {
      const b = el('button', { type: 'button', class: primary ? 'primary' : '' }, label);
      b.addEventListener('click', onClick);
      this.actions.append(b);
      return b;
    }

    start() {
      if (this.step) this.playButton = this.button('Play', () => (this.running ? this.pause() : this.play()), true);
      this.button('Reset', () => this.reset());
      this.button('Download CSV', () => this.download());
      this.reset();
      requestAnimationFrame(t => this.frame(t));
    }

    reset() {
      this.pause();
      this.finishing = false;
      this.time = 0;
      this.nextSample = 0;
      this.rows = [];
      this.setup?.();
      this.record();
      this.render();
    }

    play() {
      if (!this.step) return;
      this.running = true;
      this.last = null;
      if (this.playButton) this.playButton.textContent = 'Pause';
    }

    pause() {
      this.running = false;
      if (this.playButton) this.playButton.textContent = 'Play';
    }

    /** Sims call this from step() when the motion is over (ball landed...). The
        clock stops after this step and records the final state. */
    finish() { this.finishing = true; }

    frame(now) {
      if (this.running) {
        const elapsed = this.last == null ? 0 : Math.min((now - this.last) / 1000, 0.1);
        this.acc = (this.acc || 0) + elapsed * this.speed;
        while (this.running && this.acc >= this.dt) {
          this.step(this.dt);
          this.time += this.dt;
          this.acc -= this.dt;
          if (this.finishing) {
            this.finishing = false;
            this.record();          // keep the final state in the data
            this.pause();
          } else if (this.time >= this.nextSample - 1e-9) {
            this.record();
          }
        }
        this.render();
      } else {
        this.acc = 0;
      }
      this.last = now;
      requestAnimationFrame(t => this.frame(t));
    }

    record() {
      if (!this.sample || this.rows.length >= 200000) return;
      this.rows.push(this.sample());
      this.nextSample = this.time + this.sampleEvery;
    }

    render() {
      if (this.views.some(v => !v.w)) return;
      for (const v of this.views) {
        v.ctx.clearRect(0, 0, v.w, v.h);
      }
      this.draw?.();
    }

    // ── Data ────────────────────────────────────────────────────────────

    download() {
      const rows = this.data ? this.data() : this.rows;
      const cell = x => typeof x !== 'number' ? `"${String(x).replace(/"/g, '""')}"`
                      : Number.isFinite(x) ? String(+x.toPrecision(8)) : '';   // undefined values: empty
      const text = [this.columns.map(cell).join(','), ...rows.map(r => r.map(cell).join(','))].join('\n') + '\n';
      const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: `${this.name}.csv` });
      document.body.append(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(a.href);
    }
  }

  // ── Drawing helpers ─────────────────────────────────────────────────────

  Sim.fmt = fmt;

  /** One fourth-order Runge-Kutta step of dy/dt = f(y) for a state array y. */
  Sim.rk4 = (y, f, dt) => {
    const add = (a, k, s) => a.map((v, i) => v + k[i] * s);
    const k1 = f(y), k2 = f(add(y, k1, dt / 2)), k3 = f(add(y, k2, dt / 2)), k4 = f(add(y, k3, dt));
    return y.map((v, i) => v + dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  };

  /** Text in CSS pixels. opts: color, align, baseline, size, weight, font. */
  Sim.text = (ctx, str, x, y, opts = {}) => {
    ctx.save();
    ctx.fillStyle = opts.color || '#000';
    ctx.textAlign = opts.align || 'left';
    ctx.textBaseline = opts.baseline || 'alphabetic';
    ctx.font = `${opts.weight || 400} ${opts.size || 12}px ${opts.font || 'system-ui, sans-serif'}`;
    ctx.fillText(str, x, y);
    ctx.restore();
  };

  /** Arrow from (x0, y0) to (x1, y1); skipped when shorter than a pixel. */
  Sim.arrow = (ctx, x0, y0, x1, y1, color, opts = {}) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1) return;
    const head = Math.min(opts.head || 9, len * 0.5);
    const a = Math.atan2(y1 - y0, x1 - x0);
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = opts.width || 2.5;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1 - head * 0.6 * Math.cos(a), y1 - head * 0.6 * Math.sin(a));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - head * Math.cos(a - 0.45), y1 - head * Math.sin(a - 0.45));
    ctx.lineTo(x1 - head * Math.cos(a + 0.45), y1 - head * Math.sin(a + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (opts.label) {
      const align = opts.align || (Math.cos(a) < -0.3 ? 'right' : 'left');
      const dx = align === 'right' ? -4 : align === 'left' ? 4 : 0;
      Sim.text(ctx, opts.label, x1 + 6 * Math.cos(a) + dx, y1 + 6 * Math.sin(a) + (Math.sin(a) > 0.5 ? 12 : -4),
               { color, align, size: 12, weight: 600 });
    }
  };

  /** Ground line at pixel row y, with metre labels; X maps metres to pixels. */
  Sim.ground = (ctx, X, y, x0, x1, colors, w) => {
    ctx.save();
    ctx.strokeStyle = colors.muted; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.lineWidth = 1;
    const ticks = Sim.ticks(x0, x1, Math.max(4, Math.floor(w / 80)));
    Sim.tickLabels(ticks).forEach((label, i) => {
      const px = X(ticks[i]);
      ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px, y + 6); ctx.stroke();
      Sim.text(ctx, `${label} m`, px, y + 19, { color: colors.muted, align: 'center', size: 11 });
    });
    ctx.restore();
  };

  /** Round tick values covering [min, max] with about n ticks. */
  Sim.ticks = (min, max, n = 5) => {
    const raw = (max - min) / n;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
    const out = [];
    for (let i = Math.ceil(min / step - 1e-9); i * step <= max + step * 1e-9; i++) out.push(i * step);
    return out;
  };

  /** Labels for evenly spaced ticks: just enough decimals, or exponents. */
  Sim.tickLabels = ticks => {
    const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
    const big = Math.max(...ticks.map(Math.abs));
    if (big >= 1e5 || (big > 0 && big < 1e-3)) return ticks.map(t => (t === 0 ? '0' : t.toExponential(1)));
    let d = 0;
    while (d < 6 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-6) d++;
    return ticks.map(t => t.toFixed(d));
  };

  /**
   * Line plot filling a view.
   * opts.x / opts.y: { label, min, max, zero } -- min/max default to the data
   * range (zero: true keeps 0 in range). opts.series: [{ points: [[x, y]...],
   * color, label, dash }]. opts.colors: the sim's colors.
   */
  Sim.plot = (view, opts) => {
    const { ctx, w, h } = view;
    const c = opts.colors;
    const m = { l: 56, r: 14, t: 12, b: 38 };
    const all = opts.series.flatMap(s => s.points);
    const range = (axis, i) => {
      let lo = axis.min ?? Math.min(...all.map(p => p[i]));
      let hi = axis.max ?? Math.max(...all.map(p => p[i]));
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
      if (axis.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      if (hi - lo < 1e-12) { const pad = Math.abs(hi) * 0.5 || 1; lo -= pad; hi += pad; }
      else if (axis.min == null || axis.max == null) {
        const pad = (hi - lo) * 0.06;
        if (axis.min == null && !(axis.zero && lo === 0)) lo -= pad;
        if (axis.max == null) hi += pad;
      }
      return [lo, hi];
    };
    const [x0, x1] = range(opts.x, 0);
    const [y0, y1] = range(opts.y, 1);
    const X = x => m.l + (x - x0) / (x1 - x0) * (w - m.l - m.r);
    const Y = y => h - m.b - (y - y0) / (y1 - y0) * (h - m.t - m.b);

    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.rule;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = c.muted;
    const xt = Sim.ticks(x0, x1, Math.max(3, Math.floor(w / 90)));
    Sim.tickLabels(xt).forEach((label, i) => {
      ctx.beginPath(); ctx.moveTo(X(xt[i]), m.t); ctx.lineTo(X(xt[i]), h - m.b); ctx.stroke();
      ctx.textAlign = 'center'; ctx.fillText(label, X(xt[i]), h - m.b + 14);
    });
    const yt = Sim.ticks(y0, y1, Math.max(3, Math.floor(h / 50)));
    Sim.tickLabels(yt).forEach((label, i) => {
      ctx.beginPath(); ctx.moveTo(m.l, Y(yt[i])); ctx.lineTo(w - m.r, Y(yt[i])); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(label, m.l - 6, Y(yt[i]) + 4);
    });
    ctx.strokeStyle = c.muted;
    ctx.strokeRect(m.l, m.t, w - m.l - m.r, h - m.t - m.b);
    ctx.textAlign = 'center';
    ctx.fillText(opts.x.label, (m.l + w - m.r) / 2, h - 6);
    ctx.translate(12, (m.t + h - m.b) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(opts.y.label, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(m.l, m.t, w - m.l - m.r, h - m.t - m.b);
    ctx.clip();
    for (const s of opts.series) {
      if (!s.points.length) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.setLineDash(s.dash || []);
      ctx.beginPath();
      s.points.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      ctx.stroke();
    }
    ctx.restore();

    const labelled = opts.series.filter(s => s.label);
    labelled.forEach((s, i) => {
      const y = m.t + 14 + i * 16;
      ctx.save();
      ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.setLineDash(s.dash || []);
      ctx.beginPath(); ctx.moveTo(w - m.r - 110, y - 4); ctx.lineTo(w - m.r - 92, y - 4); ctx.stroke();
      ctx.restore();
      Sim.text(ctx, s.label, w - m.r - 86, y, { color: c.fg, size: 11 });
    });
    return { X, Y };
  };

  return Sim;
})();
