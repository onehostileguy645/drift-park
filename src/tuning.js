// tuning.js — тюнинг: что можно менять, как это превращается в физику и какие выходят характеристики.
// Ни графики, ни DOM: одни и те же числа берут физика, модель машины, экран гаража и проверки в Node
import { clamp, lerp } from './util.js';

export const G = 9.82, WHEEL_R = 0.345, SHIFT = 0.4;      // SHIFT — какая доля тяги остаётся, пока переключается передача
const PI = Math.PI, HP = 520, GEARS = [4.1, 2.45, 1.68, 1.26, 1, 0.84];
const TQ = [[0, 180], [1000, 300], [2000, 500], [2700, 630], [5600, 630], [6600, 550], [7300, 450]];     // момент турбомотора, Н·м
export const torque = rpm => { for (let i = 1; i < TQ.length; i++) if (rpm <= TQ[i][0]) return lerp(TQ[i - 1][1], TQ[i][1], (rpm - TQ[i - 1][0]) / (TQ[i][0] - TQ[i - 1][0])); return 0; };

// cl — прижим, cd — сопротивление (в м², как их меряют в трубе), kg — вес
export const WINGS = [{ name: 'Нет', cl: -0.15, cd: -0.01, kg: -3 }, { name: 'Кромка', cl: 0.2, cd: 0, kg: 0 }, { name: 'GT', cl: 1.2, cd: 0.06, kg: 6 }, { name: 'Двойной', cl: 2.4, cd: 0.15, kg: 12 }];
// dry и wet — сцепление на сухом и на мокром, c — насколько резко шина срывается, smoke — сколько дымит
export const TYRES = [{ name: 'Дрифт', dry: 0.92, wet: 0.9, c: -0.08, smoke: 1.5 }, { name: 'Спорт', dry: 1, wet: 1, c: 0, smoke: 1 }, { name: 'Слик', dry: 1.13, wet: 0.86, c: 0.1, smoke: 1.2 }, { name: 'Дождь', dry: 0.93, wet: 1.15, c: 0.02, smoke: 0.6 }];
export const RIMS = [{ name: 'Двойные', kg: 10.5 }, { name: 'Тонкие', kg: 8.5 }, { name: 'Тарелка', kg: 12.5 }];
// front — доля тяги на передних колёсах, cg — на сколько метров центр тяжести ближе к носу (мотор с коробкой спереди), ang — какой угол заноса
// привод позволяет удержать, pts — множитель очков: чем труднее дрифт, тем он дороже
export const DRIVES = [{ name: 'Задний', front: 0, cg: 0.08, ang: 1, pts: 1 }, { name: 'Полный', front: 0.26, cg: 0.12, ang: 0.94, pts: 1 }, { name: 'Передний', front: 1, cg: 0.36, ang: 0.9, pts: 1.5 }];
export const RIM_COLORS = [['Серебро', 0xf2f4f8], ['Чёрные', 0x1a1c20], ['Бронза', 0x8f5a2a], ['Золото', 0xd19a2c], ['Белые', 0xffffff], ['Красные', 0xa31216]];

