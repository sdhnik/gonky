// node test/sim.test.mjs
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { makeTrack, TRACKS } from '../js/track.js';
import { newCar, newRacer, traffic, step, score, over, bonus, GAS, LEFT, RIGHT, BRAKE } from '../js/sim.js';
import { LENGTH, TICK, SX, SY, STEER, STEER_TOP, CAR_W, FUEL, VMAX } from '../js/config.js';

import { safe, think, TOP } from './driver.mjs';
function drive(t, bots, multi) {
  const s = multi ? newRacer(t, 0) : newCar(t), { lo, hi } = safe(t, TOP * 0.9), log = []; let keys = GAS;
  while (!over(s) && s.tick < 60 * 900) {
    if (bots) { if (s.tick % 4 === 0) keys = think(s, t, lo, hi); }
    else {
      for (const b of s.bots) { b.on = 0; b.wait = 99; }
      const i = Math.max(0, Math.min(LENGTH + 40, Math.ceil(s.d + 6))), want = Math.max(lo[i] + 0.8, Math.min(hi[i] - 0.8, s.x));
      keys = GAS | (want > s.x + 0.35 ? RIGHT : want < s.x - 0.35 ? LEFT : 0);
    }
    log.push(keys); step(s, keys, t);
  }
  return { s, log };
}
const narrow = t => { let n = 0; for (let d = 0; d < LENGTH; d += 5) n += t.road(d).h < 11; return Math.round(n * 500 / LENGTH); };
for (const id of Object.keys(TRACKS)) for (let seed = 1; seed <= (id === 'random' ? 25 : 1); seed++) {
  const t0 = performance.now(), t = makeTrack(id, seed), ms = performance.now() - t0;
  const { tight } = safe(t, TOP); assert(tight > 2, `${id} ${seed}: на повному ходу не проїхати (${tight.toFixed(1)})`);
  const { s } = drive(t, false); assert(s.done && !s.crashes, `${id} ${seed}: ${s.crashes} аварій на ${s.d | 0}`);
  if (seed === 1) { const q = drive(t, true).s; console.log(TRACKS[id].name.padEnd(10), 'чистий заїзд', (s.done * TICK).toFixed(0) + ' с, запас', tight.toFixed(1), '| вузько', narrow(t) + '% | бензину лишилось', (s.fuel / FUEL * 100).toFixed(0) + '% | із ботами:', q.done ? 'фініш ' + (q.done * TICK).toFixed(0) + ' с' : 'без бензину на ' + (q.d / LENGTH * 100).toFixed(0) + '%', 'обгонів', q.passes, 'аварій', q.crashes, 'рахунок', score(q), '| генерація', ms.toFixed(0) + ' мс'); }
}
// Спільні боти мультиплеєра мають бути не важчими й не легшими за оригінальних
for (const id of Object.keys(TRACKS)) { const q = drive(makeTrack(id, 1), true, true).s; console.log('мультиплеєр,', TRACKS[id].name.padEnd(10), q.done ? 'фініш ' + (q.done * TICK).toFixed(0) + ' с' : 'без бензину на ' + (q.d / LENGTH * 100).toFixed(0) + '%', 'обгонів', q.passes, 'аварій', q.crashes); }
const a = makeTrack('random', 7), b = makeTrack('random', 7);
for (let d = -50; d < LENGTH + 50; d += 37) assert.deepEqual(a.row(d), b.row(d));
const one = drive(a, true), two = newCar(b); for (const k of one.log) step(two, k, b); assert.deepEqual(one.s, two);
// Розгін, накат, гальмо
const time = (keys, from, until) => { const c = newCar(a); let n = 0; for (const o of c.bots) o.wait = 1e9; Object.assign(c, from); while (!until(c) && n < 3000) { step(c, keys, a); c.x = a.road(c.d).c; n++; } return (n * TICK).toFixed(1); };
console.log('розгін', time(GAS, {}, c => c.gear === 3), 'с; накат', time(0, { move: 1, delay: 512, v: VMAX }, c => !c.move), 'с; гальмо', time(BRAKE, { move: 1, delay: 512, v: VMAX }, c => !c.move), 'с');
const ref = new URL('./korvet-road.json', import.meta.url);
if (existsSync(ref)) {
  const road = JSON.parse(readFileSync(ref)), k = makeTrack('classic'); let worst = 0;
  for (let r = 0; r < 8400; r++) { const [l, e] = road[(r + 2) % 576 + 1], q = k.road(r * SY); worst = Math.max(worst, Math.abs((q.c - 64 - q.h) / SX + 20 - l), Math.abs((q.c - 64 + q.h) / SX + 20 - e)); }
  console.log('найбільша розбіжність з оригіналом, колонок:', worst.toFixed(2));
}
// Скільки аварій витримує бак: їдемо серединою й розбиваємося через рівні відстані
const limit = cans => { for (let n = 1; n < 40; n++) { const t = makeTrack('classic'), c = newCar(t); let hit = 0; if (!cans) c.cans = 7;
  while (!over(c)) { for (const o of c.bots) { o.on = 0; o.wait = 99; } c.x = t.road(c.d).c; if (cans) t.cans.forEach((k, i) => { if (!(c.cans >> i & 1) && Math.abs(k.d - c.d) < 3) c.x = k.x; });
    if (hit < n && c.d > LENGTH * (hit + 0.5) / n && c.gear >= 2 && !c.crash) { c.x = 999; hit++; } step(c, GAS, t); }
  if (!c.done) return n - 1; } };
console.log('аварій до фінішу: без каністр', limit(false), ', з трьома', limit(true));
console.log('усе гаразд');
