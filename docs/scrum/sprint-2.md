# Sprint 2

**Dates:** 19–30 November 2026. **Status:** finished. The sprint was planned to end with the deadline on 24 November; because access to IE's group subscription only became usable that day, the deadline was extended to 1 December. The first deployment to Azure was on 24 November; after that every merge to `main` was deployed by the pipeline.
**Product Owner:** Lara. **Scrum Master:** Olivia. **Developers:** everyone (Ali, Olivia, Lara, Laura, Iciar, Matteo).

## Sprint goal

Deploy Pokerface to Azure through the pipeline, then complete the MVP: a full game playable with buttons and gestures, webcams at the table, the leaderboard, monitoring with an SLO, and all the documentation.

## Planning

We held Planning on Friday 20 November. Lara, as Product Owner, set the order below. We kept the agreement from the Sprint 1 Retrospective: the first successful pipeline deployment comes first, as soon as IE provides the managed identity, and we review the deployment code while we wait. Because the sprint ends on the submission deadline, we also agreed to merge small pull requests every day and to have everything merged by 23 November, so that the last day is for deployment, checks and documentation.

### Selected work

| Order | Story | Owner |
|---|---|---|
| 1 | [#2](https://github.com/iciaradelino/pokerface/issues/2) Deploy to Azure through the pipeline (carried over). The workflow and Bicep files are in `main` ([#51](https://github.com/iciaradelino/pokerface/pull/51)) | Matteo |
| 2 | [#12](https://github.com/iciaradelino/pokerface/issues/12) Act with hand gestures and [#13](https://github.com/iciaradelino/pokerface/issues/13) the gesture tutorial | Ali |
| 3 | [#17](https://github.com/iciaradelino/pokerface/issues/17) See and hear the other players at the table | Laura |
| 4 | [#15](https://github.com/iciaradelino/pokerface/issues/15) Leaderboard | Laura (service), Iciar (page) |
| 5 | [#3](https://github.com/iciaradelino/pokerface/issues/3) View, edit and delete my profile (carried over) | Iciar |
| 6 | [#16](https://github.com/iciaradelino/pokerface/issues/16) Monitoring dashboard and SLO | Matteo |
| 7 | [#11](https://github.com/iciaradelino/pokerface/issues/11) Clear message when part of the app is down (carried over), and partial failure checked both ways | Lara, Olivia |
| 8 | [#8](https://github.com/iciaradelino/pokerface/issues/8), [#9](https://github.com/iciaradelino/pokerface/issues/9) Check showdown and payout, and hidden hole cards, against their acceptance criteria (carried over) | Olivia |

Documentation for the submission: `README.md` with the live URL and the team, `docs/data-model.md` matching the migrations, this file, and the decision records (five so far: storage, poker engine, game service architecture, Azure deployment and pipeline, partial failure).

### Carried over from Sprint 1

Merged and accepted by the Sprint 1 Product Owner, but not Done until the pipeline deploys them: [#1](https://github.com/iciaradelino/pokerface/issues/1) create a profile, [#4](https://github.com/iciaradelino/pokerface/issues/4) and [#5](https://github.com/iciaradelino/pokerface/issues/5) create and join a table, [#6](https://github.com/iciaradelino/pokerface/issues/6) see the table, [#7](https://github.com/iciaradelino/pokerface/issues/7) play a hand with buttons, [#10](https://github.com/iciaradelino/pokerface/issues/10) save my chip results, and the turn timer [#14](https://github.com/iciaradelino/pokerface/issues/14) ([#38](https://github.com/iciaradelino/pokerface/pull/38)).

## Progress during the sprint

- **20 November:** IE announced how to access the group subscription. Members accept the invitation to IE's Azure directory and check `rg-sdd-3a-g5`. The pipeline's managed identity `sdd-3a-g5-github` is still being created by IE, so [#2](https://github.com/iciaradelino/pokerface/issues/2) cannot run yet.
- **22 November:** merged the partial failure decision record ([#55](https://github.com/iciaradelino/pokerface/pull/55)), the webcams at the table ([#61](https://github.com/iciaradelino/pokerface/pull/61)), and the shared camera and gesture tutorial ([#62](https://github.com/iciaradelino/pokerface/pull/62), closes [#13](https://github.com/iciaradelino/pokerface/issues/13)). Reviewing #62 found two ways the tutorial's Skip link could send players to another site; both were fixed before merging.
- **23 November:** merged the hidden-cards socket tests ([#65](https://github.com/iciaradelino/pokerface/pull/65), part of [#9](https://github.com/iciaradelino/pokerface/issues/9)), the profile page ([#67](https://github.com/iciaradelino/pokerface/pull/67), [#3](https://github.com/iciaradelino/pokerface/issues/3)), the new table layout ([#69](https://github.com/iciaradelino/pokerface/pull/69)) with the blinds marked ([#71](https://github.com/iciaradelino/pokerface/pull/71)), and video in the waiting room ([#70](https://github.com/iciaradelino/pokerface/pull/70)). The managed identity exists but has no federated credential, so the pipeline still cannot sign in to Azure; we asked IE to add it.
- **24 November:** IE added the federated credential, and the pipeline deployed to Azure for the first time: [\[live URL\]](https://calm-pond-094d13703.4.azurestaticapps.net/menu).
- **24 November:** the deadline was extended to 1 December, because the pipeline could only reach Azure from 24 November. We used the extra days for three playtests and the improvements that came out of them.
- **26 November:** merged the monitoring workbook and the SLO query ([#66](https://github.com/iciaradelino/pokerface/pull/66), [#16](https://github.com/iciaradelino/pokerface/issues/16)), waiting for Azure cold starts in the UI ([#72](https://github.com/iciaradelino/pokerface/pull/72)), and fixes from our first playtest: video between each player's newest connection, the host's pause button, and the lobby at `/menu` ([#73](https://github.com/iciaradelino/pokerface/pull/73)).
- **27 November:** check is now a held ✌️ instead of knocking twice, which players found unreliable ([#74](https://github.com/iciaradelino/pokerface/pull/74)).
- **28 November:** after a second playtest the team listed improvements and merged most of them: a player's seat is freed when they close the page ([#76](https://github.com/iciaradelino/pokerface/pull/76)), each player's last move is shown ([#77](https://github.com/iciaradelino/pokerface/pull/77)), the host can stop hands being dealt automatically ([#78](https://github.com/iciaradelino/pokerface/pull/78)), the host can remove a player and let them back in ([#80](https://github.com/iciaradelino/pokerface/pull/80), no button in the UI yet), and each seat shows the chips put in during the hand ([#81](https://github.com/iciaradelino/pokerface/pull/81)).
- **29 November:** merged showing or hiding your cards at showdown ([#83](https://github.com/iciaradelino/pokerface/pull/83)), reloading the play chips and the leaderboard after each hand ([#84](https://github.com/iciaradelino/pokerface/pull/84)), the turn clock on every seat with a fresh timer each betting round ([#85](https://github.com/iciaradelino/pokerface/pull/85)), the Next hand button in the action bar ([#86](https://github.com/iciaradelino/pokerface/pull/86)), a statistical test that the shuffle is fair ([#87](https://github.com/iciaradelino/pokerface/pull/87)), a fix for a test that failed at random ([#89](https://github.com/iciaradelino/pokerface/pull/89)), the winning hand's description such as "Pair of Aces" ([#90](https://github.com/iciaradelino/pokerface/pull/90)), the 3D chip stacks ([#91](https://github.com/iciaradelino/pokerface/pull/91)), the hand rankings cheat sheet ([#92](https://github.com/iciaradelino/pokerface/pull/92)), a more compact header ([#93](https://github.com/iciaradelino/pokerface/pull/93)), leaving the table from the menu ([#94](https://github.com/iciaradelino/pokerface/pull/94)), and a gesture ring that fills smoothly during the one-second hold ([#95](https://github.com/iciaradelino/pokerface/pull/95)).
- **30 November:** after a third playtest the team listed the last improvements and merged all of them: the show-cards button ([#96](https://github.com/iciaradelino/pokerface/pull/96)), the turn time chosen by the table's creator, which had been lost when #82 was merged into a branch that was already merged ([#98](https://github.com/iciaradelino/pokerface/pull/98), and in the create-table form [#109](https://github.com/iciaradelino/pokerface/pull/109)), freeing the seat when the tab closes ([#101](https://github.com/iciaradelino/pokerface/pull/101)), the kick button ([#102](https://github.com/iciaradelino/pokerface/pull/102)), no leaderboard on the table screen ([#103](https://github.com/iciaradelino/pokerface/pull/103)), the camera on/off button ([#104](https://github.com/iciaradelino/pokerface/pull/104)), passing the host on when the host leaves ([#99](https://github.com/iciaradelino/pokerface/pull/99)) with the host buttons following the new host ([#105](https://github.com/iciaradelino/pokerface/pull/105)), getting 500 chips two minutes after running out ([#100](https://github.com/iciaradelino/pokerface/pull/100), button [#110](https://github.com/iciaradelino/pokerface/pull/110)), switching player and deleting players instead of a separate log-out ([#106](https://github.com/iciaradelino/pokerface/pull/106), [#107](https://github.com/iciaradelino/pokerface/pull/107)), and your current hand shown under your camera ([#108](https://github.com/iciaradelino/pokerface/pull/108)).

## Done

Every story below is merged through a reviewed pull request with CI green, and deployed by the pipeline: from 24 November every merge to `main` deploys, then runs the health check and the smoke test against the live site.

- [#2](https://github.com/iciaradelino/pokerface/issues/2) Deploy to Azure through the pipeline: first deployment on 24 November, live at [calm-pond-094d13703.4.azurestaticapps.net](https://calm-pond-094d13703.4.azurestaticapps.net/menu).
- Carried over from Sprint 1 and now deployed: [#1](https://github.com/iciaradelino/pokerface/issues/1) create a profile, [#4](https://github.com/iciaradelino/pokerface/issues/4) create a table, [#5](https://github.com/iciaradelino/pokerface/issues/5) join by code, [#6](https://github.com/iciaradelino/pokerface/issues/6) see the table, [#7](https://github.com/iciaradelino/pokerface/issues/7) play a hand with buttons, [#10](https://github.com/iciaradelino/pokerface/issues/10) save my chip results, [#14](https://github.com/iciaradelino/pokerface/issues/14) turn timer.
- [#3](https://github.com/iciaradelino/pokerface/issues/3) View, edit and delete my profile ([#67](https://github.com/iciaradelino/pokerface/pull/67)).
- [#12](https://github.com/iciaradelino/pokerface/issues/12) Act with hand gestures and [#13](https://github.com/iciaradelino/pokerface/issues/13) the gesture tutorial ([#62](https://github.com/iciaradelino/pokerface/pull/62), [#74](https://github.com/iciaradelino/pokerface/pull/74), [#95](https://github.com/iciaradelino/pokerface/pull/95)).
- [#15](https://github.com/iciaradelino/pokerface/issues/15) Leaderboard ([#84](https://github.com/iciaradelino/pokerface/pull/84)).
- [#16](https://github.com/iciaradelino/pokerface/issues/16) Monitoring dashboard and SLO ([#66](https://github.com/iciaradelino/pokerface/pull/66)).
- [#17](https://github.com/iciaradelino/pokerface/issues/17) See and hear the other players ([#61](https://github.com/iciaradelino/pokerface/pull/61), [#73](https://github.com/iciaradelino/pokerface/pull/73), [#104](https://github.com/iciaradelino/pokerface/pull/104)).
- [#11](https://github.com/iciaradelino/pokerface/issues/11) Clear message when part of the app is down: the UI says "Player service unavailable" or "Tables unavailable" and keeps working, and hand results reach the players service when it is back (partial failure decision record).
- [#8](https://github.com/iciaradelino/pokerface/issues/8) Showdown and payout and [#9](https://github.com/iciaradelino/pokerface/issues/9) hidden hole cards: each acceptance criterion is covered by an engine or socket test ([#65](https://github.com/iciaradelino/pokerface/pull/65)).
- Playtest improvements beyond the plan: everything listed on 26, 28, 29 and 30 November above.

## Not done

- **Zero-downtime deploys.** The Container Apps keep one revision at a time, so a deploy restarts the game service and a hand in progress is lost (accepted in the architecture decision). Next step: blue-green with two revisions, once hands are saved as they are played.
- **Chips from a rebuy are not reported to the players service.** Only the wins and losses after it are, which we chose so the leaderboard reflects play. Next step: record rebuys explicitly if we want them to count.
- **Some videos can still fail to connect on restrictive networks.** We only use public STUN servers; a TURN server would relay the video when two players cannot connect directly, but it would be a third container, which the assignment does not allow.

## Review

We held the Sprint Review on 30 November, with an online call. We showed the product live from its public URL, a change going through the pipeline to production, and the monitoring dashboard with the SLO. The Product Owner accepted all the stories in the Done list.

## Retrospective

**Went well**

- Once IE added the federated credential, the pipeline deployed on the first day, and from then on every merge reached the live site with a health check and a smoke test.
- Three playtests turned into concrete lists of improvements, and almost all of them were built and merged within a day or two.
- In the last days we deliberately stopped keeping strictly to our own areas, so the team could finish the playtest list together. Each person said in the team chat which item they were taking before starting, so nobody built the same thing twice, and the owner of each area reviewed every change to it, which kept the code consistent (for example, the engine owner built the show-cards and kick buttons in the UI, reviewed by the UI owner). The Scrum roles stayed as planned.
- Reviews caught real problems before they reached `main`: two ways the tutorial could send players to another site ([#62](https://github.com/iciaradelino/pokerface/pull/62)), and tests that failed at random ([#89](https://github.com/iciaradelino/pokerface/pull/89)).
- We kept the contracts in `plan.md` §6 up to date in the same pull requests that changed them.

**To improve**

- We again merged most work at the end: 17 pull requests on 30 November alone, which left little time for careful review.
- Work was lost once: #82 was merged into a branch that had already been merged, so it never reached `main` until we rebuilt it in [#98](https://github.com/iciaradelino/pokerface/pull/98).
- Some documentation was left to the end, and some broke without anyone noticing: the live URL and the team list in the README, and the AI usage table, where blank lines between rows stopped it rendering as a table.
- Some pull requests mixed several features (for example #100 also contained #99), which made them harder to review.
- Some AI usage rows were not added in the same pull request as the work. We consider this a minor detail since it didn't affect our coding productivity.

**Agreement for a next sprint:** every pull request targets `main` and its branch is deleted right after merging, and each pull request updates the docs it affects, so nothing is lost and nothing is left to the last day.