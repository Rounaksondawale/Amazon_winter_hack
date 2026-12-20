/*!
 * PixelTerrain: a band of pixel-art snow hills with little props on them, drawn on canvases.
 * Vanilla JS, no dependencies. Goes well with PixelSnow, but works on its own.
 *
 * USAGE
 *   <div id="hills" style="height:220px"></div>      <!-- any block element with a height -->
 *   <script src="pixel-terrain.js"></script>
 *   <script>new PixelTerrain('#hills', { seed: 7 });</script>
 *
 * Two canvases fill the element: one for the hills and props, drawn once per resize, and one on top
 * for the little animations (steam, a blinking cursor, a sparkle), redrawn about 10 times a second.
 * Both have 1/pixelScale of the CSS size and are not multiplied by devicePixelRatio, so every canvas
 * pixel is a chunky hard-edged square (image-rendering: pixelated). The area above the hills stays
 * transparent, so whatever is behind the element (a sky gradient, say) shows through.
 *
 * OPTIONS (all optional)
 *   pixelScale  3      screen pixels per canvas pixel
 *   seed        7      changes the shape of the hills and where the streaks fall
 *   fps         10     animation frames per second (steam, cursor, sparkle)
 *   layers      [...]  hills, back to front. Each layer is
 *                        { base, waves: [[wavelength, amplitude], ...], fill, streak, shade }
 *                      base       where the crest sits on average, as a share of the height (0 = top)
 *                      waves      sine waves added up to make the crest. Wavelength in canvas pixels,
 *                                 amplitude as a share of the height
 *                      fill       colour of the hill
 *                      streak     colour of the short horizontal wind streaks drawn on the hill
 *                      shade      colour of the pixel on each step that slopes down to the right
 *   props       [...]  things standing on the hills, in order of importance. Each is
 *                        { sprite, at, layer }
 *                      sprite     'computer', 'cup', 'bowl', 'notebook' or 'badge'
 *                      at         where it stands, as a share of the width (0 = left edge)
 *                      layer      which hill it stands on (0 = the far one). Nearer hills are drawn
 *                                 over its feet.
 *                    A prop is left out when it would overlap one that is already placed or when
 *                    there is no room for it above its hill, so a narrow screen shows fewer of them.
 *                    props: [] gives plain hills.
 *
 * METHODS: redraw() draws again (it also happens by itself when the element is resized),
 *          destroy() removes the canvases.
 *
 * HOW IT IS DRAWN
 *   Each layer has a height map: one integer per canvas pixel column, the row where the hill starts
 *   in that column. Rounding to integers is what gives the crest its pixel stair steps. The layers
 *   are painted back to front, so a nearer hill covers the one behind it. The shapes are sums of
 *   sine waves measured in canvas pixels from the left edge, so they do not move when the width
 *   changes, and the same seed always gives the same hills.
 *   A prop is a small grid of letters, one letter per pixel, looked up in a palette. Before the
 *   hills are painted, the height map under each prop is levelled to a shelf, with a soft shoulder
 *   on each side, so it stands on flat snow. The prop is painted right after its own hill and
 *   before the next one.
 *   The animation canvas only holds the moving bits: wisps of steam rising from the cup and the
 *   halwa, a blinking cursor on the computer and a twinkle on the badge. It stops while the tab is
 *   hidden or the element is off screen, and shows one still frame for reduced motion.
 */
