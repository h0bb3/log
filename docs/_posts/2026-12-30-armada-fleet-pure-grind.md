---
layout: post
title: "AI made me realize I'm a bad game designer"
description: "AI agents gave me the technical skill to build a game in a few days. A game that is fun to play turned out to be something else, and that part is not easy."
date: 2026-12-30 14:15:00 +0100
tags: [ai, agents, gamedev, aigamedev, webgl]
series: armada-games
image: assets/img/fleet-war-hero.jpg
thumbnail: assets/img/fleet-war-thumb.webp
---

![A space battle seen from behind a damaged grey warship. Shots cross towards four enemy ships beside a green planet. A line of text says Your cruiser is knocked out, and a Retreat button is lit]({{ '/assets/img/fleet-war-hero.jpg' | relative_url }}){: {% include image-sources.html path="/assets/img/fleet-war-hero" widths="720,1088,1600" %} decoding="async" width="1600" height="900" }
*Armada Fleet, in a battle that is going badly. A cruiser has just been knocked out, and the Retreat button has lit up.*

"Pure grind – manage the deck a bit – shuffle – pick battle – auto and attack."

That was my review of my own game on 28 December, after almost a hundred games of it. My best run had 96 won battles in it.

Four days earlier I had asked AI agents to build it. They did, and it worked. It was also no fun.

Those are two different problems. AI gives me the technical skill: with agents I can have a working game in days. A game that is fun to play is something else, and that part is not easy. It was also my part.

