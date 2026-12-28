---
layout: post
title: "One Engine, Four Worlds: Swapping Art Direction with a Single Weight File"
description: "Exporting five raw, unlit geometry buffers from a deterministic Rust engine into a 308-channel video diffusion model — and transforming the exact same ocean into Stylized 3D, Bioluminescent Abyss, Painterly Gouache, or Graphic Novel Ink by swapping one 558 MB adapter."
date: 2026-12-10 15:30:00 +0100
image: assets/img/noatun-g4-hero-split.jpg
tags: [ai, neural-rendering, diffusion, gamedev, rust, bevy, research]
series: noatun-neural
---

What if a game engine stopped rendering light altogether — and swapping a single weight file completely changed the art style?

In this experiment, our custom deterministic Rust engine (**Noatun**) outputs only **five raw, unlit geometry buffers**: planar depth, flat albedo colour, camera-space surface normals, semantic class masks, and physical water depth. Zero lights, zero shadows, and zero water shaders leave the engine at runtime. Every reflection, caustic ripple, brushstroke, and glowing coral frond is synthesized purely by a neural renderer reading those unlit buffers.

In earlier posts we taught a 308-channel diffusion transformer to read those buffers cleanly and eliminate temporal window seams ([teaching a diffusion model to read a G-buffer](/log/2026/12/03/teaching-a-diffusion-model-to-read-a-g-buffer.html), [seamless 6-buffer rendering](/log/2026/12/07/noatun-neural-stage-3-seamless-g-buffer-rendering.html)). That proved neural rendering could match our stylized 3D baseline. Now comes the real payoff: if the game engine never touches lighting or materials, **can art direction itself become a drop-in `558 MB` weight file?**

{% include youtube.html id="F2dE0ALp2qs" title="One Engine, Four Worlds: Swapping Art Direction with One Weight File" poster="/assets/img/noatun-g4-hero-split.jpg" width=1280 height=720 %}

