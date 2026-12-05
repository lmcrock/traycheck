// Runs the real detection pipeline on the reproducible synthetic test suites
// and prints the results. Usage: node tools/run-eval.mjs [--json] [--png DIR]
import { writeFileSync, mkdirSync } from 'node:fs';
import { BENCHMARK, HOLDOUT, STRESS, generateScene } from '../js/cv/synth.js';
import { detectInstruments } from '../js/cv/pipeline.js';
import { summarize } from '../js/eval-core.js';
import { encodePNG } from './png.mjs';

const args = process.argv.slice(2);
const pngDir = args.includes('--png') ? args[args.indexOf('--png') + 1] : null;
if (pngDir) mkdirSync(pngDir, { recursive: true });

function runSuite(specs, options = {}) {
  return specs.map((spec) => {
    const img = generateScene(spec);
    const res = detectInstruments(img, options);
    if (pngDir) writeFileSync(`${pngDir}/${spec.id}.png`, encodePNG(img));
    return { id: spec.id, name: spec.name, expected: img.expected, detected: res.count, ms: res.info.ms,
      flagged: res.objects.filter((o) => o.flags.includes('large')).length };
  });
}

const configs = [
  ['Full pipeline (default)', {}],
  ['Threshold only (no edge fusion / validation)', { useEdges: false, edgeValidation: false }],
  ['Adaptive threshold variant', { method: 'adaptive' }],
  ['Grayscale channel variant', { channel: 'gray' }],
];
const out = {};
for (const [label, opt] of configs) {
  const rows = runSuite(BENCHMARK, opt);
  out[label] = { rows, summary: summarize(rows) };
}
const stress = runSuite(STRESS);
const holdout = runSuite(HOLDOUT);
const holdoutSummary = summarize(holdout);

if (args.includes('--json')) { console.log(JSON.stringify({ benchmark: out, holdout, holdoutSummary, stress }, null, 2)); process.exit(0); }

const def = out['Full pipeline (default)'];
console.log('\nBENCHMARK (default settings)');
console.log('ID   Expected Detected Error  Flagged  Scenario');
for (const r of def.rows) console.log(`${r.id}  ${String(r.expected).padStart(8)} ${String(r.detected).padStart(8)} ${String(r.detected - r.expected).padStart(5)}  ${String(r.flagged).padStart(7)}  ${r.name}`);
console.log('\nCONFIGURATION COMPARISON');
for (const [label, { summary: s }] of Object.entries(out))
  console.log(`${label.padEnd(48)} exact ${s.exact}/${s.n} (${(100 * s.accuracy).toFixed(1)}%)  MAE ${s.mae.toFixed(3)}`);
console.log('\nSTRESS / FAILURE CASES');
for (const r of stress) console.log(`${r.id}  expected ${r.expected}  detected ${r.detected}  flagged-large ${r.flagged}  ${r.name}`);
console.log('\nHELD-OUT SET (default settings)');
for (const r of holdout) if (r.detected !== r.expected) console.log(`${r.id}  expected ${r.expected}  detected ${r.detected}  ${r.name}`);
console.log(`exact ${holdoutSummary.exact}/${holdoutSummary.n} (${(100 * holdoutSummary.accuracy).toFixed(1)}%)  MAE ${holdoutSummary.mae.toFixed(3)}`);
