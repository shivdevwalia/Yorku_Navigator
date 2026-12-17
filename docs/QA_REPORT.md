# QA report

Found by AI tester agents on 2026-12-16/17 (overnight run), playing the production build in **headed Chrome on the
real GPU** (Intel Iris Xe, ANGLE D3D11), muted. **Diagnosis only — nothing here is fixed yet.** The next session works
from this file. Severity: **blocker** (app unusable) / **major** (feature broken or very bad experience) / **minor** /
**polish**. Timings were measured while other testers shared the GPU, so absolute numbers are noisy; comparisons are
like-for-like.

How to start: read this file, then the draft [PR #35](https://github.com/shivdevwalia/Yorku_Navigator/pull/35)
(`feat/p8-render-fix`): it contains `scripts/gpu-check.mjs`, a real-GPU harness (headed muted Chrome, matrix of
time/quality/season, frame times, screenshots), and the full render diagnosis. Its `--toggle=1` runtime quality
switch does not work yet.

## Status of areas

| Area | Tester | Status |
|---|---|---|
| Rendering / performance (user's reports) | render-fix agent (PR #35) | done (diagnosis) |
| World visuals, life, atmosphere | QA world | done |
| Walking, camera, collision | QA walking | running |
| Bike + fly | QA modes | running |
| Search, routing, navigation | QA navigation | queued |
| Minimap, full map, 2D map | QA maps | queued |
| Classes, quests, game layer | QA game | queued |
| UI, intro, settings, accessibility | QA UI | queued |
| Phone, tablet, touch | QA mobile | queued |

## User's own reports (2026-12-16, real laptop, production build)

- 3D canvas goes fully black (HTML UI + minimap still fine), "other graphics get messy".
- Walking is super slow; performance is horrible, glitchy.
- Trees glitchy / not properly rendered, even on Low.
- In fly mode the character can't be seen.
- 3D building label pills overlap the top bar / search bar.
- Game audio beeps (from the testers' browsers — volumes never tuned by ear).

## Render / performance diagnosis (PR #35)

~35 headed real-GPU runs; bisect over 138a952 (before #32), ff5a1b0 (#32), e877f5c (#33), 17cd9d3 (#34).

### PERF-01 · blocker · Black 3D canvas — root cause not found
- Never reproduced in the agent's runs; no context loss or console errors; no commit in the bisect causes it.
- Not a plain context loss: a forced loss shows the light-blue page background, and three restores in ~1.7 s.
- Ranked guesses: (1) NaN/Inf in the half-float bloom of the night post-fx (High, dusk→night; user's time was
  evening); (2) GPU hang/reset under overload (4–5 s frames at composer mount, 11–14 s frames under contention);
  (3) memory pressure from 4× MSAA half-float targets at DPR 1.5.
- **Needs the user:** open the app with `?quality=low`, then with `?time=12:00`, and send `chrome://gpu` and the
  F12 console from a run that goes black.
- Also: add a black-frame / context-loss watchdog that falls back to Low (or the 2D map) with a message.

### PERF-02 · major · Walking is slow motion below 20 fps
- `src/player/PlayerController.tsx:61` clamps `dt` to 1/20 s, so at 5–11 fps (measured at night on High) the player
  moves at 25–55% of real speed. Drone, camera rig and ambient life use a 0.1 s clamp with the same problem.
- Fix: sub-step or raise the clamp so movement stays real-time down to ~10–15 fps.
- Design note: walk is a realistic 1.4 m/s (Shift 4 m/s), so crossing campus takes ~15 min. Consider a faster
  default or making run the default.

### PERF-03 · major · Auto quality never drops to Low
- At 5–11 fps the overlay stayed on `high` for 18–24 s in four runs. The sampler needs ≥20 frames in a 3 s window
  and is one-shot; the 3–5 s night post-fx compile frame eats the warm-up and sampling window, so it gives up.
- Fix: time-based rolling sampler that keeps watching (and can drop later), ignores compile hitches, and takes
  canvas resolution into account (it currently ignores resolution entirely).

### PERF-04 · major · Overall slowness: fill rate + night post-fx composer (not React 19)

| Canvas 3840×1950 | 138a952 (before #32) | e877f5c (#33) | 17cd9d3 (#34, main) |
|---|---|---|---|
| High, night | 26.9 ms | 32.3 ms | 27.5 ms |
| High, day | 17.8 ms | — | 18.1 ms |

- Low at night on 2560×1300 (DPR 1): 8.5 ms. 2000×1000 High night: ~17 ms.
- Night composer ≈ 9 ms at 3840×1950; MSAA (#33) ≈ 5 ms of it (within noise). React 19 (#34) shows no steady-state
  regression.
- Fix, in order: cap total canvas pixels + adaptive DPR; remove MSAA and the half-float buffer, bloom at half
  resolution; prewarm the composer behind the loading screen; fix the Auto sampler (PERF-03).

### PERF-05 · major · 3–5 s freezes at game start
- Every load on every commit has 2–3 shader-compile freezes of 3–5 s; the last one is the post-fx composer mounting
  just as the loading screen ends — the "glitch" the user feels at start.
- Fix: compile/prewarm all materials and the composer (`gl.compile` / `renderer.compileAsync`) behind the loading
  screen.

### WORLD-T1 · major · Trees glitchy (incl. Low) — not reproduced
- Low disables tree shadows, so #33's depth material isn't involved on Low.
- Candidates: winter trees intentionally keep only ~25% of leaf clusters (may read as "broken"); the leaf cut-out
  hash uses `sin` on large arguments, which differs between Intel/ANGLE and SwiftShader; a constant wind lean skews
  every tree.
- Fix: sin-free hash or baked per-leaf flags; reconsider the winter look; verify with real-GPU screenshots at a
  tree-dense spot.

### MODE-F1 · major · Character not visible in fly mode (code-read)
- The drone launches ≥18 m up, keeps the follow camera's heading and pitch and never aims at the player, so after
  the glide the character is below the view.
- Fix: aim the launch at the player and draw a marker/beacon above the player while flying.

### UI-L1 · major · 3D label pills overlap the HUD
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

### WORLD-01 · blocker · Canvas goes fully black on High at dusk/night — REPRODUCED (the user's black screen)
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

### WORLD-02 · major · Trees look broken in fall and winter (the user's glitchy trees)
- **Winter (bare trees):** the canopy is drawn as disconnected bright-green and white flat shards floating around
  the trunk — looks like a shredded mesh, not branches. On both High and Low (same leaf cut-out shader).
- **Fall:** faceted canopies with triangular see-through holes — looks torn, not stylized.
- Spring and summer trees are fine.
- Repro: `?intro=0&tutorial=0&quality=low&season=winter&time=12:00&from=CLH`, wheel-zoom out one notch; also
  `season=fall&from=FRQ`. 100%.
- Expected: solid foliage; in winter, bare (snow-covered) branches with no green shards.
- Screenshots: `docs/qa/world-02-winter-trees-low.jpg`, `world-02-winter-trees-high.jpg`, `world-02-fall-trees.jpg`.

### WORLD-03 · minor · Fly mode glides the camera away from the character
- Press `V` at spawn: the camera rises while looking at the building, so the character leaves the frame at once.
  The character is drawn normally (flying back with `S` shows it). Explains "character invisible in fly mode";
  at night WORLD-01 also hides it. Same as MODE-F1. Screenshot: `docs/qa/world-03-fly-character.jpg`.

### WORLD-04 · minor · 3D labels slide under the top bar and HUD buttons
- In fly/overview, label pills appear faded and partly hidden behind the search bar and the My classes / Quests /
  Progress buttons, and clipped at the left edge (e.g. "Lumbers Building" under search). Same root cause as UI-L1.
- Screenshots: `docs/qa/world-04-labels-under-hud.jpg`, `world-04-labels-overview.jpg`.

### WORLD-05 · minor · Tree canopy fills the screen at some spawns
- `?intro=0&tutorial=0&quality=high&season=summer&time=12:00&from=ACE`: the follow camera sits inside/behind a
  canopy; a solid green mass covers half the character. Clears after ~1.5 s of walking. Expected: trees between
  camera and player fade out, or the camera avoids them. Screenshot: `docs/qa/world-05-canopy-spawn.jpg`.

### WORLD-06 · minor · Ross spawn mostly covered by the red awning
- `?from=R`: a huge red awning covers the lower half of the screen. Spawn/camera should avoid it.
  Screenshot: `docs/qa/world-06-ross-awning.jpg`.

### WORLD-07 · polish · F3/`?debug` stats wrong when bloom is on; overlay under the HUD buttons
- Reads only the last composer pass → "1 draw call / 1 tri" at dusk/night on High. Overlay text is partly behind
  My classes / Quests / Progress. (Same as the PR #35 finding.)

### WORLD-08 · polish · Night reads as dusk
- `?time=22:00` / `02:00`: mean luminance ~125–146/255, ground mid-grey; 02:00 looks like overcast dusk.
  Judgement call. Screenshot: `docs/qa/world-08-night.jpg`.

### WORLD-09 · polish · No grass change in fall/spring; blotchy winter ground
- Fall/spring grass is the same vivid green as summer. Winter snow ground shows large faint green/grey rectangular
  patches (e.g. at Bergeron). Screenshot: `docs/qa/world-09-winter-ground.jpg`.

### WORLD-10 · polish · Overlapping crosswalk stripes at Pioneer Village
- `?from=Pioneer Village Station`, zoom out: several zebra sets cross in a fan. Screenshot:
  `docs/qa/world-10-crosswalks.jpg`.

### WORLD-11 · polish · `THREE.Clock` deprecation warning on every load (use `THREE.Timer`).

### WORLD-12 · polish · Door plaques too small to read at the default follow distance (e.g. "SCL / Scott Library").

**Worked fine:** day rendering on Low and High; terrain/ground (no z-fighting or holes); building outlines, windows,
roofs, rooftop boxes, parapets; all landmarks; doors/awnings on walls; shadows stable (no shimmer/acne/popping);
props incl. lamp pools at night; pedestrians; spring/summer trees; winter snow on ground/roofs + falling snow; fall
colours; overview and fly in daylight; zoom clamps; switching to Low fixes the black screen.
