# TrayCheck: Surgical Instrument Inventory Assistant

TrayCheck is a browser-based computer-vision web app. It counts separated surgical instruments in a photo of a tray or drape. It draws a numbered outline around each instrument, measures its shape, and compares the total with the expected count from a tray list. All processing runs on the device. There is no backend, no API key, no login, and images are never uploaded.

> ⚠️ **Disclaimer: educational prototype, NOT for clinical use.**
> TrayCheck has not been validated for clinical use and is not a medical device. It must **never** replace the required surgical counts (sponges, sharps, instruments) performed by the surgical team under AORN guidance and facility policy. Use it only for learning and for non-clinical inventory practice.

---

## Intended user and problem

**User:** a surgical technologist (or student) who prepares instrument trays and takes inventory in sterile processing or the OR.

**Problem:** counting many similar steel instruments by eye is slow and error-prone, especially when trays are assembled repeatedly. A fast second look that says "I see 10 objects, and your list says 11" can prompt a recount during *inventory and tray preparation*. TrayCheck is that second look. It does not identify instrument types and does not replace any formal count.

## Quick start (about three clicks)

1. Open the site.
2. Click **Try the sample tray**. Detection runs immediately and shows the count, numbered outlines, and the measurement table.
3. Drag the **Sensitivity** slider, or switch the *Processed* view to Filtered, Threshold, Edges or Contours.

To use your own photo, click **Upload a photo** or **Take a photo**. On a phone, *Take a photo* opens the rear camera through `<input capture="environment">`. You can also drag and drop an image onto the viewer.

**Photo tips:** use a solid blue or green drape, keep every instrument separated with a visible gap, shoot straight down with even light, and avoid glare.

## Computer-vision techniques and course labs

All three required techniques do real work in the pipeline. The **Configuration comparison** on the Evaluation page re-runs the benchmark with parts switched off to show this.

| # | Step | Technique | Course lab | Source |
|---|------|-----------|-----------|--------|
| 1 | Drape colour from the border median; per-pixel RGB distance from it gives a "foreground" channel | Preparation for thresholding | Group A, Labs 01–02 | `js/cv/imageops.js` (`estimateBackground`, `foregroundChannel`) |
| 2 | Separable Gaussian low-pass filter | **Filtering** | Group A, Lab 08 | `gaussianBlur` |
| 3 | **Otsu global threshold** (default) or **adaptive mean threshold** (integral image), with a noise-floor guard and a sensitivity multiplier | **Global / adaptive thresholding** | Group A, Labs 01–02 | `otsuThreshold`, `thresholdAdaptive`, `borderStats` |
| 4 | **Canny edge detection**: Sobel, non-maximum suppression, hysteresis | **Edge detection** | Group A, Lab 08 | `sobel`, `canny` |
| 5 | Edge chains that touch the mask are added to it (gap-bridging), then closing, hole filling and opening | Filtering / morphology | Lab 08 → Lab 05 | `pipeline.js`, `morphClose`, `fillHoles`, `morphOpen` |
| 6 | **Connected-component labelling** (count), **Moore-neighbour contour tracing**, and **shape measurement**: area, perimeter, centroid, moment-based orientation and oriented box, elongation, circularity, convex-hull solidity, hole count | **Contour detection, object counting, shape measurement** | Group B, Lab 05 | `js/cv/contours.js` |
| 7 | Edge-support validation: a candidate with less than 20% of its contour on Canny edges is rejected as glare or shadow. Objects larger than 2.5 × the median area are flagged as possible overlaps | Edges + contours | Labs 08 + 05 | `pipeline.js` |

**Implementation choice:** the operations are written in plain JavaScript, as browser-based equivalents of the corresponding OpenCV functions (`cv.GaussianBlur`, `cv.threshold(THRESH_OTSU)`, `cv.adaptiveThreshold`, `cv.Canny`, `cv.morphologyEx`, `cv.connectedComponentsWithStats`, `cv.findContours`, `cv.moments`, `cv.convexHull`). This avoids the roughly 8 MB OpenCV.js download, works offline, and lets the *identical* code run in Node, so the evaluation can be reproduced from the command line.

## Features

- Upload a photo, take one with the phone camera, or drag and drop
- Three built-in sample images (computer-rendered), including an overlap challenge
- Automatic detection, with the original and processed images side by side
- Processed views: annotated result, filtered channel, threshold mask, Canny edges, contours/components
- Numbered contours plus oriented bounding boxes, and a large total count
- Sensitivity slider, minimum-object-size slider, and advanced options (Otsu or adaptive, colour or gray channel, edge features on/off)
- Expected-count reconciliation ("2 fewer than expected …")
- Review flags for unusually large (possibly merged) objects and objects touching the image border
- Per-object measurement table and a PNG download of the annotated image
- Responsive layout for desktop and mobile. Everything is processed locally.

## Evaluation methodology

The **Evaluation & How It Works** page (`evaluation.html`) computes every number live in the browser. Nothing is hard-coded.

- **Test images:** `js/cv/synth.js` renders scenes from a recipe and a fixed seed (mulberry32 PRNG). Seven instrument-like shapes (scalpel, scissors, hemostat, needle holder, thumb forceps, retractor, probe) are built from signed-distance-field primitives. They are placed without overlap, then rendered with anti-aliasing, metallic shading, soft shadows, drape weave, lighting gradients and Gaussian noise. **Ground truth is the number of instruments rendered.**
- **Benchmark:** 24 scenes with 1–12 instruments on six drape colours, covering heavy noise, ±35% lighting gradients, strong shadows, small, large, ringed and thin instruments, and 4 px spacing.
- **Held-out set:** the same 24 recipes with new seeds (seed + 5000). It was added after the pipeline parameters were frozen and never used for tuning.
- **Stress / failure set:** four scenes that deliberately violate the operating assumptions: crossed instruments, touching instruments, poor contrast, and a glare hot-spot.
- **Metrics:** exact-count accuracy (detected = expected), mean absolute count error (MAE), and mean signed error.
- **Configuration comparison:** the benchmark re-run with no edge features, with adaptive thresholding, and with the grayscale channel.

