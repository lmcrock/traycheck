/**
 * TrayCheck — contour detection, object counting and shape measurement.
 * Course mapping: Group B, Lab 05 (contours, counting, shape descriptors).
 *
 *   labelComponents  : connected-component labelling (8-connectivity) = object counting
 *   traceContour     : Moore-neighbour boundary tracing = outer contour of each object
 *   measureObject    : area, perimeter, bounding boxes, centroid, orientation,
 *                      elongation, circularity, convex-hull solidity, hole count
 */

/** Connected-component labelling with an explicit stack (no recursion). */
export function labelComponents(mask, w, h) {
  const labels = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const stats = [null];
  let next = 1;
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || labels[start]) continue;
    const s = { label: next, area: 0, minX: w, minY: h, maxX: 0, maxY: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0, start };
    let sp = 0;
    stack[sp++] = start;
    labels[start] = next;
    while (sp > 0) {
      const i = stack[--sp];
      const x = i % w, y = (i / w) | 0;
      s.area++; s.sx += x; s.sy += y; s.sxx += x * x; s.syy += y * y; s.sxy += x * y;
      if (x < s.minX) s.minX = x; if (x > s.maxX) s.maxX = x;
      if (y < s.minY) s.minY = y; if (y > s.maxY) s.maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (mask[j] && !labels[j]) { labels[j] = next; stack[sp++] = j; }
        }
      }
    }
    stats.push(s);
    next++;
  }
  return { labels, count: next - 1, stats };
}

// Moore neighbourhood, clockwise on screen (y grows downward), starting West.
const DX = [-1, -1, 0, 1, 1, 1, 0, -1];
const DY = [0, -1, -1, -1, 0, 1, 1, 1];
const DIR_OF = new Int8Array(9).fill(-1);
for (let d = 0; d < 8; d++) DIR_OF[(DX[d] + 1) * 3 + (DY[d] + 1)] = d;

/**
 * Moore-neighbour tracing of the outer boundary of component `label`.
 * `start` must be the first pixel of the component in raster order (its West
 * neighbour is guaranteed to be background). Returns a flat [x0,y0,x1,y1,...].
 */
export function traceContour(labels, w, h, label, start) {
  const sx = start % w, sy = (start / w) | 0;
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === label;
  const pts = [sx, sy];
  let cx = sx, cy = sy, back = 0; // backtrack direction: West
  let firstDir = -1;
  const maxSteps = 4 * w * h;
  for (let step = 0; step < maxSteps; step++) {
    let found = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      if (inside(cx + DX[d], cy + DY[d])) { found = d; break; }
    }
    if (found < 0) break; // isolated pixel
    if (cx === sx && cy === sy) {
      if (firstDir === -1) firstDir = found;
      else if (found === firstDir) break; // closed the loop
    }
    const prev = (found + 7) % 8; // last background neighbour checked
    const nx = cx + DX[found], ny = cy + DY[found];
    const qx = cx + DX[prev] - nx, qy = cy + DY[prev] - ny;
    back = DIR_OF[(qx + 1) * 3 + (qy + 1)];
    cx = nx; cy = ny;
    if (cx === sx && cy === sy) continue; // do not duplicate the start point
    pts.push(cx, cy);
  }
  return pts;
}

export function contourPerimeter(pts) {
  let p = 0;
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = pts[2 * j] - pts[2 * i], dy = pts[2 * j + 1] - pts[2 * i + 1];
    p += Math.sqrt(dx * dx + dy * dy);
  }
  return p;
}

/** Andrew's monotone-chain convex hull. Input/Output: arrays of [x, y]. */
export function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

export function polygonArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    a += poly[i][0] * poly[j][1] - poly[j][0] * poly[i][1];
  }
  return Math.abs(a) / 2;
}

/** Shape measurement for one labelled component. */
export function measureObject(stat, contour, holeCount) {
  const A = stat.area;
  const cx = stat.sx / A, cy = stat.sy / A;
  // Central second moments -> orientation and principal axis lengths
  const mu20 = stat.sxx / A - cx * cx;
  const mu02 = stat.syy / A - cy * cy;
  const mu11 = stat.sxy / A - cx * cy;
  const theta = 0.5 * Math.atan2(2 * mu11, mu20 - mu02);
  const common = Math.sqrt(4 * mu11 * mu11 + (mu20 - mu02) * (mu20 - mu02));
  const l1 = Math.max(0, (mu20 + mu02 + common) / 2);
  const l2 = Math.max(0, (mu20 + mu02 - common) / 2);

  const pts = [];
  for (let i = 0; i < contour.length; i += 2) pts.push([contour[i], contour[i + 1]]);
  const perimeter = contourPerimeter(contour);

  // Oriented (minimum-moment) bounding box: project contour on principal axes.
  const ux = Math.cos(theta), uy = Math.sin(theta);
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, y] of pts) {
    const u = (x - cx) * ux + (y - cy) * uy;
    const v = -(x - cx) * uy + (y - cy) * ux;
    if (u < minU) minU = u; if (u > maxU) maxU = u;
    if (v < minV) minV = v; if (v > maxV) maxV = v;
  }
  minU -= 0.5; maxU += 0.5; minV -= 0.5; maxV += 0.5;
  const corner = (u, v) => [cx + u * ux - v * uy, cy + u * uy + v * ux];
  const orientedBox = [corner(minU, minV), corner(maxU, minV), corner(maxU, maxV), corner(minU, maxV)];
  const length = maxU - minU, width = maxV - minV;

  const hull = convexHull(pts);
  // Hull through pixel centres underestimates pixel area by ~half the hull perimeter.
  let hullPerim = 0;
  for (let i = 0; i < hull.length; i++) {
    const j = (i + 1) % hull.length;
    hullPerim += Math.hypot(hull[j][0] - hull[i][0], hull[j][1] - hull[i][1]);
  }
  const hullArea = polygonArea(hull) + hullPerim / 2 + 1;
  const solidity = Math.min(1, A / hullArea);
  const circularity = perimeter > 0 ? Math.min(1, (4 * Math.PI * A) / (perimeter * perimeter)) : 0;
  const elongation = l2 > 1e-6 ? Math.sqrt(l1 / l2) : Infinity;

  return {
    area: A,
    centroid: [cx, cy],
    bbox: { x: stat.minX, y: stat.minY, w: stat.maxX - stat.minX + 1, h: stat.maxY - stat.minY + 1 },
    orientedBox,
    angleDeg: (theta * 180) / Math.PI,
    length,
    width,
    perimeter,
    circularity,
    solidity,
    elongation,
    holes: holeCount,
    contour,
    hull,
  };
}

/** Coarse, purely geometric description (NOT an instrument identification). */
export function describeShape(o) {
  if (o.holes >= 2) return 'Ringed (scissor/clamp-like)';
  if (o.holes === 1) return 'Ringed, single loop';
  if (o.elongation >= 6) return 'Long & slender (probe/forceps-like)';
  if (o.elongation >= 3) return 'Elongated (handle-like)';
  return 'Compact';
}
