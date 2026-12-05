/**
 * TrayCheck — low-level image operations.
 *
 * Pure JavaScript, no dependencies, so the exact same code runs in the browser
 * (index.html, evaluation.html) and in Node (tools/run-eval.mjs).
 *
 * Course mapping:
 *   - estimateBackground / foregroundChannel / otsuThreshold / adaptiveThreshold
 *       -> Group A, Labs 01–02 (global and adaptive thresholding)
 *   - gaussianBlur / sobel / canny / morphology
 *       -> Group A, Lab 08 (filtering and edge detection)
 *
 * Conventions: single-channel images are Float32Array or Uint8Array of length
 * w*h in row-major order. Binary masks are Uint8Array with values 0 or 1.
 */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function median(arr) {
  if (!arr.length) return 0;
  const a = Float32Array.from(arr).sort();
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : 0.5 * (a[m - 1] + a[m]);
}

/** Visit every pixel index in a border band of the given width. */
function forEachBorderPixel(w, h, band, fn) {
  for (let y = 0; y < h; y++) {
    if (y < band || y >= h - band) {
      for (let x = 0; x < w; x++) fn(y * w + x);
    } else {
      for (let x = 0; x < band; x++) fn(y * w + x);
      for (let x = w - band; x < w; x++) fn(y * w + x);
    }
  }
}

/**
 * Estimate the background colour from the image border (median per channel).
 * Assumes instruments mostly lie inside the frame on a contrasting drape.
 */
export function estimateBackground(rgba, w, h, bandFrac = 0.03) {
  const band = Math.max(2, Math.round(Math.min(w, h) * bandFrac));
  const r = [], g = [], b = [];
  forEachBorderPixel(w, h, band, (i) => {
    r.push(rgba[i * 4]); g.push(rgba[i * 4 + 1]); b.push(rgba[i * 4 + 2]);
  });
  return [median(r), median(g), median(b)];
}

export const luminance = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * Build a single "foreground-ness" channel in which instruments are bright and
 * the drape is dark, whatever the drape colour.
 *   mode 'color': Euclidean RGB distance from the background colour
 *   mode 'gray' : |grayscale - background grayscale|
 */
export function foregroundChannel(rgba, w, h, bg, mode = 'color') {
  const n = w * h;
  const out = new Float32Array(n);
  if (mode === 'gray') {
    const bgY = luminance(bg[0], bg[1], bg[2]);
    for (let i = 0; i < n; i++) {
      const y = luminance(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
      out[i] = Math.min(255, Math.abs(y - bgY));
    }
  } else {
    for (let i = 0; i < n; i++) {
      const dr = rgba[i * 4] - bg[0];
      const dg = rgba[i * 4 + 1] - bg[1];
      const db = rgba[i * 4 + 2] - bg[2];
      out[i] = Math.min(255, Math.sqrt(dr * dr + dg * dg + db * db));
    }
  }
  return out;
}

/** Plain grayscale (used only for display). */
export function grayscale(rgba, w, h) {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = luminance(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  return out;
}

/** Separable Gaussian low-pass filter (Lab 08: smoothing / noise suppression). */
export function gaussianBlur(src, w, h, sigma) {
  if (sigma <= 0.05) return Float32Array.from(src);
  const rad = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * rad + 1);
  let sum = 0;
  for (let i = -rad; i <= rad; i++) { k[i + rad] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += k[i + rad]; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let j = -rad; j <= rad; j++) acc += k[j + rad] * src[row + clamp(x + j, 0, w - 1)];
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let j = -rad; j <= rad; j++) acc += k[j + rad] * tmp[clamp(y + j, 0, h - 1) * w + x];
      out[y * w + x] = acc;
    }
  }
  return out;
}

/** Mean over a (2r+1)x(2r+1) window using an integral image. */
export function boxMean(src, w, h, r) {
  const W = w + 1;
  const ii = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += src[y * w + x];
      ii[(y + 1) * W + x + 1] = ii[y * W + x + 1] + rowSum;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const s = ii[y1 * W + x1] - ii[y0 * W + x1] - ii[y1 * W + x0] + ii[y0 * W + x0];
      out[y * w + x] = s / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

export function histogram256(src) {
  const hist = new Float64Array(256);
  for (let i = 0; i < src.length; i++) hist[clamp(Math.round(src[i]), 0, 255)]++;
  return hist;
}

/**
 * Otsu's method (Labs 01–02): choose the global threshold t that maximises the
 * between-class variance of the histogram. Pixels with value > t are foreground.
 */
export function otsuThreshold(src) {
  const hist = histogram256(src);
  const total = src.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];
  let wB = 0, sumB = 0, best = 0, bestT = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; bestT = t; }
  }
  return bestT;
}

/**
 * Robust statistics of channel values on the border band: the median level,
 * and a noise sigma estimated from horizontal neighbour differences
 * (MAD / sqrt 2). Differences cancel slow illumination gradients, so the
 * sigma reflects sensor noise rather than lighting variation.
 */
export function borderStats(src, w, h, bandFrac = 0.03) {
  const band = Math.max(2, Math.round(Math.min(w, h) * bandFrac));
  const vals = [], diffs = [];
  forEachBorderPixel(w, h, band, (i) => {
    vals.push(src[i]);
    if (i % w < w - 1) diffs.push(Math.abs(src[i + 1] - src[i]));
  });
  const med = median(vals);
  return { median: med, sigma: (1.4826 * median(diffs)) / Math.SQRT2 };
}