export const STOCK = { len: 0, wide: 0, ride: 0, mass: 1500, wing: 1, tf: 1, tr: 1, width: 275, camber: 0, rim: 0, rimC: 0, drive: 0, hp: HP, fd: 3.15, stiff: 1, lock: 56 };
export const PRESETS = [
  ['Сток', {}],
  ['Дрифт', { len: 0.06, wide: 0.02, ride: -0.035, wing: 1, tf: 2, tr: 0, camber: 4.5, rim: 2, hp: 640, fd: 3.4, stiff: 1.25, lock: 63 }],
  ['Трек', { len: 0.04, wide: 0.035, ride: -0.05, mass: 1340, wing: 3, tf: 2, tr: 2, width: 305, camber: 3.5, rim: 1, hp: 700, fd: 3, stiff: 1.55, lock: 48 }],
  ['Ливень', { ride: 0.015, wing: 2, tf: 3, tr: 3, width: 245, camber: 1.5, hp: 460, stiff: 0.8, lock: 58 }],
];
const cm = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' см';
export const PARTS = [
  ['Кузов', [
    { k: 'len', look: 'side', name: 'Длина', min: -0.15, max: 0.25, step: 0.01, show: cm, about: 'Растут двери и капот, арки и фары не тянутся. Длинная база держит занос спокойнее, короткая быстрее перекладывается.' },
    { k: 'wide', look: 'front', name: 'Ширина', min: 0, max: 0.05, step: 0.005, show: v => cm(v * 2), about: 'Ставит расширители арок, пороги и диски с вылетом. Широкая колея крепче держит, но упирается в воздух.' },
    { k: 'ride', look: 'low', name: 'Высота', min: -0.06, max: 0.08, step: 0.005, show: cm, about: 'Низкая меньше кренится и лучше прижата, зато цепляет бордюры брюхом.' },
    { k: 'mass', look: 'side', name: 'Масса', min: 1200, max: 1700, step: 10, show: v => v + ' кг', about: 'Лёгкая охотнее разгоняется, поворачивает и останавливается.' },
    { k: 'wing', look: 'rear', name: 'Спойлер', list: WINGS, about: 'Крыло прижимает заднюю ось тем сильнее, чем выше скорость, и отнимает максималку.' },
  ]],
  ['Колёса', [
    { k: 'tf', look: 'wheelF', name: 'Шины перед', list: TYRES, about: 'Чем цепче перед, тем охотнее машина ныряет в поворот. Слики в дождь бесполезны.' },
    { k: 'tr', look: 'wheelR', name: 'Шины зад', list: TYRES, about: 'Скользкий зад проще сорвать и дольше держать в заносе, цепкий лучше разгоняет.' },
    { k: 'width', look: 'rear', name: 'Ширина шин', min: 215, max: 325, step: 10, show: v => v + ' мм', about: 'Широкие цепче на сухом, узкие лучше режут лужи.' },
    { k: 'camber', look: 'nose', name: 'Развал', min: 0, max: 8, step: 0.5, show: v => (v ? '−' : '') + v.toLocaleString('ru-RU') + '°', about: 'Около 3–4° нос цепляется в повороте лучше всего. Дальше страдают торможение и разгон.' },
    { k: 'rim', look: 'wheelR', name: 'Диски', list: RIMS, about: 'Лёгкие диски быстрее раскручиваются, тяжёлые дольше держат обороты.' },
    { k: 'rimC', look: 'side', name: 'Цвет дисков', colors: RIM_COLORS, about: 'Только для красоты.' },
  ]],
  ['Мотор и шасси', [
    { k: 'drive', look: 'low', name: 'Привод', list: DRIVES, about: 'Задний (RWD) держит занос газом, с ним проще всего. Полный (AWD) лучше всех стартует и сам вытягивает из заноса. Передний (FWD) тянет носом: срывать надо ручником, держать угол трудно, зато очки ×1,5.' },
    { k: 'hp', look: 'tail', name: 'Мощность', min: 300, max: 900, step: 10, show: v => v + ' л.с.', about: 'Больше сил — больше дыма, но большая турбина просыпается позже.' },
    { k: 'fd', look: 'tail', name: 'Передачи', min: 2.6, max: 4, step: 0.05, show: v => v.toLocaleString('ru-RU', { minimumFractionDigits: 2 }), about: 'Короткие (больше число) бодрее разгоняют, длинные дают максималку.' },
    { k: 'stiff', look: 'low', name: 'Подвеска', min: 0.6, max: 1.8, step: 0.05, show: v => Math.round(v * 100) + ' %', about: 'Жёсткая отзывается резче, мягкая прощает ошибки и бордюры.' },
    { k: 'lock', look: 'wheelF', name: 'Выворот', min: 38, max: 72, step: 1, show: v => v + '°', about: 'Чем сильнее выворачиваются колёса, тем глубже угол, из которого можно выехать.' },
  ]],
];
// Сохранённые настройки могли остаться от другой версии игры: берём только известные и в допустимых пределах
export function tidy(o) {
  const t = { ...STOCK }; for (const [, list] of PARTS) for (const p of list) { const v = o?.[p.k], n = (p.list || p.colors)?.length; if (typeof v === 'number' && isFinite(v)) t[p.k] = n ? clamp(Math.round(v), 0, n - 1) : clamp(v, p.min, p.max); } return t;
}

