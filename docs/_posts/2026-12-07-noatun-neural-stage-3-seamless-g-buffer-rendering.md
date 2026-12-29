---
layout: post
title: "Six G-Buffers, Zero Seams: Noatun Neural Stage 3"
description: "Eliminating the 6.7-second window rock-swap with overlapping MultiDiffusion co-denoising, widening the patch embedding to 308 channels with normals and physical depth cues, and stress-testing four colourful tropical reef species — still with zero lit RGB at runtime."
date: 2026-12-07 10:00:00 +0100
image: assets/img/noatun-g3-c6-neural.jpg
tags: [ai, neural-rendering, diffusion, gamedev, rust, bevy, research]
series: noatun-neural
---

Watching back the 15-second shark clip from [Gate 2](/log/2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html) on YouTube, one bug kept catching my eye right around the **6.7-second mark**. It wasn't catastrophic — the shark stayed locked, the reef silhouette held — yet for a split second the background rocks quietly *swapped* into slightly different rocks. Once you see it, you can't unsee it.

That tiny visual hitch kicked off **Stage 3**. Instead of patching just the seam, we took the full honest punch list from Gate 2 — the window jumps, the bubblegum-pink close-up sponge drift, the bright milky wash at `-32 m` — rebased the target onto Noatun's upgraded stylized **PC-Ultra** renderer, widened the diffusion transformer from **256 to 308 channels**, and threw a brand-new colour stress test at the model: **four contrasting tropical fish species** swimming through sunlit caustics and kelp shadow.

The rule never changed: **zero lit RGB leaves the engine at runtime.** Every shaft of sunlight, every shadow, every blue-cyan water gradient, and every caustic ripple across the shark's back is synthesized purely from unlit G-buffers.

{% include youtube.html id="OR1iWPXyI7M" title="Seamless Neural G-Buffer Rendering: Stage 3 | Noatun Neural" poster="/assets/img/noatun-g3-c6-neural.jpg" width=1296 height=720 poster_widths="720,1080,1296" %}

*Full narrated Stage 3 breakdown reel ([watch in 1440p on YouTube](https://youtu.be/OR1iWPXyI7M)): Gate 2 vs. Gate 3 across the 15-second shark reef seam, the 4-species tropical fish stress test with all 5 live G-buffers, close-up sponge relief, deep `-32 m` water attenuation, and pure full-screen neural cuts.*

Before digging into the maths and training loop, drag the slider below on **frame 161** — the exact frame right after the old 6.7-second rock-swap boundary — and toggle the left layer between Gate 2, the PC-Ultra engine target, and the raw unlit G-buffers feeding the network.

<figure class="cmp" data-cmp-key="shark-c5">
  <div class="cmp-bar">
    <div class="cmp-tabs">
      <span class="cmp-lbl">Left:</span>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g3-c5-gate2.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c5-gate2" widths="720,1080,1296" alternative=true %} data-label="GATE 2 · 3 G-Buffers" data-key="gate2">Gate 2</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c5-engine.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c5-engine" widths="720,1080,1296" alternative=true %} data-label="ENGINE · PC-Ultra GT" data-key="engine">Engine PC-Ultra</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c5-albedo.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c5-albedo" widths="720,1080,1296" alternative=true %} data-label="INPUT · Unlit Albedo" data-key="albedo">Unlit Albedo</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c5-normal.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c5-normal" widths="720,1080,1296" alternative=true %} data-label="INPUT · Camera Normals" data-key="normals">Camera Normals</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="50">
    <img src="/log/assets/img/noatun-g3-c5-gate3.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c5-gate3" widths="720,1080,1296" %} loading="lazy" decoding="async" width="1296" height="720" alt="Stage 3 seamless neural render of the 15-second shark reef pass with dorsal caustics">
    <img class="cmp-before" src="/log/assets/img/noatun-g3-c5-gate2.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c5-gate2" widths="720,1080,1296" %} loading="lazy" decoding="async" width="1296" height="720" alt="Comparison layer on the same pixel-aligned shark reef frame">
    <span class="cmp-tag left">GATE 2 · 3 G-Buffers</span>
    <span class="cmp-tag right">GATE 3 · 6 G-Buffers (Seamless)</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Compare Gate 2 and Gate 3 on the 15-second shark shot" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg>
    </div>
  </div>
  <figcaption>Held-out Clip 5, frame 161 (6.71 s). Slide across the shark to compare Gate 2 against Stage 3, or switch the left layer to inspect the PC-Ultra engine target and raw unlit inputs.</figcaption>
