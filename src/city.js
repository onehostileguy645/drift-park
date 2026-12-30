// city.js — геометрия города по плану: асфальт, бордюры, тротуары, дома, уличная мебель, деревья
import * as THREE from 'three';
import { TAU, V3, rng, R, rnd, pick, clamp, lerp } from './util.js';
import { scene, renderer, put, at, box, cyl, lathe, wire, rod, sweep, planarUV, geoOf, assemble, instances, mesh } from './core.js';
import { buildPlaces } from './places.js';
import { BUILDINGS, CURBS, LAMPS, TREES, SIGNALS, MARKS, ROADS, LOT, PARK, HALF, COAST, CURB, GROUND_H, FLOOR_H, WALK, contours, field, isOuter, area, roadD, roadDist, resample, inward, curbH, green, shore, zone } from './plan.js';
import { M, U, pbr, paintOf, plasticOf, glowOf, windowsOn, windowOf } from './materials.js';
import { TEX, SIGN, DECAL } from './textures.js';

export const floors = [], LENS = { mesh: null, at: [] }, BOXES = [];   // floors — асфальт (скрываем в зеркальном проходе), LENS — линзы светофоров, BOXES — неподвижные препятствия
const solid = (x, y, z, hx, hy, hz, ry = 0) => BOXES.push([x, y, z, hx, hy, hz, ry]);

// ---------------- земля ----------------
function buildGround() {
  // асфальт режем на четверти 448×448 м: те, что за спиной, видеокарта не рисует
  const S = 2, Q = 224;
  for (let a = -HALF; a < HALF; a += Q * S) for (let b = -HALF; b < HALF; b += Q * S) {
    const P = [], D = [], I = [], id = new Map(), v = (i, j) => { const k = i * 1000 + j; if (!id.has(k)) { const x = a + i * S, z = b + j * S; id.set(k, P.length / 3); P.push(x, 0, z); D.push(roadD(x, z)); } return id.get(k); };
    for (let i = 0; i < Q; i++) for (let j = 0; j < Q; j++) { const x = a + i * S, z = b + j * S; if (Math.min(roadD(x, z), roadD(x + S, z), roadD(x, z + S), roadD(x + S, z + S)) > 0.4) continue; const e = v(i, j), f = v(i, j + 1), g = v(i + 1, j), h = v(i + 1, j + 1); I.push(e, f, g, g, f, h); }
    const n = P.length / 3; if (!n) continue; const g = geoOf(P, Array.from({ length: n * 3 }, (_, i) => i % 3 === 1 ? 1 : 0), Array.from({ length: n * 2 }, (_, i) => P[(i >> 1) * 3 + (i & 1 ? 2 : 0)]), I);
    g.setAttribute('aD', new THREE.Float32BufferAttribute(D, 1)); const m = mesh(g, M.road, false); m.renderOrder = 4; m.matrixAutoUpdate = false; scene.add(m); floors.push(m);
  }

  // Плоский многоугольник с дырами. Высоту каждой вершины задаёт бордюр: за городом он почти вровень с землёй
  const flat = (l, y, mat, holes = []) => {
    const pts = q => q.map(p => new THREE.Vector2(p[0], -p[1])), sh = new THREE.Shape(pts(l)); for (const h of holes) sh.holes.push(new THREE.Path(pts(h)));
    const q = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), uv = q.attributes.uv, p = q.attributes.position; for (let i = 0; i < uv.count; i++) { uv.setXY(i, p.getX(i), p.getZ(i)); p.setY(i, curbH(p.getX(i), p.getZ(i)) + y); } mat.userData.cast = false; put(mat, q);
  };
  // бордюр опускаем так же, как землю за ним
  const curb = g => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) * curbH(p.getX(i), p.getZ(i)) / CURB); return g; };
  const land = [...COAST, [HALF, -HALF], [-HALF, -HALF]], base = contours(0.26, 0.02), hole = base.filter(isOuter); flat(land, -0.002, M.walk, hole); for (const l of base) if (!isOuter(l)) flat(l, -0.002, M.walk);
  for (const l of CURBS) put(M.curb, curb(sweep(l, [[0, -0.05], [0, CURB - 0.025], [-0.025, CURB], [-0.3, CURB]], { closed: true, smooth: true })));
  // луга и лесная земля: всё, что за городом дальше полутора метров от асфальта
  const wild = contours(0, 0.03, field((x, z, d) => Math.min(d - 1.5, Math.max(-262 - z, -197 - x), shore(x) - 3.5 - z))), holes = wild.filter(isOuter), size = l => Math.abs(area(l)), within = (p, l) => { let c = false; for (let q = 0, w = l.length - 1; q < l.length; w = q++) if ((l[q][1] > p[1]) !== (l[w][1] > p[1]) && p[0] < (l[w][0] - l[q][0]) * (p[1] - l[q][1]) / (l[w][1] - l[q][1]) + l[q][0]) c = !c; return c; };
  const shells = wild.filter(l => !isOuter(l)).sort((a, b) => size(a) - size(b)).map(l => ({ l, h: [] })); for (const h of holes) shells.find(s => size(s.l) > size(h) && within(h[0], s.l))?.h.push(h); for (const s of shells) if (size(s.l) > 6) flat(s.l, 0.02, M.grass, s.h);
  // за краем карты земля тянется до горизонта, на юге — море
  const plane = (mat, x0, z0, x1, z1, y) => { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2), uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < 4; i++) uv.setXY(i, p.getX(i), p.getZ(i)); return g; };
  for (const [a, b, d, e] of [[-1500, -1500, 1500, -HALF], [-1500, -HALF, -HALF, 302], [HALF, -HALF, 1500, 331]]) put(M.grass, plane(M.grass, a, b, d, e, 0.03));
  const sea = mesh(plane(M.water, -1500, 290, 1500, 1500, -1.35), M.water, false); sea.renderOrder = 5; sea.matrixAutoUpdate = false; scene.add(sea); floors.push(sea);
  const near = (l, x, z, r) => Math.hypot(l.reduce((s, p) => s + p[0], 0) / l.length - x, l.reduce((s, p) => s + p[1], 0) / l.length - z) < r;
  for (const [lv, f] of [[3, l => near(l, PARK.x, PARK.z, 20)], [1.6, l => near(l, LOT.x, LOT.z, 45)], [1.5, l => near(l, 0, 0, 5)]]) for (const l of contours(lv, 0.03)) if (!isOuter(l) && Math.abs(area(l)) < 9000 && f(l)) { flat(l, 0.05, M.grass); put(M.curb, sweep(l, [[0.1, CURB - 0.02], [0.1, CURB + 0.09], [-0.02, CURB + 0.09], [-0.02, CURB + 0.03]], { closed: true, smooth: true })); }
  // набережная: гранитная стенка до воды, парапет и чугунные перила. Коробка для физики выше парапета: с разгона через него не перелететь
  put(M.stone, sweep(COAST, [[0, -2.4], [0, 0.02], [0.12, 0.02], [0.12, 0.2], [0.05, 0.24], [0.05, 0.5], [0.1, 0.52], [0.1, 0.62], [-0.38, 0.62], [-0.38, 0.52], [-0.33, 0.5], [-0.33, 0]], { tile: 1.6 }));
  for (const y of [0.82, 1.06]) for (let i = 0; i < COAST.length - 1; i++) rod(M.iron, [COAST[i][0], y, COAST[i][1] - 0.14], [COAST[i + 1][0], y, COAST[i + 1][1] - 0.14], y > 1 ? 0.045 : 0.025, undefined, 5, true);
  for (const p of resample(COAST, 2.6)) put(M.iron, box(0.07, 0.5, 0.07), p.x, 0.84, p.z - 0.14);
  for (let i = 0; i < COAST.length - 1; i++) { const [a, b] = COAST[i], [d, e] = COAST[i + 1], L = Math.hypot(d - a, e - b); solid((a + d) / 2, 1.4, (b + e) / 2 - 0.14, L / 2 + 0.2, 1.7, 0.24, -Math.atan2(e - b, d - a)); }
}

