/**
 * TrayCheck — live evaluation page controller (evaluation.html).
 * Generates the synthetic suites, runs the real pipeline, and reports results.
 * No result on this page is hard-coded.
 */
import { BENCHMARK, HOLDOUT, STRESS, generateScene } from './cv/synth.js';
import { detectInstruments } from './cv/pipeline.js';
import { summarize } from './eval-core.js';
import { imageDataToCanvas, drawAnnotated, drawStage } from './render.js';

const $ = (id) => document.getElementById(id);
const tick = () => new Promise((r) => setTimeout(r, 0));
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const signed = (x) => (x > 0 ? `+${x}` : String(x));

const CONFIGS = [
  { label: 'Full pipeline (default)', opts: {} },
  { label: 'Threshold only: no Canny gap-bridging or edge validation', opts: { useEdges: false, edgeValidation: false } },
  { label: 'Adaptive mean threshold instead of Otsu', opts: { method: 'adaptive' } },
  { label: 'Grayscale-difference channel instead of colour distance', opts: { channel: 'gray' } },
];

const totalSteps = BENCHMARK.length * CONFIGS.length + HOLDOUT.length + STRESS.length;
let done = 0;
function progress(msg) {
  done++;
  $('progress-bar').style.width = `${Math.min(100, (100 * done) / totalSteps)}%`;
  if (msg) $('run-status').textContent = msg;
}

function makeCanvasFromScene(scene) {
  return imageDataToCanvas(new ImageData(scene.data, scene.width, scene.height));
}

function resultPill(ok) {
  const s = document.createElement('span');
  s.className = `pill ${ok ? 'pass' : 'fail'}`;
  s.textContent = ok ? 'Exact' : 'Miscount';
  return s;
}

function openZoom(title, srcCanvas, result) {
  $('zoom-title').textContent = title;
  const o = $('zoom-orig');
  o.width = srcCanvas.width; o.height = srcCanvas.height;
  o.getContext('2d').drawImage(srcCanvas, 0, 0);
  drawAnnotated($('zoom-annot'), srcCanvas, result);
  const dlg = $('zoom');
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
}
$('zoom-close').addEventListener('click', () => $('zoom').close());
$('zoom').addEventListener('click', (e) => { if (e.target === $('zoom')) $('zoom').close(); });

function addRow(tbody, spec, scene, srcCanvas, result) {
  const tr = document.createElement('tr');
  const ok = result.count === scene.expected;
  if (!ok) tr.className = 'row-fail';
  const tdImg = document.createElement('td');
  const thumb = drawAnnotated(document.createElement('canvas'), srcCanvas, result, { boxes: false });
  thumb.className = 'thumb';
  thumb.tabIndex = 0;
  thumb.setAttribute('role', 'button');
  thumb.setAttribute('aria-label', `Enlarge ${spec.id}`);
  const open = () => openZoom(`${spec.id}: ${spec.name}. Expected ${scene.expected}, detected ${result.count}`, srcCanvas, result);
  thumb.addEventListener('click', open);
  thumb.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  tdImg.appendChild(thumb);
  tr.appendChild(tdImg);
  for (const v of [spec.id, spec.name, scene.expected, result.count, signed(result.count - scene.expected)]) {
    const td = document.createElement('td');
    td.textContent = v;
    tr.appendChild(td);
  }
  const tdRes = document.createElement('td');
  tdRes.appendChild(resultPill(ok));
  tr.appendChild(tdRes);
  tbody.appendChild(tr);
}

/* ----------------------------- failure cards ----------------------------- */

const EXPLAIN = {
  overlap: (r, alt) => `Where two instruments cross, their pixels form one connected region, so connected-component labelling (Lab 05) can only count it once. Thresholding and edges work correctly here; the information needed to separate the pair is simply not in a binary mask. Each crossed pair becomes one object, so the count drops. ${r.objects.some((o) => o.flags.includes('large')) ? 'Some merged objects are flagged amber for review.' : 'With so few objects the median-area overlap flag cannot fire, because the merged blobs are the median, so this error is silent.'} Fixing it needs watershed or distance-transform splitting, or a learned detector. The practical mitigation is procedural: separate instruments before photographing.`,
  touching: () => 'Instruments laid in contact leave no drape pixels between them. Gaussian smoothing and the morphological closing that bridges hairline breaks also fuse gaps of one or two pixels. The touching items become one long component and the count drops. Note that the "large object" flag does not always fire, because touching thin instruments can still be within 2.5× the median area. Keep a visible gap between every instrument.',
  contrast: (r, alt) => `Steel on a light-grey towel differs from the drape by only a few grey levels, about the same as sensor noise. Otsu's threshold (${r.info.otsu}) cannot separate the classes cleanly: instruments fragment into specks that fall below the minimum size (${r.rejected.filter((x) => x.reason === 'small').length} rejected here), while shading and shadows merge others into oversized blobs. Edges are weak too, because Canny needs gradient contrast. Changing the drape fixes it; no threshold setting really does.`,
  glare: (r, alt) => `A specular hot-spot whitens the drape until its colour approaches steel, so thresholding marks it as foreground. With edge features switched off (threshold only), this image gives <strong>${alt.thresholdOnly}</strong> objects for ${r.expected} instruments. The full pipeline ${r.rejected.some((x) => x.reason === 'weak-edges') ? 'rejects the glare blob because its boundary is a soft gradient: too little of its outline lies on Canny edges (Lab 08). This is an example of edge detection doing real work.' : 'does not reject it in this run.'} A sharp-edged reflection, such as a shiny wrapper, would still be counted.`,
};

