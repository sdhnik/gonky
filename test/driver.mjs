// Водій для перевірок: продумує наперед на пів секунди
import { step, GAS, LEFT, RIGHT } from '../js/sim.js';
import { LENGTH, SX, SY, STEER_TOP, CAR_W } from '../js/config.js';

export const edge = (t, d) => { const r = t.road(d), q = r.h - CAR_W / 2; return [r.c - q, r.c + q]; };
// Звідки ще можна встигнути: межі рахуємо від фінішу назад для повного ходу
export function safe(t, slope) {
  const lo = new Float64Array(LENGTH + 60), hi = new Float64Array(LENGTH + 60); let tight = 99;
  [lo[LENGTH + 59], hi[LENGTH + 59]] = edge(t, LENGTH + 59);
  for (let d = LENGTH + 58; d >= 0; d--) { const [l, e] = edge(t, d); lo[d] = Math.max(l, lo[d + 1] - slope); hi[d] = Math.min(e, hi[d + 1] + slope); tight = Math.min(tight, hi[d] - lo[d]); }
  return { lo, hi, tight };
}
export const TOP = STEER_TOP * SX / SY;
export const clone = s => ({ ...s, bots: s.bots.map(b => ({ ...b })) });
// Водій із ботами продумує наперед на пів секунди: куди кермувати й чи відпустити газ
export function think(s, t, lo, hi, others = [], pack) {
  let best = -1e9, pick = GAS;
  for (const g of [GAS, 0]) for (const a of [0, LEFT, RIGHT]) for (const b of [0, LEFT, RIGHT]) {
    const c = clone(s); let n = 0, near = 0;
    for (; n < 36 && !c.crash; n++) {
      step(c, n < 12 ? g | a : GAS | b, t, pack);
      for (const o of others) if (Math.abs(o.d + o.v * n / 60 - c.d) < 5 && Math.abs(o.x - c.x) < 5.2) near++;
    }
    const i = Math.max(0, Math.min(LENGTH + 40, Math.ceil(c.d))), out = Math.max(0, lo[i] + 1 - c.x, c.x - hi[i] + 1);
    const v = (c.crash ? -500 + n * 5 : 0) - out * 8 - near * 12 + (c.d - s.d) * 0.3 - Math.abs(c.x - t.road(c.d).c) * 0.05;
    if (v > best) { best = v; pick = g | a; }
  }
  return pick;
}