</figure>

## Hunting down the 6.7-second rock swap

Once we checked the frame indices in the Gate 2 shark clip (`c5`, 361 frames at 24 fps), the culprit jumped straight off the timeline: **frame 160 → frame 161** (`161 / 24 = 6.71 s`) sits dead-centre on the boundary between 81-frame diffusion window #2 and window #3.

In Gate 2, long shots were stitched by running five independent 81-frame (`21`-latent) chunks and joining them at the seams. Even though the G-buffers locked the shark silhouette and macro boulder layout across windows, each window started from its own independent Gaussian noise tensor and denoised in isolation. So at every boundary (`f80→81`, `f160→161`, `f240→241`, `f320→321`), the next window freely re-rolled fine rock cracks, coral micro-detail, and caustic phase — producing frame-to-frame jumps **1.89× to 2.68× larger** than ordinary camera motion (`2.19×` at `f160→161`).

The fix didn't require a heavier architecture or an autoregressive rewrite — it needed **Overlapping MultiDiffusion Latent Co-Denoising**:

1. **One shared noise canvas** across the full sequence latent timeline (`T` latent steps for arbitrary shot length), instead of per-window noise resets.
2. **Sliding 81-frame windows strided with a 5-latent (20-frame) overlap.**
3. **Step-wise latent fusion:** at *every* denoising step `t`, each window predicts its flow-matching velocity `v_w` conditioned on its own exact slice of G-buffers, and overlapping latent frames are blended with linear feather weights *before* the scheduler advances the shared latent canvas to `t - 1`.
4. **Overlap-blended VAE decoding** across the same seams so temporal 3D convolutions in the decoder don't introduce boundary ticks either.

Because neighboring windows negotiate the exact same latent rock textures and caustic phase throughout all 40 denoising steps, the boundary ceases to exist. You can see the difference directly in the consecutive-frame pixel-difference heatmaps below:

![Consecutive frame comparison at c5 frame 160 to 161 showing Gate 2 rock-swap heatmap lighting up at 2.19x versus Gate 3 overlapping MultiDiffusion at 0.91x](/log/assets/img/noatun-g3-seam-f160-f161.jpg){: {% include image-sources.html path="/assets/img/noatun-g3-seam-f160-f161" widths="720,1088,1920" %} loading="lazy" decoding="async" width="1920" height="1080" }
*Frames 160 and 161 (1/24 s apart) across the old Window 2 → Window 3 seam, with a 3.5× amplified `|f161 − f160|` difference heatmap on the right. Top (Gate 2): the entire background rock wall flares orange (`MAE 24.57`, `2.19×` ordinary frame delta). Bottom (Gate 3): only crisp hairline edges from smooth camera parallax (`MAE 6.30`, `0.91×` ordinary frame delta).*

Across all four old window boundaries in the 15-second shark pass, the seam jump ratios dropped from **`2.68× / 2.19× / 2.07× / 1.89×`** down to **`1.08× / 0.91× / 0.81× / 0.96×`** — statistically indistinguishable from any ordinary mid-window frame.

## Widening the G-buffer contract (256 → 308 channels) and aiming at PC-Ultra

Before rendering a fresh training set, we had a real fork in the road: push the targets toward offline photorealism, or keep a tight connection to stylized game rendering and upgrade the engine target itself.

We went with **stylized PC-Ultra**. Games aren't always chasing documentary realism — and Noatun's latest `native-73` branch had just landed cleaner animated caustics, 4K shadow maps, and a 4× RGSS beauty pass (while keeping all G-buffers strictly un-antialiased at `0 px` depth mismatch so silhouettes stay razor-exact).

