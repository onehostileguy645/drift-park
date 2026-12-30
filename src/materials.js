// materials.js — обычные MeshStandardMaterial / MeshPhysicalMaterial, в шейдер которых добавлены отражённый свет,
// SSAO, дальние тени, мокрый асфальт с отражением и фасады: окна имеют глубину, за стёклами видны комнаты
import * as THREE from 'three';
import { TEX } from './textures.js';
import { GI, NX, NY, NZ, CELL, GO } from './gi.js';
import { HALF, GROUND_H, FLOOR_H } from './plan.js';

export const M = {}, U = {
  tGI: { value: null }, tAO: { value: null }, tNoise: { value: null }, uAo: { value: 0 }, uPx: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
  uSky: { value: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1) },
  tRefl: { value: null }, uReflM: { value: new THREE.Matrix4() }, uReflOn: { value: 0 }, tMark: { value: null },
  tFar: { value: null }, tSunD: { value: null }, tSpotD: { value: [null, null, null] }, uFarM: { value: new THREE.Matrix4() }, uFarS: { value: 0 }, uSunW: { value: new THREE.Vector3(0, 1, 0) }, uFogSun: { value: new THREE.Color(0) },
  uWet: { value: 0.6 }, uNight: { value: 1 }, uRain: { value: 0 }, uLit: { value: 0.3 }, uWin: { value: 1 }, uShop: { value: 1 }, tCar: { value: null }, uCarOn: { value: 0 },
};
export const GI_GLSL = `
  uniform highp sampler3D tGI; uniform vec4 uSky[3];
  const vec3 GI_N = vec3(${NX}.0, ${NY}.0, ${NZ}.0), GI_O = vec3(${GO.map(v => v.toFixed(1)).join()});
  vec3 giIrr(vec3 p, vec3 n) {
    vec3 q = clamp((p - GI_O) / ${CELL.toFixed(1)}, vec3(0.5, 1.5, 0.5), GI_N - 0.5), k = 1.0 / vec3(GI_N.x, GI_N.y * 3.0, GI_N.z); vec4 m = vec4(n, 1.0);
    return max(vec3(0.0), vec3(dot(texture(tGI, q * k), m), dot(texture(tGI, (q + vec3(0.0, GI_N.y, 0.0)) * k), m), dot(texture(tGI, (q + vec3(0.0, GI_N.y * 2.0, 0.0)) * k), m)));
  }
  vec3 skyIrr(vec3 n) { vec4 m = vec4(n, 1.0); return max(vec3(1e-3), vec3(dot(uSky[0], m), dot(uSky[1], m), dot(uSky[2], m))); }`;
// Тени читаем через sampler2DShadow: видеокарта сама сравнивает глубину в четырёх точках и сглаживает результат,
// поэтому 4–5 обращений дают ту же мягкость, что 25 обычных. Дома запечены в одну большую карту на время суток
export const FAR_GLSL = `
  uniform highp sampler2DShadow tFar; uniform mat4 uFarM; uniform float uFarS;
  float farAt(vec3 p) { vec3 c = (uFarM * vec4(p, 1.0)).xyz; return uFarS < 1.0 || any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0))) ? 1.0 : texture(tFar, c - vec3(0.0, 0.0, 0.00042)); }
  float farShadow(vec3 p) {
    vec3 c = (uFarM * vec4(p, 1.0)).xyz - vec3(0.0, 0.0, 0.00042); if (uFarS < 1.0 || any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) return 1.0;
    vec2 r = vec2(0.45, 1.05) / uFarS; return (texture(tFar, c + vec3(r, 0.0)) + texture(tFar, c - vec3(r, 0.0)) + texture(tFar, c + vec3(r.y, -r.x, 0.0)) + texture(tFar, c + vec3(-r.y, r.x, 0.0))) * 0.25;
  }`;
const SHADOW_PARS = THREE.ShaderChunk.shadowmap_pars_fragment.slice(0, THREE.ShaderChunk.shadowmap_pars_fragment.indexOf('float texture2DCompare'))
  .replace('uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];', 'uniform highp sampler2DShadow tSunD;').replace('uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];', 'uniform highp sampler2DShadow tSpotD[ NUM_SPOT_LIGHT_SHADOWS ];') + `
  float getShadow( highp sampler2DShadow m, vec2 size, float intensity, float bias, float radius, vec4 q ) {
    vec3 c = q.xyz / q.w; c.z += bias; if (any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) return 1.0;
    vec2 r = vec2(0.45, 1.05) * radius / size; return texture(m, c) * 0.24 + (texture(m, c + vec3(r, 0.0)) + texture(m, c - vec3(r, 0.0)) + texture(m, c + vec3(r.y, -r.x, 0.0)) + texture(m, c + vec3(-r.y, r.x, 0.0))) * 0.19;
  }
#endif`;

// Размеры окон для четырёх стилей домов: шаг, ширина, высота, центр по высоте, глубина ниши
const STYLES = [[2.9, 1.18, 2.02, 1.78, 0.26], [3.1, 1.5, 1.76, 1.72, 0.2], [3.2, 1.72, 1.5, 1.66, 0.14], [1.62, 1.56, 2.5, 1.86, 0.07]];
export const windowsOn = (style, W) => W > 2.4 ? Math.max(1, Math.floor(W / STYLES[style][0] + 0.3)) : 0;   // та же формула, что в шейдере
export const windowOf = style => STYLES[style];

