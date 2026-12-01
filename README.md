# Pokerface

Online Texas Hold'em where you play **face to face over webcams** and act with **hand signals** instead of clicking buttons. Reading people (and hiding your own tells) is back in the game.


**Live:** [calm-pond-094d13703.4.azurestaticapps.net](https://calm-pond-094d13703.4.azurestaticapps.net)

## Team

| Member | GitHub | Area |
|---|---|---|
| Ali | [`Allaawii`](https://github.com/Allaawii) | Gestures |
| Olivia | [`oliespineira`](https://github.com/oliespineira) | Poker engine |
| Lara | [`liglesias1`](https://github.com/liglesias1) | Game service |
| Laura | [`Lauragr9`](https://github.com/Lauragr9) | Players service and video |
| Iciar | [`iciaradelino`](https://github.com/iciaradelino) | UI |
| Matteo | [`Inventure72`](https://github.com/Inventure72) | DevOps and monitoring |

Scrum roles: Sprint 0 Iciar (Product Owner) and Matteo (Scrum Master); Sprint 1 Ali and Laura; Sprint 2 Lara and Olivia. See [docs/scrum/](docs/scrum/).

## Architecture

```mermaid
flowchart LR
  browser["Browser<br/>React UI, gestures with MediaPipe, WebRTC video"]
  gh["GitHub Actions<br/>CI, then deploy with OIDC"]
  ghcr["GitHub Container Registry<br/>images tagged with the commit SHA"]
  subgraph azure["Azure resource group rg-sdd-3a-g5"]
    ui["Static Web App<br/>sdd-3a-g5-ui"]
    subgraph env["Container Apps environment sdd-3a-g5-env, Consumption, 0 to 1 replica"]
      players["players service<br/>sdd-3a-g5-players<br/>Node.js + Express"]
      game["game service<br/>sdd-3a-g5-game<br/>Express, WebSocket, poker engine"]
    end
    subgraph sql["Azure SQL server sdd-3a-g5-sql, serverless with auto-pause"]
      pdb[("sdd-3a-g5-players-db")]
      gdb[("sdd-3a-g5-game-db")]
    end
    logs["Log Analytics sdd-3a-g5-logs<br/>workbook and SLO query"]
  end
  browser -- "static files" --> ui
  browser -- "HTTPS, CORS limited to the UI" --> players
  browser -- "HTTPS actions and WebSocket state" --> game
  browser -. "WebRTC video, peer to peer, signalling relayed by game" .-> browser
  game -- "HTTP with timeout: join check, hand results" --> players
  players --> pdb
  game --> gdb
  players -. "one log line per request" .-> logs
  game -. "one log line per request" .-> logs
  gh -- "push images" --> ghcr
  ghcr -- "pull image" --> players
  ghcr -- "pull image" --> game
  gh -- "Bicep deployment and UI upload" --> azure
```

- **Two services, two databases.** `players` owns profiles, chip balances, hand results and the leaderboard. `game` owns tables, seats and finished hands, runs the poker engine, and pushes the live table to the browsers over a WebSocket. Neither service reads the other's database: `game` calls `players` over HTTP when someone joins and to deliver each hand's results ([decisions](docs/decisions.md)).
- **One replica.** A hand in progress lives in the game service's memory, so each Container App runs at most one replica and scales to zero when idle. Tables, stacks and finished hands are in SQL and survive a restart; only a hand in progress is lost.
- **The browser talks to both services directly.** The UI is static files; CORS and the WebSocket `Origin` check accept only the Static Web App's address.
- **Video and gestures stay in the browser.** Gestures are recognised locally and only the resulting action is sent. Video goes peer to peer with WebRTC, using a public STUN server; the game service only relays the connection set-up messages.
- **Locally**, `docker compose up` runs the same two services with SQL Server in a container instead of Azure SQL, and the UI on `nginx`.

The data model of both databases is in [docs/data-model.md](docs/data-model.md), and code locations in the [architecture guide](docs/architecture.md).

## Run locally

The local setup runs the whole product: both services, each with its own database in a SQL Server container, and the React UI. You can create a profile, open a table, invite players with its code in other browser windows and play full hands.

You need Docker Desktop running and Node.js 22+. On Apple Silicon, enable Rosetta emulation in Docker Desktop and give Docker at least 4 GB of memory.

```sh
node scripts/setup-local.mjs
docker compose up --build
```

The first command generates random local passwords in `.env`. It does not overwrite an existing file. `.env` is private and ignored by Git; `.env.example` lists the available settings. Keep your `.env`: changing its passwords does not update logins in an existing database.

| Component | Address |
|---|---|
| Web page | http://localhost:5173 |
| Players health | http://localhost:3001/health |
| Game health | http://localhost:3002/health |

Compose starts SQL Server, runs `db-init` to create both databases and logins, then starts the backends. `db-init` finishing with exit code 0 is normal. Each backend applies its numbered SQL migrations once, tracked in `schema_migrations`.

`/health` writes and reads a test row, then rolls back that change. Success returns `200 {"status":"ok","db":"ok","version":"local"}`; a database failure returns 503. `APP_VERSION` sets the version. Each service can access only its own database, and SQL Server is not exposed on a host port.

In another terminal:

```sh
node scripts/smoke.mjs
docker compose logs players game
```

Stop with Ctrl+C. For detached runs, use `docker compose up --build -d --wait --wait-timeout 180`, then `docker compose stop`. `docker compose down` also keeps the database volume; adding `--volumes` deletes it. Change local ports in `.env` if needed.

### Tests

Run in each of `services/players/` and `services/game/`:

```sh
npm ci
npm run lint
npm run format:check
npm run test:coverage
```

GitHub Actions runs lint, formatting, coverage and a production dependency audit on every PR and push. Coverage below 70% fails the checks. CI also builds the service images and runs the smoke test against the Compose stack with its own SQL Server container.

### UI

`docker compose up` builds the UI into `ui/dist` and serves it at http://localhost:5173. While working on the UI, use the Vite dev server instead, which reloads on every change. Stop the Compose `ui` service first, because both use port 5173:

```sh
cd ui
npm ci
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Dev server at http://localhost:5173 |
| `npm test` / `npm run test:coverage` | Vitest + Testing Library, fails below 70% coverage |
| `npm run lint` / `npm run format:check` | ESLint and Prettier |
| `npm run build` | Static files in `ui/dist` for Static Web Apps |

Service URLs come from `VITE_PLAYERS_URL` and `VITE_GAME_URL` (defaults: ports 3001 and 3002). Copy `ui/.env.example` to `ui/.env.local` to change them. Colours, fonts and shared components follow [docs/styling.md](docs/styling.md).

With the stack running, these checks also verify database isolation, migrations and removal of health-check rows:

```sh
docker compose exec -T players node --input-type=module < scripts/check-database.mjs
docker compose exec -T game node --input-type=module < scripts/check-database.mjs
```

### Azure deployment

Pokerface runs in `rg-sdd-3a-g5` in IE's Azure subscription (West Europe). Everything is created by the pipeline from the [Bicep templates](infra/); nothing is changed by hand. [`infra/foundation.bicep`](infra/foundation.bicep) creates the Log Analytics workspace, the monitoring workbook, the Container Apps environment, the SQL server with the two serverless databases, and the Static Web App. [`infra/apps.bicep`](infra/apps.bicep) creates the two Container Apps with their images, database connection strings and the UI's address.

On every push to `main`, after CI passes, the deploy job ([`deploy.yml`](.github/workflows/deploy.yml), [`infra/deploy.sh`](infra/deploy.sh)):

1. Builds both service images and pushes them to GHCR, tagged with the commit SHA.
2. Signs in to Azure with OIDC as the group's identity `sdd-3a-g5-github` (no Azure password is stored).
3. Deploys `foundation.bicep`, creates each service's SQL login with access to its own database only (`infra/init-sql.mjs`, through a firewall rule that is removed afterwards), then deploys `apps.bicep`. Each service applies its own migrations when it starts.
4. Builds the UI with the two service URLs and uploads it to the Static Web App.
5. Runs [`scripts/smoke.mjs`](scripts/smoke.mjs) against the live site for up to four minutes: both `/health` endpoints must return 200 with the database OK and the new commit's SHA as their version, and the UI must load. Otherwise the run fails.

To reproduce the setup in another resource group:

1. Create an identity that GitHub can use through OIDC for this repository's `main` branch, with Contributor on the resource group. Add its IDs as the Actions secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`.
2. Add three different generated passwords as the Actions secrets `SQL_ADMIN_PASSWORD`, `PLAYERS_DB_PASSWORD` and `GAME_DB_PASSWORD`, for example with `printf 'Pf-%s-9!\n' "$(openssl rand -hex 24)"`. Keep the service passwords stable: changing one requires rotating the matching SQL user.
3. Change the resource group and prefix in `infra/deploy.sh`, `infra/*.bicep` and `deploy.yml` if they are not `rg-sdd-3a-g5` and `sdd-3a-g5`.
4. Set the Actions variable `AZURE_DEPLOY_ENABLED` to `true` and run **CI** on `main` from the Actions tab. On the first run, make the GHCR packages `pokerface-players` and `pokerface-game` public and rerun the deploy job: it checks that Azure can pull them anonymously before creating anything.

Our first deployment ran on 24 November ([#2](https://github.com/iciaradelino/pokerface/issues/2)), and every merge to `main` has been deployed the same way since.

After a period without players, Azure needs time to start the services and resume SQL. The live UI checks service health first and retries a 503 for up to two minutes before creating profiles or opening tables. Table polling and in-game actions keep a five-second timeout.

### Monitoring

After the Azure deployment, open **Pokerface monitoring** under Azure Monitor → Workbooks. It shows request count, 5xx rate, and average and p95 response times for both services over the last 24 hours.

The game action SLO is **99% of eligible `POST /tables/:id/actions` requests return 2xx in under 300 ms over seven days**. Server errors count as failures; client errors are excluded. A window with no eligible requests shows **No data**. The same query is saved as **Pokerface action response SLO (7 days)** in the `sdd-3a-g5-logs` workspace under Logs → Queries.

To check monitoring after deployment, play a hand on the live site and wait for the request logs to arrive. In the workspace, run [requests.kql](infra/monitoring/requests.kql) followed by `Requests | take 20`. Check that both services appear in the workbook and that the game action SLO shows the action requests. Health probes, WebSocket upgrades and CORS preflights are excluded.

Monitoring is described in the [monitoring decision record](docs/decisions.md). The Scrum records are in [docs/scrum/](docs/scrum/): the [Definition of Done](docs/scrum/definition-of-done.md) and one file per sprint.

## Core experience

- Each player's browser shows the **poker table in the center** (community cards, pot, chips) with **every player's camera feed placed around it** at their seat, including your own.
- Your camera is always pointed at you. Others can see your face while you decide, just like a real table.
- You act with gestures that the app recognizes from your camera feed. Your hole cards are only visible on your own screen.

## Gestures

| Action    | Gesture                          | Real-table equivalent      |
|-----------|----------------------------------|----------------------------|
| Check     | Peace sign ✌️                    | Knocking on the table      |
| Call      | Thumbs up 👍                     | Nod / push chips           |
| Fold      | Thumbs down 👎                   | Mucking cards              |
| Raise     | Open palm, raise hand up/down to set amount, fist to confirm ✋ | Sliding chips forward |
| All-in    | Thumb, index and little finger out 🤟 | Pushing the whole stack |

- **Confirmation:** a gesture must be held for ~1 s (progress ring on your tile) so accidental movements don't count.
- **Fallback:** on-screen buttons are always available for accessibility and when detection fails.

## How it works

- **Video:** WebRTC between the players' browsers, a peer-to-peer mesh that works for up to 6 players. Connection set-up messages go through the game service's WebSocket; the video itself never reaches our servers.
- **Gesture recognition:** runs in the browser with MediaPipe's Gesture Recognizer. Only the recognised action is sent to the server, never the video. A short tutorial lets each player practise the gestures.
- **Game server:** authoritative. The game service holds the deck, deals, validates every action and the turn order, runs a turn timer (chosen by the host, 15 seconds to 5 minutes), and pushes the table to every player over a WebSocket. Clients never receive other players' hole cards.
- **Frontend:** React + Vite, built to static files and served by Azure Static Web Apps.

## What you can do

1. Create a profile with a name and colour, and edit, switch or delete it.
2. Create a private table with your choice of blinds, starting stack and turn time, and invite others with its 6-character code (2–6 players).
3. See every player's camera around the table, and turn your camera or microphone off.
4. Play full Texas Hold'em hands: blinds, betting rounds with side pots, showdown and payout, with your current hand shown under your cards and highlighted in a hand rankings cheat sheet.
5. Act with gestures or the on-screen buttons; choose whether to show your cards when you lose at showdown.
6. As the host, start, pause and delete the table, deal hands automatically or by hand, and remove players. If the host leaves, the next player becomes the host.
7. Get 500 chips again two minutes after running out, and climb the leaderboard. Play chips only, no real money.

## Later ideas

- Reactions (emoji gestures), spectator mode and hand history.
- Custom gesture mapping per player.
- Keeping a hand in progress through a restart, so deploys can switch revisions without stopping a game.

## Known limitations

- **Detection reliability** depends on lighting and camera angle; the buttons are always there as a fallback.
- **Video on restrictive networks** can fail to connect, because we only use a public STUN server and no TURN relay.
- **A deploy or a scale to zero ends the hand in progress** (tables, stacks and finished hands are kept). See the game service architecture decision.