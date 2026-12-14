# Progress Tracker

**Source of truth for what is built and where to pick up.** The orchestrator updates this file after
every merged PR. Plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Current status
- **Current phase:** Phase 4 done. Wave 6 in flight (style C finalization + data follow-ups), then Phase 5.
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
  Real 3D world (PR #5) in `src/world`: RealWorld (terrain sampling, grid collision incl. parts), terrain
  mesh, ground layers, merged building mesh + window shader + `highlightBuilding(id)` (worldStore), instanced
  trees, sky/sun (real Toronto time, `?time=HH:MM`), labels, `O` overview, `F3`/`?debug` stats, loading
  screen. 18 draw calls, ~538k tris. Screenshots: docs/screenshots/world-v1*.png. **FPS on a real GPU not yet measured.**
  Minimap (PR #8) in `src/ui/minimap`: circular minimap (rotate/north-up, 3 zooms), full-screen map (`M`),
  tap building → name + `onSelectBuilding`. Route display waits on `useMinimapRoute.ts` (TODO: read routeStore).
  Navigation (PR #7): `src/route/routeStore.ts` (destination, route, status, progress.remainingPolyline),
  search bar (`/`), destination card (Go, step-free, Fly me there, Teleport), glowing route ribbon + beacon +
  building highlight, live turn HUD, auto reroute, arrival confetti, deep links `?to=` / `?from=` (codes only).
  **First usable version reached (search → route → walk).**
  Style system (PR #9): `StylePreset` A Soft Stylized / B Clean Low-Poly / C Toon (ink outlines); `?style=a|b|c`
  + temporary picker; night window glow, blue hour, label collision, spawn 8 m out from entrance, parapets,
  storefront row, grass noise. Screenshots: docs/screenshots/style-*.jpg. `window.__debug` hook is temporary.
  Integration (PR #10): minimap shows remaining route; big-map "Directions"; F3 overlay top-left; phone layout
  checked at 360×740 / 390×844; "Start from" (my position, York U / Pioneer Village stations, any building);
  `?from=` accepts names/aliases; `src/core/routeQA.test.ts` plans 25 real routes (all pass, <5 ms);
  step-free snapping uses the connected network; walkway kinds priced as footways.
  Data follow-ups (PR #11): new `addEdges` override in `data-pipeline/overrides.json` (lat/lon polylines + kind +
  evidence note; build fails if a link isn't connected). Central Square → Ross 66 m → 48 m (1.37×); Vari Hall south
  door joined near Ross's east door (~220 m → 27 m); real entrances for Calumet College (2) and Central Utilities.
- **In flight:** Wave 6b style finalization (`feat/p2-style-final`, Sonnet agent launched 2026-12-14): style C only, remove picker,
  presets A/B and `window.__debug`, cheaper outlines + High/Low quality setting, new screenshots.
- **Next up:** after Wave 6 merges, Phase 5 (landmark buildings, roofs, entrances/signage, props) in parallel.

## Work log

| Wave | Task | Branch | PR | Status |
|---|---|---|---|---|
| 1 | App scaffold, core geo, CI | `feat/p1-scaffold` | [#1](https://github.com/shivdevwalia/Yorku_Navigator/pull/1) | merged |
| 1 | Data pipeline (OSM, heights, elevation) | `feat/p1-data-pipeline` | [#3](https://github.com/shivdevwalia/Yorku_Navigator/pull/3) | merged |
| 2 | Core nav lib: navgraph, A*, search | `feat/p1-core-nav` | [#2](https://github.com/shivdevwalia/Yorku_Navigator/pull/2) | merged |
| 2 | Character + third-person controller (stub world) | `feat/p3-character` | [#4](https://github.com/shivdevwalia/Yorku_Navigator/pull/4) | merged (agent's connection dropped after pushing; orchestrator opened the PR) |
| 3 | Data quality: heights, names, landmark bug, entrances | `feat/p1-data-quality` | [#6](https://github.com/shivdevwalia/Yorku_Navigator/pull/6) | merged |
| 3 | Real 3D campus world (RealWorld, terrain, ground, buildings, trees, sky/sun, labels) | `feat/p2-world` | [#5](https://github.com/shivdevwalia/Yorku_Navigator/pull/5) | merged |
| 4 | Navigation: search, route, live directions, arrival, deep links | `feat/p4-navigation` | [#7](https://github.com/shivdevwalia/Yorku_Navigator/pull/7) | merged |
| 5 | Integration: minimap route, layout, start-from, route QA | `feat/p4-integration` | [#10](https://github.com/shivdevwalia/Yorku_Navigator/pull/10) | merged |
| 4 | Minimap + compass + full map view | `feat/p4-minimap` | [#8](https://github.com/shivdevwalia/Yorku_Navigator/pull/8) | merged |
| 4 | Art style test (3 presets) + dusk/labels/spawn fixes | `feat/p2-style-test` | [#9](https://github.com/shivdevwalia/Yorku_Navigator/pull/9) | merged |
| 6 | Data follow-ups: missing links, Vari Hall south door, real entrances | `feat/p1-data-followups` | [#11](https://github.com/shivdevwalia/Yorku_Navigator/pull/11) | merged |
| 6 | Finalize style C, remove picker/debug hook, outline perf + quality setting | `feat/p2-style-final` | — | in progress |

## Known follow-ups
- Bundle: main chunk 166 kB + lazy 3D chunk ~1 MB.
- Heights still low confidence for colleges (capped 20 m), Steacie, First Student Centre, Behavioural Sciences (9 m).
- Synthetic-only entrances: Winters College, Winters Residence, Neuroscience Lab, Sobeys Stadium (no OSM evidence;
  need a ground check).
- Only 94 of 1,146 buildings are named (the unnamed large ones are mostly off-campus/industrial); 19 have codes.
- Scott → Bergeron is 48 m (1.91×) because a mapped garden bed (`leisure=garden`) blocks the straight line; the
  route uses the mapped steps. If the bed is walkable on the ground, PR #11 body has a ready one-entry `addEdges` fix.
- Central Square → Ross link is inferred from OSM geometry, not surveyed. Vari Hall's indoor corridor (south → east
  door) not used since the world has no interiors.
- `src/core/bench.test.ts` timing assertion failed once under load (passes on rerun); flaky under parallel agents.
- Style picker is partly hidden behind the nav card on phones (goes away once a style is picked).
- World known issues: courtyards not walkable (outline-only collision); buildings are boxes + shader.
- R3F 8 / drei 9 chosen for React 18 compatibility. Consider upgrading to React 19 + R3F 9 later.

## Remaining work (see IMPLEMENTATION_PLAN.md phases)
- **Phase 5 — Landmarks + detail:** hand-modelled landmark buildings (Vari Hall rotunda, Scott Library, Bergeron,
  Student Centre, York Lanes, Ross, Aviva, subway entrances) in the chosen style; real roof shapes; doors/awnings
  at entrances; wall signage with building codes; props (benches, lamp posts, bike racks, bus shelters).
- **Phase 6 — Polish + life:** final lighting/post-fx, seasons (snow), pedestrians on paths, buses on roads,
  birds, footstep/ambient sound, cinematic intro flyover.
- **Phase 7 — Game features:** bike + fly modes, achievements, orientation quests, collectibles + campus
  completion %, "My classes" (route to a room like CLH 110).
- **Phase 8 — Launch:** perf pass on a real GPU and phones (user measures FPS with F3 then, Low vs High), quality presets, onboarding, About/attribution
  screen, privacy-friendly analytics, deploy (Vercel/Netlify), test with first-year students.

## Decisions log
- 2026-12-14: Stylized game look on accurate real geography. Open data only, no Google tiles or API keys.
- 2026-12-14: Web app (Three.js + React Three Fiber + TS + Vite). Keele campus only. Repo stays public.
- 2026-12-14: Shared local coordinate frame — see "Coordinate frame" in CLAUDE.md.
- 2026-12-14: User picked art style **C (Toon, ink outlines)**.
- 2026-12-14: Real-GPU FPS check is deferred to the end (Phase 8 perf pass). Don't ask the user before then;
  agents keep work cheap meanwhile (Iris Xe budget) and report draw calls/tris.

## Open questions for the user
- Confirm building codes: Ross, First/Second Student Centre, Kinsmen, Atkinson, Chemistry, Life Sciences,
  Steacie, Burton, Goldfarb and the colleges currently have no code.