To actually cure Gate 2's lighting and material bugs — not merely average over them — we widened `Wan2.2-Fun-5B-Control`'s input patch embedding a second time, from **256 to 308 channels**, adding two physically grounded lanes:

- **`+48 channels` — Camera-Space Surface Normals** (VAE-encoded): gives the transformer explicit per-pixel surface orientation so it knows which faces catch overhead sun shafts, which crevices sit in shadow, and how micro-relief bends light across porous sponges and rocky overhangs.
- **`+4 channels` — Physical `metric_cue`** (bypassing the VAE completely, downsampled directly into `16×16×4` latent cells alongside our 12-channel `class_frac`):
  1. **Fixed-scale metric distance** `log1p(d) / log1p(60)` — unlike per-clip auto-normalized depth, 1 metre away and 40 metres away always map to the exact same value.
  2. **Per-pixel world water depth** `-world_y / 50` — tells the network how many metres of ocean water sit *above* each pixel, so a dive at `-32 m` knows it is deep and dim rather than drifting up to shallow-reef brightness.
  3. **Ray-to-sun alignment** — lets forward-scattered shafts and back-lit silhouettes respond cleanly to camera angle against the sun.
  4. **Terrain `sand` weight** — gives bright caustic networks an exact mask for sunlit seafloor sand without bleeding onto dark basalt boulders.

A few pragmatic engineering tweaks kept the whole training run inside one weekend's compute budget:

- **144 unique 81-frame `pc-ultra` scenes** rendered on a rolling 3-batch render → VAE-encode → disk-reclaim loop (keeping >110 GB free on the laptop), stratified across megafauna (reef sharks, great whites, hammerheads, orcas, mantas, sea turtles), kelp forests, coral walls, and **36 dedicated tropical fish tracking clips**.
- **100% start-frame dropout (`p_drop_start = 1.0`).** Since Gate 2 proved we never want a lit start frame at inference, dropping it completely during training eliminated half our local VAE encoding time and aligned 100% of gradient updates with true zero-RGB synthesis.
- **Single Colab A100-40GB fine-tune to 3,500 steps** (`3.15 s/step`, `16.1 / 40 GiB` VRAM, **`35.57` Colab units**). Held-out `c2`–`c6` validation loss dropped monotonically all the way to step 3,500 (`0.2332 → 0.1873`), and both new patch-embedding slices trained with healthy weight norms (`normal` `0.314`, `metric_cue` `0.388`) and positive ablation Δloss when zeroed. All 9 seamless co-denoised evaluation renders added **`12.56` units** — **`48.13` Colab units total**.

## The tropical fish colour stress test

Depth-guided video models love muddying small, colourful foreground objects into the dominant palette of the background. An underwater reef full of **clownfish** (bright orange and white stripes with crisp black borders), **yellow tangs**, **royal blue tangs** (cobalt bodies with golden tails), and **banded butterflyfish** is an unforgiving test of whether the model is genuinely reading your unlit albedo and class-fraction buffers pixel by pixel.

We locked out a brand-new 10-second (241-frame) multi-species reef tour — **`c6-tropical-reef`** — spanning bright sandy shallows, a multi-species school crossing, a sun-to-shadow coral wall transition, and dappled kelp light.

Drag the slider below from raw **Unlit Albedo** (zero lighting, zero fog, zero caustics) across to **Stage 3 Neural**, or switch the left layer to **Engine PC-Ultra** to check how tightly the synthesized reef tracks the rasterized ground truth:

