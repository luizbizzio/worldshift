# Development guide

How to build, test, deploy and refresh the data of WorldShift. The short version is in the [README](../README.md).

## Building from source

Requirements: Node.js 22 or later (developed with Node 26). The compiled data in `data/processed/` is committed, so building the website needs nothing else.

```bash
npm install          # installs the build tools: esbuild and the self-hosted typefaces
npm run build        # data/processed + src → dist/ (website + /api/v1)
npm run dev          # development server on http://localhost:5173 (rebuilds on reload)
node scripts/serve.mjs 5174 --dist   # serve the built website like Cloudflare Pages
```

The build is deterministic: the same processed data, esbuild version and Node.js version produce byte-identical files in `dist/`.

## Updating the data

Refreshing the data also needs Python 3 with `pip install -r scripts/python/requirements.txt` (the scheduled update uses `requirements.lock`, the same packages with hashes: `uv pip compile scripts/python/requirements.txt --python-platform linux --python-version 3.12 --generate-hashes -o scripts/python/requirements.lock`) (the picture maps, their tiles, the 3D grids and public holidays are made in Python), about 31 GB of free space (16 GB of downloads kept, plus files unpacked or counted along the way) and, for a full run, several hours.

```bash
npm run fetch        # download every raw dataset into data/raw (not committed) + manifest with SHA-256
npm run data         # compile → validate → coverage report → DATA_LICENSES.md → data/SHA256SUMS
npm run build
```

`npm run fetch <name>` fetches one source (the names are the functions of `scripts/fetch.mjs`).

### Two files downloaded by hand

Their publishers give them only to someone who signs in or fills in a form. Without them, `fetch` keeps what is already compiled, so everything else still updates.

| File | Where from | Save as | Then |
|---|---|---|---|
| OpenCellID world file | https://opencellid.org/downloads.php (free account) | `data/raw/manual/opencellid/cell_towers.csv.gz` | `npm run fetch opencellid` |
| Global Energy Monitor bundle | the download form on https://globalenergymonitor.org/ (power, coal mines, gas and oil infrastructure, extraction, iron and steel, cement, iron ore, chemicals) | `data/raw/manual/gem/globalenergymonitor.zip` | `npm run fetch energymonitor` |

### Versions and history

- **App version:** `version` in `package.json`, shown on the Sources page and in the `generator` tag.
- **Dataset version:** the date of the newest download (`datasetVersion` in `data/processed/meta.json`, e.g. `2026.12.04`), with the oldest and newest retrieval dates and the counts of countries and indicators.
- **Source versions:** each source in `data/processed/sources.json` has a `version`: the release it publishes where it has one (CLDR, tz, Natural Earth, libphonenumber, flag-icons, python-holidays and pinned commits), otherwise the date it was downloaded. It also lists the SHA-256 of every raw file it came from.
- **Schema version:** `schemaVersion` in `meta.json` and in the API.
- **Integrity:** `data/SHA256SUMS` lists the SHA-256 of every compiled file; CI fails if a file in `data/processed` differs from it (`npm run checksums -- --check`). The API has its own `SHA256SUMS`.
- **History:** `data/processed` is committed and every refresh arrives as a reviewed pull request, so any earlier dataset can be recovered with Git (`git log -- data/processed/meta.json`, then `git checkout <commit> -- data/processed`).
- **Validation:** `scripts/validate-data.mjs` runs inside `npm run data`, in the monthly update and in CI.

Pinned versions (CLDR, tz database, Natural Earth, libphonenumber, address metadata commit, python-holidays, flag-icons) are set in `scripts/fetch.mjs`. Indicators are defined in one registry, `scripts/indicators.mjs` (source code, unit, plausible range, minimum reference year, similarity group); sources and their licenses in `scripts/sources.mjs`. `scripts/validate-data.mjs` fails the pipeline on invalid codes, duplicates, missing sources or years, values outside plausible ranges, inconsistent units, unlicensed sources, malformed standards and map geometry.

## Tests

```bash
npm test             # unit tests: engines, formatting and checks on the built website
npm run test:e2e     # builds, then drives the website (dist/) in headless Chrome/Edge
npm run i18n         # checks the translations in src/locales/ and counts English not yet translatable
npm run check        # validation + checksums + unit + end-to-end
npm run sbom         # software bill of materials (CycloneDX) in sbom.cdx.json
```

The end-to-end runner uses the Chrome DevTools Protocol directly (no Playwright or Puppeteer). It serves `dist/` locally the way Cloudflare Pages does and checks every route, interactions, back/forward navigation, deep links, console errors, that no request leaves the site, horizontal overflow at 375 px, and that the site keeps working offline after the first visit. Set `CHROME_PATH` if Chrome, Chromium or Edge is not in a standard location.

## Automatic data updates

`.github/workflows/update-data.yml` is started by hand from the Actions tab (it can be made monthly again with a `schedule` trigger). It downloads every source again, except the two files downloaded by hand and the large datasets that are fixed editions (their compiled form is kept; `npm run fetch -- --rebuild` makes them again), rebuilds and validates the dataset, rebuilds the website in `dist/`, runs all tests and opens a pull request. Nothing is merged or published automatically.

## Security

