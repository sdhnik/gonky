// Траса повністю визначається одним числом (seed): в усіх гравців вона однакова.
import { LENGTH, SX, SY, CANS } from './config.js';

export const COLS = 128;           // ширина світу; дорога ходить біля середини
export const PAD = 130;             // ряди до старту й після фінішу
const ROWS = LENGTH + PAD * 2;

export function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Предмети намальовано точками: у кожному знаку їх 2x2, тож вони лишаються частиною тексту
const QUAD = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█";
const dots = map => {
  const out = [];
  for (let y = 0; y < map.length; y += 2) {
    let ln = '';
    for (let x = 0; x < map[0].length; x += 2) {
      const on = (r, q) => map[r]?.[q] === '#' ? 1 : 0;
      ln += QUAD[on(y, x) | on(y, x + 1) << 1 | on(y + 1, x) << 2 | on(y + 1, x + 1) << 3];
    }
    out.push(ln);
  }
  return out;
};
const STAMPS = {
  pine: dots([
    '......##......',
    '.....####.....',
    '....######....',
    '...##.##.##...',
    '.....####.....',
    '....######....',
    '..####..####..',
    '.##...##...##.',
    '....######....',
    '..##########..',
    '.####.##.####.',
    '##....##....##',
    '......##......',
    '......##......']),
  oak: dots([
    '....######....',
    '..####..####..',
    '.##..####..##.',
    '.####..##.###.',
    '##..####..####',
    '####..##.##..#',
    '##.####..#####',
    '.###..####..#.',
    '.##.##..#####.',
    '..####.####...',
    '....######....',
    '......##......',
    '......##......',
    '......##......']),
  bush: dots(['..##..##..', '##########']),
  hay: ['████████', '████████'],
  stone: ['███', '███'],
  house: dots([
    '........##........',
    '......######......',
    '....####..####....',
    '..####......####..',
    '####..........####',
    '##################',
    '##..............##',
    '##..##########..##',
    '##..##..##..##..##',
    '##..##########..##',
    '##..##..##..##..##',
    '##..##########..##',
    '##..............##',
    '##################']),
  beds: ['▚▚▚▚▚▚▚▚▚', '         ', '▚▚▚▚▚▚▚▚▚', '         ', '▚▚▚▚▚▚▚▚▚'],
  fence: ['###########']
};
// Що росте в кожній місцині і скільки спроб посадити на сто рядів
const ZONES = {
  forest: [['pine', 'pine', 'oak'], 230],
  pines: [['pine'], 260],
  oaks: [['oak'], 220],
  meadow: [['oak', 'pine', 'bush'], 16],
  garden: [['beds'], 160],
  rail: [['pine', 'oak', 'bush'], 40],
  village: [['house', 'house', 'fence', 'beds'], 160],
  field: [['hay', 'hay', 'stone', 'bush'], 42],
  river: [['bush', 'stone'], 30]
};

/* Дорога складається з п'яти положень, як у «Гонках» для «Корвета».
   Числа: лівий і правий край у колонках оригінального екрана (40 колонок).
   A B C вузькі: ліворуч, посередині, праворуч. L R широкі: ліворуч і праворуч. */
const PLACE = { A: [7, 17], B: [15, 25], C: [23, 33], L: [7, 25], R: [15, 33] };
const HOLD = 48;                   // стільки рядів оригінал тримає одне положення

/* Коло: положення через пробіл, після літери можна вказати довжину прямої.
   Місцини: назва і довжина в рядах оригіналу. */
export const TRACKS = {
  classic: {
    name: 'Класична', seed: 1987, lap: 'B64 A L R L R L R B',
    left: 'pines 12, garden 9, oaks 16, village 11, pines 12, oaks 20, meadow 118, rail 82, meadow 56, garden 13, oaks 13, village 13, pines 13, oaks 14, meadow 50, oaks 50, pines 32, oaks 42',
    right: 'field 576', signs: true
  },
  forest: {
    name: 'Лісова', seed: 41, lap: 'B40 A30 B20 C40 B30 L20 A50 B20 C20 R20 C40 B20 A20 B30',
    left: 'forest 150, meadow 60, pines 140, village 40, oaks 120', right: 'oaks 110, pines 160, garden 24, forest 170'
  },
  river: {
    name: 'Заріччя', seed: 77, lap: 'B30 R70 L60 A20 L50 R60 C20 R40 L70 B20 R50',
    left: 'field 160, village 50, meadow 120, rail 140', right: 'river 330, meadow 60, field 90'
  },
  serpent: {
    name: 'Серпантин', seed: 113, lap: 'B24 A16 C22 A22 C16 B30 L8 R8 L8 R8 B16 C18 A22 C24 R10 L10 A30 B10 C16 B20',
    left: 'rail 170, garden 30, village 60, forest 120', right: 'meadow 90, village 60, river 120, pines 100'
  },
  random: { name: 'Випадкова' }
};