<figure class="cmp" data-cmp-key="reef-c6">
  <div class="cmp-bar">
    <div class="cmp-tabs">
      <span class="cmp-lbl">Left:</span>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g3-c6-albedo.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c6-albedo" widths="720,1080,1296" alternative=true %} data-label="INPUT · Unlit Flat Albedo" data-key="albedo">Unlit Albedo</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c6-engine.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c6-engine" widths="720,1080,1296" alternative=true %} data-label="ENGINE · PC-Ultra GT" data-key="engine">Engine PC-Ultra</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c6-normal.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c6-normal" widths="720,1080,1296" alternative=true %} data-label="INPUT · Camera Normals" data-key="normals">Camera Normals</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c6-class.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c6-class" widths="720,1080,1296" alternative=true %} data-label="INPUT · Semantic Class IDs" data-key="class">Semantic Class</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="48">
    <img src="/log/assets/img/noatun-g3-c6-neural.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c6-neural" widths="720,1080,1296" %} loading="lazy" decoding="async" width="1296" height="720" alt="Stage 3 pure neural render of yellow tangs, clownfish, and royal blue tangs swimming over sunlit sand caustics">
    <img class="cmp-before" src="/log/assets/img/noatun-g3-c6-albedo.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c6-albedo" widths="720,1080,1296" %} loading="lazy" decoding="async" width="1296" height="720" alt="Unlit flat albedo input for the multi-species tropical reef frame">
    <span class="cmp-tag left">INPUT · Unlit Flat Albedo</span>
    <span class="cmp-tag right">STAGE 3 NEURAL · Zero Lit RGB</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Compare unlit G-buffers and Stage 3 neural render on the tropical fish reef" aria-valuemin="0" aria-valuemax="100" aria-valuenow="48">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg>
    </div>
  </div>
  <figcaption>Held-out Clip 6, frame 48. Yellow tangs (left), orange-and-white clownfish (centre), and cobalt royal blue tangs (right) all stay locked to their exact silhouettes and hues while the network synthesizes volumetric water fog, attenuation, shadows, and sand caustics from scratch.</figcaption>
</figure>

Notice what happens as the fish swim deeper into kelp forest shadow near the end of the 10-second clip (`f230`):

![Banded butterflyfish swimming through dappled kelp forest light in Clip 6 frame 230 comparing PC-Ultra engine ground truth against Stage 3 neural output alongside all five live unlit G-buffer inputs](/log/assets/img/noatun-g3-c6-butterfly-5buf.jpg){: {% include image-sources.html path="/assets/img/noatun-g3-c6-butterfly-5buf" widths="720,1088,1920" %} loading="lazy" decoding="async" width="1920" height="1080" }
*Clip 6, frame 230 (banded butterflyfish in kelp forest dappled light). Top: Engine PC-Ultra ground truth vs. Stage 3 pure neural render. Bottom: the exact five runtime G-buffer feeds handed to the 308-channel model.*

Across **1.14 million foreground fish pixels** in `c6` (evaluated at `s1.0 cfg1`), every single species stayed cleanly separated with zero cross-species hue bleed: **Royal Blue Tang** median `ΔE76 = 13.3`, **Banded Butterflyfish `14.4`**, **Yellow Tang `16.5`**, and **Clownfish `17.7`** (`14.85` overall median; full-frame `c6` LPIPS `0.312`, frame-mean `ΔE00 = 2.71`, and `0.2%` invented open water).

## Curing Gate 2's two worst failure modes

Even more satisfying than the new tropical fish shot is sliding Gate 2 directly against Gate 3 on the two clips that hurt us most last week.

### 1. Close-up barrel sponge (`c4`): normals + metric distance kill pink drift

In Gate 2, `c4` was the poster child for missing lighting context: the close-up lavender-purple barrel sponge drifted into flat bubblegum pink (`frame-mean ΔE00 = 25.80`) and lost its porous 3D surface shading. With camera-space normals and fixed-scale metric distance in Gate 3, frame colour error drops **3.8×** (`25.80 → 6.85`), LPIPS falls from `0.518 → 0.393`, depth-edge recall climbs to `κ@2 = 0.87`, and sharp caustic ripples appear across the seafloor sand:

