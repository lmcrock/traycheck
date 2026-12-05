/**
 * TrayCheck — live demo controller (index.html).
 * Loads an image (sample, upload, camera or drag-and-drop), runs the local
 * detection pipeline and renders results. Nothing is sent over the network.
 */
import { detectInstruments, DEFAULT_OPTIONS } from './cv/pipeline.js';
import { sourceToCanvas, drawAnnotated, drawStage } from './render.js';

const MAX_DIM = 1000; // processing resolution (long side, px)
const $ = (id) => document.getElementById(id);

const el = {
  fileInput: $('file-input'), cameraInput: $('camera-input'),
  sensitivity: $('sensitivity'), sensitivityOut: $('sensitivity-out'),
  minSize: $('min-size'), minSizeOut: $('min-size-out'),
  method: $('method'), channel: $('channel'), useEdges: $('use-edges'), edgeValidation: $('edge-validation'),
  showBoxes: $('show-boxes'), reset: $('reset-settings'), expected: $('expected'),
  count: $('count-value'), status: $('status'), reconcile: $('reconcile'), flags: $('flag-list'),
  original: $('original-canvas'), processed: $('processed-canvas'), origMeta: $('orig-meta'),
  caption: $('stage-caption'), empty: $('empty-state'), drop: $('drop-zone'),
  download: $('download'), tableBody: document.querySelector('#object-table tbody'),
};

const state = { source: null, name: '', result: null, view: 'result', timer: 0 };

/* ------------------------------- loading -------------------------------- */

async function loadFromBlob(blob, name) {
  setStatus('Loading image…');
  try {
    let bitmap;
    if ('createImageBitmap' in window) {
      try { bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { bitmap = null; }
    }
    if (!bitmap) bitmap = await blobToImage(blob);
    setSource(sourceToCanvas(bitmap, MAX_DIM), name, bitmap.width || bitmap.naturalWidth, bitmap.height || bitmap.naturalHeight);
    if (bitmap.close) bitmap.close();
  } catch (err) {
    console.error(err);
    setStatus('That file could not be read as an image. Try a JPEG or PNG photo.', true);
  }
}

function blobToImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

async function loadSample(url, expected) {
  setStatus('Loading sample…');
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    if (expected != null) el.expected.value = expected;
    document.querySelectorAll('.sample-chip').forEach((c) => c.classList.toggle('active', c.dataset.sample === url));
    setSource(sourceToCanvas(img, MAX_DIM), url.split('/').pop(), img.naturalWidth, img.naturalHeight);
  } catch {
    setStatus('Sample image failed to load.', true);
  }
}

function setSource(canvas, name, ow, oh) {
  state.source = canvas;
  state.name = name;
  el.original.width = canvas.width;
  el.original.height = canvas.height;
  el.original.getContext('2d').drawImage(canvas, 0, 0);
  el.empty.hidden = true;
  el.drop.classList.add('has-image');
  el.origMeta.textContent = `${ow}×${oh}px${ow !== canvas.width ? ` → processed at ${canvas.width}×${canvas.height}` : ''}`;
  run();
}

/* ------------------------------ processing ------------------------------ */

function currentOptions() {
  return {
    sensitivity: Number(el.sensitivity.value),
    minAreaPct: Number(el.minSize.value),
    method: el.method.value,
    channel: el.channel.value,
    useEdges: el.useEdges.checked,
    edgeValidation: el.edgeValidation.checked,
  };
}

function run() {
  if (!state.source) return;
  const ctx = state.source.getContext('2d', { willReadFrequently: true });
  const imageData = ctx.getImageData(0, 0, state.source.width, state.source.height);
  const result = detectInstruments(imageData, currentOptions());
  state.result = result;
  renderAll();
}

function scheduleRun() {
  clearTimeout(state.timer);
  state.timer = setTimeout(run, 90);
}

/* ------------------------------- rendering ------------------------------ */

