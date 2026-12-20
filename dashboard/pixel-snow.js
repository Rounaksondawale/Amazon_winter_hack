/*!
 * PixelSnow: pixel-art snowfall that piles up on page elements.
 * Vanilla JS, no dependencies, no build step. Plain <script> tag, or require() it.
 *
 * USAGE
 *   <div class="card" id="card">                 <!-- the host: position:relative, overflow:hidden -->
 *     <div class="badge">🏆</div>
 *     <button class="btn">Claim</button>
 *   </div>
 *   <script src="pixel-snow.js"></script>
 *   <script>
 *     new PixelSnow('#card', { ledges: ['.badge', '.btn'], maxDepth: 6 });
 *     // or PixelSnow.mount('.card', {...}) to put one on every matching element
 *   </script>
 *
 * OPTIONS (all optional)
 *   density     1      flakes per area. 1 is about one flake per 220 canvas pixels.
 *   maxFlakes   80     upper limit of flakes in one host (the lower limit is 24)
 *   maxDepth    6      tallest pile on the ground, in canvas pixels
 *   ledgeDepth  3      tallest pile on a ledge (the top edge of an element), in canvas pixels
 *   speed       1      multiplies the fall speed
 *   wind        1      multiplies the shared sideways wind (0 turns it off)
 *   pixelScale  3      screen pixels per canvas pixel: the chunkiness of the pixels
 *   colors      { flake: ['#ffffff','#eaf4ff','#cfe6ff'], snow: '#ffffff', shade: '#bfdaf5' }
 *   ground      true   pile up on the bottom edge of the host
 *   ledges      []     selectors or elements inside the host whose top edge collects snow
 *   glyphs      []     selectors of single-letter elements (like <span>T</span>). Snow piles on the real
 *                      outline of each letter: flat on a T, in the notch of an M, sliding off the point of an A
 *   glyphDepth  null   tallest pile on a letter (defaults to ledgeDepth)
 *   prefill     0      0 to 1: start with this share of the maximum pile already there
 *   melt        1      how fast settled pixels melt or blow away (0 keeps every pile)
 *   wipe        0      radius in canvas pixels of the cursor's wiping brush (0 turns it off). Moving the
 *                      pointer (mouse, pen or a finger) over the host sweeps the piles away in a puff of
 *                      snow and nudges the falling flakes aside. It snows harder for a while, so the piles
 *                      grow back. The overlay still takes no clicks: the pointer is read from the page.
 *   zIndex      5      stacking order of the overlay canvas
 *
 * METHODS: refresh() re-measures the ledges, clear() removes all snow, destroy() removes the canvas.
 *
 * HOW THE PILES WORK (the height map)
 *   Every surface that can hold snow (the ground, and each ledge) keeps two arrays, one entry
 *   per canvas pixel column:
 *       y[i]  where the surface is in that column (the ground line, or the top edge of an element)
 *       h[i]  how many pixels of snow lie on it. This is the HEIGHT MAP.
 *   The top of the pile in column i is therefore  y[i] - h[i].
 *   A falling flake stops when its bottom edge reaches that line. It then:
 *     1. settles like sand: if the next column's pile top is 2 or more pixels lower, it slides
 *        over there, and repeats, so piles end up as soft slopes, not spikes;
 *     2. adds one pixel (h[i]++), unless the pile is at its cap, in which case it just melts;
 *     3. is removed, and a fresh flake appears above the top edge.
 *   Round elements (an avatar, a pill) get a curved y[] from their border-radius, so the snow
 *   sits on them like a cap and slides down their sides. A letter gets its y[] from its drawn
 *   outline: the letter is painted off-screen in the same font, and the highest inked pixel of each
 *   column is the surface (y[i] = -1 where the column has no ink). A ledge's own edges, and any
 *   gap in a letter, are open air: snow that slides past them keeps falling.
 */