// Разметку рисуем в одну большую текстуру вида сверху. В ней лежит не цвет, а расстояние до края краски,
// поэтому линии остаются резкими вплотную, хотя на пиксель приходится 11 см
export function bakeMarks() {
  const n = MARKS.length / 6, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
  const a = new Float32Array(n * 3), b = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a.set(MARKS.slice(i * 6, i * 6 + 3), i * 3); b.set(MARKS.slice(i * 6 + 3, i * 6 + 6), i * 3); }
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 3)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 3));
  const m = new THREE.ShaderMaterial({
    vertexShader: `attribute vec3 aA, aB; varying vec2 vP; varying vec3 vB; void main() { vec2 e = aB.xy + 0.35; vP = position.xy * e; vB = aB; float s = sin(aA.z), c = cos(aA.z); vec2 w = aA.xy + vec2(c, -s) * vP.x + vec2(s, c) * vP.y; gl_Position = vec4(w.x / ${HALF}.0, -w.y / ${HALF}.0, 0.0, 1.0); }`,
    fragmentShader: `varying vec2 vP; varying vec3 vB; void main() { vec2 d = vB.xy - abs(vP); if (vB.z > 0.5) gl_FragColor = vec4(0.0, smoothstep(-0.3, 0.3, d.x) * smoothstep(-0.35, 0.35, d.y), 0.0, 1.0); else gl_FragColor = vec4(clamp(0.5 + min(d.x, d.y) * 2.0, 0.0, 1.0), 0.0, 0.0, 1.0); }`,
    depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; const s = new THREE.Scene(); s.add(q);
  const rt = new THREE.WebGLRenderTarget(HALF / 448 * 8192, HALF / 448 * 8192, { format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 12 });
  renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(s, new THREE.Camera()); renderer.setRenderTarget(null); U.tMark.value = rt.texture; g.dispose(); m.dispose();
}

// ---------------- дома ----------------
function wallQuads(b, walls) {
  const p = [], n = [], u = [], f = [], t = [], I = [], c = new THREE.Color(b.tint);
  for (const [a, e, W, seed, shop, H = b.H, fl = b.floors] of walls) {
    const L = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, nx = -(e[1] - a[1]) / L, nz = (e[0] - a[0]) / L, q = [[a, 0, 0.1], [e, L, 0.1], [e, L, H], [a, 0, H]];
    const v = p.length / 3; I.push(v, v + 1, v + 2, v, v + 2, v + 3); for (const [k, x, y] of q) { p.push(k[0], y, k[1]); n.push(nx, 0, nz); u.push(x, y); f.push(W, fl, seed, shop); t.push(c.r, c.g, c.b); }
  }
  const g = geoOf(p, n, u, I); g.setAttribute('aF', new THREE.Float32BufferAttribute(f, 4)); g.setAttribute('aTint', new THREE.Float32BufferAttribute(t, 3)); return g;
}
function signBox(cell, w, h, d, both) {                     // у коробки вывеска на лице, а торцы — цвет её фона
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, [x, y, a, b] = cell;
  for (let i = 0; i < 24; i++) { const face = i >> 2; if (face === 4 || (both && face === 5)) uv.setXY(i, x + uv.getX(i) * a, y + uv.getY(i) * b); else uv.setXY(i, x + 0.002, y + 0.002); } return g;
}
function buildHouses() {
  const zinc = paintOf(0x8b8f90), rail = paintOf(0x24272a), acM = plasticOf(0xc9c8c2), cloth = [0x8c2f28, 0x2f5a46, 0x31496b, 0xb98a3a].map(plasticOf), dent = box(0.16, 0.2, 0.2), panels = [0x7d8f98, 0xa8765a, 0x8d9a76, 0xc4b8a0].map(paintOf);
  BUILDINGS.forEach((b, bi) => {
    const r = rng(b.seed * 7 + bi), { pts, back, H, style } = b, n = pts.length, walls = [];
    for (let i = 0; i < n - 1; i++) walls.push([pts[i], pts[i + 1], Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]), b.seed + i * 17, b.shop ? 1 : 0]);
    walls.push([back[0], pts[0], 1, 0, 0], [pts[n - 1], back[n - 1], 1, 0, 0]); for (let i = n - 1; i > 0; i--) walls.push([back[i], back[i - 1], Math.hypot(back[i][0] - back[i - 1][0], back[i][1] - back[i - 1][1]), b.seed + 400 + i, 0]);
    if (b.zone === 'neon') {                                  // высотки: светящийся карниз, у стеклянных ещё и рёбра; на крыше — рама, мачта с красным огнём
      const g = glowOf([0xff2f8e, 0x24b0ff, 0x9a4bff, 0x19e6b4, 0xff8a2a][b.seed % 5], style === 3 ? 3.2 : 2.2); put(g, sweep(pts, [[0.06, H - 0.24], [0.16, H - 0.24], [0.16, H - 0.06], [0.06, H - 0.06]]));
      if (style === 3) { for (const p of [pts[0], pts[n - 1]]) put(g, box(0.14, H - 5, 0.14), p[0], H / 2 + 2, p[1]); if (b.seed % 3 === 0) put(g, sweep(pts, [[0.06, H * 0.62], [0.13, H * 0.62], [0.13, H * 0.62 + 0.12], [0.06, H * 0.62 + 0.12]])); }
      if (b.floors > 13) { const x = (pts[0][0] + back[n - 1][0]) / 2, z = (pts[0][1] + back[n - 1][1]) / 2; rod(rail, [x, H - 0.5, z], [x, H + 9, z], 0.14, 0.05); put(glowOf(0xff2010, 9, M.blink), box(0.4, 0.4, 0.4), x, H + 9.1, z); put(M.concrete, box(7, 2.6, 5), x, H + 0.8, z, 0, b.seed); }
    }
    put(M.facade[style], wallQuads(b, walls));
    const rp = [], ru = []; for (let i = 0; i < n - 1; i++) for (const q of [pts[i], pts[i + 1], back[i + 1], pts[i], back[i + 1], back[i]]) { rp.push(q[0], H - 0.5, q[1]); ru.push(q[0] / 3, q[1] / 3); } put(M.concrete, geoOf(rp, null, ru));

    // карниз, пояс над первым этажом, крышка парапета
    if (style === 0) { put(M.plaster, sweep(pts, [[0, H - 1.15], [0.1, H - 1.15], [0.1, H - 0.95], [0.16, H - 0.9], [0.42, H - 0.66], [0.5, H - 0.6], [0.5, H - 0.4], [0.56, H - 0.36], [0.56, H - 0.28], [-0.05, H - 0.2], [-0.05, H]], { tile: 3 })); put(M.plaster, sweep(pts, [[0, 3.98], [0.12, 4], [0.2, 4.1], [0.2, 4.2], [0, 4.26]], { tile: 3 })); }
    else if (style !== 3) put(M.stone, sweep(pts, [[0, H - 0.12], [0.09, H - 0.12], [0.09, H + 0.03], [-0.32, H + 0.03], [-0.32, H - 0.5]], { tile: 1.6 }));
    if (style === 1) put(M.stone, sweep(pts, [[0, 3.96], [0.1, 3.96], [0.1, 4.2], [0, 4.24]], { tile: 1.6 })); if (style === 3) put(M.dark, sweep(pts, [[0, 3.72], [0.35, 3.72], [0.35, 4.05], [0, 4.05]]));

    for (let i = 0; i < n - 1; i++) {
      const [a, e, W] = walls[i], cols = windowsOn(style, W), pw = W / Math.max(1, cols), [, ww, wh, yc] = windowOf(style), ry = Math.atan2(-(e[1] - a[1]) / W, (e[0] - a[0]) / W), bays = b.shop ? Math.max(1, Math.floor(W / 4.2 + 0.4)) : 0, bw = W / Math.max(1, bays);
      solid((a[0] + e[0]) / 2 - Math.sin(ry) * 1, 10, (a[1] + e[1]) / 2 - Math.cos(ry) * 1, W / 2 + 0.2, 12, 1, ry);
      at(a[0], 0, a[1], ry, () => {
        if (style === 0) for (let x = 0.3; x < W - 0.2; x += 0.62) put(M.plaster, dent, x, H - 0.8, 0.2);
        if (style < 2 && i === 0) { rod(zinc, [0.3, H - 1.1, 0.14], [0.3, 0.45, 0.14], 0.055); rod(zinc, [0.3, 0.47, 0.13], [0.3, 0.3, 0.34], 0.055); for (let y = 2; y < H - 1; y += 2.6) put(rail, box(0.16, 0.05, 0.18), 0.3, y, 0.08); }
        if (W < 2.5) return;
        const col = c => (c + 0.5) * pw, fy = f => GROUND_H + f * FLOOR_H;
        for (let c = 0; c < cols; c++) {
          if (style === 2 && c % 4 === bi % 4) for (let f = 0; f < b.floors; f++) { const y = fy(f), pm = panels[(bi + (r() < 0.2 ? 1 : 0)) % 4]; put(M.concrete, box(2.9, 0.14, 1.15), col(c), y + 0.12, 0.57); put(pm, box(2.9, 0.92, 0.05), col(c), y + 0.68, 1.1); for (const s of [-1, 1]) put(pm, box(0.05, 0.92, 1.1), col(c) + s * 1.43, y + 0.68, 0.56); put(rail, box(2.94, 0.05, 0.07), col(c), y + 1.17, 1.1); if (r() < 0.45) { put(M.glass, box(2.8, 1.55, 0.03), col(c), y + 1.98, 1.1); for (const x of [-1.42, 0, 1.42]) put(plasticOf(0xd8d6cf), box(0.06, 1.6, 0.06), col(c) + x, y + 1.98, 1.1); put(plasticOf(0xd8d6cf), box(2.9, 0.07, 0.07), col(c), y + 2.78, 1.1); } }
          if (style === 0 && c % 3 === 1 && r() < 0.6) { const f = r() * Math.min(3, b.floors) | 0, y = fy(f); put(M.plaster, box(2, 0.16, 0.95), col(c), y + 0.22, 0.47); for (const s of [-1, 1]) put(M.plaster, box(0.18, 0.4, 0.6), col(c) + s * 0.8, y - 0.05, 0.3); put(rail, box(2, 0.05, 0.05), col(c), y + 1.3, 0.92); put(rail, box(2, 0.03, 0.03), col(c), y + 0.42, 0.92); for (let k = 0; k <= 13; k++) put(rail, box(0.02, 0.9, 0.02), col(c) - 0.98 + k * 0.151, y + 0.85, 0.92); for (const s of [-1, 1]) { put(rail, box(0.05, 0.05, 0.92), col(c) + s * 0.98, y + 1.3, 0.46); for (let k = 1; k < 6; k++) put(rail, box(0.02, 0.9, 0.02), col(c) + s * 0.98, y + 0.85, k * 0.15); } }
          if (style < 3 && r() < 0.13) { const f = r() * b.floors | 0, x = col(c) + (r() < 0.5 ? -1 : 1) * (ww / 2 + 0.52); if (x > 0.6 && x < W - 0.6) { put(acM, box(0.82, 0.56, 0.3, 0.02), x, fy(f) + yc - wh / 2 + 0.1, 0.26); put(M.dark, cyl(0.2, 0.2, 0.02, 16), x - 0.12, fy(f) + yc - wh / 2 + 0.1, 0.415, Math.PI / 2); put(rail, box(0.7, 0.04, 0.34), x, fy(f) + yc - wh / 2 - 0.2, 0.2); } }
        }
        for (let k = 0; k < bays; k++) {
          const x = (k + 0.5) * bw; if (r() < 0.62) { const w = Math.min(2.7, bw - 0.7); put(M.sign, signBox(pick(SIGN.shop), w, w / 4, 0.1), x, 3.66, 0.09); }
          if (style !== 3 && r() < 0.3) { const m = cloth[(bi + k) % 4]; put(m, box(bw - 0.5, 0.03, 1.25), x, 3.05, 0.62, 0.42); put(m, box(bw - 0.5, 0.2, 0.02), x, 2.72, 1.19); }
        }
        if (W > 9 && r() < (b.zone === 'neon' ? 0.95 : 0.5)) { const x = lerp(2, W - 2, r()), y = 6.2 + r() * 2.4; put(M.sign, signBox(pick(SIGN.blade), 0.92, 2.76, 0.16, true), x, y, 0.72, 0, Math.PI / 2); for (const s of [-1, 1]) put(rail, box(0.05, 0.05, 0.4), x, y + s * 1.1, 0.16); }
      });
    }
  });
  // дальние башни: силуэт города за краем карты, на юге — за водой. На западе вместо них низкий пригород: башни закрывали закатное солнце, и на улицы оно не попадало
  const r = rng(404);
  for (let i = 0; i < 104; i++) {
    const a = i / 104 * TAU + r() * 0.05, k = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), d = k * (Math.sin(a) * k > 0.8 ? 640 : 520) + r() * 130, w = 18 + r() * 18, q = 15 + r() * 12, x = Math.cos(a) * d, z = Math.sin(a) * d, high = 12 + (r() * r() * 30 | 0), fl = Math.abs(a - 3.05) < 0.72 ? 2 + high % 4 : high, t = r() * 1.5, c = Math.cos(t), s = Math.sin(t), P = [[w, q], [w, -q], [-w, -q], [-w, q]].map(([u, v]) => [x + (u * c - v * s) / 2, z + (u * s + v * c) / 2]), st = r() < 0.6 ? 2 : 3, H = GROUND_H + fl * FLOOR_H + 2;
    put(M.facade[st], wallQuads({ tint: pick([0xb9b5ac, 0x9aa6ae, 0xc2b7a2]), H, floors: fl }, P.map((p, k) => [p, P[(k + 1) % 4], k & 1 ? w : q, 300 + i * 9 + k, 0, H, fl])));
    if (fl > 24) put(glowOf(0xff2010, 14, M.blink), box(1.4, 1.4, 1.4), x, H + 1, z);
  }
}