const FACADE_PARS = `
  varying vec4 vF; varying vec3 vTint; varying vec2 vM; uniform float uLit, uWin, uShop;
  vec4 hash4(vec3 p) { vec4 q = vec4(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)), dot(p, vec3(419.2, 371.9, 218.3))); return fract(sin(q) * 43758.5453); }
  float bar(float x, float w, float p) { return clamp((x + w) / p + 0.5, 0.0, 1.0) - clamp((x - w) / p + 0.5, 0.0, 1.0); }
  float fPw, fTop;                                           // шаг окон этой стены и верх последнего этажа
  float relief(vec2 p) {                                     // рельеф стены в метрах: наличники, подоконники, руст, швы панелей
    float h = 0.0; bool g = p.y < ${GROUND_H.toFixed(1)}; float ly = g ? p.y : mod(p.y - ${GROUND_H.toFixed(1)}, ${FLOOR_H.toFixed(1)}), lx = (fract(p.x / fPw) - 0.5) * fPw; vec2 d = abs(vec2(lx, ly - WYC)) - vec2(WW, WH) * 0.5; float b = max(d.x, d.y);
    #if STYLE == 0
      if (g) h -= 0.035 * (1.0 - smoothstep(0.012, 0.03, abs(fract(p.y / 0.42) - 0.5) * 0.42));
      else if (p.y < fTop && vF.x > 2.4) { h += 0.05 * step(b, 0.17) + 0.07 * step(abs(ly - (WYC - WH * 0.5 - 0.08)), 0.07) * step(abs(lx), WW * 0.5 + 0.24) + 0.08 * step(abs(ly - (WYC + WH * 0.5 + 0.24)), 0.06) * step(abs(lx), WW * 0.5 + 0.26); h += 0.05 * step(abs(ly - 0.1), 0.08); }
    #elif STYLE == 1
      if (!g && p.y < fTop && vF.x > 2.4) h += 0.05 * step(abs(ly - (WYC - WH * 0.5 - 0.06)), 0.05) * step(abs(lx), WW * 0.5 + 0.12); h += 0.04 * step(abs(ly - 0.05), 0.09) * (g ? 0.0 : 1.0);
    #elif STYLE == 2
      h -= 0.03 * (1.0 - smoothstep(0.008, 0.022, min(abs(ly - 0.02), fPw * 0.5 - abs(lx))));
    #else
      h += 0.07 * step(fPw * 0.5 - abs(lx), 0.035) + 0.03 * step(abs(ly - 0.3), 0.3);
    #endif
    return h;
  }`;