(function (global) {
  'use strict';

  const PALETTE = {
    O: '#1b2542',                                                     // outline
    W: '#ffffff', w: '#d7e6f6',                                       // snow and white, and its shade
    T: '#ead3a1', Y: '#f7e9c2', t: '#cdb07a', u: '#a98d58',           // beige computer
    K: '#111a2f', I: '#8fd8ff', R: '#e0523f',                         // screen, text, red light
    C: '#4b2a17', c: '#82522f',                                       // coffee
    H: '#e8512a', h: '#bf391b', m: '#f77c50',                         // halwa
    B: '#8b95a3', d: '#626c7a', e: '#c3ccd8',                         // steel bowl
    N: '#f8ebbd', A: '#9b6a44', P: '#6fae4f', Q: '#eba83a',           // cashew, almond, pistachio, raisin
    p: '#fff7df', g: '#c4b595', r: '#ea7b2b', n: '#f5d6a0',           // paper, lines, pencil, wood
    Z: '#33c46d', z: '#1c8a4b', L: '#a4f5b8',                         // green badge
  };

  // Props: one letter per pixel (see PALETTE), '.' is empty. steam / cursor / spark mark where the animations start.
  /* <sprites> */
  const SPRITES = {
    computer: {
      rows: [
        '........OOOOOOOOOOOOOO..........',
        '.....OOOWWWWWWWWWWWWWWOOO.......',
        '....OWWWWWWWWWWWWWWWWWWWWO......',
        '...OWWTTTTWWWTTTTWWTTTTTWWO.....',
        '...OTYwYYYYwYYYYYYwYYYTttTO.....',
        '...OTTuuuuuuuuuuuuuuuuTttTOOOO..',
        '...OTTuKKKKKKKKKKKKKKuTttTttttO.',
        '...OTTuKIIIIIIKKKKKKKuTttTttttO.',
        '...OTTuKKKKKKKKKKKKKKuTttTttttO.',
        '...OTTuKIIIIIIIIIIKKKuTttTttttO.',
        '...OTTuKKKKKKKKKKKKKKuTttTttttO.',
        '...OTTuKIIIIIKKKKKKKKuTttTttttO.',
        '...OTTuKKKKKKKKKKKKKKuTttTttttO.',
        '...OTTuKIIIIIIIIKKKKKuTttTttttO.',
        '...OTTuKKKKKKKKKKKKKKuTttTttttO.',
        '...OTTuKKKKKKKKKKKKKKuTttTttttO.',
        '...OTTuKKKKKKKKKKKKKKuTttTttttO.',
        '...OTTuuuuuuuuuuuuuuuuTttTOOOO..',
        '...OTTTTTTTTTTTTTTTTTTTttTO.....',
        '...OTTTTTTTTTTTTTTTTTTTTTTO.....',
        '..OYYYYYYYYYYYYYYYYYYYYYYYYO....',
        '..OTTTTTTTTTTTTTTTTTTTTTTTTO....',
        '..OTTTRTuTuTTOOOOOOOOOOTTTTO....',
        '..OTTTTTTTTTTTTTTTTTTTTTTTTO....',
        '..OttttttttttttttttttttttttO....',
        '...OOYYuYYuYYuYYuYYuYYuYYuYO....',
        '...OTTuTTuTTuTTuTTuTTuTTuTO.....',
        '..OYYuYYuYYuYYuYYuYYuYYuYO......',
        '.OTTuTTuTTuTTuTTuTTuTTuTO.......',
        '..OOOOOOOOOOOOOOOOOOOOOO........',
      ],
      cursor: [8, 15],
    },
    cup: {
      rows: [
        '...OOOOOOOOOO......',
        '..OCCCCCCcCCCO.....',
        '..OCCccCCCCCCO.....',
        '..OCCCCCCCCCCOOO...',
        '..OWWWWWWWWwwWWWO..',
        '..OWWWWWWWWwwOOWWO.',
        '..OWWWWWWWWwwO.OWO.',
        '..OWWWWWWWWwwOOWWO.',
        '..OWWWWWWWWwwWWWO..',
        '..OWWWWWWWWwwOOO...',
        '..OWwwwwwwwwwO.....',
        '..OOOOOOOOOOOOOOO..',
        '.OWWWWWWWWWWWWWWWO.',
        '..OwwwwwwwwwwwwwO..',
        '...OOOOOOOOOOOOO...',
      ],
      steam: [[6, 0], [9, 0]],
    },
    bowl: {
      rows: [
        '.........OOOOOOOOO........',
        '.......OOhHHHHHHHHOO......',
        '.....OOHHhmHHHHHHHHmOO....',
        '...OOhhhPhmAHHHHHHPPHHO...',
        '..OhhhhhPHAAHHmHHHmHHHO...',
        '..OhhhNhhhHHmQQHHNHHHHOO..',
        '..OhhNNhhHHHmQHNNHHHHHHHO.',
        '..OhhhHHhAAHNHHHHHHHAHHHO.',
        '.OOhhhhhhhHHHNHHHHHHHHHHO.',
        'OeeeeeeeeeeeeeeeeeeeeeeeeO',
        'OBBeeBBBBBBBBBBBBBBddddddO',
        '.OBBeeBBBBBBBBBBBBBdddddO.',
        '..OBBeeBBBBBBBBBBBdddddO..',
        '...OBBeeBBBBBBBBBBddddO...',
        '....OBBeBBBBBBBBBddddO....',
        '.....OBBeBBBBBBBBdddO.....',
        '......OOddddddddddOO......',
        '......OddddddddddddO......',
        '.......OOOOOOOOOOOO.......',
      ],
      steam: [[8, 0], [15, 0]],
    },
    notebook: {
      rows: [
        '..........................',
        '...OOOOOOOOOOOOOOOOOOOO...',
        '.OOppppppppppppppppppppO..',
        'OOOOgpppppppppppppppppRO..',
        '.OOpppggpggggpggggpgrRgO..',
        'OOOOgppppppppppppprrrRgO..',
        '.OOppppggggpggggprrrppgO..',
        'OOOOgpppppppppprrrppppgO..',
        '.OOpppgggpgggrrrrggpppgO..',
        'OOOOgppppppprrrpppppppgO..',
        '.OOpppgpggrrrggggpggppgO..',
        'OOOOgpppnrrrppppppppppgO..',
        '.OOggggOnngggggggggggggO..',
        '...OOOOOOOOOOOOOOOOOOOO...',
        '..........................',
      ],
    },
    badge: {
      rows: [
        '...................',
        '.......OOOOO.......',
        '.....OOLLLLLOO.....',
        '....OLLLLLLLZZO....',
        '...OLLLZZZZZZZZO...',
        '..OLLZZWZZZZZZZzO..',
        '..OLLZZWWZZZZZZzO..',
        '.OLLZZZWWWZZZZZzzO.',
        '.OLLZZZWWWWZZZZzzO.',
        '.OLLZZZWWWWWZZZZzO.',
        '.OLLZZZWWWWzzZZzzO.',
        '.OLLZZZWWWzzZZZzzO.',
        '..OZZZZWWzzZZZZzO..',
        '..OZZZZWzzZZZZzzO..',
        '...OZZZZzZZZZzzO...',
        '....OzzzzZzzzzO....',
        '.....OOzzzzzOO.....',
        '.......OOOOO.......',
        '...................',
      ],
      spark: [5, 5],
    },
  };
  /* </sprites> */

  const DEFAULTS = {
    pixelScale: 3, seed: 7, fps: 10,
    layers: [
      { base: .36, waves: [[170, .10], [57, .04]],   fill: '#d9eafb', streak: '#c7def6', shade: '#bdd8f3' },   // far
      { base: .57, waves: [[120, .10], [41, .035]],  fill: '#e9f4ff', streak: '#d3e6f9', shade: '#c9def6' },   // middle
      { base: .79, waves: [[210, .10], [67, .035]],  fill: '#ffffff', streak: '#dce9fa', shade: '#cfe3f7' },   // near
    ],
    props: [
      { sprite: 'computer', at: .57, layer: 1 },
      { sprite: 'bowl',     at: .10, layer: 2 },
      { sprite: 'cup',      at: .31, layer: 1 },
      { sprite: 'badge',    at: .92, layer: 0 },
      { sprite: 'notebook', at: .77, layer: 2 },
    ],
  };

  const mulberry32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const CANVAS_CSS = 'position:absolute;left:0;bottom:0;pointer-events:none;user-select:none;image-rendering:crisp-edges;image-rendering:pixelated';

  class PixelTerrain {
    constructor(host, options = {}) {
      host = typeof host === 'string' ? document.querySelector(host) : host;
      if (!host) throw new Error('PixelTerrain: host element not found');
      this.host = host;
      this.o = Object.assign({}, DEFAULTS, options);
      this.fx = { steam: [], cursor: [], spark: [] };                   // moving bits, in canvas pixels
      this.t = 0; this.acc = 0; this.last = 0; this.raf = 0; this.running = false; this.visible = true;
      this.cw = 0; this.ch = 0;
      this.motion = matchMedia('(prefers-reduced-motion: reduce)');

      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      const make = () => { const c = document.createElement('canvas'); c.setAttribute('aria-hidden', 'true'); c.style.cssText = CANVAS_CSS; host.appendChild(c); return c; };
      this.canvas = make(); this.fxCanvas = make();
      this.ctx = this.canvas.getContext('2d'); this.fxCtx = this.fxCanvas.getContext('2d');

      this._tick = this._tick.bind(this);
      this._sync = this._sync.bind(this);
      this._onMotion = () => { this._sync(); this._drawFx(.4); };
      this.ro = new ResizeObserver(() => this.redraw());
      this.ro.observe(host);
      this.io = new IntersectionObserver(es => { this.visible = es[es.length - 1].isIntersecting; this._sync(); });
      this.io.observe(host);
      document.addEventListener('visibilitychange', this._sync);
      (this.motion.addEventListener ? this.motion.addEventListener.bind(this.motion, 'change') : this.motion.addListener.bind(this.motion))(this._onMotion);
      this.redraw();
    }

    destroy() {
      this.running = false; cancelAnimationFrame(this.raf);
      this.ro.disconnect(); this.io.disconnect();
      document.removeEventListener('visibilitychange', this._sync);
      (this.motion.removeEventListener ? this.motion.removeEventListener.bind(this.motion, 'change') : this.motion.removeListener.bind(this.motion))(this._onMotion);
      this.canvas.remove(); this.fxCanvas.remove();
    }

    redraw() {
      const o = this.o, sc = o.pixelScale, W = this.host.clientWidth, H = this.host.clientHeight;
      if (!W || !H) return;
      const cw = this.cw = Math.ceil(W / sc), ch = this.ch = Math.ceil(H / sc), g = this.ctx;
      for (const c of [this.canvas, this.fxCanvas]) { c.width = cw; c.height = ch; c.style.width = cw * sc + 'px'; c.style.height = ch * sc + 'px'; }
      g.imageSmoothingEnabled = false;

      // 1. the height maps: the first filled row of each layer, in every column
      const rnds = o.layers.map((_, li) => mulberry32(o.seed * 101 + li * 7919));
      const maps = o.layers.map((L, li) => {
        const phases = L.waves.map(() => rnds[li]() * Math.PI * 2), y = new Int16Array(cw);
        for (let i = 0; i < cw; i++) {
          let v = L.base;
          L.waves.forEach(([wl, amp], k) => { v += amp * Math.sin(i / wl * Math.PI * 2 + phases[k]); });
          y[i] = Math.max(1, Math.min(ch - 2, Math.round(v * ch)));
        }
        return y;
      });

      // 2. place the props, and level the ground under each one into a shelf
      const placed = [];
      this.fx = { steam: [], cursor: [], spark: [] };
      for (const p of o.props) {
        const spr = SPRITES[p.sprite], y = maps[p.layer];
        if (!spr || !y) continue;
        const w = spr.rows[0].length, h = spr.rows.length, x0 = Math.round(p.at * cw - w / 2);
        if (x0 < 6 || x0 + w > cw - 6) continue;                                      // not on the screen
        if (placed.some(q => x0 < q.x0 + q.w + 4 && x0 + w > q.x0 - 4)) continue;     // too close to another prop
        let sum = 0; for (let i = x0; i < x0 + w; i++) sum += y[i];
        const base = Math.round(sum / w);                                             // the ground line under it
        if (base - h < 1) continue;                                                   // no room above this hill
        for (let i = x0; i < x0 + w; i++) y[i] = base;
        for (let k = 1; k <= 5; k++) for (const i of [x0 - k, x0 + w - 1 + k]) if (i >= 0 && i < cw) y[i] = Math.round(y[i] + (base - y[i]) * (1 - k / 6));
        const top = base + 2 - h;                                                     // the sprite's last row sinks into the snow
        placed.push({ spr, p, x0, top, w, h, base });
        for (const [ax, ay] of spr.steam || []) this.fx.steam.push({ x: x0 + ax, y: top + ay, ph: this.fx.steam.length * 1.7 });
        if (spr.cursor) this.fx.cursor.push({ x: x0 + spr.cursor[0], y: top + spr.cursor[1] });
        if (spr.spark) this.fx.spark.push({ x: x0 + spr.spark[0], y: top + spr.spark[1], ph: this.fx.spark.length * .9 });
      }

      // 3. paint back to front: a hill, its streaks and shading, then the props standing on it
      o.layers.forEach((L, li) => {
        const y = maps[li], rnd = rnds[li];
        g.fillStyle = L.fill;
        for (let i = 0; i < cw; i++) g.fillRect(i, y[i], 1, ch - y[i]);

        g.fillStyle = L.streak;                                       // short horizontal streaks a few pixels below the crest
        const n = Math.round(cw / 14);
        for (let s = 0; s < n; s++) {
          const x0 = Math.floor(rnd() * cw), len = 5 + Math.floor(rnd() * 20), drop = 3 + Math.floor(rnd() * 8);
          for (let i = x0; i < Math.min(cw, x0 + len); i++) {
            const yy = y[x0] + drop;
            if (yy < ch && yy >= y[i] + 2) g.fillRect(i, yy, 1, 1);   // only where the hill really is
          }
        }

        g.fillStyle = L.shade;                                        // a shaded pixel on every step down to the right
        for (let i = 1; i < cw; i++) if (y[i] > y[i - 1]) g.fillRect(i, y[i], 1, 1);

        for (const q of placed) if (q.p.layer === li) {
          this._sprite(g, q.spr, q.x0, q.top);
          g.fillStyle = L.fill;                                       // a little drift in front, so the feet are buried
          for (let i = q.x0 - 1; i <= q.x0 + q.w; i++) {
            const top = q.base + 1 - (((i * 7 + q.x0) % 5 === 0) ? 1 : 0);
            g.fillRect(i, top, 1, ch - top);
          }
        }
      });

      this._sync();
      this._drawFx(this.t || .4);
    }

    /* One sprite: a grid of letters, one letter per pixel. Neighbours with the same letter share one fillRect. */
    _sprite(g, spr, x0, y0) {
      spr.rows.forEach((row, r) => {
        for (let c = 0; c < row.length;) {
          const ch = row[c]; let e = c; while (e < row.length && row[e] === ch) e++;
          if (ch !== '.') { g.fillStyle = PALETTE[ch]; g.fillRect(x0 + c, y0 + r, e - c, 1); }
          c = e;
        }
      });
    }

    /* ---------- the little animations ---------- */
    _sync() {
      const want = this.visible && !document.hidden && !this.motion.matches && this.cw > 0 &&
        (this.fx.steam.length + this.fx.cursor.length + this.fx.spark.length) > 0;
      if (want && !this.running) { this.running = true; this.last = performance.now(); this.raf = requestAnimationFrame(this._tick); }
      else if (!want && this.running) { this.running = false; cancelAnimationFrame(this.raf); }
    }
    _tick(now) {
      if (!this.running) return;
      this.raf = requestAnimationFrame(this._tick);
      const dt = Math.min(.25, (now - this.last) / 1000); this.last = now;
      this.t += dt; this.acc += dt;
      if (this.acc < 1 / this.o.fps) return;                          // a retro frame rate: about 10 a second
      this.acc = 0;
      this._drawFx(this.t);
    }
    _drawFx(t) {
      const g = this.fxCtx, f = this.fx;
      if (!this.cw) return;
      g.clearRect(0, 0, this.cw, this.ch);
      // steam: two wisps per cup. A column of pixels that sways, fades with height, and has gaps that slide upwards.
      for (const s of f.steam) {
        for (let k = 1; k <= 10; k++) {
          if ((k + Math.floor(t * 5 + s.ph)) % 4 === 0) continue;
          const x = s.x + Math.round(Math.sin(k * .8 - t * 2.4 + s.ph) * 1.5);
          g.globalAlpha = Math.max(.15, 1 - k / 11);
          g.fillStyle = '#ffffff';
          g.fillRect(x, s.y - k, k < 7 ? 2 : 1, 1);
        }
      }
      g.globalAlpha = 1;
      // the cursor on the computer blinks every half second
      g.fillStyle = PALETTE.I;
      for (const c of f.cursor) if (Math.floor(t * 2) % 2 === 0) g.fillRect(c.x, c.y, 2, 1);
      // a twinkle on the badge: a plus-shaped sparkle for a moment every few seconds
      g.fillStyle = '#ffffff';
      for (const s of f.spark) {
        const u = ((t / 2.6 + s.ph) % 1 + 1) % 1;
        if (u < .1) { g.fillRect(s.x, s.y, 1, 1); g.fillRect(s.x - 1, s.y, 3, 1); g.fillRect(s.x, s.y - 1, 1, 3); }
        else if (u < .2) g.fillRect(s.x, s.y, 1, 1);
      }
    }
  }

  global.PixelTerrain = PixelTerrain;
  if (typeof module !== 'undefined' && module.exports) module.exports = PixelTerrain;
})(typeof window !== 'undefined' ? window : globalThis);
