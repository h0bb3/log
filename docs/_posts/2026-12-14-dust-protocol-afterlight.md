---
layout: post
title: "Dust Protocol: the machines kept the water"
description: "A browser game about driving out of Garage 07, scavenging a procedural desert and bolting what you find onto your car. Built with agents, then given a full art pass called Afterlight."
date: 2026-12-14 13:30:00 +0100
tags: [ai, development, gamedev, aigamedev, webgl]
image: assets/img/dust-title.jpg
thumbnail: assets/img/projects/dust-art-1672.webp
---

![Dust Protocol's title screen: a driver and an orange rally car on a cliff above a red desert at sunset](/log/assets/img/dust-title.jpg)
*The title screen. The painting is generated; the title, menu and drifting dust are drawn by the game.*

**Dust Protocol · Afterlight** is a desert driving game that runs in the browser. You start in Garage 07 with a battered orange car. You drive out, scavenge parts from roadside caches, wrecks and fallen machines, and bring them home to build up the car. The farther you drive from home, the more dangerous the machines get.

Play it at [dust.vibedit.app](https://dust.vibedit.app/). You need a browser with WebGL 2, a keyboard and a mouse. Menus work with touch, but driving does not yet. The hosted game sends anonymous run statistics; you can turn that off on the title screen or in Settings.

<video src="/log/assets/vid/dust-protocol-trailer-web.mp4" poster="/log/assets/img/dust-trailer-poster.jpg" controls preload="none" data-autoplay width="960" height="540" loop muted playsinline style="width:100%;height:auto"></video>
*The 36-second trailer, captured from the live game. Turn the sound on: the engine note is synthesized by the game itself.*

**[▶ Watch the full-quality trailer on YouTube](https://youtu.be/RThvh8EEM5Q)** · [Vertical cut (Short)](https://www.youtube.com/shorts/F82JusNVjvw) · [Trailer page on the game's site](https://dust.vibedit.app/trailer/)

## The world

The central AI is dead. What is left are isolated clusters of machines that sleep until something wakes them. The desert around them is endless and procedural: roads follow noise contours, and the world streams in 96-metre chunks with bridges, craters, ruins, power lines, gas stations, farms and a crashed plane.

![The orange car on an empty desert road heading for a marked cache](/log/assets/img/dust-drive.jpg){: loading="lazy" decoding="async" width="1440" height="810" }
*Speed, gear and condition sit together in the corner. The orange pointer leads to the first cache.*

The first minute is a short, unforced tutorial. You walk to the car, drive out of the bay and through a roadside cache that holds exactly the parts for the first upgrade. Then you return and fit it. Hints retire once you have driven far enough to not need them.

![Garage 07 seen from above with the roof cut away and the car inside](/log/assets/img/dust-garage.jpg){: loading="lazy" decoding="async" width="1600" height="913" }
*The roof cuts away as you approach, so you can see the car in its bay.*

## The workshop

Everything you upgrade needs a part you found in the world. Scrap alone only buys Hardware. You choose a project, preview what it does, and drag the part onto the car on a lift. You can also strip a spare car you parked in the garage, or a wreck on the road, for its components.

![The workshop showing six kinds of parts with illustrated cards and scrap costs](/log/assets/img/dust-workshop.jpg){: loading="lazy" decoding="async" width="1440" height="810" }
*The six kinds of parts at the workbench, with their scrap costs.*

![A contour map with the garage, the car and salvage locations marked](/log/assets/img/dust-map.jpg){: loading="lazy" decoding="async" width="1440" height="810" }
*The field map. Click to set a waypoint; north is always up.*

## Afterlight

The first version was built over two days in November. It played, but it looked like a prototype. On December 13 the game got a full art pass, called *Afterlight*: an illustrated road movie at the edge of a dry sea. The interface became a rally roadbook with condensed type and stencil symbols. The cars were remodelled in Blender. The driver got a procedural walk with leg IK. The engine sound is now synthesized live from speed, throttle, slope and load instead of being a looped recording.

There is a photo mode too. Press **V**, orbit the car, cycle the light and press **F8** to save a frame. The picture below came from it.

![The car seen low against an evening sky with dust behind it](/log/assets/img/dust-sundown.jpg){: loading="lazy" decoding="async" width="1440" height="810" }
*Photo mode with the Sundown light.*

![Garage 07 at night, lit from inside, with its number on the wall](/log/assets/img/dust-night.jpg){: loading="lazy" decoding="async" width="1440" height="810" }
*Garage 07 after dark, back in normal play.*

## How it was built

Agents wrote all of it, mostly GPT-6.3 in Codex. There is no engine and no build step: plain ES modules with three.js and the Rapier physics engine, both bundled with the game. The game ships its own fonts, art and sounds and needs no keys or paid services to run.

Every change was checked by scripted runs in headless Chromium: the first drive, the map, the workshop, both graphics modes and the audio output. No balance number has been tuned by hand play yet, so treat the economy as a first guess. If you play it, that is exactly what I want to hear about.