const FACADE_MAIN = `
  vec3 wN0 = normalize(vWNrm), wT = vec3(wN0.z, 0.0, -wN0.x), fe = cameraPosition - vWPos, rd = -normalize(vec3(dot(fe, wT), fe.y, max(dot(fe, wN0), 0.02)));
  float fW = vF.x, u = vM.x, v = vM.y, nC = max(1.0, floor(fW / PITCH + 0.3)); fPw = fW / nC; fTop = ${GROUND_H.toFixed(1)} + vF.y * ${FLOOR_H.toFixed(1)};
  bool gf = v < ${GROUND_H.toFixed(1)}, shop = gf && vF.w > 0.5; float iy = gf ? -1.0 : floor((v - ${GROUND_H.toFixed(1)}) / ${FLOOR_H.toFixed(1)}), ly = gf ? v : v - ${GROUND_H.toFixed(1)} - iy * ${FLOOR_H.toFixed(1)}, pw = fPw;
  if (shop) pw = fW / max(1.0, floor(fW / 4.2 + 0.4));
  float ix = clamp(floor(u / pw), 0.0, 40.0), lx = u - (ix + 0.5) * pw; vec4 h = hash4(vec3(ix, iy, vF.z)), hb = hash4(vec3(vF.z, 3.0, 7.0)), hr = hash4(vec3(floor(ix / 2.0) + 50.0, iy, vF.z));
  vec2 hs = vec2(WW, WH) * 0.5; float yc = WYC, dp = WDP; bool door = gf && !shop && h.w < 0.2;
  if (shop) { hs = vec2(pw * 0.5 - 0.28, 1.4); yc = 1.95; dp = 0.32; } else if (door) { hs = vec2(0.72, 1.32); yc = 1.34; } else if (gf) yc += 0.55;
  vec2 fp = vec2(length(vec2(dFdx(u), dFdy(u))), length(vec2(dFdx(v), dFdy(v)))) + 1e-4, q = vec2(lx, ly - yc), ed = (hs - abs(q)) / fp;
  float op = fW > 2.4 && v < fTop ? clamp(ed.x + 0.5, 0.0, 1.0) * clamp(ed.y + 0.5, 0.0, 1.0) : 0.0, fGlass = 0.0, fRough = 0.5; vec3 fTn = vec3(0.0, 0.0, 1.0), fEm = vec3(0.0), fAlb = vec3(0.4), fRel = vec3(0.0);

  // --- стена ---
  vec3 wall = diffuseColor.rgb; vec2 re = max(vec2(0.012), fp * 0.9); float r0 = relief(vM); fRel = vec3((r0 - relief(vM + vec2(re.x, 0.0))) / re.x, (r0 - relief(vM + vec2(0.0, re.y))) / re.y, 0.0) * 0.35; fRel = clamp(fRel, -1.2, 1.2);
  float mac = texture2D(tNoise, vM * 0.043 + vF.z * 0.37).r, streak = texture2D(tNoise, vec2(u * 0.55 + vF.z, v * 0.035)).g, under = fW > 2.4 && !gf ? (1.0 - smoothstep(0.0, 1.5, yc - hs.y - ly + (ly > yc ? 9.0 : 0.0))) * step(ly, yc - hs.y) * step(abs(lx), hs.x + 0.1) : 0.0;
  #if STYLE == 0
    wall = mix(wall, vec3(0.62, 0.6, 0.55) * dot(tx.rgb, vec3(0.34)), clamp(step(0.012, r0) * 0.75 + (gf ? hb.y * 0.5 : 0.0), 0.0, 1.0));
  #elif STYLE == 1
    if (!gf && fW > 2.4 && abs(lx) < hs.x + 0.12 && ly > yc + hs.y && ly < yc + hs.y + 0.26) wall *= vec3(1.12, 1.02, 0.95) * (0.75 + 0.35 * step(0.12, fract(u / 0.085)));
    if (r0 > 0.02) wall = mix(wall, vec3(0.42, 0.4, 0.37), 0.8); if (gf) wall *= 0.86;
  #elif STYLE == 2
    vec4 hp = hash4(vec3(floor(u / fPw), iy, vF.z + 9.0)); wall *= 0.9 + 0.16 * hp.x; if (r0 < -0.01) wall *= 0.42;
  #else
    wall = mix(vec3(0.05, 0.055, 0.062), vTint * 0.24, step(0.025, r0)) * (0.8 + 0.3 * mac); if (r0 < 0.02) fGlass = 0.5;
  #endif
  if (v < 0.75) wall = mix(vec3(0.17, 0.165, 0.16), vec3(0.24, 0.225, 0.21), hb.z) * (0.7 + 0.6 * texture2D(tNoise, vM * 1.9).g);
  wall *= (1.0 - 0.3 * smoothstep(0.45, 0.75, streak) * (0.35 + under)) * mix(0.8, 1.12, mac) * (1.0 - 0.42 * (1.0 - smoothstep(0.0, 1.9, v + (mac - 0.5) * 1.6))) * (1.0 - 0.3 * under * smoothstep(0.3, 0.6, streak));
  float fAo = 1.0;

  // --- проём: луч зрения идёт вглубь ниши и попадает в откос, раму или стекло ---
  if (op > 0.0) {
    vec2 g = q + rd.xy / -rd.z * dp, eg = hs - abs(g); float dz = dp;
    if (min(eg.x, eg.y) < 0.0) {
      vec2 sd = vec2(rd.x < 0.0 ? -1.0 : 1.0, rd.y < 0.0 ? -1.0 : 1.0), tt = max((sd * hs - q) / (rd.xy + sd * 1e-4), 0.0);
      if (tt.x < tt.y) { fTn = vec3(-sd.x, 0.0, 0.0); dz = tt.x * -rd.z; g = q + rd.xy * tt.x; } else { fTn = vec3(0.0, -sd.y, 0.0); dz = tt.y * -rd.z; g = q + rd.xy * tt.y; }
      fAlb = wall * 0.95; fRough = 0.9; fAo = 0.55 + 0.45 * (1.0 - dz / dp);
      #if STYLE == 3
        fAlb = vec3(0.06); fRough = 0.4;
      #endif
    } else {
      vec2 pe = fp * (1.0 + dp * 0.5); float fw = shop ? 0.06 : 0.058, fr = 1.0 - clamp((min(eg.x, eg.y) - fw) / max(pe.x, pe.y) + 0.5, 0.0, 1.0);
      #if STYLE == 3
        fr = max(fr * 0.8, bar(g.y - 0.72, 0.025, pe.y));
      #else
        if (shop) fr = max(fr, max(bar(g.y - 0.92, 0.035, pe.y), max(bar(g.x - hs.x * 0.34, 0.03, pe.x), bar(g.x + hs.x * 0.34, 0.03, pe.x)))); else if (!door) fr = max(fr, max(bar(g.x, 0.045, pe.x), bar(g.y - hs.y * 0.4, 0.032, pe.y)));
      #endif
      vec3 fc = shop ? mix(vec3(0.03), vec3(0.16, 0.15, 0.14), hb.w) : hb.w < 0.62 ? vec3(0.62, 0.61, 0.57) : hb.w < 0.85 ? vec3(0.16, 0.1, 0.06) : vec3(0.05, 0.055, 0.06);
      if (door) { fr = 1.0; vec2 pn = abs(fract(g * vec2(0.7, 0.75) + vec2(0.0, 0.1)) - 0.5); fc = mix(vec3(0.15, 0.075, 0.035), vec3(0.05, 0.09, 0.075), step(0.5, hb.x)) * (0.65 + 0.5 * step(0.1, min(pn.x, pn.y))) * (0.8 + 0.4 * texture2D(tNoise, g * vec2(2.0, 0.2)).g) * (1.0 - bar(g.x, 0.012, pe.x)); }

      // комната: коробка за стеклом, пересекаем её лучом и красим ту стену, в которую попали
      vec3 room = vec3(0.0), diff = vec3(0.0); float lit, D = shop ? 6.0 : STYLE == 3 ? 8.0 : 4.4, rw = (STYLE == 3 ? fPw * 4.0 : pw), rh = shop ? 3.7 : 2.85, gx = STYLE == 3 ? (mod(ix, 4.0) - 1.5) * fPw + g.x : g.x, gy = g.y + yc;
      vec4 rr = STYLE == 3 ? hash4(vec3(floor(ix / 4.0), iy, vF.z + 21.0)) : hr; vec3 ri = 1.0 / (rd + vec3(1e-4)), tq = vec3(((rd.x < 0.0 ? -1.0 : 1.0) * rw * 0.5 - gx) * ri.x, ((rd.y < 0.0 ? 0.0 : rh) - gy) * ri.y, -D * ri.z); float t = min(tq.x, min(tq.y, tq.z)); vec3 p = vec3(gx, gy, 0.0) + rd * t;
      vec3 wc = mix(vec3(0.62, 0.5, 0.36), mix(vec3(0.42, 0.52, 0.46), vec3(0.66, 0.62, 0.55), step(0.4, rr.y)), step(0.33, rr.y)); room = t == tq.y ? (rd.y > 0.0 ? vec3(0.78) : vec3(0.26, 0.15, 0.085)) : wc;
      if (shop) {                                                        // полки с товаром, прилавок, манекены у стекла
        room = t == tq.y ? (rd.y > 0.0 ? vec3(0.66) : mix(vec3(0.3, 0.27, 0.23), vec3(0.22, 0.12, 0.07), rr.y) * (0.8 + 0.2 * step(0.03, min(fract(p.x / 0.6), fract(p.z / 0.6))))) : mix(vec3(0.55, 0.5, 0.44), vec3(0.24, 0.2, 0.17), rr.x);
        vec2 sc = vec2(t == tq.z ? p.x : p.z, p.y); float row = floor(sc.y / 0.42), fy = fract(sc.y / 0.42), pc = 0.13 + 0.12 * hash4(vec3(floor(sc.x / 1.15), row, vF.z)).x; vec4 sx = hash4(vec3(floor(sc.x / 1.15), 3.0, vF.z)), hg = hash4(vec3(floor(sc.x / pc), row, vF.z));
        if (t != tq.y && sc.y < 2.25 && sx.w < 0.78) room = fy < 0.07 || fract(sc.x / 1.15) < 0.035 ? vec3(0.36, 0.29, 0.22) : fy < 0.4 + hg.w * 0.45 && fract(sc.x / pc) > 0.09 ? (hg.y < 0.34 ? vec3(0.6, 0.55, 0.46) : hg.y < 0.54 ? vec3(0.34, 0.2, 0.12) : hg.y < 0.7 ? vec3(0.4, 0.1, 0.07) : hg.y < 0.84 ? vec3(0.09, 0.15, 0.25) : hg.y < 0.93 ? vec3(0.48, 0.34, 0.1) : vec3(0.13, 0.21, 0.13)) * (0.7 + 0.6 * sx.xyz) * (0.4 + 0.7 * hg.x) : vec3(0.07, 0.06, 0.05);
        float tc = -2.6 * ri.z; vec3 c3 = vec3(gx, gy, 0.0) + rd * tc; if (tc < t && c3.y < 1.02 && abs(c3.x - (rr.w - 0.5) * 1.4) < 0.95) { t = tc; p = c3; room = mix(vec3(0.32, 0.2, 0.12), vec3(0.6), step(0.95, c3.y)) * (0.75 + 0.25 * step(0.04, fract(c3.x / 0.3))); }
        if (rr.y > 0.45) { float tm = -0.55 * ri.z; vec3 m3 = vec3(gx, gy, 0.0) + rd * tm; float mi = floor(m3.x / 1.15), mx = (fract(m3.x / 1.15) - 0.5) * 1.15, my = m3.y - 0.42; vec4 mh = hash4(vec3(mi, 9.0, vF.z)); float w = my < 0.1 ? 0.0 : my < 0.8 ? 0.13 - 0.02 * my : my < 1.35 ? 0.13 + 0.09 * smoothstep(0.85, 1.3, my) : my < 1.46 ? 0.2 - (my - 1.35) * 1.4 : 0.0;
          if (mh.x < 0.75 && tm < t && (abs(mx) < w || length(vec2(mx, my - 1.6)) < 0.1)) { t = tm; p = m3; room = my > 1.47 ? vec3(0.62, 0.58, 0.54) : (my < 0.75 ? vec3(0.09, 0.1, 0.13) + 0.2 * mh.w : mix(vec3(0.24), mh.yzw * 0.8, 0.45)) * (0.7 + 0.5 * smoothstep(0.2, -0.2, mx)); } }
        lit = step(rr.z, 0.86);
      } else {
        lit = step(rr.x, uLit * (gf ? 0.4 : 1.0));
        if (t == tq.z) { float a = rr.w * 1.6 - 0.9; if (abs(p.x - a) < 0.5 && p.y < 2.05) room = vec3(0.2, 0.12, 0.07) * (0.8 + 0.3 * step(0.03, abs(p.x - a))); else if (abs(p.x + a) < 0.42 && abs(p.y - 1.75) < 0.3) room = 0.15 + 0.6 * hash4(vec3(floor(p.xy * 5.0), rr.w)).xyz; }
        if (t == tq.x && p.y < 1.0 + rr.z && p.z < -1.4 && p.z > -3.0) room = vec3(0.24, 0.17, 0.11);
      }
      vec3 lp = vec3(0.0, rh - 0.35, -D * 0.45), ld = p - lp; float li = 1.5 / (0.55 + dot(ld, ld) * 0.45); if (shop) li = 0.74 * (0.5 + 0.5 * smoothstep(-0.3, rh * 0.8, p.y)) * (0.55 + 0.45 * smoothstep(0.0, 0.8, t == tq.y ? min(D + p.z, rw * 0.5 - abs(p.x)) : min(min(p.y, rh - p.y), t == tq.z ? rw * 0.5 - abs(p.x) : D + p.z))) + 5.0 * step(rh - 0.02, p.y) * step(0.62, fract(p.z * 0.55)) * step(0.35, fract(p.x * 0.8)); else if (STYLE == 3) li = 0.3 + 3.2 * step(0.55, fract(p.z * 0.4)) * step(0.3, fract(p.x * 0.6)) * step(rh - 0.02, p.y);
      vec3 lc = shop ? mix(vec3(1.0, 0.86, 0.66), vec3(0.9, 0.97, 1.0), step(0.55, rr.w)) : STYLE == 3 ? vec3(0.95, 0.98, 1.0) : rr.w < 0.7 ? vec3(1.0, 0.66, 0.34) : rr.w < 0.92 ? vec3(1.0, 0.84, 0.62) : vec3(0.42, 0.62, 1.0);
      vec3 E = room * li * lc * lit * (shop ? uShop : uWin); diff = room * 0.05 * (1.0 - 0.8 * lit);
      if (!shop && !door) {                                              // тюль и шторы
        float cw = mix(1.05, 0.25, h.y), cu = smoothstep(cw - 0.03, cw + 0.03, abs(g.x) / hs.x + (h.z < 0.18 ? 2.0 : 0.0)), fold = 0.72 + 0.28 * sin(g.x * 58.0 + sin(g.y * 3.0) * 1.5) * clamp(0.02 / fp.x, 0.0, 1.0);
        #if STYLE == 3
          cu = step(h.y * 1.6 - 0.3, g.y / hs.y) * step(h.z, 0.35); fold = 0.8 + 0.2 * step(0.35, fract(g.y * 16.0)) * clamp(0.02 / fp.y, 0.0, 1.0);
        #endif
        vec3 cc = mix(vec3(0.72, 0.68, 0.6), h.x < 0.3 ? vec3(0.5, 0.2, 0.13) : h.x < 0.5 ? vec3(0.22, 0.32, 0.36) : vec3(0.68, 0.62, 0.5), step(0.4, h.w)); E = mix(E, cc * lc * lit * uWin * 0.55 * fold, cu); diff = mix(diff, cc * 0.42 * fold, cu);
      }
      fAlb = mix(diff, fc, fr); fRough = mix(0.035, 0.45, fr); fEm = E * (1.0 - fr); fGlass = 1.0 - fr; fTn = normalize(vec3((h.xy - 0.5) * 0.014 + (texture2D(tNoise, g * 0.12 + h.zw).rg - 0.5) * 0.012 * (1.0 - fr), 1.0));
      fAo = mix(1.0, 0.6 + 0.4 * smoothstep(0.0, 0.25, min(eg.x, eg.y)), 0.8);
    }
    vec3 sl = vec3(dot(uSunW, wT), uSunW.y, dot(uSunW, wN0)); vec2 so = hs - abs(g + sl.xy / max(sl.z, 0.02) * dz); gSun = mix(1.0, smoothstep(-0.02, 0.02, min(so.x, so.y)), op);   // тень от края проёма
  }
  diffuseColor.rgb = mix(wall, fAlb, op);
  #if STYLE != 3
    fGlass *= op;
  #endif`;

