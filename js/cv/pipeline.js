/**
 * TrayCheck — complete detection pipeline.
 *
 *   1. Background model + foreground channel ............ (Labs 01–02 support)
 *   2. Gaussian filtering ................................ Lab 08 (filtering)
 *   3. Otsu global OR adaptive mean thresholding ......... Labs 01–02
 *   4. Canny edge detection ............................. Lab 08 (edges)
 *   5. Edge-guided gap bridging + morphology + hole fill . Lab 08 / Lab 05
 *   6. Connected components, contour tracing, measurement  Lab 05
 *   7. Edge-support validation of every candidate ........ Lab 08 + Lab 05
 *
 * detectInstruments() accepts any {data, width, height} RGBA image (browser
 * ImageData or a plain object in Node) and returns counts, per-object
 * measurements and every intermediate stage for display.
 */
import {
  estimateBackground, foregroundChannel, gaussianBlur, otsuThreshold, borderStats,
  thresholdGlobal, thresholdAdaptive, canny, dilate, morphOpen, morphClose, fillHoles, maskOr,
} from './imageops.js';
import { labelComponents, traceContour, measureObject, describeShape } from './contours.js';

export const DEFAULT_OPTIONS = Object.freeze({
  sensitivity: 50,       // 0..100; higher finds fainter objects
  minAreaPct: 0.1,       // minimum object area, % of image area
  method: 'otsu',        // 'otsu' (global) | 'adaptive'
  channel: 'color',      // 'color' (RGB distance to drape) | 'gray'
  useEdges: true,        // Canny-guided gap bridging
  edgeValidation: true,  // reject candidates whose outline has little edge support
  minEdgeSupport: 0.2,
  overlapFactor: 2.5,    // flag objects larger than this x median area
});

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function detectInstruments(image, userOptions = {}) {
  const o = { ...DEFAULT_OPTIONS, ...userOptions };
  const { width: w, height: h, data } = image;
  const N = w * h;
  const t0 = now();
  const k = Math.min(2, Math.max(0.6, Math.max(w, h) / 640)); // scale factor for kernels
  const s = Math.min(100, Math.max(0, o.sensitivity));
  const factor = 1.4 - 0.008 * s;          // threshold multiplier: s=50 -> 1.0
  const cannyHigh = 0.55 - 0.004 * s;      // Canny high threshold fraction: s=50 -> 0.35

  // 1. Background colour from the image border -> foreground channel
  const bg = estimateBackground(data, w, h);
  const channel = foregroundChannel(data, w, h, bg, o.channel);

  // 2. Gaussian filtering (Lab 08)
  const sigma = Math.max(0.7, 1.0 * k);
  const blurred = gaussianBlur(channel, w, h, sigma);

  // 3. Thresholding (Labs 01–02)
  const otsuT = otsuThreshold(blurred);
  const border = borderStats(blurred, w, h);
  const noiseFloor = border.median + 4 * Math.max(1, border.sigma);
  const baseT = Math.max(otsuT, noiseFloor);
  let threshold, thresholdLabel;
  if (o.method === 'adaptive') {
    const d = baseT - border.median;
    const radius = Math.max(7, Math.round(Math.max(w, h) / 16));
    const C = 0.2 * d * factor;
    const floor = border.median + 0.35 * d * factor;
    threshold = thresholdAdaptive(blurred, w, h, radius, C, floor);
    thresholdLabel = `Adaptive mean (window ${2 * radius + 1}px, C=${C.toFixed(1)})`;
  } else {
    const T = baseT * factor;
    threshold = thresholdGlobal(blurred, T);
    thresholdLabel = `Otsu global T=${T.toFixed(1)} (Otsu ${otsuT}${baseT > otsuT ? ', raised to noise floor' : ''})`;
  }

  // 4. Canny edges (Lab 08)
  const { edges, high: cHigh, low: cLow } = canny(blurred, w, h, cannyHigh, 0.4);

  // 5. Fuse: keep only edge chains that touch thresholded foreground. They
  //    bridge breaks (glare bands, thin tips) so hole filling can close them.
  let mask = threshold;
  let edgePixelsAdded = 0;
  if (o.useEdges) {
    const nearFg = dilate(threshold, w, h, 1);
    const chains = labelComponents(edges, w, h);
    const keep = new Uint8Array(chains.count + 1);
    for (let i = 0; i < N; i++) if (edges[i] && nearFg[i]) keep[chains.labels[i]] = 1;
    mask = Uint8Array.from(threshold);
    for (let i = 0; i < N; i++) {
      if (edges[i] && keep[chains.labels[i]] && !mask[i]) { mask[i] = 1; edgePixelsAdded++; }
    }
  }
  const closeR = Math.max(1, Math.round(k));
  const closed = morphClose(mask, w, h, closeR);
  const { filled, holes } = fillHoles(closed, w, h);
  const finalMask = morphOpen(filled, w, h, 1);

  // 6. Contours, counting and measurement (Lab 05)
  const comps = labelComponents(finalMask, w, h);
  const minArea = Math.max(20, (o.minAreaPct / 100) * N);

  // Holes (finger rings etc.) per component, from the pre-fill mask
  const holeComps = labelComponents(holes, w, h);
  const minHole = Math.max(6, 0.00015 * N);
  const holeCount = new Int32Array(comps.count + 1);
  for (let hIdx = 1; hIdx <= holeComps.count; hIdx++) {
    const hs = holeComps.stats[hIdx];
    if (hs.area < minHole) continue;
    const owner = comps.labels[hs.start];
    if (owner > 0) holeCount[owner]++;
  }

  const edgeNear = dilate(edges, w, h, 1);
  const objects = [], rejected = [];
  for (let l = 1; l <= comps.count; l++) {
    const st = comps.stats[l];
    if (st.area < minArea) { rejected.push({ reason: 'small', area: st.area, bbox: [st.minX, st.minY, st.maxX, st.maxY] }); continue; }
    const contour = traceContour(comps.labels, w, h, l, st.start);
    let onEdge = 0;
    for (let i = 0; i < contour.length; i += 2) if (edgeNear[contour[i + 1] * w + contour[i]]) onEdge++;
    const edgeSupport = onEdge / (contour.length / 2);
    if (o.edgeValidation && edgeSupport < o.minEdgeSupport) {
      rejected.push({ reason: 'weak-edges', area: st.area, edgeSupport, bbox: [st.minX, st.minY, st.maxX, st.maxY] });
      continue;
    }
    const m = measureObject(st, contour, holeCount[l]);
    m.label = l;
    m.edgeSupport = edgeSupport;
    m.areaPct = (100 * st.area) / N;
    m.shape = describeShape(m);
    m.flags = [];
    if (st.minX === 0 || st.minY === 0 || st.maxX === w - 1 || st.maxY === h - 1) m.flags.push('touches-edge');
    objects.push(m);
  }

  // Review flags: unusually large blobs are often overlapping/touching instruments.
  if (objects.length >= 3) {
    const areas = objects.map((ob) => ob.area).sort((a, b) => a - b);
    const med = areas[areas.length >> 1];
    for (const ob of objects) if (ob.area > o.overlapFactor * med) ob.flags.push('large');
  }

  // Stable reading order: left-to-right, then top-to-bottom.
  objects.sort((a, b) => a.centroid[0] - b.centroid[0] || a.centroid[1] - b.centroid[1]);
  objects.forEach((ob, i) => { ob.id = i + 1; });

  return {
    count: objects.length,
    objects,
    rejected,
    width: w,
    height: h,
    stages: { channel, blurred, threshold, edges, mask: finalMask, labels: comps.labels },
    info: {
      background: bg.map((v) => Math.round(v)),
      otsu: otsuT,
      thresholdLabel,
      canny: { high: cHigh, low: cLow },
      edgePixelsAdded,
      minArea: Math.round(minArea),
      sigma,
      options: o,
      ms: now() - t0,
    },
  };
}
