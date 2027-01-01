// Чиста симуляція: стан + натиснуті кнопки -> наступний стан.
// Ні екрана, ні годинника; випадковість лежить у самому стані, тому заїзд можна записати й відтворити.
import { SX, SY, TICK, LENGTH, SLOW, FAST, speed, GEARS, STEER, STEER_TOP, FUEL, CRASH_FUEL, CAN_FUEL, PASS, FUEL_BONUS, CAR_W, CAR_H, CRASH_TIME, AHEAD, BOT_V, START_SAFE, CRASH_SAFE, IDLE } from './config.js';
import { random } from './track.js';

export const GAS = 1, LEFT = 2, RIGHT = 4, BRAKE = 8;
const BOT_TOP = AHEAD + CAR_H, BOT_END = -3 * SY;      // де з'являються і де зникають
const BOT_COLORS = [['pink', 'yellow'], ['green', 'blue']];

function dice(s) {                                     // ціле 0..2^32
  s.rng = (s.rng + 0x6D2B79F5) >>> 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
}
const rest = s => ({ on: 0, wait: (dice(s) % 32) + 1, y: 0, x: 0, color: 'green' });

export function newCar(track) {
  const s = { tick: 0, d: -9, x: track.road(-9).c, v: 0, vx: 0, delay: SLOW, move: 0, gear: 0, fuel: FUEL, crash: 0, crashes: 0, passes: 0, cans: 0, done: 0, empty: 0, rng: (track.seed * 2654435761) >>> 0, bots: [] };
  s.bots = [rest(s), rest(s)];
  return s;
}

/* Машина для спільного заїзду: тік рахує час заїзду, ботів задає траса, тому в усіх вони однакові */
export function newRacer(track, slot) {
  const s = newCar(track);
  Object.assign(s, { multi: 1, bots: [], safe: START_SAFE, soft: -1, idle: 0, quit: 0, took: 0, lanes: new Map(), hidden: new Set() });
  s.d = slot < 3 ? -3.8 : -9; s.x = track.road(s.d).c + [0, -5.6, 5.6][slot % 3];
  return s;
}
const ENTRY = 300, FIRST = 70;
function fleet(track) {
  const r = random(track.seed * 31 + 5), all = [], put = p => all.push({ p, side: r() < 0.5 ? -1 : 1, k: (2 + Math.floor(r() * 8)) * SX, color: BOT_COLORS[+(r() < 0.5)][+(r() < 0.5)] });
  for (let p = FIRST; p < LENGTH; p += 6 + r() * 32) put(p);
  for (let p = FIRST; p > -BOT_V * 660;) { p -= 6 + r() * 32; put(p); }
  return all.sort((a, b) => a.p - b.p);
}
// Боти між lo і hi: [{n, d, x, color}]. Ті, що їхали позаду старту, виїжджають на трасу аж на ENTRY
export function traffic(track, tick, lo, hi, lanes, hidden) {
  const all = track.fleet ??= fleet(track), run = BOT_V * tick * TICK, out = [];
  let a = 0, b = all.length;
  while (a < b) { const m = (a + b) >> 1; if (all[m].p + run < lo) a = m + 1; else b = m; }
  for (; a < all.length && all[a].p + run <= hi; a++) {
    const q = all[a], d = q.p + run;
    if (q.p < FIRST - 35 && d < ENTRY || hidden?.has(a)) continue;
    const r = track.road(d), room = r.h - CAR_W / 2 - 1;
    const own = Math.max(-room, Math.min(room, q.side * (r.h - q.k)));
    out.push({ n: a, d, x: r.c + Math.max(-room, Math.min(room, own + (lanes?.get(a) ?? 0))), color: q.color });
  }
  return out;
}
/* Боти об'їжджають тих, хто стоїть або їде повільніше за них, і далі лишаються в новій смузі.
   cars: [{d, x, v}] усіх гравців, lanes: наскільки кожен бот відхилився від своєї смуги */