const ROAD_MAIN = `
  vec2 wp = vWPos.xz; vec2 mk = texture2D(tMark, vec2(wp.x, -wp.y) / ${(HALF * 2).toFixed(1)} + 0.5).rg;
  float n1 = texture2D(tNoise, wp * 0.0131).r, n2 = texture2D(tNoise, wp * 0.047 + 0.3).r, det = texture2D(tNoise, wp * 0.9).g, wear = mk.g, gut = smoothstep(-1.3, 0.1, vD);
  diffuseColor.rgb *= mix(1.75, 1.0, clamp(uWet * 1.8, 0.0, 1.0)) * mix(0.72, 1.3, n1) * mix(0.86, 1.14, n2) * (1.0 - 0.24 * wear) * (1.0 - 0.45 * gut * (0.4 + n2));
  vec2 pc = wp / vec2(9.0, 6.0) + vec2(0.0, floor(wp.x / 9.0) * 0.37), pi = floor(pc), pf = fract(pc); float ph = fract(sin(dot(pi, vec2(127.1, 311.7))) * 43758.5453), pe = min(min(pf.x, 0.55 + ph * 2.0 - pf.x) * 9.0, min(pf.y - 0.1, 0.8 - pf.y) * 6.0), pt = step(ph, 0.16) * step(0.0, pe);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + 0.004, pt * 0.8); diffuseColor.rgb *= 1.0 - 0.55 * step(ph, 0.16) * (1.0 - smoothstep(0.03, 0.09, abs(pe)));   // заплаты с залитым швом
  float pa = clamp((fwidth(wp.x) + fwidth(wp.y)) * 0.9, 0.05, 0.5), worn = smoothstep(0.16, 0.5, det * 0.55 + n2 * 0.5 - wear * 0.16 + (tx.r - 0.18) * 0.5), paint = smoothstep(0.5 - pa, 0.5 + pa, mk.r) * worn;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.55, 0.51) * (0.72 + 0.4 * det), paint * 0.92);
  float pn = texture2D(tNoise, wp * 0.021 + vec2(0.31, 0.07)).r + (det - 0.5) * 0.05 + gut * 0.1 + wear * 0.035, lvl = 0.72 - 0.2 * uWet, pud = smoothstep(lvl, lvl + 0.035, pn) * smoothstep(0.08, 0.3, uWet), damp = clamp(uWet * 1.5 * (0.35 + n2 * 1.1) + pud, 0.0, 1.0);
  diffuseColor.rgb *= mix(1.0, 0.5, damp) * mix(1.0, 0.7, pud);`;

