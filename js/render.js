/**
 * TrayCheck — browser drawing helpers (canvas). No image ever leaves the page.
 */

export const COLORS = {
  teal: '#14B8A6',
  tealFill: 'rgba(20, 184, 166, 0.26)',
  amber: '#F59E0B',
  amberFill: 'rgba(245, 158, 11, 0.30)',
  navy: '#0A1F3C',
  white: '#FFFFFF',
};

/** Draw any image source onto a new canvas, downscaled so its long side <= maxDim. */
export function sourceToCanvas(source, maxDim = 1000) {
  const sw = source.naturalWidth || source.videoWidth || source.width;
  const sh = source.naturalHeight || source.videoHeight || source.height;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

export function imageDataToCanvas(img, canvas = document.createElement('canvas')) {
  canvas.width = img.width;
  canvas.height = img.height;
  const id = img instanceof ImageData ? img : new ImageData(img.data, img.width, img.height);
  canvas.getContext('2d').putImageData(id, 0, 0);
  return canvas;
}

function tracePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0] + 0.5, pts[1] + 0.5);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] + 0.5, pts[i + 1] + 0.5);
  ctx.closePath();
}

/**
 * Draw the original image with numbered contours and oriented bounding boxes.
 * opts: { contours: true, boxes: true, labels: true, dim: 0.0 }
 */
export function drawAnnotated(canvas, srcCanvas, result, opts = {}) {
  const { contours = true, boxes = true, labels = true } = opts;
  canvas.width = srcCanvas.width;
  canvas.height = srcCanvas.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(srcCanvas, 0, 0);
  const W = canvas.width;
  const lw = Math.max(1.5, W / 420);
  ctx.lineJoin = 'round';

  for (const ob of result.objects) {
    const warn = ob.flags.includes('large');
    if (contours && ob.contour.length >= 4) {
      tracePath(ctx, ob.contour);
      ctx.fillStyle = warn ? COLORS.amberFill : COLORS.tealFill;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = warn ? COLORS.amber : COLORS.teal;
      ctx.stroke();
    }
    if (boxes) {
      const b = ob.orientedBox;
      ctx.beginPath();
      ctx.moveTo(b[0][0], b[0][1]);
      for (let i = 1; i < 4; i++) ctx.lineTo(b[i][0], b[i][1]);
      ctx.closePath();
      ctx.setLineDash([lw * 3, lw * 2]);
      ctx.lineWidth = Math.max(1, lw * 0.7);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  if (labels) {
    const r = Math.max(9, W / 75);
    ctx.font = `700 ${Math.round(r * 1.05)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ob of result.objects) {
      const warn = ob.flags.includes('large');
      // Put the badge just above the object's top-most contour point so it never hides the instrument.
      const [x, y] = labelAnchor(ob, r, canvas.width, canvas.height);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.navy;
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, r / 5);
      ctx.strokeStyle = warn ? COLORS.amber : COLORS.teal;
      ctx.stroke();
      ctx.fillStyle = COLORS.white;
      ctx.fillText(String(ob.id), x, y + 0.5);
    }
  }
  return canvas;
}

function labelAnchor(ob, r, W, H) {
  // top-most contour point
  let bx = ob.contour[0], by = ob.contour[1];
  for (let i = 2; i < ob.contour.length; i += 2) if (ob.contour[i + 1] < by) { by = ob.contour[i + 1]; bx = ob.contour[i]; }
  let x = bx, y = by - r - 3;
  if (y - r < 0) { // no room above: use the bottom-most point instead
    let ty = -1, tx = bx;
    for (let i = 0; i < ob.contour.length; i += 2) if (ob.contour[i + 1] > ty) { ty = ob.contour[i + 1]; tx = ob.contour[i]; }
    x = tx; y = ty + r + 3;
    if (y + r > H) { x = ob.centroid[0]; y = ob.centroid[1]; }
  }
  x = Math.min(W - r - 1, Math.max(r + 1, x));
  return [x, y];
}

/** Render a pipeline stage as an image. kind: 'float' | 'mask' | 'edges' | 'components' */
export function drawStage(canvas, result, kind) {
  const { width: w, height: h, stages } = result;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  if (kind === 'float') {
    const src = stages.blurred;
    let max = 1;
    for (let i = 0; i < src.length; i++) if (src[i] > max) max = src[i];
    for (let i = 0; i < src.length; i++) {
      const v = (src[i] / max) * 255;
      d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
    }
  } else if (kind === 'mask' || kind === 'edges') {
    const src = kind === 'mask' ? stages.threshold : stages.edges;
    for (let i = 0; i < src.length; i++) {
      const v = src[i] ? 255 : 0;
      d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
    }
  } else {
    // components: accepted objects in a teal/navy palette, rejected regions in grey
    const accepted = new Map(result.objects.map((o) => [o.label, o]));
    const lab = stages.labels;
    for (let i = 0; i < lab.length; i++) {
      const l = lab[i];
      let r = 10, g = 22, b = 40;
      if (l > 0) {
        const ob = accepted.get(l);
        if (ob) {
          const hue = (ob.id * 47) % 360;
          [r, g, b] = hslToRgb(hue, 0.65, 0.6);
        } else { r = g = b = 90; }
      }
      d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (kind === 'components') {
    ctx.lineWidth = Math.max(1, w / 500);
    ctx.strokeStyle = '#ffffff';
    for (const ob of result.objects) { tracePath(ctx, ob.contour); ctx.stroke(); }
  }
  return canvas;
}

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}
