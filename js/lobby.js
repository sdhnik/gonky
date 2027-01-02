// Екран кімнати: показує стан Room і передає йому натискання
import { TICK, LENGTH } from './config.js';
import { TRACKS } from './track.js';
import { Room } from './room.js';
import { openLink, tabLink, badLink, urlCode } from './link.js';

const $ = id => document.getElementById(id), q = new URLSearchParams(location.search);
const inClaude = !!self.claude || !self.RTCPeerConnection;            // там пряме з'єднання заборонене
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
export const part = d => Math.floor(Math.max(0, Math.min(1, d / LENGTH)) * 100) + '%';
export const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export class Lobby {
  constructor({ copy, paint, start, leave, cue }) {
    Object.assign(this, { copy, paint, leave, cue, onstart: start }); this.room = null; this.trying = 0;
    $('copy').onclick = () => this.invite();
    $('room-go').onclick = () => this.act();
    $('room-out').onclick = () => this.close();
    $('hits-on').onclick = () => this.room?.rules({ hits: true });
    $('hits-off').onclick = () => this.room?.rules({ hits: false });
    $('walls-on').onclick = () => this.room?.rules({ walls: true });
    $('walls-off').onclick = () => this.room?.rules({ walls: false });
    for (const b of $('room-tracks').querySelectorAll('[data-turn]')) b.onclick = () => {
      const ids = Object.keys(TRACKS); this.room?.rules({ track: ids[(ids.indexOf(this.room.track) + +b.dataset.turn + ids.length) % ids.length] });
    };
    addEventListener('pagehide', () => this.room?.close());
    setInterval(() => { this.room?.update(); if (this.room?.race && (document.hidden || document.body.dataset.screen === 'room')) this.room.race.pump(0); if (document.body.dataset.screen === 'room' && this.room?.busy) this.show(); }, 100);
  }
  async open(code, create, me, track) {
    this.drop(); const turn = ++this.trying; this.code = code; this.create = create; this.args = [me, track]; this.fault = ''; this.warn = '';
    try { history.replaceState(null, '', location.pathname + location.search + '#' + urlCode(code)); } catch {}
    this.show();
    let link;
    try {
      const relay = q.get('relay');                                   // ?relay=ws://localhost:… лише для перевірок
      link = inClaude || q.has('tabs') ? tabLink(code) : await openLink(code, relay?.startsWith('ws://localhost') ? { relayConfig: { urls: [relay] }, rtcConfig: { iceServers: [] } } : {});
    } catch (e) { console.error(e); if (turn === this.trying) { this.fault = 'Не вдалося під\'єднатися. Перевір інтернет.'; this.show(); } return; }
    if (turn !== this.trying) { link.close(); return; }
    if (q.has('lag') || q.has('loss')) badLink(link, { lag: +q.get('lag') || 0, jitter: +q.get('jitter') || 0, loss: +q.get('loss') / 100 || 0 });
    link.on.error = () => { this.warn = 'Одному з гравців не вдається з\'єднатися з тобою напряму. Спробуйте іншу мережу, наприклад мобільний інтернет.'; this.show(); };
    this.kind = link.kind;
    this.room = new Room({ link, ...me, create, track, change: () => this.show(), start: race => this.onstart(race) });
    this.show();
  }
  drop() { this.trying++; this.room?.close(); this.room = null; }
  close() { this.drop(); try { history.replaceState(null, '', location.pathname + location.search); } catch {} this.leave(); }
  act() {
    const r = this.room;
    if (this.fault || r && r.stage !== 'open' && r.stage !== 'join') this.open(this.code, this.create, ...this.args);
    else if (r?.isHost) r.go(); else r?.set({ ready: !r.me.ready });
  }
  async invite() {
    const url = this.kind === 'tabs' ? '' : location.href, b = $('copy'); let done = 'Скопійовано';
    try {
      if (url && navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'Гонки', text: 'Гонки, кімната ' + this.code, url }); return; }
      await navigator.clipboard.writeText(url || this.code);
    } catch (e) { if (e.name === 'AbortError') return; done = 'Не вийшло, скажи код'; }
    b.textContent = done; clearTimeout(this.said); this.said = setTimeout(() => { b.textContent = this.label; }, 1800);
  }

  show() {
    if (document.body.dataset.screen !== 'room') return;
    const r = this.room, stage = this.fault ? 'fault' : r?.stage ?? 'join', open = stage === 'open', host = !!r?.isHost;
    document.body.classList.toggle('guest', !host); document.body.classList.toggle('lost', !open);
    const note = {
      fault: this.fault, join: this.create ? 'Відкриваю кімнату…' : `Шукаю кімнату ${this.code}…`, none: `Кімнати ${this.code} не видно. Перевір код і попроси друга не закривати гру.`,
      full: 'У кімнаті вже шестеро. Місць немає.', old: 'У вас різні версії гри. Оновіть сторінку обоє.',
      open: this.warn || (this.kind === 'tabs' && r.seats.length < 2 ? 'Усередині Claude друзі з інших пристроїв приєднатися не можуть. Тут кімнату можна випробувати у двох вкладках на цьому комп\'ютері.' : '')
    }[stage];
    $('room-note').hidden = !note; $('room-note').textContent = note;
    $('room-note').classList.toggle('low', open);
    $('room-code').textContent = this.code;
    const go = $('room-go'), wait = $('room-wait');
    go.hidden = stage === 'join'; go.disabled = false; wait.textContent = '';
    if (!open) { go.textContent = 'Ще раз'; return; }

    const label = this.kind === 'tabs' ? 'Скопіювати код' : 'Скопіювати посилання';
    if (this.label !== label) $('copy').textContent = this.label = label;
    const others = r.seats.filter(s => s.id !== r.id), slow = others.filter(s => !s.ready).map(s => s.name), race = r.race;
    go.textContent = host ? 'Почати заїзд' : r.me.ready ? 'Готово' : 'Я готовий';
    go.classList.toggle('set', !host && r.me.ready); go.disabled = host && !r.canGo;
    const boss = r.seats.find(s => s.id === r.host)?.name ?? '';
    wait.textContent = r.busy ? 'Ще триває заїзд. Новий почнеться, коли всі доїдуть.' : host ? (!others.length ? 'Чекаємо друзів.' : slow.length ? 'Ще не готові: ' + slow.join(', ') + '.' : 'Усі готові.') : `Заїзд починає ${boss}.`;
    $('hits-on').setAttribute('aria-pressed', r.hits); $('hits-off').setAttribute('aria-pressed', !r.hits);
    $('walls-on').setAttribute('aria-pressed', r.walls); $('walls-off').setAttribute('aria-pressed', !r.walls);
    $('room-walls').textContent = r.walls ? 'так' : 'ні'; $('room-hits').textContent = r.hits ? 'так' : 'ні'; $('room-track').textContent = TRACKS[r.track]?.name ?? '';
    if (this.drawn !== r.track) { this.drawn = r.track; this.paint($('room-tracks'), r.track); }

    if (r.seats.length > (this.count ?? 9)) this.cue('join');
    this.count = r.seats.length;
    const far = race && new Map(race.table().map(x => [x.id, x]));
    const list = Array.from({ length: 6 }, (_, i) => {
      const s = r.seats[i]; if (!s) return { key: 'free', text: 'вільно' };
      const x = far?.get(s.id), me = s.id === r.id, ready = s.id === r.host && !s.busy;
      return { key: s.color + s.name + me, s, me, ok: s.ready || ready, lead: ready && !me, text: s.busy ? (x ? 'їде, ' + part(x.d) : 'їде') : ready ? (me ? 'готово' : 'починає заїзд') : s.ready ? 'готово' : me ? 'не готово' : 'обирає машину' };
    });
    const box = $('seats');
    if (this.keys !== list.map(l => l.key).join()) {                  // перебудовуємо, лише коли змінився склад
      this.keys = list.map(l => l.key).join();
      box.replaceChildren(...list.map(l => {
        const n = el(l.me ? 'button' : 'div', 'seat' + (l.s ? '' : ' free'));
        if (l.s) n.append(this.copy(l.s.color), el('b', '', l.me ? 'Ти' : l.s.name));
        if (l.me) { n.onclick = () => r.recolor(); n.setAttribute('aria-label', 'Ти. Натисни, щоб змінити машину'); n.title = 'Змінити машину'; }
        n.append(el('span')); return n;
      }));
    }
    list.forEach((l, i) => { const n = box.children[i]; n.classList.toggle('ok', !!l.ok); n.classList.toggle('lead', !!l.lead); if (n.lastChild.textContent !== l.text) n.lastChild.textContent = l.text; });
  }

  // Таблиця заїзду: остаточна або наживо
  table(race) {
    const head = el('div', 'head'); head.append(el('span'), el('span'), el('span'), el('span', '', 'час'), el('span', '', 'аварії'));
    return [head, ...race.table().map((x, i) => {
      const row = el('div', x.me ? 'me-row' : ''), e = x.end, p = part(x.d);
      row.append(el('span', '', i + 1), this.copy(x.color), el('span', '', x.me ? 'Ти' : x.name), el('span', '', e?.done ? clock(e.done * TICK) : !e ? 'їде, ' + p : e.lost ? 'зник, ' + p : e.quit ? 'стоїть, ' + p : 'без бензину, ' + p), el('span', '', x.crashes));
      return row;
    })];
  }
}
