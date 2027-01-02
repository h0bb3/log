---
layout: post
title: "How we built a local open-source AI avatar"
description: "A fully local picture-in-picture narrator built from Chatterbox, Whisper, Ditto, MediaPipe and FFmpeg — no cloud voice or video APIs, every weird failure along the way, and the five lessons that actually mattered."
date: 2026-12-20 22:30:00 +0100
tags: [ai, open-source, python, audio, video, ffmpeg, tools]
series: ai-avatar
image: assets/img/avatar-narrator-hero.jpg
thumbnail: assets/img/avatar-narrator-thumb.webp
---

{% include youtube.html id="PrJi29ZeeNY" title="How We Built a Local Open-Source AI Avatar (And Every Weird Failure Along the Way)" poster="/assets/img/avatar-narrator-hero.jpg" width=1280 height=720 poster_widths="720,1080,1280" %}
*Ten-minute walkthrough of the stack and every weird failure along the way — narrated by the pipeline itself ([watch on YouTube](https://youtu.be/PrJi29ZeeNY)).*

I wanted a talking narrator in the corner of my YouTube walkthroughs without setting up cameras, lighting, or cloud avatar subscriptions. I gave the build one rule early on: *it is totally fine if it looks AI-generated, just do not make it ugly.* No uncanny deepfake skin, no jittery edges, no blocky yellow teeth, and no dead-eyed staring.

Over ten commits and several independent review rounds, we wired together roughly 1,200 lines of Python across four core modules (`narrator/{tts,animate,mouth_fix,compose}.py`) around five open-source rendering tools: **Chatterbox Multilingual**, **Whisper large-v3-turbo**, **Ditto**, **MediaPipe**, and **FFmpeg**. The full wrapper stack is now packaged as [avatar-narrator](https://github.com/h0bb3/avatar-narrator) under the MIT licence.

This post documents the complete architecture, the exact dependency pins that got it running on AMD ROCm 7.2, every weird failure we hit along the way — including a voice model that invented its own movie-trailer bass horn — and the five lessons worth keeping if you want to build your own.

## The stack

Everything in the rendering chain is open source and runs locally across two Linux machines (a laptop with an RTX 4050 and a shared AMD workstation with 128 GB of unified memory):

| Stage | Tool | Licence | What it does |
|---|---|---|---|
| Voice cloning | [Chatterbox Multilingual](https://huggingface.co/ResembleAI/chatterbox) | MIT | Zero-shot English voice cloning from a 50-second reference WAV (`cfg_weight=0.65`, `exaggeration=0.40`) |
| Speech QA | [Whisper large-v3-turbo](https://huggingface.co/openai/whisper-large-v3-turbo) | MIT | `faster-whisper` with `word_timestamps=True` on CPU `int8` to catch extra trailing words and trim non-speech tails |
| Face animation | [Ditto TalkingHead](https://github.com/antgroup/ditto-talkinghead) | Apache-2.0 | Drives head motion, blinks, and lip-sync directly in LivePortrait motion space without redrawing the painting |
| Mouth & teeth | [MediaPipe](https://github.com/google-ai-edge/mediapipe) + CIE Lab (`mouth_fix.py`) | Apache-2.0 (MediaPipe) + MIT (wrapper) | 245 lines of CPU math tracking the 20-point inner lip contour to fix yellowed teeth inside a feathered mask |
| Compositing | [FFmpeg](https://ffmpeg.org/legal.html) | GPL/LGPL | Antique-gold beveled medallion, sidechain music ducking, 48 kHz stereo mastering (-15.4 LUFS, -1.3 dBTP) |

## Why stylization beat photorealism

The first design choice was resisting photorealism. I already had a stylized portrait in an 18th-century oil painting look, so we screened out four alternatives before running a single benchmark:

- **SadTalker:** lower resolution, and its optional GFPGAN face enhancer pushes paintings toward blurry photography.
- **Hallo 2/3 & EchoMimic V3:** full-frame video diffusion estimated at hours per video minute on local hardware.
- **MuseTalk:** pulls in `mmcv` / `mmpose` dependencies that complicate local ROCm builds.
- **FLOAT:** carries a non-commercial, no-derivatives licence (CC BY-NC-ND 4.0).

That left two real contenders to benchmark head-to-head: **Ditto alone**, and **Ditto followed by LatentSync 1.6** for lower-face diffusion repainting.

![Zoomed comparison at 2.40 seconds showing Ditto alone with crisp oil brushwork on the left versus Ditto plus LatentSync 1.6 with a blurred chin and dark mouth cavity on the right](/log/assets/img/avatar-ditto-vs-latentsync-post.jpg){: {% include image-sources.html path="/assets/img/avatar-ditto-vs-latentsync-post" widths="720,1080,1440" %} loading="lazy" decoding="async" width="1440" height="640" }
*Frame-for-frame at 2.40 s. Ditto alone kept the painted chin and lip contours crisp; LatentSync softened the yellow teeth at an extra 46 minutes per video minute while blurring the chin and darkening the mouth interior.*

Ditto warps the source painting in LivePortrait motion space rather than repainting the canvas. It peaked at **1.48–1.49 GB VRAM** (6.4–7.1 min/min) on the laptop's RTX 4050, and averaged **~9.9 min/min** (7.2–8.2 GB peak) on the shared AMD box. LatentSync added **+46 min/min** and ~18 GB of GPU memory just to soften the brushwork. An independent Codex review compared both renders frame by frame and picked Ditto alone without hesitation.

### Three virtual environments on AMD ROCm 7.2

Putting Chatterbox, Ditto, and Whisper in one Python environment fails immediately because Chatterbox pins `numpy < 2` and `s3tokenizer == 0.2.0` (0.3 dropped `model_v2`), while Ditto runs cleanly with `numpy 2` and `mediapipe == 0.10.21` (`0.10.22+` expects `libGLESv2`, missing on headless Linux), and `faster-whisper`'s PyAV build clashed on our box.

The fix was one isolated venv per stage (`scripts/setup.sh`):

```bash
# 1. TTS (.venv-tts): torch from ROCm index, then chatterbox + s3tokenizer with --no-deps
# 2. Animation & compose (.venv): torch + mediapipe==0.10.21
# 3. ASR (.venv-asr): faster-whisper CPU int8 decoding WAVs via ffmpeg subprocess
MIOPEN_FIND_MODE=FAST ./narrate --script examples/sample_script.txt --video bg.mp4 -o out/demo.mp4
```

`MIOPEN_FIND_MODE=FAST` matters on ROCm: without it, MIOpen convolution search stalled for over 30 minutes during LatentSync testing.

## Zero-shot voice cloning (and the Swedish detour)

Before settling on the voice, we made a classic detour: the earliest local test clips included both an English demo and a Swedish demo using a Nordic reference clip. The catch was simple — I never wanted to narrate videos in Swedish.

First, I recorded 63 seconds of relaxed English speech in a quiet room on my phone with Google Recorder. A short FFmpeg wrapper (`scripts/prepare_voice.py`) applied an 80 Hz high-pass filter, trimmed leading and trailing silence, and normalized it to -18 LUFS, producing a clean **49.74-second, 24 kHz mono** reference file (kept outside git). Chatterbox Multilingual clones that voice zero-shot with no fine-tuning at all.

Once the English clone was working, we removed Swedish mode and the Nordic reference file, translated the remaining documentation to English, and wrote English-only into `AGENTS.md` as a permanent rule so every future agent sees it at startup.

Out of the box, Chatterbox's default 0.50 / 0.50 settings sounded slightly rushed and drifted from my cadence. Sweeping the weights landed on **`cfg_weight=0.65`, `exaggeration=0.40`, `seed=3`**, with 12 ms edge micro-fades between sentences and a small pronunciation lexicon (`VR -> vee-are`, `FFmpeg -> eff-eff-em-peg`, `MediaPipe -> media pipe`, `MuseTalk -> muse talk`).

## When Chatterbox hallucinated a movie-trailer bass horn

Even with convincing voice likeness, neural TTS has a sneaky failure mode: trailing hallucinations.

At first, we verified every generated sentence with Whisper `large-v3-turbo` using plain word error rate (WER). That caught garbled takes, yet short extra words tacked onto the end — "Walking.", "Um", "Apps", "Wave" — only moved WER on a 15-word sentence by 1/15 = 6.7%, slipping right underneath a 14% cutoff. Adding a trailing-token guard caught those filler words.

We thought audio was solved until I watched an earlier cut of our Dust Protocol documentary and noticed something bizarre at 04:40. Right after the sentence *"Why did that happen?"*, there was a quiet gap — and then a dramatic, rising tonal swell that sounded like a movie-trailer bass horn. In another chapter, Chatterbox invented a synth chime.

![Waveform of the isolated 3.35-second Chatterbox voice stem showing speech from 0.15 to 1.35 seconds, silence until 2.20 seconds, and the hallucinated tonal horn swell from 2.20 to 3.35 seconds](/log/assets/img/avatar-bass-horn-post.jpg){: {% include image-sources.html path="/assets/img/avatar-bass-horn-post" widths="720,1080,1440" %} loading="lazy" decoding="async" width="1440" height="760" }
*The actual isolated 3.35 s voice stem with zero music mixed in. Neither the bass horn nor the synth chime appeared in the Whisper transcript because a sound effect is not a word.*

Plain transcription cannot catch non-speech audio. The real fix was switching Whisper to **`word_timestamps=True`** so it estimates when every word ends, and checking the raw audio energy after `last_word.end`:

1. Score each take for WER, trailing filler/extra tokens (+0.60), and non-speech bursts inside &gt;0.60 s mid-sentence pauses (+0.80), retrying up to five seeds (3 to 7).
2. **Conditional tail trim:** if absolute peak exceeds 0.025 past `last_word.end + 140 ms`, or more than 350 ms of audio remains after `last_word.end`, slice cleanly at `last_word.end + 160 ms` with a 35 ms raised-cosine fade.
3. **Opening lead-in pads:** insert 0.65 s of silence before Chapter 1 (0.30 s before later chapters) so opening fade-ins never clip the first syllable.
4. **Always listen by ear.** Automated ASR still misses subtle mispronunciations (like `MediaPipe` coming out as *"Medi-appa-pipe"* or `Putting` sounding like *"Gooding"*). Auditing newly generated takes by ear before spending GPU hours on animation caught every remaining pronunciation slip.

## 245 lines of CPU math vs. 46 min/min diffusion

Once the audio was under control, the visual flaw in raw Ditto stood out immediately: blocky, amber lower teeth on wide open vowels.

![Before and after zoomed mouth frames at 1.53s, 2.23s, 2.40s and 11.00s showing raw v1 Ditto amber lower teeth on top and clean warm ivory teeth in the refined v2 render with mouth_fix.py on the bottom](/log/assets/img/avatar-mouth-fix-post.jpg){: {% include image-sources.html path="/assets/img/avatar-mouth-fix-post" widths="720,1080,1440" %} loading="lazy" decoding="async" width="1440" height="860" }
*Top row: raw v1 Ditto open vowels. Bottom row: the refined v2 render with `narrator/mouth_fix.py` — local CIE Lab refinement inside a feathered inner-mouth mask, without a second diffusion pass.*

Instead of paying LatentSync's +46 min/min to repaint the entire lower face, we wrote **245 lines of CPU Python in `narrator/mouth_fix.py`**:

- MediaPipe's face landmarker tracks the 20-point inner lip contour on every frame with exponential smoothing (`alpha = 0.72`) so the mask edges never flicker.
- An open-mouth aspect-ratio gate (0.08 or more) leaves closed frames untouched.
- Strictly inside the eroded, Gaussian-feathered inner-mouth mask, the script converts pixels to CIE Lab, pulls yellowed `b*` pixels toward warm painterly ivory, gently deepens the oral cavity, and applies light bilateral smoothing.
- Runtime: **~7 seconds on a 24-second clip** and **~35–40 seconds per 90-second chapter** on CPU, leaving the surrounding oil painting intact.

We then warmed up Ditto's animation itself (`narrator/animate.py`): lowering the chin pitch slightly (+6.5° on the original portrait, +2.0° on the warmer bespectacled inventor portrait), blending subtle happy expression (6–12%), scaling relative head motion, holding keypoint conditioning across sentences (`fix_kp_cond=3`), scheduling blinks at natural speech pauses with a late-blink safeguard (eliminating a 6.8-second end stare), and advancing audio features by +1 frame (40 ms at 25 fps) to cancel a measured 33 ms lip-sync lag from early demos.

## Four FFmpeg traps we hit in production

Wrapping a talking-head video into a corner medallion sounded like the easy part until FFmpeg pushed back on four separate fronts:

1. **Combined filtergraph stall:** Using `asplit` to feed both `sidechaincompress` and `amix` inside the same looped video filtergraph hung in non-interactive shells. Moving audio into a dedicated two-step pass (`vox.wav -> mix.wav`), feeding the mastered voice track twice instead of splitting it, and passing `-nostdin` to the compositor's FFmpeg calls eliminated hangs completely.
2. **Limiter auto-gain to 0 dBFS:** FFmpeg's `alimiter` enables automatic makeup gain by default, pushing peaks right to 0 dBFS. Adding `level=false` (`alimiter=limit=0.85:level=false`) locked our 48 kHz stereo masters cleanly around **-15.4 LUFS** and **-1.3 dBTP**.
3. **The vanishing circle mask (raw square bug):** At some card-to-gameplay cuts in our first long documentary, the antique-gold medallion suddenly vanished and turned into a raw unmasked square. Concatenating still cards with video clips whose color-space or SAR tags differed slightly forced FFmpeg to re-initialize the filtergraph mid-stream, starving our single-frame `mask.png` and `ring.png` inputs. Passing `-loop 1` on both images with `:shortest=1` on `alphamerge`/overlays and normalizing every B-roll clip to uniform `bt709` + `setsar=1` kept the gold rim intact on every decoded frame.
4. **Two-frame chapter flashes & AAC priming seams:** `-stream_loop 1` wrapped 20 ms back to frame 0 at chapter endings, and concatenating chapters with `-c:a copy` left AAC priming mismatches. Replacing loop wraparound with `tpad=stop_mode=clone`, re-encoding the concatenated audio in **one continuous 48 kHz AAC pass** (`aresample=async=1:first_pts=0`), and embedding `FFMETADATA1` chapter markers fixed every chapter transition.

![Side-by-side illustration of the vanishing circle mask bug turning the corner avatar into a raw square on the left versus the fixed gold medallion with -loop 1 and uniform bt709 metadata on the right](/log/assets/img/avatar-square-bug-post.jpg){: {% include image-sources.html path="/assets/img/avatar-square-bug-post" widths="720,1080,1440" %} loading="lazy" decoding="async" width="1440" height="900" }
*Mid-stream filter re-initialization starved single-frame mask PNGs. Looping both PNGs infinitely with `:shortest=1` and normalizing B-roll color/SAR tags solved it permanently.*

## Two machines, checkpoints & cross-model review

None of this ran inside a single giant prompt or on one machine. The laptop started with ~8 GB of free disk and a 6 GB RTX 4050, so it handled orchestration, PIL editorial cards, B-roll assembly, FFmpeg compositing, and reviews. Heavy Chatterbox and Ditto runs executed over SSH on a shared AMD box (Ryzen AI Max+ 395, 128 GB unified RAM) that also hosts a local language model.

![Two-machine architecture diagram showing the laptop handling orchestration, cards, B-roll, FFmpeg and reviews on top, the shared AMD box running Chatterbox TTS, Whisper QA and Ditto animation in the middle, and the MemoryMax=40G launch and checkpoint files below](/log/assets/img/avatar-two-machines-post.jpg){: {% include image-sources.html path="/assets/img/avatar-two-machines-post" widths="720,1080,1440" %} loading="lazy" decoding="async" width="1440" height="1160" }
*Polite GPU sharing: one heavy job at a time in `tmux`, capped to 40 GB with `systemd-run --user --scope -p MemoryMax=40G`, caching voice takes in `manifest.json` and writing `<chapter>.done.json` after each animated chapter.*

That checkpoint design mattered in practice. Whenever a long session hit a quota pause or lost its SSH connection overnight while chapters were rendering, `tmux` kept the worker alive, and `manifest.json` plus per-chapter `.done.json` checkpoints let the next session reconnect and skip finished chapters instead of starting over.

Just as important: we never let the builder grade its own homework. An independent Codex reviewer (`gpt-6.3-astra`) inspected rendered frames, audio waveforms, transcriptions, and repository facts as a real viewer — lifting our first 24-second demo from **6.0 to 8.0/10**, our Dust Protocol documentary from **7.3 to 8.3/10**, and the behind-the-scenes avatar documentary from **7.6 to 8.4/10** across two rounds.

## Five lessons worth keeping

1. **Embrace stylization over uncanny photorealism.** A crisp oil painting with stable brushwork beats a slightly blurry deepfake every time.
2. **Fix narrow artifacts with targeted math before reaching for heavier diffusion.** 245 lines of CIE Lab inner-lip code beat a 46-minute-per-minute diffusion repaint model.
3. **Verify neural speech with word-level timestamps and your own ears.** Plain transcription misses extra trailing words under the WER cutoff and completely ignores hallucinated sound effects.
4. **Make long local GPU pipelines chapter-resumable, `tmux`-backed, and memory-capped.** Disconnects and quota pauses happen; checkpoints keep finished compute intact.
5. **Pair your builder with an independent cross-model reviewer.** Checking actual rendered frames, audio seams, and repository facts catches blind spots the builder will rationalize away.

## The numbers

| Metric | Value |
|---|---|
| Core Python pipeline (`narrator/{tts,animate,mouth_fix,compose}.py`) | 1,218 lines |
| Reference voice recording (`prepare_voice.py` output) | 49.74 s, 24 kHz mono |
| Chatterbox sweet-spot settings | `cfg_weight=0.65`, `exaggeration=0.40`, `seed=3` |
| Ditto speed & peak memory (laptop RTX 4050) | 6.4–7.1 min/min, 1.48–1.49 GB VRAM |
| Ditto speed & peak memory (shared AMD box) | ~9.9 min/min, 7.2–8.2 GB peak |
| `mouth_fix.py` CPU cost | ~7 s per 24 s clip · ~35–40 s per 90 s chapter |
| Final documentary audio master | 48 kHz stereo AAC, -15.4 LUFS, LRA 4.0 LU, -1.3 dBTP |
| Cloud voice or video APIs used | 0 |

## Take it

The full wrapper stack, `setup.sh`, voice preparation script, and reusable long-form `WORKFLOW.md` are open source under the MIT licence at **[github.com/h0bb3/avatar-narrator](https://github.com/h0bb3/avatar-narrator)**.

Note on transparency: if you upload videos narrated by a cloned voice and AI-animated portrait to YouTube, mark **Altered or synthetic content = Yes** in YouTube Studio and include a brief disclosure in the description.
