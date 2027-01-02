// node test/room.test.mjs : кілька гравців із різними годинниками на поганому інтернеті, час віртуальний
import assert from 'node:assert';
import { Room } from '../js/room.js';
import { makeTrack } from '../js/track.js';
import { newRacer, step, GAS, LEFT, RIGHT, BRAKE, over } from '../js/sim.js';
import { LENGTH, TICK, FUEL, CAR_W, BOT_V } from '../js/config.js';
import { safe, think, TOP } from './driver.mjs';
import { random } from '../js/track.js';

const COLOR = ['red', 'red', 'blue', 'pink', 'white', 'green', 'yellow'];
function world({ lag = 60, jitter = 40, loss = 0.05, seed = 1 } = {}) {
  const r = random(seed), w = { t: 0, queue: [], players: [], bytes: 0 };
  const post = (ms, fn) => w.queue.push({ at: w.t + ms, fn });
  w.add = (name, create, opts = {}) => {
    const id = 'p' + w.players.length, skew = r() * 1e6, on = { join() {}, leave() {}, msg() {}, fast() {} }, p = { id, skew, on, name, last: {} };
    const to = t => w.players.filter(q => q !== p && !q.dead && (!t || q.id === t));
    const link = {
      id, on, close() {},
      send(m, t) { const s = JSON.stringify(m); for (const q of to(t)) { const at = Math.max(p.last[q.id] || 0, w.t + lag + r() * jitter); p.last[q.id] = at; w.bytes += s.length; post(at - w.t, () => !p.dead && !q.dead && q.on.msg(id, JSON.parse(s))); } },
      fast(b, t) { for (const q of to(t)) { w.bytes += b.byteLength; if (r() >= loss) post(lag + r() * jitter, () => !q.dead && q.on.fast(id, b)); } }
    };
    p.room = new Room({ link, name, color: COLOR[w.players.length], create, now: () => w.t + skew, start: q => { p.race = q; p.log = []; }, ...opts });
    for (const q of w.players) if (!q.dead) post(300, () => { q.on.join(id); on.join(q.id); });
    w.players.push(p); return p;
  };
  w.kill = p => { p.dead = true; for (const q of w.players) if (!q.dead) post(2000, () => q.on.leave(p.id)); };
  w.run = (ms, each = () => {}) => {
    for (const end = w.t + ms; w.t < end; w.t += 1000 / 60) {
      w.queue.sort((a, b) => a.at - b.at); while (w.queue.length && w.queue[0].at <= w.t) w.queue.shift().fn();
      for (const p of w.players) if (!p.dead) {
        p.room.update();
        if (p.race) { p.race.pump(p.keys?.(p) ?? drive(p)); p.race.calm(1 / 60); for (const e of p.race.events.splice(0)) p.log.push({ ...e, at: p.race.car.tick }); }
      }
      if (each() === false) break;
    }
  };
  return w;
}
const maps = new Map();
function drive(p) {
  const { race } = p, c = race.car; if (c.done || c.empty) return 0;
  if (!maps.has(race.track)) maps.set(race.track, safe(race.track, TOP * 0.9));
  if (c.tick % 4 && p.held !== undefined && c.tick - p.at < 6) return p.held;
  const { lo, hi } = maps.get(race.track), near = p.bold ? [] : race.others().filter(o => !o.ghost && !o.crash && Math.abs(o.d - c.d) < 40).map(o => ({ ...o, v: [...race.rivals.values()].find(r => r.name === o.name).a.v }));
  p.at = c.tick; return p.held = think(c, race.track, lo, hi, near, race.pack);
}

