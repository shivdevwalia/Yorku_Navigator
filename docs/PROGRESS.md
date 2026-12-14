# Progress Tracker

**Source of truth for what is built and where to pick up.** The orchestrator updates this file after
every merged PR. Plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Current status
- **Current phase:** Phase 1 — Foundation and real campus data
- **Next up:** Wave 1 (scaffold + data pipeline), running in parallel

## Work log

| Wave | Task | Branch | PR | Status |
|---|---|---|---|---|
| 1 | App scaffold, core geo, CI | `feat/p1-scaffold` | – | in progress |
| 1 | Data pipeline (OSM, heights, elevation) | `feat/p1-data-pipeline` | – | in progress |

## Planned next waves
- **Wave 2 (Phase 1 finish + Phase 2 start):** core navgraph + A* + search; 2D debug map comparing data
  to satellite view; 3D world: terrain, ground layers, extruded buildings.
- **Wave 3 (Phase 2):** style test (2–3 looks around Vari Hall) → user picks one; sky, sun, shadows.
- **Wave 4 (Phase 3):** character, controller, camera.
- **Wave 5 (Phase 4):** search UI, routing, route visuals, minimap.

## Decisions log
- 2026-12-14: Stylized game look on accurate real geography. Open data only, no Google tiles or API keys.
- 2026-12-14: Web app (Three.js + React Three Fiber + TS + Vite). Keele campus only.
- 2026-12-14: Shared local coordinate frame — see "Coordinate frame" in CLAUDE.md.

## Open questions for the user
- (Phase 1 end) Confirm building codes and nicknames students use.
- (Phase 2) Pick art style from the style test.