// ---------------- улица ----------------
function buildStreet() {
  const pole = paintOf(0x3b4146), black = paintOf(0x1c1e20), posts = LAMPS.filter(l => !l.tun), T = (l) => l.map(p => [p.x, curbH(p.x, p.z), p.z, Math.atan2(p.nx, p.nz), p.h / 8.4]);
  const lamp = assemble(() => {
    put(pole, lathe([[0.17, 0], [0.17, 0.5], [0.12, 0.6], [0.075, 5], [0.055, 7.9], [0, 7.95]], 10)); put(pole, wire([[0, 7.7, 0], [0, 8.25, 0.35], [0, 8.42, 1.1], [0, 8.4, 1.8]], 0.035, 10, 6));
    put(pole, box(0.27, 0.09, 0.78, 0.03), 0, 8.42, 2.05); put(M.lampGlass, box(0.2, 0.03, 0.6), 0, 8.365, 2.08); put(pole, box(0.16, 0.5, 0.05), 0, 1.1, 0.13);
  });
  const lampLo = assemble(() => { put(pole, cyl(0.055, 0.12, 8, 5, 1, true), 0, 4, 0); rod(pole, [0, 7.9, 0], [0, 8.42, 1.7], 0.04, 0.035, 4, true); put(pole, box(0.27, 0.09, 0.78), 0, 8.42, 2.05); put(M.lampGlass, box(0.2, 0.03, 0.6), 0, 8.365, 2.08); });
  instances(lamp, T(posts), { far: 330, hide: 3.2, lod: { at: 42, parts: lampLo }, proxy: lampLo }); for (const l of posts) solid(l.x, 2, l.z, l.big ? 0.22 : 0.14, 2, l.big ? 0.22 : 0.14);

  const sig = assemble(() => { put(black, cyl(0.055, 0.065, 3.4, 10), 0, 1.7, 0); put(black, box(0.3, 0.92, 0.2, 0.03), 0, 3.05, 0.14); for (let i = 0; i < 3; i++) { put(black, new THREE.CylinderGeometry(0.125, 0.125, 0.16, 14, 1, true, Math.PI * 0.55, Math.PI * 0.9 * 1.0).rotateX(Math.PI / 2).rotateZ(Math.PI / 2 * 0), 0, 3.33 - i * 0.28, 0.3); put(plasticOf(0x30302f), cyl(0.11, 0.11, 0.02, 16), 0, 3.33 - i * 0.28, 0.245, Math.PI / 2); } put(black, box(0.4, 0.05, 0.4), 0, 0.02, 0); });
  instances(sig, SIGNALS.map(s => [s.x, CURB, s.z, s.a, 1]), { prop: true, far: 220 }); for (const s of SIGNALS) solid(s.x, 1.7, s.z, 0.1, 1.7, 0.1);
  const lens = new THREE.ShaderMaterial({ vertexShader: 'varying vec3 vC; varying float vZ; void main() { vC = instanceColor; vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vZ = -p.z; gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec3 vC; varying float vZ; void main() { gl_FragColor = vec4(vC, vZ); }' }), o = new THREE.Object3D();
  LENS.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 8, 3, 0, TAU, 0, 1.2).rotateX(Math.PI / 2).scale(1, 1, 0.5), lens, SIGNALS.length * 3); LENS.mesh.frustumCulled = false; scene.add(LENS.mesh);
  SIGNALS.forEach((s, k) => { for (let i = 0; i < 3; i++) { o.position.set(0, 3.33 - i * 0.28, 0.24).applyAxisAngle(V3(0, 1, 0), s.a).add(V3(s.x, CURB, s.z)); o.rotation.set(0, s.a, 0); o.updateMatrix(); LENS.mesh.setMatrixAt(k * 3 + i, o.matrix); LENS.mesh.setColorAt(k * 3 + i, new THREE.Color(0)); LENS.at.push([s.phase, i]); } });

  // скамейки, урны, остановки, щиты
  const bench = assemble(() => { for (let i = 0; i < 4; i++) put(M.wood, box(1.9, 0.045, 0.105, 0, 0.9), 0, 0.46, -0.18 + i * 0.125); for (let i = 0; i < 3; i++) put(M.wood, box(1.9, 0.1, 0.035, 0, 0.9), 0, 0.62 + i * 0.125, -0.28 - i * 0.035, -0.25); for (const x of [-0.75, 0.75]) { put(M.iron, box(0.06, 0.05, 0.56), x, 0.42, -0.02); put(M.iron, box(0.06, 0.44, 0.06), x, 0.21, 0.18); put(M.iron, box(0.06, 0.96, 0.06), x, 0.46, -0.28, -0.12); } });
  const bin = assemble(() => { put(black, lathe([[0.2, 0], [0.23, 0.05], [0.26, 0.78], [0.28, 0.8], [0.28, 0.84], [0.23, 0.84], [0.21, 0.5]], 16)); });
  const bl = [], wl = []; const wide = ROADS.filter(q => q.trees), tram = wide.filter(q => q.id === 'prospekt' || q.id === 'avenue'), free = (x, z, d) => [...LAMPS, ...SIGNALS, ...TREES].every(l => Math.hypot(l.x - x, l.z - z) > d);
  for (const l of contours(1.5, 0.3)) resample([...l, l[0]], 1).forEach((p, i) => { if (i % 13) return; const nx = -p.tz, nz = p.tx; if (green(p.x, p.z) > 0.5 || !wide.some(q => roadDist(q, p.x, p.z) < 2.2) || !free(p.x, p.z, 1.6)) return; if (i % 26) bl.push([p.x, CURB, p.z, Math.atan2(-nx, -nz), 1]); else wl.push([p.x, CURB, p.z, 0, 1]); });
  for (let i = 0; i < 14; i++) { const a = i / 14 * TAU, x = PARK.x + Math.cos(a) * 24, z = PARK.z + Math.sin(a) * 24; if (roadD(x, z) > 6 && free(x, z, 1.5)) bl.push([x, CURB + 0.05, z, Math.atan2(PARK.x - x, PARK.z - z), 1]); }
  instances(bench, bl, { prop: true, far: 110 }); instances(bin, wl, { prop: true, far: 110 }); for (const b of bl) solid(b[0], 0.6, b[2], 0.95, 0.45, 0.25, b[3]); for (const b of wl) solid(b[0], 0.55, b[2], 0.2, 0.4, 0.2);

  const stop = () => { for (const [x, z] of [[-2, -0.7], [2, -0.7], [-2, 0.55], [2, 0.55]]) put(black, box(0.07, 2.5, 0.07), x, 1.25, z); put(black, box(4.5, 0.09, 1.75), 0, 2.52, -0.05); put(M.glass, box(3.9, 1.9, 0.02), 0, 1.25, -0.7); for (let i = 0; i < 3; i++) put(M.wood, box(2.6, 0.04, 0.11, 0, 0.9), -0.4, 0.47, -0.52 + i * 0.13); for (const x of [-1.5, 0.7]) put(black, box(0.06, 0.46, 0.35), x, 0.23, -0.4); put(M.sign, signBox(SIGN.poster[1], 1.15, 1.75, 0.14, true), 2.0, 1.3, -0.08, 0, Math.PI / 2); };
  const board = (c, w, h) => () => { for (const x of [-w * 0.3, w * 0.3]) put(M.dark, cyl(0.1, 0.12, 4.2, 10), x, 2, -0.1); put(black, box(w + 0.25, h + 0.25, 0.22), 0, 4 + h / 2, -0.06); put(M.sign, signBox(c, w, h, 0.1), 0, 4 + h / 2, 0.05); for (const x of [-w * 0.3, 0, w * 0.3]) rod(black, [x, 3.9, 0.05], [x, 3.75, 0.9], 0.025); };
  const place = (x, z, fn, hx, hz) => { const g = inward(x, z, 2), ry = Math.atan2(-g[0], -g[1]); at(x, CURB, z, ry, fn); solid(x, 1.4, z, hx, 1.3, hz, ry); };
  const onWalk = (x, z, d) => { for (let i = 0; i < 60; i++) { const e = d - roadD(x, z); if (Math.abs(e) < 0.02) break; const g = inward(x, z); x += g[0] * e * 0.7; z += g[1] * e * 0.7; } return [x, z]; };
  for (const [x, z] of [[-60, 15], [58, -14], [-178, 40], [178, -60], [30, 178]]) place(...onWalk(x, z, 2.2), stop, 2.3, 0.9);
  for (const [x, z, c, w, h] of [[14, 27, 0, 6, 3], [-20, -22, 1, 3, 3], [72, 68, 0, 6, 3], [-178, -40, 0, 6, 3], [60, -178, 2, 3, 3], [178, 70, 0, 6, 3], [-100, 178, 1, 3, 3]]) place(...onWalk(x, z, 1.9), board(SIGN.poster[c], w, h), w / 2, 0.3);

  // памятник в центре кольца: гранитный постамент и стальная лента
  at(0, CURB, 0, 0.6, () => { for (const [s, h, y] of [[4.4, 0.3, 0.15], [3.6, 0.3, 0.45], [2, 2.2, 1.7]]) put(M.stone, box(s, h, s, 0.03, 1.6), 0, y, 0); const pts = []; for (let i = 0; i <= 30; i++) { const a = i / 30 * TAU * 1.5; pts.push([Math.cos(a) * (1.1 - i * 0.02), 2.8 + i * 0.16, Math.sin(a) * (1.1 - i * 0.02)]); } put(M.steel, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V3(...p))), 90, 0.17, 10)); }); solid(0, 1.5, 0, 2.2, 1.5, 2.2, 0.6);

  // контактная сеть над проспектом и растяжки между домами
  const line = pbr({ ...TEX.plastic, metalnessMap: null, color: 0x1c1e20 }, 'NOAO'); line.userData.layer = 1;
  for (const road of tram) {
    const S = resample(road.pts, 26), W = (d, y) => S.map(p => V3(p.x - p.tz * d, y, p.z + p.tx * d));
    for (const d of [-4.9, -4.3, 4.3, 4.9]) put(line, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(W(d, 6.1)), S.length * 3, 0.014, 3));
    for (const p of S) { if (Math.hypot(p.x, p.z) < 34) continue; const q = s => { let d = road.hw; while (d < 26 && roadD(p.x - p.tz * d * s, p.z + p.tx * d * s) < WALK - 0.05) d += 0.25; return d < 26 ? V3(p.x - p.tz * d * s, 8.6, p.z + p.tx * d * s) : null; }, a = q(-1), b = q(1); if (a && b) put(line, wire([a, V3(p.x + p.tz * 4.6, 6.5, p.z - p.tx * 4.6), V3(p.x, 6.35, p.z), V3(p.x - p.tz * 4.6, 6.5, p.z + p.tx * 4.6), b], 0.011, 20, 3)); }
  }
}