- **Headers** (`dist/_headers`, generated by the build): a strict Content Security Policy (scripts only from the site, the few live-data hosts listed by name, no frames, no plugins, `frame-ancestors 'none'` (except under `/embed/`, the one part meant to be framed by other sites)), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (camera, microphone, location and the rest turned off), `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` (open only for `/api/` and the sharing image) and HSTS.
- **Trusted Types:** every string written into the page as HTML goes through a policy (`src/js/trusted.js`) that refuses scripts, frames and event-handler attributes; scripts can only come from the site.
- **Subresource Integrity:** the app script, stylesheet and data files carry `integrity` hashes.
- **Live data** is asked for only after the visitor agrees, from the hosts in `src/js/live.js` (also listed on `/privacy`), without cookies or referrer; answers must be JSON of a sane size, are written as text and checked field by field.
- **GitHub:** actions pinned to commit SHAs, read-only tokens unless a job needs more, Dependabot for npm, pip and actions, Dependency Review on pull requests, OpenSSF Scorecard, and a CycloneDX SBOM kept with every CI run.
- **Reporting:** [SECURITY.md](SECURITY.md) and `/.well-known/security.txt`.

## Deployment

`dist/` is the static website for https://worldshift.org:

- `index.html`, `countries/<name>.html`, `passports/<name>.html` and one page per section (`shift.html`, `maps.html`, …): each is the full app with its own title, description, Open Graph tags (the canonical URL is written by the script, so that `/pt/...` is a page of its own in the sitemap), structured data and a prerendered summary shown when JavaScript is off. They are served at clean URLs (`/countries/brazil`, `/passports/brazil`, `/maps`).
- `assets/`: the app script, stylesheet and data as content-hashed files, cached for a year.
- `api/v1/`: the static data API (JSON and CSV), served with `Access-Control-Allow-Origin: *`.
- `sitemap.xml`, `robots.txt`, `og.png` (sharing image), `favicon.svg`, `site.webmanifest`, `_headers` (Cloudflare Pages) and `.nojekyll`.

Pages are generated by `scripts/build-site.mjs` during `npm run build`. The site address is `SITE` in `scripts/lib/site-meta.mjs`. The sharing image is rendered by `node scripts/og-image.mjs` into `src/assets/og.png`.

- **Cloudflare Pages (recommended):** build command `npm run build`, output directory `dist` (about 18,300 files, within the 20,000 files of the free plan). Do not add a `404.html`: without it, Cloudflare Pages serves `index.html` for any other path, and the app renders it (for example `/shift/BR/PT`).
- **GitHub Pages:** works for every generated page; other app paths need a `404.html` copy of `index.html` (they are then served with status 404).

After the first deploy, submit `https://worldshift.org/sitemap.xml` in Google Search Console and Bing Webmaster Tools.

## Maps, photos and climate

- **Maps** use Web Mercator, the projection people know from online maps, cropped at 80°N and 56°S. It enlarges land towards the poles; the **True size** tool (Map → True size) moves real country outlines across it to show actual sizes. Most maps can also be shown as a **globe** (the Map | Globe switch, the first control under the title of every map), drawn in the browser from the same map by the graphics card (by the processor where WebGL 2 is missing). A play button on every globe turns it the way the Earth spins, sped up to be seen; dragging pauses it for four seconds. Enlarged, a globe paints the part facing the viewer again at a finer scale.
- **Sharper tiles:** picture maps are one picture of the world (about 11 km to a pixel); as they are enlarged they ask for Web Mercator tiles of 1024 pixels (about 1.2 km) of the part on screen.
- **Country shapes** are drawn from each country's own outline in an orthographic view (no world-map distortion), with internal borders of states, provinces and regions (Natural Earth 1:10m admin-1 lines), rivers, lakes and a scale bar.
- **Map colours** use a continuous scale (logarithmic when values span several orders of magnitude, such as tourist arrivals or population), so a country with ten times the value is clearly different. Indicators with a broadly agreed better direction (life expectancy, poverty, CO₂ per person…) run from red to green; the others use a neutral blue. Indicators with history have a year slider with playback, on one fixed scale so change over time is visible.
- **Largest cities** show the city proper (GeoNames) and, in brackets, the whole urban area from UN World Urbanization Prospects 2025 (CC BY 3.0 IGO), which is the continuous built-up area rather than an administrative metro region.
- **Clock format** follows CLDR: almost every country uses both the 12-hour and the 24-hour clock, so WorldShift shows which one is usual rather than a single default.
- **Photos of places** (World Heritage sites, high dams, large stadiums) come from the image Wikidata records for each, when Wikimedia Commons gives it a free licence and no restriction; they are shrunk, kept on the site (`npm run fetch placephotos`), and shown with author and licence beside the pointer and in a list of credits under the map.
- **Passport cover photos** come from Wikimedia Commons under free licences only, each credited with author and licence. Automatic picks are reviewed by hand in `data/curated/passport-photos.json` (`approved` / `exclude`); unreviewed picks are never shown. Passports without a photo get a drawn cover. Images are converted to small WebP files with Pillow (`scripts/python/shrink_passport_photos.py`); `npm run data` copies the approved ones to `data/processed/passport-photos/`, so the website builds without `data/raw`.
- **Climate at the capital** (rain and temperature by month, and the Köppen type computed from them) comes from Open-Meteo's historical API (ERA5, CC BY 4.0). Sunshine and rainy-day counts from the same model are not used: they run far above weather-station measurements. The free API limits requests per hour, so `npm run fetch openmeteo` is paced (about 23 s per capital) and keeps files it already has.

## Offline use and language

- The website registers a service worker (`dist/sw.js`, generated by the build): after the first visit, the app, data and fonts are cached and every page works offline, except the live maps and any map layer not opened before.
- The language menu detects the browser language and remembers the choice. There are 42 languages (English plus 41 translations); see [TRANSLATING.md](TRANSLATING.md) for how texts are translated, checked and corrected.
- Typefaces: IBM Plex Sans for text and numbers, Source Serif 4 for titles (both SIL Open Font License 1.1), self-hosted; no font is loaded from another site.

