/*!
 * PixelScene: the shared base for animated pixel-art scenes painted behind an element (pixel-ride.js, pixel-kitchen.js).
 * Vanilla JS, no dependencies, no image files.
 *
 * The host needs position:relative and overflow:hidden. Content that should sit above the scene needs z-index 1 or more.
 * Two CSS variables on the host tune it, so media queries can change them:
 *   --px   screen pixels per art pixel (default 3)
 *   --at   where the middle of the scene's subject sits, as a share of the width (default .5)
 *
 * A scene extends PixelScene, calls this.start() at the end of its constructor, and provides:
 *   step(dt)   move things on (dt is in seconds, already multiplied by nothing: use this.speed for hover)
 *   draw()     paint one frame on this.ctx, this.cw by this.ch art pixels
 *   tap()      optional: react to a click or tap
 * Hovering the host eases this.speed up to 2.4. The loop stops while off screen or in a hidden tab, and only one
 * still frame is shown with reduced motion.
 */
(function (global) {
  'use strict';

  /* ---------- pixel primitives: whole pixels only, so nothing is blurred ---------- */
  const mod = (a, n) => ((a % n) + n) % n;

  const rect = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };

  function disc(g, cx, cy, r, c, inner = -1) {        // a filled circle, or a ring when `inner` is given
    g.fillStyle = c;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const d = Math.hypot(x + .5 - cx, y + .5 - cy);
      if (d <= r && d > inner) g.fillRect(x, y, 1, 1);
    }
  }

  function line(g, x0, y0, x1, y1, t, c) {            // a line of thickness t with round ends
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
      if (t <= 1) rect(g, x - .5, y - .5, 1, 1, c); else disc(g, x, y, t / 2, c);
    }
  }

  function poly(g, pts, c) {                          // scanline fill
    g.fillStyle = c;
    const ys = pts.map(p => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y < Math.max(...ys); y++) {
      const xs = [], m = y + .5;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= m && by > m) || (by <= m && ay > m)) xs.push(ax + (m - ay) / (by - ay) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) g.fillRect(Math.round(xs[i]), y, Math.round(xs[i + 1]) - Math.round(xs[i]), 1);
    }
  }

  function outline(cv, color) {                       // 1px dark edge around everything painted on a sprite
    const g = cv.getContext('2d'), w = cv.width, h = cv.height, d = g.getImageData(0, 0, w, h).data;
    const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 0;
    g.fillStyle = color;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) g.fillRect(x, y, 1, 1);
  }

  function sprite(w, h, paint, edge = '#15161b') {    // paint once on its own canvas, outline it, reuse it
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    paint(cv.getContext('2d', { willReadFrequently: true }));
    outline(cv, edge);
    return cv;
  }

  class PixelScene {
    static mount(targets) {                           // one scene on every match
      const list = typeof targets === 'string' ? document.querySelectorAll(targets) : targets;
      return Array.from(list, el => new this(el));
    }

    constructor(host) {
      host = typeof host === 'string' ? document.querySelector(host) : host;
      if (!host) throw new Error('PixelScene: host element not found');
      this.host = host;

      const cv = this.canvas = document.createElement('canvas');
      cv.setAttribute('aria-hidden', 'true');
      cv.style.cssText = 'position:absolute;left:0;bottom:0;z-index:0;pointer-events:none;image-rendering:crisp-edges;image-rendering:pixelated';
      this.ctx = cv.getContext('2d');
      host.prepend(cv);

      this.t = 0; this.speed = 1; this.fast = false; this.last = 0; this.raf = 0; this.visible = true;
      this.motion = matchMedia('(prefers-reduced-motion: reduce)');
      this._tick = this._tick.bind(this);
      this._sync = this._sync.bind(this);
    }

    start() {
      const host = this.host;
      host.addEventListener('pointerenter', () => { this.fast = true; });
      host.addEventListener('pointerleave', () => { this.fast = false; });
      host.addEventListener('pointerdown', e => { if (!e.target.closest('a') && !this.motion.matches) this.tap(); });
      new ResizeObserver(() => this._resize()).observe(host);
      new IntersectionObserver(es => { this.visible = es[es.length - 1].isIntersecting; this._sync(); }).observe(host);
      document.addEventListener('visibilitychange', this._sync);
      if (this.motion.addEventListener) this.motion.addEventListener('change', this._sync);
      this._resize();
      this._sync();
    }

    step() {}
    draw() {}
    tap() {}

    _resize() {
      const w = this.host.clientWidth, h = this.host.clientHeight;
      if (!w || !h) return;
      const cs = getComputedStyle(this.host);
      const px = parseFloat(cs.getPropertyValue('--px')) || 3;
      const at = parseFloat(cs.getPropertyValue('--at'));
      this.at = Number.isFinite(at) ? at : .5;
      this.cw = Math.ceil(w / px); this.ch = Math.ceil(h / px);
      this.canvas.width = this.cw; this.canvas.height = this.ch;
      this.canvas.style.width = this.cw * px + 'px'; this.canvas.style.height = this.ch * px + 'px';
      this.ctx.imageSmoothingEnabled = false;                        // resizing resets the context, so set it again
      this.draw();
    }

    _sync() {
      const want = this.visible && !document.hidden && !this.motion.matches;
      if (want && !this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this._tick); }
      else if (!want && this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; this.draw(); }
    }

    _tick(now) {
      const dt = Math.max(0, Math.min(.05, (now - this.last) / 1000)); this.last = now;   // the first frame can be stamped before `last`
      this.speed += ((this.fast ? 2.4 : 1) - this.speed) * Math.min(1, dt * 3);
      this.t += dt;
      this.step(dt);
      if (this.cw) this.draw();
      this.raf = requestAnimationFrame(this._tick);
    }
  }

  PixelScene.kit = { mod, rect, disc, line, poly, sprite };
  global.PixelScene = PixelScene;
})(window);
