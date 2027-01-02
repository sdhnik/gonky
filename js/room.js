// Кімната й спільний заїзд. Не знає ні про екран, ні про те, чим саме передаються повідомлення:
// link = { id, send(msg, to?), fast(buf, to), close() } і події link.on = { join, leave, msg, fast }.
import { TICK, FUEL, LENGTH, CAR_W, CAR_H, CRASH_TIME, SEATS, COLORS } from './config.js';
import { makeTrack, random } from './track.js';
import { newRacer, step, over, crash, can } from './sim.js';
import { Pack } from './pack.js';

const PROTO = 3, LEAD = 3600;               // від команди «старт» до зеленого, мс
const NEAR = 4, FAR = 15, KEEP = 180;        // пакет раз на стільки тіків; скільки власних тіків пам'ятаємо
const SIZE = 22, CRASH = 1, SAFE = 2;

/* ---------- заїзд ---------- */
export class Race {
  constructor({ track, seats, me, t0, hits, walls = true, now, tag, link }) {
    Object.assign(this, { track, seats, me, t0, hits, walls, now, tag, link });
    this.events = []; this.canBy = []; this.end = null; this.eye = null; this.sent = new Map(); this.trail = new Array(KEEP);
    this.rivals = new Map();
    seats.forEach((s, i) => {
      const c = newRacer(track, i, !walls);
      if (s.id === me) { this.car = c; this.seat = s; }
      else this.rivals.set(s.id, { ...s, a: { tick: 0, d: c.d, x: c.x, v: 0, vx: 0, flags: SAFE, crashes: 0, fuel: FUEL }, path: [], ed: 0, ex: 0, boom: null, hit: -999, soft: false, end: null, heard: null });
    });
    this.prev = { ...this.car };
    this.pack = new Pack(track, random(track.seed * 31 + 7 * seats.findIndex(s => s.id === me) + tag), seats.findIndex(s => s.id === me));
  }
  get time() { return (this.now() - this.t0) / 1000 / TICK; }       // час заїзду в тіках, дробовий

  // Доганяє поточний час. Кнопки діють лише на свіжі тіки: поки вкладка спала, машина котилася
  pump(keys) {
    const c = this.car, goal = Math.floor(this.time);
    while (c.tick < goal) {
      this.prev = { ...c };
      step(c, goal - c.tick > 20 ? 0 : keys, this.track, this.pack); this.herd();
      if (this.prev.crash > 0 !== c.crash > 0) this.prev = { ...c };
      if (c.passes > this.prev.passes) this.events.push({ k: 'pass' });
      this.trail[c.tick % KEEP] = { tick: c.tick, d: c.d, x: c.x, off: c.crash > 0 || c.safe > 0 || !!c.done || !!c.empty };
      if (!this.end && (c.done || over(c))) this.finish();
    }
    if (c.tick <= 0) return;
    for (const r of this.rivals.values()) { this.sweep(r); this.silence(r); }
    this.cans(); this.tell();
  }
  // Спільні боти: рухаю тих, що є, і випускаю нових, якщо веду групу
  herd() {
    const c = this.car, live = [...this.rivals.values()].filter(r => !r.end && !r.gone).map(r => ({ id: r.id, ...this.where(r, true), v: r.a.flags & CRASH ? 0 : r.a.v }));
    if (c.struck !== null) { this.link.send({ k: 'pop', tag: this.tag, n: c.struck }); this.pop(c.struck); c.struck = null; }
    this.pack.advance(c.tick, c, this.end ? live : [...live, c]);
    const b = this.end ? null : this.pack.lead(c, this.me, live);
    if (b) { this.pack.add(b, c); this.link.send({ k: 'bot', tag: this.tag, ...b }); }
  }
  finish() {
    const c = this.car;
    this.end = { done: c.done, d: Math.min(c.d, LENGTH), crashes: c.crashes, quit: c.quit };
    this.link.send({ k: 'end', tag: this.tag, ...this.end }); this.events.push({ k: 'end', id: this.me });
  }