export const SWAY_GLSL = (p, o) => `float swp = uTime * 1.4 + position.y * 0.9 + ${o}.x * 0.7 + ${o}.z * 0.4; ${p}.xz += vec2(sin(swp), cos(swp * 0.83)) * 0.012 * position.y + sin(uTime * 5.0 + position.xz * 9.0) * 0.012;`;   // крона качается на ветру

// flags: FACADE, ROAD (лужи и отражение), WATER (море), WALK (мокрый тротуар), CAR (живое отражение улицы), LEAF (просвет листвы), GLASS, NOAO, SWAY
export function pbr(opts, ...flags) {
  const style = flags.find(f => typeof f === 'number'); flags = flags.filter(f => typeof f === 'string');
  const phys = opts.clearcoat !== undefined || opts.transmission !== undefined, m = new (phys ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({ roughness: 1, metalness: opts.metalnessMap ? 1 : 0, ...opts });
  for (const f of flags) m.defines[f] = ''; if (opts.transparent) m.defines.BLENDED = '';
  if (style !== undefined) { const [p, w, h, y, d] = STYLES[style]; Object.assign(m.defines, { FACADE: '', STYLE: style, PITCH: p.toFixed(3), WW: w.toFixed(3), WH: h.toFixed(3), WYC: y.toFixed(3), WDP: d.toFixed(3) }); }
  m.customProgramCacheKey = () => 'pbr';                     // варианты различаются через defines; без этого three каждый раз сравнивает весь текст функции ниже
  m.onBeforeCompile = function (s) {                         // this — сам материал или его двойник (twinOf): own — то, что у каждой машины своё
    Object.assign(s.uniforms, U, this.own);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vWPos, vWNrm; uniform float uTime;
      #ifdef FACADE
        attribute vec4 aF; attribute vec3 aTint; varying vec4 vF; varying vec3 vTint; varying vec2 vM;
      #endif
      #ifdef ROAD
        attribute float aD; varying float vD;
      #endif
      #ifdef SKIN
        attribute vec2 aS; varying vec2 vSkin;
      #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef SWAY
        #ifdef USE_INSTANCING
          ${SWAY_GLSL('transformed', 'instanceMatrix[3]')}
        #endif
      #endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
      #endif
      vWPos = (modelMatrix * wp4).xyz; vWNrm = inverseTransformDirection(transformedNormal, viewMatrix);
      #ifdef FACADE
        vF = aF; vTint = aTint; vM = uv;
      #endif
      #ifdef ROAD
        vD = aD;
      #endif
      #ifdef SKIN
        vSkin = aS;
      #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWPos, vWNrm; uniform sampler2D tAO, tNoise; uniform float uAo, uTime, uWet; uniform vec2 uPx; uniform vec3 uSunW, uFogSun; float gSun = 1.0;
      #ifdef FACADE
        ${FACADE_PARS}
      #endif
      #ifdef ROAD
        varying float vD; uniform sampler2D tRefl, tMark; uniform mat4 uReflM; uniform float uReflOn, uRain;
        vec2 dripRing(vec2 p) {                              // круги от капель: одна капля на клетку 0,8 м
          vec2 c = floor(p / 0.8), h = fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 43758.5453); float t = fract(uTime * (0.7 + h.x * 0.5) + h.y), r; vec2 d = p - (c + 0.25 + h * 0.5) * 0.8; r = length(d);
          return d / (r + 1e-3) * sin((r - t * 0.34) * 85.0) * exp(-abs(r - t * 0.34) * 26.0) * (1.0 - t) * 0.5;
        }
      #endif
      #ifdef WATER
        uniform sampler2D tRefl; uniform mat4 uReflM; uniform float uReflOn;
      #endif
      #ifdef CAR
        uniform samplerCube tCar; uniform float uCarOn;
      #endif
      #ifdef SKIN
        uniform sampler2D tSkin; uniform vec4 uShade; uniform vec3 uTint; uniform float uRoof; varying vec2 vSkin; float vinyl = 0.0;
      #endif
      ${GI_GLSL}`)
      .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n${FAR_GLSL}`).replace('#include <shadowmap_pars_fragment>', SHADOW_PARS).replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', `
        vec4 tx = vec4(1.0); float pm = 1.0;
        #ifdef USE_MAP
          tx = texture2D(map, vMapUv);
          #ifdef GRASS
            tx = mix(tx, texture2D(map, vMapUv.yx * 0.31 + 0.37), smoothstep(0.3, 0.7, texture2D(tNoise, vWPos.xz * 0.013).r)); tx.rgb *= 0.72 + 0.56 * texture2D(tNoise, vWPos.xz * 0.0041 + 0.5).g;
          #endif
        #endif
        #ifdef USE_ROUGHNESSMAP
          pm = texture2D(roughnessMap, vRoughnessMapUv).r;                       // color красит только целую краску
        #endif
        #ifdef FACADE
          diffuseColor = vec4(mix(tx.rgb, tx.rgb * vTint, pm), 1.0);
          ${FACADE_MAIN}
        #else
          vec3 tint = diffuse;
          #ifdef USE_COLOR
            tint *= vColor;
          #endif
          #ifdef USE_CLEARCOATMAP
            #ifdef SKIN
              // лист раскраски (wrap.js) уже залит цветом кузова; «хамелеон» уводит краску во второй цвет там, где на кузов смотрят вскользь
              vec4 sk = texture2D(tSkin, vSkin); tint = mix(tint * sk.rgb, uShade.rgb, uShade.a * (1.0 - sk.a) * smoothstep(0.12, 0.85, 1.0 - saturate(dot(normalize(vNormal), normalize(vViewPosition)))));
            #endif
            diffuseColor = vec4(tx.rgb + tint * pm, opacity);                      // кузов: грязь и швы лежат поверх краски
          #elif defined(SKIN)
            vec4 sk = texture2D(tSkin, vSkin); vinyl = max(sk.a, uRoof); diffuseColor = vec4(mix(tx.rgb * tint, uTint * sk.rgb, vinyl), opacity);      // крыша: под рисунком карбон, если не попросили красить её целиком
          #else
            diffuseColor = vec4(mix(tx.rgb, tx.rgb * tint, pm), opacity * tx.a);
          #endif
        #endif
        #ifdef ROAD
          ${ROAD_MAIN}
        #endif
        #ifdef WALK
          float wk = texture2D(tNoise, vWPos.xz * 0.037).r, wd = texture2D(tNoise, vWPos.xz * 0.31).g, damp = clamp(uWet * 1.35 * (0.25 + wk * 1.2), 0.0, 1.0); diffuseColor.rgb *= mix(0.72, 1.2, wk) * mix(0.85, 1.12, wd) * mix(1.0, 0.56, damp);
        #endif`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        #ifdef SKIN
          metalnessFactor *= 1.0 - 0.92 * sk.a;                                  // наклейка и на хромированной машине остаётся обычной плёнкой
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        #ifdef SKIN
          roughnessFactor = max(roughnessFactor, 0.3 * sk.a);
        #endif
        #ifdef FACADE
          roughnessFactor = mix(roughnessFactor * (1.0 - 0.25 * uWet * (1.0 - smoothstep(0.0, 2.5, vM.y))), fRough, op);
          #if STYLE == 3
            roughnessFactor = mix(roughnessFactor * 0.35, fRough, op);
          #endif
        #endif
        #ifdef ROAD
          roughnessFactor = mix(roughnessFactor - 0.12 * wear, 0.2 + 0.22 * det, damp * 0.9); roughnessFactor = clamp(mix(roughnessFactor - paint * 0.08, 0.015, pud), 0.015, 1.0);
        #endif
        #ifdef WALK
          roughnessFactor = mix(roughnessFactor, 0.3 + 0.25 * wd, damp * 0.85);
        #endif`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef FACADE
          mat3 vm3 = mat3(viewMatrix); normal = normalize(mix(normalize(normal + vm3 * (wT * fRel.x + vec3(0.0, fRel.y, 0.0))), vm3 * normalize(wT * fTn.x + vec3(0.0, fTn.y, 0.0) + wN0 * fTn.z), op));
        #endif
        #if defined(SKIN) && ! defined(USE_CLEARCOATMAP)
          normal = normalize(mix(normal, nonPerturbedNormal, vinyl));               // плёнка скрывает плетение
        #endif
        #ifdef LEAF
          normal = normalize(mix(normal, normalize(vNormal), 0.75));             // у листвы нормали общие для кроны, а не для отдельной карточки
        #endif
        #ifdef WATER
          // рябь: две решётки шума плывут навстречу друг другу, вдали она мельче пикселя и сглаживается
          vec2 sw = vWPos.xz, s1 = texture2D(tNoise, sw * 0.031 + vec2(uTime * 0.012, uTime * 0.007)).rg, s2 = texture2D(tNoise, sw.yx * 0.083 - vec2(uTime * 0.019, uTime * 0.011)).rg; float far = 1.0 / (1.0 + length(vViewPosition) * 0.012);
          normal = normalize(mat3(viewMatrix) * vec3((s1.r - 0.5) * 0.12 + (s2.r - 0.5) * 0.16 * far, 1.0, (s1.g - 0.5) * 0.12 + (s2.g - 0.5) * 0.16 * far));
        #endif
        #ifdef ROAD
          vec2 rip = uRain > 0.0 ? (dripRing(wp) + dripRing(wp.yx + 7.3).yx + dripRing(wp * 1.3 + 3.1)) * uRain * (1.0 - smoothstep(14.0, 34.0, length(vViewPosition))) : vec2(0.0);
          normal = normalize(mix(mix(normal, nonPerturbedNormal, damp * 0.55), nonPerturbedNormal, pud) + mat3(viewMatrix) * vec3(rip.x, 0.0, rip.y) * (0.25 + pud));
        #endif`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = metalness;
        #if defined(USE_METALNESSMAP) && defined(USE_CLEARCOATMAP)
          metalnessFactor *= texelRoughness.b;                                      // шероховатость, металл и лак кузова лежат в одной картинке: читаем её один раз
        #elif defined(USE_METALNESSMAP)
          metalnessFactor *= texture2D(metalnessMap, vMetalnessMapUv).b;
        #endif`)
      .replace('#include <lights_physical_fragment>', `${THREE.ShaderChunk.lights_physical_fragment.replace('texture2D( clearcoatMap, vClearcoatMapUv ).x', 'texelRoughness.x')}
        #ifdef FACADE
          material.specularColor = mix(material.specularColor, STYLE == 3 ? vec3(0.17, 0.19, 0.2) : vec3(0.1, 0.105, 0.11), fGlass); material.diffuseColor *= 1.0 - 0.3 * fGlass;
        #endif
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vec2 nsc = abs(vDirectionalShadowCoord[0].xy * 2.0 - 1.0); float nearW = 1.0 - smoothstep(0.8, 0.97, max(nsc.x, nsc.y)); gSun *= farShadow(vWPos + normalize(vWNrm) * 0.2);
        #endif`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct ) && ! defined( CAR )\n float ownR = material.roughness; material.roughness = max(ownR, 0.55);')      // стоп-сигналы светят на дорогу, а не на саму машину; источник без размера дал бы в луже красную точку, поэтому блик размываем
        .replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct ) && ! defined( CAR )\n material.roughness = ownR;\n#endif\n#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )')
        .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= gSun; directLight.visible = gSun > 0.0;')
        .replace(/getShadow\( directionalShadowMap\[ i \]([^;]*?)\) : 1\.0;/, 'max( getShadow( tSunD$1), 1.0 - nearW ) : 1.0;').replace('spotShadowMap[ i ]', 'tSpotD[ i ]')
        .replaceAll('RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );', `if (dot(directLight.color, vec3(1.0)) > 1e-3) { RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
          #ifdef LEAF
            reflectedLight.directDiffuse += saturate(-dot(geometryNormal, directLight.direction)) * directLight.color * material.diffuseColor * vec3(0.3, 0.27, 0.1);
          #endif
          }`))
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        vec3 wN = inverseTransformDirection(normal, viewMatrix), wG = inverseTransformDirection(nonPerturbedNormal, viewMatrix), wV = normalize(vWPos - cameraPosition), wR = reflect(wV, wN), gP = vWPos + wG * 2.2;
        float ao = 1.0;
        #ifndef NOAO
          ao = mix(1.0, texture2D(tAO, gl_FragCoord.xy * uPx).r, uAo);
        #endif
        #ifdef FACADE
          ao *= mix(1.0, fAo, op);
        #endif
        #ifdef CAR
          ao = mix(1.0, ao, 0.65);
          #define GI_K 1.4                                                         // сетка запечённого света грубая и у самой земли занижает: машине возвращаем отсвет асфальта
        #else
          #define GI_K 1.0
        #endif
        irradiance = (irradiance + giIrr(gP, wN)) * ao * GI_K; iblIrradiance = vec3(0.0);
        #ifdef CAR
          if (uCarOn > 0.5) { radiance = textureLod(tCar, wR, material.roughness * 6.0).rgb * ao;
            #ifdef USE_CLEARCOAT
              clearcoatRadiance = textureLod(tCar, reflect(wV, inverseTransformDirection(geometryClearcoatNormal, viewMatrix)), material.clearcoatRoughness * 6.0).rgb * mix(1.0, ao, 0.6);
            #endif
            #ifdef USE_CLEARCOATMAP
              radiance *= mix(0.12, 1.0, pm);                                      // в щелях между панелями ничего не отражается
            #endif
          } else
        #endif
        {
          // форму отражения даёт небо (PMREM), а долю неба в этом направлении — запечённый свет
          vec3 rD = normalize(mix(wR, wN, material.roughness * 0.6)); vec3 oc = clamp(giIrr(gP + rD * 1.5, rD) / skyIrr(rD), 0.0, 1.4);
          #ifdef FACADE
            float hO = 17.0 + 7.0 * texture2D(tNoise, vec2(dot(vWPos.xz, vec2(0.71, 0.37)) * 0.004 + wR.x * 0.05, 0.5)).r, yR = vWPos.y + wR.y / max(dot(wR, wG), 0.06) * 24.0, hid = 1.0 - smoothstep(-1.5, 1.5, yR - hO);   // напротив стоит дом: низ стекла отражает его, верх — небо
            radiance = mix(radiance, giIrr(gP + wR * 14.0 * vec3(1.0, 0.4, 1.0), -wG) * 0.13 * (0.7 + 0.6 * step(0.45, fract(yR / 3.2)) * step(0.4, fract(dot(vWPos + wR * 24.0, wT) / 3.0))), hid * fGlass); oc = mix(oc, vec3(1.0), fGlass * (0.35 + 0.65 * hid));
          #endif
          radiance *= oc * ao;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance *= clamp(giIrr(gP, wR) / skyIrr(wR), 0.0, 1.4) * ao;
          #endif
        }
        #if defined(ROAD) || defined(WATER)
          radiance *= 1.0 - uReflOn;
        #endif`)
      .replace('#include <opaque_fragment>', `
        #ifdef GLASS
          // стекло: отражение видно целиком, а сквозь остальную часть просвечивает то, что за ним
          float gF = 0.04 + 0.96 * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0); diffuseColor.a = opacity + (1.0 - opacity) * gF; outgoingLight = totalDiffuse * opacity + totalSpecular;
        #endif
        #ifdef FACADE
          outgoingLight += fEm * op;
        #endif
        #ifdef WATER
          if (uReflOn > 0.5) {
            vec4 rc = uReflM * vec4(vWPos + normalize(vWPos - cameraPosition * vec3(1.0, -1.0, 1.0)) * 30.0, 1.0); vec2 ruv = rc.xy / rc.w + wN.xz * vec2(0.16, 0.24); float fr = 0.03 + 0.97 * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 4.0);
            vec3 rfl = textureLod(tRefl, ruv, 1.2).rgb * 0.4 + (textureLod(tRefl, ruv + vec2(0.0, 0.02), 2.2).rgb + textureLod(tRefl, ruv - vec2(0.0, 0.02), 2.2).rgb) * 0.3; outgoingLight = outgoingLight * (1.0 - fr) + rfl * fr;      // волна вытягивает огни в дорожки
          }
        #endif
        #ifdef ROAD
          if (uReflOn > 0.5) {
            // зеркало обновляется через кадр. Ищем отражение не в точке асфальта, а в 14 м за ней, где обычно и стоит отражённый дом: тогда старый снимок ложится почти точно
            vec4 rc = uReflM * vec4(vWPos + normalize(vWPos - cameraPosition * vec3(1.0, -1.0, 1.0)) * 14.0, 1.0); vec2 ruv = rc.xy / rc.w + wN.xz * vec2(0.05, 0.03); float gl = 1.0 - roughnessFactor, fr = 0.02 + max(gl - 0.02, 0.0) * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0), st = roughnessFactor * 0.055, lod = 0.75 + roughnessFactor * 5.0;
            vec3 rfl = textureLod(tRefl, ruv, lod).rgb * 0.34;                    // шероховатая вода вытягивает отражения по вертикали
            rfl += (textureLod(tRefl, ruv + vec2(0.0, st), lod).rgb + textureLod(tRefl, ruv - vec2(0.0, st), lod).rgb) * 0.21 + (textureLod(tRefl, ruv + vec2(0.0, st * 2.1), lod).rgb + textureLod(tRefl, ruv - vec2(0.0, st * 2.1), lod).rgb) * 0.12;
            outgoingLight = outgoingLight * (1.0 - fr) + rfl * fr * mix(0.35 + 0.65 * gl, 1.0, pud) * mix(ao, 1.0, 0.5);
          }
        #endif
        #include <opaque_fragment>`)
      .replace('#include <premultiplied_alpha_fragment>', flags.includes('GLASS') ? '' : '#include <premultiplied_alpha_fragment>')
      .replace('#include <fog_fragment>', `
        gl_FragColor.rgb = min(max(gl_FragColor.rgb, vec3(0.0)), vec3(120.0));     // одна битая точка (NaN) в отражении расплылась бы по мип-уровням чёрным пятном
        #ifdef USE_FOG
          float fogD = fogDensity * vFogDepth * mix(1.0, 0.45, smoothstep(14.0, 85.0, vWPos.y)), fogFactor = 1.0 - exp(-fogD * fogD);      // дымка стелется понизу: башни и краны видны издалека
          vec3 fogC = fogColor + uFogSun * pow(saturate(dot(wV, uSunW)), 5.0);
          #ifdef GLASS
            fogC *= gl_FragColor.a;
          #endif
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogC, fogFactor);
          #ifndef BLENDED
            gl_FragColor.a = vFogDepth;
          #endif                    // FogExp2; в сторону солнца дымка теплее
        #endif`);
  };
  return m;
}
export const paintOf = hex => ({ base: M.paint, tint: new THREE.Color(hex) });          // крашеное железо: цвет хранится в вершинах
export const plasticOf = hex => ({ base: M.plastic, tint: new THREE.Color(hex) });
export const corrOf = hex => ({ base: M.corr, tint: new THREE.Color(hex) });
export const glowOf = (hex, k = 4, mat = M.glow) => ({ base: mat, tint: new THREE.Color(hex).multiplyScalar(k) });      // неон, огни полосы, гирлянды: светят сами, k — яркость
// Светящиеся детали ничего не отражают и не принимают тень, поэтому им хватает короткого шейдера. code — мигание или бегущие огни
export function glowMat(code = '') {
  const m = new THREE.ShaderMaterial({ uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uNight: U.uNight, uTime: U.uTime }, fog: true, vertexColors: true,
    vertexShader: 'varying vec3 vC, vL; varying float vZ, vY; void main() { vC = color; vL = position; vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; vec4 p = viewMatrix * w; vZ = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec3 vC, vL; varying float vZ, vY; uniform vec3 fogColor; uniform float fogDensity, uNight, uTime; void main() { vec3 c = vC * uNight; ${code} float d = fogDensity * vZ * mix(0.75, 0.3, smoothstep(5.0, 60.0, vY)); gl_FragColor = vec4(mix(fogColor, c, exp(-d * d)), vZ); }` });
  Object.assign(m.userData, { layer: 1, cast: false }); return m;
}

export function makeMaterials() {
  U.tGI.value = GI.tex; U.tNoise.value = TEX.noise;
  const lean = s => { const { metalnessMap, ...o } = s; return o; };   // без лишней карты: у шейдера всего 16 текстур
  M.road = pbr(lean(TEX.asphalt), 'ROAD'); M.road.userData.cast = false;
  M.walk = pbr(lean(TEX.paver), 'WALK'); M.curb = pbr({ ...lean(TEX.granite), color: 0xc9c7c2 }, 'WALK'); M.grass = pbr(lean(TEX.grass), 'WALK', 'GRASS');
  M.facade = [TEX.stucco, TEX.brick, TEX.panel, TEX.stucco].map((t, i) => pbr(lean(t), i));
  M.stone = pbr({ ...lean(TEX.granite), color: 0xb9b4aa }); M.plaster = pbr({ ...lean(TEX.stucco), color: 0xc9c2b2 }); M.concrete = pbr({ ...lean(TEX.panel), color: 0xb5b2ab });
  M.steel = pbr({ ...TEX.steel }); M.dark = pbr({ ...TEX.steel, color: 0x4b4f55 }); M.iron = pbr({ ...TEX.iron }); M.wood = pbr(lean(TEX.wood)); M.bark = pbr(lean(TEX.bark)); M.paint = pbr({ ...TEX.metal, vertexColors: true }); M.plastic = pbr({ ...lean(TEX.plastic), vertexColors: true });
  M.corr = pbr({ ...lean(TEX.corr), vertexColors: true }); M.board = pbr({ map: TEX.boards, emissiveMap: TEX.boards, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.4 });
  M.water = pbr({ color: 0x07161b, roughness: 0.08 }, 'WATER', 'NOAO'); M.water.userData.cast = false; M.glow = glowMat(); M.blink = glowMat('c *= smoothstep(0.35, 0.5, abs(fract(uTime * 0.45) - 0.5) * 2.0);');
  for (const m of M.facade) Object.assign(m.userData, { order: 2, veil: true }); for (const m of [M.walk, M.curb, M.grass]) m.userData.order = 3; for (const m of [M.paint, M.plastic]) m.userData.fine = 112;      // мелочь режем на квадраты и прячем вдали
  M.leaf = pbr({ map: TEX.leaves, normalMap: TEX.leavesN, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.62 }, 'LEAF', 'NOAO', 'SWAY'); M.leaf.userData.layer = 3;
  M.decal = pbr({ map: TEX.decals, normalMap: TEX.decalsN, transparent: true, depthWrite: false, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); Object.assign(M.decal.userData, { layer: 1, cast: false });
  M.sign = pbr({ map: TEX.signs, normalMap: TEX.signsN, emissiveMap: TEX.signs, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.35 });
  M.glass = pbr({ color: 0x8fa5a8, transparent: true, opacity: 0.16, premultipliedAlpha: true, roughness: 0.06, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }, 'NOAO', 'GLASS'); Object.assign(M.glass.userData, { layer: 1, cast: false });
  M.lampGlass = pbr({ ...lean(TEX.plastic), emissive: 0xffe2b4, emissiveIntensity: 0 }); M.lampGlass.userData.cast = false;
}