function diagnose(r, expected, alt) {
  const notes = [];
  const weak = r.rejected.filter((x) => x.reason === 'weak-edges');
  const medArea = r.objects.length ? r.objects.map((o) => o.area).sort((a, b) => a - b)[r.objects.length >> 1] : 0;
  if (weak.some((x) => x.area > medArea)) {
    notes.push(`A large region (${weak.map((x) => x.area.toLocaleString()).join(', ')} px, shown grey in the Contours view) was rejected for weak edge support. This pattern means drape shading crossed the global threshold and absorbed an instrument. The edge check then removed the whole merged region, instrument included.`);
  }
  if (r.objects.some((o) => o.flags.includes('large'))) notes.push('At least one object is flagged as unusually large, which suggests merged instruments.');
  if (r.count > expected && !notes.length) notes.push('An extra object was detected, typically a shadow, glare or a split instrument.');
  if (r.count < expected && !notes.length) notes.push('An instrument was missed or merged with a neighbour.');
  notes.push(`Live comparison on this same image: adaptive threshold → ${alt.adaptive}, threshold-only → ${alt.thresholdOnly} (expected ${expected}).`);
  return notes.join(' ');
}

function addCase(container, spec, scene, srcCanvas, r, alt, explanation, tag) {
  const failed = r.count !== scene.expected;
  const card = document.createElement('article');
  card.className = 'case';
  const head = document.createElement('div');
  head.className = 'case-head';
  const h = document.createElement('h3');
  h.textContent = `${spec.id} · ${spec.name}`;
  const pill = document.createElement('span');
  pill.className = `pill ${failed ? 'fail' : 'pass'}`;
  pill.textContent = failed ? `FAILED: expected ${scene.expected}, detected ${r.count}` : `Handled in this run: ${r.count} of ${scene.expected}`;
  head.append(h, pill);
  if (tag) { const t = document.createElement('span'); t.className = 'pill info'; t.textContent = tag; head.appendChild(t); }

  const imgs = document.createElement('div');
  imgs.className = 'case-images';
  const fig = (canvas, cap) => {
    const f = document.createElement('figure');
    const c = document.createElement('figcaption');
    c.textContent = cap;
    f.append(canvas, c);
    return f;
  };
  const o = document.createElement('canvas');
  o.width = srcCanvas.width; o.height = srcCanvas.height;
  o.getContext('2d').drawImage(srcCanvas, 0, 0);
  imgs.append(
    fig(o, 'Synthetic input'),
    fig(drawAnnotated(document.createElement('canvas'), srcCanvas, r), `Detection: ${r.count} objects (amber = flagged large)`),
    fig(drawStage(document.createElement('canvas'), r, 'components'), 'Contours view: coloured = counted, grey = rejected'),
  );
  const p = document.createElement('p');
  p.innerHTML = explanation; // explanation strings are generated locally from numbers, not user input
  card.append(head, imgs, p);
  container.appendChild(card);
}

/* --------------------------------- main ---------------------------------- */