  /* Мій стан -> іншим: далеким рідше, щоб не займати канал */
  tell() {
    const c = this.car; let buf;
    for (const r of this.rivals.values()) {
      if (r.gone || this.end?.done && over(c)) continue;
      const last = this.sent.get(r.id) ?? -99, near = r.eye || Math.abs(r.a.d - c.d) < 120;
      const turn = (c.crash > 0) !== this.told;                       // про аварію кажемо відразу
      if (!turn && c.tick - last < (near ? NEAR : FAR)) continue;
      if (!buf) {
        buf = new ArrayBuffer(SIZE); const v = new DataView(buf);
        v.setUint8(0, this.tag); v.setUint8(1, (c.crash > 0 ? CRASH : 0) | (c.safe > 0 ? SAFE : 0)); v.setUint16(2, c.tick);
        [c.d, c.x, c.v, c.vx].forEach((n, i) => v.setFloat32(4 + i * 4, n)); v.setUint8(20, c.crashes); v.setUint8(21, Math.ceil(Math.max(0, c.fuel) / FUEL * 255));
      }
      this.sent.set(r.id, c.tick); this.link.fast(buf, r.id);
    }
    this.told = c.crash > 0;
  }
  heard(id, buf) {
    const r = this.rivals.get(id), v = new DataView(buf);
    if (!r || buf.byteLength !== SIZE || v.getUint8(0) !== this.tag) return;
    const f = i => v.getFloat32(4 + i * 4), p = { tick: v.getUint16(2), flags: v.getUint8(1), d: f(0), x: f(1), v: f(2), vx: f(3), crashes: v.getUint8(20), fuel: v.getUint8(21) / 255 * FUEL };
    if (p.tick <= r.a.tick || ![p.d, p.x, p.v, p.vx].every(Number.isFinite)) return;     // запізнілий або зіпсований пакет
    const was = this.where(r);
    if (p.flags & CRASH && !(r.a.flags & CRASH) && !r.boom) { r.boom = { at: this.now(), d: p.d, x: p.x }; if (Math.abs(p.d - this.seen.d) < 32) this.events.push({ k: 'boom', id }); }
    r.path.push(r.a, p); r.a = p; r.heard = this.now();
    if (r.end?.lost) r.end = null;
    const is = this.where(r, true); r.ed = was.d - is.d; r.ex = was.x - is.x;
    if (Math.abs(r.ed) > 25) r.ed = r.ex = 0;                          // далеко: просто ставимо на місце
  }

  /* Де суперник зараз. Пакет завжди трохи старий, тому продовжуємо його рух до цієї миті */
  where(r, raw) {
    const p = r.a, age = Math.max(-0.2, Math.min(0.6, (this.time - p.tick) * TICK)), d = p.d + p.v * age;
    const road = this.track.road(d), room = road.h - CAR_W / 2 + 0.35, x = p.x + p.vx * Math.min(0.15, age);
    return { d: d + (raw ? 0 : r.ed), x: Math.max(road.c - room, Math.min(road.c + room, x)) + (raw ? 0 : r.ex) };
  }
  calm(dt) { const k = Math.exp(-dt / 0.09); for (const r of this.rivals.values()) { r.ed *= k; r.ex *= k; } }
  /* Суперники для малювання */
  others() {
    const out = [];
    for (const r of this.rivals.values()) {
      if (r.end || r.gone) continue;
      const since = r.boom ? (this.now() - r.boom.at) / 1000 : 9, down = r.a.flags & CRASH;
      if (since > CRASH_TIME && !down) r.boom = null;
      if (r.boom) { if (since < CRASH_TIME) out.push({ d: r.boom.d, x: r.boom.x, color: r.color, crash: Math.max(0.01, since / CRASH_TIME) }); continue; }
      if (down) continue;
      out.push({ ...this.where(r), vx: r.a.vx, color: r.color, name: r.name, ghost: !this.hits || !!(r.a.flags & SAFE) || (this.time - r.a.tick) * TICK > 1 });
    }
    return out;
  }

  /* Глядач: після свого фінішу дивимося очима того, хто ще їде. Просимо інших слати стан частіше, бо ми для них далеко */
  get running() { return this.table().filter(x => !x.me && !x.end); }
  watch(id) {
    if (!this.end) return;
    if (!!id !== !!this.eye) this.link.send({ k: 'eye', tag: this.tag, on: !!id });
    this.eye = id ? this.rivals.get(id) : null;
  }
  get seen() { const r = this.eye; return r ? { d: this.where(r).d, v: r.a.flags & CRASH ? 0 : r.a.v } : this.car; }
  pop(n) { const w = this.pack.pop(n, this.car.tick); if (w && Math.abs(w.d - this.seen.d) < 32) this.events.push({ k: 'pop' }); }
  // Боти на екрані; глядач бачить усіх
  bots(tick, d) { return [...this.pack.near(tick, d - 25, d + 45, !!this.eye), ...this.pack.wrecks(tick)]; }

