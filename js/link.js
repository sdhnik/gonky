// Чим передаються повідомлення між гравцями. Гра користується лише цим інтерфейсом, тому спосіб можна замінити.
const LATIN = { A: 'А', B: 'В', E: 'Е', K: 'К', M: 'М', H: 'Н', P: 'Р', C: 'С', T: 'Т', X: 'Х' }, CYR = Object.fromEntries(Object.entries(LATIN).map(([a, b]) => [b, a]));
const SIGNS = '23456789' + Object.values(LATIN).join('');           // літери, однакові в обох абетках: код легко продиктувати
export const newCode = () => [...crypto.getRandomValues(new Uint32Array(4))].map(n => SIGNS[n % SIGNS.length]).join('');
export const readCode = s => { const c = [...String(s).toUpperCase().replace(/\s/g, '')].map(l => LATIN[l] ?? l).join(''); return c.length === 4 && [...c].every(l => SIGNS.includes(l)) ? c : ''; };
export const urlCode = c => [...c].map(l => CYR[l] ?? l).join('');

const events = () => ({ join() {}, leave() {}, msg() {}, fast() {}, error() {} });

/* Напряму між пристроями (WebRTC). Знайомить їх Trystero через відкриті сервери Nostr */
export async function openLink(code, options = {}) {
  const { joinRoom } = await import('../vendor/trystero.js');
  const key = urlCode(code), on = events(), lanes = new Map(), ready = new Set();
  const room = joinRoom({ appId: 'sdhnik-gonky-1', password: 'gonky-' + key, ...options }, key);
  const { peerId: selfId } = await room.getSelf();
  const act = room.makeAction('m'), slow = room.makeAction('f');
  act.onMessage((m, { peerId }) => on.msg(peerId, m));
  slow.onMessage((b, { peerId }) => { if (b instanceof ArrayBuffer) on.fast(peerId, b); else if (ArrayBuffer.isView(b)) on.fast(peerId, b.slice().buffer); });
  // Окремий канал без повторів: загублений пакет про місце машини вже нікому не потрібен
  const lane = id => {
    const pc = room.getPeers()[id]?.connection;
    if (!pc?.createDataChannel) return;
    try {
      const ch = pc.createDataChannel('fast', { negotiated: true, id: 7, ordered: false, maxRetransmits: 0 });
      ch.binaryType = 'arraybuffer'; ch.onmessage = e => on.fast(id, e.data); lanes.set(id, ch);
    } catch {}
  };
  room.onPeerJoin(({ peerId: id }) => { ready.add(id); lane(id); on.join(id); }, { replay: true });
  room.onError(e => { if (e.code === 'peer-connect-failed') on.error(); });
  room.onPeerLeave(({ peerId: id }) => { ready.delete(id); lanes.get(id)?.close(); lanes.delete(id); on.leave(id); });
  const quiet = p => p?.catch?.(() => {});
  return {
    id: selfId, on, kind: 'direct', lanes,
    send(m, to) { if (ready.size) quiet(act.send(m, to ? { target: to } : {})); },
    fast(buf, to) {
      const ch = lanes.get(to);
      if (ch?.readyState === 'open') { if (ch.bufferedAmount < 2000) ch.send(buf); }
      else if (ready.has(to)) quiet(slow.send(buf, { target: to }));
    },
    close() { for (const c of lanes.values()) c.close(); quiet(room.leave()); }
  };
}

/* Між вкладками одного комп'ютера: для спроб там, де пряме з'єднання заборонене */
export function tabLink(code) {
  const id = Math.random().toString(36).slice(2, 10), on = events(), ch = new BroadcastChannel('gonky-' + urlCode(code)), seen = new Map();
  const post = o => ch.postMessage({ from: id, ...o });
  const beat = setInterval(() => { post({ k: 'here' }); for (const [p, t] of seen) if (performance.now() - t > 6000) { seen.delete(p); on.leave(p); } }, 1000);
  const meet = p => { const old = seen.has(p); seen.set(p, performance.now()); if (!old) { post({ k: 'here' }); on.join(p); } };
  ch.onmessage = ({ data: e }) => {
    if (e.to && e.to !== id) return;
    if (e.k === 'bye') { if (seen.delete(e.from)) on.leave(e.from); return; }
    meet(e.from);
    if (e.k === 'msg') on.msg(e.from, e.m); else if (e.k === 'fast') on.fast(e.from, e.b);
  };
  const bye = () => post({ k: 'bye' });
  addEventListener('pagehide', bye); setTimeout(() => post({ k: 'here' }));
  return { id, on, kind: 'tabs', send: (m, to) => post({ k: 'msg', m, to }), fast: (b, to) => post({ k: 'fast', b, to }), close() { bye(); clearInterval(beat); removeEventListener('pagehide', bye); ch.close(); } };
}

/* Поганий інтернет для перевірок: затримка, її коливання і втрати швидкого каналу */
export function badLink(link, { lag = 0, jitter = 0, loss = 0 }) {
  let last = 0;
  const late = fn => setTimeout(fn, lag + Math.random() * jitter), { send, fast } = link;
  link.send = (m, to) => { const at = Math.max(last, performance.now() + lag + Math.random() * jitter); last = at; setTimeout(() => send.call(link, m, to), at - performance.now()); };
  link.fast = (b, to) => { if (Math.random() >= loss) late(() => fast.call(link, b, to)); };
  return link;
}
