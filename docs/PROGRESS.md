# Progress Tracker

**Source of truth for what is built and where to pick up.** The orchestrator updates this file after
every merged PR. Plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Current status
- **Current phase:** **Phase 7 done** 2026-12-15 (leaderboards skipped — needs a backend); **Phase 8 in progress**. Agent work done through PR #52 (2026-12-22); remaining Phase 8 items need the user (see "Next up").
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
  Final style (PR #12): Toon (C) is the only style (`src/world/style/style.ts`); picker, presets A/B, `?style=` and
  `window.__debug` removed. Quality High/Low (`src/world/quality.ts`): `?quality=low|high` pins it, else Low on ≤4
  cores or if median FPS < 40 in seconds 2–5. Low = DPR 1, 1024 shadows, no tree shadows, outlines only on
  buildings ≥120 m². Front-to-back draw order (`renderOrder.ts`) made the ink hull ~free. Iris Xe (Chrome, D3D11,
  1600×900 @1.5): street 8.9 ms High / 6.7 ms Low, overview 11.0 / 7.3 ms; 19–20 draw calls, 674k tris (High).
  Shadows are the largest remaining cost (~2.4–3 ms). Screenshots: docs/screenshots/style-final-*.jpg.
  Landmarks (PR #14) in `src/world/landmarks/`: procedural Vari Hall (rotunda + wings), Scott, Bergeron (triangle
  panel facade), Ross, Student Centres, York Lanes, Aviva, York University + Pioneer Village stations; one merged
  mesh + outline (+3 draw calls, ~+19k tris); footprints tested to stay inside OSM outlines; `withoutLandmarks()`
  empties their generic boxes; night glass glow. Screenshots: docs/screenshots/landmarks-*.jpg.
  Roofs/entrances/signage (PR #15): OSM roof height/levels/colours in buildings.json; roof shapes inferred from type
  when untagged (515 gabled, 176 skillion, 94 hipped, 361 flat) in `roofShapes.ts`; 696 rooftop mechanical boxes;
  303 doors snapped to walls (55 awnings, 10 wheelchair signs) in `src/world/entrances/` (1 instanced draw); 72
  code+name plaques from one canvas atlas (1 draw; Low only coded or ≥1500 m² buildings). High 22→24 draws,
  693k→739k tris. Also fixed character facing (Kenney models already face +Z; removed extra 180° turn).
  Parts fix (PR #17): `buildingVolumes()` = main outline (with holes, `main: true`) + parts; only the main volume
  gets roof/parapet/rooftop boxes; collision obstacles support courtyard holes (courtyards now walkable for all
  buildings); overhangs higher than `MIN_SOLID_HEIGHT` don't block walking but do block the camera. Vari Hall/Ross
  wings now solid; Dahdaleh no longer missing its main body. +5.5k tris, same draw calls.
  Props (PR #16) in `src/world/props/` + `public/data/props.json` (31 kB, from `data-pipeline/src/props.ts`): 190
  benches, 1,051 lamps (~28 m spacing, night glow), 85 bike racks, 89 bins, 10 bus shelters, 48 signs/TTC pylons;
  OSM + deterministic procedural placement (tested: never in buildings or on walkways). Instanced, +4–5 draw calls,
  ~+5k tris. Lamps and shelter back walls collide (`blocksCamera` option in RealWorld). `?props=0` hides props.
  Ambient life (PR #19) in `src/world/life/`: pedestrians on navgraph walkways (110 High / 45 Low, denser near
  Vari Hall/York Lanes/Central Square, 25% at night), generic red/white buses + cars on the 522 existing `road`
  navgraph edges (no new road data), gull flocks over open ground (hidden at night). 4 instanced draws (+4), ~+10k
  tris. `?life=0` off. Gaps: no avoidance between agents, no player–bus collision, life casts no shadows.
  Sound (PR #20) in `src/audio/`: procedural Web Audio (no files) — footsteps by surface (paved, grass, asphalt,
  gravel, steps, snow in winter), cadence from speed, landing thud; ambient layers (wind, traffic near roads, day
  birds, crowd near Vari Hall/Central Square/York Lanes, summer-night crickets) crossfaded by position/time. Starts
  on first gesture; mute button + volume (top right), `N` mutes, `?sound=0` off; suspended when tab hidden. Own
  winter helper in `src/audio/season.ts` (Dec–Mar) — swap for `src/world/season` once that merges. 12 kB lazy chunk.
  Levels are untuned (agent couldn't listen).
  Atmosphere (PR #18): season from real date (`?season=winter|spring|summer|fall`) in `src/world/season/` — winter
  snow on ground/roofs, bare deciduous + snowy conifers, falling snow (1 draw); fall foliage; tints in `SEASON_LOOKS`
  (`season.ts`). Tree wind sway in vertex shader. Golden-hour sun, seasonal fog/sky tint, night fog. Shadows every
  frame High / every 2nd frame + tighter area Low. Post-fx (`@react-three/postprocessing` 2.19.1): bloom + vignette,
  High only, dusk→night only (~+1 ms), never loaded on Low. Snowfall/PostFx mount from `Environment.tsx`.
  Screenshots: docs/screenshots/atmos-*.jpg. 443 tests after merging #18–#20.
  Intro (PR #22) in `src/intro/`: ~12 s drone flyover (Sobeys Stadium → Bergeron → Scott → Ross → Vari Hall → York
  Lanes → York U station) descending into the follow camera (same maths as its first frame, no pop); title card +
  Skip; any input skips (0.6 s glide); input locked; `O` ends it. Plays once (localStorage); `?intro=0` skip,
  `?intro=1` force (overrides deep links); skipped for `?to=`/`?from=` and reduced motion. No new draws.
  Screenshots: docs/screenshots/intro-*.jpg. 463 tests.
  My classes (PR #21): `src/core/room.ts` parses `CLH 110`, `CLH110`, `VH A`, `R S137`, `DB 0016` etc. (tested
  against real buildings.json); `src/core/schedule.ts` next class by Toronto time (week wrap, term dates, 15 min
  grace), paste import `EECS 2030 LEC Mon/Wed 10:00-11:30 CLH 110`; panel in `src/ui/classes/` (button under
  search, `C`, Esc); "Route to next class" + per-class Go; room + "Floor ~N" on destination card/arrival;
  `?class=CLH%20110`. ~32 codes added from York's official list (futurestudents.yorku.ca/firstyear/bldgcodes) via
  overrides; `public/data/buildings.json` hand-edited (codes/aliases only — pipeline raw data not on this machine;
  rebuild needs 166 MB download). Panel not visually checked (headless preview timed out). 510 tests.
  Game layer (PR #24) in `src/game/` + `src/ui/game/`: visits (~1 s within 6 m of an entrance or in courtyard; named
  enterable non-station buildings count), achievements in one data file (First Day, Explorer, Trailblazer,
  Cartographer, Night Owl, Marathon, Commuter, Snow Day, Speedrunner, Bookworm = Scott+Steacie, Collector) with toast
  + synthesized chime; quests (`Q`/🧭: Registrar/BCSS, York Lanes coffee, Library, Subway, Curtis LH) routed via
  routeStore, chained; ≤36 red collectible tokens outside entrances (1 instanced draw); progress (`P`/🏆): completion
  %, km walked, achievements grid, reset; localStorage; `?game=0` off. 531 tests.
  Modes (PR #23) in `src/modes/`: bike (`B`/🚲, 5.5 m/s, 8 with Shift, turning radius, lean; auto-dismount ~1.4 m
  before navgraph `steps` edges; 2 draws), fly/drone (`V`/🛸, WASD, E/Space up, Q/Ctrl down, drag look, 3–300 m,
  Esc exits, glides back via shared `src/intro/followPose.ts`; ▲▼ on touch). Biking time on card/HUD
  (`durationForSpeed` in route.ts; steps at walking pace). Footsteps walk-only. HUD (incl. classes/game buttons) hidden
  during intro, fades in at hand-off; quality FPS sampling starts after intro. `Q` quests ignored while flying.
  Bike seat height/lean not checked by eye. 551 tests.
  Onboarding (PR #25) in `src/ui/onboarding/`, `src/ui/help/`, `src/ui/about/`: 3-screen device-aware tutorial
  once after intro (`?tutorial=0|1`; skipped for `?to=`/`?from=`/`?class=`), help sheet (`H`/`?`/round ? button,
  keyboard + touch controls incl. bike/fly, Replay tutorial, Replay intro = reload with `?intro=1&tutorial=0`), About
  (unofficial student project, OSM ODbL, Toronto OGL, AWS Terrain Tiles, Kenney CC0, MIT libs), corner OSM
  attribution inside `HelpUI` (inside the intro-hidden HUD wrapper). Opening help closes classes/quests/progress and
  swallows all keys. Not checked visually (headless preview stuck on loading screen). 558 tests.
  Accessibility + deploy prep (PR #26): settings panel (`src/ui/settings/`, gear / `,`: quality Auto/High/Low,
  reduced motion, text size, high contrast, volume, route units, 2D toggle; localStorage). Reduced motion skips intro,
  fly-to and confetti, makes camera hand-offs instant, stills beacon/collectibles, snow 25%, CSS animations off. WCAG
  contrast fixes, focus rings, pinch zoom allowed, aria-labels, dialogs role/aria-modal, `aria-live` turn
  announcements. Plain 2D map `src/map2d/` (`?mode=2d`, settings, auto when no WebGL): search, route line, text turns,
  pan/zoom, opt-in location, OSM credit; never loads the 3D chunk. `src/audio/season.ts` removed — audio uses world
  season (winter = Dec–Feb). `vercel.json`, `netlify.toml` (SPA fallback, caching, CSP verified locally),
  `docs/DEPLOY.md`. Build 4.5 MB raw / ~2.4 MB gzip (budget 15 MB). 576 tests.
  Perf (PR #27): three.js out of the main bundle (loading-screen JS 206 → ~52 kB gzip); vendor chunks (react /
  three / R3F+drei), post-fx downloads on first bloom; `src/main.tsx` starts 3D chunk + data + chosen character in
  parallel; `terrain.bin` delta-coded Int16 cm (254 → 111 kB gzip, lossless; old formats still load;
  `scripts/terrain-to-int16.mjs`); only the chosen character loads up front. Fast-4G last byte ~3.5 s → ~2.0–2.4 s
  (headless, single run). `npm run size`, `scripts/load-waterfall.mjs`, `docs/PERF.md`. Help modal no longer swallows
  keyup (stuck fly keys fixed). Skipped GLB compression + service worker (reasons in PERF.md). 578 tests.
  UX polish (PR #28): ≤600 px game/classes panels are bottom sheets (70% height, 80% with large text); amber minimap
  + full-map dots for uncollected collectibles; intro opener 340 m out at 42° look-down, roof clearance pass
  (`src/intro/introClearance.ts`, ≥32 m over roofs within 18 m; Pioneer Village not added — detour too long); 2D map
  click/tap sets From (building or nearest node ≤60 m), right-click/long-press popup "Start here / Go here"
  (**behaviour change: plain click used to set To**), suggestions close on pick; OSM shelter boxes hidden (and out of
  collision) when props on, 15 mapped shelters get shelter-prop runs facing the road. 3D/phone sheets not seen on a
  real display. 592 tests.
  E2E (PR #29): Playwright (Chromium, SwiftShader) in `e2e/`, `npm run e2e` (26 tests, ~4 min local) against the
  production build via CSP-aware `e2e/server.mjs`; CI `e2e` job (cached Chromium, 2 retries, ~7–8 min). Covers load
  without console/CSP errors, search→route + aria-live, deep links, all panels/keys, one-panel-at-a-time, modes,
  intro, tutorial, 2D (no 3D chunk), settings persistence, phone overlaps (known failure). Fixes: CSP allows blob: +
  wasm; settings joins one-panel rule; help button no longer covers settings gear; `gameDisabled()` node crash.
  Screenshots `docs/screenshots/e2e-*.png` (first real visual check).
  Layout (PR #30): ≤900 px top bar is two rows (icons + short pill, then search); classes/quests/progress become a
  horizontal strip under search on phones; Bike/Fly bottom-left, Jump + minimap bottom-right, attribution along the
  bottom; opening a sheet hides the destination card (returns on close); faint dashed joystick hint on touch (stick
  spawns where the thumb lands); desktop hint strip width-capped; 2D zoom 44 px bottom-right, gear moved into header.
  `e2e/layout.spec.ts` checks no overlap/off-screen/side-scroll at 360×740, 390×844, 768×1024, 1600×900 incl. large
  text + high contrast. CI e2e sharded: `e2e (shard 1/2)`, `e2e (shard 2/2)` ~5m45s each (no branch protection set).
  World follow-ups (PR #31): 3D labels on near-opaque white pill with dark-red border (≥4.5:1 on any backdrop,
  `labelStyle.test.ts`), high-contrast/large-text honoured, plaques white on navy; buses stop 5–10 s at shelters
  snapped to roads (`life/stops.ts`); buses/cars solid for player/bike via `RealWorld.dynamic` circles
  (`dynamicObstacles.ts`, static grid untouched); pedestrians slow + step aside within 1.5 m (`life/avoid.ts`). No new
  draw calls. Blob shadows not done. 605 unit tests, 39 e2e.
  Life follow-ups (PR #32): blob shadows under pedestrians/buses/cars (`life/blobShadows.ts`, 1 instanced draw,
  +242 tris, fade at dusk/night, on in Low too); dynamic push-out re-resolved against static walls in
  `RealWorld.resolveCollision` (pinned between vehicle and wall → player holds position; tests incl. 300 random
  sweeps). Push-out fix unit-tested only, bus/car blobs not seen by eye.
  Atmosphere follow-ups (PR #33): post-fx `multisampling={4}` (High only; Iris Xe night ~9.0 → ~11.8 ms, MSAA 2 was
  +1.4 ms, SMAA +2.7 ms); deciduous trees get `createTreeDepthMaterial` (shared `src/world/style/treeShader.ts`) so
  shadows match leaf cut-outs and wind sway — bare winter trees cast trunk + remaining ~25% clusters (winter 29 → 31
  draws). Audio already used world season (nothing to do). Screenshots `docs/screenshots/atmos-followups-*.png`.
  React 19 (PR #34, deps only, no source changes): react 19.3.1, R3F 9.8.2, drei 10.7.9, postprocessing 3.2.2 +
  explicit `postprocessing` 6.39.6 peer; lockfile regenerated. Gzip 1024.7 → 1083.5 kB (vendor-react +20.8 kB, also
  on the 2D path; R3F+drei +16 kB; PostFx chunk +22 kB from `n8ao`, High bloom only). `?debug` draws/tris unchanged
  (Low 30 / 613k, High 34 / 758k). 621 unit tests, 39 e2e.
- **Nothing in flight** (2026-12-18). Last: g2 **merged (#50)** — `src/player/riderFeet.ts`: each leg tilts at the hip and stretches
  (0.85–1.23×) so the ball of the foot stays on its pedal (<2 cm, forward + reverse); bottom bracket moved lower/forward
  (y 0.58, z −0.10), cranks 0.07 (`bikeCrank.ts`); 923 tests. Old leg swing in riderPose only used by a test now. Agent g (`feat/p9-bike-polish`) cancelled because the user doesn't want teleport-on-bike changes. Agent h **merged (#51)**:
  MOB-10 — every tap target ≥44×44 on touch / ≤900 px screens (quests/progress buttons + ✕, classes ✕/row buttons/
  inputs/day toggles, step-free row, footer links); desktop mouse sizes unchanged; `e2e/tap-targets.spec.ts` measures
  all controls at 360×740 / 844×390 / 768×1024 + overflow (exception: links inside About text, WCAG 2.5.8).
- **QA_REPORT audit (2026-12-18, main bc9a1b2, read-only agent; code + tests + headless spot checks):** of 133 IDs + 6
  user reports: **131 fixed, 6 partly, 1 not addressed, 1 not reproduced**. Partly: NAV-09 (outdoor options left —
  covered ways/Fine Arts corridors need imagery/ground checks; indoor routes declined), MOB-10 (→ fixed #51), MAP-06 (no street labels:
  minimap data has no road names), MODE-14 (feet on pedals → fixed #50), WALK-11 (radius 0.45 m only; arm clipping unchecked),
  WALK-12 (Esc in search needs 2 presses — standard, fine). Not reproduced: MODE-13 horizon speckle (watch on real GPU).
  Not addressed: user's "audio beeps" (volumes untuned by ear — needs the user). Lightly verified: MOB-17 pinch (no
  touch test), UI-07/08 intro (headless only), GAME-07/toasts (not seen on screen), WORLD-11 (warning filtered, not
  migrated), WORLD-08 (judgement). Needs user: real phone (all MOB-*), night on own laptop, ground checks, sound by ear.
  Wave 25 (2026-12-18) all merged (#44–#49): follow-ups after #43; Opus agents in T3 worktrees, user caps 4–5 at
  once; browsers headless + `--mute-audio` + `sound=0`):**
  - a: **merged (#45)** — solid/walkable rules live only in `src/core/walkable.ts` (`isSolidVolume`, `blocksWalking`,
    `buildingVolumes`, `buildingSolids`, `footprintBase`), used by routing, RealWorld collision and the building mesh;
    `src/core/solidParity.test.ts` 50k real points, 0 mismatches (main had 0 too). Routing always ignores
    `building=shelter`; the game only when props are on. CI job `route-check` (Vite dev server, `--only=sim,facing,
    links,review --sim-sample=4`, ~1.3k routes, ~4.5 min, parallel to e2e); `walk` group local only. Canopy/overhang
    slabs have an underside face (no extra draws). 856 tests.
  - b: **merged (#44)** — bike mode always plans step-free (`avoidsSteps(stepFree, ground)` in routeStore; user's toggle
    and `?stepfree=` kept), re-plans once on walk↔bike only if needed (`needsReplan`), fly keeps its take-off ground
    mode; card toggle shows checked/greyed "· always on by bike"; no step-free way → "Get off the bike (B)". SCL/CLH/LAS
    from spawn: steps 3/3/2 → 0 on bike, original route back on foot. 869 tests. `scripts/bike-route-check.mjs` (live).
  - c: **merged (#46)** — props on route lines are now *moved* off them at placement time (≤3 m, deterministic,
    never into buildings/water/other props; `src/world/props/clearOfLines.ts`, `placement.ts`; trunks in
    `src/world/treePlacement.ts`): 61 colliders that main was dropping (19 lamps, 13 racks, 12 benches, 3 shelters,
    3 signs, 11 trees) all restored, 0 dropped (`dropBlocking` kept as safety net); Vari Hall racks solid again.
    props.json/pipeline unchanged. MODE-14 rider pose (`src/player/riderPose.ts`): hands on bars, lean, legs pedal with
    wheel incl. reversing; arms scaled to 78% while riding. MODE-16 Bethune spawn (`?from=Bethune`): start points now
    need room behind for the follow camera (`spawn.ts`); `?from=` issues 11 → 1 of 50 (CC: no room ahead, as before).
    884 tests, route-check 4,851 / 0 stuck. Screenshots `docs/screenshots/rider-pose*.png`, `spawn-bethune-*.png`.
  - d (research, no PR): **done 2026-12-18.** Baseline (coded pairs >60 m, normal mode, 2,380 pairs): p50 1.34, p90
    1.67, p99 2.81, max 7.76, 14 pairs >3×, 96 >2×. 102 OSM walkways run inside solid footprints (removed by #43).
    Ranked fixes: (1) **Vari Hall north link** — a 3 m outdoor `addEdges` link from OSM n10187458854 (43.7733367,
    −79.5033656) to the plaza at (43.7733380, −79.5033253), 0 m inside walls: spawn→Ross 167→89 m (2.63→1.41×),
    BSB 5.24→1.36×. (2) **Open archways** (`tunnel=building_passage`: Founders w1133817464, Goldfarb w868918934 /
    w1227932396): max 7.76→4.14, >3× pairs 14→8 (VC↔FC 598→262 m). (3) Fine Arts corridors (CFT/Burton/Accolade W,
    OSM `highway=corridor`): spawn→CFT 1.74→1.25×. (4) Covered ways inside outlines (Colonnade w96004861, Accolade E,
    McEwen, Quinlan, grandstand underpass) — need imagery check (arcade vs indoor). (5) York Lanes mall + York Lanes–
    Student Centre–Vari Hall covered route. (6) Ross spine / Central Square–Ross / Vari Hall–Ross — **inferred, not
    mapped**: spawn→CSQ 2.23→1.25×. (7) CSQ–Scott/Curtis weak (Ross–Scott is an open elevated terrace, `layer=2`,
    not joined to ground). All OSM-mapped together: max 3.57, 6 pairs >3×. Remaining: VC↔FC 3.40, MB↔SSB 3.24
    (McEwen/Schulich share an unlinked door at (336,−55) — check). Recommended: step 1 data-only link (1); step 2
    `passages` on buildings (open strip below `clear` height is non-solid in `walkBlockingFootprints`; mesh splits
    the wall + lintel); step 3 (bigger, 2–3 agent-days, needs user OK) `indoor` edge kind with hours + door-to-door
    fade transition ("Through Vari Hall · 42 m"), dashed ribbon on roof; hollow interiors rejected. Hours: York Lanes
    M–F 7–24 / weekend 9–17; Fine Arts M–F 6:30–23, weekend 8–20; Student Centre 24/7; Vari Hall/Ross unpublished.
    Report artefacts (scratch, may be cleared): `C:/Users/shivd/AppData/Local/Temp/claude/92ada6907e9be678/9ce441b8-d0ef-4b8c-8288-b02107dc7ba8/scratchpad/`.
    Steps 1+2 → agent e (below). Step 3 (indoor routes): **user declined** 2026-12-18.
  - e: **merged (#47, 2026-12-18, head 313b21a)** — Vari Hall north link + inferred forecourt link; open archways
    (`passages` from OSM `tunnel=building_passage`: Founders, Goldfarb ×3, 3 private terrace drive-throughs) in
    `src/core/passage.ts` / walkable.ts / collision `cuts` / building mesh (opening, lintel, plain side walls, ceiling,
    same draws). A passage end at an inner door stops at the door (end wall); doors snap to walls with passages cut out.
    `findSpawn` checks the path ahead at 0.6 m (routing clearance): `?from=` problems 0/50 (CC fixed too). Independent
    reviewer verdict: merge. 917 tests; route-check 4,851 / 0 stuck; navgraph 3,453 nodes / 4,861 edges. Detours
    (both modes): p90 1.60, p99 2.37, max 4.14, >3× 14, >2× 79; spawn→R 90 m (1.41×), VC→FC 262 m.
  - perf: **merged (#49, report only)** `docs/perf/2026-12-remeasure.md` — clean machine, Iris Xe, headed Chrome
    D3D11, prod build. **No regression vs #42** (all configs −9%…+3% vs a #42 baseline measured the same session).
    Uncapped mean ms, 2000×1000: High day street 8.5 / overview 7.2, High night 12.0 / 9.3, Low ~5.5–5.8; large canvas
    (2560×1440 → capped 2048×1152 High) High night street 12.4. Vsync on: steady 60 fps (p95 16.9 ms) everywhere; Auto
    quality stays High (worst 12.4 ms vs 25 ms trigger). High night ≈ +3.5 ms (bloom). Note: uncapped runs stall
    1.4–2.1 s every ~5–6 s from `getBufferSubData` in `src/world/GraphicsGuard.tsx` (black-frame readback waits on the
    queued frames) — not seen with vsync; use mean, not p50, for uncapped perf. Step 1 `addEdges` `vari-hall-north-plaza` (spawn→R 167→90 m, 1.41×;
    BSB 1.37×) + **inferred** `vari-hall-forecourt-north` across Vari Hall's east forecourt (≥0.6 m from walls; fixed 32
    sim-stuck BSB routes; needs a ground check). Step 2 `passages: [{id, points, width, clearance, clear}]` on buildings
    from OSM `tunnel=building_passage` (Founders, 3 Goldfarb ways, 3 private terrace drive-throughs W of campus);
    overrides `addPassages`/`removePassages`; `src/core/passage.ts` cuts the strip below `clear` (+ floor rise) and the
    rest becomes a lintel volume; `collision.ts` obstacles get optional `cuts`; mesh opening + lintel + side walls +
    ceiling, same draws. Detours (both modes): p90 1.68→1.60, p99 2.82→2.37, max 7.98→4.14, >3× 32→14, >2× 200→79;
    VC→FC 615→262 m. 889 tests; route-check 4,851 / 0 stuck. Passage sizes are 3 m defaults (no OSM width/maxheight).
    Cached raw terrain tiles don't reproduce committed `terrain.bin` (kept committed terrain) — check on next terrain
    regen.
  - Then, alone: real-GPU perf re-measure with `scripts/gpu-check.mjs` (High/Low × day/night) — PR #42 numbers were
    taken under heavy load.
- **Wave 24 (QA fixes, 8 Opus agents) — all merged (#35–#43).** Routes (PR #43, merged 2026-12-18, squash af37967):
  `NavGraph` splits curved edges (no chord corner-cutting); offline walkability step `data-pipeline/src/walkable.ts` →
  `src/core/navClean.ts` removes navgraph pieces inside solid footprints, rejoins cuts, re-snaps doors (0.6 m wall
  clearance when possible), synthetic doors, `connector` gap links (rejected if grade > 12%); `building=roof` canopies
  are raised slabs you walk under (routing + collision); `src/route/standPoint.ts` places/turns the player for Go /
  Teleport / `?from=` (arrival stand point tries lateral offsets, ≤ ARRIVAL_RADIUS−0.5); `ARRIVAL_RADIUS` = 6 =
  `VISIT_RADIUS`; "You're here" = ≤12 m straight and ≤20 m by route, with "I'm here" button; no-progress reroute
  (walk/bike only); teleport camera yaw via snap request in CameraRig (not `input.lookYaw`); invalid deep links show
  "Couldn't find"; `?to=CLH%20110` room links. Numbers: 853 tests; 4,754 routes 0 through walls (detour p90 1.68,
  max 7.98); `scripts/route-check.mjs` (live dev app) 4,851 routes / 0 stuck, DB/TFC teleports arrive (3.1/3.2 m),
  fly 20 s no reroute, teleport-while-flying 0° yaw jump — re-run by the orchestrator on the merged head. Navgraph
  3,450 nodes / 4,854 edges. Independent Opus reviewer: "merge after small fixes" → fixed by a fix agent, verified.
- **Wave 24 merged so far:** Fly + bike (PR #36): drone drag/touch look + wheel/pinch dolly (MODE-01); launch glides
  ~16 m behind / 14 m above the player looking down, red map-pin beacon over the player while flying (1 draw); drone
  sub-stepped (≤1/30 s, real-time to ~4 fps); bike S brakes then reverses ≤1.5 m/s, A/D pivot when stopped/pinned;
  fly ▲▼ where Jump was (Jump hidden in fly); panels open → drone keys/B/V ignored, Esc closes panel only; mode-aware
  hint strip `src/modes/ModeHint.tsx` with km/h; B/V ignored in overview; fly bounds = data bbox + 200 m, ceiling
  220 m. Drone pose readable from `src/modes/droneRuntime.ts`. Follow-ups: rider pose (CharacterModel.tsx), legs
  frozen while reversing (needs `Math.abs` speed in PlayerController), Help lacks bike reverse / fly wheel; far
  beacon only unit-tested.
  Search/classes/game (PR #41): room queries in search (`CLH 110` → building + room + Floor ~N; bare `110` hints);
  alias table in `src/core/search.ts` (Bookstore, Registrar, Computer Science, Pool, KN…) + shops/cafés from pois.json
  (lazy on first search); exact code → single row; dedupe stations/residences; curated empty-box suggestions; floors for
  4-digit/`110A`/basement rooms; whole search pill focuses. Schedule: end am/pm inherited, end<start rejected, type
  codes stripped, time-before-days, `Mon-Fri`, room-first lines, per-line errors; form validation, 8 s Undo delete, Esc
  closes form only; sort day+time, in-progress = Now. Quest route closes panel, Stop clears its own route. Toasts: 4.2 s
  each, max 2, top-right (desktop) / under search (phone), held while panels/card open via
  `useGameStore.getState().setToastBlocker(key, on)`. Night Owl uses Toronto time. Toast position not seen on screen.
  `?to=CLH%20110` still unsupported (deep links = B). 698 tests.
  World visuals (PR #38): tree leaf cut-out removed (sin-free hash, no wind lean) — winter = trunk + branches + snow,
  other seasons solid canopies (3 draws, deciduous 50 → 62 tris); 3D labels avoid HUD rects (class-name list in
  `src/world/Labels.tsx` — new HUD elements need `data-hud-exclude`), screen edges and the character, real DOM widths,
  max 16em ellipsis; seasonal grass tints, full snow on dark-green areas; overlapping crosswalks deduped; far ground
  layers depth-biased (MODE-13 not reproduced); plaques 2.4×0.9 m. MODE-18 "red slab" is world geometry under a low
  camera, not the ribbon (handed to C); ribbon fades within 1.5–5 m of camera, awnings <4.5 m from camera hidden
  (unverified). Screenshots `docs/screenshots/p9-trees-*.jpg`.
  Maps (PR #40): minimap + big map centre/rotate on the drone while flying (reads `src/modes/droneRuntime.ts` x/z/yaw),
  parked-character badge; big map Esc closes only the map; with map open, panel hotkeys close it and open the panel,
  other keys ignored; building labels (zoom-dependent, no overlap), pan clamped to campus, OSM/OGL credit, focus trap,
  toasts blocked while open; minimap rotate follows camera; 44 px touch targets; 2D reads/writes `?to/from/class/
  stepfree`, route kept on 3D↔2D toggle, no-match + "already there" messages, phone layout (one-line header, suggestions
  over map, footer hides while typing). `e2e/maps.spec.ts`. No street labels (no road names in data). 734 tests.
  Render/perf (PR #42): **black-screen root cause fixed** — `buildingMaterial.ts` divided by `gfH` = 0 (houses have no
  storefront row) for wall pixels below the base → NaN, spread over the frame by mipmap bloom. Fixed at source (+ no
  `normalize(0)`); post-fx buffers now 8-bit sRGB (can't hold NaN; note D3D strips `isnan()`); black-frame watchdog
  (1-row async readback every 2 s, ~6 s black → Low + notice). Night MSAA off (was ~4 ms at 2×, ~10 ms at 4×),
  half-res bloom, per-quality canvas pixel cap: High night 2000×1000 18.2 → 12.1 ms (p95 66.8 → 17.2); 3840×1950
  33.3 → 13.3 ms. Shaders + composer compiled behind the loading screen (screen stays up a bit longer). Auto quality:
  continuous rolling sampler, ignores compile hitches, lowers DPR before Low. Settings quality pick now beats
  `?quality=` (runtime High↔Low works). Context-loss notice (Reload / Low / 2D). F3 counts all passes, moved clear of
  HUD. `THREE.Clock` warning (from R3F 9) filtered. Night darker (moon/sky dimmed). No-WebGL → 2D without loading 3D
  chunks. Timings taken with CPU at 100% from other agents — re-measure alone later. Screenshots
  `docs/screenshots/p9-render-*.jpg`.
  Walking (PR #39): player/bike sub-stepped (≤1/30 s, real-time to ~4 fps; gaps >0.25 s cut); camera/intro/fly/life/
  ribbon cap dt at 0.25 s. Walk = 2.6 m/s jog, Shift 5 m/s (run anim slowed to match); touch run at 60% stick, stick
  turns gold. Colliders for benches, racks, bins, stop signs, tree trunks (block player, not camera; 15 of ~2,500 that
  would block walkways/doors left out; tested on real data). Push-out of footprints on spawn/teleport. Camera checks
  head+knee lines, rises over obstacles before pulling in, fades the character within ~2.6 m; canopies, awnings and
  shelter roofs block the camera only (fixes Ross/MODE-18 slab). `T` turbo only with `?debug`; no context menu on
  right-drag; radius 0.45 m; held keys cleared when focus enters a dialog/text field (`clearMovementInput()` in
  `src/player/input.ts`); joystick clamped on screen; 2nd finger <350 ms = pinch. Follow-ups: Bethune spawn now a high
  top-down view (character small); bare winter canopies still count for the camera; first fade recompiles a shader
  (one stutter); 2D collision (tree under a bridge blocks the deck). Merged after a local typecheck + 786 unit tests on
  main+#39.
  HUD/UI (PR #37): all UI font sizes in rem (Large = 1.25× everywhere; 3D labels, intro title and narrow-screen
  title pill stay px); landscape/short screens: search moves to the top row, card in the middle, Go/Fly/Teleport/
  Cancel pinned at the card bottom; 44 px touch targets; H/? closes help, `,` closes settings, Settings is a real modal,
  dialogs call `clearMovementInput()`; picker closes on Esc/outside + one-panel rule; phone sheets close on outside tap;
  intro clearance uses the 18 m rotunda + picks a clear final swoop (tested on real data), title on a dark plate, skip
  glide on wall-clock time; Skip-flyover pill at the top, no "(Esc)" on touch; tab order; help lists `,`, Tab, bike
  reverse, fly wheel/pinch, touch wording; card shows walk + bike time. Headless checks only (intro not seen on the
  real GPU). 795 unit tests.
- **Was in flight before:** URGENT render fix (`feat/p8-render-fix`, wave 23): user's first real-GPU run (Iris Xe, prod build) showed a
  black 3D canvas, glitches, very slow walking, 3D labels overlapping the top bar. Agent bisects #32/#33 (MSAA)/#34
  (React 19 / postprocessing 3) on the real GPU and fixes. Shadow-perf agent cancelled (user: not needed for v1).
  Also in flight: QA swarm (8 read-only Sonnet testers, real-GPU headed Chrome against the prod build on
  http://localhost:4317): walking/camera, bike+fly, search/routing, maps/2D, classes+game, UI/settings/a11y,
  phone/touch, world visuals/life. They only record issues; the orchestrator compiles them into docs/QA_REPORT.md.
  2026-12-16: all 9 agents hit the Claude API rate limit. User asked to reduce agents this time: running
  render fix + world tester; walking/modes testers cancelled. Remaining areas (walking, modes, navigation, maps, game,
  UI, mobile) still to re-test afterwards. Tester scratch work is in
  the session scratchpad `qa/<area>/`. The preview server on :4317 has a 2 h limit; restart with `npx vite preview --port 4317`.
- **QA DONE 2026-12-17 → next session: work from [docs/QA_REPORT.md](QA_REPORT.md)** (summary + fix order at the
  top; ~120 findings incl. 3 blockers: black screen on High at night, routes through buildings, fly drag-to-look).
  Screenshots in `docs/qa/`. PR #35 (render diagnosis + `scripts/gpu-check.mjs`) merged 2026-12-17. Nothing in
  flight; preview server stopped.
- **OVERNIGHT 2026-12-16 (user asleep): diagnosis only, no fixes merged.** Render-fix agent told to stop and write a
  diagnosis in its draft PR (`feat/p8-render-fix`, leave unmerged). QA testers run 2 at a time (world → walking,
  modes, navigation, maps, game, UI, mobile), resumed in their own threads. All findings go to **docs/QA_REPORT.md**;
  the next session works from that file. The harness (step 2 below) is deferred to the fix session.
- **Testing plan (agreed 2026-12-16):** (1) merge the render fix; (2) one agent builds a real-GPU QA harness
  (`npm run qa`: headed muted Chrome on the real GPU over a matrix of time/season/quality/mode; fails on black canvas
  via pixel sampling, context loss, console errors, FPS under budget; fixed-pose screenshots for before/after; a
  scripted walk + flyover frame-time benchmark) plus a shared launcher for testers, and wires what it can into CI;
  (3) exploratory QA agents, 1–2 at a time, on the remaining areas (walking, modes, navigation, maps, game, UI,
  mobile) → `docs/QA_REPORT.md`; (4) user checks feel/sound, then 3–5 students on their own devices.
  Testers must always launch browsers with `--mute-audio` and `?sound=0` (game audio beeped through the user's speakers).
- **IN FLIGHT (wave 27):** false "Stairs ahead" dismount on bike routes + bike stuck before DB on CLH→DB:
  `feat/p10-bike-stairs`, Sonnet 5.6 (medium) agent. **PR #53 open** (head f5c1829, CI green),
  independent Sonnet review running (died on an API error, resumed in its own thread; chasing a live mid-route dismount near an LSB door). Then: merge, close threads/worktrees. Follow-ups found: CLH→DB's last 46 m link
  runs through a bus shelter (170, 313) and clips Quinlan (165.8, 298.7), needs a data-pipeline fix; step-free routes to
  some SCL/LSB/ATK doors end on a short flight; CI e2e shard 2 hits its 15-min limit (`main` f4a68ff cancelled) → split
  into 3 shards.
- Wave 26 (2026-12-22, from the user's play-through) merged as #52 (squash 0ecfb0f):
  - Fly: the drone could launch inside a building (no key moved it) and stopped dead at walls. Now `chooseLaunch` +
    `droneStep` (`src/modes/drone.ts`) launch clear, slide along surfaces, keep a 3 m floor (hard minimum 0.6 m).
    WASD = arrows (level flight), Space/E up, Q down, Ctrl no longer a fly key; on-screen key guide on desktop.
  - Speeds: walk 4.5 / run 9 / bike 11 / boost 16 / drone 18 m/s near the ground. Shown travel times unchanged
    (bike uses its own 5.5 m/s constant in `travelTime.ts`).
  - Two independent reviews (second verdict: merge). 946 tests; route-check 4,851 / 0 stuck (run before the final
    drone-only fix; CI sample green on the merged head). Preview server stopped; agents' worktrees removed.
- **Next up:** other agent-doable work is exhausted (wave 25 done 2026-12-18). Remaining Phase 8 items need the user:
  phone FPS check + a quick look on the user's own
  screen (laptop real-GPU numbers are fine, `docs/perf/2026-12-remeasure.md`); ground-check the inferred Vari Hall
  forecourt link; choosing a host and
  deploying (`docs/DEPLOY.md`), custom domain, analytics choice (e.g. Plausible), testing with first-year students,
  answers to the open questions below. Data ground-checks need the user (or someone on campus).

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
| 6 | Finalize style C, remove picker/debug hook, outline perf + quality setting | `feat/p2-style-final` | [#12](https://github.com/shivdevwalia/Yorku_Navigator/pull/12) | merged |
| 7 | Landmark buildings (procedural) | `feat/p5-landmarks` | [#14](https://github.com/shivdevwalia/Yorku_Navigator/pull/14) | merged |
| 7 | Roofs, entrances/doors, wall signage | `feat/p5-roofs-entrances` | [#15](https://github.com/shivdevwalia/Yorku_Navigator/pull/15) | merged |
| 7 | Fix building parts: main outline + parts for render/collision | `feat/p5-parts-volumes` | [#17](https://github.com/shivdevwalia/Yorku_Navigator/pull/17) | merged |
| 7 | Campus props (benches, lamps, racks, shelters) | `feat/p5-props` | [#16](https://github.com/shivdevwalia/Yorku_Navigator/pull/16) | merged |
| 8 | Ambient life: pedestrians, buses, birds | `feat/p6-life` | [#19](https://github.com/shivdevwalia/Yorku_Navigator/pull/19) | merged |
| 8 | Lighting, post-fx, seasons, wind | `feat/p6-atmosphere` | [#18](https://github.com/shivdevwalia/Yorku_Navigator/pull/18) | merged |
| 9 | Sound: footsteps by surface, ambient audio | `feat/p6-sound` | [#20](https://github.com/shivdevwalia/Yorku_Navigator/pull/20) | merged |
| 9 | Cinematic intro flyover | `feat/p6-intro` | [#22](https://github.com/shivdevwalia/Yorku_Navigator/pull/22) | merged |
| 10 | My classes: room parsing, schedule, route to next class | `feat/p7-classes` | [#21](https://github.com/shivdevwalia/Yorku_Navigator/pull/21) | merged |
| 11 | Bike + fly modes, intro follow-ups | `feat/p7-modes` | [#23](https://github.com/shivdevwalia/Yorku_Navigator/pull/23) | merged (after conflict-fix agent merged main twice) |
| 12 | Achievements, quests, collectibles, progress | `feat/p7-game` | [#24](https://github.com/shivdevwalia/Yorku_Navigator/pull/24) | merged |
| 13 | Onboarding tutorial, help sheet, About/attribution | `feat/p8-onboarding` | [#25](https://github.com/shivdevwalia/Yorku_Navigator/pull/25) | merged (after conflict fix) |
| 14 | Accessibility, settings, 2D map, deploy prep | `feat/p8-a11y` | [#26](https://github.com/shivdevwalia/Yorku_Navigator/pull/26) | merged (relaunched once after rate limit) |
| 15 | Download size, bundle split, data compaction | `feat/p8-perf` | [#27](https://github.com/shivdevwalia/Yorku_Navigator/pull/27) | merged |
| 16 | UX polish follow-ups (sheets, minimap dots, intro, 2D, shelters) | `feat/p8-polish` | [#28](https://github.com/shivdevwalia/Yorku_Navigator/pull/28) | merged |
| 17 | Playwright e2e smoke tests + QA sweep + CI job | `feat/p8-e2e` | [#29](https://github.com/shivdevwalia/Yorku_Navigator/pull/29) | merged (after resume mixup) |
| 18 | HUD layout fixes from e2e findings | `feat/p8-layout` | [#30](https://github.com/shivdevwalia/Yorku_Navigator/pull/30) | merged |
| 19 | 3D label readability + life gaps | `feat/p8-world-followups` | [#31](https://github.com/shivdevwalia/Yorku_Navigator/pull/31) | merged (relaunched after rate limit; 2nd agent lost network after finishing) |
| 20 | Blob shadows + bus push-out fix | `feat/p8-life-followups` | [#32](https://github.com/shivdevwalia/Yorku_Navigator/pull/32) | merged |
| 20 | Post-fx MSAA + seasonal tree shadows | `feat/p8-atmosphere-followups` | [#33](https://github.com/shivdevwalia/Yorku_Navigator/pull/33) | merged |
| 21 | React 19 + R3F 9 + drei 10 + postprocessing 3 | `feat/p8-react19` | [#34](https://github.com/shivdevwalia/Yorku_Navigator/pull/34) | merged |
| 23 | Diagnose black screen / slow walk / label overlap on real GPU | `feat/p8-render-fix` | [#35](https://github.com/shivdevwalia/Yorku_Navigator/pull/35) | merged 2026-12-17 (`scripts/gpu-check.mjs` only; diagnosis in PR body + QA_REPORT.md) |
| 24 | QA fixes: render/perf | `feat/p9-render-perf` | [#42](https://github.com/shivdevwalia/Yorku_Navigator/pull/42) | merged 2026-12-18 |
| 24 | QA fixes: routes through buildings | `feat/p9-routes` | — | in progress |
| 24 | QA fixes: walking/camera/collision | `feat/p9-walking` | [#39](https://github.com/shivdevwalia/Yorku_Navigator/pull/39) | merged 2026-12-18 |
| 24 | QA fixes: fly + bike | `t3/fly-bike-mode-fixes` | [#36](https://github.com/shivdevwalia/Yorku_Navigator/pull/36) | merged 2026-12-18 |
| 24 | QA fixes: trees, labels, world visuals | `t3/world-visuals` | [#38](https://github.com/shivdevwalia/Yorku_Navigator/pull/38) | merged 2026-12-18 |
| 24 | QA fixes: HUD/UI/phone | `feat/p9-hud` | [#37](https://github.com/shivdevwalia/Yorku_Navigator/pull/37) | merged 2026-12-18 |
| 24 | QA fixes: minimap/big map/2D | `feat/p9-maps` | [#40](https://github.com/shivdevwalia/Yorku_Navigator/pull/40) | merged 2026-12-18 |
| 24 | QA fixes: search/classes/game | `feat/p9-search-game` | [#41](https://github.com/shivdevwalia/Yorku_Navigator/pull/41) | merged 2026-12-18 |
| 24 | QA fixes: routes (NAV-01 & co) + review fixes | `feat/p9-routes` | [#43](https://github.com/shivdevwalia/Yorku_Navigator/pull/43) | merged 2026-12-18 |
| 25 | Shared solid rules, route-check in CI, canopy underside | `feat/p9-solid-rules` | [#45](https://github.com/shivdevwalia/Yorku_Navigator/pull/45) | merged 2026-12-18 |
| 25 | Vari Hall north link + open archways (NAV-09 steps 1–2) | `feat/p9-passages` | [#47](https://github.com/shivdevwalia/Yorku_Navigator/pull/47) | merged 2026-12-18 |
| 25 | Real-GPU perf re-measure (report only) | `feat/p9-perf-remeasure` | [#49](https://github.com/shivdevwalia/Yorku_Navigator/pull/49) | merged 2026-12-18 |
| 26 | Bike polish: feet on pedals + teleport facing on bike | `feat/p9-bike-polish` | — | cancelled (user: no teleport-on-bike change) |
| 26 | Rider feet on pedals | `feat/p9-bike-feet` | [#50](https://github.com/shivdevwalia/Yorku_Navigator/pull/50) | merged 2026-12-18 |
| 26 | QA_REPORT status audit (read-only) | — | — | done (131/139 fixed; see "In flight") |
| 26 | MOB-10 tap-target leftovers | `feat/p9-tap-targets` | [#51](https://github.com/shivdevwalia/Yorku_Navigator/pull/51) | merged 2026-12-18 |
| 26 | Fly controls never stuck + faster walk/run/bike (user play-through) | `feat/p10-fly-speed` | [#52](https://github.com/shivdevwalia/Yorku_Navigator/pull/52) | merged 2026-12-22 |
| 25 | Bike crank/pedal animation synced to rider legs | `feat/p9-bike-cranks` | [#48](https://github.com/shivdevwalia/Yorku_Navigator/pull/48) | merged 2026-12-18 |
| 25 | Bike plans step-free | `feat/p9-bike-route` | [#44](https://github.com/shivdevwalia/Yorku_Navigator/pull/44) | merged 2026-12-18 |
| 25 | Prop colliders, rider pose, Bethune spawn camera | `feat/p9-props-pose` | [#46](https://github.com/shivdevwalia/Yorku_Navigator/pull/46) | merged 2026-12-18 |
| 25 | NAV-09 pass-through investigation (report only) | — | — | done (report in "In flight") |
| 22 | Shadow perf: reuse static shadow depth | `feat/p8-shadow-perf` | — | cancelled (not needed for v1) |
| 7 | Deterministic test suite under load | `feat/p1-test-stability` | [#13](https://github.com/shivdevwalia/Yorku_Navigator/pull/13) | merged |

## Known follow-ups
- A11y: 3D-scene text (building labels) contrast not measured; reduced-motion 3D paths only checked headless.
- Game: no screenshots; Marathon/Night Owl/Snow Day/Commuter/Speedrunner only unit-tested. Frost/Bronfman libraries not in data.
- Intro: Pioneer Village station not on the flight path (would double its length).
- Atmosphere: season tints eyeballed; MSAA costs ~+2–2.6 ms at night on High (if too much on the real GPU, drop to
  `multisampling={2}`); spring/fall tree shadows not screenshotted.
- Sound: volumes/filters untuned by ear. Traffic loudness only from residential/service roads — won't fix (user decision).
- Life: blob shadows/push-out fix not checked in a real play-through.
- Heights still low confidence for colleges (capped 20 m), Steacie, First Student Centre, Behavioural Sciences (9 m).
- Synthetic-only entrances: Winters College, Winters Residence, Neuroscience Lab, Sobeys Stadium (no OSM evidence;
  need a ground check).
- Only 94 of 1,146 buildings are named (the unnamed large ones are mostly off-campus/industrial); 19 have codes.
- Scott → Bergeron is 48 m (1.91×) because a mapped garden bed (`leisure=garden`) blocks the straight line; the
  route uses the mapped steps. If the bed is walkable on the ground, PR #11 body has a ready one-entry `addEdges` fix.
- Central Square → Ross link is inferred from OSM geometry, not surveyed. Vari Hall's indoor corridor (south → east
  door) not used since the world has no interiors.
- Timing tests (PR #13): wall-clock budgets are generous by default (500 ms bench, 1000 ms per QA route);
  `VITE_BENCH=1` restores strict budgets (20 ms / 50 ms) and logs timings. Vitest test/hook timeout 30 s.
- Landmarks: Ross's ramp not modelled; shapes from OSM outlines + general knowledge (no photo reference).
- Props: the 15 OSM bus-shelter buildings still render as generic boxes (could be hidden and replaced by the
  shelter prop); OSM lamps/benches without direction face the nearest walkway, so a few may face a road.
- Agents must run long tests in the foreground: one agent ended its turn waiting on a background monitor (= finished),
  and the monitor later woke it again. When resuming such an agent, `task_cancel` the old task (and its continuation)
  first so two agents never share a worktree.
- Agents' pushes can fail silently: briefs must require `git status -sb` (not "ahead") after each push; check the
  PR head matches the agent's worktree before merging.
- Roofs: ridges run along each footprint's long axis (terrace rows get ridges along the row); no domes in real data.
- World known issues: generic buildings are extruded outlines + window shader (landmarks are custom).
- Fly (#52, minor): launching in an enclosed nook (4 of 133 overhangs swept) starts low, looking straight down; small hop up
  to 3 m when leaving an overhang; fly e2e holds keys by frame count, so it could fail on a machine above ~13 fps.
- Bike "Stairs ahead — you got off" fires on step-free routes (SCL→VH, CLH→DB, BSB→SCL; also before #52): `stairsAhead`
  (`src/modes/stepZones.ts`) matches any steps edge within 1.6 m, even one beside the path. Fix idea: dismount only when the
  nearest edge is steps and the match is inside it. Also check: bike may get stuck ~43 m before DB on CLH→DB at (170, 313).
- Teleport while riding the bike ignores `teleportFacing` (PlayerController keeps the bike's own state) — **won't fix
  (user, 2026-12-18)**.
- Bike (PR #48, merged): cranks/pedals turn with the rider's leg phase (`src/modes/bikeCrank.ts`, `poseCranks` rewrites ~0.6k
  verts of the merged frame; same draws); crank moved up under the saddle (stylised high-crank frame); also fixed #46's
  rider pose accumulating every frame (CharacterModel). Feet aren't exactly on the pedals (one-bone legs, no knee) —
  fixed by #50. PR #46 committed refreshed
  e2e/layout screenshots in `docs/screenshots/` (e2e rewrites them) — harmless churn.
- Now on React 19 + R3F 9 + drei 10 (PR #34); no manual play-through of sound/touch joystick after the upgrade.
- Routes: buildings are solid (no interiors), so some detours remain after #47 (spawn→Central Square 2.23×, worst coded
  pair 4.14×). 146 connectors > 15 m only checked against buildings. `validate.ts` warns 9 named buildings have an
  unlinked non-emergency entrance. route-check.mjs needs the dev server (not the build). Prettier drift in 11 files.

## Remaining work (see IMPLEMENTATION_PLAN.md phases)
- **Phase 6 — Polish + life:** done (PRs #18–#20, #22).
- **Phase 7 — Game features:** done (PRs #21, #23, #24). Leaderboards skipped (needs a backend).
- **Phase 8 — Launch:** perf, quality presets, onboarding, About/attribution, 2D map, accessibility done. Left (needs the
  user): deploy (`docs/DEPLOY.md`), domain, analytics choice, real-phone check, sound levels by ear, ground checks,
  testing with first-year students. Optional agent work: minimap street names (MAP-06), arm clipping check (WALK-11).
- Docs refreshed 2026-12-22: status per finding in `QA_REPORT.md`, status per phase in `IMPLEMENTATION_PLAN.md`, agent
  rules in `CLAUDE.md` (Opus, max 4–5, reviewer for risky PRs), `README.md`.

## Decisions log
- 2026-12-14: Stylized game look on accurate real geography. Open data only, no Google tiles or API keys.
- 2026-12-14: Web app (Three.js + React Three Fiber + TS + Vite). Keele campus only. Repo stays public.
- 2026-12-14: Shared local coordinate frame — see "Coordinate frame" in CLAUDE.md.
- 2026-12-14: User picked art style **C (Toon, ink outlines)**.
- 2026-12-16: User confirmed `STC` = First Student Centre and `TC` (Tennis Canada) stays on the Sobeys Stadium outline.
- 2026-12-16: No more perf work for v1 (Auto quality → Low under 40 fps is enough). Shadow caching is a post-launch idea.
- 2026-12-16: Web app only — no PWA/installable phone app. No traffic sound / arterial-roads work (user: not needed).
- 2026-12-17: User asked for **Opus** subagents (`claude-opus-5-5`) for the QA-fix wave, as many as useful (8 used).
- 2026-12-17 (orchestrator, per QA MODE-03/MOB-05 + user's "walking super slow"): default walk ≈2.6 m/s, run ≈5 m/s;
  route card/HUD times stay realistic walking times.
- 2026-12-18: **No routes through buildings** (NAV-09 step 3 / indoor `indoor` edges + door-to-door transition):
  user declined. Buildings stay solid; detours handled by outdoor links + open archways only (#47).
- 2026-12-18: User overrides for agents: Opus subagents, at most 4–5 at once, browsers `--mute-audio` + `sound=0`,
  headless preferred; independent reviewer agent (plays the game) before merging risky PRs.
- 2026-12-14: Real-GPU FPS check is deferred to the end (Phase 8 perf pass). Don't ask the user before then;
  agents keep work cheap meanwhile (Iris Xe budget) and report draw calls/tris.
- 2026-12-22: User wants faster movement (walk 2.6 and bike 5.5 m/s felt slow) and arrow keys in every mode → #52.
- User asked for **Sonnet 5.6, medium effort** (`claude-sonnet-5-6`) agents from wave 27 on (replaces Opus 5.5).

## Open questions for the user
- Archives of Ontario and tennis courts not matched to a building outline (low priority).
- `?intro=1` currently overrides deep links (agent's choice) — OK?