const STAGE_CAPTIONS = {
  result: () => 'Numbered contours (teal) with oriented bounding boxes (dashed). Amber = unusually large, review for overlap.',
  float: (r) => `Lab 08 filtering: colour distance from the estimated drape colour rgb(${r.info.background.join(', ')}), Gaussian-smoothed (σ = ${r.info.sigma.toFixed(2)}px). Instruments appear bright.`,
  mask: (r) => `Labs 01–02 thresholding: ${r.info.thresholdLabel}. White = foreground.`,
  edges: (r) => `Lab 08 Canny edges: Sobel gradients, non-maximum suppression, hysteresis (high ${r.info.canny.high.toFixed(0)}, low ${r.info.canny.low.toFixed(0)}). ${r.info.options.useEdges ? `${r.info.edgePixelsAdded} edge pixels bridged gaps in the mask.` : 'Gap-bridging is off.'}`,
  components: (r) => `Lab 05 contours: after closing, hole filling and opening, connected components are labelled and their outer contours traced. Grey = rejected (smaller than ${r.info.minArea}px or weak edges).`,
};

function renderAll() {
  const r = state.result;
  renderView();
  el.download.disabled = false;

  el.count.textContent = r.count;
  const small = r.rejected.filter((x) => x.reason === 'small').length;
  const weak = r.rejected.filter((x) => x.reason === 'weak-edges').length;
  const parts = [`Processed on this device in ${Math.round(r.info.ms)} ms.`];
  if (small) parts.push(`${small} speck${small > 1 ? 's' : ''} below the minimum size ignored.`);
  if (weak) parts.push(`${weak} region${weak > 1 ? 's' : ''} with weak edges rejected (likely glare or shadow).`);
  setStatus(parts.join(' '));

  // Reconciliation against the expected count
  const expRaw = el.expected.value.trim();
  if (expRaw !== '' && Number.isFinite(Number(expRaw))) {
    const exp = Math.round(Number(expRaw));
    const diff = r.count - exp;
    el.reconcile.hidden = false;
    el.reconcile.className = `reconcile ${diff === 0 ? 'ok' : 'bad'}`;
    el.reconcile.textContent = diff === 0
      ? `Matches the expected count of ${exp}. Still verify visually.`
      : diff < 0
        ? `${-diff} fewer than expected (${exp}). Look for missing, touching or overlapping instruments.`
        : `${diff} more than expected (${exp}). Check for debris, reflections or a split instrument.`;
  } else {
    el.reconcile.hidden = true;
  }

  // Review flags
  el.flags.replaceChildren();
  for (const ob of r.objects) {
    if (ob.flags.includes('large')) addFlag(`#${ob.id} is much larger than the others. It may be two overlapping or touching instruments.`);
    if (ob.flags.includes('touches-edge')) addFlag(`#${ob.id} touches the image border and may be cut off.`);
  }
  if (r.count === 0) addFlag('Nothing detected. Try raising sensitivity, lowering the minimum size, or using a more contrasting drape.');

  // Measurement table
  const rows = r.objects.map((o) => {
    const tr = document.createElement('tr');
    if (o.flags.includes('large')) tr.className = 'row-warn';
    const review = [o.flags.includes('large') ? 'Possible overlap' : '', o.flags.includes('touches-edge') ? 'At border' : ''].filter(Boolean).join(', ') || '—';
    const cells = [
      o.id, o.shape, `${o.length.toFixed(0)} × ${o.width.toFixed(0)} px`, `${o.areaPct.toFixed(2)} %`, o.holes,
      Number.isFinite(o.elongation) ? o.elongation.toFixed(1) : '—', o.solidity.toFixed(2), `${Math.round(o.edgeSupport * 100)} %`, review,
    ];
    cells.forEach((c, i) => {
      const td = document.createElement(i === 0 ? 'th' : 'td');
      if (i === 0) td.scope = 'row';
      td.textContent = c;
      tr.appendChild(td);
    });
    return tr;
  });
  if (!rows.length) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="9" class="muted">No objects detected.</td>';
    rows.push(tr);
  }
  el.tableBody.replaceChildren(...rows);
}