async function main() {
  const benchTbody = document.querySelector('#bench-table tbody');
  const cache = [];
  const rowsByConfig = CONFIGS.map(() => []);
  let msTotal = 0;

  // 1) Benchmark with default settings (rendered progressively)
  for (const spec of BENCHMARK) {
    const scene = generateScene(spec);
    const src = makeCanvasFromScene(scene);
    const r = detectInstruments(scene);
    msTotal += r.info.ms;
    cache.push({ spec, scene, src, r });
    rowsByConfig[0].push({ id: spec.id, expected: scene.expected, detected: r.count });
    addRow(benchTbody, spec, scene, src, r);
    progress(`Benchmark: processed ${cache.length} of ${BENCHMARK.length} images…`);
    await tick();
  }
  const s0 = summarize(rowsByConfig[0]);
  $('m-n').textContent = s0.n;
  $('m-acc').textContent = pct(s0.accuracy);
  $('m-acc-d').textContent = `${s0.exact} of ${s0.n} images exactly right`;
  $('m-mae').textContent = s0.mae.toFixed(3);
  $('m-tot').textContent = `${s0.totalDetected} / ${s0.totalExpected}`;
  $('m-ms').textContent = `${Math.round(msTotal / s0.n)} ms`;

  // 2) Stress / failure cases
  const casesEl = $('cases');
  casesEl.replaceChildren();
  for (const spec of STRESS) {
    const scene = generateScene(spec);
    const src = makeCanvasFromScene(scene);
    const r = detectInstruments(scene);
    r.expected = scene.expected;
    const alt = {
      thresholdOnly: detectInstruments(scene, CONFIGS[1].opts).count,
      adaptive: detectInstruments(scene, CONFIGS[2].opts).count,
    };
    addCase(casesEl, spec, scene, src, r, alt, EXPLAIN[spec.mechanism](r, alt), 'Stress test');
    progress(`Stress tests: ${spec.id} done…`);
    await tick();
  }

  // 3) Configuration comparison on the cached benchmark scenes
  for (let c = 1; c < CONFIGS.length; c++) {
    for (const item of cache) {
      const r = detectInstruments(item.scene, CONFIGS[c].opts);
      rowsByConfig[c].push({ id: item.spec.id, expected: item.scene.expected, detected: r.count });
      progress(`Configuration comparison: ${CONFIGS[c].label}…`);
      if (rowsByConfig[c].length % 4 === 0) await tick();
    }
  }

  // 4) Held-out set
  const holdTbody = document.querySelector('#holdout-table tbody');
  const holdRows = [];
  const holdFails = [];
  for (const spec of HOLDOUT) {
    const scene = generateScene(spec);
    const src = makeCanvasFromScene(scene);
    const r = detectInstruments(scene);
    holdRows.push({ id: spec.id, expected: scene.expected, detected: r.count });
    addRow(holdTbody, spec, scene, src, r);
    if (r.count !== scene.expected) holdFails.push({ spec, scene, src, r });
    progress(`Held-out set: processed ${holdRows.length} of ${HOLDOUT.length} images…`);
    await tick();
  }

  // Comparison table
  const cmpBody = document.querySelector('#cmp-table tbody');
  cmpBody.replaceChildren();
  const addCmp = (label, rows, strong) => {
    const s = summarize(rows);
    const tr = document.createElement('tr');
    const errs = rows.filter((x) => x.detected !== x.expected).map((x) => `${x.id} (${signed(x.detected - x.expected)})`).join(', ') || 'none';
    const cells = [label, s.n, s.exact, pct(s.accuracy), s.mae.toFixed(3), s.bias.toFixed(3), errs];
    cells.forEach((v, i) => {
      const td = document.createElement(i === 0 ? 'th' : 'td');
      if (i === 0) td.scope = 'row';
      td.textContent = v;
      if (i === 6) td.style.whiteSpace = 'normal';
      tr.appendChild(td);
    });
    if (strong) tr.style.fontWeight = '700';
    cmpBody.appendChild(tr);
  };
  CONFIGS.forEach((cfg, i) => addCmp(`Benchmark · ${cfg.label}`, rowsByConfig[i], i === 0));
  addCmp('Held-out set · Full pipeline (default)', holdRows, true);
  const hs = summarize(holdRows);
  $('holdout-details').querySelector('summary').textContent =
    `Show every held-out image (${hs.exact}/${hs.n} exact, MAE ${hs.mae.toFixed(3)})`;

  // Automatically list benchmark + held-out failures with diagnostics
  const autoFails = [...cache.filter((x) => x.r.count !== x.scene.expected), ...holdFails];
  for (const f of autoFails) {
    const alt = {
      thresholdOnly: detectInstruments(f.scene, CONFIGS[1].opts).count,
      adaptive: detectInstruments(f.scene, CONFIGS[2].opts).count,
    };
    addCase(casesEl, f.spec, f.scene, f.src, f.r, alt, diagnose(f.r, f.scene.expected, alt),
      f.spec.id.startsWith('H') ? 'Held-out failure' : 'Benchmark failure');
  }

  $('progress-bar').style.width = '100%';
  $('run-status').textContent = `Done. ${BENCHMARK.length + HOLDOUT.length + STRESS.length} synthetic images generated and evaluated on this device. ` +
    `Benchmark: ${s0.exact}/${s0.n} exact, MAE ${s0.mae.toFixed(3)}. Held-out: ${hs.exact}/${hs.n} exact, MAE ${hs.mae.toFixed(3)}.`;
}

main().catch((err) => {
  console.error(err);
  $('run-status').textContent = `Evaluation failed to run: ${err.message}`;
});