const parse = lap => lap.split(' ').map(s => [s[0], +s.slice(1) || HOLD]);

// Випадкова траса говорить тією самою мовою, що й оригінал
function randomLap(rnd) {
  const next = { A: 'BLLC', B: 'ALRC', C: 'BRRA', L: 'RRAB', R: 'LLCB' }, out = [['B', 30]];
  let at = 'B', total = 0;
  while (total < LENGTH / SY) {
    at = next[at][Math.floor(rnd() * 4)];
    const hold = 18 + Math.floor(rnd() * rnd() * 62);
    out.push([at, hold]); total += hold + 16;
  }
  return out;
}

// Опорні точки одного кола в рядах оригіналу: [ряд, лівий край, правий край]
function lapKeys(lap) {
  const keys = []; let r = 0;
  lap.forEach(([p, hold], i) => {
    const [l, e] = PLACE[p], [nl, ne] = PLACE[lap[(i + 1) % lap.length][0]];
    keys.push([r, l, e]); r += hold; keys.push([r, l, e]);
    const shift = Math.max(Math.abs(nl - l), Math.abs(ne - e));
    if (shift) r += shift > 10 ? shift * 3 : Math.max(16, shift * 2);   // край зсувається на колонку за два ряди; через усю дорогу повільніше
  });
  return { keys, length: r };
}
// Для картинки на стартовому екрані
export const outline = id => TRACKS[id].lap ? lapKeys(parse(TRACKS[id].lap)) : null;

