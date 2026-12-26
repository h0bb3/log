---
layout: post
title: "The ending nobody found"
description: "My old bullet hell shooter T.W.T.P.B. runs in the browser now. It has exactly one ending, and you cannot shoot your way to it."
date: 2026-12-26 12:00:00 +0100
tags: [gamedev, games, webgl, ai, agents]
image: assets/img/twtpb-hero.jpg
thumbnail: assets/img/twtpb-thumb.webp
---

{% include youtube.html id="bGPA7mhFjmQ" title="This Shooter Has One Ending. You Can't Shoot Your Way There." poster="/assets/img/twtpb-hero.jpg" width=1600 height=900 %}

Two years ago I [closed the web site of Spell of Play Studios]({% post_url 2024-10-24-spell-of-play %}), and ended the post with "Maybe it will live again...".

On Christmas Day I asked my AI agents for exactly that: "Let's get my old game t.w.t.p.b. to live again." Now [you can play it in your browser](https://h0bb3.github.io/twtpb/), free, with a mouse, a keyboard, a gamepad or a finger.

T.W.T.P.B. is a bullet hell shooter. Ten levels, ten bosses, and a lot of things that glow. It also has a secret. The rest of this post gives it away, so play first if you want to find it yourself.

## You fly for the wrong side

The menu does not say "Start game". It says "Start the Cleansing". You are a pilot for the Emperor, and your orders end with "Be Pure, be Clean!".

Then the briefings start to break up, and another voice comes through. "Why are you our Enemy?" "You must see the truth! This is not the way." And the title is short for *They Want Their Planet Back*.

If you shoot your way through all ten levels, nothing ends. You go back to level one, and the enemies are twice as fast. This is the only place in the whole program where the game can be completed:

```cpp
if (m_player.m_score <= 0) {
    if (m_player.m_life > 0) {
        if (m_loopCount > 0 && m_isAgressive != true) {
            return GS_GameCompleted;
```

`m_isAgressive` becomes true the first time you hit an enemy. Firing and missing is fine. As long as you hurt nobody, nobody shoots at you, and the bosses get bored three times as fast and leave.

![The final boss, a small grey ring, floating right in front of the player's ship]({{ '/assets/img/twtpb-ring.jpg' | relative_url }}){: loading="lazy" decoding="async" width="1280" height="720" }
*The final boss. It has never shot at anybody.*

So the way to win is to do nothing, for 26 minutes. I think the ending was a bit of a late addition. And I don't think anyone found it, not that I know at least.

There is a shortcut, too. The game only remembers what you did since you pressed start. Fight your way to gate ten, go back to the menu, start again from that gate and keep your hands off. Fourteen seconds later you are a person of peace.

## Bringing it back

The source has been [on GitHub](https://github.com/h0bb3/twtpb) for a while, but the engine under it is gone, so it cannot be built. The agents translated the C++ to JavaScript and WebGL instead, with the original graphics, sounds and levels. Two things from that are worth keeping:

1. **Take short steps, equally long on every computer.** A gun in this game can only fire on a step of the simulation. If it is ready a moment too early it waits, and that time is lost. The original took hundreds of steps a second. The first web version took 120, and the fastest guns, two of the bosses' among them, became 10 to 25 percent slower. Now it takes 480.
2. **Keep the rules away from the pictures.** The rules in the old code know nothing about a screen. They only report that somebody was hit, and something else draws the explosion. So when the engine was gone, the rules could move on their own.

The agents checked the ending by letting the browser version run from level one, without touching the controls between the briefings. It got there with zero points, which is not enough for the high score list.

If you found that ending back in 2009, please [write a comment](https://github.com/h0bb3/log/issues). As far as I know, you do not exist.

*The port, the film and the first draft of this post were made by AI agents. The film is narrated by [Sir Avatar]({% post_url 2026-12-23-sir-avatar %}), with a synthetic stock voice called Peter.*
