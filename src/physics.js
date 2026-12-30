// physics.js — мир Cannon-es и модель машины. Столкновения, инерцию и вращение считает Cannon,
// а подвеска, шины и двигатель добавляют силы перед каждым шагом. Модуль не знает о графике: его можно гонять в Node
import * as CANNON from 'cannon-es';
import { clamp, lerp, sstep } from './util.js';
import { groundY, roadD } from './plan.js';
import { derive, torque, STOCK, G, SHIFT, WHEEL_R as R } from './tuning.js';

export const STEP = 1 / 120;                                 // подвеска и шины — жёсткие пружины, им нужен мелкий постоянный шаг
const { Vec3, Quaternion, Body, Box } = CANNON, PI = Math.PI, IDLE = 850, REDLINE = 7300;
// Кривая шины: сцепление растёт до пика около 10° увода и потом плавно падает
const mf = (s, B, C) => Math.sin(C * Math.atan(B * s));

// Кого проверять на столкновение: только тех, кто движется, то есть машину и сбитые предметы. Стены и спящие предметы друг с другом
// не встретятся. Далёких отсеиваем сразу: границы стен лежат одним плотным массивом, а про предмет достаточно знать, где он стоит
class Movers extends CANNON.Broadphase {
  walls = new Float64Array(0);                               // стены идут в мире первыми: [x от, x до, z от, z до] на каждую
  collisionPairs(world, a, b) {
    const l = world.bodies, n = l.length, W = this.walls, m = W.length / 4, still = q => q.type === Body.STATIC || q.sleepState === Body.SLEEPING;
    for (let i = m; i < n; i++) {
      const p = l[i]; if (still(p)) continue; if (p.aabbNeedsUpdate) p.updateAABB(); const { lowerBound: lo, upperBound: hi } = p.aabb, { x, z } = p.position, far = p.boundingRadius + 6;      // крупнее шести метров подвижных тел нет
      for (let j = 0, k = 0; j < m; j++, k += 4) if (W[k] <= hi.x && W[k + 1] >= lo.x && W[k + 2] <= hi.z && W[k + 3] >= lo.z && this.needBroadphaseCollision(p, l[j])) this.intersectionTest(p, l[j], a, b);
      for (let j = m; j < n; j++) { const q = l[j], o = q.position; if (Math.abs(o.x - x) < far && Math.abs(o.z - z) < far && (j > i || j < i && still(q)) && this.needBroadphaseCollision(p, q)) this.intersectionTest(p, q, a, b); }
    }
  }
}

// Кто кого касался. Cannon держит для этого таблицу «каждый с каждым» и обнуляет её на каждом шаге: на 470 тел это полторы миллисекунды кадра.
// Касаний же всегда единицы, поэтому помним только их
class Touches {
  pairs = new Set();
  key(a, b) { return a.id < b.id ? a.id * 1e6 + b.id : b.id * 1e6 + a.id; }
  get(a, b) { return this.pairs.has(this.key(a, b)) ? 1 : 0; }
  set(a, b, on) { if (on) this.pairs.add(this.key(a, b)); else this.pairs.delete(this.key(a, b)); }
  reset() { if (this.pairs.size) this.pairs.clear(); }
  setNumObjects() {}
}