export function makeTrack(id, seed) {
  const T = TRACKS[id] || TRACKS.random;
  if (T.seed) seed = T.seed;
  const rnd = random(seed * 7919 + 17);
  const { keys, length } = lapKeys(T.lap ? parse(T.lap) : randomLap(rnd));

  const mid = COLS / 2;
  const left = new Int16Array(ROWS), right = new Int16Array(ROWS);
  const center = new Float32Array(ROWS), half = new Float32Array(ROWS);
  for (let i = 0; i < ROWS; i++) {
    const row = Math.max(0, i - PAD) / SY % length;
    let k = 0; while (k < keys.length - 1 && row > keys[k + 1][0]) k++;
    const a = keys[k], b = keys[k + 1] || [length, keys[0][1], keys[0][2]];
    const t = Math.max(0, Math.min(1, (row - a[0]) / (b[0] - a[0] || 1)));
    const l = mid + (a[1] + (b[1] - a[1]) * t - 20) * SX, e = mid + (a[2] + (b[2] - a[2]) * t - 20) * SX;
    center[i] = (l + e) / 2; half[i] = (e - l) / 2;
    left[i] = Math.round(l); right[i] = Math.round(e);
  }

  // Узбіччя: одна велика сітка символів
  const cells = new Uint16Array(ROWS * COLS);   // 0 порожньо, 32 зайнято, інакше символ
  const lush = [new Uint8Array(ROWS), new Uint8Array(ROWS)];   // де трава росте рядами
  const at = i => i * COLS;
  // Штамп намальовано згори вниз, а ряди ростуть угору, тому верхній рядок має більший номер
  const put = (st, x, top) => st.forEach((ln, n) => {
    const i = top - n; if (i < 0 || i >= ROWS) return;
    for (let q = 0; q < ln.length; q++) if (x + q >= 0 && x + q < COLS) cells[at(i) + x + q] = ln.charCodeAt(q);
  });
  const free = (st, x, top, side) => {
    for (let n = -1; n <= st.length; n++) {
      const i = top - n; if (i < 0 || i >= ROWS) continue;
      const w = st[0].length;
      if (side < 0 ? x + w > left[i] - 2 : x < right[i] + 3) return false;
      for (let q = -1; q <= w; q++) if (x + q >= 0 && x + q < COLS && cells[at(i) + x + q]) return false;
    }
    return true;
  };

  for (const side of [-1, 1]) {
    const plan = (side < 0 ? T.left : T.right)?.split(', ').map(z => z.split(' '));
    let from = 0, prev = '', n = 0;
    while (from < ROWS) {
      let zone, size, pick = a => a[Math.floor(dice() * a.length)], dice = rnd;
      if (plan) {                       // на кожному колі узбіччя те саме, як в оригіналі
        const j = n % plan.length;
        zone = plan[j][0]; size = Math.round(plan[j][1] * SY) + (n === 0 ? PAD : 0);
        dice = random(seed * 131 + j * 17 + side);
      } else {
        zone = pick(Object.keys(ZONES).filter(z => z !== prev)); size = 90 + Math.floor(rnd() * 260);
      }
      prev = zone; n++;
      const to = Math.min(ROWS, from + size);
      if (zone !== 'field' && zone !== 'river') lush[side < 0 ? 0 : 1].fill(1, from, to);
      if (zone === 'rail') for (let i = from; i < to; i++) put([i % 2 ? '█▄▄▄▄▄█' : '█     █'], side < 0 ? left[i] - 11 : right[i] + 5, i);
      if (zone === 'river') for (let i = from; i < to; i++) {
        const a = side < 0 ? 0 : right[i] + 6, b = side < 0 ? left[i] - 5 : COLS;
        for (let q = a; q < b; q++) cells[at(i) + q] = (q + i * 3) % 7 < 3 ? 126 : 32;
      }
      const [set, density] = ZONES[zone], tries = Math.round(size / 100 * density * 2);
      for (let k = 0; k < tries; k++) {
        const st = STAMPS[pick(set)], top = from + st.length + Math.floor(dice() * Math.max(1, size - st.length)), near = dice() * (0.45 + dice() * 0.55);
        if (top >= to) continue;
        const lo = side < 0 ? 0 : right[top] + 3, hi = side < 0 ? left[top] - 2 - st[0].length : COLS - st[0].length;
        if (hi <= lo) continue;
        const x = Math.floor(side < 0 ? hi - near * (hi - lo) : lo + near * (hi - lo));   // біля дороги густіше
        if (free(st, x, top, side)) put(st, x, top);
      }
      from = to;
    }
  }
  // Таблички там, де їх ставить оригінал: село на трьох чвертях шляху, підпис авторки перед фінішем
  const sign = (text, part, side) => {
    const st = ['+' + '-'.repeat(text.length) + '+', '|' + text + '|', '+' + '-'.repeat(text.length) + '+', ' '.repeat(text.length >> 1) + '||'.padEnd(text.length + 2 - (text.length >> 1))];
    let row = PAD + Math.round(LENGTH * part);
    while (side < 0 ? left[row] < mid - 12 : right[row] > mid + 14) row++;
    const x = side < 0 ? left[row] - 3 - st[0].length : right[row] + 3;
    for (let i = row - 6; i < row + 4; i++) for (let q = x - 1; q <= x + st[0].length; q++) if (q >= 0 && q < COLS) cells[at(i) + q] = 0;
    put(st, x, row);
  };
  sign('д. Каблуково', 0.757, 1);
  if (T.signs) sign('Виноградова', 0.938, -1);

  // Каністри: рівно розкидані по трасі, місце на дорозі залежить від seed
  const luck = random(seed * 53 + 5), cans = Array.from({ length: CANS }, (_, n) => {
    const d = Math.round(LENGTH * ((n + 1) / (CANS + 1) + (luck() - 0.5) * 0.1)), i = d + PAD;
    return { d, x: center[i] + (luck() * 2 - 1) * (half[i] - 4) };
  });

  const I = d => Math.max(0, Math.min(ROWS - 2, Math.floor(d) + PAD));
  return {
    id: T === TRACKS.random ? 'random' : id, seed, cans,
    // Дорога в довільній точці, плавно між рядами
    road(d) {
      const i = I(d), t = Math.max(0, Math.min(1, d + PAD - i));
      return { c: center[i] + (center[i + 1] - center[i]) * t, h: half[i] + (half[i + 1] - half[i]) * t };
    },
    // Три рядки символів для малювання: трава, предмети, розмітка
    row(d) {
      const i = d + PAD, grass = Array(COLS).fill(' '), things = Array(COLS).fill(' '), marks = Array(COLS).fill(' ');
      if (i < 0 || i >= ROWS - 1) return [grass.join(''), things.join(''), marks.join('')];
      const g = random(seed * 31 + i * 101), l = left[i], e = right[i];
      const rowed = i % 5 === 0 || i % 5 === 2;
      let run = 0, tuft = '*';
      for (let q = 0; q < COLS; q++) {
        const v = g(), ch = cells[at(i) + q], side = q < l - 1 ? 0 : q > e + 1 ? 1 : -1;
        if (ch) things[q] = String.fromCharCode(ch);
        else if (side < 0) continue;
        else if (!lush[side][i]) { if (v < 0.05) grass[q] = v < 0.018 ? '*' : '.'; }
        else if (rowed && q % 2 === 0) {          // купки по одній-три: ** . *** . .
          if (run-- <= 0) { tuft = tuft === '*' ? '.' : '*'; run = Math.floor(v * 3); }
          grass[q] = tuft;
        }
      }
      // Як в оригіналі: стовпчики на краях через проміжок, а пунктир посередині стоїть саме в проміжках
      const post = i - i % 2;          // стовпчик на два ряди стоїть рівно й на повороті
      if (i % 4 < 2) { marks[left[post]] = '▐'; marks[right[post]] = '▌'; }
      else marks[Math.round(center[post])] = '│';
      if ((d >= 0 && d < 1) || (d >= LENGTH && d < LENGTH + 3))
        for (let q = l + 1; q < e; q++) marks[q] = (Math.floor((q - l - 1) / 2) + i) % 2 ? '#' : ' ';
      return [grass.join(''), things.join(''), marks.join('')];
    }
  };
}
