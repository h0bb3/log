# AGENTS.md — h0bb3/log

Project facts and non-obvious design decisions for agents working in this repository.

## Publicering

- **Merga och pusha utan att fråga:** Färdigt och testat arbete mergas till `main` och pushas av agenten utan att fråga först, så att GitHub Pages publicerar till `https://h0bb3.github.io/log`. Användaren granskar efteråt.
- **Kontrollera mot den publicerade sidan:** Verifieringen görs mot den faktiskt publicerade sidan över HTTPS när GitHub Pages-bygget är klart (inte bara lokalt).
- **Spridning i användarens namn kräver användarens ja:** Inlägg eller utskick som sprids vidare i användarens namn — till exempel sociala medier, YouTube eller mejl — kräver alltid användarens godkännande innan de skickas.
- **Varför:** För användaren är ett arbete i den egna loggen inte klart förrän det är pushat och publicerat; hen vill slippa hålla reda på väntande publiceringar och granskar hellre resultatet live, eftersom ändringar på den egna statiska sidan lätt går att justera eller backa i efterhand. Extern spridning i användarens namn går däremot inte att göra ogjord och måste därför godkännas först. Reglerna dokumenteras i `AGENTS.md` så att även agenter utanför circus följer dem.

## Repository & Publishing Facts

- **Active checkout on homarchy:** `~/projects/github/h0bb3/log` (`git@github.com:h0bb3/log.git`). Note that `~/projects/code/log_blog` is an older checkout (stale from Jan 2026); do not use it for new work.
- **GitHub Pages root:** `docs/` is published via Jekyll at `https://h0bb3.github.io/log` (`baseurl: /log` in `docs/_config.yml`).
- **Front-page projects:** Listed in `docs/_data/projects.yml` and rendered as a 4-column bento grid in `docs/index.html` + `docs/assets/css/log.css`. Tile 1 is `.feature` (2×2), tile 2 spans 2 columns, and a lone 5th tile spans the full row. Note that `p.url` in `projects.yml` is emitted verbatim (not passed through `relative_url`), whereas `p.image` and `p.post` use `relative_url`.
- **Self-contained apps in `docs/`:** Standalone HTML apps without YAML front matter (e.g. `docs/wingsuit/index.html`, `docs/assets/wasm-demos/*/index.html`) are copied verbatim by Jekyll and served under `/log/<path>/`.
- **Pre-existing local untracked files:** `docs/assets/vid/iron-tide-reel.mp4` and `docs/assets/vid/irontide-sailing-poster.jpg` may exist locally untracked; do not stage or commit large video files into git history.

## Cliffwing (`docs/wingsuit/index.html`) Decisions & Invariants

- **Single-file, zero external resources:** Everything (WebGPU desktop engine, WebGL2 Quest VR engine, pre-baked 256×256 procedural detail texture, 6-ring terrain clipmap, sky/clouds, fjord water, streaming conifer forest, sky rings, wingsuit arms/trails, WebAudio wind synthesis, WebXR + desktop/gamepad fallback) lives in one self-contained HTML file with zero external URLs or libraries.
- **Dual-backend rendering (measured on real Quest 3 Adreno 740):**
  - **Desktop:** WebGPU (`rgba16float` HDR + discreet peripheral radial motion blur + ACES filmic tone map).
  - **VR (Meta Quest Browser):** Proven single-pass WebGL2 `XRWebGLLayer` (`framebufferScaleFactor: 0.78`, `antialias: true` on-chip MSAA, `fixedFoveation = 1.0`, hollow-ring comfort vignette skipping the center 70% of pixels, zero offscreen resolve). Real Quest 3 measurements showed Quest Browser 157's WebGPU `XRGPUBinding` lacked fixed foveation (`Fov=0`) and took ~17 ms stereo vs **8.59 ms stereo** (`~6 ms` with hardware FFR) on WebGL2 for locked 72 Hz with headroom.
  - **Lazy WebGL2 context init:** `#xrgl` WebGL2 context is created lazily on VR entry (or WebGPU fallback), never eagerly alongside `#gfx` WebGPU on desktop, avoiding ANGLE/Vulkan dual-context conflicts in Chromium.
  - **Vertex-shader terrain normals + pre-baked detail texture:** Terrain normals and 2-tap macro canyon shadows are computed per vertex; the fragment shader performs only 2 bilinear detail-texture lookups (eliminating ~110 per-pixel noise ops and speeding up Adreno 740 stereo rendering by >7×).
- **Strict VR horizon-stability invariant (Noatun t75 safeguard):** The XR rig state has ONLY `{ x, y, z, yaw }` — never pitch or roll. `buildLevelRigMatrix` composes strictly `Translate(x, y, z) * RotateY(yaw)`, so world up `(0, 1, 0)` stays invariant across steep dives, max banks, soft crashes, and restarts. Head pose (`XRView.transform`) drives only the user's eye cameras and NEVER affects flight physics or rig yaw.
- **VR controls & onboarding:** Supports both Quest controllers (`gripSpace` / `targetRaySpace` + gamepad buttons/haptics) and Quest hand tracking (`hand.get('wrist')`). Airplane-roll tilt of both hands carves left/right (with deadzone, quadratic S-curve, and exponential damping); pulling hands toward chest dives steeply; stretching arms wide flares/levels out; B/Y toggles the comfort vignette. A diegetic 3D briefing board on the launch cliff shows a live interactive arm-pose gauge before jumping, and sculpted 3D wingsuit wings stay visible in the VR field of view.
- **CPU/GPU terrain parity:** JavaScript, WGSL, and GLSL ES 3.00 share the exact same 32-bit integer hash (`hash2u`) and `terrainHeight(x, z)` math so physics, proximity probes, forest placement, and ring altitudes match the GPU clipmap without drift.
- **Local & Quest testing:** WebGPU and WebXR require a secure context (`http://localhost` / `http://127.0.0.1` on desktop, or HTTPS / `adb reverse` on Quest). On homarchy, port `8080` may be occupied by Docker, so serve `docs/` on `127.0.0.1:8765` and map via `~/Android/Sdk/platform-tools/adb reverse tcp:8080 tcp:8765` for `http://localhost:8080/wingsuit/` on Quest. Remote profiling uses `adb forward tcp:9222 localabstract:chrome_devtools_remote`.