  /* Зіткнення. Порівнюємо не картинку, а справжні шляхи обох машин у той самий тік:
     свій пам'ятаю, суперників надіслав він сам. Тому обидва комп'ютери доходять одного висновку. */
  sweep(r) {
    while (r.path.length) {
      const [p, q] = r.path;
      if (q.tick > this.car.tick) return;
      r.path.splice(0, 2);
      const n = q.tick - p.tick;
      if (!this.hits || n > 40 || r.end || this.end) continue;
      for (let t = p.tick + 1; t <= q.tick; t++) {
        const o = this.trail[t % KEEP]; if (!o || o.tick !== t) continue;
        const k = (t - p.tick) / n, dd = p.d + (q.d - p.d) * k - o.d, dx = p.x + (q.x - p.x) * k - o.x;
        if (Math.abs(dd) >= CAR_H * 0.92 || Math.abs(dx) >= CAR_W * 0.9) { r.soft = false; continue; }
        if (o.off || p.flags || q.flags) { r.soft = true; continue; }   // під захистом: рахуватимемо, коли роз'їдуться
        if (r.soft) continue;
        this.link.send({ k: 'hit', tag: this.tag, tick: t }, r.id); this.clash(r, t); r.path = []; return;
      }
    }
  }
  clash(r, tick) {
    if (Math.abs(tick - r.hit) < 90) return;                            // те саме зіткнення, помічене обома
    const w = this.where(r), c = this.car;
    r.hit = tick; r.boom = { at: this.now(), d: w.d, x: w.x }; r.path = []; r.soft = false;
    if (!c.crash && !c.safe && !c.done && !c.empty) { crash(c, true); this.prev = { ...c }; this.events.push({ k: 'hit', id: r.id, name: r.name }); }
  }

  /* Каністра дістається першому; розсуджує один комп'ютер: перший у списку, хто на зв'язку */
  get judge() { return this.seats.find(s => s.id === this.me || !this.rivals.get(s.id).gone).id; }
  cans() {
    const c = this.car;
    this.track.cans.forEach((_, i) => {
      if (!(c.took >> i & 1) || this.canBy[i]) return;
      if (this.judge === this.me) this.award(i, this.me);
      else if (!(this.asked?.[i] > c.tick - 40)) { (this.asked ??= [])[i] = c.tick; this.link.send({ k: 'can', tag: this.tag, i }, this.judge); }
    });
  }
  award(i, id) { if (!this.canBy[i]) { this.link.send({ k: 'took', tag: this.tag, i, id }); this.take(i, id); } }
  take(i, id) {
    if (this.canBy[i]) return;
    this.canBy[i] = id; can(this.car, i, id === this.me); this.events.push({ k: 'can', mine: id === this.me, name: this.rivals.get(id)?.name });
  }

  message(id, m) {
    const r = this.rivals.get(id); if (!r || m.tag !== this.tag) return;
    if (m.k === 'hit' && this.hits && Number.isFinite(m.tick) && !this.end) this.clash(r, m.tick);
    if (m.k === 'eye') r.eye = !!m.on;
    if (m.k === 'bot' && [m.t, m.d, m.q].every(Number.isFinite)) this.pack.add({ n: String(m.n), t: m.t, d: m.d, s: m.s ? 1 : 0, q: Math.max(2, Math.min(9, m.q)), c: m.c ? 1 : 0 }, this.car);
    if (m.k === 'pop') this.pop(String(m.n));
    if (m.k === 'can' && this.track.cans[m.i]) { if (this.canBy[m.i]) this.link.send({ k: 'took', tag: this.tag, i: m.i, id: this.canBy[m.i] }, id); else if (this.judge === this.me) this.award(m.i, id); }
    if (m.k === 'took' && this.track.cans[m.i]) this.take(m.i, m.id);
    if (m.k === 'end' && !(r.end && !r.end.lost)) { r.end = { done: +m.done || 0, d: +m.d || 0, crashes: +m.crashes || 0, quit: +m.quit || 0 }; this.events.push({ k: 'end', id, name: r.name, done: r.end.done }); }
  }
  lose(r) { if (!r.end) { r.end = { lost: 1, done: 0, d: r.a.d, crashes: r.a.crashes }; this.events.push({ k: 'lost', id: r.id, name: r.name }); } }
  silence(r) { if (!r.end && this.now() - Math.max(this.t0, r.heard ?? 0) > 30000) this.lose(r); }
  leave(id) { const r = this.rivals.get(id); if (r) { r.gone = true; this.lose(r); } }

