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
| World visuals, life, atmosphere | QA world | running |
| Walking, camera, collision | QA walking | running |
| Bike + fly | QA modes | queued |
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