export function thresholdGlobal(src, t) {
  const out = new Uint8Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = src[i] > t ? 1 : 0;
  return out;
}

/**
 * Adaptive mean thresholding (Labs 01–02): a pixel is foreground when it
 * exceeds the mean of its neighbourhood by more than C, and is also above a
 * global noise floor so a flat drape does not turn into speckle.
 */
export function thresholdAdaptive(src, w, h, radius, C, floor) {
  const mean = boxMean(src, w, h, radius);
  const out = new Uint8Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = src[i] > mean[i] + C && src[i] > floor ? 1 : 0;
  return out;
}

/** Sobel gradients (Lab 08). */
export function sobel(src, w, h) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1) * w, y0 = y * w, yp = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1), xp = Math.min(w - 1, x + 1);
      const a = src[ym + xm], b = src[ym + x], c = src[ym + xp];
      const d = src[y0 + xm], f = src[y0 + xp];
      const g = src[yp + xm], hh = src[yp + x], k = src[yp + xp];
      const sx = (c + 2 * f + k) - (a + 2 * d + g);
      const sy = (g + 2 * hh + k) - (a + 2 * b + c);
      gx[y0 + x] = sx; gy[y0 + x] = sy; mag[y0 + x] = Math.sqrt(sx * sx + sy * sy);
    }
  }
  return { gx, gy, mag };
}

function percentile(arr, p) {
  let max = 0;
  for (let i = 0; i < arr.length; i++) if (arr[i] > max) max = arr[i];
  if (max === 0) return 0;
  const bins = 2048, hist = new Uint32Array(bins);
  for (let i = 0; i < arr.length; i++) hist[Math.min(bins - 1, Math.floor((arr[i] / max) * (bins - 1)))]++;
  const target = p * arr.length;
  let acc = 0;
  for (let b = 0; b < bins; b++) { acc += hist[b]; if (acc >= target) return (b / (bins - 1)) * max; }
  return max;
}

/**
 * Canny edge detector (Lab 08): Sobel gradient -> non-maximum suppression ->
 * double threshold with hysteresis. Thresholds are relative to the 98th
 * percentile of gradient magnitude so they adapt to image contrast.
 */
export function canny(src, w, h, highFrac = 0.35, lowRatio = 0.4) {
  const { gx, gy, mag } = sobel(src, w, h);
  const ref = percentile(mag, 0.98);
  const high = Math.max(8, ref * highFrac);
  const low = high * lowRatio;
  const nms = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, m = mag[i];
      if (m < low) continue;
      const ax = Math.abs(gx[i]), ay = Math.abs(gy[i]);
      let n1, n2;
      if (ay <= ax * 0.4142) { n1 = mag[i - 1]; n2 = mag[i + 1]; }
      else if (ay >= ax * 2.4142) { n1 = mag[i - w]; n2 = mag[i + w]; }
      else if (gx[i] * gy[i] > 0) { n1 = mag[i - w - 1]; n2 = mag[i + w + 1]; }
      else { n1 = mag[i - w + 1]; n2 = mag[i + w - 1]; }
      if (m > n1 && m >= n2) nms[i] = m;
    }
  }
  const edges = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  for (let i = 0; i < w * h; i++) if (nms[i] >= high) { edges[i] = 1; stack[sp++] = i; }
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        const j = yy * w + xx;
        if (!edges[j] && nms[j] >= low) { edges[j] = 1; stack[sp++] = j; }
      }
    }
  }
  return { edges, mag, high, low };
}

/* ---------- Binary morphology (square structuring element, radius r) ---------- */

function dilate1D(src, w, h, r, horizontal) {
  const out = new Uint8Array(w * h);
  const len = horizontal ? w : h, lines = horizontal ? h : w;
  for (let l = 0; l < lines; l++) {
    const idx = (k) => (horizontal ? l * w + k : k * w + l);
    let count = 0;
    for (let k = 0; k <= Math.min(r, len - 1); k++) count += src[idx(k)];
    for (let k = 0; k < len; k++) {
      out[idx(k)] = count > 0 ? 1 : 0;
      const add = k + r + 1, rem = k - r;
      if (add < len) count += src[idx(add)];
      if (rem >= 0) count -= src[idx(rem)];
    }
  }
  return out;
}

export function dilate(mask, w, h, r) {
  if (r <= 0) return Uint8Array.from(mask);
  return dilate1D(dilate1D(mask, w, h, r, true), w, h, r, false);
}

export function erode(mask, w, h, r) {
  if (r <= 0) return Uint8Array.from(mask);
  const inv = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) inv[i] = 1 - mask[i];
  const d = dilate(inv, w, h, r);
  for (let i = 0; i < d.length; i++) d[i] = 1 - d[i];
  return d;
}

export const morphOpen = (m, w, h, r) => dilate(erode(m, w, h, r), w, h, r);
export const morphClose = (m, w, h, r) => erode(dilate(m, w, h, r), w, h, r);

/**
 * Fill enclosed background regions (e.g. scissor finger rings).
 * Returns the filled mask and a mask of the holes that were filled.
 */
export function fillHoles(mask, w, h) {
  const reach = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const push = (i) => { if (!mask[i] && !reach[i]) { reach[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  const filled = new Uint8Array(w * h), holes = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (mask[i]) filled[i] = 1;
    else if (!reach[i]) { filled[i] = 1; holes[i] = 1; }
  }
  return { filled, holes };
}

export function maskOr(a, b) {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] | b[i];
  return out;
}
