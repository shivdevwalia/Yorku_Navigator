# Deploying YorkU Navigator

The app is a static site: `npm run build` produces `dist/` (HTML, hashed JS/CSS, `data/*.json`, `models/`).
No server code, no environment variables, no accounts needed to build. Config files for two hosts are included.

## Size budget

Measured on `npm run build` (2026-12-16): **4.5 MB raw / ~2.4 MB compressed over the wire (gzip) for everything**
(budget: 15 MB). Initial 3D load = `index` + `App` + `GameCanvas` JS (~1.4 MB raw, ~410 kB gzip) + `public/data` (2.1 MB) +
the selected character model. The plain 2D map (`?mode=2d`) downloads only `index`, `mapMath` and `Map2DApp` JS
(~220 kB raw) plus `buildings.json` and `navgraph.json`; three.js is never fetched.

## Local smoke check

```bash
npm ci
npm run build
npm run preview          # serves dist/ at http://localhost:4173
```

Check: 3D loads (`/`), `/?mode=2d` shows the plain map, `/?to=VH` deep link works, reload on a deep path works,
and the browser console shows no CSP violations.

## Vercel

1. Push the repo to GitHub. In Vercel: **Add New → Project → import the repo**.
2. Framework preset: Vite (auto-detected from `vercel.json`); build command `npm run build`, output `dist`.
3. Deploy. `vercel.json` already sets: SPA rewrite, `Cache-Control: immutable` (1 year) for `/assets/*`
   (hashed names), `must-revalidate` for `/data/*` and `index.html`, 1-day cache for `/models/*`,
   and the security headers + CSP.
4. Add the domain under **Settings → Domains** and follow the DNS instructions. HTTPS is automatic.

CLI alternative: `npx vercel` (preview) / `npx vercel --prod`.

## Netlify

1. **Add new site → Import an existing project** and pick the repo.
2. Build command `npm run build`, publish directory `dist`, Node 22 (all set in `netlify.toml`).
3. Deploy. `netlify.toml` provides the SPA redirect, caching and security headers (same policy as Vercel).
4. **Domain management → Add a domain** and follow the DNS steps.

Drag-and-drop alternative: run `npm run build` and drop the `dist/` folder on app.netlify.com/drop
(headers/redirects from `netlify.toml` are not applied that way: use the Git flow for production).

## Content-Security-Policy

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
font-src 'self' data:; connect-src 'self' blob:; media-src 'self' blob:; worker-src 'self' blob:;
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

`'unsafe-inline'` for styles is needed because React sets inline `style` attributes. No inline scripts or third-party
origins are used. If you add analytics, a map tile server or web fonts, extend `script-src` / `connect-src` /
`font-src` in **both** `vercel.json` and `netlify.toml`. `geolocation=(self)` is allowed for the 2D map's "Use my
location" button.

## After deploying

- Open the site on a phone and a low-end laptop; try Settings (gear or `,`) → Graphics quality Low.
- Verify attribution is visible (OpenStreetMap contributors, Open Government Licence – Toronto).
- Updating campus data: re-run the data pipeline, commit `public/data/*`, redeploy. Data files revalidate on every
  load (ETag), so users get new data without a cache-busting step.