// Из настроек — в числа для физики. При STOCK получается ровно та машина, под которую игра настраивалась
export function derive(t) {
  const W = WINGS[t.wing], F = TYRES[t.tf], B = TYRES[t.tr], X = DRIVES[t.drive], rim = RIMS[t.rim].kg - 10.5, hw = t.width / 2000, out = Math.max(0, hw - 0.1375) + t.wide, pk = t.hp / HP, base = 2.78 + t.len, AF = 1.42 + t.len / 2 - X.cg, AR = 1.36 + t.len / 2 + X.cg;
  const mass = t.mass + W.kg + t.len * 110 + t.wide * 240 + (t.width - 275) * 0.1 + rim * 4 + (pk - 1) * 40, m = mass / 1500, l2 = (base / 2.78) ** 3, w = (t.width - 275) / 275, c = t.camber, lock = t.lock / 56, light = (1500 / mass) ** 0.25, flat = (1 - 0.5 * t.ride) * (1 + 0.4 * t.wide);      // light: чем меньше давит на шину, тем она цепче; flat: низкая и широкая машина меньше перегружает внешние колёса
  const xf = 0.9525 + out - hw, xr = 0.9775 + out - hw, zf = 1.42 + t.len / 2, zr = -1.36 - t.len / 2, low = 0.165 - 0.47;      // наружный край шины стоит вровень с крылом
  return {
    mass, base, AF, AR, cgy: 0.47 + t.ride, cgz: X.cg, WH: [[xf, zf], [-xf, zf], [xr, zr], [-xr, zr]], out, inertia: [2500 * m * l2, 2550 * m * l2, 620 * m * (1 + 2 * t.wide)],
    load: [AR, AR, AF, AF].map(a => mass * G * a / base / 2), ks: [44000, 44000, 40000, 40000].map(k => k * t.stiff * m), cs: [3900, 3900, 3500, 3500].map(k => k * Math.sqrt(t.stiff) * m), arb: [26000 * t.stiff, 9000 * t.stiff], bump: Math.max(0.012, 0.065 + t.ride * 0.7),
    gears: GEARS.map(g => g * t.fd), rev: 3.7 * t.fd, pk, tb: Math.min(0.55, 0.28 * pk ** 1.2), spool: 1500 + (pk - 1) * 900, br: 0.022 / pk, lock: 0.98 * lock, r: lock, front: X.front, pts: X.pts, ang: lock * X.ang * clamp(1 + 0.4 * (F.dry / B.dry - 1), 0.88, 1.12),      // ang — предельный угол заноса: цепкий перед и скользкий зад держат его глубже
    // k — множитель сцепления оси при влажности w2 (0 — сухо, 1 — ливень)
    muF: w2 => 1.28 * light * lerp(F.dry, F.wet, w2) * (1 + w * (0.28 - 0.62 * w2)) * (1 - 0.05 * (t.stiff - 1) * w2), muR: w2 => 1.17 * light * lerp(B.dry, B.wet, w2) * (1 + w * (0.28 - 0.62 * w2)) * (1 - 0.05 * (t.stiff - 1) * w2),
    cF: 1.45 + F.c, cR: 1.36 + B.c, lat: [flat * (1 + 0.045 * (1 - ((c - 3.5) / 3.5) ** 2)), flat * (1 + 0.02 * (1 - ((c - 3.5) / 3.5) ** 2))], lon: [(1 - 0.012 * c) * (X.front < 1 ? 1 : 0.88), 1 - 0.008 * c],
    clF: -t.ride * 1.5, clR: W.cl - t.ride * 1.5, drag: 0.46 + 0.6 * (W.cd + t.ride * 0.5 + t.wide * 1.2 + (t.width - 275) * 0.0003), J: 1.5 + rim * 0.1 + (t.width - 275) * 0.002,
    smoke: [F.smoke, B.smoke * t.width / 275], hl: 2.32 + t.len / 2, hb: 0.9 + out * 0.8,
    low: [[0.72, low, zf + 0.78 - X.cg], [-0.72, low, zf + 0.78 - X.cg], [0.8, low + 0.01, -X.cg], [-0.8, low + 0.01, -X.cg], [0.6, low + 0.06, zr - 0.78 - X.cg], [-0.6, low + 0.06, zr - 0.78 - X.cg]],      // точки днища: нос, пороги, корма
  };
}

