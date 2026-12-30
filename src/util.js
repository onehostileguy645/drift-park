// util.js — чистая математика без браузера: нужна и игре, и тестам физики в Node
import * as THREE from 'three';

export const { clamp, lerp } = THREE.MathUtils;
export const TAU = Math.PI * 2;
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const ease = (k, dt) => 1 - Math.exp(-k * dt);         // доля пути за кадр: плавность одинаковая при любой частоте кадров
// генератор с зерном: город одинаковый при каждом запуске
export function rng(s) { return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const R = rng(9);
export const rnd = (a, b) => a + R() * (b - a);
export const pick = a => a[R() * a.length | 0];