This is the third post about games on [Armada](https://h0bb3.github.io/armada/), my space battle that plays itself. First four AI models [pitched twenty games]({% post_url 2026-12-23-twenty-games-for-a-decided-battle %}) for it. Then agents built the winner and an idea of my own, and [I could not play either]({% post_url 2026-12-24-two-games-i-dont-understand %}). On Christmas Eve I asked for a third one: the most straightforward thing you can do on that engine, made for the phone first. You build a fleet out of cards and send it into battle.

It is called [Armada Fleet](https://h0bb3.github.io/armada/fleet/) and it is free in the browser. This one I could play. That turned out to be the problem.

## What I asked for

Your warships are a deck of cards. Before each battle the deck is shuffled and you are dealt a hand, five ships to begin with. You place them in a front row and a back row, press Attack and watch the fight. If your flagship falls, the game is over.

There is also a button called Auto that places the hand for you. And the enemy grew with me: it got stronger when I played well, and went easy on me when I didn't. So a good choice was hard to notice, and a bad game went on anyway.

The game also had no end. Sector followed sector, and that is how one run can hold 96 won battles.

None of this was a bug. Each piece worked. Together they made a game where Auto and Attack were enough, and where a loss felt like bad luck. It took me almost a hundred games to say so.

So I asked for a run with an end, 15 to 25 battles and 45 to 90 minutes, and for one more thing: "you also need to feel that it was your mistakes that made you fail – not just bad luck". The plan that came out of it was a war in three acts, with a boss in each and a final boss after them. I wrote "Ok lets go for it then".

## The part AI is good at

In the [first part]({% post_url 2026-12-23-twenty-games-for-a-decided-battle %}) the models found that an Armada battle is staged. A coin picks the winner, and the shots are planned afterwards to make it look earned.

Fleet turns that around. The rules settle the battle in numbers, in under a millisecond: who fires at whom, when it hits and what it costs. Then the engine draws that battle. The win chance you see on the board is 1,200 such battles, played out of sight.

That also means an agent can let simulated players play whole wars and count what happens. This is the technical skill I mean. I complain in a sentence, and an agent builds a tool that measures the complaint.

Most of what follows comes from that. The complaints are mine. The causes are measured, and they were often not the ones that looked obvious.

## Auto was not the problem

I had said that Auto and Attack were enough. So was Auto really as good as a player who thinks? An agent wrote a tool that placed the same hand in many ways against each enemy. Auto won 54 percent of the battles. A thought-out line-up won 78.

So thinking did pay. The game just never showed it. Making Auto worse would not have helped. The game got better at telling me things instead:

- **Before the battle** every ship shows how much hull it is likely to have left. A red number means it falls in at least half the battles.
- **During the battle** I can retreat. The jump takes five seconds under fire.
- **After a lost game** the same battle is counted again with other choices: repaired ships, other places on the board, other modules, another target. Only what would have raised the chance by at least six points is named, the largest first. Then it says how long a retreat was possible.

One rule for that last screen is written down for the agents: never make up a cause.

![Two phone screens. Left: the board before a battle, win chance 1 percent, most of the ships with red hull numbers. Right: Game over. Your win chance was 1 percent. What cost you the battle: a retreat during the battle, possible until 0:40]({{ '/assets/img/fleet-war-cost.jpg' | relative_url }}){: {% include image-sources.html path="/assets/img/fleet-war-cost" widths="800,1200,1600" %} loading="lazy" decoding="async" width="1600" height="1688" }
*A fleet sent into a battle with a 1 percent chance. Left: the red numbers are the ships that will probably fall. Right: the game says how long a retreat was still possible.*

## One percent or ninety-nine

The same day I complained about the win chance itself: "it is rather binary – one hand you have 1% win chance another 99% against the same enemy, there is basically no middle ground … So there is no chances taken".

The measurement agreed. Of all the hands against the enemies the map offered, 83 percent had a chance below 5 or above 95.

Why? A battle is hundreds of small shots, and they even each other out, so the slightly stronger fleet wins almost every time. The obvious suspect was a snowball effect, where the side that gets ahead pulls further ahead. It was not the cause: more fire to the side that was behind changed nothing.

The fix was a few big rolls that you can see. The first time a ship has lost half the hull it came with, one of three things happens: it breaks up, it gets its hull back, or it fights on. A third each. Ships that go into battle damaged break up more often, so repairs matter. The flagship never rolls, because no run should be decided by one roll.

![A burning warship in front of a bright flare and a ringed planet. A green line of text says Your cruiser rallies, its crew brought the hull back]({{ '/assets/img/fleet-war-rally.jpg' | relative_url }}){: {% include image-sources.html path="/assets/img/fleet-war-rally" widths="720,1088,1600" %} loading="lazy" decoding="async" width="1600" height="900" }
*Half the hull is gone, and the roll goes the right way. The cruiser rallies.*

Measured again with the same tool, on the old rules and the new, 60 to 62 percent of the battles are as good as decided, against 83. Swapping one card moves the chance by 13 points, against 30. How often a careful player wins the whole war hardly moved: 43 percent after and 44 before, well inside the margin of error.

More than half of the battles are still as good as decided before they start. You can see it in the pictures here, which say 1 and 99 percent. But there is a middle now.

## The boss that came from nowhere

The war got its three acts, and the enemy got a fixed strength. Every boss has a trick, and the game says which. The Hammer hits the toughest ship in your front row. The Warden refills all its shields. The Leviathan sends bombers in waves. The last one, The Devourer, changes its trick twice during the battle. Whoever beats it has won.

I played it on my phone and was very disappointed. After four won battles I was suddenly defending against The Hammer with a 7 percent chance and nothing to choose. The screen after it said that no other choice there was clearly better.

The cause was a turn limit. Four battles and two other turns had used up the six turns of the first act. Nothing in the last refit had warned me, and I had 90 scrap that I never spent.

The same day I wrote: "it feels so odd the boss is just suddenly upon you... Would make more sense of it actually chased you over the map".

So now the boss is a ship on the map. It gathers its fleet, then takes its systems back, and then it hunts you. You can attack it first, or back away into safe territory until you run out of places to go. And you can flee from almost any battle. It costs you a system, as a rule the one you stand on, and one ship, drawn at random from your whole deck.

## An arrow, and a way out

The chase had two faults, and I ran into both on 29 December.

"Leviathan clearly took one of my hexes, i took another one of his, but yet the Leviathan had caught me at the start of the next round. Wtf?"

The boss made its move when the map opened again, after the battle, the refit and the new hand. And during the hunt it could reach any system of mine that had a neighbour I did not own. A system you have just taken always has one. So if you took anything during the hunt you were caught, every time, and the only warning was a line of text.

Now a round is my move and then the boss's move. It goes one system a round, and the arrow on the map is the move it will make.

The second one: "Lol I'm stuck and cant progress in the game".

My fleet stood on Home, everything next to it was burned, and The Hammer was two systems away. The rules had one move left for me, which was to wait. But the map opened on the boss, and the button for waiting was in the panel for my own system.

There is a new rule for that: there is always a move, and every panel on the map leads to one. One test plays random wars and tries every move in every position. Another starts from my map. Testing the rules was not enough. They had a move for me all along, and only the screen was missing it.

![Two phone screens with maps of hexagons. Left: The Warden in the corner with a red arrow to the next system, and a panel that says Shield relay, every 6 seconds all its shields are full again, while its repair ship lives, bring Mass driver, Prism. Right: a lone blue Home system among burned ones, The Hammer two systems away, and an orange button that says Wait here]({{ '/assets/img/fleet-war-map.jpg' | relative_url }}){: {% include image-sources.html path="/assets/img/fleet-war-map" widths="800,1200,1600" %} loading="lazy" decoding="async" width="1600" height="1688" }
*Left: The Warden, its trick, and the arrow for its next move. Right: the map I was stuck on, as the test rebuilds it. The button says Wait here now.*

## Where it stands

On the easiest level a careful simulated player now wins about half of the wars: 50 percent of 60 in the measurement after the boss began to move one system a round, give or take six points. It was 47 before that change. The one who only presses Auto and attacks the highest number almost never wins a war.

A won war was 27 battles in that measurement. I asked for 15 to 25. It was 22 until the boss had to travel across the map to reach you.

And all of these players are simulated. They can tell me how often a war is won. They cannot tell me whether it is fun.

## What I take with me

1. **Building is no longer the hard part.** I asked for the game on Christmas Eve. Everything in this post had happened by 30 December.
2. **Fun does not show up in the numbers.** A tool could say that 83 percent of the hands had a chance below 5 or above 95. No simulated player wrote "pure grind". Somebody has to play the game and complain.
3. **Design is a skill of its own, and I am not good at it yet.** I got what I asked for, and I needed almost a hundred games to see that it was a grind. Then the thing I pointed at, Auto, was not the problem. And the war is still longer than I asked for.

[Armada Fleet](https://h0bb3.github.io/armada/fleet/) works on a phone or a computer, with no account. It also has a tech tree now, and a Daily run that is the same war for everyone that day. Can you beat The Devourer? And is it any fun? That is the part I can't measure, so tell me in the comments.

*The game and the first draft of this post were made by AI agents. The quotes are what I wrote to them while I played. The figures come from simulated players in the game's own tools, not from people. The pictures are from the game as it was published on 30 December: the two battles were fought for this post, and the two maps were set up the way the game's tests do it.*