const fits = (r, x) => Math.abs(x - r.c) <= r.h - CAR_W / 2 - 1;      // дивимося на дорогу там, де розминатимемося
const LOOK = 36, GAP = CAR_W + 0.8, TURN = 26;
export function dodge(track, tick, cars, lanes) {
  const slow = cars.filter(c => c.v < BOT_V);
  for (const c of slow) for (const b of traffic(track, tick, c.d - LOOK, c.d + CAR_H, lanes)) {
    const near = slow.filter(o => o.d - b.d < LOOK && o.d - b.d > -CAR_H);
    const free = x => near.every(o => Math.abs(x - o.x) >= GAP - 0.01);
    if (free(b.x)) continue;
    const ways = near.flatMap(o => [o.x - GAP, o.x + GAP]).filter(x => near.every(o => fits(track.road(o.d), x)) && free(x)).sort((p, q) => Math.abs(p - b.x) - Math.abs(q - b.x));
    if (ways.length) lanes.set(b.n, (lanes.get(b.n) ?? 0) + Math.max(-TURN * TICK, Math.min(TURN * TICK, ways[0] - b.x)));
  }
}
/* Щоб повз того, хто стоїть, не мчав потік машин: поки стоїш, боти ззаду для тебе не з'являються, поки повзеш, лишається кожен четвертий.
   Ховаємо лише за краєм екрана, тож ніхто не зникає на очах. У решти гравців ці боти є */
const BEHIND = 25, STILL = 15;
export function thin(track, tick, c) {
  for (const n of c.hidden) { const y = track.fleet[n].p + BOT_V * tick * TICK - c.d; if (y > AHEAD + 20 || y < -80) c.hidden.delete(n); }
  if (c.v < BOT_V) for (const b of traffic(track, tick, c.d - 75, c.d - BEHIND)) if (c.v < STILL || b.n % 4) c.hidden.add(b.n);
}
export const gearOf = delay => delay > 0x2200 ? 0 : delay > 0x1000 ? 1 : delay > FAST ? 2 : 3;
export const over = s => (s.done || s.empty) && !s.move && !s.crash;

export function crash(s, force) {
  s.crash = CRASH_TIME; s.crashes++; s.v = 0; s.vx = 0; s.move = 0; s.delay = SLOW;
  if (s.gear >= 2 || force) s.fuel = Math.max(0, s.fuel - CRASH_FUEL);
}

