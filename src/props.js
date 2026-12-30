// props.js — конусы и водоналивные барьеры. Площадка на парковке размечена под «восьмёрку»: два круга и ворота между ними
import * as THREE from 'three';
import { assemble, instances, put, box, lathe } from './core.js';
import { plasticOf } from './materials.js';
import { LOT, roadD } from './plan.js';
import { TAU, rng } from './util.js';

export const props = [];                                     // описания для физики: место, размер, масса и set(pos, quat)
const one = new THREE.Vector3(1, 1, 1), m4 = new THREE.Matrix4();
const place = (list, parts, o) => { const g = instances(parts, list.map(([x, z, a = 0]) => [x, 0, z, a]), { prop: true, far: 140 }); list.forEach(([x, z, a = 0], i) => props.push({ x, z, a, ...o, set(pos, quat) { g.set(i, m4.compose(pos, quat, one)); } })); };

export function buildProps() {
  const orange = plasticOf(0xc93a06), white = plasticOf(0xc9c8c2), black = plasticOf(0x141414), red = plasticOf(0xa01410), r = rng(77), cones = [], blocks = [];
  const cone = assemble(() => {
    const R = y => 0.135 - 0.105 * (y - 0.045) / 0.6, seg = (m, a, b, e = 0) => put(m, lathe([[R(a) + e, a], [R(b) + e, b]], 20));
    put(black, box(0.38, 0.045, 0.38, 0.015), 0, 0.0225, 0); put(orange, lathe([[0.17, 0.045], [0.15, 0.06], [R(0.06), 0.075]], 20)); seg(orange, 0.075, 0.26); seg(white, 0.26, 0.39, 0.0015); seg(orange, 0.39, 0.45); seg(white, 0.45, 0.54, 0.0015); seg(orange, 0.54, 0.645); put(orange, lathe([[R(0.645), 0.645], [0.026, 0.655], [0.02, 0.655], [0.018, 0.6]], 20));
  });
  for (const cx of [LOT.x - 11.5, LOT.x + 11.5]) for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; cones.push([cx + Math.cos(a) * 1.5, LOT.z + Math.sin(a) * 1.5, r() * 6]); }
  for (const s of [-1, 1]) { cones.push([LOT.x + s * 3.6, LOT.z - 7.5, r() * 6], [LOT.x + s * 3.6, LOT.z + 7.5, r() * 6]); for (let i = 0; i < 5; i++) cones.push([LOT.x + s * (21.5 + (i % 2) * 0.4), LOT.z - 11 + i * 5.5, r() * 6]); }
  place(cones, cone, { half: [0.17, 0.325, 0.17], mass: 4.5, top: 0.2, mu: 0.55, kind: 'cone' });

  const shape = new THREE.Shape([[-0.24, 0], [0.24, 0], [0.24, 0.14], [0.1, 0.34], [0.085, 0.78], [-0.085, 0.78], [-0.1, 0.34], [-0.24, 0.14]].map(p => new THREE.Vector2(...p))), body = new THREE.ExtrudeGeometry(shape, { depth: 1.14, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.02, bevelSegments: 1 }).translate(0, 0.012, -0.57).rotateY(Math.PI / 2);
  for (const i of [-3, -2, -1, 0, 1, 2]) blocks.push([LOT.x - 24.6 + r() * 0.12, LOT.z + 1.24 * (i + 0.5), Math.PI / 2 + (r() - 0.5) * 0.12]);
  for (const [cx, cz, a] of [[-60, 1.8, 0.2], [100, -14.6, 0.34]]) for (let i = 0; i < 3; i++) { const x = cx + Math.cos(a) * i * 1.26, z = cz - Math.sin(a) * i * 1.26; if (roadD(x, z) > 1) blocks.push([x, z, a]); }
  for (const [m, k] of [[red, 0], [white, 1]]) { const l = blocks.filter((_, i) => i % 2 === k); if (l.length) place(l, assemble(() => { put(m, body); put(black, box(0.16, 0.05, 0.1), 0.35, 0.8, 0); put(black, box(0.16, 0.05, 0.1), -0.35, 0.8, 0); }), { half: [0.59, 0.4, 0.23], mass: 42, top: 0.45, mu: 0.6, kind: 'block' }); }
}
