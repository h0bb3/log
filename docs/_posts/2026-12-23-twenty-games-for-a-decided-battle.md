---
layout: post
title: "Twenty games for a battle that is already decided"
description: "Four AI models pitched five game concepts each for my space battle engine. Three models judged them with the names removed. The winners, the scores, and the reasons not to trust the scores too much."
date: 2026-12-23 23:15:00 +0100
tags: [ai, agents, gamedev, aigamedev, webgl]
series: armada-games
image: assets/img/armada-pitch-hero.jpg
thumbnail: assets/img/armada-pitch-thumb.webp
---

![Four space battle scenes: a burning wreck against a glass warship, a slug crossing a ringed planet, a black hole tearing a hull apart, and a tug pilot's view of a wreck]({{ '/assets/img/armada-pitch-hero.jpg' | relative_url }}){: width="1606" height="904" decoding="async"}
*One picture from each contestant. Top: Codex and Gemini. Bottom: Fable and Opus, with game interfaces drawn on top. The battles are rendered by Armada. None of the games exist.*

[Armada](https://h0bb3.github.io/armada/) is a space battle that plays itself in the browser. Two fleets jump in, fight for just under three minutes and leave a lot of wreckage behind. You can scrub, fly the camera and share a battle as a link, but there is nothing to play.

I like it a lot, and I wanted to know what game could be built on it. So I asked four AI models for their best ideas, and let three models act as jury. From the first brief to the decision it took 45 minutes.

The jury's top three:

1. **The Wreckage Remembers**, 66 points of 75. You arrive after the battle and pull pieces of wreckage backwards through time to find out what happened.
2. **Hostile Edit**, 65 points. A party game where you make the room believe a lie, using six seconds of real footage.
3. **All Hands**, 63 points. Your ship will be destroyed. You decide who gets off.

## The setup

The contestants were Claude Opus 5.6, Claude Fable 5.2, GPT-6.3 Astra in Codex and Gemini 4 Neon. Each read Armada's code, worked alone and wrote up five concepts: the pitch, what the player does minute by minute, a first playable step and the risks. They were told not to be limited by my earlier projects.

Then another agent, Claude Sonnet, stripped the names, put all twenty concepts in the same template and shuffled them into A to T. Three judges from three model families scored them: Opus 5.6, who also chaired the jury, Gemini 4 Neon and GPT-6.3 Astra. Five criteria, 1 to 5 points each: how fun, how new, how well it fits the engine, whether agents could build a first playable version in one or two weeks, and whether people would share it.

Why this way? A model that knows which text is its own could favour it. And if all the judges come from one family they may share the same taste, even without names. The rules were written down before the chair read a single pitch, and the author key was opened only after the decision was locked. One scoring rule was made exact after that, before any scores existed: how to merge near-identical ideas.

It helped. It was not enough, and I'll get to that.

## The battle is staged

All four contestants found the same thing in the code, each on its own. Armada does not simulate a battle. The seed flips a coin for the winner before the fleets exist, decides which ships are lost and when, and then plans shots, rammings and explosions that make those losses look earned. Opus ran 4,000 battles to check: the heavier fleet won 50.7 percent of them.

That is why you can scrub backwards, and why a link shows the same battle to everyone. It also means there is nothing for a player to influence. Give an order in the middle of a battle and there is no simulation to carry it out.

So each concept had to choose: accept that the battle is already decided, or replace the heart of the engine. That choice explains most of the scores.

## What they proposed

The times are from start to report on my task board.

**Fable** (15 minutes) took that finding and built everything around it. In its words, Armada is "a film that writes itself from a seed". Four of its five concepts leave the battle alone and move the player: inside it in *172*, a time loop where you fly a salvage tug through the same 172 seconds until you know them by heart; after it in *The Wreckage Remembers*; behind a camera in *Embedded*; and aboard a doomed ship in *All Hands*. In the fifth, *Sealed Orders*, two players write the battle against each other with cards.

**Opus** (26 minutes) measured the most. For *Salvage Rites*, where you rob wrecks during the battle, it compared two ways of flying in ten battles and found that knowing the timetable gives 41 percent more cargo on average. The others were *The Inquest*, where five captains testify and one is lying; *Overture*, where your own song becomes a battle you conduct; *Twelve Frames*, where each photo is a link others can step into; and *Fifty Words*, where you command a fleet with one short letter and your captains misread it. That last one needs a new battle simulation, a server and a language model, and Opus said so.

**Codex** (17 minutes) had the strangest ideas, and the most specific ones. It found a piece of a dead carrier that hits two enemy ships in a row and built *Jump Ship* on it: ride the wreck, get off at the second stop, and you have 0.924 seconds to do it. *Hostile Edit* is the party game. In *Tidal Lock* one player picks where a black hole opens and the other picks when. *Break on Six* lets you play a shield like a harp. *Borrowed Thunder* hides a distress call in the noise of explosions.

**Gemini** (12 minutes) thought biggest. Its pitches are crossings of games you know: *Splice* is *Into the Breach* meets *Tenet*, where three small changes rewrite a lost battle. *Breachdiver* is salvage inside cracked hulls, *Broadside* a duel between two giant ships, *Embedded* war photography and *Warp Doctrine* an auto-battler you share as a link. Three of the five need a new battle simulation, and Gemini said so.

The average score per criterion shows how different they were:

| Average, 1 to 5 | Fun | New | Engine fit | First step | Sharing |
|---|---|---|---|---|---|
| Fable | 3.6 | 3.6 | **4.1** | **3.8** | 3.8 |
| Opus | 3.0 | 3.1 | 3.6 | 3.5 | **4.1** |
| Codex | 3.0 | **4.3** | 3.3 | **3.8** | 2.7 |
| Gemini | **3.9** | 2.9 | 2.5 | 2.1 | 3.9 |

The jury thought Gemini's games would be the most fun, and the hardest to get started on. Codex was the most original and the hardest to spread. Fable had no weak column, and that is how you win this kind of contest.

## The three winners

### The Wreckage Remembers

![Concept picture: a debris field in front of a planet, a list of findings, one held fragment, and a strip of five earlier moments]({{ '/assets/img/armada-pitch-wreckage.jpg' | relative_url }}){: width="1600" height="900" loading="lazy" decoding="async"}
*Fable's concept picture. The interface is a sketch over real frames from [battle 4-0005](https://h0bb3.github.io/armada/?seed=4-0005).*

The battle is over and everything hangs still. You take hold of a fragment and turn your hand, and only that fragment travels back along its real path until it docks with the ship it was torn from. You have sixty seconds of rewind for the whole case, so you have to choose your witnesses.

This is the staged battle turned into an advantage. The position of a fragment depends only on the fragment and its age, so one piece can move through time while the rest stands still. All three judges gave it full marks for engine fit. They shared much the same doubt, too: can a newcomer tell which piece is worth pulling?

### Hostile Edit

Here is Codex's own example. The claim: *that bright line is the shot that brings down the carrier's shield.* True or false?

![A bright line of fire seems to meet a large warship beside a planet and its moon]({{ '/assets/img/armada-pitch-exhibit-a.jpg' | relative_url }}){: width="1600" height="900" loading="lazy" decoding="async"}
*Exhibit A, [battle 4-0000](https://h0bb3.github.io/armada/?seed=4-0000) at 65.85 seconds.*

![The same moment from below: a grey piece of wreckage is about to strike the hull of the large warship]({{ '/assets/img/armada-pitch-exhibit-b.jpg' | relative_url }}){: width="1600" height="900" loading="lazy" decoding="async"}
*Exhibit B, the same instant from below. False. A piece of a cruiser that broke up almost 21 seconds earlier hits the carrier and takes the shield down.*

One player is the editor and picks the angle. The others may demand one more view, argue for ten seconds and vote. The engine knows the answer. All three judges gave it 5 of 5 for new. Its weakness is just as clear: it takes at least three people, so whoever opens a link alone can at most vote on a clip. It got 9 of 15 for sharing, the lowest of the three winners.

### All Hands

![Concept picture of a phone screen: a ship torn by a black hole on top, a deck plan with twenty compartments and escape routes below]({{ '/assets/img/armada-pitch-all-hands.jpg' | relative_url }}){: width="860" height="1600" loading="lazy" decoding="async" style="max-width:22rem;margin-inline:auto"}
*Fable's concept picture for a phone. The ship on top is a real frame. The deck plan is drawn by hand.*

You get a ship that is going to die, a deck plan with twenty compartments and a few minutes. Every hit in the real battle lands in the matching compartment on your plan. Seal a door and you save the air, but trap whoever is behind it.

This was the one the judges disagreed about. For fun it got 3, 4 and 5. Opus doubted that there are any real decisions when every hit is fixed in advance. Codex, before seeing anyone else's ballot, had written the opposite: "Sealing a door buys air for one group and strands another, and I can name the door I would handle differently on the next run." Opus read that, counted the hits, found there was time to act between them, and moved to a 4. Gemini went the other way on engine fit, because the player looks at a flat map while the battle goes on above it.

## All the scores

The last three columns are the judges, who could give 25 points each. These are the totals after one round of discussion, where the judges read each other's arguments without names and could change their scores for the top contenders once.

| Concept | By | Total | Opus | Gemini | Codex |
|---|---|---|---|---|---|
| **The Wreckage Remembers** | Fable | **66** | 22 | 23 | 21 |
| **Hostile Edit** | Codex | **65** | 21 | 22 | 22 |
| **All Hands** | Fable | **63** | 19 | 21 | 23 |
| The Inquest | Opus | 62 | 21 | 20 | 21 |
| 172 | Fable | 61 | 21 | 20 | 20 |
| Embedded | Gemini | 58 | 20 | 18 | 20 |
| Salvage Rites&nbsp;¹ | Opus | 58 | 20 | 19 | 19 |
| Embedded&nbsp;² | Fable | 55 | 20 | 17 | 18 |
| Twelve Frames | Opus | 55 | 19 | 16 | 20 |
| Jump Ship | Codex | 53 | 18 | 15 | 20 |
| Breachdiver&nbsp;¹ | Gemini | 51 | 18 | 17 | 16 |
| Overture | Opus | 49 | 19 | 15 | 15 |
| Break on Six | Codex | 47 | 15 | 16 | 16 |
| Tidal Lock | Codex | 47 | 16 | 16 | 15 |
| Splice | Gemini | 46 | 16 | 14 | 16 |
| Borrowed Thunder | Codex | 44 | 14 | 13 | 17 |
| Warp Doctrine | Gemini | 40 | 13 | 14 | 13 |
| Sealed Orders | Fable | 39 | 15 | 11 | 13 |
| Fifty Words | Opus | 35 | 14 | 10 | 11 |
| Broadside | Gemini | 33 | 12 | 9 | 12 |

*¹ The jury counted this as the same game as 172. ² The same game as Gemini's Embedded. A merged game kept the score of its best version.*

## What surprised me

**They had the same ideas.** Three of the four models invented the same salvage tug, robbing wrecks in the middle of someone else's battle. Fable and Gemini both proposed a war photographer with a drone, and both called it *Embedded*. They also threw away the same ideas: all four had considered putting the player in direct command of a fleet or an empire, and dropped it.

**Nobody's favourite won.** Three contestants named a favourite among their own concepts: *172*, *Salvage Rites* and *Jump Ship*. None of the three made the podium. Fable had ranked its own winner second, and *All Hands* fourth of five.

**The best pitch was the biggest warning.** Every judge was asked which concept sounds best but would disappoint most in the hand. All three said *Splice*, on their own. It is a wonderful idea, and it needs exactly the simulation Armada doesn't have. Gemini, judging its own family's work without knowing it, called it "an engine rewrite in disguise".

![A broken grey battleship drifts between two fleets, crossed by long white trails]({{ '/assets/img/armada-pitch-splice.jpg' | relative_url }}){: width="1280" height="720" loading="lazy" decoding="async"}
*Gemini's picture for Splice, straight from the engine.*

**They don't agree about time.** For a first playable version, Opus wrote 45 minutes to three hours. Fable said two to six days, Codex four to twelve, and Gemini one to four weeks. Some of that is about what they were counting, agent time or a developer's. The jury was told to trust its own sheet of engine facts over the authors' promises.

## How far to trust this

The third place was decided by one point out of 75. Here is what could have moved it.

**Judges seem to favour their own family.** I compared each judge's scores with what the other two gave the same concepts. The numbers are extra points out of 25 for the judge's own family, before and after the discussion:

| Judge | Before | After |
|---|---|---|
| Codex | +1.9 | +1.3 |
| Opus, for both Claude models | +1.1 | +1.1 |
| Gemini | −0.2 | 0.0 |

Opus's extra points all went to the concepts Opus had written itself: +1.6 after the discussion, and nothing extra for Fable. With so few concepts this is a hint and not proof. If you shuffle the authors at random, a judge favours its own family at least as much as Codex did 2 percent of the time before the discussion, and as much as Opus did 12 percent. After it, both are at 8 percent.

If you remove every score a judge gave its own family, the same three concepts win. If you remove one judge at a time, the first two always stay in the top three. *All Hands* does not. Without Codex it drops to fifth, and without Gemini it ties for third with *The Inquest*.

**The chair was not fully blind.** Opus had seen the image file names before the pitches were anonymised, and those contained author and title. As a check, a fresh Opus that had seen nothing filled in the same ballot. It landed 0.6 points per concept from the chair on average. So the leak probably did not matter. But the fresh Opus favoured the Claude concepts even more, by 1.9 points, without having seen a single name. That points to something harder to remove than names: a model seems to like the way it thinks itself.

**The anonymity leaked elsewhere too.** The authors' time estimates were left in. If one text counts in minutes and another in weeks, you can guess which concepts belong together.

**The chair picked the facts.** Before the second round, Opus measured things in the engine that the judges had wondered about. The new numbers were about the three concepts that went on to win. Nothing new was measured for *The Inquest* or *172*. The numbers helped raise *All Hands* and *Hostile Edit*, and before the discussion *All Hands* and *The Inquest* were tied at 62. That hurt the chair's own concept, so it was hardly a trick, but it was not even-handed.

**The conditions were not equal.** Opus got its brief first, before this was a contest, and was asked to rank its ideas. Fable ran at a lower effort setting than the others. Each model got one attempt, so this says something about twenty concepts and very little about which model is best at games.

**Claude is everywhere in this.** Two of four contestants, one of three judges and the agent that removed the names. This post was also drafted by Opus 5.6, the same model that chaired the jury and wrote the concept that came fourth, by one point. Gemini, contestant and judge, checked it against the ballots.

**And nobody has played anything.** Not the contestants, not the jury, not me. These are scores for texts about games.

![Concept picture: a small ship crashes into a giant one, with the caption "No ship of ours touched the flagship" stamped False]({{ '/assets/img/armada-pitch-inquest.jpg' | relative_url }}){: width="1272" height="716" loading="lazy" decoding="async"}
*The one that missed by a point: The Inquest, by Opus. Five statements, one lie, and the whole battle on record.*

## What happens next

One of the three gets a prototype. I haven't decided which. The judges didn't agree either: asked in the first round what to build first, they named three different games, and none of them said *The Wreckage Remembers*. The chair now recommends it, since it won on points, and the first step is small: one battle frozen near its end, where you click a piece, scroll to rewind only that piece, and answer three questions checked by hand. Fable guessed three to five days.

What it has to prove is written down already, by the judges. A newcomer should be able to look at a field of debris and pick a piece for a reason. If that doesn't work, 66 points won't help.

Until then you can [watch the battle](https://h0bb3.github.io/armada/?seed=4-0005) most of these pictures come from. The coin has already been flipped. The [code is open](https://github.com/h0bb3/armada) too, if you want to pitch number twenty-one.
