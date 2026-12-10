# AGENTS.md — h0bb3/log

Project facts and non-obvious design decisions for agents working in this repository.

## Repository & Publishing Facts

- **Active checkout on homarchy:** `~/projects/github/h0bb3/log` (`git@github.com:h0bb3/log.git`). Note that `~/projects/code/log_blog` is an older checkout (stale from Jan 2026); do not use it for new work.
- **GitHub Pages root:** `docs/` is published via Jekyll at `https://h0bb3.github.io/log` (`baseurl: /log` in `docs/_config.yml`).
- **Front-page projects:** Listed in `docs/_data/projects.yml` and rendered as a 4-column bento grid in `docs/index.html` + `docs/assets/css/log.css`. Tile 1 is `.feature` (2×2), tile 2 spans 2 columns, and a lone 5th tile spans the full row. Note that `p.url` in `projects.yml` is emitted verbatim (not passed through `relative_url`), whereas `p.image` and `p.post` use `relative_url`.
- **Self-contained apps in `docs/`:** Standalone HTML apps without YAML front matter (e.g. `docs/wingsuit/index.html`, `docs/assets/wasm-demos/*/index.html`) are copied verbatim by Jekyll and served under `/log/<path>/`.
- **Pre-existing local untracked files:** `docs/assets/vid/iron-tide-reel.mp4` and `docs/assets/vid/irontide-sailing-poster.jpg` may exist locally untracked; do not stage or commit large video files into git history.

## Cliffwing (`docs/wingsuit/index.html`) Decisions & Invariants

- **Single-file, zero external resources:** Everything (WebGPU pipelines, WGSL shaders, 7-ring terrain clipmap, sky/clouds, fjord water, streaming conifer forest, sky rings, wingsuit arms/trails, WebAudio wind synthesis, WebXR + desktop/gamepad fallback) lives in one self-contained HTML file with zero external URLs or libraries.
- **Strict VR horizon-stability invariant (Noatun t75 safeguard):** The XR rig state has ONLY `{ x, y, z, yaw }` — never pitch or roll. `buildLevelRigMatrix` composes strictly `Translate(x, y, z) * RotateY(yaw)`, so world up `(0, 1, 0)` stays invariant across steep dives, max banks, soft crashes, and restarts. Head pose (`XRView.transform`) drives only the user's own eye cameras and NEVER affects flight physics or rig yaw.
- **VR controls:** Supports both Quest controllers (`gripSpace` / `targetRaySpace` + gamepad buttons/haptics) and Quest hand tracking (`hand.get('wrist')`). Arm span controls wing spread (arms out = glide/flare, tucked in = fast dive); tilting hand heights carves left/right; B/Y toggles the high-speed comfort vignette.
- **WebXR + WebGPU binding:** Requests an `xrCompatible` adapter at startup and opens `'immersive-vr'` with `requiredFeatures: ['webgpu']`, `optionalFeatures: ['local-floor', 'hand-tracking']`, using `XRGPUBinding` + `createProjectionLayer` + `updateRenderState({ layers })`. Stereo rendering uses a 2-slot 512-byte-aligned dynamic uniform buffer and `rgba8unorm` per-eye scene targets in XR (cutting mobile Quest tile bandwidth in half vs desktop `rgba16float` HDR) for 72–90 fps at ~10 draw calls per eye.
- **CPU/GPU terrain parity:** Both JavaScript and WGSL share the exact same 32-bit integer hash (`hash2u`) and `terrainHeight(x, z)` math so physics, proximity probes, forest placement, and ring altitudes match the GPU clipmap without drift.
- **Local & Quest testing:** WebGPU and WebXR require a secure context (`http://localhost` / `http://127.0.0.1` on desktop, or HTTPS / `adb reverse` on Meta Quest Browser v156+). Automated verification via headless Playwright Chromium uses `--enable-unsafe-webgpu --enable-features=Vulkan --use-gl=angle --use-angle=vulkan --ignore-gpu-blocklist`.