// Характеристики: разгон считаем честно, по той же кривой мотора, передачам, развесовке и воздуху
export function specs(t) {
  const d = derive(t), m = d.mass; let v = 0, a = 0, g = 0, cut = 0, s = 0, t100 = 0, t200 = 0;
  for (; s < 90; s += 0.01) {
    const q = d.gears[g], rpm = v / WHEEL_R * q * 30 / PI; if (rpm > 6700 && g < 5 && cut <= 0) { g++; cut = 0.14; } cut -= 0.01;
    const shift = m * a * d.cgy / d.base, Nr = m * G * d.AF / d.base + shift + 0.6 * d.clR * v * v, Nf = m * G * d.AR / d.base - shift + 0.6 * d.clF * v * v, gas = Math.min(1, 0.35 + s * 1.3) * (1 - d.tb * Math.max(0, 1 - s / 0.8)), F = (cut > 0 ? SHIFT : 1) * gas * torque(Math.max(rpm, 2900)) * d.pk * q * 0.92 / WHEEL_R; if (rpm > 7300) break;
    a = (Math.min(F, 0.92 * ((d.front < 1 ? d.muR(0) * d.lon[1] * Nr : 0) + (d.front > 0 ? d.muF(0) * d.lon[0] * Nf : 0))) - d.drag * v * v - 12 * v) / (m + (4 * d.J + 0.17 * q * q) / WHEEL_R ** 2); v = Math.max(0, v + a * 0.01); if (!t100 && v > 100 / 3.6) t100 = s; if (!t200 && v > 200 / 3.6) t200 = s; if (t100 && cut < -0.6 && a < 0.03) break;
  }
  const Nf = m * G * d.AR / d.base, Nr = m * G * d.AF / d.base, front = d.muF(0) * d.lat[0] * Nf * d.AF, rear = d.muR(0) * d.lat[1] * Nr * d.AR;
  return { hp: t.hp, mass: m, t100: t100 || 90, t200: t200 ? t200 - t100 : 90, top: v * 3.6, grip: (d.muF(0) * d.lat[0] * Nf + d.muR(0) * d.lat[1] * Nr) / (m * G), wet: (d.muF(1) * Nf + d.muR(1) * Nr) * 0.78 / (m * G), down: 0.6 * (d.clR + d.clF) * (150 / 3.6) ** 2 / G, sharp: front / d.inertia[1], calm: rear / front * d.base ** 2 };
}
const num = (v, d) => v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }), rel = (v, b) => Math.round(v / b * 100) + ' %';
// from → to: от худшего к лучшему, поэтому у разгона и массы числа убывают
export const STATS = [
  { k: 't100', name: 'Разгон 0–100', from: 9, to: 3, show: v => num(v, 1) + ' с' }, { k: 't200', name: 'Разгон 100–200', from: 18, to: 3, show: v => num(v, 1) + ' с' }, { k: 'top', name: 'Максималка', from: 180, to: 370, show: v => Math.round(v) + ' км/ч' },
  { k: 'grip', name: 'Держит на сухом', from: 0.95, to: 1.65, show: v => num(v, 2) + ' g' }, { k: 'wet', name: 'Держит в дождь', from: 0.6, to: 1.2, show: v => num(v, 2) + ' g' }, { k: 'down', name: 'Прижим на 150', from: -60, to: 320, show: v => (v < 0 ? '−' : '') + Math.abs(Math.round(v)) + ' кг' },
  { k: 'sharp', name: 'Резвость в повороте', from: 3.2, to: 8.6, show: rel }, { k: 'calm', name: 'Устойчивость', from: 4, to: 12, show: rel }, { k: 'mass', name: 'Масса', from: 1850, to: 1150, show: v => Math.round(v) + ' кг' },
];