*Full standalone 1440p showcase ([watch on YouTube](https://youtu.be/F2dE0ALp2qs)): five unlit buffers driving four worlds in sync across a 15-second seamless shark pass, pixel-locked tropical reef wipes, full-screen 1440p beauty cuts, and four distinct atmospheres thirty-two metres down.*

Before getting into how the models were trained, drag the slider below on a held-out tropical reef frame. You can swap **both sides independently** — compare the raw unlit albedo or surface normals directly against any world, or wipe **Painterly Gouache** straight across **Bioluminescent Abyss** and **Graphic Novel Ink** to see every clownfish, yellow tang, and royal blue tang stay locked to the exact same pixels.

<figure class="cmp" data-cmp-key="reef-c6">
  <div class="cmp-bar">
    <div class="cmp-tabs" data-side="left">
      <span class="cmp-lbl">Left:</span>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g4-c6-albedo.jpg" data-label="INPUT · Unlit Flat Albedo" data-key="albedo">Unlit Albedo</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c6-normal.jpg" data-label="INPUT · Camera Normals" data-key="normals">Normals</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c6-pcultra.jpg" data-label="WORLD 1 · Stylized 3D" data-key="stylized">Stylized 3D</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c6-biolum.jpg" data-label="WORLD 2 · Bioluminescent Abyss" data-key="biolum">Bioluminescent</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c6-ghibli.jpg" data-label="WORLD 3 · Painterly Gouache" data-key="gouache">Gouache</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c6-moebius.jpg" data-label="WORLD 4 · Graphic Novel Ink" data-key="ink">Ink</button>
    </div>
    <div class="cmp-tabs" data-side="right">
      <span class="cmp-lbl">Right:</span>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c6-pcultra.jpg" data-label="WORLD 1 · Stylized 3D" data-key="stylized">Stylized 3D</button>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g4-c6-biolum.jpg" data-label="WORLD 2 · Bioluminescent Abyss" data-key="biolum">Bioluminescent</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c6-ghibli.jpg" data-label="WORLD 3 · Painterly Gouache" data-key="gouache">Gouache</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c6-moebius.jpg" data-label="WORLD 4 · Graphic Novel Ink" data-key="ink">Ink</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="46">
    <img class="cmp-after" src="/log/assets/img/noatun-g4-c6-biolum.jpg" alt="Bioluminescent Abyss neural render of yellow tangs, clownfish, and royal blue tangs glowing against a pitch-black ocean">
    <img class="cmp-before" src="/log/assets/img/noatun-g4-c6-albedo.jpg" alt="Raw unlit flat albedo buffer from the deterministic Rust engine">
    <span class="cmp-tag left">INPUT · Unlit Flat Albedo</span>
    <span class="cmp-tag right">WORLD 2 · Bioluminescent Abyss</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Compare raw unlit buffers and all four neural worlds on the tropical reef frame" aria-valuemin="0" aria-valuemax="100" aria-valuenow="46">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg>
    </div>
  </div>
  <figcaption>Held-out tropical reef tour, frame 48. Zero lit RGB leaves the engine: pick any combination of Left and Right layers to inspect how yellow tangs, clownfish, and royal blue tangs stay pixel-locked across four completely different worlds.</figcaption>
</figure>

## How one geometry stream feeds four worlds

The architecture keeps a strict wall between **world simulation** and **visual rendering**:

![Five raw unlit geometry buffers exported by Noatun feeding four distinct neural worlds](/log/assets/img/noatun-g4-how-it-works.jpg){: loading="lazy" decoding="async" width="1600" height="900" }
*The exact runtime contract: five un-antialiased, unlit G-buffers leave the deterministic Rust engine and pass into one frozen 5-billion-parameter video diffusion backbone. Swapping a single `558.4 MB` adapter file switches the entire rendered world.*

- **Frozen backbone:** `Wan2.2-Fun-5B-Control` (`5.00B` frozen parameters across 30 transformer blocks).
- **One drop-in style file (`lora_ext.safetensors`):** **`558.43 MB`** exact on disk (`139.6M` trainable parameters = `2.79%` of the backbone) combining a rank-64 LoRA (`137.6M` params) with a widened 160-channel G-buffer patch embedding (`1.97M` params).
- **308 input channels, zero lit RGB:** noisy latent (`48`) + depth (`48`) + mask (`4`) + permanently zeroed start-frame RGB (`48`, `p_drop_start = 1.0`) + unlit albedo (`48`) + semantic class IDs (`48`) + per-cell class fractions (`12`) + camera-space normals (`48`) + physical water-depth & terrain cues (`4`).
- **Bit-exact G-buffer reuse:** every single control tensor (`depth`, `albedo`, `class`, `class_frac`, `normal`, `metric_cue`) is verified bit-identical (`torch.equal == True`) across all four worlds. Not a single line of Rust engine code or G-buffer export changes when adding a new art style.

The four target worlds were chosen to push the renderer in opposite visual directions:

1. **Stylized 3D** — sunlit ocean caustics, crisp shadows, and volumetric cyan god-rays (our existing PC-Ultra baseline).
2. **Bioluminescent Abyss** — pitch-black deep water where corals, sponges, and reef fish emit their own neon glow while keeping true species colours.
3. **Painterly Gouache** — warm emerald-and-gold sunlit impasto brushwork with zero dark outlines.
4. **Graphic Novel Ink** — Moebius-inspired warm parchment wash with crisp sepia contour lines and hand-inked crosshatching.

## Why naive style transfer collapsed — and what actually worked

Training a G-buffer neural renderer for a new art style requires paired training videos: the exact pixel-aligned G-buffers from the engine paired with stylized target frames that match every silhouette and moving fin. Because we didn't want to write three brand-new raster shader pipelines in Rust just to prove the concept, we needed a fast, pixel-faithful **synthetic teacher pipeline** to restyle 80 short 81-frame engine clips per world.

We ran three tiny, cheap pilot experiments on a single Colab L4 (`5.53` Colab units total, `108` minutes combined) before touching the 80-scene production set — and the first two failed in really instructive ways.

1. **Pilot 1 — Naive video-to-video restyling (`2.83` units):** Feeding our lit Stylized 3D clips straight into video SDEdit (`σ = 0.84`) failed badly on illustrated worlds. Both **Painterly Gouache** and **Graphic Novel Ink** collapsed right back toward washed-out cyan ocean water — sitting just **`6.35` L1 apart** (out of 255) on the tropical reef frame, with clownfish hues drifting `154°–155°` into muddy teal. Trying to force ink lines via a deterministic Sobel edge seed spiked temporal jitter (`1.76×` motion). Only **Bioluminescent Abyss** succeeded cleanly right away, because a deterministic emissive dark-water grade gave video diffusion an unambiguous starting point (`σ = 0.68`, later tuned to emit `0.95` to cut yellow-tang highlight clipping from `84.8% → 38.1%`).
2. **Pilot 2 — Depth-locked SDXL keyframes (`1.45` units):** To escape the cyan gravity well, we switched the illustrated teachers to **SDXL + Depth ControlNet** on the first and last frames (`f000` and `f080`), then let `Wan2.2` propagate those keyframes across the clip using depth (`σ = 1.0`). Instant breakthrough in style separation (`L1 ≥ 34.9` across every pair!) — *but* two new failure modes showed up immediately:
   - High SDXL denoising strength (`0.76–0.80`) hallucinated objects that weren't in the engine's geometry (a phantom scuba diver on the reef, brick masonry textures on basalt boulders, and a purple cartoon shark).
   - Pure unanchored propagation (`σ = 1.0`) forgot the colours of fish that swam into frame *between* `f000` and `f080` (`111°–116°` hue drift on Gouache, and a wild `3.74×` frame-to-frame shimmer on Ink).
3. **Pilot 2.5 — The hybrid lock (`1.25` units):** We solved both bugs at once by combining three small changes:
   - Start from a **zero-outline colour-graded deterministic seed** (warm sunlit emerald for Gouache; warm cream parchment for Ink) so the diffusion model never has to fight cyan water.
   - Tighten SDXL + Depth ControlNet (`strength = 0.62–0.65`, `ControlNet = 0.80`, anti-hallucination negatives) so silhouettes lock hard to geometry.
   - Anchor `Wan2.2` I2V+Depth propagation gently back to the colour-graded seed at **`σ = 0.88`** so every fish entering mid-clip keeps its exact species hue.

That locked **zero hallucinations** across all 12 keyframes and 6 pilot clips, slashed Graphic Novel Ink's shark motion jitter from **`3.74× → 1.14×`**, cut clownfish and yellow-tang hue errors by more than **`100°`** (`4.0°–9.1°`), and kept every pair of worlds at least **`40.9` L1 apart**.

![Visual evolution from early style collapse through hybrid depth-locked teacher to final zero-RGB student render](/log/assets/img/noatun-g4-pilot-evolution.jpg){: loading="lazy" decoding="async" width="1600" height="846" }
*The same held-out tropical reef frame across all three stages. Left: naive video restyling collapsed Gouache and Ink into nearly identical cyan frames (`L1 = 6.35`). Centre: the hybrid depth-locked teacher unlocked lush emerald impasto and sepia parchment (`L1 ≥ 40.9`). Right: the final zero-RGB neural student — notice how Graphic Novel Ink actually **surpassed its own teacher**, recovering crisp white clownfish stripes straight from the engine's unlit albedo buffer.*

Look closely at the bottom-right panel above — that was one of the best surprises of the whole run. In the teacher frames, SDXL's warm parchment wash often tinted the clownfish stripes slightly orange. Once we trained our zero-RGB student directly on the unlit albedo buffer across 80 scenes, the transformer generalized across the whole dataset and **recovered crisp white clownfish stripes with clean ink borders** (`1.5°` hue error vs. unlit albedo) — beating the very teacher that trained it.

## Warm-starting three new worlds in 1,800 steps each

With the teacher recipe locked, we generated **88 stylized clips per world** (`80` stratified training scenes + `8` held-out validation scenes, `81` frames each at `864×480`, `24 fps`) covering 24 tropical fish tracking clips, 14 wide reefs, 14 reef sharks, 8 great whites, 7 hammerheads, 6 orcas, 4 manta rays, and 3 sea turtles.

Rather than training every art style from random weights, we **warm-started directly from our `558.4 MB` Stylized 3D adapter** (`step 3,500`):

- Copy the trained weights, strip the `1.12 GB` AdamW optimizer moments down to a clean `8.9 KB` state reset to `step = 0`, and fine-tune for **`1,800` steps** (`lr = 1e-4`, `p_drop_start = 1.0`).
- Because the warm-started model already knows how to read depth, surface normals, semantic class fractions, and physical water depth, all three worlds converged cleanly and hit their **lowest held-out validation loss right at step `1,800`**:
  - **Bioluminescent Abyss:** `0.4775 → 0.1804` (`2h 03m` on A100, `3.10 s/step`, `19.77` units)
  - **Graphic Novel Ink:** `0.5287 → 0.2220` (`7h 55m` on L4, `13.60 s/step`, `21.44` units)
  - **Painterly Gouache:** `0.3709 → 0.2375` (`7h 48m` on L4, `13.57 s/step`, `21.26` units)

### Dropping CFG cut render cost in half — and improved quality

At inference time, we discovered something counterintuitive: running with **classifier-free guidance turned off (`CFG = 1`, full strength `1.0`)** beat `CFG = 6` across **every single new world** on temporal smoothness, edge lock, and clownfish/tang colour accuracy — while cutting render time and GPU cost strictly in **half** (one forward pass per denoising step instead of two).

Why? In ordinary text-to-video diffusion, CFG has to push a weak text prompt hard enough to shape geometry and colour. Here, **308 channels of explicit per-pixel G-buffers** already specify where every fin, coral branch, surface normal, and colour stripe sits — so high CFG only amplifies high-frequency shimmer and oversaturates bright fish.

Combined with our **Overlapping MultiDiffusion Latent Co-Denoising** (shared noise canvas + 20-frame sliding window overlap blended at every denoising step), all four worlds render arbitrary 15-second shots with **zero window seams**. Drag the slider below across **frame 161 (`6.71 s`)** — dead-centre on the exact window boundary that used to trigger rock swaps — and compare any two worlds or inspect the unlit camera normals underneath:

<figure class="cmp" data-cmp-key="shark-c5">
  <div class="cmp-bar">
    <div class="cmp-tabs" data-side="left">
      <span class="cmp-lbl">Left:</span>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g4-c5-pcultra.jpg" data-label="WORLD 1 · Stylized 3D" data-key="stylized">Stylized 3D</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c5-biolum.jpg" data-label="WORLD 2 · Bioluminescent Abyss" data-key="biolum">Bioluminescent</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c5-ghibli.jpg" data-label="WORLD 3 · Painterly Gouache" data-key="gouache">Gouache</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c5-moebius.jpg" data-label="WORLD 4 · Graphic Novel Ink" data-key="ink">Ink</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c5-normal.jpg" data-label="INPUT · Camera Normals" data-key="normals">Normals</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c5-albedo.jpg" data-label="INPUT · Unlit Flat Albedo" data-key="albedo">Albedo</button>
    </div>
    <div class="cmp-tabs" data-side="right">
      <span class="cmp-lbl">Right:</span>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c5-pcultra.jpg" data-label="WORLD 1 · Stylized 3D" data-key="stylized">Stylized 3D</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c5-biolum.jpg" data-label="WORLD 2 · Bioluminescent Abyss" data-key="biolum">Bioluminescent</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c5-ghibli.jpg" data-label="WORLD 3 · Painterly Gouache" data-key="gouache">Gouache</button>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g4-c5-moebius.jpg" data-label="WORLD 4 · Graphic Novel Ink" data-key="ink">Ink</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="50">
    <img class="cmp-after" src="/log/assets/img/noatun-g4-c5-moebius.jpg" alt="Graphic Novel Ink neural render of the 15-second shark pass on frame 161">
    <img class="cmp-before" src="/log/assets/img/noatun-g4-c5-pcultra.jpg" alt="Stylized 3D neural render of the exact same shark frame">
    <span class="cmp-tag left">WORLD 1 · Stylized 3D</span>
    <span class="cmp-tag right">WORLD 4 · Graphic Novel Ink</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Compare all four worlds and unlit buffers on the 15-second shark reef pass" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg>
    </div>
  </div>
  <figcaption>Held-out 15-second shark pass, frame 161 (6.71 s). Every window boundary across all four worlds sits between <code>0.98×</code> and <code>1.02×</code> of ordinary frame motion — statistically indistinguishable from mid-window frames.</figcaption>
</figure>

## Thirty-two metres down: one depth cue, four atmospheres

One of my favourite stress tests is the held-out deep-water shark pass at **`−32 m`**. Because the engine passes per-pixel world water depth (`−world_y / 50`) directly into the 308-channel input, every adapter interprets the exact same physical depth through its own artistic lens — from deep teal scattering to midnight bioluminescence, moody green impasto paint, and muted sepia ink:

<figure class="cmp" data-cmp-key="deep-c3">
  <div class="cmp-bar">
    <div class="cmp-tabs" data-side="left">
      <span class="cmp-lbl">Left:</span>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c3-pcultra.jpg" data-label="WORLD 1 · Stylized 3D" data-key="stylized">Stylized 3D</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c3-biolum.jpg" data-label="WORLD 2 · Bioluminescent Abyss" data-key="biolum">Bioluminescent</button>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g4-c3-ghibli.jpg" data-label="WORLD 3 · Painterly Gouache" data-key="gouache">Gouache</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c3-moebius.jpg" data-label="WORLD 4 · Graphic Novel Ink" data-key="ink">Ink</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c3-depth.jpg" data-label="INPUT · Planar Depth" data-key="depth">Planar Depth</button>
    </div>
    <div class="cmp-tabs" data-side="right">
      <span class="cmp-lbl">Right:</span>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c3-pcultra.jpg" data-label="WORLD 1 · Stylized 3D" data-key="stylized">Stylized 3D</button>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/noatun-g4-c3-biolum.jpg" data-label="WORLD 2 · Bioluminescent Abyss" data-key="biolum">Bioluminescent</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c3-ghibli.jpg" data-label="WORLD 3 · Painterly Gouache" data-key="gouache">Gouache</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/noatun-g4-c3-moebius.jpg" data-label="WORLD 4 · Graphic Novel Ink" data-key="ink">Ink</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="50">
    <img class="cmp-after" src="/log/assets/img/noatun-g4-c3-biolum.jpg" alt="Bioluminescent Abyss neural render thirty-two metres below the surface">
    <img class="cmp-before" src="/log/assets/img/noatun-g4-c3-ghibli.jpg" alt="Painterly Gouache neural render of the exact same deep-water shark frame">
    <span class="cmp-tag left">WORLD 3 · Painterly Gouache</span>
    <span class="cmp-tag right">WORLD 2 · Bioluminescent Abyss</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Compare all four deep-water atmospheres at minus 32 metres" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg>
    </div>
  </div>
  <figcaption>Held-out deep-water shark pass, frame 60 (−32 m). Drag between any two worlds or inspect the raw planar depth buffer driving all four atmospheres.</figcaption>
</figure>

## Scorecard & exact compute ledger

Every number below is measured directly on the final **zero-RGB** held-out evaluation renders (`864×480` @ `24 fps`) and reconciled to our exact settled Colab balance (`896.69 → 754.70` = **`141.99` units**, `0.00` discrepancy):

| World (`558.4 MB` adapter) | Held-Out Eval Loss (`s0 → s1800`) | 15s Shark Local Seams (4 boundaries) | 15s Shark Motion (`vs GT`) | Reef Species Hue Error (`Clown / YTang / BTang / Unseen Bfly`) | Style Distance vs. Stylized 3D (`Reef L1`) |
|---|---|---|---|---|---|
| **Bioluminescent Abyss** | `0.4775 → 0.1804` | **`0.98× / 1.00× / 1.02× / 1.00×`** | `0.90×` | **`0.9° / 0.2° / 10.5° / 6.3°`** | `117.6` |
| **Graphic Novel Ink** | `0.5287 → 0.2220` | **`0.99× / 1.01× / 1.02× / 1.02×`** | `0.85×` | **`1.5° / 6.5° / 16.1° / 1.9°`** | `70.7` |
| **Painterly Gouache** | `0.3709 → 0.2375` | **`0.99× / 1.01× / 1.02× / 1.01×`** | `1.11×` | **`18.0° / 13.0° / 28.3° / 4.8°`** | `45.2` |

Across the entire 10-second tropical reef tour, **every pair of the four final zero-RGB worlds sits between `45.2` and `124.5` L1 apart** (`Stylized 3D–Gouache 45.2`, `Gouache–Ink 49.0`, `Stylized 3D–Ink 70.7`, `Biolum–Gouache 95.2`, `Stylized 3D–Biolum 117.6`, `Biolum–Ink 124.5`) — more than **7× wider separation** than our early naive video-transfer pilot (`6.35`), while keeping even an *unseen* late-clip butterflyfish species within `1.9°–6.3°` of its true unlit albedo hue.

And here is the full, honest compute bill — including one mid-training host restart (`SIGHUP`) that cost `7.99` units on Painterly Gouache before resuming cleanly on an L4:

| Phase / World | 88 Teacher Targets | 1,800-Step Warm-Start Train | 5 Seamless Renders | Total Colab Units |
|---|---|---|---|---|
| **3 Pilots (`v1 / v2 / v2.5`)** | `2.83 + 1.45 + 1.25` (L4) | — | — | **`5.53`** |
| **Bioluminescent Abyss** | `12.99` (L4 + A100) | `19.77` (A100, `2h 03m`) | `9.00` (A100) | **`41.76`** |
| **Graphic Novel Ink** | `15.41` (L4, `5h 41m`) | `21.44` (L4, `7h 55m`) | `7.55` (A100) | **`44.40`** |
| **Painterly Gouache** | `14.80` (L4, `5h 43m`) | `29.25` (`7.99` SIGHUP + `21.26` L4) | `6.25` (L4) | **`50.30`** *(net `42.31`)* |
| **Grand Total** | **`48.73`** | **`70.46`** *(net `62.47`)* | **`22.80`** | **`141.99`** *(net `134.00`)* |

End to end, building an entirely new art direction from scratch — synthetic dataset generation, warm-start adapter training, and five multi-window zero-RGB evaluation renders — costs **`~42–44` Colab units** on a single GPU.

## Honest trade-offs & what comes next

Seeing four completely different worlds lock to the same deterministic geometry stream is deeply satisfying, yet a few very real trade-offs stand out right away:

1. **This is still offline 24 fps video diffusion.** Everything in the showreel is rendered offline with 40-step bidirectional co-denoising — not yet interactive real-time gameplay. Turning this frozen 308-channel G-buffer contract into a live 30–60 fps viewport will require causal temporal attention, 4-step trajectory distillation (à la CausVid / Self-Forcing), and a much faster latent decoder.
2. **Each art style has its own temporal personality.** In dark `−32 m` water, Bioluminescent Abyss (`1.15×` GT motion) and Graphic Novel Ink (`1.19×`) stay rock-steady, whereas Painterly Gouache sits higher (`2.08×`) because visible impasto brushwork subtly "boils" frame to frame like hand-painted animation. Controlling how much living brushwork feels charming versus noisy is its own creative knob.
3. **Runtime style blending becomes trivial.** Because every world shares the exact same frozen 5B backbone and the exact same 308-channel input contract, smoothly cross-fading between two worlds as a player dives — say, morphing continuously from sunlit Stylized 3D into Bioluminescent Abyss as water depth passes `−25 m` — is literally a weighted blend of two `558 MB` adapters.

Deterministic geometry in the engine. Swappable art direction in the weights.

<script defer src="/log/assets/js/compare.js"></script>
