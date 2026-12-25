# Contributing to WorldShift

Thank you for helping. WorldShift compares everyday life between countries using open data only. It is a static site with no backend: a build script turns openly licensed datasets into the website (`dist/`) and a static API (`dist/api/v1/`). This guide explains how the project works and what a good contribution looks like.

## Ground rules

These rules come before anything else. A pull request that breaks one of them will not be merged, however useful it is otherwise.

1. **Every number has a source and a reference year.** Values are shown with the dataset, licence and year they come from.
2. **Open data only.** Every source must have a licence that allows reuse and redistribution (public domain, CC0, CC BY, CC BY-SA, CC BY 3.0 IGO, ODbL or similar). "Free to view" is not enough. A source under a non-commercial licence (CC BY-NC, CC BY-NC-SA) may be shown on the website only if it allows redistribution: flag it `nc: true` in `scripts/sources.mjs`, so that it is marked on every page and kept out of the API and the downloads. If you are not sure about a licence, open an issue first.
3. **WorldShift never invents or estimates values.** Missing values stay missing: never zero, never filled in, never interpolated. Official estimates published by the sources themselves (for example World Bank or ILO modelled estimates) are fine: keep them exactly as published and say so in the indicator `note` or the source `limits`.
4. **AI is not a data source.** No generated facts, figures, summaries or cultural notes. Cultural notes are quoted from Wikivoyage with a link to the exact revision. The one exception is the extent of the land in the map The known world (`data/curated/known-world.json`), a rough drawing that the site says is ours; who and when still need a source.
5. **No third-party requests from the application.** No external fonts, CDNs, trackers or ad services: everything the site needs is built into `dist/`. There are two exceptions. The live maps ask a public source (listed in `src/js/live.js`) after the visitor presses "Load live data". And cookieless Cloudflare Web Analytics: Cloudflare injects its script when the feature is enabled for the domain, and the Content Security Policy allows only those Cloudflare addresses. A pull request that changes what the website loads or sends must update the Content Security Policy (`scripts/build.mjs`) and the privacy text (README and `src/js/sitepages.js`) together.
6. **No new runtime dependencies.** The only build-time dependencies are esbuild and the self-hosted typefaces. Discuss any new package in an issue first.
7. **UI text:** plain English, short sentences, no em dashes.

## Reporting a data error

Found a wrong value, a wrong visa rule or an outdated photo? Open an issue with:

- the page (copy the URL);
- what is shown and what you believe is correct;
- a source for the correct value, ideally the original dataset or an official page.

Most values come straight from the source datasets. If the source itself is wrong, the fix usually belongs upstream (World Bank, Wikipedia, Wikidata, CLDR...). WorldShift will pick it up at the next data refresh. Corrections that WorldShift makes itself live in `data/curated/` and must cite their own source.

## Security

Please do not report security vulnerabilities in public issues or pull requests. See [SECURITY.md](SECURITY.md) for how to report them privately.

## Getting started

Requirements: Node.js 22 or later. Python 3 is only needed to refresh data (`pip install -r scripts/python/requirements.txt`).

```bash
npm ci               # install the build tools
npm run dev          # development server on http://localhost:5173 (rebuilds on reload)
npm run build        # dist/ (website + /api/v1)
```

The compiled data in `data/processed/` is committed, so you can build and work on the interface without downloading anything. To refresh the data itself:

```bash
npm run fetch        # downloads every source into data/raw/ (about 6 GB, not committed)
npm run data         # compile → validate → coverage report → DATA_LICENSES.md
```

