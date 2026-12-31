/*!
 * PixelKitchen: an animated pixel-art kitchen painted behind an element. A cook in headphones chops vegetables next to
 * a laptop, with a pan on the stove, shelves of jars and a window onto snowy mountains. All drawn from code.
 * Needs pixel-scene.js first (see it for the host requirements and the --px and --at variables).
 *
 *   new PixelKitchen('#card');     // or PixelKitchen.mount('.person.kitchen')
 *
 * The knife chops, the head nods, code types itself on the laptop, the pan and kettle steam, notes float from the
 * headphones, the little robot arm sways and a cloud drifts past the window. Hovering speeds the cooking up;
 * a click or tap tosses the pan.
 */
(function (global) {
  'use strict';

  const { mod, rect, disc, line, poly, sprite } = global.PixelScene.kit;
  const WIDTH = 152;                                  // width of the arranged part of the kitchen, in art pixels
  const EDGE = '#2a1b14';
  const C = {
    wall: '#e9d9b8', wallShade: '#dfccA6', tile: '#f1ead9', grout: '#d3c6ab',
    wood: '#9a6236', woodLight: '#bd8450', woodDark: '#6d4022', woodDeep: '#4c2b18',
    led: '#7fe3f0', steel: '#b9c2c9', steelDark: '#7b858f', black: '#23242b',
    skin: '#e8b08a', skinShade: '#c98d6b', shirt: '#24252c', shirtLight: '#4a4d59', hair: '#4a2e1c', hairLight: '#73492c',
  };

  /* ---------- the cook, facing right (the arms are drawn every frame) ---------- */
  const paintBody = g => {
    poly(g, [[14, 66], [33, 66], [35, 100], [25, 100], [23, 80], [21, 100], [11, 100]], '#3f5d83');      // jeans
    line(g, 16, 70, 15, 96, 2, '#557aa6'); rect(g, 14, 65, 20, 3, '#2b2320'); rect(g, 30, 65, 2, 3, '#d7b56a');
    poly(g, [[12, 35], [17, 30], [30, 30], [34, 36], [35, 49], [32, 65], [15, 65], [11, 48]], C.shirt);    // T-shirt
    line(g, 15, 40, 16, 62, 2, '#3b3d47'); line(g, 27, 46, 30, 62, 1, '#3b3d47');
    rect(g, 20, 24, 8, 8, C.skinShade); rect(g, 23, 24, 5, 7, C.skin);                                     // neck
    disc(g, 17, 36, 5.5, C.shirt); line(g, 19, 30, 29, 30, 1, C.shirtLight);                               // shoulder and collar
  };
  const paintHead = g => {
    disc(g, 15, 16, 8.5, C.skin); rect(g, 17, 20, 6, 4, C.skin); rect(g, 23, 17, 2, 3, C.skin);            // face and nose
    rect(g, 19, 22, 3, 1, '#9c5a48');
    poly(g, [[6, 17], [6, 10], [11, 5], [20, 4], [26, 9], [24, 13], [19, 10], [13, 12], [11, 21], [8, 22]], C.hair);
    line(g, 11, 8, 20, 6, 1, C.hairLight); line(g, 9, 12, 13, 9, 1, C.hairLight);
    rect(g, 17, 14, 8, 4, '#15161b'); rect(g, 19, 15, 2, 1, '#9fd4e8'); rect(g, 12, 14, 5, 1, '#15161b');   // sunglasses
    line(g, 10, 13, 11, 5, 2, '#4a4e59'); line(g, 11, 5, 17, 3, 2, '#4a4e59');                             // headphones
    disc(g, 11.5, 17, 4.6, '#3a3d48'); disc(g, 11.5, 17, 2.4, '#5b606d'); rect(g, 11, 16, 1, 2, C.led);
  };

  /* ---------- the mountains seen through the window ---------- */
  const PEAKS = [[0, 16], [10, 30], [17, 22], [31, 40], [44, 20], [52, 27], [62, 18]];
  const peak = x => {
    let i = 0; while (i < PEAKS.length - 2 && x >= PEAKS[i + 1][0]) i++;
    const [ax, ay] = PEAKS[i], [bx, by] = PEAKS[i + 1];
    return ay + (by - ay) * (x - ax) / (bx - ax);
  };

  class PixelKitchen extends global.PixelScene {
    constructor(host) {
      super(host);
      this.body = sprite(48, 100, paintBody);
      this.head = sprite(30, 30, paintHead);
      this.cook = 5; this.toss = 0; this.steam = []; this.steamIn = 0; this.notes = []; this.noteIn = 0;
      this.start();
    }

    tap() { if (!this.toss) this.toss = .001; }

    step(dt) {
      this.cook += dt * this.speed;
      if (this.toss) { this.toss += dt * 1.6; if (this.toss >= 1) this.toss = 0; }
      this.steamIn -= dt * this.speed;
      if (this.steamIn <= 0) {
        this.steamIn = .16;
        this.steam.push({ x: 116 + Math.random() * 14, up: 46, life: 1 });
        if (Math.random() < .35) this.steam.push({ x: 4, up: 46, life: .7 });          // the kettle
      }
      this.noteIn -= dt * this.speed;
      if (this.noteIn <= 0) { this.noteIn = 1.1; this.notes.push({ x: 40, up: 86, life: 1, c: ['#2a6f7f', '#8a4b16', '#4a3f7a'][Math.floor(Math.random() * 3)] }); }
      for (const list of [this.steam, this.notes]) for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.life -= dt * (list === this.steam ? .75 : .55);
        p.up += dt * (list === this.steam ? 16 : 9);
        p.x += Math.sin(this.t * 3 + p.up * .18) * dt * 5 - (list === this.notes ? dt * 5 : 0);
        if (p.life <= 0) list.splice(i, 1);
      }
    }

    draw() {
      const g = this.ctx, w = this.cw, h = this.ch, t = this.t;
      if (!w) return;
      const still = this.motion.matches;
      const o = Math.round(Math.max(Math.min(0, w - WIDTH), Math.min(w - WIDTH, w * this.at - WIDTH / 2)));   // left edge of the arrangement
      const X = x => o + x, Y = up => h - up;                        // x from the arrangement, y as height above the floor
      const box = (x, up, bw, bh, c) => rect(g, X(x), Y(up), bw, bh, c);   // (x, up) is the top left corner
      const framed = (x, up, bw, bh, c) => { box(x - 1, up + 1, bw + 2, bh + 2, EDGE); box(x, up, bw, bh, c); };

      // wall and tiles
      rect(g, 0, 0, w, h, C.wall);
      for (let x = mod(o, 23); x < w; x += 23) rect(g, x, 0, 1, h - 56, C.wallShade);
      rect(g, 0, Y(58), w, 22, C.tile);
      for (let up = 58; up > 36; up -= 7) rect(g, 0, Y(up), w, 1, C.grout);
      for (let x = mod(o, 9); x < w; x += 9) rect(g, x, Y(58), 1, 22, C.grout);

      // window: frame, sky, cloud, snowy mountains, pines, sill and a plant
      framed(90, 108, 62, 60, C.woodDark);
      box(93, 105, 56, 52, '#a9cbe0'); box(93, 88, 56, 12, '#cfe0e4'); box(93, 80, 56, 8, '#ecead6');
      const cx = 93 + mod(t * 2.5, 70) - 14;
      for (let i = 0; i < 20; i++) { const x = cx + i; if (x >= 93 && x < 149) box(x, 100 - (i < 5 || i > 14 ? 1 : 0), 1, i < 5 || i > 14 ? 2 : 4, '#f7f3e4'); }
      for (let x = 0; x < 56; x++) {
        const height = Math.round(peak(x + 3)), falling = peak(x + 4) < peak(x + 3);
        box(93 + x, 53 + height, 1, height, falling ? '#5f7b93' : '#7f9ab0');
        if (height > 24) box(93 + x, 53 + height, 1, Math.round((height - 24) * .65 + 1.5 * Math.sin(x * 1.3)), falling ? '#cfdbe4' : '#f4f6f5');
        const hill = Math.round(10 + 3 * Math.sin(x * .17) + 2 * Math.sin(x * .41));
        box(93 + x, 53 + hill, 1, hill, '#6f8a55');
      }
      for (const [x, s] of [[97, 9], [103, 13], [128, 8], [134, 12], [144, 10]])
        for (let i = 0; i < s; i++) { const half = Math.floor(i * .3 + (i % 3) * .4); box(x - half, 53 + s - i, half * 2 + 1, 1, '#35533a'); }
      box(120, 105, 2, 52, C.wood); box(93, 82, 56, 1, C.woodDark);
      framed(88, 53, 64, 4, C.woodLight);
      framed(139, 60, 8, 7, '#b8633c'); disc(g, X(141), Y(64), 3, '#4f7a3f'); disc(g, X(145), Y(65), 3, '#5f8c49'); disc(g, X(143), Y(68), 2.6, '#6fa055');

      // herbs and garlic hanging from the beam
      box(56, 110, 34, 3, C.woodDeep);
      for (const [x, c] of [[62, '#56743c'], [73, '#69854a']]) {
        const sway = still ? 0 : Math.round(Math.sin(t * 1.3 + x) * .8);
        box(x + 2, 107, 1, 5, EDGE);
        poly(g, [[X(x + 2), Y(102)], [X(x + 7 + sway), Y(90)], [X(x + 3 + sway), Y(87)], [X(x - 3 + sway), Y(91)]], c);
        line(g, X(x + 2), Y(101), X(x + 1 + sway), Y(91), 1, '#8aa862');
      }
      box(84, 107, 1, 20, '#b89a6a');
      for (const [x, up] of [[83, 99], [86, 95], [83, 91], [85, 87]]) { disc(g, X(x), Y(up), 2.8, '#f3ead6'); box(x - 1, up + 1, 1, 2, '#d6c6a4'); }

      // two shelves with jars, mugs and bowls, an LED strip under each
      const jar = (x, up, c, jh) => { framed(x, up + jh, 6, jh, '#d9e4e2'); box(x + 1, up + jh - 2, 4, jh - 2, c); box(x, up + jh + 2, 6, 2, C.woodDeep); box(x + 1, up + jh - 3, 4, 2, '#2f6f86'); };
      [['#b8693a', 9], ['#6f8a3f', 11], ['#a8422f', 8], ['#c9a13c', 10]].forEach(([c, jh], i) => jar(2 + i * 9, 90, c, jh));
      framed(1, 79, 9, 5, '#e8e2d2'); framed(13, 81, 9, 7, '#f4f0e6'); box(22, 79, 2, 3, '#f4f0e6'); jar(27, 74, '#7a4a2a', 8);
      for (const up of [90, 74]) { framed(-2, up, 40, 2, C.woodLight); box(-2, up - 2, 40, 1, C.led); g.globalAlpha = .35; box(-2, up - 3, 40, 2, C.led); g.globalAlpha = 1; }

      // utensil rail
      box(0, 66, 36, 1, C.steelDark);
      for (const [x, len] of [[3, 10], [9, 8], [15, 11]]) box(x, 66, 1, len, C.steelDark);
      disc(g, X(3.5), Y(55), 2.4, C.steel); box(8, 58, 3, 5, C.steel); disc(g, X(15.5), Y(54), 2, C.steelDark);
      poly(g, [[X(27), Y(65)], [X(33), Y(59)], [X(27), Y(53)], [X(21), Y(59)]], '#b5482f'); poly(g, [[X(27), Y(62)], [X(30), Y(59)], [X(27), Y(56)], [X(24), Y(59)]], '#d0694a');

      // robot arm on the wall
      const sway = still ? 0 : Math.sin(t * 1.6) * 2;
      framed(58, 66, 4, 6, C.steelDark);
      line(g, X(61), Y(63), X(66), Y(73 + sway), 3, C.steel); line(g, X(66), Y(73 + sway), X(73), Y(70 - sway), 2, C.steel);
      disc(g, X(66), Y(73 + sway), 2, C.led); line(g, X(73), Y(70 - sway), X(75), Y(68 - sway), 1, C.steelDark); line(g, X(73), Y(70 - sway), X(75), Y(72 - sway), 1, C.steelDark);

      // counter, LED strip and cabinets across the whole card
      rect(g, 0, Y(36), w, 3, C.woodLight); rect(g, 0, Y(33), w, 2, C.woodDark); rect(g, 0, Y(31), w, 1, C.led);
      rect(g, 0, Y(30), w, 30, C.wood); g.globalAlpha = .3; rect(g, 0, Y(30), w, 2, C.led); g.globalAlpha = 1;
      for (let x = mod(o, 30) - 30; x < w; x += 30) {
        rect(g, x + 3, Y(26), 24, 24, C.woodDark); rect(g, x + 5, Y(24), 20, 20, C.woodLight); rect(g, x + 6, Y(23), 18, 18, C.wood);
        rect(g, x + 11, Y(21), 8, 2, C.steel);
      }

      // kettle and blender
      framed(3, 45, 12, 9, C.steel); box(5, 47, 8, 2, C.steel); box(8, 49, 2, 2, C.black); box(5, 43, 2, 6, '#e4eaee');
      line(g, X(15), Y(42), X(19), Y(46), 2, C.steelDark); line(g, X(4), Y(48), X(12), Y(50), 1, C.black);
      framed(22, 42, 9, 6, C.black); box(25, 40, 3, 2, C.led); framed(23, 54, 7, 11, '#cfe3e8'); box(24, 49, 5, 5, '#c4603a'); box(23, 56, 7, 2, C.black);

      // laptop on its stand, with code typing itself; a phone beside it
      line(g, X(80), Y(36), X(84), Y(45), 2, C.steelDark); line(g, X(98), Y(36), X(94), Y(45), 2, C.steelDark);
      framed(76, 70, 27, 21, '#3a3d48'); box(78, 68, 23, 17, '#152033');
      const typed = still ? 99 : Math.floor(this.cook * 14) % 110;
      const colors = ['#7fe3f0', '#f0c46a', '#9be07f', '#c79bf0', '#e8e8f0'];
      for (let row = 0, used = 0; row < 7; row++) {
        const indent = [0, 2, 4, 4, 2, 4, 0][row], len = [13, 16, 11, 14, 9, 15, 7][row];
        const show = Math.max(0, Math.min(len, typed - used)); used += len;
        if (show) box(80 + indent, 67 - row * 2.3, Math.min(show, 19 - indent), 1, colors[row % 5]);
        if (show && show < len && Math.sin(t * 9) > 0) box(80 + indent + Math.min(show, 19 - indent), 67 - row * 2.3, 1, 1, '#fff');
      }
      poly(g, [[X(75), Y(49)], [X(104), Y(49)], [X(108), Y(45)], [X(72), Y(45)]], '#c6ccd4'); box(78, 48, 23, 1, C.steelDark);
      disc(g, X(79), Y(46), 1.4, '#e06a9a'); disc(g, X(101), Y(46), 1.4, C.led);
      framed(104, 52, 6, 14, C.black); box(105, 50, 4, 10, '#2f6f86');

      // stove, pan and chicken
      framed(111, 37, 32, 4, C.black); framed(111, 32, 32, 26, C.steel);
      box(116, 29, 14, 5, '#152033'); box(118, 27, 7, 1, C.led);
      disc(g, X(134), Y(27), 2.2, C.black); disc(g, X(140), Y(27), 2.2, C.black);
      box(115, 21, 24, 13, C.steelDark); box(117, 19, 20, 9, C.black);
      const glow = still ? .7 : .55 + .35 * Math.sin(t * 9);
      g.globalAlpha = glow; box(115, 38, 22, 2, '#4fb8ff'); g.globalAlpha = 1;
      const flip = Math.sin(Math.PI * this.toss), lift = Math.round(flip * 3);
      poly(g, [[X(113), Y(45 + lift)], [X(138), Y(45 + lift)], [X(134), Y(38 + lift)], [X(117), Y(38 + lift)]], '#31333c');
      box(113, 46 + lift, 25, 1, '#6a6e7a'); line(g, X(138), Y(43 + lift), X(147), Y(41 + lift), 2, C.black);
      for (const [x, up, r] of [[119, 47, 3.2], [126, 48, 3.8], [132, 46, 3]]) {
        const y = Y(up + lift + flip * (10 + r * 3));
        disc(g, X(x), y, r, '#b9692c'); disc(g, X(x - 1), y - 1, r - 1.6, '#e0983f'); rect(g, X(x + 1), y - 1, 1, 1, '#5c8a3a');
      }

      // smart speaker at the end of the counter
      framed(149, 48, 9, 12, '#353842'); box(149, 49, 9, 1, still || Math.sin(t * 4) > -.2 ? C.led : '#2f6f86');

      // chopping board and vegetables
      framed(58, 38, 38, 3, '#c99557');
      for (const [x, c] of [[72, '#e8742c'], [76, '#e8742c'], [88, '#6fa040'], [92, '#6fa040']]) { disc(g, X(x), Y(39.5), 1.8, c); box(x - 1, 41, 1, 1, '#f6d9a0'); }
      disc(g, X(84), Y(40.5), 2.6, '#c8402f'); box(84, 44, 1, 2, '#4f7a3f');

      // the cook: far arm, body, nodding head, then the near arm with the knife
      const chop = still ? 0 : Math.round(Math.abs(Math.sin(this.cook * 7)) * 5);
      const nod = !still && Math.sin(t * 4.2) > .5 ? 1 : 0;
      const arm = (pts, c) => {
        for (const [thick, color] of [[7, EDGE], [5, c]])
          for (let i = 0; i + 1 < pts.length; i++) line(g, X(pts[i][0]), Y(pts[i][1]), X(pts[i + 1][0]), Y(pts[i + 1][1]), thick - i, color);
        // half sleeve: covers the upper arm from the shoulder to just above the elbow, with a lighter hem
        const [[sx, sy], [ex, ey]] = pts, hx = sx + (ex - sx) * .55, hy = sy + (ey - sy) * .55;
        const len = Math.hypot(ex - sx, ey - sy), nx = -(ey - sy) / len * 3, ny = (ex - sx) / len * 3;
        line(g, X(sx), Y(sy), X(hx), Y(hy), 9, C.shirtLight); line(g, X(sx), Y(sy), X(hx), Y(hy), 7, C.shirt);
        line(g, X(hx - nx), Y(hy - ny), X(hx + nx), Y(hy + ny), 1, C.shirtLight);
      };
      arm([[46, 62], [60, 48], [80, 41]], C.skinShade);
      g.drawImage(this.body, X(22), Y(100));
      g.drawImage(this.head, X(30), Y(97) + nod);
      framed(64, 41 + chop, 5, 3, C.woodDeep);                                  // knife handle
      poly(g, [[X(69), Y(42 + chop)], [X(80), Y(42 + chop)], [X(77), Y(38 + chop)], [X(69), Y(39 + chop)]], '#dfe6ea');
      box(69, 43 + chop, 11, 1, EDGE);
      arm([[41, 63], [49, 48], [64, 40 + chop]], C.skin);
      box(58, 45 + chop * .6, 3, 4, '#15161b'); box(59, 44 + chop * .6, 1, 1, C.led);     // watch

      // steam from the pan and the kettle, notes from the headphones
      for (const p of this.steam) { g.globalAlpha = Math.max(0, Math.min(1, p.life)) * .6; const s = p.life > .5 ? 2 : 3; rect(g, X(p.x), Y(p.up), s, s, '#ffffff'); }
      for (const p of this.notes) {
        g.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
        rect(g, X(p.x), Y(p.up), 2, 2, p.c); rect(g, X(p.x) + 2, Y(p.up) - 5, 1, 6, p.c); rect(g, X(p.x) + 3, Y(p.up) - 5, 2, 1, p.c);
      }
      g.globalAlpha = 1;
    }
  }

  global.PixelKitchen = PixelKitchen;
})(window);
