# YorkU Navigator

Game-style 3D map of York University's Keele campus in the browser: stylized art, **real geography**
(true building positions, outlines, heights, terrain, walkways). Students search a destination, see the
route on the ground, and walk there with a character.

- Plan: `docs/IMPLEMENTATION_PLAN.md`
- **What's built and where to pick up: `docs/PROGRESS.md` — read it first.**

## Start of every session (do this before anything else)
1. `git checkout main && git pull origin main`. Agents' worktrees branch from the local commit, so local main
   must be current.
2. Read `docs/PROGRESS.md`. Check `gh pr list` for open PRs and `git ls-remote origin` for unmerged `feat/*`
   branches left by earlier sessions; finish, merge or relaunch them before starting new work.

## How work is organized
- The main session is an **orchestrator**: it never writes or edits app code (only docs like this file and
  `docs/PROGRESS.md`). It spawns **Sonnet** subagents (model `claude-sonnet-5-5`; in T3 Code use `delegate_task`
  with `isolation: "worktree"`), each working on its own branch in its own worktree and opening a PR to `main`.
  Run independent tasks in parallel. Each brief must be self-contained: tell the agent to read this file,
  name its branch and the files it owns, list files other agents own, and require push-early + draft PR.
- The orchestrator reviews PRs, merges them when CI passes and the work is good (no need to ask the user).
- **After every merge, and whenever an agent is launched or dies, the orchestrator updates and pushes
  `docs/PROGRESS.md` without being asked.** That covers: "Built so far", "In flight", the work-log table,
  "Remaining work", known follow-ups, decisions (e.g. the user's style pick) and open questions for the user.
  A fresh session must be able to continue from that file alone.
- Subagents do **not** edit `docs/PROGRESS.md` (avoids merge conflicts); they describe their work in the PR body.
- Branch names: `feat/p<phase>-<slug>`. Squash-merge.
- The internet on this machine drops sometimes. Subagents must commit and push after every meaningful step and
  open a draft PR early. If an agent dies, the orchestrator relaunches it, pointing it at the old worktree
  (`C:/Users/shivd/.t3/worktrees/Yorku_Navigator/...`) to recover uncommitted work.

## Environment quirks (Windows)
- In Git Bash, `node` on PATH may be an old nvm Node 10. Use Node 22:
  `export PATH="/c/Program Files/nodejs:$PATH"` before running node/npm/npx.
- `curl` needs `--ssl-no-revoke` (certificate revocation check fails on this machine).
- Overpass API servers (overpass-api.de and mirrors) reset connections from this machine. Use other
  sources for OSM data (e.g. `https://api.openstreetmap.org/api/0.6/map?bbox=...` split into small tiles,
  or a Geofabrik extract).
- Never kill all node processes (`taskkill /IM node.exe`): parallel agents run dev servers. Stop only your own
  PID and use a non-default port.
- The dev laptop has an Intel Iris Xe integrated GPU, so performance matters.

## Coordinate frame (all code and data must use this)
- Origin: lat0 = 43.7735, lon0 = -79.5019 (Keele campus centre), height 0 = ground elevation at origin.
- Units: metres. Axes: **x = east, y = up, z = south** (Three.js convention, so north is −z).
- Projection (local tangent plane, WGS84):
  - a = 6378137, e² = 0.00669437999014, φ0 = lat0 in radians
  - N = a / sqrt(1 − e²·sin²φ0); M = a·(1 − e²) / (1 − e²·sin²φ0)^1.5
  - x = (lon − lon0)·(π/180)·N·cos φ0
  - z = −(lat − lat0)·(π/180)·M
- Campus bounding box for data: lat 43.7660 – 43.7815, lon −79.5150 – −79.4895.

## Conventions
- TypeScript strict. Pure logic lives in `src/core` with Vitest tests.
- Generated data goes in `public/data/`; its format is documented in `docs/DATA_FORMAT.md`.
- Attribution required: OpenStreetMap contributors (ODbL), City of Toronto (Open Government Licence).
