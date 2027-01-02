// Боти спільного заїзду: одні й ті самі в усіх. Того, хто веде групу, випереджає та сама пара ботів, що й у грі наодинці,
// а решта їде крізь тих самих. Бот після появи їде сам за годинником заїзду, тому досить один раз повідомити, де й коли він виїхав.
import { TICK, LENGTH, SX, SY, CAR_W, CAR_H, AHEAD, VMAX, BOT_V, CRASH_TIME } from './config.js';

const TOP = AHEAD + CAR_H, END = -3 * SY, SIDES = [['pink', 'yellow'], ['green', 'blue']];
const GROUP = 50, EVEN = 4;                 // ближче за GROUP рядів їдуть групою; EVEN: вважай, що врівень
const keep = (r, x) => Math.max(r.c - r.h + CAR_W / 2 + 1, Math.min(r.c + r.h - CAR_W / 2 - 1, x));

export class Pack {
  constructor(track, rnd, seat) { this.track = track; this.rnd = rnd; this.seat = seat; this.list = []; this.wait = [0, 1].map(() => this.pause()); this.id = 0; }
  pause() { return 1 + Math.floor(this.rnd() * 32); }
  place(b, tick) { return b.d0 + BOT_V * (tick - b.t) * TICK; }
  // Боти між lo і hi. all: разом із тими, яких я не бачу (для глядача)
  near(tick, lo, hi, all) {
    const out = [];
    for (const b of this.list) { const d = this.place(b, tick); if (!b.boom && d >= lo && d <= hi && (all || !b.off)) out.push({ n: b.n, d, x: keep(this.track.road(d), b.x), color: b.color }); }
    return out;
  }
  // Ті, що саме вибухають
  wrecks(tick) { return this.list.filter(b => b.boom && tick < b.boom.tick + CRASH_TIME / TICK).map(b => ({ d: b.boom.d, x: b.boom.x, color: b.color, crash: Math.max(0.01, (tick - b.boom.tick) * TICK / CRASH_TIME) })); }
  // m: {n: номер, t, d, s: бік, q: відступ від краю, c: колір}. Якби бот виник просто на моєму екрані, я його не бачитиму
  add(m, me) {
    if (this.list.some(b => b.n === m.n)) return;
    const r = this.track.road(m.d), y = this.place({ d0: m.d, t: m.t }, me.tick) - me.d;
    const x = keep(r, m.s ? r.c + r.h - m.q * SX : r.c - r.h + m.q * SX);
    this.list.push({ n: m.n, t: m.t, d0: m.d, side: m.s, x, color: SIDES[m.s][m.c], boom: null, off: y > -20 && y < 24 });
  }
  // Бот врізався в гонщика (був нижче за нього): вибухає бот
  pop(n, tick) {
    const b = this.list.find(b => b.n === n); if (!b || b.boom) return null;
    const d = this.place(b, tick); return b.boom = { tick, d, x: keep(this.track.road(d), b.x) };
  }
  // Один тік: боти тримаються дороги; далеких забуваємо. cars: усі, хто їде [{d}]
  advance(tick, me, cars) {
    const last = Math.min(me.d, ...cars.map(c => c.d)), first = Math.max(me.d, ...cars.map(c => c.d));
    this.list = this.list.filter(b => { const d = b.boom ? b.boom.d : this.place(b, tick); return d > last - 60 && d < first + 250 && d < LENGTH + 60 && !(b.boom && tick > b.boom.tick + 120); });
    for (const b of this.list) b.x = keep(this.track.road(this.place(b, tick)), b.x);
  }
  /* Чи час мені випустити бота? Випускає лише той, хто веде групу. rivals: [{d, v, id}] */
  lead(c, me, rivals) {
    const quick = v => v > VMAX * 0.8;
    if (!quick(c.v) || c.crash || c.done || c.empty) return null;
    const mates = rivals.filter(r => quick(r.v));
    if (mates.some(r => r.d - c.d > EVEN ? r.d - c.d < GROUP : Math.abs(r.d - c.d) <= EVEN && r.id < me)) return null;
    const d = Math.max(c.d, ...mates.filter(r => Math.abs(r.d - c.d) <= EVEN).map(r => r.d)) + TOP;
    if (d > LENGTH - 170) return null;
    const around = this.list.map(b => ({ b, y: this.place(b, c.tick) - c.d })).filter(q => !q.b.boom && q.y > END && q.y < TOP + 12);
    for (const s of [0, 1]) {
      if (around.some(q => q.b.side === s)) continue;
      if (this.wait[s] > 0) { this.wait[s] -= c.v * TICK / SY; continue; }
      if (around.some(q => q.y > TOP - 2.5 * SY)) continue;
      this.wait[s] = this.pause();
      return { n: this.seat + '.' + this.id++, t: c.tick, d, s, q: 2 + Math.floor(this.rnd() * 8), c: +(this.rnd() < 0.5) };
    }
    return null;
  }
}
