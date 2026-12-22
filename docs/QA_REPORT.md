# QA report

Found by AI tester agents on 2026-12-16/17 (overnight run), playing the production build in **headed Chrome on the
real GPU** (Intel Iris Xe, ANGLE D3D11), muted. Severity: **blocker** (app unusable) / **major** (feature broken or very bad experience) / **minor** /
**polish**. Timings were measured while other testers shared the GPU, so absolute numbers are noisy; comparisons are
like-for-like.

How to start: read this file, then the draft [PR #35](https://github.com/shivdevwalia/Yorku_Navigator/pull/35)
(`feat/p8-render-fix`): it contains `scripts/gpu-check.mjs`, a real-GPU harness (headed muted Chrome, matrix of
time/quality/season, frame times, screenshots), and the full render diagnosis. Its `--toggle=1` runtime quality
switch does not work yet.

## Fix status (updated 2026-12-22)

**Of the 133 findings, 128 are fixed, 4 partly fixed and 1 not reproduced.** Of the user's 6 own reports, 5 are fixed
and 1 is open. Every heading below carries its status and fixing PR. The text under each heading is the **original
finding, kept as a record**: it describes the app before the fixes. Audited on 2026-12-18 against the PRs, the code on
main and headless spot checks; MOB-10 and MODE-14 were finished afterwards (#51, #50).

Still open:

| Item | Status | What's left |
|---|---|---|
| NAV-09 | partly fixed (#43, #47) | Spawn → Ross 1.41×, worst coded pair 4.14× (was 7.98×), but spawn → Central Square is still 2.23× and Scott 1.72×. Other outdoor links need an imagery or ground check. Routes through buildings: declined by the user. |
| MAP-06 | partly fixed (#40) | No street labels: the minimap data has no road names. |
| WALK-11 | partly fixed (#39) | Collision radius is now 0.45 m; nobody has checked whether arms still clip into walls. |
| WALK-12 | partly fixed (#37, #39) | Keys no longer leak into dialogs. Esc in search still takes two presses (clear, then close); recommended to leave as is. |
| MODE-13 | not reproduced (#38) | Depth bias added anyway; watch for speckle on a real GPU while moving. |
| User report: audio beeps | open | Volumes were never tuned by ear; needs the user. |

Fixed but only lightly checked: MOB-17 (no real touch test), UI-07/UI-08 (headless only), GAME-07 (toasts not seen on
screen), WORLD-11 (warning filtered, not migrated), WORLD-08 (judgement call). All MOB-* fixes were tested in emulated
viewports only, not on a real phone.

## Summary and recommended fix order (as written before the fixes)

All 8 areas were tested on 2026-12-16/17, plus a render diagnosis (PR #35). There are about 120 findings: 3 blockers,
about 30 major, and the rest minor/polish. Duplicates between testers are cross-referenced ("= X"). Fix in this order:

1. **Black screen at dusk/night on High** — WORLD-01 (reproduced 100%: overview, fly, intro, 5 spawns),
   UI-01, MODE-04, PERF-01. Likely a NaN in the HDR/bloom path (`buildingMaterial.ts`). Also add a watchdog / context-
   loss notice (UI-06). Until fixed, forcing Low at night would hide it.
2. **Routes go through buildings → player gets stuck** — NAV-01 (98/141 routes), NAV-02, NAV-03, GAME-11, MODE-17,
   WALK-01, WALK-03. Navgraph edges inside solid footprints; fix in the data pipeline + a no-progress reroute.
3. **Fly mode** — MODE-01 (drag-to-look broken, blocker), WORLD-03/MODE-F1 (character out of frame), MAP-01
   (minimap frozen), MODE-06/MOB-07 (▲ hidden on landscape).
4. **Smoothness / slow walking** — PERF-02 (dt clamp → slow motion <20 fps), PERF-03 (Auto quality never drops),
   PERF-04 (fill rate, MSAA, composer), PERF-05 (3–5 s compile freezes), MODE-03/MOB-05 (walk speed feels slow;
   touch run threshold).
5. **Trees** — WORLD-02 (winter/fall shards), WALK-05.
6. **Labels over HUD** — UI-L1, WORLD-04, WALK-06, MODE-07.
7. **Phone layout** — MOB-01 (landscape card unusable), MOB-02/03 (2D search hidden), MOB-04 (tap 🔍), MOB-10
   (tap targets), UI-02 (Large text doesn't scale).
8. **Search and schedule data** — NAV-04 (room search), NAV-05/GAME-09/10 (instant arrival), NAV-07/08 (search
   recall), GAME-01 (am/pm), MAP-04/05 (2D deep links, no-WebGL loads 3D).
9. **Everything else** (minor/polish), area by area below.

Quick wins: remove the debug turbo key `T` (WALK-07); prevent the context menu on right-drag (WALK-10); Esc
`stopPropagation` in the big map (MAP-02); make Settings a `Modal` (UI-04); `THREE.Clock` → `THREE.Timer` (WORLD-11);
put the debug overlay above the HUD and fix its counts (WORLD-07).

Ideas for later (from the testing discussion): turn PR #35's `scripts/gpu-check.mjs` into `npm run qa` (a real-GPU
black-frame/FPS check over a time/season/quality matrix, plus fixed-pose screenshots and a walk/fly benchmark), and
run it before merges. Testers must launch browsers with `--mute-audio` and `?sound=0`.

## Status of areas

| Area | Tester | Status |
|---|---|---|
| Rendering / performance (user's reports) | render-fix agent (PR #35) | done (diagnosis) |
| World visuals, life, atmosphere | QA world | done |
| Walking, camera, collision | QA walking | done |
| Bike + fly | QA modes | done |
| Search, routing, navigation | QA navigation | done |
| Minimap, full map, 2D map | QA maps | done |
| Classes, quests, game layer | QA game | done |
| UI, intro, settings, accessibility | QA UI | done |
| Phone, tablet, touch | QA mobile | done |

## User's own reports (2026-12-16, real laptop, production build)

- 3D canvas goes fully black (HTML UI + minimap still fine), "other graphics get messy".
- Walking is super slow; performance is horrible, glitchy.
- Trees glitchy / not properly rendered, even on Low.
- In fly mode the character can't be seen.
- 3D building label pills overlap the top bar / search bar.
- Game audio beeps (from the testers' browsers — volumes never tuned by ear).

## Render / performance diagnosis (PR #35)

~35 headed real-GPU runs; bisect over 138a952 (before #32), ff5a1b0 (#32), e877f5c (#33), 17cd9d3 (#34).

### PERF-01 · ✅ fixed #42 · blocker · Black 3D canvas — root cause not found
- Never reproduced in the agent's runs; no context loss or console errors; no commit in the bisect causes it.
- Not a plain context loss: a forced loss shows the light-blue page background, and three restores in ~1.7 s.
- Ranked guesses: (1) NaN/Inf in the half-float bloom of the night post-fx (High, dusk→night; user's time was
  evening); (2) GPU hang/reset under overload (4–5 s frames at composer mount, 11–14 s frames under contention);
  (3) memory pressure from 4× MSAA half-float targets at DPR 1.5.
- **Needs the user:** open the app with `?quality=low`, then with `?time=12:00`, and send `chrome://gpu` and the
  F12 console from a run that goes black.
- Also: add a black-frame / context-loss watchdog that falls back to Low (or the 2D map) with a message.

### PERF-02 · ✅ fixed #39 · major · Walking is slow motion below 20 fps
- `src/player/PlayerController.tsx:61` clamps `dt` to 1/20 s, so at 5–11 fps (measured at night on High) the player
  moves at 25–55% of real speed. Drone, camera rig and ambient life use a 0.1 s clamp with the same problem.
- Fix: sub-step or raise the clamp so movement stays real-time down to ~10–15 fps.
- Design note: walk is a realistic 1.4 m/s (Shift 4 m/s), so crossing campus takes ~15 min. Consider a faster
  default or making run the default.

### PERF-03 · ✅ fixed #42 · major · Auto quality never drops to Low
- At 5–11 fps the overlay stayed on `high` for 18–24 s in four runs. The sampler needs ≥20 frames in a 3 s window
  and is one-shot; the 3–5 s night post-fx compile frame eats the warm-up and sampling window, so it gives up.
- Fix: time-based rolling sampler that keeps watching (and can drop later), ignores compile hitches, and takes
  canvas resolution into account (it currently ignores resolution entirely).

### PERF-04 · ✅ fixed #42 · major · Overall slowness: fill rate + night post-fx composer (not React 19)

| Canvas 3840×1950 | 138a952 (before #32) | e877f5c (#33) | 17cd9d3 (#34, main) |
|---|---|---|---|
| High, night | 26.9 ms | 32.3 ms | 27.5 ms |
| High, day | 17.8 ms | — | 18.1 ms |

- Low at night on 2560×1300 (DPR 1): 8.5 ms. 2000×1000 High night: ~17 ms.
- Night composer ≈ 9 ms at 3840×1950; MSAA (#33) ≈ 5 ms of it (within noise). React 19 (#34) shows no steady-state
  regression.
- Fix, in order: cap total canvas pixels + adaptive DPR; remove MSAA and the half-float buffer, bloom at half
  resolution; prewarm the composer behind the loading screen; fix the Auto sampler (PERF-03).

### PERF-05 · ✅ fixed #42 · major · 3–5 s freezes at game start
- Every load on every commit has 2–3 shader-compile freezes of 3–5 s; the last one is the post-fx composer mounting
  just as the loading screen ends — the "glitch" the user feels at start.
- Fix: compile/prewarm all materials and the composer (`gl.compile` / `renderer.compileAsync`) behind the loading
  screen.

### WORLD-T1 · ✅ fixed #38 · major · Trees glitchy (incl. Low) — not reproduced
- Low disables tree shadows, so #33's depth material isn't involved on Low.
- Candidates: winter trees intentionally keep only ~25% of leaf clusters (may read as "broken"); the leaf cut-out
  hash uses `sin` on large arguments, which differs between Intel/ANGLE and SwiftShader; a constant wind lean skews
  every tree.
- Fix: sin-free hash or baked per-leaf flags; reconsider the winter look; verify with real-GPU screenshots at a
  tree-dense spot.

### MODE-F1 · ✅ fixed #36 · major · Character not visible in fly mode (code-read)
- The drone launches ≥18 m up, keeps the follow camera's heading and pitch and never aims at the player, so after
  the glide the character is below the view.
- Fix: aim the launch at the player and draw a marker/beacon above the player while flying.

### UI-L1 · ✅ fixed #38 · major · 3D label pills overlap the HUD
- Labels are a custom DOM pool (not drei `Html`). Placement only checks label vs label — no exclusion for the top
  bar, search or minimap. Widths come from canvas `measureText`, ignoring CSS padding and truncation of long names.
- Fix: seed the placed list with the HUD rectangles; measure real DOM widths.

### Other render findings
- **minor** · F3 overlay shows 1 draw call / 0k tris when the composer is active, and sits under the top-left buttons.
- **polish** · Every load logs a `THREE.Clock` deprecation warning.
- **note** · Headed Chrome throttles to 1 fps when its window is occluded (harness uses `--uncapped=1`).

<!-- Tester findings are appended below as each area finishes. -->

## World visuals, life, atmosphere (QA world tester)

~140 page loads, 25+ scenarios: 12 times of day, all seasons, Low/High, follow/overview/fly, 12 landmark + 48
building-code spawns. Screenshots: `docs/qa/world-*.jpg`. No WebGL context loss and no console errors in any run.

### WORLD-01 · ✅ fixed #42 · blocker · Canvas goes fully black on High at dusk/night — REPRODUCED (the user's black screen)
- **Conditions:** High quality + post-fx composer (mounts when `lightingState.bloom` > ~0.14), i.e. roughly
  **16:00–09:00** (15:30 fine, 16:15 black; 08:30 black, 09:30 fine). Any season. **Low never goes black.**
- **Repro A (overview):** `http://localhost:4317/?intro=0&tutorial=0&quality=high&time=22:00`, press `O` → black,
  100% (~30 runs). `O` again restores.
- **Repro B (fly):** same URL, `V`, hold `E` ≥1 s → ~97% black; 100% after ~8 s of climbing. Back to follow recovers.
- **Repro C (default intro):** `?intro=1&tutorial=0&time=17:00` (or 22:00, or a plain load at real Toronto night
  time) → black from ~3 s to ~10 s, then the game appears at the hand-off. Noon is fine.
- **Repro D (follow camera):** `?from=ACE`, `ACW`, `STC`, `PSE`, `VC` at 19:30/22:00/02:00 on High → fully black,
  stays black after zoom, with `props=0&life=0&game=0` too. The other 44 codes are fine. Depends on what is in view,
  which is why it looks random in normal play.
- **Lead (hypothesis):** a NaN/Inf pixel spreading through the bloom blur. The same views render fine on Low, so it
  is the HDR/bloom path, not geometry. Candidate source: `normalize(vBNormal)` or the night window glow in
  `src/world/buildingMaterial.ts` on a building with degenerate geometry (zero-length normal) → NaN → bloom blur
  spreads it over the whole frame. Fix the NaN at source and clamp/sanitize the bloom input (e.g. `max(x, 0.)`,
  `isnan` guard) so one bad pixel can never black out the frame.
- Screenshots: `docs/qa/world-01-black-overview.jpg`, `world-01-black-ACE.jpg`, `world-01-black-intro.jpg`.

### WORLD-02 · ✅ fixed #38 · major · Trees look broken in fall and winter (the user's glitchy trees)
- **Winter (bare trees):** the canopy is drawn as disconnected bright-green and white flat shards floating around
  the trunk — looks like a shredded mesh, not branches. On both High and Low (same leaf cut-out shader).
- **Fall:** faceted canopies with triangular see-through holes — looks torn, not stylized.
- Spring and summer trees are fine.
- Repro: `?intro=0&tutorial=0&quality=low&season=winter&time=12:00&from=CLH`, wheel-zoom out one notch; also
  `season=fall&from=FRQ`. 100%.
- Expected: solid foliage; in winter, bare (snow-covered) branches with no green shards.
- Screenshots: `docs/qa/world-02-winter-trees-low.jpg`, `world-02-winter-trees-high.jpg`, `world-02-fall-trees.jpg`.

### WORLD-03 · ✅ fixed #36 · minor · Fly mode glides the camera away from the character
- Press `V` at spawn: the camera rises while looking at the building, so the character leaves the frame at once.
  The character is drawn normally (flying back with `S` shows it). Explains "character invisible in fly mode";
  at night WORLD-01 also hides it. Same as MODE-F1. Screenshot: `docs/qa/world-03-fly-character.jpg`.

### WORLD-04 · ✅ fixed #38 · minor · 3D labels slide under the top bar and HUD buttons
- In fly/overview, label pills appear faded and partly hidden behind the search bar and the My classes / Quests /
  Progress buttons, and clipped at the left edge (e.g. "Lumbers Building" under search). Same root cause as UI-L1.
- Screenshots: `docs/qa/world-04-labels-under-hud.jpg`, `world-04-labels-overview.jpg`.

### WORLD-05 · ✅ fixed #39 · minor · Tree canopy fills the screen at some spawns
- `?intro=0&tutorial=0&quality=high&season=summer&time=12:00&from=ACE`: the follow camera sits inside/behind a
  canopy; a solid green mass covers half the character. Clears after ~1.5 s of walking. Expected: trees between
  camera and player fade out, or the camera avoids them. Screenshot: `docs/qa/world-05-canopy-spawn.jpg`.

### WORLD-06 · ✅ fixed #39 · minor · Ross spawn mostly covered by the red awning
- `?from=R`: a huge red awning covers the lower half of the screen. Spawn/camera should avoid it.
  Screenshot: `docs/qa/world-06-ross-awning.jpg`.

### WORLD-07 · ✅ fixed #42 · polish · F3/`?debug` stats wrong when bloom is on; overlay under the HUD buttons
- Reads only the last composer pass → "1 draw call / 1 tri" at dusk/night on High. Overlay text is partly behind
  My classes / Quests / Progress. (Same as the PR #35 finding.)

### WORLD-08 · ✅ fixed #42 · polish · Night reads as dusk
- `?time=22:00` / `02:00`: mean luminance ~125–146/255, ground mid-grey; 02:00 looks like overcast dusk.
  Judgement call. Screenshot: `docs/qa/world-08-night.jpg`.

### WORLD-09 · ✅ fixed #38 · polish · No grass change in fall/spring; blotchy winter ground
- Fall/spring grass is the same vivid green as summer. Winter snow ground shows large faint green/grey rectangular
  patches (e.g. at Bergeron). Screenshot: `docs/qa/world-09-winter-ground.jpg`.

### WORLD-10 · ✅ fixed #38 · polish · Overlapping crosswalk stripes at Pioneer Village
- `?from=Pioneer Village Station`, zoom out: several zebra sets cross in a fan. Screenshot:
  `docs/qa/world-10-crosswalks.jpg`.

### WORLD-11 · ✅ fixed #42 · polish · `THREE.Clock` deprecation warning on every load (use `THREE.Timer`).

### WORLD-12 · ✅ fixed #38 · polish · Door plaques too small to read at the default follow distance (e.g. "SCL / Scott Library").

**Worked fine:** day rendering on Low and High; terrain/ground (no z-fighting or holes); building outlines, windows,
roofs, rooftop boxes, parapets; all landmarks; doors/awnings on walls; shadows stable (no shimmer/acne/popping);
props incl. lamp pools at night; pedestrians; spring/summer trees; winter snow on ground/roofs + falling snow; fall
colours; overview and fly in daylight; zoom clamps; switching to Low fixes the black screen.

## Bike + fly modes (QA modes tester)

~28 scenarios, headed Chrome on Iris Xe, muted. Screenshots: `docs/qa/mode-*.jpg`. No context loss; only the
`THREE.Clock` warning. FPS at 60 once window throttling was disabled.

### MODE-01 · ✅ fixed #36 · blocker · Drag-to-look does nothing in fly mode — the drone can't be turned or aimed
- `?intro=0&tutorial=0&time=12:00&quality=low&from=Vari%20Hall`, press `V`, drag the mouse any direction (or wheel):
  camera direction stays exactly the same (before/after screenshots pixel-identical). Help + hint say "drag to look".
- Likely cause: `src/.../CameraRig.tsx:88-89` calls `consumeLook()` every frame while `drone.active`, discarding the
  drag before `DroneCamera` reads it.
- Consequences: WASD only relative to the launch heading; you can fly to the ±1900 m bound with no way to look
  around; first frame after launch is often a roof/wall. Walk/bike orbit-drag work. 100%.
- Screenshot: `docs/qa/mode-01-fly-enter.jpg`.

### MODE-02 · ✅ fixed #39 · major · Movement is frame-rate dependent below 20 fps (= PERF-02)
- At ~1 fps, 3 s of W moved 0.17 m walking / ~0 m on the bike; at 60 fps 4.19 m. `PlayerController` clamps
  `dt = min(delta, 1/20)`. High winter at 9–17 fps → ~45–85% speed.

### MODE-03 · ✅ fixed #39 · major · Walking feels too slow even at 60 fps
- Walk 1.4 m/s, run ~4 m/s, bike 5.5 / 8 m/s. 140 m to Ross takes ~100 s on foot. Realistic but slow for a game;
  matches the user's complaint. Suggest faster default walk (or run by default).

### MODE-04 · ✅ fixed #42 · major · Black canvas in fly mode on High from ~17:30 through night (= WORLD-01)
- `?time=22:00&quality=high`, `V` → black, only HTML labels; landing restores; Low fine.

### MODE-05 · ✅ fixed #36 · major · Bike pinned against a wall can't turn or reverse; default spawn faces a wall
- `?intro=0&tutorial=0&from=Vari%20Hall`, `B`, `W`: bike creeps into the door wall and sticks. W+A for 3 s turned
  0.13 rad and didn't move. S/ArrowDown do nothing (no reverse). Same after ramming a wall at 8 m/s. Only escape:
  dismount, walk away, remount. Need reverse/pivot. Screenshot: `docs/qa/mode-05-bike-pinned.jpg`.

### MODE-06 · ✅ fixed #36 · major (touch, landscape) · Fly ▲ Up button hidden under the top-right HUD
- Touch context 844×390, tap 🛸 Fly: ▲ sits under the Maya pill and ?/gear buttons. Also a meaningless Jump button
  is shown in fly mode. Screenshot: `docs/qa/mode-06-touch-fly.jpg`.

### MODE-07 · ✅ fixed #38 · major · Labels overlap the top bar in fly mode (= UI-L1 / WORLD-04)
- "Curtis Lecture Halls" clipped at the top edge; "York University Plant Growth Facility", "Steacie…" under the
  Maya pill and gear/? buttons.

### MODE-08 · ✅ fixed #37 · minor · "Skip flyover (Esc)" pill covers the Walk/Fly buttons during "Fly me there"
- `?from=Ross&to=Scott`, "Fly me there". Screenshot: `docs/qa/mode-08-skip-pill.jpg`.

### MODE-09 · ✅ fixed #36 · minor · Esc inconsistent with panels open while flying
- Classes panel open in fly + Esc → closes the panel AND exits fly. Help open + Esc → closes only Help. Also `V` is
  ignored with Classes open, but E/Space still move the drone.

### MODE-10 · ✅ fixed #36 · minor · Bottom hint strip isn't mode-aware; no speed indicator
- In fly it still says "Space jump · drag to look · B bike". Screenshot: `docs/qa/mode-10-hint-strip.jpg`.

### MODE-11 · ✅ fixed #36 · minor · `B` in overview (`O`) toggles the mode invisibly
- Ride, `O`, `B`: mode flips to walk but the bike model stays visible until you leave overview. `V` in overview is
  accepted too and takes effect on leaving overview.

### MODE-12 · ✅ fixed #36 · minor · Fly bounds too generous; beyond campus is a flat green void
- Up to ±1900 m / 300 m; past ~±1000 m everything is flat green. Screenshot: `docs/qa/mode-12-fly-bounds.jpg`.

### MODE-13 · ⚪ not reproduced (#38) · minor · Dashed speckle artifacts near the horizon at 200–300 m (Low)
- Probably far ground-layer/road geometry z-fighting. Screenshot: `docs/qa/mode-13-horizon-speckle.jpg`.

### MODE-14 · ✅ fixed #36, #46, #48, #50 · polish · Rider pose / bike scale
- Arms stick straight out sideways; one leg hangs stiffly; bike small next to the chibi rider (wheel top at knee);
  from behind the bike reads as a thin black pole. Seat height OK, lean works. Screenshot:
  `docs/qa/mode-14-rider-pose.jpg`.

### MODE-15 · ✅ fixed #42 · polish · `?debug` overlay partly covered by My classes / Quests / Progress (= WORLD-07).

### MODE-16 · ✅ fixed #39, #46 · minor · Camera inside the character at the Bethune spawn
- `?from=Bethune`: camera ~2.4 m from the player, a giant head fills the screen. Screenshot:
  `docs/qa/mode-16-bethune-camera.jpg`.

### MODE-17 · ✅ fixed #43 · minor · Paths/routes lead into building walls
- From the Vari Hall spawn, the footway north (-123,-16) ends at a closed door; the bike sticks there. The walking
  route ribbon from Vari Hall also runs into the wall. Screenshot: `docs/qa/mode-17-route-into-wall.jpg`.

### MODE-18 · ✅ fixed #39 · minor · Route ribbon covers the lower third of the screen like a red slab
- `?from=Ross&to=Vari%20Hall`, Go, bike mode. Screenshot: `docs/qa/mode-18-ribbon-slab.jpg`.

**Character "invisible" in fly mode:** confirmed — no drone model (first-person view) and the camera launches up
and away from the character, so it's out of frame (see WORLD-03). **Trees glitchy:** not reproduced by this tester
(summer/daylight only).

**Worked fine:** B toggle; bike cruise 5.5 / boost 8 m/s; turning radius 4.17 m (4.2 computed); wall hits don't
clip; auto-dismount before Ross steps with message; biking time on card; following a route by bike; fly WASD/arrows,
Shift ×2, E/Space up, Q/Ctrl down, 300 m ceiling and ground +3 m floor; Esc glides back exactly; no stuck keys on
blur; rapid B/V switching; B/V ignored while typing, in Help, during intro and "Fly me there"; O during bike/fly;
night bike on High; touch Fly/Land + bike mount.

## Walking, camera, collision (QA walking tester)

~40 loads × 16 season/time/quality combos, 50 building-code teleports, 192-sample camera sweep. Screenshots:
`docs/qa/walk-*.jpg`. No console errors, no context loss. **This tester never saw the black screen** (its runs
were in follow-camera views that WORLD-01 shows are usually fine).

### WALK-01 · ✅ fixed #43 · major · Teleport/arrival can put the player inside a building (camera inside walls)
- `?intro=0&tutorial=0&sound=0&to=BSB`, Teleport → player at (−117.6, 20.5), inside Vari Hall, 43 m from Behavioural
  Sciences. `?to=BU` → 0.4 m from the entrance, inside Burton, camera inside the building. `?to=CFT`, `?to=DB` →
  camera inside, screen dark purple. Of 50 codes: 4 visibly broken, 2 more with the camera inside walls.
- Screenshots: `docs/qa/walk-01-teleport-BSB.jpg`, `walk-01-teleport-DB.jpg`.

### WALK-02 · ✅ fixed #39, #46 · major · Player walks through trees, benches, bike racks, bins and bus-stop signs
- 15/15 passes went straight through (closest approach 0.0–0.07 m). Only lamp posts and shelter back walls collide
  (`propColliders.ts`). Gap, not a regression. Screenshots: `docs/qa/walk-02-through-tree.jpg`,
  `walk-02-through-bench.jpg`.

### WALK-03 · ✅ fixed #39 · minor · Inside a solid footprint there's no push-out
- After a bad teleport (or "Start here") the player walks freely inside the building. 12 of 70 sampled navgraph nodes
  lie inside outlines (Lassonde, Founders, Accolade East, Schulich, Petrie…). Can't happen by walking.
  Screenshot: `docs/qa/walk-03-inside-lassonde.jpg`.

### WALK-04 · ✅ fixed #39 · minor · At max zoom near Vari Hall a roof slab hides most of the character
- Camera above the roof (not inside), no occlusion handling. Screenshot: `docs/qa/walk-04-roof-occlusion.jpg`.

### WALK-05 · ✅ fixed #38 · minor · Trees: detached flat leaf shards, even on Low (= WORLD-02)
- In winter the shards are still bright green with white patches. Screenshot: `docs/qa/walk-05-trees-winter-low.jpg`.

### WALK-06 · ✅ fixed #38 · minor · 3D labels in the top-bar band and over the character (= UI-L1)
- "Stedman Lecture Halls", "First Student Centre" beside the search box; "…ilding" behind the title pill; faint
  "Bergeron Centre…" label drawn over the character's head at min zoom. Screenshot: `docs/qa/walk-06-labels-fly.jpg`.

### WALK-07 · ✅ fixed #39 · minor · Debug "turbo" key `T` live in production; walking slow for 400 m routes
- `T` triples speed (≈4.2 m/s walk, ≈12 m/s with Shift); not in help; inflates km walked and Marathon/Speedrunner.
  Remove or gate behind `?debug`. Walk 1.37–1.40 m/s, run 3.86–4.0 m/s; `?to=SCL` = 405 m ≈ 5 min on foot.

### WALK-08 · ✅ fixed #36 · minor · Fly mode starts with the character off-screen, nothing marks it (= WORLD-03, MODE-F1)
- After `V` the player projects to screen y=1176 (below a 900 px frame). Screenshot: `docs/qa/walk-08-fly-start.jpg`.

### WALK-09 · ✅ fixed #41 · polish · Up to 3 stacked "New place" toasts at bottom-centre cover the character.

### WALK-10 · ✅ fixed #39 · polish · Right-drag orbits but the browser context menu pops on release (`contextmenu` not prevented).

### WALK-11 · 🟡 partly fixed #39 · polish · Character's arms clip into walls (collision radius 0.4 m < model width).
- Screenshot: `docs/qa/walk-11-wall-overlap.jpg`.

### WALK-12 · 🟡 partly fixed #37, #39 · polish · Help/search don't pause movement; Esc in search needs two presses
- With help open a held S keeps walking. With text typed, the first Esc only clears the text.

### WALK-13 · ✅ fixed #42 · polish · `?debug` reads draws=1 tris=1 on High at dusk/night (= WORLD-07).

**Not conclusive:** player–vehicle collision (no vehicle passed in 6 × 20 s on roads; needs a targeted test).

**Worked fine:** walk/run speeds match constants; arrows + Right Shift; opposite keys cancel; jump 0.79 m / 0.65 s,
clean landing; wall sliding; zoom clamp 2.5–24 m; camera pulls in at walls, no clipping in a 96-sample sweep, no
ground clipping; overview toggle; terrain following (70 nodes, 0 falls/stuck); lamp posts block; no movement while
typing in search; keys clear on blur; resize; walking in every season/time/quality.

## Minimap, full map, 2D map (QA maps tester)

1600×900 + 390×844 phone, real GPU. Screenshots: `docs/qa/map-*.jpg`. No page errors, no context loss.

### MAP-01 · ✅ fixed #40 · major · Minimap and big map ignore the drone in fly mode
- `?intro=0&tutorial=0&quality=low&life=0&sound=0&time=12:00&season=summer`, `V`, fly tens of metres: minimap and
  `M` map stay frozen at the grounded character's spawn. Should show the drone's position/heading (or "you're
  flying"). Screenshot: `docs/qa/map-01-fly-minimap.jpg`.

### MAP-02 · ✅ fixed #40 · minor · Esc with the big map open also ends fly mode
- Big map's Esc handler calls `preventDefault` but not `stopPropagation`. Esc should close only the map.

### MAP-03 · ✅ fixed #40 · minor · Panel hotkeys open hidden panels behind the big map
- With `M` open, `C`/`Q`/`P` open Classes/Quests/Progress at z-index 40/45 *behind* the map and take focus; one Esc
  closes both. `/` focuses the hidden search input. `H` and `,` do render on top (inconsistent).
  Screenshot: `docs/qa/map-03-panel-behind-map.jpg`.

### MAP-04 · ✅ fixed #40 · major · 2D map ignores `?to=`/`?from=`; 3D→2D toggle drops the route
- `?mode=2d&to=VH&from=SCL` → From/To empty, no route. Same after switching from 3D (with `to=SCL`) via settings.
  Screenshot: `docs/qa/map-04-2d-no-route.jpg`.

### MAP-05 · ✅ fixed #42 · major · No-WebGL auto-fallback downloads the 3D chunks before showing 2D
- Chrome with `--disable-3d-apis --disable-gpu`: 2D appears, but `GameCanvas`, `vendor-r3f`, `vendor-three`,
  `labelPool`, `propSet`, `sun`, `propColliders` are all fetched first — the heaviest bundles, on the weakest
  devices. Detect WebGL before importing the 3D chunk. (Explicit `?mode=2d` is fine.)

### MAP-06 · 🟡 partly fixed #40 · minor · Big map has no building/street labels
- Only unlabelled shapes; names only after a tap; tapping unnamed ground silently clears the selection.
  Screenshot: `docs/qa/map-06-bigmap-no-labels.jpg`.

### MAP-07 · ✅ fixed #40 · minor · Big map pans without limit; far zoom-out poor
- Min zoom: campus is a ~280–420 px square with huge collectible dots; dragging far leaves a blank screen ("Centre
  on me" recovers). Screenshot: `docs/qa/map-07-pan-blank.jpg`.

### MAP-08 · ✅ fixed #40 · polish · Toasts draw over the full-screen map. Screenshot: `docs/qa/map-08-toast-over-map.jpg`.

### MAP-09 · ✅ fixed #40 · polish · Minimap "up" follows the character heading, not the camera
- During a camera orbit the minimap stays heading-up while the 3D view is rotated ~90°; realigns after ~3.5 s idle.
  May be by design, but confusing.

### MAP-10 · ✅ fixed #40 · polish · Minimap controls: 26×26 px touch targets on phone (<44 px); Space doesn't open the map from the
focused minimap (only Enter); big map is `aria-modal` with no focus trap. Screenshot: `docs/qa/map-10-phone-minimap.jpg`.

### MAP-11 · ✅ fixed #40 · minor · 2D right-click popup: Esc doesn't close it; at the bottom-right it overflows the viewport
(ends at y=904 of 900, adds a scrollbar, Cancel clipped). Screenshot: `docs/qa/map-11-2d-popup-overflow.jpg`.

### MAP-12 · ✅ fixed #40 · minor · 2D map gives no feedback on bad input
- `zzzzqq` + Enter: nothing happens, no "no match". From = To = Vari Hall: "Route — 0 m · <1 min" with one step
  instead of "You're already there".

### MAP-13 · ✅ fixed #40 · polish · 2D labels overlap (e.g. "The Pond Road Residence"/"Building C4"/"Building C2"); lots of dashed
navgraph lines at home view. Phone 390×844: header wraps to 3 lines, map gets ~360 of 844 px, credit footer 3 lines,
route steps below the fold. Screenshot: `docs/qa/map-13-2d-phone.jpg`.

### MAP-14 · ✅ fixed #40 · polish · Off-map destination edge arrow sits on top of the minimap "−" button.
Screenshot: `docs/qa/map-14-arrow-over-button.jpg`.

### MAP-15 · ✅ fixed #42 · polish · `THREE.Clock` deprecation warning (= WORLD-11). MAP-16 · ✅ fixed #42 · polish · debug overlay behind HUD (= WORLD-07).

**Worked fine:** minimap rotate/north-up, 3 zooms, arrow matches the character, compass, route + destination pin +
edge arrow, route cleared on cancel/arrival, amber collectible dots; big map open/close, pan/zoom/+−, Centre on me,
Esc/×, resize, tap building → name, Directions; overview lines up with the big map (geometry matches); phone tap +
pinch; 2D search/suggestions, route line, turns, step-free toggle, pan/zoom/keys/Reset, click/tap = From, right-click
/ long-press popups, opt-in location (on/off campus, denied), credits, 2D↔3D toggle, large text/high contrast;
`?mode=2d` never loads the 3D chunk.

## Search, routing, navigation (QA navigation tester)

25+ scenarios, 27 destinations from spawn, ~140 routes from 4 starts checked for geometry. A bot drove the
character (Shift-run ~4 m/s). ~56–60 fps at noon. Screenshots: `docs/qa/nav-*.jpg`.

### NAV-01 · ✅ fixed #43 · blocker · Routes run through building walls, so the character can't follow them
- `?intro=0&tutorial=0&quality=low&time=12:00&to=R`, Go, walk the ribbon: stuck at 8 m of 85, pinned on the
  Behavioural Sciences door (~(-114.4, 29.7)). HUD keeps saying "Turn left near Behavioural Sciences"; lateral
  distance 0 → no reroute → stuck forever.
- Walked results: spawn → Ross / First Student Centre / Scott Library / Curtis / York Lanes: stuck at 8 m; spawn →
  Central Square: stuck at 22 of 327 m; York U station → Scott: stuck at 109 of 657 m; station → Winters: 183 of
  342 m; Scott → Tait McKenzie: 331 of 438 m. Only Scott → Lassonde completed.
- Cause: **98 of 141 planned routes have >1.5 m inside a building footprint** (26 of 27 from spawn), often tens of
  metres (Behavioural Sciences 24 m, York Lanes 82–150 m, First Student Centre 76 m, Ross 180 m, Calumet 43–55 m,
  CFT 70 m). The navgraph includes OSM indoor/passage footways, but the world has no interiors and walls are
  solid.
- Fix options: drop or heavily penalize navgraph edges inside solid footprints (except mapped real passages, which
  then need openings in the collision); or make those passages walkable (doors + hollow collision); add a pipeline
  check that no edge crosses a solid footprint; also reroute when the player makes no progress for N seconds.
- Screenshots: `docs/qa/nav-01-stuck-central-square.jpg`, `nav-01-stuck-station-scott.jpg`,
  `nav-01-route-through-building.jpg`. Related: MODE-17, WALK-01, WALK-03.

### NAV-02 · ✅ fixed #43 · major · "Go (take me there)" / building start can wedge the player (can't move)
- Search `Curtis Lecture Halls`, Start from → Lassonde Building, Go (take me there): teleported to (-265.4, -13.2),
  speed 0, camera wedged against the wall. 1 of 5 building/station starts. Screenshot:
  `docs/qa/nav-02-wedged-start.jpg`.

### NAV-03 · ✅ fixed #39 · major · Camera collapses into the character's head when pinned against a wall
- Every wall pin (NAV-01/02): screen is mostly head and back. Keep a minimum distance or fade the character.

### NAV-04 · ✅ fixed #41, #43 · major · Room numbers can't be searched in the search bar
- `/` + `CLH 110`, `CLH110`, `R S137`, `VH A`, `DB 0016`, `LAS 1002`, `ACE 102`, `TEL 0001`, `110` → "No match".
  Rooms only work via `?class=` and My classes. `?to=CLH%20110` silently does nothing.

### NAV-05 · ✅ fixed #43 · minor · Searching the spawn building (Vari Hall) "arrives" instantly
- Arrival radius 12 m, spawn 8 m from the entrance → confetti + "You've arrived" at once, card never shows, can't
  set "Start from". Likely the first thing users search. Same for `?class=VH%20A`. Screenshot:
  `docs/qa/nav-05-instant-arrival.jpg`.

### NAV-06 · ✅ fixed #43 · minor · Wrong compass word: spawn → Lassonde says "Head west" but the first 19 m go NNW.

### NAV-07 · ✅ fixed #41 · minor · Search recall and ranking
- No match: `Computer Science`, `Bookstore`, `Registrar`, `Starbucks`, `Tim Hortons`, `Founders College Residence`,
  `KN`; `Pool` doesn't find Tait McKenzie.
- Exact code hits followed by fuzzy noise (`STC` + "York University | Pioneer Village"; `TEL` + Keele Pumping Station,
  Observatory; `LAS` + Assiniboine addresses; `hall` → Goldfarb Gallery; `stacie` → 8 hits incl. Sobeys Stadium).
- Duplicate-looking rows: "Pioneer Village" ×3, "York University" ×3, "Stong Residence" ×2.

### NAV-08 · ✅ fixed #41 · minor · Empty-box suggestions are the biggest buildings by area (Sobeys Stadium, Toronto Track & Field…),
not useful ones (Vari Hall, Scott Library absent). Screenshot: `docs/qa/nav-08-empty-suggestions.jpg`.

### NAV-09 · 🟡 partly fixed #43, #47 · minor · Long detours: spawn → Central Square 327 m vs 136 m straight (2.4×); → Scott 404 vs 200 m (2.0×);
→ Curtis 1.64×; → Dahdaleh 1.59×. Probably tied to NAV-01. Screenshot: `docs/qa/nav-09-detour-central-square.jpg`.

### NAV-10 · ✅ fixed #37 · minor · "Skip flyover (Esc)" overlaps Bike/Fly buttons (= MODE-08).

### NAV-11 · ✅ fixed #41 · minor · "Floor ~N" missing for 4-digit rooms (`LAS 1002`, `DB 4001`, `VH 1152`), `HNE 030`, `CLH 1`,
`CLH 110A`; `CLH 9999` accepted without complaint. 3-digit rooms work.

### NAV-12 · ✅ fixed #43 · polish · Invalid deep links fail silently (`?to=zzzz`, `?class=garbage`, `?from=ZZZ`…); garbage stays in
the URL; empty `to=` left behind. Show a small "couldn't find …" message.

### NAV-13 · ✅ fixed #43 · polish · HUD shows stale "In 720 m, arrive at …" for one tick right after a reroute (1 of 5).

### NAV-14 · ✅ fixed #37 · polish · 300-char no-match query makes the "No match for …" box scroll horizontally.
Screenshot: `docs/qa/nav-14-long-query.jpg`.

### NAV-15 · ✅ fixed #37 · polish · Card shows only the current mode's time (walk or bike), not both.

### NAV-16 · ✅ fixed #42 · polish · `?debug` overlay behind the HUD buttons (= WORLD-07).

**Worked fine:** search by name/code/alias/typo (`scot libary`, `vari hal`, `lasonde`…), case/accents, safe with
garbage/XSS/emoji; `R` ranks Ross first; keyboard nav of suggestions incl. `aria-activedescendant`; Enter/Esc/blur;
hotkeys off while typing; card distance/time, Floor ~N for 3-digit rooms, step-free toggle + `?stepfree=1`; Cancel;
Teleport (3 m from entrance); Fly me there; Start from (my position, stations, any building); deep links by code,
name, alias, OSM id; `?class=` for common formats; HUD countdown; step icons; reroute after ~2 s at >25 m off route
(chains); arrival banner/confetti/toast; ribbon visible at street level; phone layout of search/card/HUD.

## UI, intro, settings, accessibility (QA UI tester)

1280×720, 1600×900, 1920×1080 (+1024×768, 800×600), real GPU. Screenshots: `docs/qa/ui-*.jpg`. No uncaught or CSP
errors.

### UI-01 · ✅ fixed #42 · major · Intro flyover fully black on High at dusk/night (= WORLD-01, user's first impression)
- First-run load (no params) or `?intro=1&tutorial=0&sound=0&quality=high` at real Toronto dusk/night: ~98% of
  pixels near-black for the whole flyover; only the title card, Skip, label pills show. Scene appears at hand-off.
  Low fine; High at noon fine (60 fps). 3/3 runs. This is the very first thing a new user sees in the evening.
  Screenshot: `docs/qa/ui-01-intro-black.jpg`.

### UI-02 · ✅ fixed #37 · major · "Large" text size doesn't enlarge the HUD, modals, tutorial or settings
- Settings → Text size → Large: `<html>` goes 16 → 20 px, but the search input (16 px), pills/buttons (14 px), hint
  strip (12 px), attribution (10 px) keep fixed px sizes; tutorial modal identical at Normal and Large. Only 3D
  labels change. Use rem/em. Screenshot: `docs/qa/ui-02-large-text.jpg`.

### UI-03 · ✅ fixed #37 · minor · `H` / `?` doesn't close help (sheet says "? or H = This help")
- `Modal.tsx` stops propagation of every key, so `HelpUI.tsx`'s toggle never sees it. Only Esc/✕/backdrop close.

### UI-04 · ✅ fixed #37 · minor · Game hotkeys act behind the open Settings dialog
- With settings open, `b`/`o`/`v` toggle bike/overview/fly behind it; WASD would walk. Settings isn't a `Modal`
  (only handles Tab/Esc). Screenshot: `docs/qa/ui-04-keys-behind-settings.jpg`.

### UI-05 · ✅ fixed #37 · minor · Character picker ignores Esc/outside click, isn't in the one-panel rule, covers ⚙ and ?
- Picker + My classes can be open together. Screenshot: `docs/qa/ui-05-picker-plus-classes.jpg`.

### UI-06 · ✅ fixed #42 · minor · No feedback on WebGL context loss
- Forced loss → empty sky-blue field, HUD live, no message/retry. Restores fine if the browser restores. Add a
  "graphics reset — reloading / switch to Low / 2D" notice. Screenshot: `docs/qa/ui-06-context-lost.jpg`.

### UI-07 · ✅ fixed #37 · minor · Intro's final descent skims the Vari Hall rotunda dome
- `?intro=1&tutorial=0&sound=0&time=12:00&quality=high`, ~9–10 s: teal rotunda roof fills ~70% of the screen right
  at the camera. Screenshot: `docs/qa/ui-07-intro-dome.jpg`.

### UI-08 · ✅ fixed #37 · polish · Intro title card: "KEELE CAMPUS" pale pink on pale snow, nearly unreadable; title overlaps dimmed
label pills; a label sits on the "work in progress" pill edge. Screenshot: `docs/qa/ui-08-intro-title.jpg`.

### UI-09 · ✅ fixed #37 · polish · Tab order doesn't follow layout (picker top-right first, right column split). Focus rings,
settings/tutorial/help focus traps are good.

### UI-10 · ✅ fixed #37 · polish · Reduced motion forced On shows hint "Auto follows your device. Currently reduced motion."

### UI-11 · ✅ fixed #37 · polish · Attribution 10 px, hint strip 12 px — tiny and not scaled by Large (see UI-02).

### UI-12 · ✅ fixed #37 · polish · At 800×600 the hint strip touches the minimap. Screenshot: `docs/qa/ui-12-800x600.jpg`.

### UI-13 · ✅ fixed #37 · polish · Help sheet omits `,` (Settings) and `Tab`.

### UI-14 · ✅ fixed #37 · polish (unconfirmed) · Intro skip glide took 1.3–2.0 s instead of the documented 0.6 s (maybe GPU load).

Also met: `?debug` overlay behind HUD buttons; the big map `M` stacks with panels opened by hotkey (= MAP-03);
the "work in progress" pill has no z-index so labels draw over it. **Not tested:** mute button / `N` (sound off by rule).

**Worked fine:** loading screen → intro → tutorial → HUD fade-in; load ~10 s with parallel testers; intro skips on
every input; reduced-motion OS setting skips the intro; tutorial (3 steps, keys, focus trap, once only, `?tutorial=1`,
replay); help, About, Replay intro; every setting applies live and persists (quality, reduced motion, large text
attribute, high contrast, units, 2D toggle round-trip); Esc/backdrop/gear close settings with focus return; one-panel
rule among help/classes/quests/progress/settings; picker persists choice and swaps model; HUD at 1024–1920 px wide
with no overlap/off-screen/side-scroll incl. Large + High contrast; data-load failure shows "Try again" which
recovers; context restore recovers the render.

## Phone, tablet, touch (QA mobile tester)

~28 scenarios: 360×740, 390×844, Pixel 7, iPad 768×1024, landscape 844×390; CDP multi-touch. Real GPU, 56–60 fps.
Screenshots: `docs/qa/mob-*.jpg`. No console errors, no context loss. **Black canvas not reproduced** on phone
viewports (High 21:30/18:30). Desktop-style keyboard hints are shown on touch in several places.

### MOB-01 · ✅ fixed #37 · major · Landscape phone: destination card shrinks to a 46 px strip — Go / Fly me there / Teleport / Cancel unreachable
- 844×390 touch, search `ross`, tap the result: card `max-height: 46px; overflow: auto`; buttons scrolled out of
  view, `elementFromPoint` at Go hits the joystick zone. Cause: the `calc()` max-height in `src/.../nav.css:334`
  goes negative/hits its floor on short viewports (also a phone with the keyboard open).
  Screenshot: `docs/qa/mob-01-landscape-card.jpg`.

### MOB-02 · ✅ fixed #40 · major · 2D map at 360×740: "To" suggestions hidden under the attribution footer (can't tap)
- `?mode=2d`, type `ross` in To: list at y 669–811, footer covers y≥677. 390×844 barely fits.
  Screenshot: `docs/qa/mob-02-2d-suggestions-hidden.jpg`.

### MOB-03 · ✅ fixed #40 · major · 2D map with the on-screen keyboard: header scrolls away, suggestions invisible; map ~305 px tall
with the form crammed below. Screenshot: `docs/qa/mob-03-2d-keyboard.jpg`.

### MOB-04 · ✅ fixed #41 · major · Tapping the 🔍 icon or the pill's padding doesn't focus search (3D; likely 2D too)
- Only the 24 px-tall `<input>` text area inside the 46 px pill works. Make the whole pill a focus target.

### MOB-05 · ✅ fixed #39 · major · Touch walking is very slow (= MODE-03)
- Half-pushed stick ≈ 0.6–0.8 m/s; walk 1.4 m/s; run 4 m/s only at ≥80% of a 56 px stick radius, with no cue.
  Default "Stong College" route 495 m ≈ 6 min. Suggest a faster walk and an easier run threshold / visual cue.

### MOB-06 · ✅ fixed #36 · major · Fly mode: no character or drone visible (= WORLD-03/MODE-F1); Jump button still shown in fly.

### MOB-07 · ✅ fixed #36 · major · Landscape: fly ▲ under the top-right HUD (= MODE-06) — tapping it opens the character picker
- ▲ rect (768,−4)–(824,52), centre hit is `picker-toggle`; the picker list then covers ▼ and Jump.
  Screenshot: `docs/qa/mob-07-landscape-fly.jpg`.

### MOB-08 · ✅ fixed #37 · minor · Character picker open: toggle jumps onto the Help button; first item ("Maya") under the search
bar (z-index 30). Screenshot: `docs/qa/mob-08-picker.jpg`.

### MOB-09 · ✅ fixed #37 · minor · "Skip flyover (Esc)" pill covers the Fly button and minimap; shows "(Esc)" on touch.
Screenshot: `docs/qa/mob-09-skip-pill.jpg`.

### MOB-10 · ✅ fixed #37, #40, #51 · minor · Tap targets under 44 px (measured)
- Top-bar icons 40×40 (6 px apart); My classes/Quests/Progress 40×40; minimap compass/± 26×26; full-map
  "Directions" 93×28; turn-HUD ✕ 34×34; settings options 36 px tall, ✕ 36×36, "High contrast" row 26 px; tutorial
  Skip/Next 40 px; intro Skip 76×36; "Start quest"/"Reset progress" 95×32; Classes ✕ 36×36; quest/progress ✕ 30×30
  on landscape/iPad; footer "About" 27×13; OSM link 138×14.

### MOB-11 · ✅ fixed #37, #40 · minor · Desktop wording on touch: help says "Bottom-centre buttons switch mode" (they're bottom-left);
full map "scroll … Esc to close"; 2D tip "click … right-click".

### MOB-12 · ✅ fixed #37 · minor · Bottom sheets (`aria-modal="true"`) don't close on tap outside; only ✕.

### MOB-13 · ✅ fixed #37 · minor · Landscape/iPad sheets start at 68 px and cover the search bar; placeholder bleeds through the
Quests header; ✕ (30×30) overlaps the input. Screenshot: `docs/qa/mob-13-landscape-sheet.jpg`.

### MOB-14 · ✅ fixed #37 · minor · Attribution strip bleeds through the Classes sheet footer; Quests "Start quest" overlaps it.
Screenshot: `docs/qa/mob-14-classes-footer.jpg`.

### MOB-15 · ✅ fixed #40 · polish · Full map hides the attribution strip and shows no OSM/OGL credit itself (licence requirement);
its touch hint has a 0×0 rect.

### MOB-16 · ✅ fixed #39 · polish · Joystick base clipped off-screen when the thumb lands at the edge (base left at x=−57).

### MOB-17 · ✅ fixed #39 · polish · Two-finger pinch straddling the 45% boundary spawns a joystick, so the character walks while zooming.

### MOB-18 · ✅ fixed #41 · polish · First-load "You found Vari Hall" toast sits under the Jump button. Screenshot:
`docs/qa/mob-18-toast-jump.jpg`.

### MOB-19 · ✅ fixed #37 · polish · Intro "KEELE CAMPUS" illegible (= UI-08). MOB-20 · ✅ fixed #40 · polish · Full-map card name wraps at 390 wide.

**Worked fine:** no side-scroll/off-screen at 360/390/768/844; two-row top bar fits at 360; joystick spawn/hint/
deadzone/release; drag look + pinch zoom; Jump 76×76; search with keyboard at 390×520; route + Go + turn HUD on
portrait; rotation mid-session; sheets open/scroll/close; tutorial and intro skip on touch; help and settings;
Bike and Fly/Land toggles, ▲▼ on portrait; minimap compass, full map tap/pinch/pan/close.

## My classes, quests, game layer (QA game tester)

~30 scenarios, fresh context each, `time=12:00&quality=low`. Screenshots: `docs/qa/game-*.jpg`. No console errors.

### GAME-01 · ✅ fixed #41 · major · Schedule paste: am/pm only on the end time gives a wrong start time
- Import `MATH 1025 Tue/Thu 1:00-2:30pm LAS C`, `MATH 1026 Tue/Thu 1-2pm LAS C`, `PHYS 1410 Mon 7-8:30pm CLH 110`,
  `ADMS 1010 Wed 9-10pm SLH 101` → saved as 01:00–14:30, 01:00–14:00, 07:00–20:30, 09:00–22:00 (expected 13:00,
  13:00, 19:00, 21:00 starts). Silently wrong "next class". Very common format.
- Cause: `toMinutes` in `src/core/schedule.ts` doesn't inherit the end time's am/pm (and skips the 1–7 → PM guess).
  Fix: if only the end has am/pm, apply it to the start unless that makes start > end. Screenshot:
  `docs/qa/game-01-wrong-times.jpg`.

### GAME-02 · ✅ fixed #41 · minor · Impossible range accepted: `Mon 13:00-12:00` saved as 13:00–00:00 (end +12 h). Should be rejected.

### GAME-03 · ✅ fixed #41 · minor · Paste parsing gaps
- `TUTR` stays in the course name; time before days (`10:00-11:30 Mon/Wed CLH 110`) fails; `Mon-Fri` saved as Mon +
  Fri only; room-first (`CLH 110 Mon/Wed 10:00-11:30`) saves an empty room; failure message never says why.

### GAME-04 · ✅ fixed #41 · minor · Quests "Route me there" looks like nothing happened (panel stays open over the card).
Screenshot: `docs/qa/game-04-route-me-there.jpg`.

### GAME-05 · ✅ fixed #41 · minor · Quest "Stop" leaves its route and destination card active.

### GAME-06 · ✅ fixed #41 · minor · Toasts linger up to ~12.6 s instead of 4.2 s (only one dismissed per timer); old toasts reappear.

### GAME-07 · ✅ fixed #41 · polish · Toasts cover the Progress panel's achievement grid. Screenshot: `docs/qa/game-07-toasts-over-progress.jpg`.

### GAME-08 · ✅ fixed #41 · minor · Night Owl uses the browser's local clock, not Toronto time
- Browser in Asia/Tokyo with Toronto noon → Night Owl unlocks in daylight. `isNight` uses `getHours()` in
  `src/game/achievements.ts`; sky and classes use Toronto time. Screenshot: `docs/qa/game-08-night-owl-noon.jpg`.

### GAME-09 · ✅ fixed #43 · minor · "Arrived" fires at 12 m but visits/quest steps need 6 m (`ARRIVAL_RADIUS` 12 vs `VISIT_RADIUS` 6)
— arrival banner, then the visit/quest step a few seconds later. Unify. (Related: NAV-05.)

### GAME-10 · ✅ fixed #43 · minor · Selecting a building within 12 m gives instant "arrived", no card, no visit (= NAV-05).

### GAME-11 · ✅ fixed #43 · minor · After "Go (take me there)" / `?from=` the player faces a wall and can't move
- `?from=SCL&to=VH&time=12:00&quality=low`, Go, hold W 12 s: stuck under the Scott Library awning facing the door,
  HUD stays at 350 m. 2/2. Blocks Speedrunner. (= NAV-01/NAV-02.) Screenshot: `docs/qa/game-11-stuck-after-go.jpg`.

### GAME-12 · ✅ fixed #41 · minor · Class form accepts impossible input
- Term end before start accepted (class never shows as next); disabled Add has no reason shown; delete has no
  confirm/undo; Esc in the form closes the whole panel and reopening with `C` types "c" into the Course field.

### GAME-13 · ✅ fixed #41 · polish · 90-char course name makes the class panel scroll sideways.

### GAME-14 · ✅ fixed #43 · polish · `?class=ZZZ%20999` / `?class=` fail silently (= NAV-12).

### GAME-15 · ✅ fixed #37 · polish · "Skip flyover (Esc)" overlaps Bike/Fly (= MODE-08).

### GAME-16 · ✅ fixed #41 · polish · Class list sorted by start time only, not day; a class that started >15 min ago is never "next"
even while still in progress.

**Not verified:** Collector (9 of 10 after ~14 min), Marathon, Cartographer (impractical at walking speed),
Speedrunner (blocked by GAME-11; teleport/fly can't award it), collected token's minimap dot disappearing.

**Worked fine:** 12 of 15 mixed paste lines parsed (LEC/LECT, credits, MWF/TuTh, AM/PM, glued rooms); garbage and
25:00 rejected; HTML shown as text; edit/delete/persistence; corrupted localStorage survives; unknown building badge;
next-class logic in Toronto/Tokyo/Auckland browsers, week wrap, 15 min grace, term dates; route to next class + room
and Floor on card/arrival; all 5 quests start/route/complete, Library → Steacie chain, chips, "Do it again"; First
Day, Explorer, Trailblazer, Bookworm, Commuter, Night Owl, Snow Day unlock with toasts; tokens pick up and stay gone;
Progress panel numbers and Reset; `?game=0`; panel hotkeys off while typing; one panel at a time.