<figure class="cmp" data-cmp-key="sponge-c4">
  <div class="cmp-bar">
    <div class="cmp-tabs">
      <span class="cmp-lbl">Left:</span>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g3-c4-gate2.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c4-gate2" widths="720,1080,1296" alternative=true %} data-label="GATE 2 · Pink Drift" data-key="gate2">Gate 2</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c4-engine.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c4-engine" widths="720,1080,1296" alternative=true %} data-label="ENGINE · PC-Ultra GT" data-key="engine">Engine PC-Ultra</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c4-normal.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c4-normal" widths="720,1080,1296" alternative=true %} data-label="INPUT · Camera Normals" data-key="normals">Camera Normals</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="50">
    <img src="/log/assets/img/noatun-g3-c4-gate3.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c4-gate3" widths="720,1080,1296" %} loading="lazy" decoding="async" width="1296" height="720" alt="Stage 3 neural render of the close-up purple barrel sponge with crisp 3D porous surface relief and sunlit sand caustics">
    <img class="cmp-before" src="/log/assets/img/noatun-g3-c4-gate2.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c4-gate2" widths="720,1080,1296" %} loading="lazy" decoding="async" width="1296" height="720" alt="Gate 2 neural render of the same barrel sponge showing flat pink colour drift">
    <span class="cmp-tag left">GATE 2 · Pink Drift</span>
    <span class="cmp-tag right">GATE 3 · +Normals +Metric Cue</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Compare Gate 2 and Gate 3 on the close-up barrel sponge" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg>
    </div>
  </div>
  <figcaption>Held-out Clip 4, frame 60. Drag across the foreground barrel sponge to see camera-space normals and fixed-scale metric depth recover porous 3D relief and correct underwater colour absorption.</figcaption>
</figure>

### 2. Deep-water shark pass at `-32 m` (`c3`): world water depth restores the abyss

In Gate 2, the deep shark pass sat thirty-two metres below the surface, yet the model had no way to know that from viewer-relative depth alone — so it lifted the whole canyon into a bright, chalky, flickering midday reef (`LPIPS 0.507`, `ΔE00 21.87`, `f2f MAE 13.13`).

Feeding per-pixel world water depth (`-world_y / 50`) straight into `metric_cue` changed the entire atmosphere of the shot. LPIPS plunges by **`−0.179`** (`0.507 → 0.328`), low-pass colour drift drops `21.87 → 14.86`, and frame-to-frame temporal flicker drops **3×** (`13.13 → 4.40`):

<figure class="cmp" data-cmp-key="deep-c3">
  <div class="cmp-bar">
    <div class="cmp-tabs">
      <span class="cmp-lbl">Left:</span>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g3-c3-gate2.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c3-gate2" widths="720,1080,1296" alternative=true %} data-label="GATE 2 · Bright / Milky" data-key="gate2">Gate 2</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c3-engine.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c3-engine" widths="720,1080,1296" alternative=true %} data-label="ENGINE · PC-Ultra GT" data-key="engine">Engine PC-Ultra</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g3-c3-depth.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c3-depth" widths="720,1080,1296" alternative=true %} data-label="INPUT · Planar Depth" data-key="depth">Planar Depth</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="50">
    <img src="/log/assets/img/noatun-g3-c3-gate3.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c3-gate3" widths="720,1080,1296" %} loading="lazy" decoding="async" width="1296" height="720" alt="Stage 3 neural render of the deep shark pass at minus 32 metres showing restored deep blue-teal ocean mood">
    <img class="cmp-before" src="/log/assets/img/noatun-g3-c3-gate2.jpg" {% include image-sources.html path="/assets/img/noatun-g3-c3-gate2" widths="720,1080,1296" %} loading="lazy" decoding="async" width="1296" height="720" alt="Gate 2 neural render of the deep shark pass lifted too bright and chalky">
    <span class="cmp-tag left">GATE 2 · Bright / Milky</span>
    <span class="cmp-tag right">GATE 3 · -32m Water-Depth Cue</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Compare Gate 2 and Gate 3 on the deep minus 32 metre shark pass" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg>
    </div>
  </div>
  <figcaption>Held-out Clip 3, frame 60 (−32 m). Dragging across shows how per-pixel world water depth restores deep atmospheric absorption and suppresses Gate 2's chalky green-cyan lift.</figcaption>
</figure>

## The full Gate 2 → Gate 3 scorecard

