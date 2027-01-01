// Малює трасу й машини. Нічого не вирішує: лише показує те, що дала симуляція.
import { AHEAD, CAR_W, CAR_H, COLORS } from './config.js';
import { COLS } from './track.js';

const MAP = ['..bbbbb', '..dbbbb', '....bbb', 'kkk.blb', 'kgk.blb', 'kgkdblb', 'kkk.bbb', '....bbb', '...bbww', '..bbwww', '..bbwhh', '..bbwhh', '..dbbbl', 'kkkdbbb', 'kgk.bbd', 'kgkddbd', 'kkk.ddd', '.dbbbbb', '.dddddd'];
const PIXELS = [];
MAP.forEach((ln, y) => { const full = ln + [...ln.slice(0, 6)].reverse().join(''); [...full].forEach((k, x) => k !== '.' && PIXELS.push([x, y, k])); });
const paint = c => ({ b: c[0], d: c[1], l: c[2], k: '#121214', g: '#5f5f66', w: '#1d2430', h: '#ffffff' });

const sprites = {};
export function sprite(color) {
  if (sprites[color]) return sprites[color];
  const cv = document.createElement('canvas'), fill = paint(COLORS[color] || COLORS.red);
  cv.width = 13; cv.height = 19;
  const g = cv.getContext('2d');
  for (const [x, y, k] of PIXELS) { g.fillStyle = fill[k]; g.fillRect(x, y, 1, 1); }
  return sprites[color] = cv;
}

// Каністра: літера Б на синьому
export const CAN = ['..ddd...d', '..d.d..dd', 'bbbbbbbd.', 'bbbbbbbd.', 'bwwwwwbd.', 'bwbbbbbd.', 'bwwwwwbd.', 'bwbbbwbd.', 'bwwwwwbd.', 'bbbbbbbd.', 'dddddddd.'];
export const CAN_FILL = { b: '#ffffff', d: '#b4b4bd', w: '#2f43e8' };

const GROUND = '#48484d', CHUNK = 10;
const QUAD = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█', BLOCKS = /[▀-▟│]/g;
const LAYERS = ['#b4b4b8', '#f4f4ee', '#ffffff'];
const FONT = "VGA, 'DejaVu Sans Mono', Menlo, Consolas, monospace";

