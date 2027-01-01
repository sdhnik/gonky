// Звук одним «динаміком», як у «Корвета»: прямокутна хвиля таймера, частота = 2 МГц / дільник.
// Двигун і світлофор мають ті самі дільники, що в оригіналі; решту дописано в тому ж дусі.
const HZ = 2e6, note = n => 440 * 2 ** ((n - 69) / 12);       // n: номер ноти MIDI
const LAMPS = [0, 0x1ddd, 0x17b4, 0x13ee].map(d => HZ / d);      // до, мі, соль
const GO = HZ / 0xeee;                                         // до октавою вище

// Буги на басових нотах: дванадцять тактів по вісім вісімок, кожен крок двічі
const WALK = [0, 4, 7, 9, 10, 9, 7, 4], UP = [0, 4, 7, 9, 12, 9, 7, 4], STAY = [0, 4, 7, 4];
const BARS = [[0, WALK], [5, UP], [0, UP], [0, WALK], [5, WALK], [5, UP], [0, WALK], [0, UP], [7, STAY], [5, STAY], [0, STAY], [7, [0, 2, 4, 5]]];
const TUNE = BARS.flatMap(([root, steps]) => steps.flatMap(s => [48 + root + s, 48 + root + s]));
const BEAT = 0.133;

export class Sound {
  // level: 1 повна гучність, 0.5 половина, 0 вимкнено
  constructor(level, make = () => new (self.AudioContext || self.webkitAudioContext)()) { this.level = level; this.make = make; this.want = false; this.changed = () => {}; }
  // Браузер дозволяє звук лише після натискання, тому викликаємо це на кожному
  wake() {
    if (!this.on) return;
    try {
      if (!this.ctx) this.build(this.make());
      if (this.ctx.state !== 'running' && !self.document?.hidden) this.ctx.resume?.()?.catch?.(() => {});
    } catch { this.level = 0; }
  }
  build(c) {
    this.ctx = c; c.onstatechange = () => { if (this.live && this.want && !this.timer) this.music(true); this.changed(); };
    this.out = c.createGain(); this.out.gain.value = this.loud;
    const soft = c.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 4200;      // маленький динамік верхів не дає
    this.out.connect(soft); soft.connect(c.destination);
    this.motor = c.createOscillator(); this.motor.type = 'square'; this.motor.frequency.value = 49;
    this.hum = c.createGain(); this.hum.gain.value = 0; this.motor.connect(this.hum); this.hum.connect(this.out); this.motor.start();
    this.band = c.createGain(); this.band.gain.value = 0; this.band.connect(this.out);
    // Шум, теж однобітний
    const b = this.hiss = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0); let r = 1;
    for (let i = 0, v = 1; i < d.length; i++) { if (i % 6 === 0) { r = Math.imul(r, 48271) >>> 1 || 1; v = r & 64 ? 1 : -1; } d[i] = v; }
    if (this.want) this.music(true);
  }
  // Поки браузер не дозволив звук, перше натискання на кнопку вмикає його, а не вимикає
  toggle() {
    if (this.live) this.level = this.level === 1 ? 0.5 : 0; else if (!this.on) this.level = 1;
    if (this.on) { this.wake(); this.out?.gain.setTargetAtTime(this.loud, this.ctx.currentTime, 0.02); } else this.ctx.suspend?.();
    return this.level;
  }
  get on() { return this.level > 0; }
  get loud() { return this.level === 1 ? 0.8 : 0.27; }              // вухо чує «удвічі тихіше» приблизно за третини сили
  hide(yes) { if (!this.ctx) return; if (yes) this.ctx.suspend?.(); else if (this.on) this.ctx.resume?.()?.catch?.(() => {}); }

  get live() { return this.on && this.ctx?.state === 'running'; }
  beep(f, at = 0, long = 0.1, vol = 0.2, to = this.out, slide = 0) {
    if (!this.live) return;
    const c = this.ctx, t = Math.max(c.currentTime, (to === this.band ? 0 : c.currentTime) + at), o = c.createOscillator(), g = c.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + long);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.setValueAtTime(vol, t + long - 0.012); g.gain.linearRampToValueAtTime(0, t + long);
    o.connect(g); g.connect(to); o.start(t); o.stop(t + long + 0.02);
  }
  burst(vol, long = 0.9) {
    if (!this.live) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.hiss; s.loop = true; s.playbackRate.setValueAtTime(1, t); s.playbackRate.exponentialRampToValueAtTime(0.12, t + long);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + long);
    s.connect(g); g.connect(this.out); s.start(t); s.stop(t + long);
  }
  // delay: пауза між рядами з фізики (0x4000 стоїмо … 0x200 повний хід), null: мотор мовчить. Звідси 49…80 Гц
  engine(delay) {
    if (!this.live) return;
    const t = this.ctx.currentTime, on = delay !== null;
    if (on) this.motor.frequency.setTargetAtTime(HZ / (delay + 0x6000), t, 0.03);
    if (on !== this.runs) { this.runs = on; this.hum.gain.setTargetAtTime(on ? 0.09 : 0, t, 0.03); }
  }
  lamp(n) { if (n > 0) this.beep(LAMPS[n], 0, 0.62, 0.2); }
  cue(k, far = 1) {
    const run = (ns, step, long, vol) => ns.forEach((n, i) => this.beep(note(n), i * step, long, vol));
    if (k === 'go') this.beep(GO, 0, 0.5, 0.2);
    if (k === 'crash') { this.burst(0.34 * far); if (far === 1) this.beep(LAMPS[1], 0, 0.5, 0.14, this.out, 65); }
    if (k === 'pass') this.beep(note(81), 0, 0.035, 0.08);
    if (k === 'can') run([72, 76, 79, 84], 0.06, 0.055, 0.17);
    if (k === 'low') run([64, 64], 0.14, 0.08, 0.16);
    if (k === 'rival') run([79, 72], 0.12, 0.1, 0.15);
    if (k === 'join') run([67, 72], 0.09, 0.08, 0.15);
    if (k === 'finish') run([72, 72, 76, 79, 76, 79, 84], 0.13, 0.12, 0.2);
    if (k === 'empty') run([67, 64, 60, 55], 0.2, 0.18, 0.18);
  }
  // Музика заставки: ноти плануємо трохи наперед
  music(on) {
    this.want = on;
    if (!this.ctx) return;
    const c = this.ctx;
    clearInterval(this.timer); this.timer = 0;
    this.band.gain.cancelScheduledValues(c.currentTime); this.band.gain.setTargetAtTime(on ? 1 : 0, c.currentTime, 0.04);
    if (!on) return;
    let i = 0, t = 0;
    const plan = () => {
      if (!this.live) { t = 0; return; }
      if (t < c.currentTime) t = c.currentTime + 0.08;
      while (t < c.currentTime + 0.5) { this.beep(note(TUNE[i % TUNE.length]), t, BEAT * 0.9, 0.1, this.band); t += BEAT; i++; }
    };
    plan(); this.timer = setInterval(plan, 120);
  }
}
