# Real-GPU perf re-measure — 2026-12-18

`main` @ **8ce9ce9** (includes #45 canopy undersides, #46 props moved, #47 passages, #48 bike cranks), measured
**alone** on the dev laptop. Baseline: **7f61934** (the #42 merge), built and measured the same way in the same
session, interleaved runs.

**Verdict: no regression.** Every config is within ±10 % of the #42 baseline. Most are within ±3 %, which is
run-to-run noise. Low-day street shows −9 % because ambient pedestrians vary between runs. With vsync on, every
config holds a steady **60 fps** (p95 16.9 ms), and **Auto quality never leaves High**.

## Method
- **Machine:** Intel i5-1135G7 / Iris Xe (ANGLE D3D11, `0x9A49`), Windows 11, 2560×1600 @ 60 Hz panel, **on AC**
  (Win32_Battery status 2, 99 %), Acer power scheme. Before the runs CPU load was 11 %. No other node or chrome
  processes were running, and no other agents. Edge/WebView, OneDrive and T3 Code were open (idle).
- **Browser:** headed Google Chrome 159.0.8154.112 through `scripts/gpu-check.mjs` (`--use-angle=d3d11`,
  `--mute-audio`, `sound=0`).
- **Build:** production build (`npm ci && npm run build`) served by `npx vite preview --port 4501 --strictPort`.
  The baseline used port 4502.
- **URL:** `?quality=<high|low>&time=<12:00|22:00>&intro=0&tutorial=0&debug`.
  - `tutorial=0` matters: without it the first-visit tutorial modal swallows the `O` key, so "overview" stays
    on the street view. A first pass was discarded for this reason.
  - Views: **street** = default spawn follow camera (Bethune spawn, close to a wall). **overview** = `--keys=o`.
- **Canvas sizes** (High caps at 2.4 MP, Low at 1.4 MP, so a big screen is capped):
  - Standard: viewport 1600×800 @ DPR 1.25 → 2000×1000 requested.
  - Large: 1707×960 @ DPR 1.5 → 2560×1440 requested. This renders at 2048×1152 (High) or 1536×864 (Low).
- **Frame times:** `--uncapped=1` (no vsync), 10 s window after load, 2 runs per config.
  - **mean = 10 s ÷ rAF frames**, the same metric as #42. This is the honest GPU cost (see the stall note below).
  - p50 and p95 are of rAF intervals and are shown for reference.
  - Draws/tris come from the `?debug` overlay (`gl.info` summed over all passes).

## Results (uncapped, ms/frame)

| Quality | Time | Canvas (requested → rendered) | View | mean ms, run 1 / 2 | FPS (mean) | p50 ms | p95 ms | draws | tris | #42 baseline mean ms | Δ mean |
|---|---|---|---|---|---|---|---|---|---|---|---|
| High | day | 2000×1000 | street | 8.6 / 8.4 | 118 | 7.2 / 7.6 | 8.9 / 9 | 36 | 807k | 7.8 / 8.7 | +3% |
| High | day | 2000×1000 | overview | 7.3 / 7.2 | 138 | 4.2 / 7.3 | 10.6 / 10.7 | 31 | 800k | 7.2 / 7.2 | +1% |
| High | night | 2000×1000 | street | 12.0 / 12.0 | 83 | 9.3 / 9.5 | 12.5 / 12.3 | 51 | 800k | 11.9 / 12.0 | +1% |
| High | night | 2000×1000 | overview | 9.4 / 9.3 | 107 | 4.8 / 4.9 | 14.3 / 14 | 46 | 793k | 9.2 / 9.3 | +1% |
| Low | day | 2000×1000 | street | 5.8 / 5.5 | 177 | 4.9 / 4.8 | 7.6 / 6.8 | 32–28 | 637k–560k | 5.9 / 6.5 | -9% |
| Low | day | 2000×1000 | overview | 5.9 / 5.8 | 171 | 5.3 / 5.2 | 7.3 / 7.3 | 28–24 | 634k–557k | 5.9 / 5.9 | -1% |
| Low | night | 2000×1000 | street | 5.8 / 5.8 | 173 | 4.9 / 5 | 7.3 / 6.8 | 30 | 634k | 5.7 / 5.7 | +1% |
| Low | night | 2000×1000 | overview | 5.5 / 5.2 | 188 | 2.5 / 2.2 | 8 / 7.6 | 26 | 631k | 5.3 / 5.4 | -0% |
| High | day | 2560×1440 → 2048×1152 | street | 8.4 / 8.5 | 119 | 8.2 / 8.5 | 10.1 / 10.3 | 36 | 807k | 8.3 / 8.5 | -0% |
| High | day | 2560×1440 → 2048×1152 | overview | 7.7 / 7.6 | 130 | 3.1 / 3.5 | 11 / 10.9 | 31 | 800k | 7.6 / 7.6 | +1% |
| High | night | 2560×1440 → 2048×1152 | street | 12.4 / 12.4 | 81 | 10 / 10 | 13.8 / 13.7 | 51 | 800k | 12.4 / 12.2 | +1% |
| High | night | 2560×1440 → 2048×1152 | overview | 9.6 / 9.6 | 104 | 4.9 / 4.6 | 15.6 / 15.7 | 46 | 793k | 9.5 / 9.5 | +1% |
| Low | day | 2560×1440 → 1536×864 | street | 6.1 / 5.5 | 172 | 5.2 / 4.8 | 7.2 / 6.6 | 32–28 | 637k–560k | 6.4 / 6.4 | -9% |
| Low | day | 2560×1440 → 1536×864 | overview | 6.0 / 5.9 | 167 | 4.3 / 3.8 | 7.9 / 7.8 | 24 | 557k | 5.8 / 5.8 | +3% |
| Low | night | 2560×1440 → 1536×864 | street | 6.3 / 5.8 | 166 | 5.2 / 5 | 7.1 / 6.6 | 26 | 557k | 5.6 / 6.1 | +3% |
| Low | night | 2560×1440 → 1536×864 | overview | 5.5 / 5.5 | 181 | 2.4 / 2.7 | 8.8 / 8.2 | 26 | 631k | 5.4 / 5.4 | +2% |

Variance between the 2 runs is ≤ 0.6 ms (mostly ≤ 0.2 ms). On Low the draws/tris vary because of the ambient
pedestrian count, not because of the code. In #42 the same thing explained the earlier Low draw-count difference.

### With vsync (what a user sees), main 8ce9ce9

| Config | rAF p50 / p95 / max | stalls > 300 ms |
|---|---|---|
| High / Low × day / night, 2000×1000, street | 16.7 / 16.8–16.9 / 17.1 | none |
| High night, large (2048×1152), street | 16.7 / 16.9 / 50 | none |
| High night, large, overview | 16.7 / 16.9 / 50 | none |
| Low night, large (1536×864), overview | 16.7 / 16.9 / 33 | none |

### Auto quality
`quality=auto`, 22:00, large canvas, street and overview, 12 s with timeline samples: the overlay stays on
**`high (auto)` at 2048×1152 @1.20** throughout, with no DPR step-down and no drop to Low. That fits the watcher's
thresholds (High acts above 25 ms median). The worst uncapped mean is 12.4 ms (~81 fps), so there is about 2× headroom.

## Comparison with earlier numbers

| Config | PR #42 (8 agents loading the machine) | now (alone) |
|---|---|---|
| High day, 2000×1000 | 14.0 ms (flagged noisy) | 8.5 ms |
| High night, 2000×1000 | 12.1 ms | 12.0 ms |
| Low day, 1600×800 | 6.9 ms | 5.7 ms |
| Low night, 1600×800 | 7.1 ms | 5.8 ms |
| High night, 2560×1300 @1.5 → capped 2048×1040 | 13.3 ms | 12.4 ms (2560×1440 → 2048×1152) |

PR #12 (Nov world, 1600×900 @1.5, before night/post-fx/life/props) measured street 8.9 / 6.7 ms and overview
11.0 / 7.3 ms for High / Low. Today the world is much fuller, yet High day is the same: street 8.4 ms, overview
7.6 ms at a similar canvas. Low is a little faster. No like-for-like regression can be computed against #12.

Changes since #42 cost only triangles (+4k on High, from passages and canopy undersides) and no draw calls.
Draws are unchanged: High 36 day / 51 night street, 31 / 46 overview.

## Findings
1. **No regression > 15 %** from #45–#48. Baseline vs main differs by −9 % to +3 %, inside noise.
2. **Night/High costs ~3.5 ms more than day** (composer: bloom + vignette): 12.0 vs 8.5 ms at street level. Low
   has no composer, so night = day.
3. **The pixel cap works:** the large canvas costs only +0.3 ms over 2000×1000 on High (capped to 2.36 MP). On Low
   it costs about the same, because it is capped to 1.33 MP.
4. **Measurement artefact to know about (not a user-facing bug):**
   - What happens: in **uncapped** mode there is a 1.4–2.1 s rAF stall about every 5–6 s, on both main and the #42
     baseline. A CPU profile (Chrome CDP, 14 s) puts **5.8 s of 14.9 s in `getBufferSubData`**. That call is
     `GraphicsGuard`'s black-frame readback (`src/world/GraphicsGuard.tsx`).
   - Why: with vsync off, Chrome lets JS queue many frames ahead of the GPU. The readback then waits for that queue
     to drain, even though the fence reports signalled. The stall is the backlog draining, so "10 s ÷ frames" is
     the true GPU cost, and p50 understates it (most visible in overview, where p50 is 2–5 ms).
   - Effect for users: **none with vsync**. No stall > 300 ms in any capped run.
   - Effect on measurements: future perf work should use the mean, not p50, as #42 already noted.
5. Load-to-ready time (`.loading.done`) is ~3.0–3.5 s by day and ~6 s at night on High, where the composer
   prewarm adds time. Each run uses a fresh Playwright profile, so the shader cache is cold (worst case).

## Reproduce
```
export PATH="/c/Program Files/nodejs:$PATH"
npm ci && npm run build && npx vite preview --port 4501 --strictPort &
node scripts/gpu-check.mjs --base=http://localhost:4501 --name=x --uncapped=1 --seconds=10 \
  --query="quality=high&time=22:00&intro=0&tutorial=0&debug" --width=1600 --height=800 --dpr=1.25 [--keys=o]
# large canvas: --width=1707 --height=960 --dpr=1.5 ; vsync: drop --uncapped=1
```