function buildTrees() {
  const kinds = [11, 23, 37].map(seed => {
    const r = rng(seed), leaves = [], limbs = [], C = V3(0, 4.7, 0);
    {
      const grow = (p, d, l, w, n) => {
        const e = p.clone().addScaledVector(d, l); limbs.push([M.bark, p.toArray(), e.toArray(), w, w * 0.68, [3, 3, 4, 5, 8][n], true]);
        if (n < 3) for (let i = 0; i < (n ? 3 : 5); i++) leaves.push([p.clone().lerp(e, 0.4 + r() * 0.8).add(V3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.8)), 0.85 + r() * 0.55, r() * TAU, (r() - 0.5) * 1.6, r() * 4 | 0]);
        if (n) for (let i = 0, k = n > 3 ? 4 : r() < 0.45 ? 3 : 2; i < k; i++) { const a = i / k * TAU + r() * 1.2, t = n > 3 ? 0.75 : 0.62; grow(e, d.clone().multiplyScalar(0.9).add(V3(Math.cos(a) * t, 0.12 + r() * 0.2, Math.sin(a) * t)).normalize(), l * (n > 3 ? 0.62 : 0.74 + r() * 0.12), w * 0.62, n - 1); }
      };
      grow(V3(0, -0.1, 0), V3((r() - 0.5) * 0.1, 1, (r() - 0.5) * 0.1).normalize(), 2.5, 0.15, 4);
    }
    const m = new THREE.Matrix4(), e = new THREE.Euler(), crown = (list, z) => { const p = [], nn = [], u = [], I = []; for (const [c, q0, ry, rx, k] of list) { const s = q0 * z, i0 = p.length / 3; I.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3); m.makeRotationFromEuler(e.set(rx, ry, 0, 'YXZ')).setPosition(c); const o = c.clone().sub(C).normalize(); for (const [x, y] of [[-1, -0.9], [1, -0.9], [1, 1.1], [-1, 1.1]]) { const v = V3(x * s * 0.62, y * s * 0.62, 0).applyMatrix4(m), q = v.clone().sub(C).normalize().add(o).add(V3(0, 0.35, 0)).normalize(); p.push(v.x, v.y, v.z); nn.push(q.x, q.y, q.z); u.push((k & 1) * 0.25 + (x + 1) / 8, 0.5 - (k >> 1) * 0.5 + (y + 0.9) / 4); } }
    return geoOf(p, nn, u, I); };
    // вдали — только толстые ветви и вчетверо меньше карточек листвы, зато вдвое крупнее
    return { hi: [...assemble(() => limbs.forEach(l => rod(...l))), [crown(leaves, 1), M.leaf]], lo: [...assemble(() => limbs.forEach(l => { if (l[5] > 3) rod(l[0], l[1], l[2], l[3], l[4], l[5] > 5 ? 5 : 3, true); })), [crown(leaves.filter((_, i) => i % 4 === 1), 1.85), M.leaf]] };
  });
  const tint = [0xf2b53a, 0xe58a2e, 0xb7b04a, 0x9fae55, 0xd9c04a, 0xc96a30].map(h => new THREE.Color(h)), col = new THREE.Color();
  const broad = TREES.filter(t => !t.fir), firs = TREES.filter(t => t.fir), Y = t => t.y || curbH(t.x, t.z); kinds.forEach(({ hi, lo }, k) => { const l = broad.filter((_, i) => i % 3 === k); instances(hi, l.map(t => [t.x, Y(t), t.z, t.k * 6.28, t.s]), { far: 400, hide: 3.2, lod: { at: 48, parts: lo }, proxy: lo, tint: (mat, i) => mat === M.leaf ? col.copy(tint[l[i].k * 6 | 0]).multiplyScalar(0.85 + (l[i].k * 37 % 1) * 0.35) : null }); });
  // Ель: ярусы лап вокруг ствола, каждая наклонена вниз, к верхушке ярусы короче и чаще. Вдали ярусов втрое меньше, а лапы шире
  const fir = [3, 8].map(seed => { const H = 9.5 + seed * 0.3, make = (n, m, wide, fold) => {
    const r = rng(seed), p = [], nn = [], u = [], I = [], quad = (P, N, k, e0, e1) => { const v = p.length / 3; P.forEach((q, i) => { p.push(...q); nn.push(...N); const e = i === 0 || i === 3 ? e0 : e1, f = i > 1 ? 1 : 0; u.push(0.5 + (k & 1) * 0.25 + (e + 1) / 8, 0.5 - (k >> 1) * 0.5 + 0.01 + f * 0.48); }); I.push(v, v + 1, v + 2, v, v + 2, v + 3); };
    for (let j = 0; j < n; j++) { const q = j / (n - 1), y = 1.5 + (H - 2.5) * q ** 0.92, L = (2.75 - 2.15 * q) * (0.88 + r() * 0.24), num = Math.max(3, Math.round(m * (1 - q * 0.5))), a0 = r() * TAU, w = Math.max(L * 0.42, Math.PI * L / num * 0.8) * wide;
      for (let i = 0; i < num; i++) { const a = a0 + (i + r() * 0.4) / num * TAU, C = Math.cos(a), S = Math.sin(a), d = L * (0.62 + 0.3 * q + r() * 0.16) * (fold ? 1 : 1.35), k = r() * 4 | 0, up = 0.55, l = Math.hypot(1, up), at = (e, f, h) => [C * L * f - S * w * e * (0.35 + 0.65 * f), y - d * f + h, S * L * f + C * w * e * (0.35 + 0.65 * f)], sag = fold * w * 0.42;
        if (fold) for (const s of [-1, 1]) quad([at(0, 0, 0), at(s, 0, -sag * 0.4), at(s, 1, -sag), at(0, 1, 0.05)], [(C - S * s * 0.6) / l, up / l, (S + C * s * 0.6) / l], k, 0, s); else quad([at(-1, 0, 0), at(1, 0, 0), at(1, 1, 0), at(-1, 1, 0)], [C / l, up / l, S / l], k, -1, 1); } }
    for (let i = 0; i < 2; i++) { const a = i * 1.57, C = Math.cos(a) * 0.62, S = Math.sin(a) * 0.62; quad([[-C, H - 2.3, -S], [C, H - 2.3, S], [C, H + 0.2, S], [-C, H + 0.2, -S]], [0, 1, 0], i, -1, 1); } return [geoOf(p, nn, u, I), M.leaf]; };
    return { hi: [...assemble(() => rod(M.bark, [0, -0.1, 0], [0, H - 1, 0], 0.17, 0.03, 7, true)), make(14, 9, 1, 1)], lo: [...assemble(() => rod(M.bark, [0, -0.1, 0], [0, H - 3, 0], 0.17, 0.05, 4, true)), make(9, 6, 1.15, 0)] }; });
  fir.forEach(({ hi, lo }, k) => { const l = firs.filter((_, i) => i % 2 === k); if (l.length) instances(hi, l.map(t => [t.x, Y(t), t.z, t.k * 6.28, t.s]), { far: 330, hide: 3.2, lod: { at: 40, parts: lo }, proxy: lo, tint: (mat, i) => mat === M.leaf ? col.setRGB(0.85, 0.95, 0.8).multiplyScalar(0.8 + (l[i].k * 53 % 1) * 0.5) : null }); });
  for (const t of TREES) if (!t.y) solid(t.x, 1.6, t.z, 0.16, 1.6, 0.16);
}