(function (global) {
  'use strict';

  const DEFAULTS = {
    density: 1, minFlakes: 24, maxFlakes: 80,
    maxDepth: 6, ledgeDepth: 3,
    speed: 1, wind: 1, pixelScale: 3,
    colors: { flake: ['#ffffff', '#eaf4ff', '#cfe6ff'], snow: '#ffffff', shade: '#bfdaf5' },
    ground: true, ledges: [], glyphs: [], glyphDepth: null, prefill: 0, melt: 1, wipe: 0, zIndex: 5,
  };

  // Three fake depth layers. vy is canvas pixels per second, a is opacity.
  const LAYERS = [
    { size: 1, vy: [8, 12],  a: [.40, .55], wf: .35, share: .45 },   // far: tiny, slow, faint
    { size: 1, vy: [14, 20], a: [.65, .80], wf: .65, share: .35 },   // middle
    { size: 2, vy: [22, 30], a: [.90, 1],   wf: 1,   share: .20 },   // near: bigger, faster, brightest
  ];

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mulberry32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  class PixelSnow {
    /** Mount one overlay on every element matching `targets` (selector, element, NodeList or array). */
    static mount(targets, options) {
      const list = typeof targets === 'string' ? document.querySelectorAll(targets)
        : targets instanceof Element ? [targets] : targets;
      return Array.from(list, el => new PixelSnow(el, options));
    }

    constructor(host, options = {}) {
      host = typeof host === 'string' ? document.querySelector(host) : host;
      if (!host) throw new Error('PixelSnow: host element not found');
      this.host = host;
      const o = this.o = Object.assign({}, DEFAULTS, options);
      o.colors = Object.assign({}, DEFAULTS.colors, options.colors);

      this.flakes = []; this.surfaces = [];
      this.cw = 0; this.ch = 0; this.offY = 0;                    // canvas size in canvas pixels, and how far it overhangs the host
      this.t = 0; this.meltAcc = 0; this.last = 0; this.raf = 0;
      this.running = false; this.visible = true; this.destroyed = false;
      this.motion = matchMedia('(prefers-reduced-motion: reduce)');
      this.puffs = []; this.boost = 0; this.pt = null;              // wiping: flying snow bits, extra snowfall, last pointer spot

      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      const cv = this.canvas = document.createElement('canvas');
      cv.setAttribute('aria-hidden', 'true');
      // An overlay that never gets in the way: no clicks, no text selection, crisp pixels.
      cv.style.cssText = `position:absolute;left:0;bottom:0;z-index:${o.zIndex};pointer-events:none;user-select:none;` +
        'image-rendering:crisp-edges;image-rendering:pixelated';
      this.ctx = cv.getContext('2d');
      host.appendChild(cv);

      this._tick = this._tick.bind(this);
      this._sync = this._sync.bind(this);
      this._onMotion = () => { this.surfaces = []; this._fit(); this._build(); this._sync(); this._draw(); };
      this.ro = new ResizeObserver(() => this._resize());
      this.ro.observe(host);
      this.io = new IntersectionObserver(es => { this.visible = es[es.length - 1].isIntersecting; this._sync(); });
      this.io.observe(host);
      document.addEventListener('visibilitychange', this._sync);
      (this.motion.addEventListener ? this.motion.addEventListener.bind(this.motion, 'change') : this.motion.addListener.bind(this.motion))(this._onMotion);

      if (o.wipe > 0) {                                              // the pointer is read from the page, so the canvas can stay click-through
        this._onPointer = e => this._pointer(e);
        this._onLeave = () => { this.pt = null; };
        addEventListener('pointermove', this._onPointer, { passive: true });
        addEventListener('pointerdown', this._onPointer, { passive: true });
        document.documentElement.addEventListener('mouseleave', this._onLeave);
      }

      this._resize();
      this._sync();
    }

    /* ---------- public ---------- */
    refresh() { this._build(); this._draw(); }
    clear() { for (const s of this.surfaces) s.h.fill(0); this._draw(); }
    destroy() {
      this.destroyed = true; this._sync();
      this.ro.disconnect(); this.io.disconnect();
      document.removeEventListener('visibilitychange', this._sync);
      (this.motion.removeEventListener ? this.motion.removeEventListener.bind(this.motion, 'change') : this.motion.removeListener.bind(this.motion))(this._onMotion);
      if (this._onPointer) {
        removeEventListener('pointermove', this._onPointer); removeEventListener('pointerdown', this._onPointer);
        document.documentElement.removeEventListener('mouseleave', this._onLeave);
      }
      this.canvas.remove();
    }

    /* ---------- size, flakes, surfaces ---------- */
    _resize() {
      const W = this.host.clientWidth, H = this.host.clientHeight, sc = this.o.pixelScale;
      if (!W || !H) return;
      // The internal resolution is 1/pixelScale of the CSS size and is NOT multiplied by devicePixelRatio,
      // so every canvas pixel is a chunky square. Rounding up and anchoring the canvas to the bottom-left
      // keeps the ground line exactly on the bottom edge. The host's overflow:hidden trims the spare pixels.
      const cw = Math.ceil(W / sc), ch = Math.ceil(H / sc);
      if (cw !== this.cw || ch !== this.ch) {
        const oldCw = this.cw;
        this.canvas.width = cw; this.canvas.height = ch;
        this.canvas.style.width = cw * sc + 'px'; this.canvas.style.height = ch * sc + 'px';
        this.ctx.imageSmoothingEnabled = false;                      // resizing resets the context, so set it again
        this.cw = cw; this.ch = ch;
        if (oldCw) for (const f of this.flakes) f.x = f.x / oldCw * cw;
        this._fit();
      }
      this.offY = ch * sc - H;
      this._build();
      this._draw();
    }

    _fit() {                                                         // keep the number of flakes in step with the area
      const o = this.o;
      const n = this.motion.matches ? 0 : clamp(Math.round(this.cw * this.ch * o.density / 220), o.minFlakes, o.maxFlakes);
      while (this.flakes.length < n) this.flakes.push(this._flake(true));
      this.flakes.length = Math.min(this.flakes.length, n);
    }

    _flake(anywhere) {
      const o = this.o, r = Math.random(), cols = o.colors.flake;
      const L = r < LAYERS[0].share ? LAYERS[0] : r < LAYERS[0].share + LAYERS[1].share ? LAYERS[1] : LAYERS[2];
      const far = L === LAYERS[0], mid = L === LAYERS[1];
      // far flakes take the palest colours, near flakes the whitest
      const ci = far ? cols.length - 1 - Math.floor(Math.random() * Math.min(2, cols.length)) : mid ? Math.floor(Math.random() * Math.min(2, cols.length)) : 0;
      return {
        x: rand(0, this.cw), y: anywhere ? rand(0, this.ch) : -rand(2, 16),
        size: L.size, vy: rand(L.vy[0], L.vy[1]) * o.speed, a: rand(L.a[0], L.a[1]), c: cols[ci],
        ph: rand(0, 6.28), fr: rand(.4, 1.1), amp: rand(2, 5), wf: L.wf,   // sideways sine drift, random phase
        push: 0,                                                          // sideways speed from the cursor, fades out
      };
    }
    _respawn(f) { Object.assign(f, this._flake(false)); }

    /* Build the list of surfaces: the ground plus one per ledge. Existing snow is kept (resampled). */
    _build() {
      const o = this.o, sc = o.pixelScale, cw = this.cw, ch = this.ch;
      const old = new Map(this.surfaces.map(s => [s.key, s]));
      const next = [];
      const add = (key, x0, y, cap, drop) => {
        const s = { key, x0, n: y.length, y, h: new Uint8Array(y.length), cap, drop };
        const prev = old.get(key);
        if (prev) for (let i = 0; i < s.n; i++) s.h[i] = Math.min(cap, prev.h[Math.min(prev.n - 1, Math.floor(i * prev.n / s.n))]);
        else if (this.motion.matches) this._prefill(s, .75);          // reduced motion: a still pile
        else if (o.prefill > 0) this._prefill(s, o.prefill);
        for (let i = 0; i < s.n; i++) if (y[i] < 0) s.h[i] = 0;       // no surface here (a gap in a letter), so no snow
        next.push(s);
      };

      if (o.ground) add('ground', 0, new Array(cw).fill(ch), o.maxDepth, false);

      const hostRect = this.host.getBoundingClientRect();
      for (const el of this._els(o.ledges)) {
        const r = el.getBoundingClientRect();
        if (r.width < sc * 3 || r.height < 1) continue;               // hidden or too small to hold snow
        const x0 = Math.round((r.left - hostRect.left - this.host.clientLeft) / sc);
        const top = (r.top - hostRect.top - this.host.clientTop + this.offY) / sc;
        const n = Math.max(1, Math.round(r.width / sc));
        if (top < 1 || top > ch || x0 + n <= 0 || x0 >= cw) continue;
        // The top edge follows the element's rounded corners, so a circle gets a dome of snow.
        const cs = getComputedStyle(el), maxR = Math.min(r.width, r.height) / 2;
        const rad = v => Math.min(maxR, v.includes('%') ? parseFloat(v) / 100 * r.width : parseFloat(v) || 0);
        const rl = rad(cs.borderTopLeftRadius), rr = rad(cs.borderTopRightRadius);
        const y = new Array(n);
        for (let i = 0; i < n; i++) {
          const px = (i + .5) * sc;                                   // screen distance from the element's left edge
          let dy = 0;
          if (px < rl) dy = rl - Math.sqrt(Math.max(0, rl * rl - (rl - px) * (rl - px)));
          else if (px > r.width - rr) { const d = r.width - px; dy = rr - Math.sqrt(Math.max(0, rr * rr - (rr - d) * (rr - d))); }
          y[i] = Math.min(ch, Math.round(top + dy / sc));
        }
        add(el, x0, y, o.ledgeDepth, true);
      }
      for (const el of this._els(o.glyphs)) {                        // letters: the surface is the drawn outline
        const gl = this._glyphTop(el);
        if (gl) add(el, gl.x0, gl.y, o.glyphDepth == null ? o.ledgeDepth : o.glyphDepth, true);
      }
      this.surfaces = next;
    }

    _els(list) {
      const out = [];
      for (const l of list) {
        if (typeof l === 'string') this.host.querySelectorAll(l).forEach(e => out.push(e));
        else if (l instanceof Element) out.push(l);
      }
      return out;
    }

    /* Where an element sits inside the host in CSS pixels, ignoring any transform on it (so a letter that is
       still sliding in is measured where it will end up). */
    _layout(el) {
      let x = 0, y = 0, e = el;
      while (e && e !== this.host) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; }
      return e === this.host ? { left: x, top: y, width: el.offsetWidth, height: el.offsetHeight } : null;
    }

    /* The top outline of one letter. Paint it on a scratch canvas with the element's own font, then for each
       canvas-pixel column find the highest inked row. y[i] = -1 where the column has no ink at all. */
    _glyphTop(el) {
      const sc = this.o.pixelScale, cs = getComputedStyle(el), L = this._layout(el);
      let text = el.textContent;
      if (!L || !text.trim() || L.width < 2) return null;
      if (cs.textTransform === 'uppercase') text = text.toUpperCase();
      const pad = 4, w = Math.ceil(L.width) + 2 * pad, h = Math.ceil(L.height) + 2 * pad;
      const c = this._scratch || (this._scratch = document.createElement('canvas'));
      c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      g.textBaseline = 'alphabetic';
      const m = g.measureText(text), size = parseFloat(cs.fontSize);
      const asc = m.fontBoundingBoxAscent ?? size * .9, desc = m.fontBoundingBoxDescent ?? size * .25;
      // CSS puts the baseline half a leading below the top of the line box
      g.fillText(text, pad, pad + (L.height - (asc + desc)) / 2 + asc);
      const px = g.getImageData(0, 0, w, h).data;
      const x0 = Math.floor(L.left / sc), n = Math.ceil((L.left + L.width) / sc) - x0, y = new Array(n);
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, Math.floor((x0 + i) * sc - L.left + pad)), b = Math.min(w, Math.ceil((x0 + i + 1) * sc - L.left + pad));
        let top = -1;
        for (let r = 0; r < h && top < 0; r++) for (let q = a; q < b; q++) if (px[(r * w + q) * 4 + 3] > 100) { top = r; break; }
        y[i] = top < 0 ? -1 : Math.min(this.ch, Math.round((L.top + top - pad + this.offY) / sc));
      }
      return { x0, y };
    }

    /* A lumpy starting pile (fixed pattern, so it does not change on every resize). */
    _prefill(s, frac) {
      const rng = mulberry32(s.n * 7919 + s.cap), p1 = rng() * 6.28, p2 = rng() * 6.28, p3 = rng() * 6.28;
      for (let i = 0; i < s.n; i++) {
        const v = .5 + .25 * Math.sin(i * .21 + p1) + .15 * Math.sin(i * .57 + p2) + .1 * Math.sin(i * 1.3 + p3);
        let h = Math.round(s.cap * frac * (.4 + .6 * v));
        if (s.drop) h = Math.min(h, Math.floor(Math.min(i, s.n - 1 - i) / 2));   // taper towards a ledge's open edges
        s.h[i] = clamp(h, 0, s.cap);
      }
    }

    /* ---------- loop control ---------- */
    _sync() {                                                        // run only while visible, on screen and animated
      const want = !this.destroyed && this.visible && !document.hidden && !this.motion.matches;
      if (want && !this.running) { this.running = true; this.last = performance.now(); this.raf = requestAnimationFrame(this._tick); }
      else if (!want && this.running) { this.running = false; cancelAnimationFrame(this.raf); }
    }
    _tick(now) {
      if (!this.running) return;
      const dt = Math.min(.05, (now - this.last) / 1000); this.last = now; this.t += dt;
      this._step(dt); this._draw();
      this.raf = requestAnimationFrame(this._tick);
    }

    /* ---------- simulation ---------- */
    _step(dt) {
      const o = this.o, w = this.cw, h = this.ch;
      // one shared wind that changes slowly, in canvas pixels per second
      const wind = o.wind * (Math.sin(this.t * .11) * 5 + Math.sin(this.t * .037 + 2) * 4);
      const fall = 1 + this.boost * 1.5;                              // after a wipe it snows harder for a while
      this.boost = Math.max(0, this.boost - dt / 25);
      for (const f of this.flakes) {
        const prevBottom = f.y + f.size;
        f.y += f.vy * fall * dt;
        f.x += (Math.sin(this.t * f.fr + f.ph) * f.amp + wind * f.wf + f.push) * dt;
        f.push *= Math.max(0, 1 - 3 * dt);
        if (f.x < 0) f.x += w; else if (f.x >= w) f.x -= w;
        if (f.y + f.size > 0) this._collide(f, prevBottom, f.y + f.size);
        if (f.y > h) this._respawn(f);
      }
      for (let k = this.puffs.length - 1; k >= 0; k--) {              // bits of wiped snow fly up and fall back
        const p = this.puffs[k];
        p.life -= dt;
        if (p.life <= 0) { this.puffs.splice(k, 1); continue; }
        p.vy += 70 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      }
      // a few settled pixels melt or blow away at random, so the piles slowly change
      let cols = 0; for (const s of this.surfaces) cols += s.n;
      this.meltAcc += dt * o.melt * .6 * cols / 100;
      while (this.meltAcc >= 1) {
        this.meltAcc -= 1;
        let pick = Math.random() * cols;
        for (const s of this.surfaces) { if (pick < s.n) { const i = Math.floor(pick); if (s.h[i]) s.h[i]--; break; } pick -= s.n; }
      }
    }

    /* ---------- wiping with the cursor ---------- */
    _pointer(e) {
      if (e.type === 'pointerdown') this.pt = null;                  // a new press starts a new stroke
      if (e.pointerType === 'touch' && e.type === 'pointermove' && !this.pt) return;   // a finger only wipes once it is down
      const hr = this.host.getBoundingClientRect();
      if (e.clientX < hr.left || e.clientX > hr.right || e.clientY < hr.top || e.clientY > hr.bottom) { this.pt = null; return; }
      if (!this.visible || document.hidden || !this.cw) return;
      const cr = this.canvas.getBoundingClientRect(), sc = this.o.pixelScale;
      const now = { x: (e.clientX - cr.left) / sc, y: (e.clientY - cr.top) / sc };
      this._wipe(this.pt || now, now);
      this.pt = now;
    }

    /* Brush along the line a -> b. Every pile column the brush touches is cleared and throws up a few bits of
       snow; flakes inside the brush are pushed away from it. */
    _wipe(a, b) {
      const R = this.o.wipe, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (R * .5)));
      let removed = 0;
      for (let k = 1; k <= n; k++) {
        const px = a.x + (b.x - a.x) * k / n, py = a.y + (b.y - a.y) * k / n;
        for (const s of this.surfaces) {
          const i0 = Math.max(0, Math.floor(px - R - s.x0)), i1 = Math.min(s.n - 1, Math.ceil(px + R - s.x0));
          for (let i = i0; i <= i1; i++) {
            const hh = s.h[i];
            if (!hh || s.y[i] < 0) continue;
            const top = s.y[i] - hh, dx = s.x0 + i + .5 - px;
            const dy = py < top ? top - py : py > s.y[i] ? py - s.y[i] : 0;
            if (dx * dx + dy * dy > R * R) continue;
            s.h[i] = 0; removed += hh;
            if (this.running && this.puffs.length < 160) {
              for (let q = 0; q < hh; q++) if (Math.random() < .55) this.puffs.push({
                x: s.x0 + i, y: top + q, s: Math.random() < .3 ? 2 : 1, life: rand(.5, .95), max: .95,
                vx: (dx < 0 ? -1 : 1) * rand(4, 26) + (b.x - a.x) * 6, vy: -rand(12, 38),
              });
            }
          }
        }
        for (const f of this.flakes) {
          const dx = f.x - px, dy = f.y - py, d2 = dx * dx + dy * dy, r = R * 1.6;
          if (d2 < r * r) { const d = Math.sqrt(d2) || 1, k2 = 1 - d / r; f.push += (dx / d) * 45 * k2; f.y += (dy / d) * 2 * k2; }
        }
      }
      if (removed) this.boost = Math.min(1, this.boost + removed * .02);
      if (!this.running) this._draw();                                // reduced motion: no loop, so redraw the cleared piles now
    }

    /* Did the flake's bottom edge cross the top of a pile this frame? Take the highest pile it met. */
    _collide(f, prevBottom, bottom) {
      const col = Math.floor(f.x);
      let hit = null, hitI = 0, hitTop = Infinity;
      for (const s of this.surfaces) {
        const i = col - s.x0;
        if (i < 0 || i >= s.n) continue;
        if (s.y[i] < 0) continue;                                     // a gap in a letter
        const top = s.y[i] - s.h[i];                                  // the height map in action
        if (prevBottom <= top + 1 && bottom >= top && top < hitTop) { hit = s; hitI = i; hitTop = top; }
      }
      if (hit) this._land(f, hit, hitI);
    }

    _land(f, s, i) {
      // 1. settle like sand: slide towards a neighbour whose pile top is 2 or more pixels lower
      for (let k = 0; k < 8; k++) {
        const here = s.y[i] - s.h[i];
        const lower = j => (j < 0 || j >= s.n || s.y[j] < 0) ? s.drop : s.y[j] - s.h[j] >= here + 2;   // past a ledge's end, or over a gap, is open air
        const goL = lower(i - 1), goR = lower(i + 1);
        if (!goL && !goR) break;
        i += goL && goR ? (Math.random() < .5 ? -1 : 1) : goL ? -1 : 1;
        if (i < 0 || i >= s.n || s.y[i] < 0) { f.x = s.x0 + i + .5; f.y = here; return; }   // slid off the edge: keep falling
      }
      // 2. grow the pile by one pixel. If it is already at its cap, a full ledge lets most flakes slide off and
      //    keep falling (onto whatever is below, so a letter under a full label still gets snow); the ground
      //    and the rest melt away.
      if (s.h[i] < s.cap) s.h[i]++;
      else if (s.drop && Math.random() < .85) { f.y = s.y[i] - s.h[i] + 2; return; }
      // 3. the flake is used up: a new one appears above the top edge
      this._respawn(f);
    }

    /* ---------- drawing ---------- */
    _draw() {
      const g = this.ctx, c = this.o.colors;
      g.clearRect(0, 0, this.cw, this.ch);
      g.globalAlpha = 1;
      for (const s of this.surfaces) {                                // piles: 1px-wide columns from the surface up to the height
        for (let i = 0; i < s.n; i++) {
          const hh = s.h[i];
          if (!hh) continue;
          const x = s.x0 + i, top = s.y[i] - hh;
          g.fillStyle = c.snow; g.fillRect(x, top, 1, hh);
          if (hh >= 2) { g.fillStyle = c.shade; g.fillRect(x, top + 1, 1, 1); }   // a pale-blue pixel under the top row
        }
      }
      for (const f of this.flakes) {                                  // flakes: whole-pixel squares only
        g.globalAlpha = f.a; g.fillStyle = f.c;
        g.fillRect(Math.floor(f.x), Math.floor(f.y), f.size, f.size);
      }
      g.fillStyle = c.snow;
      for (const p of this.puffs) { g.globalAlpha = clamp(p.life / p.max, 0, 1); g.fillRect(Math.floor(p.x), Math.floor(p.y), p.s, p.s); }
      g.globalAlpha = 1;
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = PixelSnow;
  global.PixelSnow = PixelSnow;
})(typeof window !== 'undefined' ? window : this);
