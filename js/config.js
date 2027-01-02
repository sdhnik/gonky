// Числа фізики взято з коду оригінальних «Гонок» для «Корвета».
// Одиниці світу: ряд (уздовж траси) і колонка (впоперек). Один ряд оригіналу = SY наших, колонка = SX.
export const SX = 1.8, SY = 2.5;
export const TICK = 1 / 60;            // крок симуляції, однаковий у всіх гравців
export const LENGTH = 8480 * SY;       // 212 поділок шкали по 40 рядів

// Швидкість в оригіналі задає пауза між рядами: що менша, то швидше. b: 24 такти процесора на 2,5 МГц
export const SLOW = 0x4000, FAST = 0x200;
const ROW_A = 0.0201, ROW_B = 24 / 2.5e6;
export const speed = delay => SY / (ROW_A + ROW_B * delay);
export const delayOf = v => v > 1 ? Math.max(FAST, Math.min(SLOW, (SY / v - ROW_A) / ROW_B)) : SLOW;   // навпаки: за швидкістю пауза
export const VMAX = speed(FAST);       // близько 100 рядів за секунду
export const KMH = 180 / VMAX;

// Чотири передачі: поріг паузи, крок розгону за ряд, витрата бензину за ряд, зсув зустрічних за ряд
export const GEARS = [
  { to: 0x2200, step: 0x250, fuel: 9, bot: 0.25 },
  { to: 0x1000, step: 0x100, fuel: 6, bot: 0.125 },
  { to: FAST, step: 0x50, fuel: 3, bot: -0.125 },
  { to: 0, step: 0x50, fuel: 1, bot: -0.25 }
];
export const STEER = 0.5, STEER_TOP = 0.25;   // колонок оригіналу за ряд; на повному ходу вдвічі менше
export const FUEL = 96 * 200;          // 96 поділок бака
export const CRASH_FUEL = 3 * 200;     // аварія забирає три поділки (в оригіналі дві): бака вистачає на 11 аварій
export const CAN_FUEL = FUEL * 0.048;   // одна каністра = одна прощена аварія
export const PASS = 100;               // очок за обгін
export const FUEL_BONUS = 512 / 200;   // очок на фініші за одиницю бензину

export const CAR_W = 52 / 12, CAR_H = 76 / 20;
export const CRASH_TIME = 1.1;
export const AHEAD = 30;               // стільки рядів видно попереду на будь-якому екрані
export const CANS = 3;                 // каністри на трасі (в оригіналі їх не було)
// Мультиплеєр
export const BOT_V = VMAX * 0.75;       // швидкість спільних ботів: на повному ходу обганяєш їх так само, як наодинці
export const START_SAFE = 3;           // стільки секунд після старту гравці не зачіпають одне одного
export const CRASH_SAFE = 2.5;         // захист після аварії
export const IDLE = 30;                // хто стоїть довше, той зійшов
export const SEATS = 6;

export const COLORS = {
  red: ['#ff5238', '#b92a14', '#ffb3a4', 'Червона'],
  blue: ['#6fa0ff', '#3a62c4', '#d3e1ff', 'Синя'],
  green: ['#6fe05a', '#37932a', '#d3ffc9', 'Зелена'],
  yellow: ['#ffd83a', '#b88d00', '#fff4bd', 'Жовта'],
  pink: ['#ff86d8', '#b8458f', '#ffd9f2', 'Рожева'],
  white: ['#f4f4f0', '#a9a9ac', '#ffffff', 'Біла']
};