Reproduce in a terminal (Node 18+, no dependencies):

```bash
node tools/run-eval.mjs
```

### Results at the time of writing

Output of `node tools/run-eval.mjs`. The page recomputes these live, and fixed seeds make them deterministic.

| Test set / configuration | Exact | Accuracy | MAE |
|---|---|---|---|
| Benchmark, full pipeline (default) | 24/24 | 100.0% | 0.000 |
| Benchmark, threshold only (no Canny bridging/validation) | 22/24 | 91.7% | 0.083 |
| Benchmark, adaptive threshold | 24/24 | 100.0% | 0.000 |
| Benchmark, grayscale channel | 24/24 | 100.0% | 0.000 |
| **Held-out, full pipeline (default)** | **23/24** | **95.8%** | **0.042** |

| Stress case | Expected | Detected | Outcome |
|---|---|---|---|
| F1 Crossed instruments | 5 | 3 | **Failure**: each crossed pair merges into one connected component |
| F2 Touching side-by-side | 5 | 4 | **Failure**: no background gap, so blur and closing fuse neighbours |
| F3 Steel on light-grey towel | 5 | 4 | **Failure**: contrast ≈ noise; instruments fragment and merge |
| F4 Glare hot-spot on drape | 3 | 3 | Handled: threshold-only finds 4; edge-support validation rejects the soft-edged glare |
| H22 (held-out) White towel + lighting gradient | 6 | 5 | **Failure**: the shaded towel corner passes the global threshold and absorbs an instrument; the merged region is then rejected for weak edges. Adaptive thresholding gets 6 |

**Development note (honesty):** benchmark scene B15 (strong gradient) initially failed (detected 4 of 7). The cause was a noise-floor estimate inflated by lighting gradients (MAD of raw border values). It was replaced with a neighbour-difference noise estimate. The benchmark therefore shaped the design and is not an unbiased test, which is why the held-out set exists.

## Limitations

**Of synthetic testing**
- The renderer and the detector share the same author and assumptions (flat drape, top-down view, idealised steel), so synthetic scores **overstate** real-world accuracy.
- Not modelled: specular highlights on real steel, perspective, motion blur, JPEG artefacts, tray walls, wrappers, indicator tape, stringers and clutter.
- Seven idealised shapes are far simpler than real instrument sets, and 52 images is a small sample. A credible evaluation needs a large set of annotated real tray photos.

**Of the method**
- Touching or overlapping instruments merge into one object. There is no watershed or learned splitting.
- Low contrast, and strong uneven lighting with the global threshold, cause misses and merges.
- It counts objects, not instrument types, so it cannot say *which* item is missing. It does not detect sponges, needles or sharps.
- It assumes the photo border is mostly drape.

## Source file locations

```
index.html               Live demo page
evaluation.html          Evaluation & How It Works page
css/styles.css           Navy / white / teal design system, responsive layout
js/app.js                Demo controller: loading, camera/upload, controls, rendering
js/evaluation.js         Live evaluation runner, comparison table, failure analysis
js/eval-core.js          Shared metrics (accuracy, MAE, bias)
js/render.js             Canvas drawing: contours, numbered badges, stage views
js/cv/imageops.js        Thresholding, Gaussian filter, Sobel/Canny, morphology, hole fill
js/cv/contours.js        Component labelling, contour tracing, shape measurement
js/cv/pipeline.js        End-to-end detection pipeline (detectInstruments)
js/cv/synth.js           Seeded synthetic scene generator + BENCHMARK/HOLDOUT/STRESS/SAMPLES
tools/run-eval.mjs       Command-line evaluation (same code as the page)
tools/make-samples.mjs   Regenerates the demo images in assets/
tools/png.mjs            Tiny PNG encoder for the tools
assets/                  Sample images (computer-rendered), favicon
netlify.toml             Static hosting config + security headers (CSP)
```

## Dependencies

- **Runtime:** none. Plain HTML, CSS and ES modules, with no external scripts, fonts or CDNs, so it works offline once loaded.
- **Browsers:** current Chrome, Edge, Firefox or Safari (desktop and mobile). ES modules and Canvas 2D are required.
- **Tools (optional):** Node 18+ for `tools/*.mjs`. Python Pillow was used once to convert the rendered sample PNGs to JPEG.

## Running locally

ES modules do not load from `file://`, so serve the folder with any static server:

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080. `npx serve .` works too.

## Deploying to Netlify

No build step, functions or environment variables are needed.

- **Drag and drop:** go to https://app.netlify.com/drop and drop the project folder (the one containing `index.html` and `netlify.toml`).
- **From Git:** push this folder to a repository, then in Netlify choose *Add new site → Import an existing project*. Leave the build command empty and set the publish directory to `.`. `netlify.toml` already sets this.
- **CLI:**

  ```bash
  npx netlify-cli deploy --prod --dir .
  ```

Camera capture needs HTTPS, which Netlify provides by default.

## Privacy

Images are decoded into a canvas and processed in JavaScript on the device. There are no network requests apart from loading the site's own files, and the Content-Security-Policy in `netlify.toml` blocks third-party connections.

## License

MIT, for educational use. See the disclaimer above.