  table() {
    const mine = { ...this.seat, me: true, end: this.end, d: Math.min(this.car.d, LENGTH), crashes: this.car.crashes };
    const all = [mine, ...[...this.rivals.values()].map(r => ({ id: r.id, name: r.name, color: r.color, end: r.end, d: Math.min(LENGTH, r.end ? r.end.d : this.where(r, true).d), crashes: r.end ? r.end.crashes : r.a.crashes }))];
    return all.sort((a, b) => (a.end?.done || 1e9) - (b.end?.done || 1e9) || b.d - a.d || (a.id < b.id ? -1 : 1));
  }
  get place() { return this.table().findIndex(r => r.me) + 1; }
  get settled() { return !!this.end && [...this.rivals.values()].every(r => r.end); }
}

/* ---------- кімната ---------- */
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n);

export class Room {
  // stage: join (шукаємо) | open | none (нікого немає) | full | old (різні версії гри)
  constructor({ link, name, color, create, track = 'classic', hits = true, walls = true, now = () => performance.now(), change = () => {}, start = () => {}, wait = 20000 }) {
    Object.assign(this, { link, now, change, start, hits, walls, wait, track });
    this.id = link.id; this.me = { id: this.id, name: clean(name, 10) || 'Гість', color, ready: false, busy: false };
    this.seats = []; this.peers = new Set(); this.host = null; this.race = null; this.off = 0; this.rtt = Infinity; this.since = now(); this.pinged = -1e9; this.pings = 0;
    this.stage = create ? 'open' : 'join';
    if (create) { this.host = this.id; this.seats = [this.me]; }
    Object.assign(link.on, {
      join: id => { this.peers.add(id); link.send({ k: 'hi', v: PROTO, ...this.card() }, id); if (this.isHost) this.publish(id); },
      leave: id => this.left(id), msg: (id, m) => this.message(id, m), fast: (id, b) => this.race?.heard(id, b)
    });
  }
  card() { const { name, color, ready, busy } = this.me; return { name, color, ready, busy }; }
  get isHost() { return this.host === this.id; }
  get busy() { return this.seats.some(s => s.busy); }
  get canGo() { return this.isHost && this.seats.length > 1 && !this.busy; }

  publish(to) { this.link.send({ k: 'room', v: PROTO, host: this.id, seats: this.seats, track: this.track, hits: this.hits, walls: this.walls }, to); }
  seat(id, m) {                                                    // лише в господаря кімнати
    let s = this.seats.find(q => q.id === id);
    if (!s) {
      if (this.seats.length >= SEATS) { this.link.send({ k: 'full' }, id); return; }
      this.seats.push(s = { id });
    }
    const taken = new Set(this.seats.filter(q => q !== s).map(q => q.color));
    const color = COLORS[m.color] && !taken.has(m.color) ? m.color : COLORS[s.color] ? s.color : Object.keys(COLORS).find(c => !taken.has(c));
    Object.assign(s, { name: clean(m.name, 10) || 'Гість', color, ready: !!m.ready, busy: !!m.busy });
    this.publish(); this.change();
  }
  // Мої зміни: колір, готовність, чи ще їду
  set(patch) {
    Object.assign(this.me, patch);
    if (this.isHost) this.seat(this.id, this.me);
    else { this.link.send({ k: 'me', ...this.card() }, this.host ?? undefined); this.change(); }
  }
  rules(patch) { if (this.isHost) { Object.assign(this, patch); this.publish(); this.change(); } }
  recolor() {                                                      // наступна вільна машина
    const all = Object.keys(COLORS), taken = this.seats.filter(s => s.id !== this.id).map(s => s.color);
    let i = all.indexOf(this.me.color); do i = (i + 1) % all.length; while (taken.includes(all[i]));
    this.set({ color: all[i] });
  }