function renderView() {
  const r = state.result;
  if (!r) return;
  if (state.view === 'result') drawAnnotated(el.processed, state.source, r, { boxes: el.showBoxes.checked });
  else drawStage(el.processed, r, state.view);
  el.caption.textContent = STAGE_CAPTIONS[state.view](r);
}

function addFlag(text) {
  const li = document.createElement('li');
  li.textContent = text;
  el.flags.appendChild(li);
}

function setStatus(text, isError = false) {
  el.status.textContent = text;
  el.status.classList.toggle('error', isError);
}

/* -------------------------------- events -------------------------------- */

function onFile(e) {
  const f = e.target.files && e.target.files[0];
  if (f) {
    document.querySelectorAll('.sample-chip').forEach((c) => c.classList.remove('active'));
    loadFromBlob(f, f.name);
    $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  e.target.value = '';
}
el.fileInput.addEventListener('change', onFile);
el.cameraInput.addEventListener('change', onFile);

const sampleDefault = document.querySelector('.sample-chip');
function loadDefaultSample() {
  loadSample(sampleDefault.dataset.sample, sampleDefault.dataset.expected);
  $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('hero-sample').addEventListener('click', loadDefaultSample);
$('empty-sample').addEventListener('click', loadDefaultSample);
document.querySelectorAll('.sample-chip').forEach((chip) =>
  chip.addEventListener('click', () => loadSample(chip.dataset.sample, chip.dataset.expected)));

el.sensitivity.addEventListener('input', () => { el.sensitivityOut.textContent = el.sensitivity.value; scheduleRun(); });
el.minSize.addEventListener('input', () => { el.minSizeOut.textContent = `${Number(el.minSize.value).toFixed(2)} %`; scheduleRun(); });
[el.method, el.channel, el.useEdges, el.edgeValidation].forEach((c) => c.addEventListener('change', scheduleRun));
el.showBoxes.addEventListener('change', renderView);
el.expected.addEventListener('input', () => { if (state.result) renderAll(); });

el.reset.addEventListener('click', () => {
  el.sensitivity.value = DEFAULT_OPTIONS.sensitivity; el.sensitivityOut.textContent = DEFAULT_OPTIONS.sensitivity;
  el.minSize.value = DEFAULT_OPTIONS.minAreaPct; el.minSizeOut.textContent = `${DEFAULT_OPTIONS.minAreaPct.toFixed(2)} %`;
  el.method.value = DEFAULT_OPTIONS.method; el.channel.value = DEFAULT_OPTIONS.channel;
  el.useEdges.checked = DEFAULT_OPTIONS.useEdges; el.edgeValidation.checked = DEFAULT_OPTIONS.edgeValidation;
  el.showBoxes.checked = true;
  scheduleRun();
});

document.querySelectorAll('.seg [role="tab"]').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.seg [role="tab"]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
  state.view = tab.dataset.view;
  renderView();
}));

el.download.addEventListener('click', () => {
  if (!state.result) return;
  const c = drawAnnotated(document.createElement('canvas'), state.source, state.result, { boxes: el.showBoxes.checked });
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `traycheck-${state.result.count}-objects.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png');
});

// Drag and drop onto the original viewer
['dragenter', 'dragover'].forEach((ev) => el.drop.addEventListener(ev, (e) => { e.preventDefault(); el.drop.classList.add('dragging'); }));
['dragleave', 'drop'].forEach((ev) => el.drop.addEventListener(ev, (e) => { e.preventDefault(); el.drop.classList.remove('dragging'); }));
el.drop.addEventListener('drop', (e) => {
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f && f.type.startsWith('image/')) loadFromBlob(f, f.name);
});

// Deep link: index.html#demo loads the sample immediately
if (location.hash === '#demo') loadDefaultSample();