export function createPhysics({ statics = [], parked = [], props = [] } = {}) {
  const world = new CANNON.World({ gravity: new Vec3(0, 0, 0), allowSleep: true });       // тяжесть прикладываем сами: у машины её несёт подвеска, у предметов — опорные точки
  world.collisionMatrix = new Touches(); world.collisionMatrixPrevious = new Touches(); world.broadphase = new Movers(); world.broadphase.useBoundingBoxes = true; world.solver.iterations = 10; world.defaultContactMaterial.friction = 0.22; world.defaultContactMaterial.restitution = 0.12;
  world.defaultContactMaterial.contactEquationStiffness = 2e7; world.defaultContactMaterial.contactEquationRelaxation = 4;
  // Кузов о кузов — мягче, чем о стену: положение соперника известно с точностью до пары сантиметров, и жёсткая пружина превращала бы их в пинок
  const metal = new CANNON.Material('кузов'); world.addContactMaterial(new CANNON.ContactMaterial(metal, metal, { friction: 0.1, restitution: 0.12, contactEquationStiffness: 2e7, contactEquationRelaxation: 9 }));

  // стены, столбы и деревья: по одному составному телу на квадрат 56×56 м
  const cells = new Map(); for (const [x, y, z, hx, hy, hz, ry = 0] of statics) { const k = Math.floor(x / 56) + '|' + Math.floor(z / 56); if (!cells.has(k)) cells.set(k, new Body({ mass: 0 })); cells.get(k).addShape(new Box(new Vec3(hx, hy, hz)), new Vec3(x, y, z), new Quaternion().setFromAxisAngle(Vec3.UNIT_Y, ry)); }
  for (const b of cells.values()) { b.updateAABB(); world.addBody(b); } world.broadphase.walls = Float64Array.from([...cells.values()].flatMap(({ aabb: { lowerBound: a, upperBound: b } }) => [a.x, b.x, a.z, b.z]));

  // ---- машина ----
  let T = derive(STOCK);                                     // все числа машины: база, масса, пружины, шины, мотор… Меняет их только api.tune()
  const hull = group => { const b = new Body({ mass: T.mass, linearDamping: 0, angularDamping: 0.02, allowSleep: false, material: metal, collisionFilterGroup: group }); b.addShape(new Box(new Vec3(0.9, 0.27, 2.32)), new Vec3(0, 0.08, -0.04 - T.cgz)); b.addShape(new Box(new Vec3(0.66, 0.24, 1.0)), new Vec3(0, 0.58, -0.4 - T.cgz)); return b; };
  // масса, моменты инерции и габарит кузова под настройки
  const fit = (b, T) => { b.mass = T.mass; b.invMass = 1 / T.mass; b.inertia.set(...T.inertia); b.invInertia.set(...T.inertia.map(i => 1 / i)); b.updateInertiaWorld(true); const s = b.shapes[0]; b.shapeOffsets[0].z = -0.04 - T.cgz; b.shapeOffsets[1].z = -0.4 - T.cgz; s.halfExtents.set(T.hb, 0.27, T.hl); s.updateConvexPolyhedronRepresentation(); s.updateBoundingSphereRadius(); b.updateBoundingRadius(); b.aabbNeedsUpdate = true; };
  const body = hull(2); world.addBody(body);
  const car = { body, cg: [T.cgy, T.cgz], wheels: T.WH.map(() => ({ d: 0, w: 0, N: 0, sx: 0, sy: 0, slip: 0, x: 0, y: 0, z: 0, on: true, vx: 0, off: 0 })), steer: 0, input: 0, gear: 1, rpm: IDLE, throttle: 0, brake: 0, hand: 0, rev: false, shift: 0, hold: 0, held: 1, rest: 0, te: 0, beta: 0, pb: 0, db: 0, speed: 0, vf: 0, vl: 0, boost: 0, grip: 1, wet: 0, belly: 0, bx: 0, bz: 0, assist: true, air: 0, jumps: 0, jolt: false, ghost: false, ax: 0, az: 0, aw: 0, prev: { p: new Vec3(), q: new Quaternion() }, pos: new Vec3(), quat: new Quaternion() };

  // ---- подвижные предметы: стоят на опорных точках, поэтому сами чувствуют бордюр ----
  const loose = [];
  const addLoose = (o, mass, half, pts, mu, y) => {
    const b = new Body({ mass, linearDamping: 0.05, angularDamping: 0.25, sleepSpeedLimit: 0.25, sleepTimeLimit: 0.6 }); b.collisionFilterGroup = 4; b.addShape(new Box(new Vec3(...half))); b.position.set(o.x, groundY(o.x, o.z) + y, o.z); b.quaternion.setFromAxisAngle(Vec3.UNIT_Y, o.a || 0); world.addBody(b); b.sleep();
    const l = { body: b, o, pts: pts.map(p => new Vec3(...p)), mu, k: mass * 420 / 4, c: mass * 30 / 4, y, home: b.position.clone(), hq: b.quaternion.clone(), moved: false }; loose.push(l); return l;
  };
  for (const p of parked) { const h = p.hy - 0.13; addLoose({ x: p.x, z: p.z, a: p.a, ref: p }, 1250, [p.hx, h, p.hz], [[1, 1], [-1, 1], [1, -1], [-1, -1]].flatMap(([s, t]) => [[s * (p.hx - 0.12), -h - 0.26, t * (p.hz - 0.85)], [s * (p.hx - 0.25), h, t * p.hz * 0.4]]), 0.72, h + 0.26); }
  for (const p of props) { const [hx, hy, hz] = p.half; addLoose({ ...p, ref: p }, p.mass, p.half, [1, -1].flatMap(s => [1, -1].flatMap(t => [[s * hx, -hy, t * hz], [s * hx * (p.top ?? 1), hy, t * hz * (p.top ?? 1)]])), p.mu ?? 0.6, hy); }

  const fw = new Vec3(), rel = new Vec3(), wr = new Vec3(), F = new Vec3(), tmp = new Vec3();
  function groundForces(l) {                                 // пружина, демпфер и сухое трение в каждой опорной точке
    const b = l.body; F.set(0, -b.mass * G, 0); b.applyForce(F, tmp.set(0, 0, 0));
    for (const p of l.pts) {
      b.quaternion.vmult(p, rel); const x = b.position.x + rel.x, y = b.position.y + rel.y, z = b.position.z + rel.z, pen = groundY(x, z) - y; if (pen <= 0) continue;
      b.angularVelocity.cross(rel, wr); const vx = b.velocity.x + wr.x, vy = b.velocity.y + wr.y, vz = b.velocity.z + wr.z, N = Math.max(0, l.k * pen - l.c * vy), v = Math.hypot(vx, vz), f = -l.mu * N / Math.max(v, 0.25); F.set(vx * f, N, vz * f); b.applyForce(F, rel);
    }
  }

  function gearbox(inp, wr2) {
    const c = car, GEARS = T.gears, ratio = GEARS[c.gear - 1], rpm = Math.abs(wr2) * ratio * 30 / PI; c.shift = Math.max(0, c.shift - STEP); c.hold += STEP;
    if (c.rev || c.shift > 0) return; const side = Math.abs(c.beta) > 0.25 && c.speed > 6;
    // вверх — только если машина и правда едет: при пробуксовке на месте следующая передача не нужна
    if (rpm > (side ? 7050 : 6700) && c.gear < 6 && c.hold > (side ? 0.35 : 0.2) && Math.max(Math.abs(c.vf), c.speed * 0.8) / R * GEARS[c.gear] * 30 / PI > 2300) { c.gear++; c.shift = 0.14; c.hold = 0; }
    else if (c.gear > 1 && c.hold > 0.22 && c.hand < 0.5) { const low = GEARS[c.gear - 2], after = Math.max(Math.abs(wr2), Math.abs(c.vf) / R * 0.9) * low * 30 / PI; if ((c.hold > 0.55 || after < 2600) && after < (side ? 5200 : inp.throttle > 0.7 ? 4700 : 3300)) { c.gear--; c.shift = 0.1; c.hold = 0; } }
  }

  // inp: throttle 0…1, brake 0…1, hand 0…1, steer −1…1 (плюс — влево), pad — газ и тормоз идут с курков, а не с клавиш
  function drive(inp) {
    const c = car, b = body, q = b.quaternion, v = b.velocity, w = b.angularVelocity, share = T.front;      // share — доля тяги на передних колёсах
    q.vmult(Vec3.UNIT_Z, fw); const fl = Math.hypot(fw.x, fw.z) || 1, hx = fw.x / fl, hz = fw.z / fl, vf = v.x * hx + v.z * hz, vl = v.x * hz - v.z * hx, sp = Math.hypot(vf, vl), up = 1 - 2 * (q.x * q.x + q.z * q.z);
    c.speed = sp; c.vf = vf; c.vl = vl; c.beta = sp > 1.5 ? Math.atan2(vl, Math.abs(vf)) : 0;

    // Педали. «Назад» включает заднюю передачу: после остановки — через треть секунды, а если машину уже несёт боком или задом — сразу, и она едет туда, куда её просят
    const slide = sp > 3 && Math.abs(vl) > (c.rev ? 0.5 : 1.2) * Math.abs(vf); c.rest = sp < 1 ? c.rest + STEP : 0; let thr = inp.throttle, brk = inp.brake;
    if (c.rev ? inp.throttle > 0.1 && (vf > -1.2 || slide) : inp.brake > 0.1 && inp.throttle < 0.1 && (vf < -0.8 || c.rest > 0.3 || slide && vf < 2.5)) { c.rev = !c.rev; c.gear = 1; c.throttle = c.te = 0; } if (c.rev) [thr, brk] = [brk, thr];
    // Клавиша бывает только нажатой или отпущенной, поэтому ногу изображаем сами: газ трогается сразу, а до пола идёт почти секунду. В заносе — быстрее, там им держат угол. Курок геймпада и так плавный
    const away = Math.abs(c.beta) > 0.2 && sp > 5, rise = inp.pad ? 7 : c.throttle < 0.35 ? 4.5 : away ? 3 : 1.3, fall = inp.pad ? 9 : away ? 5 : 3.2; c.throttle += clamp(thr - c.throttle, -STEP * fall, STEP * rise); c.brake += clamp(brk - c.brake, -STEP * 10, STEP * (inp.pad ? 8 : 5)); c.hand += clamp(inp.hand - c.hand, -STEP * 14, STEP * 14);
    // Ручник. Короткий рывок блокирует зад и срывает его в занос. Держат дольше — значит, хотят остановиться: зад отпускаем и тормозим всеми колёсами, с ABS. С газом ждём подольше: так входят в занос на скорости
    c.held = clamp(c.held + STEP * (inp.hand > 0.5 ? 1 : -6), 0, 1); const wait = inp.throttle > 0.3 ? 0.5 : 0.28, stop = sstep(wait, wait + 0.32, c.held) * c.hand, brake = Math.max(c.brake, stop), lock = c.hand * (1 - stop);

    // Руль. Клавиша задаёт не угол колёс, а увод относительно траектории: без нажатия колёса смотрят туда, куда едет машина
    c.input += clamp(inp.steer - c.input, -STEP * 6.5, STEP * 6.5);
    const back = c.rev || vf < -1, side = c.assist && !back ? sstep(0.16, 0.42, Math.abs(c.beta)) * sstep(1.5, 4, sp) * sstep(0.2, 0.6, c.throttle) : 0, go = Math.max(sstep(2.5, 8, vf), side), align = vf > 1 ? Math.atan2(vl + w.y * T.AF, vf) : 0;
    const range = back ? T.r * lerp(0.66, share === 1 ? 0.34 : 0.62, sstep(4, 14, sp)) : lerp(lerp(0.66 * T.r, c.assist ? 0.19 : 0.26, sstep(3, 15, sp)), 0.17, side); let u = c.input;      // в заносе даже на малой скорости руль ведёт по дуге, а не закручивает волчком. Задним ходом передние колёса идут последними: на сколько они вывернуты, под таким углом машина и заносится
    if (c.assist && u * c.beta < 0) u *= 1 - 0.97 * (c.rev ? sstep(0.6 * T.ang, 0.95 * T.ang, Math.abs(c.beta)) : sstep(0.36 * T.ang, 0.78 * T.ang, Math.abs(c.beta)) * go);    // у предела угла помощник перестаёт докручивать руль внутрь; предел зависит от выворота колёс и от шин
    c.steer += clamp(clamp(align * go * (c.assist ? 1 : 0.82) + u * range, -T.lock, T.lock) - c.steer, -STEP * 7.5, STEP * 7.5);

    // двигатель и коробка
    const P = c.wheels, axle = share * (P[0].w + P[1].w) / 2 + (1 - share) * P[2].w, ratio = c.rev ? T.rev : T.gears[c.gear - 1]; gearbox(inp, axle);      // axle — скорость ведущих колёс: по ней крутится мотор
    // Ручник размыкает сцепление, чтобы мотор не мешал колёсам встать. На переднем приводе задние колёса с мотором не связаны: там можно тянуть и держать ручник, пока он короткий
    const wheelRpm = Math.abs(axle) * ratio * 30 / PI, open = share < 1 ? c.hand > 0.4 : stop > 0.3, free = open || c.shift > 0, target = free ? lerp(IDLE, 6200, c.throttle) : Math.max(wheelRpm, IDLE + c.throttle * 2100); c.rpm += (Math.min(target, REDLINE + 80) - c.rpm) * (free ? 0.05 : 0.22);
    c.boost += ((c.throttle > 0.3 ? c.throttle * sstep(T.spool, T.spool + 1500, c.rpm) : 0) - c.boost) * (c.throttle > 0.3 ? T.br : 0.1);
    const bent = Math.max(sstep(0.05, 0.2, Math.abs(c.beta)), Math.abs(c.input)); let te = open ? 0 : wheelRpm > REDLINE ? -60 : (c.shift > 0 ? SHIFT : 1) * (c.throttle * torque(c.shift > 0 ? wheelRpm : c.rpm) * T.pk * (1 - T.tb + T.tb * c.boost) - (1 - c.throttle) * (22 + wheelRpm * 0.009) * clamp((c.rev ? -axle : axle) / 6, -1, 1));
    if (c.assist && te > 0) te *= 1 - 0.85 * (share === 1 ? sstep(2.2, 6.5, Math.abs(axle) * R - sp) : sstep(lerp(2, 4.5, bent), lerp(6, 11, bent), Math.abs(axle) * R - Math.hypot(vf, vl * 0.6)));            // лишнюю пробуксовку помощник прибирает
    c.te += (te - c.te) * (open ? 1 : 0.16); const td = (c.rev ? -1 : 1) * c.te * ratio * 0.92;      // валы и резина пружинят, поэтому тяга меняется за сотые доли секунды, а не мгновенно

    // подвеска
    let air = 0;
    for (let i = 0; i < 4; i++) { const p = P[i]; q.vmult(tmp.set(T.WH[i][0], -T.cgy, T.WH[i][1] - T.cgz), rel); p.rx = rel.x; p.ry = rel.y; p.rz = rel.z; p.x = b.position.x + rel.x; p.z = b.position.z + rel.z; p.y = groundY(p.x, p.z); p.pd = p.d; p.d = clamp(p.y - (b.position.y + rel.y), -0.1, 0.16); p.off = roadD(p.x, p.z); }
    // отбойник резиновый: сжимается жёстко, а назад отдаёт лишь 15 % силы, иначе бордюр подбрасывал бы машину на метр
    for (let i = 0; i < 4; i++) { const p = P[i], o = P[i ^ 1], bump = Math.max(0, p.d - T.bump) * 230000 * lerp(0.15, 1, sstep(-0.35, 0, (p.d - p.pd) / STEP)); p.on = p.d > -0.0999; p.N = p.on ? Math.max(0, T.load[i] + T.ks[i] * p.d + T.arb[i >> 1] * (p.d - o.d) + bump + clamp(T.cs[i] * (p.d - p.pd) / STEP, -4200, 5200)) * clamp(up, 0, 1) : 0; if (!p.on) air++; }
    c.air = air; b.applyForce(F.set(0, -T.mass * G, 0), tmp.set(0, 0, 0));

    // шины
    const cs = Math.cos(c.steer), sn = Math.sin(c.steer), Fx = [0, 0, 0, 0], K = [0, 0, 0, 0], w2 = c.wet * c.wet, muF = T.muF(w2), muR = T.muR(w2);
    for (let i = 0; i < 4; i++) {
      const p = P[i], front = i < 2, dx = front ? hx * cs + hz * sn : hx, dz = front ? hz * cs - hx * sn : hz, vx = (v.x + w.y * p.rz) * dx + (v.z - w.y * p.rx) * dz, vy = (v.x + w.y * p.rz) * dz - (v.z - w.y * p.rx) * dx;
      const den = Math.max(Math.abs(vx), Math.abs(p.w) * R, 1.6), sx = (p.w * R - vx) / den, sy = -vy / den, s = Math.hypot(sx, sy) + 1e-6, soft = p.off > 4.6 ? 0.8 : p.off > 0.1 ? 0.95 : 1;
      const a = i >> 1, mu = (front ? muF : muR) * c.grip * soft * (1 - 0.018 * (p.N / T.load[i] - 1)), f = mu * p.N * mf(s, front ? 11 : 12, front ? T.cF : T.cR); Fx[i] = f * sx / s * T.lon[a]; const fy = f * sy / s * T.lat[a]; K[i] = f / s * R / den;
      p.vx = vx; p.sx = sx; p.sy = sy; p.slip = p.on ? Math.hypot(p.w * R - vx, vy) * sstep(0.1, 0.24, s) : 0;
      F.set(Fx[i] * dx + fy * dz, p.N, Fx[i] * dz - fy * dx); b.applyForce(F, tmp.set(p.rx, p.ry * 0.72, p.rz));      // точку силы чуть поднимаем: так работает геометрия подвески, меньше клевков
    }
    // вращение колёс: неявная схема, поэтому устойчиво даже на месте
    // Полный привод связывает оси муфтой: кто буксует, отдаёт часть момента другому. У ведущего зада колёса заварены на одну ось, спереди и у ведомого зада каждое крутится само
    const abs = i => brake * (P[i].sx * (vf < 0 ? -1 : 1) < -0.14 && c.speed > 3 ? 0.25 : 1), mesh = open ? 0 : 0.17 * ratio * ratio, link = share > 0 && share < 1 && !open ? clamp((P[2].w - (P[0].w + P[1].w) / 2) * 30, -450, 450) : 0;
    const turn = (list, J, drive, stopT) => { let f = 0; for (const i of list) { J += STEP * K[i] * R; f += Fx[i]; } const n = P[list[0]].w + STEP * (drive - f * R) / J, br = STEP * stopT / J; for (const i of list) P[i].w = Math.abs(n) <= br ? 0 : n - Math.sign(n) * br; };
    for (const i of [0, 1]) turn([i], T.J + mesh * share / 2, (td * share + link) / 2, abs(i) * 2900);
    if (share < 1) turn([2, 3], 2 * T.J + mesh * (1 - share), td * (1 - share) - link, abs(2) * 2600 + lock * 7000); else for (const i of [2, 3]) turn([i], T.J, 0, abs(i) * 1300 + lock * 3500);

    // днище: точки, которые оказались ниже бордюра, скребут по нему и тормозят
    c.belly = 0; for (const l of T.low) { q.vmult(tmp.set(...l), rel); const x = b.position.x + rel.x, z = b.position.z + rel.z, pen = groundY(x, z) - b.position.y - rel.y; if (pen <= 0) continue; const N = clamp(60000 * pen - 1500 * v.y, 0, 5000), f = -0.4 * N / Math.max(sp, 1); b.applyForce(F.set(v.x * f, N, v.z * f), rel); if (pen > c.belly) { c.belly = pen; c.bx = x; c.bz = z; } }

    // воздух, качение и страховка от разворота. Прижим давит на оси, дальше его передают шинам пружины
    b.applyForce(F.set(-v.x * (T.drag * sp + 12), 0, -v.z * (T.drag * sp + 12)), tmp.set(0, 0, 0)); const air2 = 0.6 * vf * vf; if (air2 > 40) { q.vmult(tmp.set(0, 0, T.AF), rel); b.applyForce(F.set(0, -air2 * T.clF, 0), rel); q.vmult(tmp.set(0, 0, -T.AR), rel); b.applyForce(F.set(0, -air2 * T.clR, 0), rel); }
    const db = (Math.abs(c.beta) - c.pb) / STEP; c.pb = Math.abs(c.beta); c.db += (clamp(db, -6, 6) - c.db) * 0.25;
    if (c.assist && sp > 4 && vf > 0 && c.db > 0) b.torque.y += Math.sign(c.beta) * c.db * 15000 * sstep(0.3 * T.ang, 0.75 * T.ang, c.pb);      // чем ближе к предельному углу, тем труднее его увеличить
    if (c.assist && c.rev && vf < 0 && sp > 4 && c.throttle > 0.2 && c.db > 0) b.torque.y += Math.sign(c.beta) * -c.db * 15000 * sstep(0.35 * T.ang, 0.8 * T.ang, c.pb);      // задним ходом машину закручивает в другую сторону. Пока держат «назад», волчка не будет, а отпустили — разворот на 180°
    if (c.assist && !c.rev && vf < 2 && slide) b.torque.y += Math.sign(vl) * 9000 * c.throttle * sstep(3, 8, sp);      // несёт боком или задом, а просят вперёд: нос идёт туда, куда едем. Так заканчивается и разворот на 180°, и сорвавшийся занос
    const calm = c.rev ? stop : Math.max(stop, c.brake * sstep(0.2, 0.5, c.pb)); if (c.assist && calm > 0 && sp > 1) b.torque.y += clamp((vf > 0 ? c.beta * 16000 : 0) - w.y * T.inertia[1] * 4, -13000, 13000) * calm;      // долго тормозит — значит, хочет встать, а не крутиться: нос поворачиваем туда, куда едем
    if (sp < 0.4 && (thr < 0.05 || c.hand > 0.5)) { v.x *= 0.985; v.z *= 0.985; w.y *= 0.985; }
  }

  // ---- соперники: тела без подвески и мотора. Где им быть, решает прогноз по сети (remote.js), а удар Cannon считает по-настоящему, с их массой.
  // Группы: 1 — стены, 2 — своя машина, 4 — предметы, 8 — соперники. До стен и друг друга соперникам дела нет: это посчитали их компьютеры ----
  const rivals = new Set();

  const api = {
    world, car, loose, rivals, watch: null, still: false,    // watch — кто следит за касаниями в общем мире (things.js); still — время стоит, пока машину не переставят (place)
    addRival() { const b = hull(8); b.collisionFilterMask = 0; b.rival = true; return b; }, fit,
    // Сколько прошло времени — столько целых шагов; остаток идёт на сглаживание картинки. now — часы общего мира, мс: по ним соперники знают, где им быть
    step(dt, inp, now = 0) {
      if (api.still) return 0; api.acc = Math.min((api.acc || 0) + dt, 0.1); let n = 0;
      while (api.acc >= STEP) {
        api.acc -= STEP; n++; car.prev.p.copy(body.position); car.prev.q.copy(body.quaternion); const { x, z } = body.velocity, w = body.angularVelocity.y, t = now - api.acc * 1000; drive(inp);
        for (const l of loose) if (l.body.sleepState !== Body.SLEEPING) { groundForces(l); l.moved = true; } for (const r of rivals) r.before(t, STEP); world.step(STEP); for (const r of rivals) r.after(t, STEP); api.watch?.(t);
        const v = body.velocity, ax = (v.x - x) / STEP, az = (v.z - z) / STEP, hit = Math.hypot(ax, az) > 30; if (hit) car.jolt = true; for (const [k, a] of [['ax', ax], ['az', az], ['aw', (body.angularVelocity.y - w) / STEP]]) car[k] = hit ? 0 : car[k] + (a - car[k]) * 0.3;      // ускорение для прогноза у соседей; удар — не ускорение, его не продолжаем
      }
      const k = api.acc / STEP; car.prev.p.lerp(body.position, k, car.pos); car.prev.q.slerp(body.quaternion, k, car.quat); return n;
    },
    // Новые настройки вступают в силу сразу, даже на ходу: меняются масса, моменты инерции, габарит и всё, что читает drive()
    tune(t) {
      const { cgy, cgz } = T; T = derive(t); car.T = T; car.cg[0] = T.cgy; car.cg[1] = T.cgz; body.position.vadd(body.quaternion.vmult(tmp.set(0, T.cgy - cgy, T.cgz - cgz)), body.position); fit(body, T);      // тело Cannon стоит на центре тяжести: сдвинулся он, а не машина
    },
    place(x, z, a) {
      api.still = false; body.position.set(x, groundY(x, z) + T.cgy, z); body.quaternion.setFromAxisAngle(Vec3.UNIT_Y, a); body.velocity.setZero(); body.angularVelocity.setZero(); body.force.setZero(); body.torque.setZero();
      car.prev.p.copy(body.position); car.prev.q.copy(body.quaternion); car.pos.copy(body.position); car.quat.copy(body.quaternion); Object.assign(car, { jumps: car.jumps + 1, ax: 0, az: 0, aw: 0, steer: 0, input: 0, gear: 1, rpm: IDLE, throttle: 0, brake: 0, hand: 0, rev: false, shift: 0, hold: 0, held: 1, rest: 0, te: 0, beta: 0, pb: 0, db: 0, speed: 0 }); for (const p of car.wheels) { p.w = 0; p.d = 0; p.pd = 0; p.slip = 0; }
    },
    restore() { for (const l of loose) { l.body.position.copy(l.home); l.body.quaternion.copy(l.hq); l.body.velocity.setZero(); l.body.angularVelocity.setZero(); l.body.sleep(); l.moved = true; } },
  };
  api.tune(STOCK); return api;
}
