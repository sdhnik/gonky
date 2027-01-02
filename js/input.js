// Клавіатура й телефонні кнопки зводяться до одного числа: GAS | LEFT | RIGHT | BRAKE.
import { GAS, LEFT, RIGHT, BRAKE } from './sim.js';

const KEYS = { Space: GAS, ArrowUp: GAS, KeyW: GAS, ArrowLeft: LEFT, KeyA: LEFT, ArrowRight: RIGHT, KeyD: RIGHT, ArrowDown: BRAKE, KeyS: BRAKE };

/* Safari на iPhone не завжди слухається touch-action: швидкі дотики збільшують сторінку. Тому гасимо сам жест.
   Кнопки й поля не чіпаємо (крім педалей, що працюють від pointer-подій), таблиці можна гортати */
function calm() {
  const racing = () => document.body.dataset.screen === 'race', stop = e => { if (e.cancelable) e.preventDefault(); }, loud = { passive: false };
  const plain = e => !e.target.closest?.('button:not([data-key]),input,a,dialog');
  let last = 0;
  document.addEventListener('touchstart', e => { if (racing() && plain(e)) stop(e); }, loud);
  document.addEventListener('touchend', e => { const fast = e.timeStamp - last < 400; last = e.timeStamp; if (fast && plain(e)) stop(e); }, loud);
  document.addEventListener('gesturestart', e => { if (racing()) stop(e); }, loud);
  document.addEventListener('dblclick', e => { if (plain(e)) stop(e); });
}

export class Input {
  constructor(pads) {
    this.down = new Set(); this.touch = new Map(); this.pads = pads;
    addEventListener('keydown', e => { if (this.active && KEYS[e.code]) { this.down.add(e.code); e.preventDefault(); } });
    addEventListener('keyup', e => { this.down.delete(e.code); });
    addEventListener('blur', () => this.clear());

    // Палець можна перевести з однієї стрілки на іншу, не відриваючи
    const hit = e => {
      const b = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-key]');
      if (b) this.touch.set(e.pointerId, +b.dataset.key);
      else if (e.type === 'pointerdown') this.touch.delete(e.pointerId);
      this.show();
    };
    pads.addEventListener('pointerdown', e => { e.preventDefault(); hit(e); e.target.releasePointerCapture?.(e.pointerId); });
    addEventListener('pointermove', e => { if (this.touch.has(e.pointerId)) hit(e); });
    for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => { this.touch.delete(e.pointerId); this.show(); });
    pads.addEventListener('contextmenu', e => e.preventDefault());
    calm();
  }
  clear() { this.down.clear(); this.touch.clear(); this.show(); }
  show() { const k = this.keys(); for (const b of this.pads.querySelectorAll('[data-key]')) b.classList.toggle('on', !!(k & +b.dataset.key)); }
  keys() {
    let k = 0;
    for (const c of this.down) k |= KEYS[c];
    for (const t of this.touch.values()) k |= t;
    return k;
  }
}
