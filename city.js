/* 早安街區：輕量 3D 引擎（Canvas 2D、等角投影、低多邊形，無外部依賴）
   mode 'show'：首頁展示（自動環繞、小車巡邏，不接收操作）
   mode 'play'：菜單頁（點店面、小車跟隨、套餐連動高亮、縮放） */
(function (global) {
  'use strict';
  const TAU = Math.PI * 2;
  const PITCH = 38 * Math.PI / 180, sinP = Math.sin(PITCH), cosP = Math.cos(PITCH);
  const BASE_YAW = 0.62;
  const FONT = '"Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const hex = h => { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
  const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(lerp(v, hex(b)[i], t)).toString(16).padStart(2, '0')).join('');

  const LIGHTS = {
    morning: { name: '早晨', sky: ['#bfe3ff', '#fff0d2'], amb: .60, tint: [1, .96, .88], lamp: .08, sun: '#ffd27a', sunPos: [.16, .2], stars: 0 },
    day:     { name: '白天', sky: ['#a9d6ff', '#e8f5ff'], amb: .62, tint: [1, 1, 1],       lamp: 0,   sun: '#fff4c2', sunPos: [.5, .12],  stars: 0 },
    dusk:    { name: '黃昏', sky: ['#7f8fd0', '#ffc48a'], amb: .52, tint: [1, .84, .72],  lamp: .55, sun: '#ff9a5a', sunPos: [.84, .3],  stars: 0 },
    night:   { name: '夜晚', sky: ['#101a33', '#2b3d66'], amb: .40, tint: [.58, .64, .92], lamp: 1,  sun: '#e9efff', sunPos: [.8, .16],  stars: 1 }
  };
  function taiwanLight() {
    let h = 9;
    try { h = +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Taipei' }).format(new Date()); } catch (e) {}
    return h >= 5 && h < 8 ? 'morning' : h >= 8 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'dusk' : 'night';
  }
  const LD = (() => { const v = [-.42, .78, .46], l = Math.hypot(...v); return v.map(a => a / l); })();

  /* ---------- 幾何：面 = { v, n, c, em } ---------- */
  function mk(vs, color, em, hint) {
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i], b = vs[(i + 1) % vs.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
    return { v: vs, n: [nx, ny, nz], c: hex(color), em: !!em };
  }
  function poly(verts, faces, color, em) {
    const cen = [0, 0, 0];
    verts.forEach(v => { cen[0] += v[0]; cen[1] += v[1]; cen[2] += v[2]; });
    for (let i = 0; i < 3; i++) cen[i] /= verts.length;
    return faces.map(f => {
      const vs = f.map(i => verts[i]), fc = [0, 0, 0];
      vs.forEach(v => { fc[0] += v[0]; fc[1] += v[1]; fc[2] += v[2]; });
      for (let i = 0; i < 3; i++) fc[i] = fc[i] / vs.length - cen[i];
      return mk(vs, color, em, fc);
    });
  }
  function box(cx, y0, cz, w, h, d, color, em) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    return poly(v, [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], color, em);
  }
  function roofHip(cx, y0, cz, w, d, h, color) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, r = w * .22, y1 = y0 + h;
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [cx - r, y1, cz], [cx + r, y1, cz]];
    return poly(v, [[0, 1, 5, 4], [2, 3, 4, 5], [1, 2, 5], [3, 0, 4], [0, 1, 2, 3]], color);
  }
  function prism(cx, y0, cz, r, h, seg, color, em) {
    const v = [];
    for (let i = 0; i < seg; i++) { const a = i / seg * TAU; v.push([cx + Math.cos(a) * r, y0, cz + Math.sin(a) * r]); }
    for (let i = 0; i < seg; i++) { const a = i / seg * TAU; v.push([cx + Math.cos(a) * r, y0 + h, cz + Math.sin(a) * r]); }
    const f = [];
    for (let i = 0; i < seg; i++) f.push([i, (i + 1) % seg, seg + (i + 1) % seg, seg + i]);
    f.push([...Array(seg).keys()].map(i => seg + i));
    return poly(v, f, color, em);
  }
  function cone(cx, y0, cz, r, h, seg, color) {
    const v = [];
    for (let i = 0; i < seg; i++) { const a = i / seg * TAU; v.push([cx + Math.cos(a) * r, y0, cz + Math.sin(a) * r]); }
    v.push([cx, y0 + h, cz]);
    const f = [];
    for (let i = 0; i < seg; i++) f.push([i, (i + 1) % seg, seg]);
    return poly(v, f, color);
  }
  const flatRect = (x0, z0, x1, z1, y, color) => mk([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], color, false, [0, 1, 0]);
  const disc = (cx, y, cz, r, color, seg) => { seg = seg || 24; const v = []; for (let i = 0; i < seg; i++) { const a = i / seg * TAU; v.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]); } return mk(v, color, false, [0, 1, 0]); };
  function faceQuad(cx, cz, w, d, side, u0, u1, y0, y1, color, em) {
    const e = .03;
    if (side === 0) { const z = cz + d / 2 + e; return mk([[cx + u0, y0, z], [cx + u1, y0, z], [cx + u1, y1, z], [cx + u0, y1, z]], color, em, [0, 0, 1]); }
    if (side === 1) { const z = cz - d / 2 - e; return mk([[cx + u0, y0, z], [cx + u1, y0, z], [cx + u1, y1, z], [cx + u0, y1, z]], color, em, [0, 0, -1]); }
    if (side === 2) { const x = cx + w / 2 + e; return mk([[x, y0, cz + u0], [x, y0, cz + u1], [x, y1, cz + u1], [x, y1, cz + u0]], color, em, [1, 0, 0]); }
    const x = cx - w / 2 - e; return mk([[x, y0, cz + u0], [x, y0, cz + u1], [x, y1, cz + u1], [x, y1, cz + u0]], color, em, [-1, 0, 0]);
  }
  function xform(faces, ang, tx, tz) {
    const c = Math.cos(ang), s = Math.sin(ang);
    return faces.map(f => ({
      v: f.v.map(p => [p[0] * c - p[2] * s + tx, p[1], p[0] * s + p[2] * c + tz]),
      n: [f.n[0] * c - f.n[2] * s, f.n[1], f.n[0] * s + f.n[2] * c], c: f.c, em: f.em
    }));
  }

  const WIN = '#bfe3f5';
  function shopFaces(cx, cz, color) {
    const w = 4, d = 4, h = 3, wall = mix(color, '#fff6e0', .78), F = [];
    F.push(...box(cx, 0, cz, w, h, d, wall));
    F.push(...roofHip(cx, h, cz, w + .8, d + .8, 1.4, color));
    F.push(...box(cx, h + .05, cz - d / 2 - .1, 1.2, .5, .25, mix(color, '#000', .25)));
    const z1 = cz + d / 2;
    for (let i = 0; i < 5; i++) {
      const xa = cx - 2 + i * .8, xb = xa + .8, col = i % 2 ? '#fff8e6' : color;
      F.push(mk([[xa, 2.35, z1], [xb, 2.35, z1], [xb, 1.85, z1 + 1], [xa, 1.85, z1 + 1]], col, false, [0, .6, 1]));
    }
    F.push(faceQuad(cx, cz, w, d, 0, -.45, .45, 0, 1.7, '#7a4a2a'));
    F.push(faceQuad(cx, cz, w, d, 0, -1.6, -.85, .9, 1.8, WIN, true));
    F.push(faceQuad(cx, cz, w, d, 0, .85, 1.6, .9, 1.8, WIN, true));
    [1, 2, 3].forEach(s => F.push(faceQuad(cx, cz, w, d, s, -.7, .7, 1, 2.1, WIN, true)));
    return { faces: F, top: h + 1.9 };
  }
  function plazaFaces(cx, cz) {
    const F = [];
    F.push(...prism(cx, .02, cz, 2.1, 3, 8, '#fff3d6'));
    F.push(...cone(cx, 3, cz, 3, 1.9, 8, PLAZA.color));
    F.push(...prism(cx, 4.9, cz, .12, 1, 6, '#8a5a34'));
    F.push(...box(cx, 5.5, cz, .8, .5, .1, '#ffcf4a', true));
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4; F.push(...prism(cx + Math.cos(a) * 1.9, .02, cz + Math.sin(a) * 1.9, .22, 2.8, 6, '#f2a68f')); }
    return { faces: F, top: 5.9 };
  }
  function checkoutFaces(cx, cz) {
    const w = 5, d = 5, h = 7, F = [];
    F.push(...box(cx, 0, cz, w, h, d, '#eef2e4'));
    F.push(...box(cx, h, cz, w + .6, .5, d + .6, CHECKOUT.color));
    F.push(...box(cx, h + .5, cz, 2.2, 1.1, 2.2, '#24563b'));
    F.push(...box(cx, h + 1.6, cz, 1.6, .5, .3, '#ffe08a', true));
    for (let s = 0; s < 4; s++) for (let r = 0; r < 3; r++) [-1.4, 1.4].forEach(u => { if (s === 0 && r === 0) return; F.push(faceQuad(cx, cz, w, d, s, u - .5, u + .5, 1.3 + r * 1.8, 2.4 + r * 1.8, WIN, true)); });
    F.push(faceQuad(cx, cz, w, d, 0, -.7, .7, 0, 1.9, '#2f5f46'));
    F.push(...box(cx, 2.1, cz + d / 2 + .6, 2.6, .18, 1.2, '#347653'));
    return { faces: F, top: h + 2.4 };
  }
  function gateFaces(cx, cz) {
    const F = [];
    F.push(...box(cx - 2.2, 0, cz, .6, 3, .6, '#d98a2b'), ...box(cx + 2.2, 0, cz, .6, 3, .6, '#d98a2b'));
    F.push(...box(cx, 3, cz, 5.4, .7, .8, '#fff3d6'), ...box(cx, 3.7, cz, 5.8, .3, 1, '#d98a2b'));
    return { faces: F, top: 4.3 };
  }
  const treeFaces = (x, z, s) => [
    ...prism(x, 0, z, .18 * s, .9 * s, 6, '#8a5a34'),
    ...cone(x, .6 * s, z, 1 * s, 1.7 * s, 7, '#4c9a5c'),
    ...cone(x, 1.5 * s, z, .75 * s, 1.4 * s, 7, '#5cb06a')
  ];
  const lampFaces = (x, z) => [...prism(x, 0, z, .07, 2.1, 5, '#5a5f66'), ...box(x, 2.1, z, .36, .3, .36, '#ffe9a8', true)];
  const CAR = (() => {
    const F = [];
    F.push(...box(0, .22, 0, 1.7, .5, .95, '#e8664a'), ...box(-.15, .72, 0, .95, .42, .85, '#fdeed0'));
    F.push(...box(.82, .35, .3, .08, .14, .2, '#fff3b0', true), ...box(.82, .35, -.3, .08, .14, .2, '#fff3b0', true));
    [[.55, .5], [.55, -.5], [-.55, .5], [-.55, -.5]].forEach(p => F.push(...box(p[0], 0, p[1], .38, .3, .16, '#2f3438')));
    return F;
  })();

  /* ---------- 路網 ---------- */
  const NODES = { E: [0, 18], P: [0, 11], 'B-9': [-9, 6], B0: [0, 6], B9: [9, 6], 'M-9': [-9, 0], M0: [0, 0], M9: [9, 0], 'T-9': [-9, -6], T0: [0, -6], T9: [9, -6], C: [0, -9] };
  const EDGES = [['E', 'P'], ['P', 'B0'], ['B-9', 'B0'], ['B0', 'B9'], ['B-9', 'M-9'], ['M-9', 'T-9'], ['B0', 'M0'], ['M0', 'T0'], ['B9', 'M9'], ['M9', 'T9'], ['T-9', 'T0'], ['T0', 'T9'], ['T0', 'C']];
  const ADJ = {};
  EDGES.forEach(([a, b]) => { (ADJ[a] = ADJ[a] || []).push(b); (ADJ[b] = ADJ[b] || []).push(a); });
  function route(a, b) {
    if (a === b) return [a];
    const prev = { [a]: null }, q = [a];
    while (q.length) { const n = q.shift(); if (n === b) break; (ADJ[n] || []).forEach(m => { if (!(m in prev)) { prev[m] = n; q.push(m); } }); }
    const out = []; for (let n = b; n; n = prev[n]) out.unshift(n);
    return out;
  }
  const nearestNode = (x, z) => Object.keys(NODES).reduce((best, k) => Math.hypot(NODES[k][0] - x, NODES[k][1] - z) < Math.hypot(NODES[best][0] - x, NODES[best][1] - z) ? k : best, 'E');

  const STREET_X = [-9, 0, 9];
  function layout() {
    const shops = [], byId = {};
    GROUP_ORDER.forEach((gk, gi) => {
      const sx = STREET_X[gi % 3];
      CATS.filter(c => c.group === gk).forEach((c, i) => {
        const east = gi === 0 ? i % 2 === 1 : i % 2 === 0;
        /* 中間那條街的兩間店都放在北側（同一排、分居東西）：這樣它們不會和左右兩條街「朝內的那一間」（南側）擠在一起 */
        const cx = sx + (east ? 3.8 : -3.8), cz = gi === 1 ? -3.4 : (i % 2 === 0 ? -2.2 : 2.2);
        const s = { id: c.id, icon: c.icon, name: c.shop, color: GROUPS[gk].color, cx, cz, node: 'M' + sx, stop: [sx, cz] };
        shops.push(s); byId[c.id] = s;
      });
    });
    byId[PLAZA.id] = { node: 'P', stop: [0, 11], cx: 0, cz: 11 };
    byId[CHECKOUT.id] = { node: 'C', stop: [0, -9], cx: 0, cz: -12 };
    return { shops, byId };
  }
  function buildWorld() {
    const ground = [], objs = [];
    ground.push({ faces: box(0, -1.5, 2.5, 40, 1.5, 40, '#b58558'), sort: true });
    const flat = [];
    flat.push(flatRect(-20, -17.5, 20, 22.5, 0, '#93d27e'));
    GROUP_ORDER.forEach((gk, gi) => { const sx = STREET_X[gi % 3]; flat.push(flatRect(sx - 2.4, -6.8, sx + 2.4, 6.8, .02, mix(GROUPS[gk].color, '#ffffff', .72))); });
    flat.push(flatRect(-11.4, 4.2, 11.4, 7.8, .02, '#efe3c6'), flatRect(-11.4, -7.8, 11.4, -4.2, .02, '#efe3c6'));
    flat.push(flatRect(-1.8, 14, 1.8, 20.5, .02, '#efe3c6'), flatRect(-1.8, -10, 1.8, -7.8, .02, '#efe3c6'));
    flat.push(flatRect(-10.5, 4.5, 10.5, 7.5, .03, '#767d88'), flatRect(-10.5, -7.5, 10.5, -4.5, .03, '#767d88'));
    STREET_X.forEach(x => flat.push(flatRect(x - 1.5, -6, x + 1.5, 6, .03, '#767d88')));
    flat.push(flatRect(-1.5, 6, 1.5, 8, .03, '#767d88'), flatRect(-1.5, 14, 1.5, 19, .03, '#767d88'), flatRect(-1.5, -9.5, 1.5, -6, .03, '#767d88'));
    flat.push(disc(0, .03, 11, 4.6, '#efe3c6', 28), disc(0, .045, 11, 4.0, '#f6ead0', 28), disc(0, .06, 11, 3.2, mix(PLAZA.color, '#ffffff', .55), 28));
    const dash = '#f6efd8';
    STREET_X.forEach(x => { for (let z = -5; z <= 5; z += 2) flat.push(flatRect(x - .07, z - .5, x + .07, z + .5, .04, dash)); });
    for (let x = -9; x <= 9; x += 2.4) flat.push(flatRect(x - .5, 6 - .07, x + .5, 6 + .07, .04, dash), flatRect(x - .5, -6 - .07, x + .5, -6 + .07, .04, dash));
    for (let z = 15; z <= 18.5; z += 1.6) flat.push(flatRect(-.07, z - .4, .07, z + .4, .04, dash));
    ground.push({ faces: flat, sort: false });

    const W = layout();
    const ent = (id, g, cx, cz, label) => objs.push({ id, faces: g.faces, cx, cz, top: g.top, label });
    W.shops.forEach(s => ent(s.id, shopFaces(s.cx, s.cz, s.color), s.cx, s.cz, { icon: s.icon, name: s.name, color: s.color }));
    ent(PLAZA.id, plazaFaces(0, 11), 0, 11, { icon: PLAZA.icon, name: PLAZA.shop, color: PLAZA.color });
    ent(CHECKOUT.id, checkoutFaces(0, -12), 0, -12, { icon: CHECKOUT.icon, name: CHECKOUT.shop, color: CHECKOUT.color });
    ent(null, gateFaces(0, 17), 0, 17, { icon: '🚗', name: '入口・小車站', color: '#8a929c', static: true });
    GROUP_ORDER.forEach((gk, gi) => objs.push({ id: null, faces: [], cx: STREET_X[gi], cz: -7.4, top: .2, label: { icon: '', name: GROUPS[gk].name, color: GROUPS[gk].color, static: true, small: true } }));
    [[-3.3, -2.8], [-3.3, 3], [-15.5, 3], [15.5, 3.5], [-16, -8], [16, -8], [-15, 12], [15, 12], [-7, -10], [7, -10], [-13, 9], [13, 9], [-4.8, 14], [4.8, 8.6], [-15.5, -3.5]]
      .forEach(p => objs.push({ id: null, faces: treeFaces(p[0], p[1], .9 + ((p[0] * 7 + p[1] * 3) % 3) * .08), cx: p[0], cz: p[1] }));
    const lamps = [];
    [-10.8, -7.2, -1.8, 1.8, 7.2, 10.8].forEach((x, i) => [-3.5, 3.5].forEach(z => { if ((i + (z > 0 ? 1 : 0)) % 2 === 0) lamps.push([x, z]); }));
    [[-1.9, 12.5], [1.9, 12.5], [-1.9, 16.5], [1.9, 16.5], [-1.9, -8], [1.9, -8]].forEach(p => lamps.push(p));
    lamps.forEach(p => objs.push({ id: null, faces: lampFaces(p[0], p[1]), cx: p[0], cz: p[1], lamp: [p[0], 2.2, p[1]] }));
    return { ground, objs, W };
  }

  function create(opts) {
    const host = typeof opts.container === 'string' ? document.querySelector(opts.container) : opts.container;
    if (!host) throw new Error('CityMap: container not found');
    const mode = opts.mode || 'show', play = mode === 'play';
    const canvas = document.createElement('canvas');
    canvas.className = 'city-canvas';
    if (!play) { canvas.setAttribute('aria-hidden', 'true'); canvas.style.pointerEvents = 'none'; }
    else { canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', '早安街區 3D 地圖，可點選店面點餐'); canvas.style.touchAction = 'none'; }
    host.insertBefore(canvas, host.firstChild);
    const ctx = canvas.getContext('2d');

    const WORLD = buildWorld(), byId = WORLD.W.byId;
    let lightMode = opts.light || 'auto', lightKey = lightMode === 'auto' ? taiwanLight() : lightMode;
    let paused = false, reduce = false, dirty = true, t = 0, last = 0, lastLightCheck = 0;
    let selected = null, hover = null, hl = new Set(), hlRoutes = [];
    /* 初始鏡頭：縮放倍率與對焦的南北位置。實測 1024／1366／1920 桌機與 360／390 手機寬度，結帳大樓與入口的標籤都能完整入鏡 */
    const CAMK = () => .97, CAMZ = () => 1;
    let w = 0, h = 0, dpr = 1, baseS = 10, S = 10, cy = 1, sy_ = 0;
    const cam = { x: 0, z: CAMZ(), ax: 0, ay: 0, zoom: 1, yaw: BASE_YAW };
    const goal = { x: 0, z: CAMZ(), ax: null, ay: null, zoom: 1 };
    let userPan = { x: 0, z: 0 };
    const car = { x: 0, z: 18, ang: -Math.PI / 2, q: [], patrol: !play, pi: 0, wait: 0 };
    const PATROL = ['E', 'P', 'B0', 'B-9', 'M-9', 'T-9', 'T0', 'C', 'T0', 'T9', 'M9', 'B9', 'B0', 'P', 'E'];
    const stars = Array.from({ length: 70 }, (_, i) => [(Math.sin(i * 91.7) * .5 + .5), (Math.sin(i * 17.3 + 2) * .5 + .5) * .55, .6 + (i % 3) * .4]);
    const focusFn = opts.focusRect || (() => ({ x: 0, y: 0, w, h }));

    function carGo(target) {
      const s = byId[target]; if (!s) return;
      const path = route(nearestNode(car.x, car.z), s.node).map(n => NODES[n].slice());
      if (s.node !== 'P' && s.node !== 'C') path.push(s.stop.slice());
      car.q = path; car.patrol = false;
      if (reduce) { const e = path[path.length - 1]; car.x = e[0]; car.z = e[1]; car.q = []; }
    }
    function patrolNext() {
      const a = PATROL[car.pi % PATROL.length], b = PATROL[(car.pi + 1) % PATROL.length];
      car.pi++;
      car.q = route(a, b).slice(1).map(n => NODES[n].slice());
      if (!car.q.length) car.q = [NODES[b].slice()];
    }
    function stepCar(dt) {
      if (!car.q.length) { if (car.patrol) { if (car.wait > 0) { car.wait -= dt; return; } patrolNext(); } else return; }
      let rest = dt * 6.5;
      while (rest > 0 && car.q.length) {
        const p = car.q[0], dx = p[0] - car.x, dz = p[1] - car.z, d = Math.hypot(dx, dz);
        if (d < .001) { car.q.shift(); continue; }
        let da = Math.atan2(dz, dx) - car.ang; da = Math.atan2(Math.sin(da), Math.cos(da));
        car.ang += da * Math.min(1, dt * 9 + .05);
        const m = Math.min(rest, d); car.x += dx / d * m; car.z += dz / d * m; rest -= m;
        if (m >= d - 1e-6) { car.q.shift(); if (car.patrol && !car.q.length) car.wait = .5; }
      }
    }

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = host.clientWidth || 800; h = host.clientHeight || 500;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      const R = 22, hx = R * .86, hy = R * sinP * .9 + 5;
      baseS = play ? Math.min(w / 35, h / 31) * CAMK() * (w < 800 ? .82 : 1) : Math.min((w > 820 ? w * .66 : w) / (2 * hx), h / (2 * hy)) * 1.02;
      if (cam.ax === 0) { cam.ax = goal.ax = w / 2; cam.ay = goal.ay = h / 2; }
      if (play) applyGoal();
      dirty = true;
    }
    function project(x, y, z) {
      const rx0 = x - cam.x, rz0 = z - cam.z;
      const rx = rx0 * cy - rz0 * sy_, rz = rx0 * sy_ + rz0 * cy;
      return [cam.ax + rx * S, cam.ay + (rz * sinP - (y - 1) * cosP) * S, rz * cosP + y * sinP];
    }
    const curLight = () => LIGHTS[lightKey] || LIGHTS.day;
    function shade(f, L, boost) {
      let r, g, b;
      if (f.em) {
        const k = L.amb * 1.1;
        r = lerp(f.c[0] * k * L.tint[0], 255, L.lamp * .95); g = lerp(f.c[1] * k * L.tint[1], 226, L.lamp * .95); b = lerp(f.c[2] * k * L.tint[2], 140, L.lamp * .95);
      } else {
        const dot = Math.max(0, f.n[0] * LD[0] + f.n[1] * LD[1] + f.n[2] * LD[2]);
        const k = (L.amb + .52 * dot) * (f.n[1] < -.5 ? .6 : 1) * boost;
        r = f.c[0] * k * L.tint[0]; g = f.c[1] * k * L.tint[1]; b = f.c[2] * k * L.tint[2];
      }
      return `rgb(${clamp(r | 0, 0, 255)},${clamp(g | 0, 0, 255)},${clamp(b | 0, 0, 255)})`;
    }
    function fillPoly(pts, col) {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = .8; ctx.stroke();
    }
    function drawFaces(faces, L, boost, cull, sort, store) {
      const list = [];
      for (const f of faces) {
        if (cull) { const nrz = f.n[0] * sy_ + f.n[2] * cy; if (nrz * cosP + f.n[1] * sinP <= 0) continue; }
        const pts = f.v.map(p => project(p[0], p[1], p[2]));
        let dp = 0; pts.forEach(p => dp += p[2]); dp /= pts.length;
        list.push({ f, pts, dp });
      }
      if (sort) list.sort((a, b) => a.dp - b.dp);
      for (const it of list) { fillPoly(it.pts, shade(it.f, L, boost)); if (store) store.push(it.pts); }
    }
    function drawSky(L) {
      const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, L.sky[0]); g.addColorStop(1, L.sky[1]);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      if (L.stars) { ctx.fillStyle = '#fff'; stars.forEach((s, i) => { ctx.globalAlpha = .45 + .5 * Math.abs(Math.sin(t * 1.4 + i)); ctx.fillRect(s[0] * w, s[1] * h, s[2], s[2]); }); ctx.globalAlpha = 1; }
      const sx = L.sunPos[0] * w, sy = L.sunPos[1] * h, r = Math.min(w, h) * .06;
      const rg = ctx.createRadialGradient(sx, sy, r * .3, sx, sy, r * 3.2); rg.addColorStop(0, L.sun + 'cc'); rg.addColorStop(1, L.sun + '00');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(sx, sy, r * 3.2, 0, TAU); ctx.fill();
      ctx.fillStyle = L.sun; ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.fill();
      if (!L.stars) {
        ctx.fillStyle = L.lamp > .4 ? 'rgba(255,230,210,.35)' : 'rgba(255,255,255,.7)';
        [[.2, .14, 1], [.62, .2, .8], [.86, .1, 1.1]].forEach((c, i) => {
          const x = ((c[0] * w + t * 6 * (i + 1)) % (w + 220)) - 110, y = c[1] * h, k = c[2] * Math.min(w, h) * .05;
          [[0, 0, 1.2], [1, .15, 1], [-1, .2, .9], [.4, -.35, .8]].forEach(p => { ctx.beginPath(); ctx.arc(x + p[0] * k, y + p[1] * k, k * p[2], 0, TAU); ctx.fill(); });
        });
      }
    }
    const still = () => paused || reduce;
    function drawRoutes() {
      if (!hlRoutes.length) return;
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const pulse = still() ? .8 : .65 + .35 * Math.sin(t * 4);
      hlRoutes.forEach(path => {
        const pts = path.map(p => project(p[0], .12, p[1]));
        ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
        ctx.strokeStyle = 'rgba(255,214,90,' + (.28 * pulse) + ')'; ctx.lineWidth = S * 1.3; ctx.stroke();
        ctx.shadowColor = '#ffd45a'; ctx.shadowBlur = 14; ctx.strokeStyle = 'rgba(255,240,170,.95)'; ctx.lineWidth = S * .28;
        ctx.setLineDash([S * 1.2, S * .8]); ctx.lineDashOffset = -(still() ? 0 : t * S * 4); ctx.stroke(); ctx.setLineDash([]); ctx.shadowBlur = 0;
      });
      ctx.restore();
    }
    function drawBeam(e) {
      const pulse = still() ? .85 : .7 + .3 * Math.sin(t * 3.2 + e.cx);
      const b = project(e.cx, 0, e.cz), top = project(e.cx, e.top + 4.5, e.cz), r = S * 1.7;
      const g = ctx.createLinearGradient(0, b[1], 0, top[1]);
      g.addColorStop(0, 'rgba(255,226,120,' + (.55 * pulse) + ')'); g.addColorStop(1, 'rgba(255,226,120,0)');
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(b[0] - r, b[1]); ctx.lineTo(top[0] - r * .35, top[1]); ctx.lineTo(top[0] + r * .35, top[1]); ctx.lineTo(b[0] + r, b[1]); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(b[0], b[1], r * 1.6, r * .85, 0, 0, TAU); ctx.strokeStyle = 'rgba(255,230,140,' + (.8 * pulse) + ')'; ctx.lineWidth = Math.max(2, S * .22); ctx.stroke();
      ctx.restore();
    }
    const isStreetLabel = e => !!(e.label && !e.id && e.label.small);
    const rectsOverlap = (a, b) => !(a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1]);
    function labelGeom(e) {
      const lb = e.label, p = project(e.cx, e.top + .4, e.cz);
      const fs = Math.max(11, Math.min(17, S * (lb.small ? .8 : 1.05))) * (lb.small ? .9 : 1);
      ctx.font = `700 ${fs}px ${FONT}`;
      const txt = (lb.icon ? lb.icon + ' ' : '') + lb.name, tw = ctx.measureText(txt).width, pw = tw + fs * 1.1, ph = fs * 1.7;
      return { p, fs, txt, pw, ph, x: p[0] - pw / 2, y: p[1] - ph - 4 };
    }
    function drawLabel(e, g, dy) {
      const lb = e.label; g = g || labelGeom(e); dy = dy || 0;
      const on = e.id && (e.id === selected || hl.has(e.id)), isHov = e.id && e.id === hover;
      const { p, fs, txt, pw, ph, x } = g, y = g.y + dy;
      ctx.font = `700 ${fs}px ${FONT}`;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, pw, ph, ph / 2); else ctx.rect(x, y, pw, ph);
      ctx.fillStyle = on ? lb.color : (lb.small ? lb.color : (isHov ? '#fff' : 'rgba(255,250,240,.95)')); ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.lineWidth = 2; ctx.strokeStyle = lb.color; ctx.stroke();
      ctx.fillStyle = on || lb.small ? '#fff' : '#3a3326'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, p[0], y + ph / 2 + 1);
      ctx.restore();
      if (e.id) e.lbRect = [x, y, pw, ph];
      e.lbAll = [x, y, pw, ph];
    }
    /* 街名牌是輔助資訊：店名、建築名優先；街名牌只放在不會壓到任何標籤的位置，放不下就不畫 */
    function drawLabels() {
      const placed = [];
      for (const e of WORLD.objs) {
        if (!e.label) continue; if (isStreetLabel(e)) { e.lbAll = null; continue; }
        /* 店名標籤也會閃避：窄螢幕上相鄰兩間店的標籤可能互相壓到，先試原位，再試上下錯開，都不行就維持原位 */
        const g = labelGeom(e); let done = false;
        for (const k of [0, -1.15, 1.15]) {
          const dy = g.ph * k, r = [g.x, g.y + dy, g.pw, g.ph];
          if (k && (r[1] < 4 || r[1] + r[3] > h - 4)) continue;
          if (placed.some(o => rectsOverlap(r, o))) continue;
          drawLabel(e, g, dy); placed.push(e.lbAll); done = true; break;
        }
        if (!done) { drawLabel(e, g, 0); placed.push(e.lbAll); }
      }
      for (const e of WORLD.objs) {
        if (!isStreetLabel(e)) continue;
        const g = labelGeom(e);
        for (const k of [0, 1.15, -1.15, 2.3, -2.3]) {
          const dy = g.ph * k, r = [g.x, g.y + dy, g.pw, g.ph];
          if (r[0] < 4 || r[1] < 4 || r[0] + r[2] > w - 4 || r[1] + r[3] > h - 4) continue;
          if (placed.some(o => rectsOverlap(r, o))) continue;
          drawLabel(e, g, dy); placed.push(e.lbAll); break;
        }
      }
    }
    function render() {
      const L = curLight();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cy = Math.cos(cam.yaw); sy_ = Math.sin(cam.yaw); S = baseS * cam.zoom;
      drawSky(L);
      for (const g of WORLD.ground) drawFaces(g.faces, L, 1, !!g.sort, !!g.sort);
      drawRoutes();
      const list = WORLD.objs.map(e => ({ e, d: (e.cx - cam.x) * sy_ + (e.cz - cam.z) * cy }));
      list.push({ e: { id: '__car', faces: xform(CAR, car.ang, car.x, car.z), cx: car.x, cz: car.z }, d: (car.x - cam.x) * sy_ + (car.z - cam.z) * cy + .3 });
      list.sort((a, b) => a.d - b.d);
      const pulse = still() ? .6 : .5 + .5 * Math.sin(t * 3);
      for (const it of list) {
        const e = it.e; if (!e.faces.length) continue;
        const act = e.id && (e.id === selected || hl.has(e.id)), hv = e.id && e.id === hover && play;
        const boost = act ? 1.12 + .12 * pulse : hv ? 1.08 : 1;
        if (act) drawBeam(e);
        const store = e.id && e.id !== '__car' ? (e.polys = []) : null;
        drawFaces(e.faces, L, boost, true, true, store);
        if (L.lamp > .05 && e.lamp) {
          const p = project(e.lamp[0], e.lamp[1], e.lamp[2]), r = S * 1.6;
          const rg = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
          rg.addColorStop(0, 'rgba(255,226,140,' + (.55 * L.lamp) + ')'); rg.addColorStop(1, 'rgba(255,226,140,0)');
          ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fill();
        }
      }
      if (L.lamp > .3) {
        const p = project(car.x + Math.cos(car.ang) * 1.4, .3, car.z + Math.sin(car.ang) * 1.4), r = S * 1.8;
        const rg = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r); rg.addColorStop(0, 'rgba(255,240,170,.5)'); rg.addColorStop(1, 'rgba(255,240,170,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fill();
      }
      drawLabels();
      if (L.lamp > .6) { ctx.fillStyle = 'rgba(10,20,50,' + (.12 * L.lamp) + ')'; ctx.fillRect(0, 0, w, h); }
    }
    function updateCam(dt) {
      const k = reduce ? 1 : 1 - Math.exp(-dt * 6);
      if (!play) {
        cam.yaw = reduce ? BASE_YAW : BASE_YAW + t * .14;
        cam.x = 0; cam.z = 2; cam.zoom = 1; cam.ax = w > 820 ? w * .64 : w / 2; cam.ay = h * .54;
        return;
      }
      const ax = goal.ax != null ? goal.ax : w / 2, ay = goal.ay != null ? goal.ay : h / 2;
      const nx = cam.x + (goal.x - cam.x) * k, nz = cam.z + (goal.z - cam.z) * k;
      const na = cam.ax + (ax - cam.ax) * k, nb = cam.ay + (ay - cam.ay) * k, nzm = cam.zoom + (goal.zoom - cam.zoom) * k;
      const moving = Math.abs(nx - cam.x) + Math.abs(nz - cam.z) + Math.abs(na - cam.ax) + Math.abs(nb - cam.ay) + Math.abs(nzm - cam.zoom) > .0008;
      cam.x = nx; cam.z = nz; cam.ax = na; cam.ay = nb; cam.zoom = nzm;
      if (moving) dirty = true;
    }
    function applyGoal() {
      const f = focusFn(), s = selected && byId[selected];
      if (s) { goal.x = clamp(s.cx + userPan.x, -16, 16); goal.z = clamp(s.cz + userPan.z, -14, 20); goal.ax = f.x + f.w / 2; goal.ay = f.y + f.h / 2; }
      else { goal.x = clamp(userPan.x, -16, 16); goal.z = clamp(CAMZ() + userPan.z, -14, 20); goal.ax = w / 2; goal.ay = h / 2; }
      dirty = true;
    }
    let raf = 0, alive = true, visible = true, io = null;
    /* 捲出畫面外就完全停止繪製；回到畫面時補一次重繪 */
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(es => { visible = es[es.length - 1].isIntersecting; if (visible) { dirty = true; last = 0; } }, { threshold: 0 });
      io.observe(host);
    }
    function frame(ts) {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      if (document.hidden || !visible) { last = ts; return; }
      if (ts - last < 32 && !dirty) return;            /* 閒置時最多 30 fps；拖曳、鏡頭移動時（dirty）仍是全速 */
      const dt = Math.min(.05, (ts - last) / 1000 || 0); last = ts;
      if (lightMode === 'auto' && ts - lastLightCheck > 30000) { lastLightCheck = ts; const k = taiwanLight(); if (k !== lightKey) { lightKey = k; dirty = true; } }
      const animating = !paused && !reduce;
      if (animating) { t += dt; stepCar(dt); } else if (reduce) stepCar(dt);
      updateCam(dt);
      if (animating || dirty) { dirty = false; render(); }
    }
    resize();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(host); else window.addEventListener('resize', resize);
    raf = requestAnimationFrame(frame);

    function inPoly(p, x, y) {
      let c = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (((p[i][1] > y) !== (p[j][1] > y)) && (x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0])) c = !c;
      return c;
    }
    function hit(x, y) {
      let best = null, bd = -1e9;
      for (const e of WORLD.objs) {
        if (!e.id) continue;
        let ok = e.lbRect && x >= e.lbRect[0] && x <= e.lbRect[0] + e.lbRect[2] && y >= e.lbRect[1] && y <= e.lbRect[1] + e.lbRect[3];
        if (!ok && e.polys) ok = e.polys.some(p => inPoly(p, x, y));
        if (ok) { const d = (e.cx - cam.x) * sy_ + (e.cz - cam.z) * cy; if (d > bd) { bd = d; best = e.id; } }
      }
      return best;
    }
    const api = {
      canvas, mode,
      setLight(v) { lightMode = v; lightKey = v === 'auto' ? taiwanLight() : v; dirty = true; },
      setPaused(v) { paused = !!v; dirty = true; },
      setReduce(v) { reduce = !!v; if (reduce) { const q = car.q[car.q.length - 1]; if (q) { car.x = q[0]; car.z = q[1]; car.q = []; } } dirty = true; },
      select(id) { selected = id || null; if (id) carGo(id); applyGoal(); },
      highlight(ids) {
        hl = new Set(ids || []); hlRoutes = [];
        (ids || []).forEach(id => { const s = byId[id]; if (!s || id === PLAZA.id) return; const p = route('P', s.node).map(n => NODES[n].slice()); if (s.node !== 'P' && s.node !== 'C') p.push(s.stop.slice()); hlRoutes.push(p); });
        dirty = true;
      },
      zoom(d) { goal.zoom = clamp(goal.zoom + d, 1, 1.9); if (goal.zoom <= 1.01) userPan = { x: 0, z: 0 }; applyGoal(); },
      resetView() { goal.zoom = 1; userPan = { x: 0, z: 0 }; selected = null; applyGoal(); },
      refreshFocus() { applyGoal(); },
      labels() { return WORLD.objs.filter(o => o.label && o.lbAll).map(o => ({ n: o.label.name, r: o.lbAll })); },
      destroy() { alive = false; cancelAnimationFrame(raf); if (io) io.disconnect(); canvas.remove(); }
    };
    if (play) {
      const ptrs = new Map(); let down = null, moved = 0, pinch = 0;
      const pos = ev => { const r = canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
      canvas.addEventListener('pointerdown', ev => { canvas.setPointerCapture(ev.pointerId); ptrs.set(ev.pointerId, pos(ev)); down = pos(ev); moved = 0; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
      canvas.addEventListener('pointermove', ev => {
        const p = pos(ev);
        if (!ptrs.has(ev.pointerId)) { const id = hit(p[0], p[1]); if (id !== hover) { hover = id; canvas.style.cursor = id ? 'pointer' : 'default'; dirty = true; } return; }
        const prev = ptrs.get(ev.pointerId); ptrs.set(ev.pointerId, p);
        if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) api.zoom((d - pinch) / 260); pinch = d; moved = 99; return; }
        moved += Math.abs(p[0] - prev[0]) + Math.abs(p[1] - prev[1]);
        if (moved > 6 && goal.zoom > 1.05) {
          const rx = -(p[0] - prev[0]) / S, rz = -(p[1] - prev[1]) / (S * sinP);
          userPan.x = clamp(userPan.x + rx * cy + rz * sy_, -8, 8); userPan.z = clamp(userPan.z - rx * sy_ + rz * cy, -8, 8); applyGoal();
        }
      });
      const up = ev => {
        const wasClick = moved < 7 && ptrs.size <= 1 && down;
        ptrs.delete(ev.pointerId); if (ptrs.size < 2) pinch = 0;
        if (wasClick && ev.type === 'pointerup') { const p = pos(ev), id = hit(p[0], p[1]); if (id && opts.onSelect) opts.onSelect(id); }
        if (!ptrs.size) down = null;
      };
      canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
      canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; dirty = true; } });
      canvas.addEventListener('wheel', ev => { ev.preventDefault(); api.zoom(ev.deltaY < 0 ? .12 : -.12); }, { passive: false });
    }
    return api;
  }
  global.CityMap = { create, LIGHTS, taiwanLight };
})(window);