Two files cannot be fetched by a script (OpenCellID's cell towers and the Global Energy Monitor bundle): see "Two files downloaded by hand" in the [README](README.md#two-files-downloaded-by-hand). The sharper tiles of the picture maps are cut by `npm run fetch sharp`, after the sources they come from.

## Project layout

```
src/                 the app: index.html, js/ (views, engines, map, charts), css/, locales/
scripts/             fetch, compile, validate, build, dev server, API, screenshots
scripts/python/      pictures, tiles and grids of the maps
scripts/indicators.mjs   the registry of every indicator (one entry each)
scripts/sources.mjs      every data source with licence, attribution, method and limits
scripts/data/        compilers for standards, geography, visas, cities, extras
data/raw/            downloaded datasets (not committed)
data/curated/        hand-checked corrections and reviews (committed)
data/processed/      compiled data used by the build (committed)
data/licenses/       licence texts that must ship with the data and fonts
docs/                architecture notes, coverage report, README screenshots
tests/               unit tests (node --test) and end-to-end tests (headless Chrome/Edge)
```

More detail on how things fit together is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Common contributions

### Adding an indicator

1. Check that its source is already in `scripts/sources.mjs`. If it is not, see "Adding a source" first.
2. Add one entry to `scripts/indicators.mjs` with an id, category, label, unit, format, source code, a plausible `range`, a one-line `desc`, and `ts: true` if a yearly history should be embedded. The field list is documented at the top of the file.
3. Run `npm run data`. Validation fails on values outside `range`, missing years, wrong units or duplicates. Find the cause: the indicator definition, the download or compile step, or the source itself. Fix it in the code, or add a cited correction in `data/curated/`. Never hand-edit values in `data/processed/`.
4. Check the indicator in the map, rankings and a country page, then run the tests.

### Adding a source

1. Confirm the licence allows redistribution and note exactly what attribution it requires.
2. Add a download step to `scripts/fetch.mjs`. Pin versions where the source has them.
3. Add the source to `scripts/sources.mjs` with `name`, `dataset`, `url`, `license`, `licenseUrl`, `attribution`, `files`, `method` and `limits`. Be honest in `limits`: say what the data does not cover.
4. If the licence requires shipping its text, add it to `data/licenses/` and list it in `NOTICE`.
5. Run `npm run data`. `DATA_LICENSES.md` is generated from the registry, so do not edit it by hand.

### Adding a map

Maps that are not one value per country live in `src/js/maplayers.js`. Add the download to `scripts/fetch.mjs`, the source to `scripts/sources.mjs`, the points to `scripts/data/layers.mjs` or the picture to `scripts/python/build_layers.py`, then one entry to the registry (its `group` decides where the panel lists it). Keep each file as small as the map allows (most are under 1 MB, the largest about 3 MB) and say in `note` what the map cannot show. A legend is always drawn by the site, never an image taken from the source.

### Passport cover photos

Photos come from Wikimedia Commons under free licences only (public domain, CC0, CC BY, CC BY-SA). Each one is credited with its author and licence.

- **Never use** images from Passport Index or similar commercial sites. "Fair use" files hosted only on English Wikipedia are not reusable either.
- Treat Commons uploads that claim "public domain" for a third party's photo with suspicion.
- A new photo appears on the site only after it is approved in `data/curated/passport-photos.json` (`approved`, `use`, `exclude`).
- In the pull request, link the Commons file page and say why it is a current front cover.

### Visa rules

Visa data is parsed from Wikipedia's "Visa requirements for X citizens" articles (CC BY-SA 4.0). If a rule is wrong, the best fix is on Wikipedia itself. Parser fixes go in `scripts/data/extras.mjs` and should come with a unit test where practical.

### Translations

The site is written in English, and each translation is one file, `src/locales/<code>.json`, pairing every English text with its translation. [docs/TRANSLATING.md](docs/TRANSLATING.md) explains the file, how to preview a translation with `?lang=<code>`, and how to write new interface text so it can be translated.

1. Run `npm run i18n -- --sync <code>` (for example `pt-BR`) to create or update the file.
2. Fill in the empty `""` values, never the English keys. Keep `{placeholders}` as they are.
3. Run `npm run i18n`. It checks placeholders and plural forms and says how much is translated.

Machine-translated files are welcome only if a fluent speaker has reviewed them. Say so in the pull request.

### Interface changes

- Keep the existing look: dark theme, the shared section header (`sectionHead` in `src/js/views/common.js`), section colours only on icons, and IBM Plex Sans for text and numbers with Source Serif 4 for titles.
- Icons are drawn as SVG in `src/js/ui.js` (24×24, 1.6 stroke, round caps). Add new icons there in the same style rather than using emoji or icon fonts.
- Check your change at desktop width, at about 1280×650 (a 1080p laptop at 150% scaling) and on a phone (390 px wide).
- Keep everything keyboard-accessible and respect `prefers-reduced-motion`.

## Before you open a pull request

```bash
npm run check        # data validation + unit tests + end-to-end tests
npm run i18n         # if you touched any interface text or a translation
```

Checklist:

- [ ] `npm run check` passes.
- [ ] Any new data has an open licence, a source entry and a reference year.
- [ ] WorldShift does not invent, estimate or fill in any value.
- [ ] No third-party requests or new dependencies were added.
- [ ] Interface text is plain English with no em dashes.
- [ ] Screenshots are attached for visible changes (desktop and mobile).
- [ ] The description explains what changed and why, and links any source used.

Keep pull requests focused: one indicator, one fix or one feature at a time is much easier to review.

## Data refreshes

The maintainer refreshes the data on a computer that holds the downloads (`npm run fetch`, then `npm run data`), runs all tests and commits the result. Nothing is published automatically.

## Licence

By contributing, you agree that your contributions are licensed under the same terms as the project:

- **Source code:** Apache License 2.0, `Apache-2.0` (see [LICENSE](LICENSE) and [NOTICE](NOTICE)). The WorldShift name and logo are not covered by this licence.
- **Data:** third-party data keeps the licence of its source, as listed in [NOTICE](NOTICE) and [DATA_LICENSES.md](DATA_LICENSES.md). Do not add material whose licence is incompatible with redistribution.