Every single clip was scored with the **frozen, untouched Gate 2 evaluation harness** (`eval_gate2.py`) across 100% held-out camera paths (`c1`–`c6`, 1,086 frames total, zero lit start frame, `864×480` @ 24 fps):

| Held-Out Clip | Gate 2 (`3-buf`) | Gate 3 `s0.8 cfg6` | Gate 3 `s1.0 cfg1` | Headline Win |
|---|---|---|---|---|
| **`c5` Shark 15s (361f)** | LPIPS `0.444` · seams `2.68× / 2.19× / 2.07× / 1.89×` | LPIPS **`0.358`** · seams **`1.08× / 0.91× / 0.81× / 0.96×`** | LPIPS **`0.307`** · f2f **`4.90`** | All 4 window seams gone + crisp dorsal caustics |
| **`c6` Tropical Reef 10s (241f)** | *(new Stage 3 test)* | LPIPS **`0.328`** · `ΔE_fm 4.50` | LPIPS **`0.312`** · `ΔE_fm 2.71` | 4 species locked (`1.14M` fish px median `ΔE76 13.3–17.7`) |
| **`c4` Sponge Close-Up (121f)** | LPIPS `0.518` · `ΔE_fm 25.80` · `κ@2 0.83` | LPIPS **`0.393`** · `ΔE_fm 6.85` · `κ@2 0.87` | — | **3.8×** lower colour error + crisp 3D porous relief |
| **`c3` Deep Shark `-32m` (121f)** | LPIPS `0.507` · `ΔE00 21.87` · f2f `13.13` | LPIPS **`0.413`** · f2f **`7.38`** | LPIPS **`0.328`** · `ΔE00 14.86` · f2f **`4.40`** | **3×** smoother temporal stability + deep-water mood |
| **`c1` Kelp Swim (121f)** | LPIPS `0.436` · `κ@2 0.49` · inv `0.7%` | LPIPS **`0.390`** · `κ@2 0.72` · inv **`0.0%`** | — | Zero invented water + sharp sand caustics |
| **`c2` Coral Pan (121f)** | LPIPS `0.396` · `κ@2 0.43` | LPIPS **`0.369`** · `κ@2 0.81` | — | Nearly doubled geometry recall + shadow contrast |

## What still has room to grow (and where Stage 4 goes)

Stage 3 closed every single item on Gate 2's bug list, and every held-out clip improved across LPIPS, colour accuracy, geometry recall, and temporal stability — for under 50 Colab units on a single GPU. Still, looking closely at 1:1 crops surfaces three clear next frontiers:

1. **The `cfg6` vs. `cfg1` sharpness-versus-colour trade-off.** At `s1.0 cfg1`, per-frame colour accuracy and temporal smoothness are uncanny (`c5` f2f MAE `4.90` vs. engine `4.94`; `c6` frame `ΔE00 2.71`), but fine high-frequency highlights soften slightly. At `s0.8 cfg6` (which we used for the shark and tropical fish cuts in the showreel), dorsal caustics and fish stripe borders snap into razor focus — at the cost of pushing bright yellow and orange fish slightly hotter than ground truth. Combining perceptual/frequency losses or CFG-distilling the LoRA should capture both at once.
2. **Real-time streaming is still the big bridge.** Everything here is offline 40-step bidirectional co-denoising. Now that the 308-channel G-buffer contract is rock-solid and seam-free, causal attention + 4-step trajectory distillation (à la CausVid / Self-Forcing) and a fast tiny latent decoder are the real engineering challenge to turn this into an interactive 30–60 fps viewport.
3. **Breaking past the rasterizer's ceiling.** Right now we proved the network can faithfully reproduce stylized PC-Ultra shading from raw unlit buffers — including crisp moving tropical fauna and deep-water physics. That means the contract is ready for genuine **target swaps**: offline path-traced caustics and volumetric scattering, or completely different artistic styles (painterly watercolour, 16 mm film stock, cel-shaded reef) shipped as drop-in weight files over the exact same deterministic Rust engine.

Deterministic geometry in the engine. Neural light transport in the weights — and finally, not a single seam left in sight.

<script defer src="/log/assets/js/compare.js"></script>
