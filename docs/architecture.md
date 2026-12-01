# Architecture guide

We use two Node.js + Express backends and a React + Vite frontend. Each backend runs in its own container and owns its own database. We keep everything in one repository.

## Where to put code

| Owner | Area | Location |
|---|---|---|
| Ali | Gesture detection, confirmation progress and tutorial | `ui/gestures/` |
| Olivia | Poker rules: dealing, betting, hand evaluation and payouts | `services/game/src/engine/` |
| Lara | Tables API, WebSockets, timers and calls to players | `services/game/` |
| Laura | Profiles, balances, results and leaderboard; webcam video | `services/players/` and `ui/video/` |
| Iciar | Pages, table display, buttons and frontend integration | `ui/` |
| Matteo | Local setup, CI/CD, Azure and monitoring | `docker-compose.yml`, `db/`, `.github/workflows/`, `infra/`, `scripts/` |

## Repository layout

```text
pokerface/
├── services/
│   ├── players/
│   │   ├── src/          # server.js, app.js, database.js, playersRepository.js, validation.js
│   │   ├── migrations/   # Numbered SQL changes
│   │   ├── test/
│   │   ├── Dockerfile
│   │   └── package.json  # Own dependencies and lockfile
│   └── game/
│       ├── src/
│       │   ├── server.js, app.js, database.js, validation.js
│       │   ├── tablesRepository.js   # SQL for tables, seats and hands
│       │   ├── liveTables.js         # Tables in play, turn timer, saving hands
│       │   ├── engineRestore.js      # Rebuilds a table in the engine after a restart
│       │   ├── tableSockets.js       # WebSocket: state, private cards, video signalling
│       │   ├── playersClient.js      # HTTP calls to players, with a timeout
│       │   ├── resultsSender.js      # Delivers hand results, with retries
│       │   └── engine/               # Poker rules, no HTTP or database code
│       ├── migrations/
│       ├── test/
│       ├── Dockerfile
│       └── package.json
├── ui/                   # Frontend pages and components
│   ├── gestures/
│   └── video/
├── db/                   # Local databases and logins
├── scripts/              # Setup and smoke/database checks
├── infra/                # Azure Bicep
├── .github/workflows/    # GitHub Actions
├── docs/                 # Decisions, data model and Scrum
├── prototype/            # Original gesture experiment
└── docker-compose.yml
```

The players backend handles profile CRUD, hand results, profile history and the top-10 leaderboard. The game backend handles tables, the live game over WebSockets, the turn timer, the poker engine and delivering hand results to players. `ui/` holds the pages and the table, `ui/gestures/` the gesture detection and tutorial, `ui/video/` the WebRTC video, `infra/` the Bicep templates and monitoring queries, and `.github/workflows/` the CI and deploy pipeline. The deployed architecture is drawn in the [README](../README.md#architecture).

## How the parts connect

- The frontend sends actions over HTTP and receives live game state over WebSockets.
- `game` calls `players` over HTTP when someone joins and to save results after a hand. Calls need timeouts; repeated results use `handId` to avoid counting twice.
- Each service accesses only its own database. We agree on request and state formats in [plan.md](plan.md) §6 before changing them.
- Inside each backend, `server.js` handles startup, `app.js` handles HTTP routes and middleware, and `database.js` handles SQL connections, migrations and health checks.
- Keep the poker engine as ordinary functions without HTTP or database code. Put its tests in `services/game/test/`. The backend validates all actions and keeps other players' cards private.
- Add each service's SQL changes to its own `migrations/` folder and tests to its own `test/` folder. Keep applied migrations unchanged.
