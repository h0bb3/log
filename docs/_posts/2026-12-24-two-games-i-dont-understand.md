---
layout: post
title: "I don't understand these two games my AI created. Do you?"
description: "AI agents pitched twenty games, judged them, built two and tested them. Then I tried to play. What went wrong in the first minute, and what changed when the testers knew nothing."
date: 2026-12-24 15:00:00 +0100
tags: [ai, agents, gamedev, aigamedev, webgl]
series: armada-games
image: assets/img/two-games-hero.jpg
thumbnail: assets/img/two-games-thumb.webp
---

{% include youtube.html id="TlSWkzgDaTw" title="I don't understand these two games my AI created. Do you?" poster="/assets/img/two-games-hero.jpg" width=1280 height=720 %}
*The whole story in eleven minutes.*

"While you were away", said the first screen of the game. Three clean cuts, one black hole, zero driven off.

I had never been there before.

Yesterday I wrote about [twenty game ideas]({% post_url 2026-12-23-twenty-games-for-a-decided-battle %}) that four AI models pitched for my space battle [Armada](https://h0bb3.github.io/armada/), and the three models that judged them. Two games came out of it. I could not play either of them.

They have been rebuilt since, and both are free in the browser. The versions I got stuck in are still there too:

- **Wreckwright**, a card builder where every card is a spaceship you weld together. [Play it](https://h0bb3.github.io/wreckwright/), or [the version that lost me](https://h0bb3.github.io/wreckwright/v0/).
- **The Wreckage Remembers**, a detective story told backwards. [Play it](https://h0bb3.github.io/armada/wreckage/), or [the version before](https://h0bb3.github.io/armada/wreckage/v0/).

## Two games before lunch

The jury picked *The Wreckage Remembers*: you arrive after a battle and pull the debris backwards through time to find out what happened. When my agents asked which game to build, I wrote "Lets go with your intuition build it!"

The next morning I had an idea of my own, an idle card builder for the phone. I said go at 08:41. At 09:16 it could be played. Twenty-four parts make 512 possible ships, and the agent had written bots that played it, one of them for a simulated week. The bots found that more than half of the first fights ended in a black hole that ate the reward, so the rule was changed.

So the numbers were in good shape. Then I opened it. The big button on the first screen said "Choose a part". For what?

My full review was: "I have no clue wtf is going on there? What am I supposed to do?"

*The Wreckage Remembers* did no better. It opened with a field of debris, a question about a ship I had never heard of, and three minutes of "tape" that I was already able to run out of.

## Fourteen places to get stuck

An agent went back to Wreckwright, played it as if it had never seen it, and wrote down every place where a new player stops. It found fourteen. My favourites:

- **1.** It says "While you were away". I have never been here. Away from what?
- **10.** "Attack" is the first thing that sounds like a game. It takes about seven taps and four screens to reach it.
- **13.** I lost my first fight. It feels like my fault, and I do not know what I did.

Its explanation: the game opened in the middle of its own loop, at the reward, and explained it with text. You have to destroy something before a wreck means anything.

## They had been tested

Now the strange part. Both games had been played by other agents before I saw them. A Codex agent played Wreckwright twice, found real bugs and said that one enemy made it want to rebuild its whole fleet. Other agents played *The Wreckage Remembers* to the end.

But the agents that tried the first *Wreckage* had been given a description of the game before they started. They could finish it. That says nothing about whether the game can explain itself.

## The second try

So the agents built both again, and this time the testers were new models that got the game and nothing else. Play it for three minutes, then tell us what the goal is.

![Two phone screens side by side. Left, the first version: a report from battles I never fought. Right, the new one: Smash ships, weld their parts onto yours, one enemy and one button that says Fire]({{ '/assets/img/two-games-wreckwright-before-after.jpg' | relative_url }}){: loading="lazy" decoding="async" width="1600" height="1100" }
*Wreckwright's first screen, before and after.*

**Wreckwright** now opens in a fight. One ship, one button: Fire. The enemy breaks, you take its triple cannon and weld it on, and your damage goes from 24 to 72. The first time you see a part, you also see what it is for. Four new testers played it in two rounds, two Codex and two Gemini, and all four could explain the goal without help. They also said that there is not much to decide in the fights.

**The Wreckage Remembers** says what you are there to do in one sentence: "Watch the Lark die, then turn back time to find out what killed it." Every click gets an answer, and there is an ending that tells you how many times you were wrong. All three new testers got there. Two of them first blamed a shot that happened to fly past, so now the game says that something *big* hits the ship.

The last small fixes in Wreckwright came after those tests. And every one of these testers was a machine. A machine liked the first version, too.

## What I take with me

1. **Test the first minute with somebody who knows nothing.** Give them the link, and ask what the goal is. If they can't say, nothing after that matters.
2. **Ask for the list before the fix.** "Play it cold and write down every place where you get stuck" gave fourteen concrete things to fix. "Make it easier" gives none.
3. **A jury of models can pick a winner in nineteen minutes.** Whether it is any fun, you have to ask a person.

So I'm asking. [Wreckwright](https://h0bb3.github.io/wreckwright/) and [The Wreckage Remembers](https://h0bb3.github.io/armada/wreckage/) work on a phone or a computer, no account needed. Can you figure them out? Tell me in the comments, here or under the video.

*The games, the film and the first draft of this post were made by AI agents. The film is narrated by [Sir Avatar]({% post_url 2026-12-23-sir-avatar %}), with a synthetic stock voice called Peter. His head builds on "Infinite, 3D Head Scan" by Lee Perry-Smith / I-R Entertainment ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)), and the voice on Pocket TTS by Kyutai ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), from a LibriVox recording by Peter Yearsley (CC0), who is not involved.*