export class View {
  constructor(canvas) {
    this.cv = canvas; this.g = canvas.getContext('2d', { alpha: false });
    this.chunks = new Map(); this.camX = null;
  }
  // bottom: скільки CSS-пікселів знизу зайнято кнопками; top: зверху табло
  resize(w, h, top, bottom) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.round(w * dpr); this.h = Math.round(h * dpr);
    if (this.cv.width !== this.w || this.cv.height !== this.h) { this.cv.width = this.w; this.cv.height = this.h; }
    const y = h - bottom - Math.max(24, (h - top - bottom) * 0.12);   // низ машини
    this.rowH = Math.max(8, Math.round((y - top) * dpr / (AHEAD + CAR_H)));
    this.carY = Math.round(y * dpr - CAR_H * this.rowH);              // верх машини: точка d
    this.colW = this.rowH * 0.6;
    const reach = Math.ceil(this.w / this.colW / 2) + 20;             // далі камера не відходить
    this.c0 = Math.max(0, COLS / 2 - reach); this.c1 = Math.min(COLS, COLS / 2 + reach);
    this.spare = null;
    this.chunks.clear();
  }
  use(track) { if (this.track !== track) { this.track = track; this.chunks.clear(); this.camX = null; } }

  chunk(n) {
    let c = this.chunks.get(n);
    if (c) return c;
    c = this.spare || document.createElement('canvas'); this.spare = null;
    const { rowH, colW, c0, c1 } = this, cw = Math.ceil((c1 - c0) * colW);
    if (c.width !== cw || c.height !== CHUNK * rowH) { c.width = cw; c.height = CHUNK * rowH; }
    const g = c.getContext('2d', { alpha: false });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = GROUND; g.fillRect(0, 0, c.width, c.height);
    g.textBaseline = 'middle'; g.fontKerning = 'none';
    const rows = Array.from({ length: CHUNK }, (_, i) => this.track.row(n * CHUNK + i).map(s => s.slice(c0, c1)));
    LAYERS.forEach((color, l) => {
      g.font = `${rowH}px ${FONT}`; g.fillStyle = color;
      const k = colW * 20 / g.measureText('####################').width;   // будь-який шрифт стає рівно в сітку
      g.setTransform(k, 0, 0, 1, 0, 0);
      rows.forEach((r, i) => { const s = r[l].replace(BLOCKS, ' ').trimEnd(); if (s) g.fillText(s, 0, (CHUNK - 1 - i + 0.5) * rowH); });
      // Блокові знаки малюємо прямокутниками: чверті знака стикуються без швів
      g.setTransform(1, 0, 0, 1, 0, 0);
      const X = q => Math.round(q * colW), bar = Math.max(1, Math.round(colW / 8)), mid = rowH >> 1;
      rows.forEach((r, i) => {
        const y = (CHUNK - 1 - i) * rowH;
        for (const m of r[l].matchAll(BLOCKS)) {
          const q = m.index;
          if (m[0] === '│') { g.fillRect(X(q + 0.5) - (bar >> 1), y, bar, rowH); continue; }
          const k = QUAD.indexOf(m[0]), x0 = X(q), x1 = X(q + 0.5), x2 = X(q + 1);
          if (k & 1) g.fillRect(x0, y, x1 - x0, mid);
          if (k & 2) g.fillRect(x1, y, x2 - x1, mid);
          if (k & 4) g.fillRect(x0, y + mid, x1 - x0, rowH - mid);
          if (k & 8) g.fillRect(x1, y + mid, x2 - x1, rowH - mid);
        }
      });
    });
    this.chunks.set(n, c);
    return c;
  }

  // cam: {d, x}; cars: [{d, x, color, vx, ghost, crash, name}]; cans: [{d, x}]; notes: [{d, x, text, t}]
  draw(cam, cars, dt, cans = [], notes = []) {
    const { g, w, h, rowH, colW, carY } = this;
    if (!this.track || !w) return;
    // На вузькому екрані камера м'яко їде за машиною, на широкому тримає середину дороги
    const road = this.track.road(cam.d + 10), wide = w / colW > 74;
    const want = wide ? COLS / 2 + (road.c - COLS / 2) * 0.35 : cam.x * 0.6 + road.c * 0.4;
    this.camX = this.camX === null ? want : this.camX + (want - this.camX) * Math.min(1, dt * 4);
    const half = w / colW / 2;
    const cx = w >= COLS * colW ? COLS / 2 : Math.max(Math.max(half, COLS / 2 - 19), Math.min(Math.min(COLS - half, COLS / 2 + 19), this.camX));
    const ox = Math.round(w / 2 - cx * colW);
    const Y = d => carY + (cam.d - d) * rowH;           // екранний рядок для відстані d

    g.setTransform(1, 0, 0, 1, 0, 0);
    if (ox + this.c0 * colW > 0) { g.fillStyle = GROUND; g.fillRect(0, 0, w, h); }
    const lo = Math.floor((cam.d - (h - carY) / rowH) / CHUNK), hi = Math.floor((cam.d + carY / rowH) / CHUNK);
    for (const n of this.chunks.keys()) if (n < lo || n > hi + 1) { this.spare = this.chunks.get(n); this.chunks.delete(n); }
    const base = Math.round(Y(0));
    for (let n = lo; n <= hi; n++) g.drawImage(this.chunk(n), ox + Math.round(this.c0 * colW), base - (n + 1) * CHUNK * rowH);
    if (!this.chunks.has(hi + 1)) this.chunk(hi + 1);   // наступний шматок готуємо заздалегідь

    g.imageSmoothingEnabled = false;
    const cw = CAR_W * colW, ch = CAR_H * rowH, u = cw / 13;
    for (const c of cans) {
      const p = u * 1.15, x = Math.round(ox + c.x * colW - 4.5 * p), y = Math.round(Y(c.d) + ch / 2 - 5.5 * p);
      if (y > h || y < -20 * p) continue;
      CAN.forEach((ln, r) => { for (let q = 0; q < 9; q++) if (ln[q] !== '.') { g.fillStyle = CAN_FILL[ln[q]]; g.fillRect(x + q * p, y + r * p, p + 0.6, p + 0.6); } });
    }
    for (const c of cars) {
      const x = ox + c.x * colW, y = Y(c.d);
      if (y > h + ch || y < -ch * 2) continue;
      if (c.crash) { this.burst(x, y + ch / 2, u, c.color, c.crash); continue; }
      g.save();
      g.globalAlpha = c.ghost ? 0.5 : 1;
      g.translate(Math.round(x), Math.round(y + ch / 2));
      g.rotate((c.vx || 0) * 0.009);
      g.drawImage(sprite(c.color), -cw / 2, -ch / 2, cw, ch);
      g.restore();
      if (c.name) {
        g.font = `${Math.round(rowH * 0.9)}px ${FONT}`; g.textBaseline = 'middle';
        const tw = g.measureText(c.name).width + rowH * 0.7;
        g.fillStyle = COLORS[c.color][0]; g.fillRect(x - tw / 2, y - rowH * 1.5, tw, rowH * 1.15);
        g.fillStyle = '#15151a'; g.fillText(c.name, x - tw / 2 + rowH * 0.35, y - rowH * 0.9);
      }
    }
    g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = `${Math.round(rowH * 1.6)}px ${FONT}`;
    for (const n of notes) {
      const x = ox + n.x * colW, y = Y(n.d) - n.t * rowH * 5, tw = g.measureText(n.text).width;
      g.globalAlpha = Math.min(1, (1 - n.t) * 2.5);
      g.fillStyle = GROUND; g.fillRect(x - tw / 2 - rowH * 0.3, y - rowH * 0.8, tw + rowH * 0.6, rowH * 1.6);
      g.fillStyle = n.color || '#fff'; g.fillText(n.text, x, y);
    }
    g.globalAlpha = 1; g.textAlign = 'left';
  }
  // Машина розсипається на пікселі; t від 0 до 1
  burst(x, y, u, color, t) {
    const g = this.g, fill = paint(COLORS[color]), e = 1 - (1 - t) ** 3;
    g.globalAlpha = Math.min(1, (1 - t) * 3);
    PIXELS.forEach(([px, py, k], i) => {
      const r = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, z = 1 + e * (0.5 + r * 2.4);
      g.fillStyle = fill[k];
      g.fillRect(x + (px - 6.5) * u * z, y + (py - 9.5) * u * z, u + 0.5, u + 0.5);
    });
    g.globalAlpha = 1;
  }
}
