/*!
 * PixelRide: an animated pixel-art mountain road with a rider on a classic motorcycle, painted behind an element.
 * Everything is drawn from code (no image files). Needs pixel-scene.js first (see it for the host requirements and
 * the --px and --at variables).
 *
 *   new PixelRide('#card');        // or PixelRide.mount('.person.ride')
 *
 *
 * The mountains, hills, pines, guardrail and road scroll at different speeds, the wheels turn, the bike bobs on its
 * suspension and puffs exhaust. Hovering the host speeds the ride up; a click or tap makes the bike hop.
 */
(function (global) {
  'use strict';

  const { mod, rect, disc, line, poly, sprite } = global.PixelScene.kit;

  const W = 92, H = 68;                               // size of the bike sprite in art pixels
  const REAR = 20, FRONT = 70, AXLE = 52, R = 13;     // wheel centres and tyre radius inside the sprite
  const PHASES = 4;                                   // wheel animation frames (the spokes repeat every 60 degrees)
  const P = 320;                                      // the scenery repeats after this many art pixels
  const TAU = Math.PI * 2;

  const C = {
    sky: ['#9fc0d6', '#b4cdd9', '#cbdad9', '#e2e2d0', '#f2e6c6'], cloud: '#f7efd8', cloudShade: '#e6dcc4',
    far: '#93abc0', farShade: '#7d96ae', snow: '#f3f5f4', snowShade: '#cfdbe4',
    mid: '#66849a', midShade: '#556f86',
    hill: '#7d9668', hillShade: '#6b855a', wood: '#557252', pine: '#33513c', pineLight: '#47684a',
    rock: '#a68f74', rockShade: '#836f5b', rockLight: '#c0aa8d',
    grass: '#8a9450', grassDark: '#6d7a3e',
    rail: '#b49a7a', railShade: '#7e6248', post: '#6a5038',
    road: '#6f7076', roadDark: '#5c5d64', roadLight: '#85868b', yellow: '#dca932', white: '#ebe6d8',
  };

  /* ---------- the bike and rider, facing right ---------- */
  function paintWheels(g, phase) {
    for (const x of [REAR, FRONT]) {
      disc(g, x, AXLE, R, '#26272d', R - 3.5);                          // tyre
      disc(g, x, AXLE, R - 3.5, '#b9c0c8', R - 5);                      // rim
      disc(g, x, AXLE, R - 5, '#3a3c44');
      for (let k = 0; k < 6; k++) {
        const a = k * TAU / 6 + phase / PHASES * TAU / 6;
        line(g, x, AXLE, x + Math.cos(a) * (R - 5), AXLE + Math.sin(a) * (R - 5), 1, '#d5dbe1');
      }
      disc(g, x, AXLE, 2.6, '#8d949d');
      disc(g, x, AXLE, 1.1, '#e8ecef');
    }
  }

  function paintBody(g) {
    const fender = (x, from, to) => {
      for (let a = from; a < to; a += 6) line(g, x + Math.cos(a * TAU / 360) * 15.5, AXLE + Math.sin(a * TAU / 360) * 15.5,
        x + Math.cos((a + 6) * TAU / 360) * 15.5, AXLE + Math.sin((a + 6) * TAU / 360) * 15.5, 3, '#30333b');
    };
    fender(REAR, 205, 312); fender(FRONT, 220, 318);
    line(g, REAR, AXLE, 34, 40, 2, '#8d949d');                           // shock absorber
    line(g, REAR, AXLE, 42, 52, 3, '#2a2c33');                           // swing arm
    line(g, 42, 52, 34, 40, 2, '#2a2c33'); line(g, 40, 39, 62, 34, 3, '#2a2c33'); line(g, 61, 34, 55, 54, 3, '#2a2c33');

    // engine
    poly(g, [[37, 42], [53, 41], [56, 53], [50, 58], [38, 57]], '#70767f');
    for (let y = 43; y < 50; y += 2) rect(g, 44, y, 10, 1, '#c3c9d0');
    disc(g, 43, 52, 5.5, '#aab1ba'); disc(g, 43, 52, 2.5, '#e4e8ec');

    // exhaust
    line(g, 54, 46, 57, 57, 3, '#b9c0c8'); line(g, 57, 57, 26, 59, 3, '#b9c0c8');
    line(g, 26, 59, 9, 58, 3.5, '#c8ced5'); line(g, 24, 58, 11, 57, 1, '#f1f4f6');

    // fork, headlight, handlebar, mirror
    line(g, FRONT, AXLE, 62, 27, 3, '#c3c9d0'); line(g, 66, 40, 62, 28, 4, '#2a2c33');
    disc(g, 68, 31, 4.5, '#2f323a'); disc(g, 70, 31, 2.6, '#ffe9a3'); rect(g, 70, 30, 1, 1, '#fffdf0');
    line(g, 63, 27, 57, 24, 2, '#3a3c44'); line(g, 62, 26, 65, 19, 1, '#c3c9d0'); disc(g, 65.5, 18, 2.2, '#dfe5ea');
    rect(g, 65, 36, 2, 3, '#e8902c');

    // tank and seat
    poly(g, [[40, 34], [48, 30], [59, 31], [63, 37], [54, 42], [41, 40]], '#2b2e36');
    line(g, 47, 32, 58, 33, 1, '#6d7480'); rect(g, 49, 35, 8, 2, '#c3c9d0');
    poly(g, [[20, 37], [41, 35], [44, 40], [22, 42]], '#4a382c'); line(g, 22, 37, 40, 36, 1, '#7a5e48');
    rect(g, 8, 39, 5, 3, '#d8452e'); line(g, 12, 40, 22, 39, 2, '#2a2c33');

    // saddle bag, high enough to leave the rear wheel visible
    poly(g, [[14, 39], [29, 38], [30, 47], [15, 48]], '#6e4c31');
    poly(g, [[14, 39], [29, 38], [29, 42], [14, 43]], '#83603f');
    line(g, 15, 43, 29, 42, 1, '#3f2a1b');
    for (const x of [18, 25]) { rect(g, x, 41, 2, 6, '#3f2a1b'); rect(g, x, 43, 2, 2, '#d7b56a'); }

    // rider: leg, torso, arm, helmet
    line(g, 34, 35, 51, 37, 7, '#3f5f80'); line(g, 51, 37, 47, 51, 6, '#3f5f80'); line(g, 36, 33, 49, 34, 1, '#6287aa');
    line(g, 47, 50, 46, 53, 6, '#74491f'); line(g, 46, 54, 54, 55, 3, '#74491f'); line(g, 46, 52, 49, 52, 1, '#a5713a');
    poly(g, [[28, 35], [31, 24], [38, 15], [48, 15], [49, 21], [43, 28], [40, 36]], '#41362f');
    line(g, 33, 24, 39, 17, 1, '#6a594c'); line(g, 30, 34, 39, 34, 2, '#2b231f');
    line(g, 44, 19, 50, 27, 6, '#4d4038'); line(g, 50, 27, 58, 25, 4, '#4d4038'); line(g, 45, 18, 50, 25, 1, '#77655a');
    disc(g, 58.5, 25, 2.4, '#1f2026');
    disc(g, 46, 9, 8.5, '#252831');
    poly(g, [[48, 5], [54, 7], [55, 12], [49, 13]], '#6f8ba0'); line(g, 49, 7, 53, 8, 1, '#c5dae8');
    line(g, 41, 5, 45, 2, 1, '#777f8e'); rect(g, 46, 16, 7, 2, '#1c1e25');
  }

  /* ---------- the scenery ---------- */
  // a ridge through [x, height] peaks and valleys that repeats every P pixels
  const ridge = pts => x => {
    x = mod(x, P);
    let i = 0; while (i < pts.length - 2 && x >= pts[i + 1][0]) i++;
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    return ay + (by - ay) * (x - ax) / (bx - ax);
  };
  const FAR = ridge([[0, 46], [34, 84], [62, 58], [96, 96], [142, 50], [178, 78], [206, 60], [248, 90], [292, 52], [320, 46]]);
  const MID = ridge([[0, 50], [46, 38], [88, 62], [128, 40], [168, 56], [224, 34], [266, 66], [320, 50]]);
  const hill = x => 40 + 6 * Math.sin(x / P * TAU * 3) + 3 * Math.sin(x / P * TAU * 7 + 2);

  class PixelRide extends global.PixelScene {
    constructor(host) {
      super(host);
      this.body = sprite(W, H, paintBody);
      this.wheels = Array.from({ length: PHASES }, (_, i) => sprite(W, H, g => paintWheels(g, i)));
      this.dist = 0; this.roll = 0; this.hop = 0; this.puffs = []; this.puffIn = 0;
      this.start();
    }

    tap() { if (!this.hop) this.hop = .001; }

    step(dt) {
      this.dist += 55 * this.speed * dt;                       // art pixels of road passed
      this.roll += 14 * this.speed * dt;                       // wheel frames passed
      if (this.hop) { this.hop += dt * 1.7; if (this.hop >= 1) this.hop = 0; }
      this.puffIn -= dt * this.speed;
      if (this.puffIn <= 0) { this.puffIn = .22; this.puffs.push({ x: 7, y: 55, life: 1 }); }
      for (let i = this.puffs.length - 1; i >= 0; i--) {
        const p = this.puffs[i];
        p.life -= dt * 1.6; p.x -= 24 * this.speed * dt; p.y -= 6 * dt;
        if (p.life <= 0) this.puffs.splice(i, 1);
      }
    }

    draw() {
      if (!this.cw) return;
      const g = this.ctx, w = this.cw, h = this.ch, d = this.dist;
      const road = h - 24;                                      // top edge of the road

      // sky in flat bands, then clouds
      const sky = road - 40;
      for (let i = 0; i < C.sky.length; i++) {
        const y = i === 0 ? 0 : Math.max(0, sky - (C.sky.length - i) * 14);
        rect(g, 0, y, w, h - y, C.sky[i]);
      }
      for (let i = 0; i < 5; i++) {
        const x = mod(i * 97 + 30 - d * .03, w + 60) - 40, y = road - 96 + (i * 17) % 26;
        rect(g, x, y, 26, 4, C.cloud); rect(g, x + 6, y - 3, 13, 3, C.cloud); rect(g, x + 4, y + 4, 28, 2, C.cloudShade);
      }

      // two mountain ranges with snow caps, then green hills
      const range = (f, speed, color, shade, snowLine) => {
        for (let x = 0; x < w; x++) {
          const u = x + d * speed, height = Math.round(f(u)), top = road - height, falling = f(u + 1) < f(u);
          rect(g, x, top, 1, height, falling ? shade : color);
          if (height > snowLine) rect(g, x, top, 1, Math.max(1, Math.round((height - snowLine) * .6 + 2 * Math.sin(u * .9) + 2 * Math.sin(u * .37))), falling ? C.snowShade : C.snow);
        }
      };
      range(FAR, .05, C.far, C.farShade, 62);
      range(MID, .1, C.mid, C.midShade, 54);
      for (let x = 0; x < w; x++) {
        const u = x + d * .2, top = road - Math.round(hill(u));
        rect(g, x, top, 1, road - top, hill(u + 1) < hill(u) ? C.hillShade : C.hill);
        rect(g, x, road - 22 - Math.round(3 * Math.sin(u / P * TAU * 11)), 1, 22, C.wood);
      }

      // rocky outcrops and pines
      const rock = x => {
        poly(g, [[x, road], [x + 5, road - 22], [x + 12, road - 28], [x + 22, road - 24], [x + 30, road - 12], [x + 36, road]], C.rock);
        poly(g, [[x + 18, road - 25], [x + 30, road - 12], [x + 36, road], [x + 22, road]], C.rockShade);
        line(g, x + 7, road - 20, x + 12, road - 26, 2, C.rockLight); line(g, x + 14, road - 18, x + 11, road - 6, 1, C.rockShade);
        rect(g, x + 8, road - 30, 14, 3, C.grass);
      };
      for (const at of [46, 214]) for (let x = mod(at - d * .32, P) - 40; x < w; x += P) rock(Math.round(x));
      const pine = (x, base, size) => {
        rect(g, x, base - 3, 1, 3, C.post);
        for (let i = 0; i < size; i++) {
          const half = Math.floor((i % 5) * .7 + i * .22);
          rect(g, x - half, base - size - 2 + i, half * 2 + 1, 1, C.pine);
          if (half) rect(g, x - half, base - size - 2 + i, half, 1, C.pineLight);
        }
      };
      for (const [at, size] of [[8, 19], [17, 14], [28, 23], [96, 16], [105, 25], [116, 13], [172, 21], [184, 15], [258, 24], [268, 17], [301, 14]])
        for (let x = mod(at - d * .4, P) - 10; x < w + 10; x += P) pine(Math.round(x), road - 4, size);

      // verge, guardrail, road
      rect(g, 0, road - 5, w, 5, C.grass);
      for (let x = -mod(Math.floor(d), 7); x < w; x += 7) rect(g, x, road - 6, 2, 2, C.grassDark);
      for (let x = -mod(Math.floor(d * .8), 30); x < w; x += 30) rect(g, x, road - 13, 3, 13, C.post);
      rect(g, 0, road - 12, w, 3, C.rail); rect(g, 0, road - 9, w, 1, C.railShade); rect(g, 0, road - 6, w, 2, C.railShade);
      rect(g, 0, road, w, h - road, C.road);
      rect(g, 0, road, w, 1, C.white); rect(g, 0, road + 1, w, 1, C.roadDark);
      rect(g, 0, road + 9, w, 1, C.yellow); rect(g, 0, road + 11, w, 1, C.yellow);
      for (let x = -mod(Math.floor(d), 40); x < w; x += 40) rect(g, x, h - 4, 18, 2, C.white);
      for (let i = 0; i < w / 6; i++) rect(g, mod(i * 53 - d, w), road + 3 + (i * 29) % 20, 2, 1, i % 2 ? C.roadDark : C.roadLight);

      // the bike: shadow, exhaust, wheels, body
      const x = Math.round(Math.max(2, Math.min(w - W - 2, w * this.at - W / 2)));
      const lift = Math.round(Math.sin(Math.PI * this.hop) * 16);
      const y = road + 16 - (AXLE + R) - lift;                  // the tyres touch the road between the lines
      const bob = !this.motion.matches && Math.sin(this.t * 11) > .4 ? 1 : 0;
      g.globalAlpha = .28; rect(g, x + 8 + lift / 2, road + 16, Math.max(10, 74 - lift), 2, '#15161b'); g.globalAlpha = 1;
      for (const p of this.puffs) {
        g.globalAlpha = Math.max(0, p.life) * .8;
        const s = 2 + Math.round((1 - p.life) * 3);
        rect(g, x + p.x - s / 2, y + p.y - s / 2, s, s, '#dcd8cf');
      }
      g.globalAlpha = 1;
      g.drawImage(this.wheels[Math.floor(this.roll) % PHASES], x, y);
      g.drawImage(this.body, x, y + bob);

      // headlight beam, and speed lines when riding fast
      g.globalAlpha = .28;
      poly(g, [[x + 74, y + 29 + bob], [x + 92, y + 27], [x + 92, y + 40], [x + 74, y + 33 + bob]], '#ffefb0');
      if (this.speed > 1.3) {
        g.globalAlpha = Math.min(.9, this.speed - 1.3);
        for (let i = 0; i < 6; i++) rect(g, x - 8 - mod(i * 19 + d * 2, 46), y + 14 + i * 8, 10, 1, '#fdfaf0');
      }
      g.globalAlpha = 1;
    }
  }

  global.PixelRide = PixelRide;
})(window);
