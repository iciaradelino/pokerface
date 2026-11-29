# Sprint 2

**Dates:** 19–24 November 2026. **Status:** in progress. The deadline is 24 November at 23:59; the Sprint Reviews are in class on 25 and 26 November.
**Product Owner:** Lara. **Scrum Master:** Olivia. **Developers:** everyone (Ali, Olivia, Lara, Laura, Iciar, Matteo).

## Sprint goal

Deploy Pokerface to Azure through the pipeline, then complete the MVP: a full game playable with buttons and gestures, webcams at the table, the leaderboard, monitoring with an SLO, and all the documentation.

## Planning

We held Planning on friday 20th November. Lara, as Product Owner, set the order below. We kept the agreement from the Sprint 1 Retrospective: the first successful pipeline deployment comes first, as soon as IE provides the managed identity, and we review the deployment code while we wait. Because the sprint ends on the submission deadline, we also agreed to merge small pull requests every day and to have everything merged by 23 November, so that the last day is for deployment, checks and documentation.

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
- **26 November:** merged the monitoring workbook and the SLO query ([#66](https://github.com/iciaradelino/pokerface/pull/66), [#16](https://github.com/iciaradelino/pokerface/issues/16)), waiting for Azure cold starts in the UI ([#72](https://github.com/iciaradelino/pokerface/pull/72)), and fixes from our first playtest: video between each player's newest connection, the host's pause button, and the lobby at `/menu` ([#73](https://github.com/iciaradelino/pokerface/pull/73)).
- **27 November:** check is now a held ✌️ instead of knocking twice, which players found unreliable ([#74](https://github.com/iciaradelino/pokerface/pull/74)).
- **28 November:** after a second playtest the team listed improvements and merged most of them: a player's seat is freed when they close the page ([#76](https://github.com/iciaradelino/pokerface/pull/76)), each player's last move is shown ([#77](https://github.com/iciaradelino/pokerface/pull/77)), the host can stop hands being dealt automatically ([#78](https://github.com/iciaradelino/pokerface/pull/78)), the host can remove a player and let them back in ([#80](https://github.com/iciaradelino/pokerface/pull/80), no button in the UI yet), and each seat shows the chips put in during the hand ([#81](https://github.com/iciaradelino/pokerface/pull/81)).
- **29 November:** merged showing or hiding your cards at showdown ([#83](https://github.com/iciaradelino/pokerface/pull/83)), reloading the play chips and the leaderboard after each hand ([#84](https://github.com/iciaradelino/pokerface/pull/84)), and the Next hand button moved to the action bar so it no longer covers your seat ([#86](https://github.com/iciaradelino/pokerface/pull/86)). In review: the turn clock on every seat with a fresh timer each betting round ([#85](https://github.com/iciaradelino/pokerface/pull/85)), a statistical test that the shuffle is fair ([#87](https://github.com/iciaradelino/pokerface/pull/87)), a fix for a test that failed at random ([#89](https://github.com/iciaradelino/pokerface/pull/89)), and the winning hand's description at the table ([#90](https://github.com/iciaradelino/pokerface/pull/90)). Still to do from the playtest list: the show-cards button, the kick button, the 3D chips, regaining chips over time, a cheat sheet, and finding why some videos do not show.

## Done

_To fill in at the end of the sprint: each story that meets the [Definition of Done](definition-of-done.md), with its deployment run._

## Not done

_To fill in at the end of the sprint: each story that is not Done, its status and the next step._

## Review

_To fill in after the Sprint Review in class (25–26 November): what we demonstrated and what the Product Owner accepted._

## Retrospective

_To fill in after the final Retrospective: what went well, what to improve and the main agreement for a next sprint._