function buildDecals() {
  const r = rng(808), put2 = (name, x, z, w, h, a, y) => { const g = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).rotateY(a), uv = g.attributes.uv, [u, v, du, dv] = DECAL[name]; for (let i = 0; i < 4; i++) uv.setXY(i, u + uv.getX(i) * du, v + uv.getY(i) * dv); put(M.decal, g, x, y ?? (roadD(x, z) > 0 ? curbH(x, z) + 0.004 : 0.004), z); };
  for (const road of ROADS) { if (road.gate || road.kind) continue; for (const p of resample(road.pts, 23)) { const s = r() < 0.5 ? -1 : 1, d = 1 + r() * (road.hw - 4.5); put2('manhole', p.x - p.tz * d * s, p.z + p.tx * d * s, 0.78, 0.78, r() * 3); if (r() < 0.45) { const q = r() * (road.hw - 2) * -s; put2('patch', p.x - p.tz * q + p.tx * 6, p.z + p.tx * q + p.tz * 6, 1.6 + r() * 1.8, 1.4 + r() * 2.4, Math.atan2(p.tx, p.tz)); } } }
  for (const l of contours(-0.28, 0.1)) resample([...l, l[0]], 1).forEach((p, i) => { const q = zone(p.x, p.z); if (q === 'air' || q === 'port') return; if (i % 27 === 5 && !green(p.x, p.z)) put2('drain', p.x, p.z, 0.7, 0.62, Math.atan2(-p.tz, p.tx)); else if (r() < 0.2) put2('leaves', p.x + (r() - 0.5) * 0.7, p.z + (r() - 0.5) * 0.7, 1 + r() * 0.8, 1 + r() * 0.8, r() * 6); });
  for (const t of TREES) { if (t.fir || t.y) continue; if (t.pit) put2('pit', t.x, t.z, 1.35, 1.35, Math.atan2(...inward(t.x, t.z))); for (let i = 0; i < (green(t.x, t.z) ? 2 : 5); i++) { const a = r() * TAU, d = 0.6 + r() * 2.8, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; if (Math.abs(roadD(x, z)) > 0.7) put2('leaves', x, z, 1.4, 1.4, a, roadD(x, z) > 1.5 && !t.pit ? curbH(x, z) + (green(x, z) ? 0.03 : 0.056) : undefined); } }
  for (let i = 0; i < 30; i++) put2('oil', LOT.x + (r() - 0.5) * 44, LOT.z + (r() - 0.5) * 42, 1.6, 1.6, r() * 6);
}

export function buildCity() { buildGround(); buildHouses(); buildStreet(); buildTrees(); buildPlaces(solid); buildDecals(); }
