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
- **In flight:** data pipeline (`feat/p1-data-pipeline`), character + controller (`feat/p3-character`).
- **Next up when the data pipeline merges:** 2D debug map vs satellite; 3D world (terrain, ground layers,
  extruded buildings).

## Work log

| Wave | Task | Branch | PR | Status |
|---|---|---|---|---|
| 1 | App scaffold, core geo, CI | `feat/p1-scaffold` | [#1](https://github.com/shivdevwalia/Yorku_Navigator/pull/1) | merged |
| 1 | Data pipeline (OSM, heights, elevation) | `feat/p1-data-pipeline` | – | in progress |
| 2 | Core nav lib: navgraph, A*, search | `feat/p1-core-nav` | [#2](https://github.com/shivdevwalia/Yorku_Navigator/pull/2) | merged |
| 2 | Character + third-person controller (flat-ground stub world) | `feat/p3-character` | – | in progress |

## Known follow-ups
- Production bundle is about 1 MB (278 kB gzipped). Code-split in Phase 2.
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
- (Phase 1 end) Confirm building codes and nicknames students use.
- (Phase 2) Pick art style from the style test.