{ // Кімната: кольори різні, годинники зведено, господар передається
  const w = world({ lag: 120, jitter: 120 }), a = w.add('Оля', true), b = w.add('  Марко<b>дуже довге ім\u0000я'), c = w.add('');
  w.run(4000);
  assert.deepEqual(a.room.seats, b.room.seats); assert.deepEqual(a.room.seats, c.room.seats); assert.equal(new Set(a.room.seats.map(s => s.color)).size, 3);
  assert.equal(c.room.seats[2].name, 'Гість'); assert(b.room.seats[1].name.length <= 10);
  b.room.recolor(); c.room.set({ ready: true }); a.room.rules({ hits: false, track: 'river' }); b.room.rules({ hits: true }); w.run(1500);
  assert.deepEqual(a.room.seats, b.room.seats); assert(a.room.seats[2].ready && b.room.hits === false && c.room.track === 'river');
  const err = Math.abs((a.skew - b.skew) - b.room.off); assert(err < 60, 'годинник ' + err);
  b.room.go(); assert(!b.race); w.kill(a); w.run(3000);
  assert(b.room.isHost && c.room.host === b.id && c.room.seats.length === 2, 'новий господар'); b.room.go(7); w.run(6000);
  assert(b.race && c.race && Math.abs(b.race.car.tick - c.race.car.tick) < 8); console.log('кімната: гаразд, похибка годинника', err.toFixed(0), 'мс');
  const d = w.add('Пізній'); w.run(2500); assert(d.room.stage === 'open' && !d.race && b.room.seats.length === 3, 'хто прийшов під час заїзду, чекає в кімнаті');
  const alone = w.add('x'); alone.dead = true; const lost = world(), x = lost.add('Сам'); lost.run(21000); assert.equal(x.room.stage, 'none');
  const full = world(); for (let i = 0; i < 7; i++) full.add('п' + i, !i); full.run(3000); assert.equal(full.players.filter(p => p.room.stage === 'full').length, 1); assert.equal(full.players[0].room.seats.length, 6);
}
{ // Навмисний удар: вибухають обоє, третій нічого не втрачає
  for (const net of [{ lag: 20, jitter: 10, loss: 0 }, { lag: 80, jitter: 60, loss: 0.1 }, { lag: 200, jitter: 120, loss: 0.25 }]) {
    let both = 0, n = 0, wait = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const w = world({ ...net, seed }), [a, b, c] = ['А', 'Б', 'В'].map((x, i) => w.add(x, !i)); w.run(4000); a.room.go(seed); w.run(3000);
      for (const p of [a, b, c]) p.race.pack.wait = [1e9, 1e9];
      // А і Б з'їжджаються, коли мине захист; В їде собі позаду
      const meet = p => { const q = p === a ? b : a, k = p.race.car, o = q.race?.car; return k.tick < 260 ? (p === a || k.d < o.d + 1 ? GAS : 0) | (k.x < p.race.track.road(k.d).c + (p === a ? -3.5 : 3.5) ? RIGHT : LEFT) : GAS | (o.x > k.x ? RIGHT : LEFT); };
      a.keys = b.keys = meet; c.keys = p => p.race.car.tick < 120 ? 0 : GAS;
      let first = 0;
      w.run(14000, () => { const k = a.race.car.crashes + b.race.car.crashes; if (k && !first) first = w.t; if (a.race.car.crashes && b.race.car.crashes && first > 0) { wait += w.t - first; first = -1; return false; } });
      w.run(600);
      const ha = a.log.filter(e => e.k === 'hit'), hb = b.log.filter(e => e.k === 'hit'); n += Math.max(ha.length, hb.length); both += Math.min(ha.length, hb.length);
      assert.equal(ha.length, hb.length, `seed ${seed}: ${ha.length} і ${hb.length}`); assert(!c.log.some(e => e.k === 'hit') && !c.race.car.crashes);
      if (ha.length) assert(ha[0].name === 'Б' && hb[0].name === 'А');
    }
    assert(n >= 10, 'ударів ' + n); console.log(`удари на ${net.lag}–${net.lag + net.jitter} мс, втрати ${net.loss * 100}%: ${both} із ${n} в обох, різниця між вибухами ${(wait / n).toFixed(0)} мс`);
  }
}
for (const [hits, size, bold, track] of [[true, 4, false, 'classic'], [true, 6, true, 'serpent'], [false, 3, true, 'random']]) { // Цілий заїзд
  const w = world({ lag: 70, jitter: 60, loss: 0.08, seed: size }), ps = Array.from({ length: size }, (_, i) => w.add('гравець' + i, !i, { hits, track }));
  w.run(4000); ps.forEach((p, i) => { p.bold = bold; p.hug = 0.5 + i; }); ps[0].room.go(42); w.bytes = 0; const t0 = w.t;
  w.run(700000, () => !ps.every(p => p.race?.settled)); const sec = (w.t - t0) / 1000; w.run(1000);
  const tables = ps.map(p => p.race.table().map(r => [r.name, r.end.done, Math.round(r.end.d), r.crashes]));
  for (const t of tables) assert.deepEqual(t, tables[0]);
  const cans = ps.map(p => p.race.canBy.join()); assert(cans.every(c => c === cans[0]), 'каністри'); ps.forEach(p => p.race.canBy.forEach((id, i) => assert(p.race.car.cans >> i & 1)));
  const pairs = ps.flatMap(p => p.log.filter(e => e.k === 'hit').map(e => [p.name, e.name].sort().join('-'))), n = pairs.length / 2, count = {}; for (const k of pairs) count[k] = (count[k] || 0) + 1;
  const odd = Object.values(count).filter(k => k % 2).length; if (!hits) assert.equal(n, 0);
  assert(ps.every(p => !p.room.me.busy) && ps[0].room.canGo, 'можна починати новий');
  console.log(`${track}, ${size} гравців${bold ? ', не дивляться на суперників' : ''}: ${tables[0].map(r => r[1] ? `${(r[1] * TICK).toFixed(0)}с/${r[3]}` : `${(r[2] / LENGTH * 100).toFixed(0)}%/${r[3]}`).join(' ')} | зіткнень ${n}, непарних ${odd} | каністр ${ps[0].race.canBy.filter(Boolean).length} | ${(w.bytes * 8 / 1000 / sec / size).toFixed(0)} кбіт/с на гравця`);
}
{ // Хто стоїть або зник, той не тримає інших
  const w = world(), [a, b, c] = ['А', 'Б', 'В'].map((x, i) => w.add(x, !i)); w.run(4000); a.room.go(3); b.keys = () => 0; w.run(20000); w.kill(a); w.run(25000);
  assert(b.race.end.quit && c.race.rivals.get('p1').end && c.race.rivals.get('p0').end.lost && c.race.judge !== 'p0'); w.run(400000, () => !c.race.settled); w.run(500); assert(c.race.settled && b.race.settled); console.log('стоянка і зникнення: гаразд, місце того, хто доїхав:', c.race.place);
}
{ // Глядач бачить того, хто ще їде, там, де він є насправді, і знає його бензин
  const w = world({ lag: 70, jitter: 40, loss: 0.05 }), [a, b, c] = ['А', 'Б', 'В'].map((x, i) => w.add(x, !i)); w.run(4000); a.room.go(3); w.run(12000);
  a.race.car.d = LENGTH - 50; w.run(3000); assert(a.race.end.done && a.race.running.length === 2); b.race.car.fuel = FUEL * 0.4;
  const gap = ms => { let n = 0, sum = 0, max = 0, ticks = new Set(); w.run(ms, () => { const r = a.race.rivals.get(b.id), e = Math.abs(a.race.where(r).d - b.race.car.d); ticks.add(r.a.tick); if (b.race.car.crash || r.boom) return; n++; sum += e; max = Math.max(max, e); }); return { avg: sum / n, max, rate: ticks.size / ms * 1000 }; };
  const before = gap(6000); a.race.watch(b.id); w.run(500); const on = gap(6000); assert(Math.abs(a.race.eye.a.fuel - b.race.car.fuel) < FUEL * 0.02); a.race.watch(null); w.run(500); const off = gap(4000);
  console.log(`глядач: пакетів за секунду ${before.rate.toFixed(0)} → ${on.rate.toFixed(0)} → ${off.rate.toFixed(0)}, похибка місця ${on.avg.toFixed(2)} ряду, найбільша ${on.max.toFixed(1)}`); assert(on.rate > 11 && off.rate < 6 && on.avg < 1.5);
  a.race.watch(b.id); w.kill(b); w.run(3000); assert(a.race.eye.end.lost && a.race.running.length === 1); a.race.watch(c.id); c.race.car.d = LENGTH - 50; w.run(4000); assert(a.race.settled && !a.race.running.length);
}
{ // Спільні боти: у всіх ті самі, на тих самих місцях; ніхто не бачить бота, що виринає поруч або наздоганяє ззаду
  const w = world({ lag: 80, jitter: 60, loss: 0.08, seed: 3 }), ps = ['А', 'Б', 'В'].map((x, i) => w.add(x, !i)); w.run(4000); ps[0].room.go(11);
  let step3 = 0, same = 0, odd = 0, off = 0, side = 0, bad = 0, count = 0, ticks = 0; const met = ps.map(() => new Map());
  w.run(150000, () => {
    if (!ps.every(p => p.race)) return;
    if (++step3 % 500 === 0) { const c = ps[0].race.car; [1, 2].forEach(i => { const q = ps[i].race.car; if (!q.crash && !c.crash) Object.assign(q, { d: c.d - i * 5, v: c.v, delay: c.delay, x: c.x }); }); }      // тримаємо трійку разом
    const views = ps.map(p => p.race.pack.near(p.race.car.tick, p.race.car.d - 8, p.race.car.d + 30));
    ps.forEach((p, i) => { const c = p.race.car; if (c.v > 90) { ticks++; count += views[i].length; }
      for (const b of views[i]) { const y = b.d - c.d, o = met[i].get(b.n); if (o === undefined && y < 22 && y > -7 && step3 % 500 > 12) bad++; met[i].set(b.n, Math.min(y, o ?? 99)); } });
    for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
      const a = ps[i].race, b = ps[j].race; if (Math.abs(a.car.d - b.car.d) > 15 || a.car.v < 85 || b.car.v < 85) continue; const T = a.car.tick;
      const lo = Math.max(a.car.d, b.car.d) - 5, hi = Math.min(a.car.d, b.car.d) + 24;
      for (const q of a.pack.near(T, lo, hi)) { const z = b.pack.near(T, lo - 3, hi + 3).find(z => Math.abs(z.d - q.d) < 0.5 && z.color === q.color); if (z) { same++; side = Math.max(side, Math.abs(z.x - q.x)); } else odd++; }
    }
  });
  console.log(`спільні боти: поруч однакових ${same}, різних ${odd}, найбільша різниця вбік ${side.toFixed(2)}; на повному ходу на екрані в середньому ${(count / ticks).toFixed(2)}; появ посеред екрана ${bad}; аварій ${ps.map(p => p.race.car.crashes)}`);
  assert(same > 200 && odd < same * 0.05 && !bad);
  // Стою на дорозі бота: вибухає бот, в обох на екрані; наздогнав бота сам: вибухаю я
  const v = world({ lag: 80, jitter: 40 }), a = v.add('А', true), b = v.add('Б'); v.run(4000); a.room.go(2); a.keys = b.keys = () => 0; v.run(7000);
  const put = (d, x) => { for (const p of [a, b]) { const t = p.race.car.tick; p.race.pack.list = []; p.race.pack.add({ n: '9.1', t, d, s: 0, q: 4, c: 0 }, { tick: t, d: -999 }); p.race.pack.list[0].x = x; } };
  put(a.race.car.d - 45, a.race.car.x); v.run(2500); const [e, f] = [a, b].map(p => p.log.filter(q => q.k === 'pop').length);
  assert(e === 1 && f === 1 && !a.race.car.crashes && !b.race.car.crashes, `бот мав вибухнути: ${e} ${f}`);
  Object.assign(a.race.car, { d: 900, v: 99, delay: 512, move: 1, x: a.race.track.road(900).c }); a.race.pack.wait = [1e9, 1e9]; a.keys = () => GAS; put(925, a.race.car.x); v.run(1500); assert(a.race.car.crashes >= 1 && a.log.filter(q => q.k === 'pop').length === 1, 'гонщик мав вибухнути');
  // Дотик збоку: бот трохи нижче, вибухає він; трохи вище, вибухає водій
  for (const [y, who] of [[-1.5, 'бот'], [1.5, 'водій']]) {
    a.keys = () => 0; v.run(9000); const c = a.race.car, k = c.crashes, n = a.log.filter(q => q.k === 'pop').length; Object.assign(c, { d: 2000, v: 75, delay: 1400, move: 1, crash: 0, safe: 0, x: a.race.track.road(2000).c - 3 });
    a.keys = () => GAS | RIGHT; put(2000 + y, c.x + 5); v.run(500); const res = c.crashes > k ? 'водій' : a.log.filter(q => q.k === 'pop').length > n ? 'бот' : 'ніхто'; assert(res === who, `збоку ${y}: вибух ${res}`);
  }
  // Гонщик гальмує, а бот їде з тією самою швидкістю
  const bot = a.race.pack.list[0] ?? b.race.pack.list[0]; if (bot) { const t = a.race.car.tick; assert(Math.abs(a.race.pack.place(bot, t + 60) - a.race.pack.place(bot, t) - BOT_V) < 1e-6); }
  console.log('хто врізався, той і вибухає: гаразд');
  // Сам на трасі: складність така сама, як наодинці
  for (const track of ['classic', 'forest', 'river']) { const v = world({ seed: 2 }), a = v.add('А', true, { track }), b = v.add('Б'); b.keys = () => 0; v.run(4000); a.room.go(1); v.run(330000, () => !a.race?.end); console.log(`сам із спільними ботами, ${track}: ${(a.race.car.tick * TICK).toFixed(0)} с, аварій ${a.race.car.crashes}, обгонів ${a.race.car.passes}`); assert(a.race.car.passes > 100); }
}
{ // Бордюри вимкнено: жодної аварії об край, але тертися невигідно
  const run = (soft, keys) => { const t = makeTrack('classic', 1), c = newRacer(t, 0, soft); let n = 0; while (!over(c) && n < 60000) { step(c, keys(c, t), t); n++; } return c; };
  const mid = (c, t) => GAS | (t.road(c.d + 10).c > c.x + 0.5 ? RIGHT : t.road(c.d + 10).c < c.x - 0.5 ? LEFT : 0);
  const hard = run(false, () => GAS | RIGHT), rub = run(true, () => GAS | RIGHT), clean = run(true, mid);
  console.log(`бордюри: з ними ${hard.crashes} аварій; без них весь заїзд уздовж краю ${(rub.done * TICK).toFixed(0)} с, посередині ${(clean.done * TICK).toFixed(0)} с`); assert(hard.crashes > 5 && !rub.crashes && rub.done > clean.done * 1.05 && rub.done < clean.done * 1.15);
  const w = world(), a = w.add('А', true), b = w.add('Б', false); w.run(4000); a.room.rules({ walls: false }); w.run(1000); assert(b.room.walls === false); a.room.go(4); w.run(5000); assert(a.race.car.soft && b.race.car.soft);
}
console.log('усе гаразд');
