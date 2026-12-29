---
layout: post
title: "Where does this file belong?"
description: "My PhD thesis was about where in a program a file belongs. Does that still matter when agents write the code? With a film you play."
date: 2026-12-29 17:00:00 +0100
tags: [ai, agents, research, architecture, java, open-source]
image: assets/img/thesis-film-hero.jpg
thumbnail: assets/img/thesis-film-thumb.webp
---

In 2022 I defended my PhD thesis, [*Incremental Clustering of Source Code – a Machine Learning Approach*](https://www.diva-portal.org/smash/record.jsf?pid=diva2:1635190), at Linnaeus University. It was about helping developers keep big programs in shape. Now agents write code, and they make the same choices as the people before them. Every new file has to go somewhere, and some places are wrong.

So I let my agents go through my old papers, code and data and make a film about it. You play it: now and then it stops, so that you can connect two files or decide where another belongs.

{% include play-card.html src="/assets/thesis/film/" query="?play" title="Where does this file belong? A film you play" label="Play the film" note="8 minutes, with sound" alone="Open the film on its own page" poster="/assets/img/thesis-film-hero.jpg" poster_widths="720,1080,1624" width=1920 height=1080 alt="Two islands covered in blue and orange balls, one ball for each file, with a wall of thin white bars in the water between them. A pink arc goes through the wall. The sign above says import net.sf.jabref.JabRefGUI." %}

## An import that compiles

JabRef is an open-source program that keeps track of references. Its architecture can be drawn as a small map: six modules, such as Logic and GUI, and rules for which of them may use which. According to its architect, Logic may not use the GUI.

In version 3.7, `FreeCiteImporter` imports `JabRefGUI` anyway. The first belongs in Logic and the second in GUI, so the import crosses a border that should be closed. It compiles. JabRef even has a test for this kind of thing, but the test looks for imports from the `gui` package, and this class sits one level up.

That is code from 2016, written by people. Agents get their rules in instruction files, and those rules get broken too. In a [preprint from November](https://arxiv.org/abs/2611.29916), Ghimire and Damian found 184 rules about who may depend on whom. 33 of them were broken on the day they were written. In 26 of those cases, the offending code was already there before the project had its first instruction file for agents.

## The map

A program can check rules like that. The method is from [1995](https://doi.org/10.1145/222124.222136) and is called reflexion modeling. Draw the modules, say who may use whom, and give every file a module. After that, each dependency is either allowed or not. My agents counted 5,477 dependencies in JabRef 3.7. 68 of them break the rules.

The catch is giving every file a module. There can be thousands of files, and new ones keep coming. The thesis says that tools like this "have proven to be useful to developers. But in practice, they are not used", mainly because people find that step complicated and laborious.

So place a few files by hand, and let a method suggest the rest. The files it has placed become clues for the next round. That is the incremental clustering in the title.

## Four ways to pull

Each method takes a file without a module and asks which module pulls the hardest. They go by different clues.

- **[CountAttract](https://doi.org/10.1016/j.infsof.2006.10.015)** counts links. A file that mostly talks to the GUI probably belongs there.
- **[IRAttract](https://doi.org/10.1109/WCRE.2010.26)** compares words. Files that use the same words probably belong together.
- **LSIAttract**, from the same paper, looks for themes behind the words. Two files can be alike without sharing a single one.
- **[NBAttract](https://doi.org/10.1016/j.jss.2021.111095)** is the one from the thesis, by me, Morgan Ericsson and Anna Wingkvist. It uses naive Bayes, the idea behind early spam filters: it learns how often each word turns up in each module, and works out where a new file most likely belongs. The links are written down as words too, so it can use both. If no module stands out, the file waits for the next round.

## Eight programs

We tried all four on eight open-source Java programs, with between 167 and 1,017 classes and interfaces to place. (JabRef has the most: 1,017 of them in 1,015 files. So I just say files.)

Each program already had a map to compare with. Four of the maps were made by people who know the program well. The other four were made by researchers from the documentation and the code. They were checked against commits and mailing lists, but not by the developers themselves.

So hide a part of the map, let a method put the files back, and compare. Every method got at least 50,000 runs on each program, with a new random set of files already in place. Sometimes a few, sometimes nearly all.

| Program | NB<wbr>Attract | Count<wbr>Attract | IR<wbr>Attract | LSI<wbr>Attract |
|---|---|---|---|---|
| ProM | **.92** | .84 | .76 | .76 |
| JabRef | **.91** | .82 | .68 | .56 |
| Lucene | **.91** | .81 | .86 | .65 |
| TeamMates | **.87** | .69 | .25 | .27 |
| ArgoUML | **.78** | .69 | .36 | .29 |
| Sweet Home 3D | **.78** | .63 | .29 | .41 |
| Commons Imaging | **.71** | .38 | .44 | .35 |
| Ant | **.65** | .57 | .25 | .23 |

*Median F1, a score from 0 to 1. Files in the wrong module pull it down, and so do files left without one. It is not the share of files that are right. Recomputed for this post from [the runs that the paper links to](https://github.com/h0bb3/Replication/tree/master/JournalofSystemsandSoftware/specialIssue_SA_AI), in the same way as its table 4.*

*Read the LSIAttract column with care. When my agents went through the archive again for the film, they found a fault in its runs. They have not been redone for the seven programs other than JabRef, and no researcher has reviewed the finding.*

NBAttract has the highest median in all eight. CountAttract, second in six of them, even had help: its weights were tuned to the right answers, and only the better half of its runs counted.

## What holds up

The mistakes are not spread evenly. In [another study](https://www.diva-portal.org/smash/record.jsf?pid=diva2:1635234) we looked at eight versions of seven programs. Small modules had 7 percent of the files but 30 percent of the hard ones, the files that went wrong at least half of the time.

Others have kept going. [Florean and others](https://ceur-ws.org/Vol-2978/saerocon-paper1.pdf) found that logistic regression and support vector machines often do better than naive Bayes. [Ehrhardt and Koschke](https://doi.org/10.1109/icsa-c65153.2025.00069) built a new method that performs about the same as NBAttract. Which clue worked better, links or words, depended on the program. [Jabeen and others](https://arxiv.org/abs/2610.19769) beat a Python version of NBAttract on ten programs, with graph models. That version may not give the same answers as the original.

There are limits:

- Nobody corrected the suggestions along the way. In a real tool, somebody would say no to some of them.
- All eight programs are open-source Java.
- The thesis assumes that the map is more than a copy of the folder tree. In several of these programs it follows the folders closely.
- One number for all the files can hide a small module where everything went wrong.

## And now a language model

Is this still relevant when a language model can read the names and guess? My agents tried it on JabRef, against NBAttract. Both started with the same 51 files in place and 966 to go. NBAttract got 836 of them right. Claude Opus 5.6 got 944.

They did not get the same information. The model got a short note about each file and the rules for who may use whom. NBAttract got all the words and links, but not the rules. It was one program and one draw. The model may have seen JabRef in training. No researcher has reviewed the test. On this draw, the method from the thesis lost.

But somebody still has to decide which modules there are and who may use whom. Then a tool has to check it.

In [another preprint](https://arxiv.org/abs/2611.29162), the author planted mistakes in 25 code changes and had three language models try to fix them. In nine of the changes, the only mistake was a broken architecture rule. Each model got five tries at each of those nine, so 45 in all.

On its own, the largest model fixed 13 of the 45. In 24 more it just took the new feature out. When a checker told it what was wrong, and it could have one more go, it fixed all 45. The two smaller ones got better too, from 5 to 35 and from 19 to 41.

Those numbers come from reading the code. Over all 25 changes, the study also checked for new build errors and missing features. By that count, the largest model went from 45 to 93 percent. The author is affiliated with the company that makes the checker, so read that with care too.

And to check who may use whom, you have to know where each file belongs.

## Click through it yourself

The same story is also a talk, with more numbers and a source for each scene. You can guess where five files belong, choose how many files to place before the method takes over, and describe a file you are about to write to see where it would end up.

{% include play-card.html src="/assets/thesis/talk/" title="Where does this file belong? The click version" label="Open the click version" note="17 scenes" alone="Open the click version on its own page" poster="/assets/img/thesis-talk-hero.jpg" poster_widths="720,1080,1624" width=1920 height=1080 alt="A nautical chart with six islands of dots, one dot for each file. Next to it: Place a few. Let them pull in the rest. 836 of 966 are right." %}

## Papers, code and data

### The thesis

- [Incremental Clustering of Source Code – a Machine Learning Approach](https://www.diva-portal.org/smash/get/diva2:1635190/FULLTEXT02.pdf) (2022, PDF)
- [Towards Pattern Based Architectural Conformance Checking](https://www.diva-portal.org/smash/get/diva2:968916/FULLTEXT01.pdf) (2016, PDF), my licentiate thesis

### The papers it is built on

The two from 2019 are early results, replaced by later papers in the list.

- [Towards Improved Initial Mapping in Semi Automatic Clustering](https://doi.org/10.1145/3241403.3241456) (2018)
- [An exploration and experiment tool suite for code to architecture mapping techniques](https://doi.org/10.1145/3344948.3344997) (2019)
- [Semi-Automatic Mapping of Source Code Using Naive Bayes](https://doi.org/10.1145/3344948.3344984) (2019)
- [s4rdm3x: A Tool Suite to Explore Code to Architecture Mapping Techniques](https://joss.theoj.org/papers/10.21105/joss.02791) (2021), and [what I wrote about it then]({% post_url 2021-02-11-S4RDM3X-published-in-JOSS %})
- [Optimized Dependency Weights in Source Code Clustering](https://doi.org/10.1007/978-3-030-86044-8_16) (2021)
- [Hard Cases in Source Code to Architecture Mapping using Naive Bayes](https://www.diva-portal.org/smash/get/diva2:1635234/FULLTEXT01.pdf) (2021, PDF)
- [A Preliminary Study on the Use of Keywords for Source Code to Architecture Mappings](https://www.diva-portal.org/smash/get/diva2:1635197/FULLTEXT01.pdf) (2021, PDF)
- [To automatically map source code entities to architectural modules with Naive Bayes](https://www.diva-portal.org/smash/get/diva2:1603356/FULLTEXT01.pdf) (2022, PDF)

### Before that, first in games

- [Why is unit-testing in computer games difficult?](https://doi.org/10.1109/CSMR.2012.46) (2012)
- [Evaluation of a static architectural conformance checking method in a line of computer games](https://doi.org/10.1145/2602576.2602590) (2014)
- [Evolution and Evaluation of the Model-View-Controller Architecture in Games](https://doi.org/10.1109/GAS.2015.10) (2015)
- [Evaluation of an architectural conformance checking software service](https://doi.org/10.1145/2993412.3003391) (2016)
- [Motivation and Impact of Modeling Erosion Using Static Architecture Conformance Checking](https://doi.org/10.1109/ICSAW.2017.15) (2017)
- [The relationship of code churn and architectural violations in the open source software JabRef](https://www.diva-portal.org/smash/get/diva2:1151038/FULLTEXT01.pdf) (2017, PDF)
- [Using repository data for driving software architecture](https://doi.org/10.1145/3183440.3195094) (2018)

### From the same time, and later

- [Studying expert initial set and hard to map cases in automated code-to-architecture mappings](https://www.diva-portal.org/smash/get/diva2:1656825/FULLTEXT01.pdf) (2021, PDF)
- [Mapping Source Code to Modular Architectures Using Keywords](https://doi.org/10.1007/978-3-031-15116-3_4) (2022)
- [Optimized Machine Learning Input for Evolutionary Source Code to Architecture Mapping](https://doi.org/10.1007/978-3-031-36889-9_28) (2023)
- [Mapping Source Code to Software Architecture by Leveraging Large Language Models](https://doi.org/10.1007/978-3-031-71246-3_13) (2024)

### Code and data

- [s4rdm3x](https://github.com/h0bb3/s4rdm3x), the tool with all four methods
- [Data and scripts from several of the studies](https://github.com/h0bb3/Replication), with [the runs behind the table](https://github.com/h0bb3/Replication/tree/master/JournalofSystemsandSoftware/specialIssue_SA_AI). [Another archive for the same paper](https://github.com/h0bb3/Replication_JSS_NBAttract) has slightly different runs for TeamMates.
- The film and the click version run the methods for real, ported from s4rdm3x and Weka. The code can be read in the pages themselves, under [GPL version 3]({{ '/assets/thesis/licenses.txt' | relative_url }}).

*The film, the click version and this post were made by AI agents, from my papers, code and data. The narrator is a synthetic stock voice made with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M).*