  go(seed = 1 + Math.floor(Math.random() * 1e6)) {
    if (!this.canGo) return;
    const seats = this.seats.map(({ id, name, color }) => ({ id, name, color }));
    for (let i = seats.length - 1, r = seed; i > 0; i--) { r = Math.imul(r, 48271) >>> 1; const j = r % (i + 1);[seats[i], seats[j]] = [seats[j], seats[i]]; }   // місця на старті за жеребом
    for (const s of this.seats) Object.assign(s, { ready: false, busy: true });
    const m = { k: 'go', tag: 1 + (((this.race?.tag ?? 0) + 1) % 250), at: this.now() + LEAD, seed, track: this.track, hits: this.hits, walls: this.walls, seats };
    this.publish(); this.link.send(m); this.begin(m, m.at);
  }
  begin(m, t0) {
    if (!m.seats.some(s => s.id === this.id)) { this.change(); return; }
    Object.assign(this.me, { ready: false, busy: true });
    this.race = new Race({ track: makeTrack(m.track, m.seed), seats: m.seats, me: this.id, t0, hits: m.hits, walls: m.walls !== false, now: this.now, tag: m.tag, link: this.link });
    for (const s of m.seats) if (s.id !== this.id && !this.peers.has(s.id)) this.race.leave(s.id);
    this.start(this.race);
  }

  message(id, m) {
    if (!m || typeof m !== 'object') return;
    switch (m.k) {
      case 'hi': if (this.isHost) { if (m.v !== PROTO) this.link.send({ k: 'old' }, id); else this.seat(id, m); } break;
      case 'me': if (this.isHost) this.seat(id, m); break;
      case 'room': {
        if (m.v !== PROTO) { this.stage = 'old'; this.change(); break; }
        if (this.isHost && this.id < id) { this.publish(id); break; }   // двоє створили той самий код: лишається один
        if (!Array.isArray(m.seats)) break;
        const fresh = this.host !== id;
        this.host = id; this.hits = !!m.hits; this.walls = m.walls !== false; this.track = m.track;
        this.seats = m.seats.slice(0, SEATS).filter(s => COLORS[s.color]).map(s => ({ id: s.id, name: clean(s.name, 10), color: s.color, ready: !!s.ready, busy: !!s.busy }));
        const mine = this.seats.find(s => s.id === this.id);
        if (fresh) { this.rtt = Infinity; this.pings = 0; this.pinged = -1e9; if (!mine) this.link.send({ k: 'hi', v: PROTO, ...this.card() }, id); }
        if (mine) { this.me.color = mine.color; this.stage = 'open'; }
        this.change(); break;
      }
      case 'full': case 'old': if (this.stage === 'join') { this.stage = m.k; this.change(); } break;
      case 'ping': this.link.send({ k: 'pong', n: m.n, t: this.now() }, id); break;
      case 'pong': { const t = this.now(), rtt = t - m.n; if (id === this.host && rtt < this.rtt) { this.rtt = rtt; this.off = m.t + rtt / 2 - t; } break; }
      case 'go': if (id === this.host && !(this.race && !this.race.end)) this.begin(m, m.at - this.off); break;
      default: this.race?.message(id, m);
    }
  }
  left(id) {
    this.peers.delete(id); this.race?.leave(id);
    const was = this.seats.length; this.seats = this.seats.filter(s => s.id !== id);
    if (id === this.host) {                                        // господар пішов: кімната переходить наступному
      this.host = this.seats[0]?.id ?? null;
      if (this.isHost) { Object.assign(this.me, { ready: false }); this.publish(); }
      this.rtt = Infinity; this.pings = 0;
    } else if (this.isHost && this.seats.length < was) this.publish();
    this.change();
  }
  // Викликати кілька разів на секунду
  update() {
    const t = this.now();
    if (this.stage === 'join' && t - this.since > this.wait) { this.stage = 'none'; this.change(); }
    if (this.host && !this.isHost && t - this.pinged > (this.pings < 8 ? 150 : 4000)) { this.pinged = t; this.pings++; this.link.send({ k: 'ping', n: t }, this.host); }
    if (this.race?.end && this.me.busy) this.set({ busy: false });
  }
  close() { this.link.close(); this.race = null; }
}
