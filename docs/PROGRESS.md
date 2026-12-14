# Progress Tracker

**Source of truth for what is built and where to pick up.** The orchestrator updates this file after
every merged PR. Plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Current status
- **Current phase:** Phase 1 — Foundation and real campus data (Phase 3 character work started early, in parallel)
- **Built so far:** app scaffold (Vite + React 18 + TS + R3F 8 + drei 9 + zustand), `src/core/geo.ts`
  projection with tests, CI (typecheck, lint, test, build) on GitHub Actions.
  Core navigation lib in `src/core`: `data.ts` (tolerant loaders for navgraph/buildings JSON),
  `navgraph.ts` (adjacency + spatial grid, nearestNode/nearestPointOnEdge), `astar.ts` (avoidSteps, kind
  cost multipliers), `route.ts` (`planRoute`: best entrance, walking time, turn-by-turn with landmarks),
  `search.ts` (Fuse.js; exact codes rank first). 76 tests.
  Data pipeline in `/data-pipeline` (OSM API tiles, Toronto 3D Massing, AWS terrain tiles) producing
  `public/data/` (buildings 1,146, navgraph 3,022 nodes / 113 km, landuse, trees, pois, terrain 4 m grid; 2.1 MB).
  Verified end to end: real-data search + routing work (routes plan in 5–24 ms).
  Character + controls in `src/player` (4 CC0 Kenney characters, WASD/Shift/Space, follow camera, touch
  joystick, playerStore) and `src/world/WorldQuery.ts` + StubWorld + tested `collision.ts`.
  Data quality (PR #6): LiDAR per-part heights, optional `parts` field (8 buildings) + `heightMax`, overrides
  support `levels`/`parts`/`note`, block heights capped at 20 m, landmark lookup never uses unnamed buildings.
- **In flight:** real 3D campus world (PR #5, `feat/p2-world`, retry 3). It must render `parts`/`heightMax`.
- **Next up after the world merges:** style test (2–3 looks around Vari Hall) for the user to pick; then
  Phase 4 navigation UI (search bar, route on ground, minimap).

## Work log

| Wave | Task | Branch | PR | Status |
|---|---|---|---|---|
| 1 | App scaffold, core geo, CI | `feat/p1-scaffold` | [#1](https://github.com/shivdevwalia/Yorku_Navigator/pull/1) | merged |
| 1 | Data pipeline (OSM, heights, elevation) | `feat/p1-data-pipeline` | [#3](https://github.com/shivdevwalia/Yorku_Navigator/pull/3) | merged |
| 2 | Core nav lib: navgraph, A*, search | `feat/p1-core-nav` | [#2](https://github.com/shivdevwalia/Yorku_Navigator/pull/2) | merged |
| 2 | Character + third-person controller (stub world) | `feat/p3-character` | [#4](https://github.com/shivdevwalia/Yorku_Navigator/pull/4) | merged (agent's connection dropped after pushing; orchestrator opened the PR) |
| 3 | Data quality: heights, names, landmark bug, entrances | `feat/p1-data-quality` | [#6](https://github.com/shivdevwalia/Yorku_Navigator/pull/6) | merged |
| 3 | Real 3D campus world (RealWorld, terrain, ground, buildings, trees, sky/sun, labels) | `feat/p2-world` | [#5](https://github.com/shivdevwalia/Yorku_Navigator/pull/5) | draft, in progress (retry 3; earlier agents died on network loss) |

## Known follow-ups
- Production bundle is about 1 MB (278 kB gzipped). Code-split in Phase 2.
- Heights still low confidence for colleges (capped 20 m), Steacie, First Student Centre, Behavioural Sciences (9 m).
- Synthetic-only entrances: Winters College, Calumet College, Neuroscience Lab, Central Utilities, Winters
  Residence, Sobeys Stadium. Need real entrance points.
- Only 94 of 1,146 buildings are named (the unnamed large ones are mostly off-campus/industrial); 19 have codes.
- R3F 8 / drei 9 chosen for React 18 compatibility. Consider upgrading to React 19 + R3F 9 later.

## Planned next waves
- **Wave 3:** 2D debug map (data vs satellite); 3D world: terrain, ground layers, extruded buildings.
- **Wave 4:** style test (2–3 looks around Vari Hall) → user picks one; sky, sun, shadows; hook the
  character into the real world (terrain height + building collision).
- **Wave 5 (Phase 4):** search UI, routing on the real graph, route visuals, minimap.

## Decisions log
- 2026-12-14: Stylized game look on accurate real geography. Open data only, no Google tiles or API keys.
- 2026-12-14: Web app (Three.js + React Three Fiber + TS + Vite). Keele campus only. Repo stays public.
- 2026-12-14: Shared local coordinate frame — see "Coordinate frame" in CLAUDE.md.

## Open questions for the user
- Confirm building codes: Ross, First/Second Student Centre, Kinsmen, Atkinson, Chemistry, Life Sciences,
  Steacie, Burton, Goldfarb and the colleges currently have no code.
- (Phase 2) Pick art style from the style test.
