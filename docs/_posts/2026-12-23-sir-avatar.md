---
layout: post
title: "Sir Avatar: thirty versions of my own head"
description: "How a 3D head with my cloned voice came to life in a browser tab in 51 hours: thirty versions, most of them about the mouth, four attempts at a voice, and the question of who should be allowed to use it."
date: 2026-12-23 15:30:00 +0100
tags: [ai, avatar, 3d, webgpu, voice, agents, tools]
series: ai-avatar
image: assets/img/sir-avatar-hero.jpg
thumbnail: assets/img/sir-avatar-thumb.webp
---

<video src="/log/assets/vid/sir-avatar-first-vs-v30.mp4" poster="/log/assets/img/sir-avatar-video-poster.jpg" controls preload="none" data-autoplay width="1248" height="650" loop muted playsinline style="width:100%;height:auto"></video>
*The same four test lines in the first studio build and in v30, about 26 hours apart. There is no sound, for a reason I get to below.*

Sir Avatar is a 3D head that looks a bit like me, wears round brass glasses and speaks with a clone of my voice. You type something, and he says it. He runs in a browser tab, with no server doing the thinking or the talking.

**[▶ Meet Sir Avatar](https://avatar.vibedit.app/)**, the public version with a different voice. The voice is a 114 MB download, and it starts only when you press the button.

Three days ago I wrote about [a local avatar that narrates my videos]({{ '/2026/12/20/local-open-source-ai-avatar.html' | relative_url }}). That one needed six to seven minutes of rendering per minute of film. This time I wanted one that answers while you wait.

I did not write the code. Agents did, running in circus, my own tool for running coding agents on my machines. One coordinated, some built, one ran the voice lab, and others reviewed. Codex did most of the building, an Antigravity agent ran the voice lab, and Claude did most of the reviews and the last stretch of the app. My job was to look, listen and complain. I did a lot of that.

![Timeline from December 21 to 23 with five rows: head and light, mouth, gaze and muscles, voice, and live app. The mouth row has 17 of the 41 dots]({{ '/assets/img/sir-avatar-timeline-post.png' | relative_url }}){: {% include image-sources.html path="/assets/img/sir-avatar-timeline-post" widths="1440" %} width="1440" height="1276" loading="lazy" decoding="async"}
*One dot per build or larger step, placed at its commit or milestone time. Seventeen of the 41 are about the mouth.*

## A mouth pasted on a painting

The first attempt, on the morning of December 21, was the painted portrait from the video narrator, driven live by sound. It worked, and it was okay-ish. But it was clearly a mouth pasted on a fairly static portrait. The face was stiff and the mouth moved too little.

I happened to have a 3D bust of myself in my downloads folder, made with [Tripo](https://www.tripo3d.ai/). The agent rigged it in Blender. An hour and a half after the painted version we had a head with a jaw, eyes and teeth, and a grin that would clear a room.

A second bust from Tripo was better: painted eyes, closed lips and about 31,000 triangles. Then I said it should look *ultra good*, like an Nvidia tech demo. That sentence cost the next 26 hours.

![Twelve portraits of the same head, from the first bust with yellow glasses to v30]({{ '/assets/img/sir-avatar-versions.jpg' | relative_url }}){: {% include image-sources.html path="/assets/img/sir-avatar-versions" widths="720,1080,1624" %} width="1624" height="1216" loading="lazy" decoding="async"}
*The same moment of the same test line in twelve builds. The first three are from the first hour.*

## Thirty versions

The studio came at 13:31 the same day: a WebGPU renderer with a WebGL 2 fallback, and 63 controls for the face. From there on, every round looked the same. I opened the page, found the thing that bothered me most, and said so. The agent fixed it, and then I could see the next thing.

<figure class="cmp" data-cmp-key="sir-avatar-face">
  <div class="cmp-bar">
    <div class="cmp-tabs"><span class="cmp-lbl">Left:</span>
      <button type="button" class="active" aria-pressed="true" data-src="/log/assets/img/sir-avatar-face-studio.jpg" {% include image-sources.html path="/assets/img/sir-avatar-face-studio" widths="720,1080" alternative=true %} data-label="First studio" data-alt="The head in the first studio build, with a wide mouth and dark blue background" data-key="studio">Studio</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/sir-avatar-face-v05.jpg" {% include image-sources.html path="/assets/img/sir-avatar-face-v05" widths="720,1080" alternative=true %} data-label="v5 · window light" data-alt="v5 in window light, with finer skin and a mouth that opens too wide" data-key="v5">v5</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/sir-avatar-face-v09.jpg" {% include image-sources.html path="/assets/img/sir-avatar-face-v09" widths="720,1080" alternative=true %} data-label="v9 · after the nose fix" data-alt="v9 with a narrower mouth and calmer brows" data-key="v9">v9</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/sir-avatar-face-v14.jpg" {% include image-sources.html path="/assets/img/sir-avatar-face-v14" widths="720,1080" alternative=true %} data-label="v14 · less sweat" data-alt="v14 with less shiny skin" data-key="v14">v14</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/sir-avatar-face-v19.jpg" {% include image-sources.html path="/assets/img/sir-avatar-face-v19" widths="720,1080" alternative=true %} data-label="v19 · calibrated face" data-alt="v19 with calibrated brows and cheeks" data-key="v19">v19</button>
      <button type="button" aria-pressed="false" data-src="/log/assets/img/sir-avatar-face-v25.jpg" {% include image-sources.html path="/assets/img/sir-avatar-face-v25" widths="720,1080" alternative=true %} data-label="v25 · lip on teeth" data-alt="v25 with the lower lip resting against the lower teeth" data-key="v25">v25</button>
    </div>
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="50">
    <img src="/log/assets/img/sir-avatar-face-v30.jpg" {% include image-sources.html path="/assets/img/sir-avatar-face-v30" widths="720,1080" %} alt="v30, with open mouth corners and visible lower teeth" width="1080" height="720" loading="lazy" decoding="async">
    <img class="cmp-before" src="/log/assets/img/sir-avatar-face-studio.jpg" {% include image-sources.html path="/assets/img/sir-avatar-face-studio" widths="720,1080" %} alt="The head in the first studio build, with a wide mouth and dark blue background" width="1080" height="720" loading="lazy" decoding="async">
    <span class="cmp-tag left">First studio</span><span class="cmp-tag right">v30</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Drag to compare an earlier build with v30" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg></div>
  </div>
  <figcaption>The same instant of the same sentence, an open vowel, in seven builds. Pick a build on the left and drag it across v30.</figcaption>
</figure>

This is the whole list. The builds before v5 were not numbered consistently, so I describe them instead.

| Version | What it was about |
|---|---|
| Before v5 | Two busts, three rigs, new lighting, the first studio |
| v5 | Window light and skin relief from a real head scan |
| v6 | The mouth was too big and frankly unpleasant. Narrower |
| v7 | Calmer brows, mouth corners that follow the vowels |
| v8 | Mouth corners follow the curve of the teeth |
| v9 | A shadow by the nose bridge was baked into the texture |
| v10 | Gaze, small head beats, expression |
| v11 | You can drag the head up and down too, and a wandering highlight on the upper lip is gone |
| v12 | The lips did not close on the P in "experiment" |
| v13 | The jaw tapers |
| v14 | He looked sweaty, and light leaked through the head onto the nose |
| v15 | The jaw slid straight down like a drawer. Now it has a hinge |
| v16 | Orange light in the temples, and an ear made of cloth |
| v17 | Skin detail all the way round, and glasses that no longer cut through the ears |
| v18 | Muscles that move together |
| v19 | Brows, cheeks and nose tuned against a phone film of me talking |
| v20 | Lower teeth you can see, and no more stubble |
| v21 | The mouth corners move |
| v22 | The mouth corners open |
| v23 | A smoother lip curve |
| v24 | A dark line at the mouth corner |
| v25 | The lower lip rests against the teeth |
| v26 | Dark marks on the upper lip |
| v27 | The fold between lip and chin |
| v28 | The upper lip lifts |
| v29 | One small fold, visible from one angle |
| v30 | The mouth got narrower when it opened |

From v20 to v30, eleven versions in a row, it was nearly all about the mouth. We forgive a lot in a face, but not there.

## Some of the things that were wrong

![Four faults above and their fixes below: an orange glow at the temple, a shadow by the nose bridge, a dark line at the mouth corner, and a notch cut too deep above the chin]({{ '/assets/img/sir-avatar-bugs.jpg' | relative_url }}){: {% include image-sources.html path="/assets/img/sir-avatar-bugs" widths="720,1080,1624" %} width="1624" height="808" loading="lazy" decoding="async"}
*Faults on top, fixes below. From left: orange light in the temple (v15/v16), a shadow baked in beside the nose bridge (v8/v9), a dark line from the mouth corner (v23/v24), a notch cut too deep above the chin (v26/v27).*

**The ear was made of cloth.** Turn the head and the temples glowed orange, because the light that is meant to shine through thin skin shone through the skull too. One ear had been given the same material as the coat. None of this showed from the front, and for the first fourteen versions we mostly looked from the front.

**The teeth were there all along.** I asked for lower teeth. They existed. In the phone view they were hidden in all 401 frames of the test film. After v20 they showed in 252.

**The P that never closed.** Say "experiment" and your lips meet. His did not. In the phone version, part of the reason was the MP3 compression: the short silence that gives a P away was lost on the way.

**The mouth that shrank.** This one took until v30. When the jaw opened, the mouth corners moved inward. Two separate parts of the code each pulled them in by about ten percent, one in the exported jaw shape and one in a later correction. Each looked reasonable alone. Together they took 18 percent of the width.

<figure class="cmp" data-cmp-key="sir-avatar-jaw">
  <div class="cmp-bar">
    <span class="cmp-hint">Drag, click, or ← / →</span>
  </div>
  <div class="cmp-stage" data-start="50">
    <img src="/log/assets/img/sir-avatar-jaw-v30.jpg" {% include image-sources.html path="/assets/img/sir-avatar-jaw-v30" widths="720,1080" %} alt="v30 with the jaw fully open and the mouth as wide as it is at rest" width="1080" height="720" loading="lazy" decoding="async">
    <img class="cmp-before" src="/log/assets/img/sir-avatar-jaw-v29.jpg" {% include image-sources.html path="/assets/img/sir-avatar-jaw-v29" widths="720,1080" %} alt="v29 with the jaw fully open and the mouth corners pulled inward" width="1080" height="720" loading="lazy" decoding="async">
    <span class="cmp-tag left">v29 · narrower</span><span class="cmp-tag right">v30</span>
    <div class="cmp-divider" aria-hidden="true"></div>
    <div class="cmp-knob" role="slider" tabindex="0" aria-label="Drag to compare the jaw fully open in v29 and v30" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l-6-6 6-6"/><path d="M15 6l6 6-6 6"/></svg></div>
  </div>
  <figcaption>Jaw fully open, no sound. Speech never opened the mouth this far, so no speech test had shown it.</figcaption>
</figure>

We had tested hundreds of poses and watched the same sentences many times. What finally showed it was opening the jaw slowly, all the way, without any sound. It is a very short test, and it belonged on day one.

How good did he get? An early review scored him 3.5 out of 10 against the best digital humans, then 4 after changes. Nobody has scored v30, so I have no final number to give you. He is still a rendered character, not a filmed person.

## Four attempts at a voice

The head was the easy part to judge. Voices were harder.

1. **The tiny one.** The first voice was 137 kB and started in 136 milliseconds. It got 18 words of 196 wrong, and it sounded awful. The Amiga did this better in the eighties. I said that he must sound like a human, otherwise there is no point.
2. **The bigger ones.** The agent built a training set of 531 clips, 31 minutes, with a larger voice-cloning model as the teacher. Two voices were trained on it, and a third only needed a few seconds of me as a sample. They were 114 to 157 MB. The one called Piper was the best throughout. None of the three sounded particularly like me. Neither did the teacher.
3. **The small ones again.** Several compact models, down to a few megabytes. Interesting, but the smallest lost consonants or sounded metallic, and Piper kept a slightly robotic rhythm.
4. **The one that stayed.** [Kyutai's Pocket TTS](https://github.com/kyutai-labs/pocket-tts), fine-tuned mainly on about half an hour from one of my own recorded lectures. It pauses and leans on words the way people do. It comes in two sizes, 113 MB and 30 MB, and runs on the processor inside the browser.

We measured word errors, similarity and predicted quality, and the numbers were useful for throwing things away. But the decisions came from listening.

## From four seconds to under half a second

A voice that starts four seconds after you press the button is not a conversation. These are medians, from pressing *Speak* to the estimated first sound:

| Measurement | Before | After |
|---|---|---|
| First real measurements, on a heavily loaded laptop | 4.06&nbsp;s | 1.73&nbsp;s |
| Controlled comparison, new line | 0.79&nbsp;s | **0.45&nbsp;s** |
| Controlled comparison, already warm | 0.66&nbsp;s | 0.52&nbsp;s |

So yes, it went from about 4 seconds to 0.45. But don't divide one by the other. The first row was measured while the laptop was busy with other things and with other lines. The fair comparison is the second row: the same lines, twenty plays each, 0.79 to 0.45. The goal was half a second, and 13 of those 20 made it.

The biggest single improvement was not clever at all. A forgotten browser test was using more than eight processor cores in the background. Closing it cut the wait by more than half. The rest was real work: decoding sound in a second thread, trimming the silence at the start, and a buffer that adapts instead of having a fixed size. With the fixed buffer, one line of under seven seconds had 19 small gaps in it.

Longer texts had their own problem. The voice model started over every few sentences, and each time the voice could change a little, so that he became a slightly different person halfway through a paragraph. Now it keeps more sentences together before it starts over. A long paragraph can still cross a break, but it happens less often.

## Now he can answer

![The live page with Sir Avatar on one side and a text chat on the other]({{ '/assets/img/sir-avatar-app.jpg' | relative_url }}){: {% include image-sources.html path="/assets/img/sir-avatar-app" widths="720,1080,1376" %} width="1376" height="900" loading="lazy" decoding="async"}
*The live page. Everything runs in the browser tab: the head, the voice and the small language model. The numbers under the chat are from an earlier build on a busy laptop.*

He can read what you type, or answer it, with a small language model that also runs in the browser. This is the weakest part. The first answers took between 34 and 68 seconds. The model is small and makes things up with great confidence: it claimed that beekeepers collect the nectar.

So he does not get to improvise about himself or about me. Those answers are fixed. Ask who he is and he says that he is Sir Avatar, an AI avatar made by Tobias, and that his voice is synthetic and cloned.

There is a lot we have not tested: a real phone, Safari, Firefox. The 60 frames per second we measured in mobile mode came from a laptop with a gaming graphics chip, pretending to be a phone.

## Who gets to use my voice?

Then I wanted to show him to my colleagues, and the nice property of the whole thing turned into a problem.

Everything runs in the browser. That means the voice is *downloaded* to the browser. Anyone who can open the page can take the model out of it and make it say anything, in something close to my voice. No setting prevents that. A server that sends out only finished sound would keep the model at home, but then it is another kind of project.

The agent suggested a page with three fixed recordings instead. That is the safe answer, and I said no. I didn't want recordings, I wanted a live avatar. I also pointed out that the voice isn't *that* similar.

It ended up as two versions:

- **For colleagues:** the live one, with my voice, behind a secret link. A secret link is not a lock. Anyone who gets it can use it and pass it on. I know that, it is my own voice, and I decided to take the risk.
- **For everyone else:** [a public version](https://avatar.vibedit.app/) with the same head and a neutral voice that isn't mine. It is a British stock voice that comes with Pocket TTS, made from a public-domain LibriVox recording by Peter Yearsley. He has no part in what the avatar says.

That is also why the film at the top is silent.

## What I learned

- **Look from every side on day one.** Turn the head all the way round and open the jaw without sound. Several versions fixed faults that had been there from the start.
- **Test each control on its own.** Two small errors in the same direction look like one big mystery.
- **Your eyes and ears decide.** Measurements removed the bad candidates. They never picked the good one.
- **Check what else is running** before you optimise anything.
- **Say one thing at a time.** "The mouth is unpleasant" gave a better version in twenty minutes. "Like an Nvidia tech demo" gave a long day.
- **Decide who the voice is for before you build it.** Where it runs decides who can take it.

Agents make every version cheap, and that is why there could be thirty of them. Not many people would put up with being asked to fix the same mouth eleven times in a row.

---

*Skin relief adapted from* Infinite, 3D Head Scan *by Lee Perry-Smith, © I-R Entertainment Ltd., [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The voices build on Pocket TTS by Kyutai, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The head started as a model from Tripo.*

<script defer src="/log/assets/js/compare.js"></script>
