/**
 * TrayCheck — reproducible synthetic test-image generator.
 *
 * Instrument-like shapes (scalpel, scissors, hemostat, needle holder, thumb
 * forceps, retractor, probe) are built from signed-distance-field primitives
 * and rendered with anti-aliasing, metallic shading, soft shadows, drape
 * texture, illumination gradients and Gaussian noise. Everything is driven by
 * a seeded PRNG, so every image (and therefore every evaluation number) is
 * bit-for-bit reproducible in any modern browser and in Node.
 *
 * The ground-truth count of each scene is the number of instruments rendered.
 */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng) {
  const u = Math.max(1e-12, rng()), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/* ------------------------------ SDF primitives ----------------------------- */

function sdCapsule(px, py, ax, ay, bx, by, r) {
  const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
  const bb = bax * bax + bay * bay;
  const t = bb > 0 ? Math.min(1, Math.max(0, (pax * bax + pay * bay) / bb)) : 0;
  const dx = pax - bax * t, dy = pay - bay * t;
  return Math.sqrt(dx * dx + dy * dy) - r;
}

function sdRing(px, py, cx, cy, R, hw) {
  return Math.abs(Math.hypot(px - cx, py - cy) - R) - hw;
}

function sdPolygon(px, py, v) {
  const n = v.length;
  let d = (px - v[0][0]) ** 2 + (py - v[0][1]) ** 2;
  let s = 1;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const ex = v[j][0] - v[i][0], ey = v[j][1] - v[i][1];
    const wx = px - v[i][0], wy = py - v[i][1];
    const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    const bx = wx - ex * t, by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = py >= v[i][1], c2 = py < v[j][1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

function evalPrim(p, x, y) {
  switch (p.t) {
    case 'cap': return sdCapsule(x, y, p.a[0], p.a[1], p.b[0], p.b[1], p.r);
    case 'ring': return sdRing(x, y, p.c[0], p.c[1], p.R, p.w);
    default: return sdPolygon(x, y, p.v);
  }
}

/* ------------------------- instrument shape library ------------------------ */
// Local frame: instrument axis along +x, centred at origin, total length ~L.

const cap = (ax, ay, bx, by, r) => ({ t: 'cap', a: [ax, ay], b: [bx, by], r });
const ring = (cx, cy, R, w) => ({ t: 'ring', c: [cx, cy], R, w });
const poly = (v) => ({ t: 'poly', v });

function ringedHandles(L, xr, yr, R, w, shankR, pivotX) {
  return [
    ring(xr * L, -yr * L, R * L, w * L), ring(xr * L, yr * L, R * L, w * L),
    cap((xr + R * 0.8) * L, -(yr - R * 0.45) * L, pivotX * L, 0, shankR * L),
    cap((xr + R * 0.8) * L, (yr - R * 0.45) * L, pivotX * L, 0, shankR * L),
  ];
}

export const INSTRUMENTS = {
  scalpel: (L) => ({
    prims: [cap(-0.5 * L, 0, 0.22 * L, 0, 0.032 * L),
      poly([[0.2 * L, -0.028 * L], [0.36 * L, -0.042 * L], [0.5 * L, 0.004 * L], [0.42 * L, 0.03 * L], [0.2 * L, 0.028 * L]])],
    col: [cap(-0.5 * L, 0, 0.5 * L, 0, 0.05 * L)],
  }),
  scissors: (L) => ({
    prims: [...ringedHandles(L, -0.36, 0.085, 0.07, 0.016, 0.02, 0),
      cap(0, 0, 0, 0, 0.032 * L),
      poly([[0, -0.03 * L], [0.5 * L, -0.006 * L], [0.5 * L, 0.008 * L], [0, 0.03 * L]])],
    col: [cap(-0.36 * L, -0.085 * L, -0.36 * L, -0.085 * L, 0.09 * L), cap(-0.36 * L, 0.085 * L, -0.36 * L, 0.085 * L, 0.09 * L),
      cap(-0.3 * L, 0, 0.5 * L, 0, 0.045 * L)],
  }),
  hemostat: (L) => ({
    prims: [...ringedHandles(L, -0.38, 0.075, 0.06, 0.015, 0.017, -0.02),
      cap(-0.27 * L, -0.032 * L, -0.27 * L, 0.032 * L, 0.009 * L),
      cap(-0.02 * L, 0, -0.02 * L, 0, 0.026 * L),
      cap(-0.02 * L, 0, 0.42 * L, 0, 0.015 * L),
      cap(0.42 * L, 0, 0.5 * L, 0.035 * L, 0.012 * L)],
    col: [cap(-0.38 * L, -0.075 * L, -0.38 * L, -0.075 * L, 0.08 * L), cap(-0.38 * L, 0.075 * L, -0.38 * L, 0.075 * L, 0.08 * L),
      cap(-0.3 * L, 0, 0.5 * L, 0.02 * L, 0.05 * L)],
  }),
  needleHolder: (L) => ({
    prims: [...ringedHandles(L, -0.38, 0.075, 0.06, 0.016, 0.02, 0.05),
      cap(0.05 * L, 0, 0.05 * L, 0, 0.03 * L),
      poly([[0.05 * L, -0.028 * L], [0.5 * L, -0.014 * L], [0.5 * L, 0.014 * L], [0.05 * L, 0.028 * L]])],
    col: [cap(-0.38 * L, -0.075 * L, -0.38 * L, -0.075 * L, 0.08 * L), cap(-0.38 * L, 0.075 * L, -0.38 * L, 0.075 * L, 0.08 * L),
      cap(-0.3 * L, 0, 0.5 * L, 0, 0.045 * L)],
  }),
  forceps: (L) => ({
    prims: [cap(-0.42 * L, 0, 0.5 * L, -0.042 * L, 0.017 * L), cap(-0.42 * L, 0, 0.5 * L, 0.042 * L, 0.017 * L),
      cap(-0.5 * L, 0, -0.36 * L, 0, 0.026 * L)],
    col: [cap(-0.5 * L, 0, 0.5 * L, 0, 0.065 * L)],
  }),
  retractor: (L) => ({
    prims: [cap(-0.5 * L, 0, 0.3 * L, 0, 0.036 * L), cap(0.3 * L, 0, 0.4 * L, 0.13 * L, 0.05 * L),
      cap(-0.5 * L, 0, -0.56 * L, -0.09 * L, 0.035 * L)],
    col: [cap(-0.5 * L, 0, 0.3 * L, 0, 0.05 * L), cap(0.3 * L, 0, 0.4 * L, 0.13 * L, 0.065 * L),
      cap(-0.5 * L, 0, -0.56 * L, -0.09 * L, 0.05 * L)],
  }),
  probe: (L) => ({
    prims: [cap(-0.5 * L, 0, 0.46 * L, 0, 0.014 * L), cap(0.47 * L, 0, 0.47 * L, 0, 0.024 * L),
      cap(-0.5 * L, 0, -0.18 * L, 0, 0.024 * L)],
    col: [cap(-0.5 * L, 0, 0.5 * L, 0, 0.035 * L)],
  }),
};

export const KIND_NAMES = Object.keys(INSTRUMENTS);

/* ------------------------------- placement -------------------------------- */

function toWorld(inst, x, y) {
  const c = Math.cos(inst.angle), s = Math.sin(inst.angle);
  return [inst.x + x * c - y * s, inst.y + x * s + y * c];
}

function worldCapsules(inst) {
  const shape = INSTRUMENTS[inst.kind](inst.L);
  return shape.col.map((p) => ({ a: toWorld(inst, p.a[0], p.a[1]), b: toWorld(inst, p.b[0], p.b[1]), r: p.r }));
}

function segSegDist(p1, q1, p2, q2) {
  // Closest distance between segments p1q1 and p2q2 (Ericson, RTCD 5.1.9)
  const d1 = [q1[0] - p1[0], q1[1] - p1[1]], d2 = [q2[0] - p2[0], q2[1] - p2[1]], r = [p1[0] - p2[0], p1[1] - p2[1]];
  const a = d1[0] * d1[0] + d1[1] * d1[1], e = d2[0] * d2[0] + d2[1] * d2[1], f = d2[0] * r[0] + d2[1] * r[1];
  let s, t;
  const cl = (v) => Math.min(1, Math.max(0, v));
  if (a <= 1e-9 && e <= 1e-9) return Math.hypot(r[0], r[1]);
  if (a <= 1e-9) { s = 0; t = cl(f / e); }
  else {
    const c = d1[0] * r[0] + d1[1] * r[1];
    if (e <= 1e-9) { t = 0; s = cl(-c / a); }
    else {
      const b = d1[0] * d2[0] + d1[1] * d2[1], den = a * e - b * b;
      s = den !== 0 ? cl((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = cl(-c / a); } else if (t > 1) { t = 1; s = cl((b - c) / a); }
    }
  }
  const dx = p1[0] + d1[0] * s - (p2[0] + d2[0] * t), dy = p1[1] + d1[1] * s - (p2[1] + d2[1] * t);
  return Math.hypot(dx, dy);
}

function fits(inst, placed, W, H, margin, gap) {
  const caps = worldCapsules(inst);
  for (const c of caps) {
    for (const p of [c.a, c.b]) {
      if (p[0] - c.r < margin || p[1] - c.r < margin || p[0] + c.r > W - margin || p[1] + c.r > H - margin) return false;
    }
  }
  for (const other of placed) {
    for (const c of caps) for (const d of other._caps) {
      if (segSegDist(c.a, c.b, d.a, d.b) < c.r + d.r + gap) return false;
    }
  }
  inst._caps = caps;
  return true;
}

function placeRandom(spec, rng) {
  const { width: W, height: H } = spec;
  const kinds = spec.kinds || KIND_NAMES;
  const [Lmin, Lmax] = spec.lengthRange || [0.36 * Math.min(W, H), 0.5 * Math.min(W, H)];
  let scale = 1;
  for (let round = 0; round < 12; round++) {
    const placed = [];
    let ok = true;
    for (let k = 0; k < spec.count && ok; k++) {
      const kind = kinds[Math.floor(rng() * kinds.length)];
      const L = (Lmin + (Lmax - Lmin) * rng()) * scale;
      let done = false;
      for (let attempt = 0; attempt < 3000; attempt++) {
        let angle;
        if (spec.layout === 'rows') angle = (spec.baseAngle ?? Math.PI / 2) + (rng() - 0.5) * 0.3 + (rng() < 0.5 ? Math.PI : 0);
        else angle = rng() * Math.PI * 2;
        const inst = { kind, L, angle, x: rng() * W, y: rng() * H };
        if (fits(inst, placed, W, H, spec.margin ?? 8, spec.gap ?? 10)) { placed.push(inst); done = true; break; }
      }
      if (!done) ok = false;
    }
    if (ok) return placed;
    scale *= 0.9;
  }
  throw new Error(`Could not place ${spec.count} instruments for ${spec.id}`);
}

/* -------------------------------- rendering -------------------------------- */

export const DRAPES = {
  blue: [38, 88, 150],
  green: [48, 112, 92],
  teal: [26, 108, 122],
  navy: [28, 46, 88],
  darkgray: [58, 61, 66],
  white: [234, 236, 238],
  lightgray: [178, 180, 182],
};

/**
 * Render a scene description to RGBA.
 * spec: { id, seed, width, height, background, count | instruments, layout,
 *         noise, gradient, shadow, metal:[lo,hi], weave, glare }
 */
export function generateScene(spec) {
  const rng = mulberry32(spec.seed);
  const W = spec.width, H = spec.height;
  const instruments = spec.instruments
    ? spec.instruments.map((i) => ({ ...i, angle: (i.angleDeg ?? 0) * Math.PI / 180 }))
    : placeRandom(spec, rng);

  const [mLo, mHi] = spec.metal || [168, 212];
  const shapes = instruments.map((inst) => {
    const shape = INSTRUMENTS[inst.kind](inst.L);
    const c = Math.cos(inst.angle), s = Math.sin(inst.angle);
    const caps = worldCapsules(inst);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const cp of caps) for (const p of [cp.a, cp.b]) {
      x0 = Math.min(x0, p[0] - cp.r); y0 = Math.min(y0, p[1] - cp.r);
      x1 = Math.max(x1, p[0] + cp.r); y1 = Math.max(y1, p[1] + cp.r);
    }
    const tone = mLo + (mHi - mLo) * rng();
    return { inst, prims: shape.prims, c, s, box: [x0 - 3, y0 - 3, x1 + 3, y1 + 3], tone };
  });

  const N = W * H;
  const dObj = new Float32Array(N).fill(1e9);
  const who = new Int16Array(N).fill(-1);
  const dSh = new Float32Array(N).fill(1e9);
  const sh = spec.shadow ?? 0.35;
  const shOff = [3 * (W / 480), 4 * (W / 480)];
  const shSoft = 3.5 * (W / 480);

  const sdfAt = (sp, x, y) => {
    const lx = (x - sp.inst.x) * sp.c + (y - sp.inst.y) * sp.s;
    const ly = -(x - sp.inst.x) * sp.s + (y - sp.inst.y) * sp.c;
    let d = 1e9;
    for (const p of sp.prims) { const v = evalPrim(p, lx, ly); if (v < d) d = v; }
    return d;
  };

  shapes.forEach((sp, idx) => {
    const [bx0, by0, bx1, by1] = sp.box;
    const xa = Math.max(0, Math.floor(bx0)), xb = Math.min(W - 1, Math.ceil(bx1));
    const ya = Math.max(0, Math.floor(by0)), yb = Math.min(H - 1, Math.ceil(by1));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const d = sdfAt(sp, x + 0.5, y + 0.5);
      const i = y * W + x;
      if (d < dObj[i]) { dObj[i] = d; who[i] = idx; }
    }
    if (sh > 0) {
      const pad = shSoft * 2;
      const sxa = Math.max(0, Math.floor(bx0 + shOff[0] - pad)), sxb = Math.min(W - 1, Math.ceil(bx1 + shOff[0] + pad));
      const sya = Math.max(0, Math.floor(by0 + shOff[1] - pad)), syb = Math.min(H - 1, Math.ceil(by1 + shOff[1] + pad));
      for (let y = sya; y <= syb; y++) for (let x = sxa; x <= sxb; x++) {
        const d = sdfAt(sp, x + 0.5 - shOff[0], y + 0.5 - shOff[1]);
        const i = y * W + x;
        if (d < dSh[i]) dSh[i] = d;
      }
    }
  });

  const bg = spec.background ? DRAPES[spec.background] || spec.background : DRAPES.blue;
  const grad = spec.gradient || 0; // illumination variation, e.g. 0.3 = ±30 %
  const gAng = spec.gradientAngle ?? 0.6;
  const noise = spec.noise ?? 5;
  const weave = spec.weave ?? 4;
  const phase = [rng() * 6.28, rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const glare = spec.glare;
  const out = new Uint8ClampedArray(N * 4);
  const wv = 0.9; // weave frequency (radians per px)

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const u = x / W - 0.5, v = y / H - 0.5;
      const illum = 1 + grad * 2 * (u * Math.cos(gAng) + v * Math.sin(gAng));
      // drape: base colour + weave + low-frequency mottling
      const tex = weave * 0.5 * (Math.sin(x * wv + phase[0]) + Math.sin(y * wv + phase[1]))
        + 5 * Math.sin(u * 7 + phase[2]) * Math.sin(v * 6 + phase[3]);
      let r = bg[0] + tex, g = bg[1] + tex, b = bg[2] + tex;
      if (sh > 0 && dSh[i] < shSoft * 2) {
        const a = Math.min(1, Math.max(0, 0.5 - dSh[i] / (2 * shSoft))) * sh;
        r *= 1 - a; g *= 1 - a; b *= 1 - a;
      }
      const d = dObj[i];
      if (d < 1) {
        const a = Math.min(1, Math.max(0, 0.5 - d));
        const sp = shapes[who[i]];
        const depth = Math.min(1, Math.max(0, -d / 3));
        const lx = (x - sp.inst.x) * sp.c + (y - sp.inst.y) * sp.s;
        const sheen = 0.08 * Math.sin(lx * 0.05 + sp.tone);
        const m = sp.tone * (0.8 + 0.22 * depth + sheen);
        r = r * (1 - a) + (m - 2) * a; g = g * (1 - a) + m * a; b = b * (1 - a) + (m + 5) * a;
      }
      r *= illum; g *= illum; b *= illum;
      if (glare) {
        const dd = ((x - glare.x * W) ** 2 + (y - glare.y * H) ** 2) / (2 * (glare.r * W) ** 2);
        const f = glare.amount * Math.exp(-dd);
        r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f;
      }
      if (noise > 0) { r += noise * gaussian(rng); g += noise * gaussian(rng); b += noise * gaussian(rng); }
      out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = 255;
    }
  }
  return { width: W, height: H, data: out, expected: instruments.length, instruments };
}

/* ------------------------------ test suites ------------------------------- */

const S = { width: 480, height: 360 };

/**
 * Main benchmark: 24 scenes inside the intended operating conditions
 * (instruments separated from one another on a contrasting drape), with
 * graded difficulty: noise, illumination gradients, shadows, crowding,
 * small/thin objects and several drape colours.
 */
export const BENCHMARK = [
  { id: 'B01', name: 'Single scalpel, blue drape', count: 1, kinds: ['scalpel'], seed: 101 },
  { id: 'B02', name: 'Two instruments', count: 2, seed: 102 },
  { id: 'B03', name: 'Three, random orientation', count: 3, seed: 103 },
  { id: 'B04', name: 'Four, tray rows', count: 4, layout: 'rows', seed: 104 },
  { id: 'B05', name: 'Five, green drape', count: 5, background: 'green', seed: 105 },
  { id: 'B06', name: 'Six, teal drape, rows', count: 6, background: 'teal', layout: 'rows', seed: 106 },
  { id: 'B07', name: 'Seven, navy drape', count: 7, background: 'navy', seed: 107 },
  { id: 'B08', name: 'Eight, tray rows', count: 8, layout: 'rows', seed: 108 },
  { id: 'B09', name: 'Nine, random', count: 9, seed: 109 },
  { id: 'B10', name: 'Ten, green rows', count: 10, background: 'green', layout: 'rows', seed: 110 },
  { id: 'B11', name: 'Twelve, crowded rows', count: 12, layout: 'rows', gap: 7, seed: 111 },
  { id: 'B12', name: 'Five, dark grey mat', count: 5, background: 'darkgray', seed: 112 },
  { id: 'B13', name: 'Six, white towel, matte steel', count: 6, background: 'white', metal: [120, 160], seed: 113 },
  { id: 'B14', name: 'Four, heavy sensor noise (σ=18)', count: 4, noise: 18, seed: 114 },
  { id: 'B15', name: 'Seven, strong lighting gradient (±35%)', count: 7, gradient: 0.35, seed: 115 },
  { id: 'B16', name: 'Eight, strong shadows', count: 8, shadow: 0.6, layout: 'rows', seed: 116 },
  { id: 'B17', name: 'Five, small instruments', count: 5, lengthRange: [60, 85], seed: 117 },
  { id: 'B18', name: 'Three, large instruments', count: 3, lengthRange: [230, 280], layout: 'rows', baseAngle: 0, seed: 118 },
  { id: 'B19', name: 'Six ringed instruments', count: 6, kinds: ['scissors', 'hemostat', 'needleHolder'], seed: 119 },
  { id: 'B20', name: 'Eight thin forceps & probes', count: 8, kinds: ['forceps', 'probe'], layout: 'rows', seed: 120 },
  { id: 'B21', name: 'Ten mixed, noise + gradient', count: 10, noise: 10, gradient: 0.2, seed: 121 },
  { id: 'B22', name: 'Six, white towel + gradient', count: 6, background: 'white', metal: [120, 160], gradient: 0.2, seed: 122 },
  { id: 'B23', name: 'Nine, tight 4px spacing', count: 9, gap: 4, layout: 'rows', seed: 123 },
  { id: 'B24', name: 'Eleven, crowded random', count: 11, gap: 6, seed: 124 },
].map((s) => ({ ...S, ...s }));

/**
 * Stress / failure cases deliberately OUTSIDE the operating conditions.
 * Explicit placements so the failure mechanism is controlled.
 */
export const STRESS = [
  {
    id: 'F1', name: 'Overlapping (crossed) instruments', seed: 201, ...S,
    instruments: [
      { kind: 'hemostat', L: 170, x: 150, y: 150, angleDeg: 20 },
      { kind: 'forceps', L: 170, x: 160, y: 160, angleDeg: 115 },
      { kind: 'scissors', L: 160, x: 340, y: 210, angleDeg: -30 },
      { kind: 'scalpel', L: 150, x: 330, y: 200, angleDeg: 60 },
      { kind: 'probe', L: 160, x: 250, y: 320, angleDeg: 2 },
    ],
    mechanism: 'overlap',
  },
  {
    id: 'F2', name: 'Instruments touching side-by-side', seed: 202, ...S,
    instruments: [
      { kind: 'probe', L: 220, x: 150, y: 180, angleDeg: 90 },
      { kind: 'forceps', L: 220, x: 163, y: 180, angleDeg: 90 },
      { kind: 'scalpel', L: 210, x: 186, y: 180, angleDeg: 90 },
      { kind: 'retractor', L: 200, x: 320, y: 175, angleDeg: 90 },
      { kind: 'probe', L: 200, x: 341, y: 180, angleDeg: 90 },
    ],
    mechanism: 'touching',
  },
  {
    id: 'F3', name: 'Poor contrast: steel on grey towel', seed: 203, ...S,
    background: 'lightgray', metal: [176, 196], noise: 9, shadow: 0.15,
    instruments: [
      { kind: 'scissors', L: 170, x: 120, y: 120, angleDeg: 80 },
      { kind: 'forceps', L: 180, x: 240, y: 180, angleDeg: 95 },
      { kind: 'probe', L: 180, x: 330, y: 180, angleDeg: 85 },
      { kind: 'hemostat', L: 170, x: 410, y: 190, angleDeg: 100 },
      { kind: 'scalpel', L: 150, x: 130, y: 290, angleDeg: 10 },
    ],
    mechanism: 'contrast',
  },
  {
    id: 'F4', name: 'Specular glare hot-spot on drape', seed: 204, ...S,
    glare: { x: 0.62, y: 0.42, r: 0.08, amount: 0.85 },
    instruments: [
      { kind: 'scalpel', L: 150, x: 90, y: 180, angleDeg: 90 },
      { kind: 'forceps', L: 170, x: 170, y: 180, angleDeg: 85 },
      { kind: 'hemostat', L: 170, x: 410, y: 190, angleDeg: 95 },
    ],
    mechanism: 'glare',
  },
].map((s) => ({ ...s }));

/** Larger, more detailed scenes used as the app's demo images. */
export const SAMPLES = [
  { id: 'sample-tray', name: 'Basic tray on blue drape', width: 1200, height: 900, count: 10, layout: 'rows', gap: 22, seed: 9001, noise: 4, gradient: 0.12, shadow: 0.4, weave: 5,
    lengthRange: [330, 430] },
  { id: 'sample-scattered', name: 'Scattered on green drape', width: 1200, height: 900, count: 7, background: 'green', gap: 26, seed: 9002, noise: 5, gradient: 0.15, shadow: 0.45, weave: 5,
    lengthRange: [300, 400] },
  { id: 'sample-overlap', name: 'Challenge: two crossed instruments', width: 1200, height: 900, seed: 9003, noise: 4, gradient: 0.1, shadow: 0.4, weave: 5,
    instruments: [
      { kind: 'scissors', L: 400, x: 260, y: 300, angleDeg: 70 },
      { kind: 'hemostat', L: 420, x: 520, y: 470, angleDeg: 100 },
      { kind: 'forceps', L: 420, x: 540, y: 470, angleDeg: 35 },
      { kind: 'scalpel', L: 360, x: 850, y: 280, angleDeg: 80 },
      { kind: 'retractor', L: 380, x: 960, y: 560, angleDeg: 100 },
      { kind: 'probe', L: 400, x: 330, y: 780, angleDeg: 5 },
    ] },
];

/**
 * Held-out set: the same 24 scenario recipes with NEW seeds (seed + 5000),
 * so instrument types, positions, angles and noise all differ. Added after the
 * pipeline parameters were frozen; never used to tune the algorithm.
 */
export const HOLDOUT = BENCHMARK.map((s) => ({ ...s, id: s.id.replace('B', 'H'), seed: s.seed + 5000 }));
