import { TICK, LENGTH, SY, VMAX, KMH, COLORS, CRASH_TIME, FUEL, PASS } from './config.js';
import { makeTrack, outline, TRACKS } from './track.js';
import { newCar, step, score, bonus, over, traffic } from './sim.js';
import { View, sprite, CAN, CAN_FILL } from './render.js';
import { Input } from './input.js';
import { Lobby, part as share, clock } from './lobby.js';
import { newCode, readCode } from './link.js';
import { Sound } from './sound.js';

const $ = id => document.getElementById(id), all = s => [...document.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const save = (k, v) => { try { localStorage.setItem('gonky.' + k, v); } catch {} };
const load = k => { try { return localStorage.getItem('gonky.' + k); } catch { return null; } };

const view = new View($('game')), input = new Input($('pads')), sheet = $('sheet');
const sound = new Sound({ off: 0, half: 0.5 }[load('sound')] ?? 1);
let color = COLORS[load('car')] ? load('car') : 'red';
let level = TRACKS[load('track')] ? load('track') : 'classic';
const record = id => Number(load('best2.' + id)) || 0;
let best = record(level);
let track = makeTrack(level, 1), car = newCar(track), prev = { ...car };
let phase = 'start';               // start | lights | drive | pause | over
let lights = 0, late = 0, last = 0, demo = 0, lift = 9;
let grid = [], notes = [];           // суперники на старті та написи «+100»
let watching = null;                // за ким дивимося після свого фінішу (номер гравця)
let multi = null;                   // спільний заїзд (Race) або null, коли їдеш сам

/* ---------- статичні деталі ---------- */
{
  const L = { Г: ['#####', '#', '#', '#', '#', '#', '#'], О: [' ###', '#   #', '#   #', '#   #', '#   #', '#   #', ' ###'], Н: ['#   #', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'], К: ['#   #', '#  #', '# #', '##', '# #', '#  #', '#   #'], И: ['#   #', '#   #', '#  ##', '# # #', '##  #', '#   #', '#   #'] };
  let dots = '';
  for (let y = 0; y < 7; y++) [...[...'ГОНКИ'].map(c => L[c][y].padEnd(5)).join(' ')].forEach((c, x) => { if (c !== ' ') dots += `M${x} ${y}h1v1h-1z`; });
  $('logo').innerHTML = `<svg viewBox="0 0 29 7" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="${dots}"/></svg>`;

  const path = {};
  CAN.forEach((ln, y) => [...ln].forEach((k, x) => { if (k !== '.') path[k] = (path[k] || '') + `M${x} ${y}h1v1h-1z`; }));
  for (const c of all('.can')) c.innerHTML = Object.keys(path).map(k => `<path fill="${CAN_FILL[k]}" d="${path[k]}"/>`).join('');

  for (const b of all('[data-fuel]')) b.innerHTML = '<i></i>'.repeat(14);
  for (const b of all('[data-revs]')) b.innerHTML = Array.from({ length: 18 }, (_, i) => `<i style="height:${24 + i * 4.4}%"></i>`).join('');
}

/* ---------- звук ---------- */
function speaker() {
  for (const b of all('[data-sound]')) {
    const k = sound.live ? sound.level : 0;
    b.setAttribute('aria-label', `Звук: ${k * 100}%`); b.title = `Звук: ${k * 100}% (M)`;
    b.innerHTML = `<svg width="26" height="18" viewBox="0 0 13 9" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M0 3h2v3H0zM2 2h2v5H2zM4 1h1v7H4zM5 0h1v9H5z${k ? 'M8 3h1v3H8z' : ''}${k === 1 ? 'M10 1h1v1h-1zM11 2h1v5h-1zM10 7h1v1h-1z' : ''}"/>${k ? '' : '<path fill="#ff5238" d="M8 2h1v1H8zM9 3h1v1H9zM10 4h1v1h-1zM11 5h1v1h-1zM12 6h1v1h-1zM12 2h1v1h-1zM11 3h1v1h-1zM9 5h1v1H9zM8 6h1v1H8z"/>'}</svg>`;
  }
}
function mute() { save('sound', { 0: 'off', 0.5: 'half', 1: 'on' }[sound.toggle()]); speaker(); }
for (const b of all('[data-sound]')) b.onclick = e => { mute(); if (e.detail) b.blur(); };      // щоб пробіл далі був газом
for (const t of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(t, e => { if (e.code !== 'KeyM' && !e.target.closest?.('[data-sound]')) sound.wake(); }, true);
addEventListener('keydown', e => { if (e.code === 'KeyM' && !e.repeat && e.target.tagName !== 'INPUT') mute(); });
sound.changed = speaker; speaker();
sound.wake();                        // де браузер уже довіряє сайту, музика почнеться сама

// Усе, що чути в заїзді, випливає зі зміни стану машини: однаково для гри наодинці й з друзями
let ear = {};
const buzz = p => { try { if (document.body.classList.contains('touch')) navigator.vibrate?.(p); } catch {} };
function listen(driving) {
  if (watching) {                     // чуємо двигун того, за ким стежимо
    const v = multi.seen.v; sound.engine(v > 1 ? Math.max(0x200, Math.min(0x4000, (SY / v - 0.0201) * 2.5e6 / 24)) : null); return;
  }
  const bars = Math.ceil(car.fuel / FUEL * 14), now = { car, lamp: phase === 'lights' ? +$('lights').dataset.n || 0 : phase === 'drive' ? 4 : 0, crash: car.crash > 0, passes: car.passes, cans: car.fuel, bars, done: !!car.done, empty: !!car.empty && !car.done };
  const was = ear; ear = now;
  sound.engine(driving && car.v > 0 && !car.crash && !car.done ? car.delay : null);
  if (was.car !== car) { if (now.lamp < 4) sound.lamp(now.lamp); return; }
  if (now.lamp !== was.lamp && was.lamp < 4) { if (now.lamp === 4) sound.cue('go'); else sound.lamp(now.lamp); }
  if (now.crash && !was.crash) { sound.cue('crash'); buzz([90, 40, 180]); }
  if (now.passes > was.passes) sound.cue('pass');
  if (now.cans > was.cans) { sound.cue('can'); buzz(40); }
  else if (bars < was.bars && bars <= 3 && !now.empty) sound.cue('low');
  if (now.done && !was.done) sound.cue('finish');
  if (now.empty && !was.empty) sound.cue('empty');
}

const copy = c => { const s = sprite(c), n = document.createElement('canvas'); n.width = 13; n.height = 19; n.getContext('2d').drawImage(s, 0, 0); return n; };
function garage() {
  $('cars').replaceChildren(...Object.keys(COLORS).map(c => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', COLORS[c][3]); b.setAttribute('aria-pressed', c === color);
    b.append(copy(c));
    b.onclick = () => { color = c; save('car', c); for (const o of $('cars').children) o.setAttribute('aria-pressed', o === b); };
    return b;
  }));
}

/* Траса: назва, рекорд і контур одного кола, намальований так, як він іде під колесами */
function paintTrack(box, id, note = '') {
  box.querySelector('b').textContent = TRACKS[id].name; box.querySelector('span').textContent = note;
  const cv = box.querySelector('canvas'), g = cv.getContext('2d'), o = outline(id), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  if (!o) { g.fillStyle = '#e4e4ea'; g.font = '32px VGA, monospace'; g.textBaseline = 'middle'; g.fillText('щоразу нова', 0, H / 2 + 2); return; }
  const line = n => { g.beginPath(); o.keys.forEach((k, i) => g.lineTo(k[0] / o.length * W, (k[n] - 5) / 30 * H)); g.lineTo(W, (o.keys[0][n] - 5) / 30 * H); return g; };
  g.fillStyle = '#48484d'; g.beginPath();
  o.keys.forEach(k => g.lineTo(k[0] / o.length * W, (k[1] - 5) / 30 * H)); g.lineTo(W, (o.keys[0][1] - 5) / 30 * H); g.lineTo(W, (o.keys[0][2] - 5) / 30 * H);
  [...o.keys].reverse().forEach(k => g.lineTo(k[0] / o.length * W, (k[2] - 5) / 30 * H)); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 2;
  for (const n of [1, 2]) line(n).stroke();
}
function choose(id) { level = id; save('track', id); best = record(id); paintTrack($('tracks'), id, best ? 'рекорд ' + best : ''); }
for (const b of $('tracks').querySelectorAll('[data-turn]')) b.onclick = () => { const ids = Object.keys(TRACKS); choose(ids[(ids.indexOf(level) + +b.dataset.turn + ids.length) % ids.length]); };

/* ---------- прилади: чіпаємо DOM лише коли значення змінилося ---------- */
const shown = {};
const set = (k, v, fn) => { if (shown[k] !== v) { shown[k] = v; fn(v); } };
const text = (sel, v) => { for (const e of all(sel)) e.textContent = v; };
function gauges() {
  const g = watching ? { v: multi.seen.v, fuel: multi.eye.a.fuel } : car;
  set('score', String(score(car)).padStart(5, '0'), v => text('[data-score]', v));
  set('best', String(best), v => text('[data-best]', v));
  set('speed', Math.round(g.v * KMH), v => text('[data-speed]', v));
  set('revs', Math.round(g.v / VMAX * 18), v => { for (const b of all('[data-revs]')) [...b.children].forEach((i, n) => { i.style.background = n >= v ? '' : n > 14 ? '#ff5238' : n > 9 ? '#ffd83a' : '#6fe05a'; }); });
  set('fuel', Math.ceil(g.fuel / FUEL * 14), v => { for (const b of all('[data-fuel]')) [...b.children].forEach((i, n) => { i.style.background = n >= v ? '' : n < 3 ? '#ff5238' : n < 6 ? '#ffd83a' : '#6fe05a'; }); });
  if (multi) {
    const star = watching ?? multi.me;
    set('place', multi.table().findIndex(x => x.id === star) + 1, v => text('[data-place]', v));
    for (const [id, pins] of markers) {
      const o = multi.rivals.get(id), at = id === multi.me ? car.d : o.end?.done || o.gone ? -1 : o.a.d;
      set('map' + id, Math.round(Math.max(-1, Math.min(1, at / LENGTH)) * 400) / 400, t => {
        pins.forEach(c => { c.hidden = t < 0 && id !== multi.me && at < -20; }); t = Math.max(0, t); pins[0].style.bottom = `calc(26px + (100% - 54px) * ${t})`; pins[1].style.left = `calc(30px + (100% - 50px) * ${t})`;
      });
      if (o ? o.end?.done || o.gone : watching) pins.forEach(c => { c.hidden = true; });
      if (id === star) set('me', Math.round(Math.max(0, Math.min(1, at / LENGTH)) * 400) / 400, t => { document.querySelector('.me').style.bottom = `calc(38px + (100% - 78px) * ${t})`; });
    }
  } else set('map', Math.round(Math.max(0, Math.min(1, car.d / LENGTH)) * 400) / 400, t => {
    const up = `calc(26px + (100% - 54px) * ${t})`;
    const [tall, flat] = all('[data-map]').map(m => m.firstChild);
    tall.style.left = '32px'; tall.style.bottom = up;
    flat.style.left = `calc(30px + (100% - 50px) * ${t})`; flat.style.top = '50%';
    document.querySelector('.me').style.bottom = `calc(38px + (100% - 78px) * ${t})`;
  });
}

/* ---------- екрани ---------- */
function screen(name) { document.body.dataset.screen = name; stayAwake(); if ((name === 'start') !== sound.want) sound.music(name === 'start'); layout(); }
function layout() {
  const w = innerWidth, h = innerHeight, touch = matchMedia('(pointer: coarse)').matches;
  document.body.classList.toggle('wide', w >= 860 && w > h && h > 500);
  document.body.classList.toggle('short', h <= 500 && w > h);
  document.body.classList.toggle('touch', touch);
  const race = document.body.dataset.screen === 'race', wide = document.body.classList.contains('wide');
  document.body.style.setProperty('--hud', (wide ? 0 : $('hud').offsetHeight) + 'px');
  const box = $('stage').getBoundingClientRect();
  const top = race && !wide ? $('hud').offsetHeight : 0;
  const bottom = race && watching ? $('watch').offsetHeight + (wide ? 32 : 0) : race && touch && !wide && !document.body.classList.contains('short') ? $('pads').offsetHeight : 0;
  view.resize(box.width, box.height, top, bottom);
}
const part = () => share(car.d);

let markers = new Map();
// Спільний заїзд: світлофор і годинник у всіх однакові
function together(game) {
  unwatch(); multi = game; track = game.track; view.use(track); car = game.car; prev = game.prev;
  markers = new Map(game.seats.map((s, i) => [s.id, all('[data-map]').map((m, flat) => { const c = copy(s.color); if (flat) c.style.top = game.seats.length < 3 ? '50%' : i % 2 ? '78%' : '28%'; else c.style.left = game.seats.length < 3 ? ['20px', '44px'][i] : ['12px', '32px', '52px'][i % 3]; return c; })]));
  all('[data-map]').forEach((m, k) => m.replaceChildren(...[...markers].filter(([id]) => id !== game.me).map(([, c]) => c[k]), markers.get(game.me)[k]));
  for (const k in shown) delete shown[k];
  text('[data-of]', game.seats.length); grid = []; notes = []; lift = 9;
  input.clear(); input.active = true; if (sheet.open) sheet.close();
  document.body.classList.add('multi'); screen('race'); phase = 'lights'; $('lights').hidden = false; $('lights').dataset.n = 0;
  document.activeElement?.blur();
}
function toRoom() {
  unwatch();
  phase = 'room'; input.active = false; input.clear(); $('lights').hidden = true; if (sheet.open) sheet.close();
  document.body.classList.remove('multi'); multi = null; track = makeTrack('classic'); view.use(track); demo = 900; screen('room'); lobby.show();
}
const lobby = new Lobby({ copy, paint: paintTrack, start: together, leave: home, cue: k => sound.cue(k) });

function race(state) {
  const seed = state?.seed ?? 1 + Math.floor(Math.random() * 1e6);
  if (state?.id) level = state.id;
  best = record(level);
  track = makeTrack(level, seed); view.use(track);
  car = state?.car ?? newCar(track); prev = { ...car };
  for (const m of all('[data-map]')) m.replaceChildren(copy(color));
  for (const k in shown) delete shown[k];
  input.clear(); input.active = true; late = 0; lift = 9; notes = [];
  grid = state ? [] : Object.keys(COLORS).filter(c => c !== color).map((c, i) => ({ color: c, x: car.x + [-5.6, 5.6, -5.6, 0, 5.6][i], d: car.d + [0, 0, 5.2, 5.2, 5.2][i], v: 0 }));
  if (sheet.open) sheet.close();
  screen('race');
  if (state) pause();
  else { phase = 'lights'; lights = 0; $('lights').hidden = false; $('lights').dataset.n = 0; }
  document.activeElement?.blur();
}
function home() {
  unwatch(); multi = null; document.body.classList.remove('multi'); phase = 'start'; input.active = false; input.clear(); $('lights').hidden = true;
  if (sheet.open) sheet.close();
  track = makeTrack('classic'); view.use(track); choose(level); demo = 40;
  screen('start');
}
function rows(list) {
  $('sheet-rows').replaceChildren(...list.map(([a, b]) => { const d = document.createElement('div'), t = document.createElement('dt'), v = document.createElement('dd'); t.textContent = a; v.textContent = b; d.append(t, v); return d; }));
}
const title = t => { $('sheet-title').textContent = t; $('sheet-title').className = t.length > 9 ? 'long' : ''; };
let opened = 0, before = 'drive';
function show() { if (!multi) $('eye').hidden = true; sheet.showModal(); sheet.scrollTop = 0; opened = performance.now(); $('sheet-title').focus(); }
function pause() {
  if (phase !== 'drive' && phase !== 'lights') return;
  if (multi) { input.clear(); input.active = false; results(); return; }
  before = phase; phase = 'pause'; input.clear(); input.active = false;
  title('Пауза'); $('sheet-label').textContent = 'рахунок';
  $('sheet-best').textContent = ''; $('sheet-score').textContent = score(car);
  rows([['проїхав', part()], ['час', clock(car.tick * TICK)], ['обгони', car.passes], ['аварії', car.crashes]]);
  $('sheet-go').textContent = 'Далі'; $('sheet-back').textContent = 'В гараж'; show();
}
/* Меню і фініш спільного заїзду: одна таблиця, що оновлюється наживо */
function results() {
  const e = multi.end, place = multi.place;
  title(!e ? 'Заїзд триває' : e.done ? (place === 1 ? 'Перемога!' : place + '-е місце') : e.quit ? 'Стояв задовго' : 'Бензин скінчився');
  $('table').replaceChildren(...lobby.table(multi)); seen = performance.now();
  $('sheet-go').textContent = e ? 'Ще раз' : 'Далі'; $('sheet-back').textContent = e ? 'В гараж' : 'Вийти';
  $('eye').hidden = !e || !multi.running.length;
  if (!sheet.open) show();
}

/* ---------- глядач ---------- */
let hold = 0;                        // скільки ще тримати камеру на тому, хто щойно фінішував
function look(id) {
  const r = multi?.rivals.get(id); if (!r) return;
  watching = id; multi.watch(id); hold = 1.6; notes = []; lift = 9 * (1 - r.a.v / VMAX);
  const b = document.createElement('b'); b.textContent = r.name; $('watch-who').replaceChildren(copy(r.color), b); text('.me', r.name);
  delete shown.me; delete shown['map' + multi.me];
  document.body.classList.add('watching'); layout();
}
function unwatch() {
  if (!watching) return;
  multi?.watch(null); watching = null; delete shown.me; if (multi) delete shown['map' + multi.me];
  text('.me', 'ти'); sound.engine(null); document.body.classList.remove('watching'); layout();
}
function turn(step) {
  const ids = multi.running.map(x => x.id), i = ids.indexOf(watching);
  if (ids.length) look(ids[i < 0 ? 0 : (i + step + ids.length) % ids.length]);
}
$('eye').onclick = () => { const first = multi.running[0]; if (first) { sheet.close(); look(first.id); document.activeElement?.blur(); } };
$('watch-prev').onclick = () => turn(-1);
$('watch-next').onclick = () => turn(1);
$('watch-back').onclick = () => { unwatch(); results(); };
addEventListener('keydown', e => {
  if (!watching || sheet.open) return;
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') turn(-1); else if (e.code === 'ArrowRight' || e.code === 'KeyD') turn(1); else if (e.code === 'Escape' && !e.repeat) $('watch-back').click(); else return;
  e.preventDefault();
});
let seen = 0;
function resume() {
  if (multi) { sheet.close(); input.active = true; document.activeElement?.blur(); return; }
   sheet.close(); phase = before; input.active = true; document.activeElement?.blur(); }
function finish() {
  phase = 'over'; input.active = false; input.clear();
  const s = score(car), fresh = s > best, was = best;
  if (fresh) { best = s; save('best2.' + level, s); }
  title(car.done ? 'Фініш!' : 'Бензин скінчився'); $('sheet-label').textContent = fresh ? 'новий рекорд' : 'рахунок';
  $('sheet-best').textContent = was ? (fresh ? 'був ' : 'рекорд ') + was : ''; $('sheet-score').textContent = s;
  rows(car.done ? [
    ['відстань', Math.floor(LENGTH / SY)],
    [`обгони: ${car.passes}`, car.passes * PASS],
    [`залишок бензину: ${Math.round(car.fuel / FUEL * 100)}%`, bonus(car)],
    ['час', clock(car.done * TICK)], ['аварії', car.crashes]
  ] : [['проїхав', part()], ['обгони', car.passes], ['час', clock(car.tick * TICK)], ['аварії', car.crashes]]);
  $('sheet-go').textContent = 'Ще раз'; $('sheet-back').textContent = 'В гараж'; show();
}

$('go').onclick = () => race();
$('pause').onclick = pause;
$('sheet-go').onclick = () => {
  if (!multi) return phase === 'pause' ? resume() : race();
  if (!multi.end) return resume();
  toRoom(); if (!lobby.room.isHost) lobby.room.set({ ready: true });
};
$('sheet-back').onclick = () => { if (multi) lobby.close(); else home(); };

/* Кімната: ім'я питаємо один раз, код можна ввести будь-якою абеткою */
$('name').value = load('name') ?? '';
$('name').oninput = () => save('name', $('name').value.trim());
function enter(code, create) {
  phase = 'room'; track = makeTrack('classic'); view.use(track); demo = 900; screen('room');
  lobby.open(code, create, { name: $('name').value, color }, level);
}
$('create').onclick = () => enter(newCode(), true);
const codeHint = $('code-help').textContent, badCode = t => { $('code-help').textContent = t || codeHint; $('code-help').classList.toggle('bad', !!t); };
$('code').oninput = () => badCode('');
$('enter').onsubmit = e => {
  e.preventDefault(); const c = readCode($('code').value);
  if (c) enter(c, false); else { badCode('Код складається з чотирьох знаків, наприклад 7К4М.'); $('code').focus(); }
};
function invited() {                 // відкрили посилання від друга
  const c = readCode(decodeURIComponent(location.hash.slice(1))); if (!c || lobby.code === c && lobby.room) return;
  $('code').value = c;
  if ($('name').value) enter(c, false); else { badCode("Тебе запросили! Напиши ім'я й тисни «Увійти»."); $('name').focus(); }
}
addEventListener('hashchange', invited);
// Пробіл ще затиснутий після фінішу, тому новий заїзд починає лише свіже натискання
sheet.addEventListener('keydown', e => {
  if (e.code !== 'Space' && e.code !== 'Enter' || e.target.closest('button')) return;
  e.preventDefault();
  if (!e.repeat && performance.now() - opened > 600) $('sheet-go').click();
});
sheet.addEventListener('cancel', e => { e.preventDefault(); if (phase === 'pause' || multi && !multi.end) resume(); });
addEventListener('keydown', e => { if (phase === 'start' && !e.repeat && (e.code === 'Space' || e.code === 'Enter') && !e.target.closest?.('button,input')) { race(); e.preventDefault(); } });
addEventListener('keydown', e => { if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat && !sheet.open) { pause(); e.preventDefault(); } });
document.addEventListener('visibilitychange', () => { sound.hide(document.hidden); if (!document.hidden) return; if (multi) input.clear(); else pause(); });
addEventListener('resize', layout);

/* ---------- спільний заїзд ---------- */
const SHOUT = { off: 9, t: 0, slow: 2.2, color: '#ffd83a' };
function shared(dt) {
  const left = -multi.time * TICK, L = $('lights');
  if (phase === 'lights') {
    if (left > 0) L.dataset.n = left > 2.8 ? 0 : Math.min(3, Math.floor((2.8 - left) / 0.8) + 1);
    else { phase = 'drive'; L.dataset.n = 'go'; setTimeout(() => { if (phase !== 'lights') L.hidden = true; }, 700); }
  }
  multi.pump(input.keys()); multi.calm(dt); prev = multi.prev;
  for (const e of multi.events.splice(0)) {
    if (e.k === 'pass') notes.push({ text: '+100', x: car.x + 6, off: -2, t: 0 });
    if (e.k === 'hit') notes.push({ ...SHOUT, text: 'ТИ І ' + e.name.toUpperCase() });
    if (e.k === 'can' && e.mine) notes.push({ text: '+БЕНЗИН', x: car.x, off: 3, t: 0, color: '#ffd83a' });
    if (e.k === 'end' && e.id === multi.me) { input.active = false; input.clear(); }
    if (e.k === 'end' && e.done && (!multi.end || watching)) notes.push({ ...SHOUT, off: 14, text: e.name.toUpperCase() + ' НА ФІНІШІ' });
    if (e.k === 'end' && e.done && e.id !== multi.me) sound.cue('rival');
    if (e.k === 'boom') sound.cue('crash', e.id === watching ? 1 : 0.35);
    if (e.k === 'lost' && (!multi.end || watching)) notes.push({ ...SHOUT, off: 14, text: e.name.toUpperCase() + ' ЗНИК' });
  }
  listen(true);
  if (phase === 'drive' && over(car)) { phase = 'over'; results(); }
  if (sheet.open && performance.now() - seen > 500) results();
  if (watching && multi.eye.end && (hold -= dt) < 0) { if (multi.running.length) turn(0); else { unwatch(); results(); } }
  for (const n of notes) n.t += dt / (n.slow ?? 0.8);
  notes = notes.filter(n => n.t < 1);
  lift += (9 * (1 - multi.seen.v / VMAX) - lift) * Math.min(1, dt * 1.6);
  const now = Math.max(0, multi.time), t = Math.min(1, now - Math.floor(now)), r = multi.eye, hit = r?.boom ?? (r && multi.where(r));
  const d = hit ? Math.min(hit.d, LENGTH + 20) : mix(prev.d, car.d, t), x = hit ? hit.x : mix(prev.x, car.x, t);
  // Захист після аварії: машина блимає
  const blink = car.safe > 0 && car.tick * TICK > 3.1 && (calm.matches || Math.floor(car.safe * 8) % 2 === 1);
  view.draw({ d: d - lift, x }, [
    ...traffic(track, Math.max(0, now - 1), d - 25, d + 45, car.lanes, car.hidden).map(b => ({ ...b, ghost: car.soft === b.n })), ...multi.others(),
    ...watching ? [] : [{ d, x, color: multi.seat.color, vx: car.vx, ghost: blink, crash: car.crash > 0 ? 1 - car.crash / CRASH_TIME : 0 }]
  ], dt, track.cans.filter((_, i) => !((car.cans | car.took) >> i & 1)), notes.map(n => ({ ...n, x: n.x ?? track.road(d + n.off).c, d: d + n.off })));
  gauges();
}

/* ---------- головний цикл ---------- */
const mix = (a, b, t) => a + (b - a) * t;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;

  if (phase === 'start' || phase === 'room') {
    if (!calm.matches) demo += dt * 3;
    if (demo > LENGTH - 60) demo = 40;
    view.draw({ d: demo, x: track.road(demo).c }, [], dt);
    return;
  }
  if (multi) { shared(dt); return; }
  if (phase === 'lights') {
    lights += dt;
    const n = Math.min(3, Math.floor(lights / 0.8) + 1);
    if (lights >= 2.8) { phase = 'drive'; $('lights').dataset.n = 'go'; setTimeout(() => { if (phase !== 'lights') $('lights').hidden = true; }, 700); }
    else $('lights').dataset.n = n;
  }
  if (phase === 'drive') {
    late += dt;
    while (late >= TICK) {
      late -= TICK; prev = { ...car, bots: car.bots.map(b => ({ ...b })) };
      step(car, input.keys(), track);
      if (prev.crash > 0 !== car.crash > 0) prev = { ...car, bots: car.bots.map(b => ({ ...b })) };   // повернення на дорогу без ривка
      if (car.passes > prev.passes) notes.push({ text: '+100', x: car.x + 6, off: -2, t: 0 });
      if (car.cans !== prev.cans) notes.push({ text: '+БЕНЗИН', x: car.x, off: 3, t: 0, color: '#ffd83a' });
      if (over(car)) { listen(true); finish(); break; }
    }
  }
  listen(phase === 'drive');
  if (phase === 'drive') {
    for (const c of grid) { c.v = Math.min(150, c.v + 75 * dt); c.d += c.v * dt; }
    grid = grid.filter(c => c.d < car.d + 50);
    for (const n of notes) n.t += dt / 0.8;
    notes = notes.filter(n => n.t < 1);
    // Як в оригіналі: на малій швидкості машина вище на екрані, на повному ходу внизу
    lift += (9 * (1 - car.v / VMAX) - lift) * Math.min(1, dt * 1.6);
  }
  const t = phase === 'drive' ? late / TICK : 1, d = mix(prev.d, car.d, t), x = mix(prev.x, car.x, t);
  const bots = car.bots.flatMap((b, i) => { const o = prev.bots[i]; return b.on ? [{ d: d + (o?.on ? mix(o.y, b.y, t) : b.y), x: o?.on ? mix(o.x, b.x, t) : b.x, color: b.color }] : []; });
  view.draw({ d: d - lift, x }, [...grid, ...bots, { d, x, color, vx: car.vx, crash: car.crash > 0 ? 1 - car.crash / CRASH_TIME : 0 }], dt,
    track.cans.filter((_, i) => !(car.cans >> i & 1)), notes.map(n => ({ ...n, d: d + n.off })));
  gauges();
}

/* Телефон: екран не гасне в кімнаті й у заїзді, інакше зв'язок із друзями обірветься */
let awake = null;
async function stayAwake() {
  const need = document.body.dataset.screen !== 'start' && !document.hidden;
  try {
    if (need && !awake) { awake = navigator.wakeLock?.request('screen'); const lock = await awake; lock?.addEventListener('release', () => { awake = null; }); if (document.body.dataset.screen === 'start') lock?.release(); }
    else if (!need && awake) (await awake)?.release();
  } catch { awake = null; }
}
document.addEventListener('visibilitychange', stayAwake);

/* Встановлення: іконка на головному екрані, гра на весь екран і без інтернету */
if ('serviceWorker' in navigator && !self.claude && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
let offer = null;
addEventListener('beforeinstallprompt', e => { if (!matchMedia('(pointer: coarse)').matches) return; e.preventDefault(); offer = e; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').onclick = async () => { const o = offer; offer = null; $('install').hidden = true; await o?.prompt(); };

/* Стан переживає оновлення сторінки: заїзд продовжиться з паузи */
const hot = self.claude?.hot;
hot?.snapshot(() => ({ race: multi || phase === 'start' || phase === 'room' || phase === 'over' ? null : { id: track.id, seed: track.seed, car: { ...car } } }));
function boot(d) {
  garage(); home();
  if (d?.race?.car && TRACKS[d.race.id] && d.race.car.bots) { phase = 'drive'; race(d.race); }
  else invited();
  requestAnimationFrame(frame);
}
if (hot?.ready) hot.ready(boot); else boot(hot?.data);
// Коли шрифт завантажився, перемальовуємо трасу ним
if (document.fonts) document.fonts.load('20px VGA', '#а█').then(() => { layout(); if (phase === 'start') choose(level); }, () => {});
self.gonky = { get state() { return { phase, car, seed: track.seed }; }, get track() { return track; }, get multi() { return multi; }, lobby, sound };
