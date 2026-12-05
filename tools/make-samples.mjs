// Renders the demo images in assets/ from the SAMPLES specs (deterministic).
// Usage: node tools/make-samples.mjs   (writes PNG; convert to JPEG with
// any tool, e.g. `python3 -c "from PIL import Image; ..."` as in README)
import { writeFileSync } from 'node:fs';
import { SAMPLES, generateScene } from '../js/cv/synth.js';
import { detectInstruments } from '../js/cv/pipeline.js';
import { encodePNG } from './png.mjs';

for (const spec of SAMPLES) {
  const img = generateScene(spec);
  writeFileSync(new URL(`../assets/${spec.id}.png`, import.meta.url), encodePNG(img));
  const res = detectInstruments(img);
  console.log(`${spec.id}: ${img.expected} instruments rendered, pipeline detects ${res.count}` +
    ` (flags: ${res.objects.filter((o) => o.flags.length).map((o) => `#${o.id}:${o.flags}`).join(' ') || 'none'})`);
}