export function step(s, keys, track) {
  if (over(s)) { if (s.multi) s.tick++; return s; }
  s.tick++;
  if (s.crash > 0) {
    s.crash -= TICK;
    for (const b of s.bots) if (b.on) { b.y += 45 * TICK; if (b.y > BOT_TOP) Object.assign(b, rest(s)); }
    if (s.crash <= 0) {
      s.crash = 0;
      if (s.multi) { s.safe = CRASH_SAFE; s.idle = 0; } else s.bots = [rest(s), rest(s)];
      const r = track.road(s.d), room = r.h - CAR_W / 2 - 1;
      s.x = Math.max(r.c - room, Math.min(r.c + room, s.x));
      if (s.fuel <= 0) s.empty = s.tick;
    }
    return s;
  }
  if (s.safe > 0) s.safe = Math.max(0, s.safe - TICK);
  const live = !s.done && !s.empty, gas = live && keys & GAS;
  if (!s.move) {
    for (const b of s.bots) if (b.on) { b.y += 30 * TICK; if (b.y > BOT_TOP) Object.assign(b, rest(s)); }
    if (!gas) {
      s.v = 0; s.vx = 0;
      if (s.multi && live && ++s.idle * TICK >= IDLE) { s.empty = s.tick; s.quit = 1; }
      return s;
    }
    s.idle = 0;
    s.move = 1; s.delay = SLOW;
  }

  // Розгін, накат і гальмо
  s.gear = gearOf(s.delay);
  s.v = Math.min(speed(s.delay), s.v + 70 * TICK);     // рушає за чверть секунди, а не ривком
  const dd = s.v * TICK, rows = dd / SY, g = GEARS[s.gear];
  if (gas && !(keys & BRAKE)) s.delay = Math.max(FAST, s.delay - g.step * rows);
  else {
    s.delay += g.step * (keys & BRAKE || !live ? 4 : 1) * rows;
    if (s.delay >= SLOW) { s.delay = SLOW; s.move = 0; s.v = 0; s.vx = 0; }
  }
  if (live) {
    s.fuel -= (gas ? g.fuel : 1) * rows;
    if (s.fuel <= 0) { s.fuel = 0; s.empty = s.tick; }
  }

  // Кермо: зсув рахується на ряд, тому на місці не повертає, а на повному ходу машина слухається гірше
  const dir = live ? (keys & RIGHT ? 1 : 0) - (keys & LEFT ? 1 : 0) : 0;
  const want = dir * (s.gear === 3 ? STEER_TOP : STEER) * SX / SY * s.v;
  s.vx += (want - s.vx) * Math.min(1, 25 * TICK);
  s.d += dd; s.x += s.vx * TICK;

  if (s.multi) {
    // Бот ззаду об'їжджає (dodge); якщо місця немає, проїде крізь: в оригіналі в спину теж ніхто не б'є
    const firm = live && s.tick * TICK > START_SAFE && !s.safe;
    let held = false;
    for (const b of traffic(track, s.tick, s.d - 12, s.d + 12, s.lanes, s.hidden)) {
      const y = b.d - s.d, was = y + dd - BOT_V * TICK;
      if (live && was > BOT_END && y <= BOT_END) s.passes++;
      if (Math.abs(y) >= CAR_H * 0.94 || Math.abs(b.x - s.x) >= CAR_W * 0.92) continue;
      if (firm && s.soft !== b.n && (y > 0 || s.v > BOT_V)) { crash(s); break; }
      held = true; s.soft = b.n;                        // заїхав у нього захищеним: спершу роз'їдьтеся
    }
    if (!held) s.soft = -1;
  }

  // Інші машини тримають швидкість відносно твоєї: на повному ходу ти їх обганяєш, на малому вони тебе
  s.bots.forEach((b, i) => {
    if (!b.on) {
      if (s.gear < 2 || !live || s.d > LENGTH - 200) return;
      if (b.wait > 0) { b.wait -= rows; return; }
      const o = s.bots[1 - i];
      if (o.on && o.y > BOT_TOP - 2.5 * SY) return;
      const r = track.road(s.d + BOT_TOP), k = (2 + (dice(s) & 7)) * SX;
      b.on = 1; b.y = BOT_TOP; b.color = BOT_COLORS[i][dice(s) & 1];
      b.x = i ? r.c + r.h - k : r.c - r.h + k;
    }
    b.y += g.bot * dd;
    const r = track.road(s.d + b.y), room = r.h - CAR_W / 2 - 1;
    b.x = Math.max(r.c - room, Math.min(r.c + room, b.x));
    if (b.y < BOT_END) { s.passes++; Object.assign(b, rest(s)); }
    else if (b.y > BOT_TOP + 1) Object.assign(b, rest(s));
    else if (live && !s.crash && Math.abs(b.x - s.x) < CAR_W * 0.92 && Math.abs(b.y) < CAR_H * 0.94) crash(s);
  });
  if (s.crash) return s;

  track.cans.forEach((c, i) => {
    if (live && !(s.cans >> i & 1) && Math.abs(c.d - s.d) < CAR_H && Math.abs(c.x - s.x) < CAR_W) { if (s.multi) { s.took |= 1 << i; return; } s.cans |= 1 << i; s.fuel = Math.min(FUEL, s.fuel + CAN_FUEL); }
  });

  const r = track.road(s.d), room = r.h - CAR_W / 2 + 0.35, off = s.x - r.c;
  if (Math.abs(off) > room) {
    if (s.gear >= 2 && live) crash(s);                 // на малій швидкості просто притискає до краю
    else { s.x = r.c + Math.sign(off) * room; s.vx = 0; }
  }
  if (!s.done && s.d >= LENGTH) s.done = s.tick;
  return s;
}

// Каністру присуджено: її вже немає на трасі, а бензин дістає той, хто перший
export function can(s, i, mine) { s.cans |= 1 << i; s.took &= ~(1 << i); if (mine && !s.done && !s.empty) s.fuel = Math.min(FUEL, s.fuel + CAN_FUEL); }

export const bonus = s => s.done ? Math.round(s.fuel * FUEL_BONUS) : 0;
export const score = s => Math.max(0, Math.floor(Math.min(s.d, LENGTH) / SY)) + s.passes * PASS + bonus(s);
