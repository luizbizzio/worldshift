# Architecture and decisions

## Goals that shaped the design

1. **A static website.** `dist/` has clean URLs and one indexable page per country and passport, sharing cached `/assets` files. No backend, no CDN, no fonts from other sites; the only calls to other services are the live maps, and only when the visitor asks for them. A service worker keeps it working offline after the first visit.
2. **Every value traceable.** Each statistic carries a source and reference year; each source has a verified license, retrieval date and checksum.
3. **Practical first.** The distinctive part of WorldShift is the everyday layer (plugs, driving side, formats, calendars, phone and address conventions) next to the statistics.
4. **No judgement.** No composite score; differences are described, not rated.

## Research and differentiation

Existing tools such as *If It Were My Home* and *MyLifeElsewhere* compare average outcomes between two countries (income, mortality, energy use); general statistics platforms (Our World in Data, Gapminder, World Bank DataBank) cover indicators in depth but not everyday conventions; cost-of-living sites rely on proprietary crowd-sourced prices. WorldShift combines open statistics with machine-readable conventions (Unicode CLDR, libphonenumber, address metadata, IANA tz, Wikidata), shows the practical consequences (“bring an adapter”, “day and month swap places”), cites every value and works offline after the first visit.

## Data pipeline

```
scripts/fetch.mjs        raw downloads → data/raw/<source>/ + manifest.json (URL, time, bytes, SHA-256)
scripts/build-data.mjs   raw → data/processed/*.json (deterministic)
  data/entities.mjs      country list, names (CLDR), UN M49 regions
  data/stats.mjs         WDI bulk CSV, World Bank API (ICP, WGI, Findex), OWID, ILOSTAT, WBL, holidays
  data/standards.mjs     CLDR supplemental + Intl examples, Wikidata, libphonenumber, address data, tz, Factbook
  data/official.mjs      official languages (Factbook, Wikidata, data/curated)
  data/electricity.mjs   sockets, voltage and frequency (Wikipedia table quoting the IEC list)
  data/roadunits.mjs     miles per hour (CLDR, and speed limits tagged in OpenStreetMap)
  data/geo.mjs           Natural Earth → Mercator paths (cropped 80°N–56°S), land-border adjacency,
                         country outlines (orthographic, with rivers and lakes)
  data/climate.mjs       ERA5 daily weather at each capital → monthly normals, Köppen type
  data/flags.mjs         flag-icons SVG minification (drift-free path quantisation)
  data/layers.mjs        map layers that are not one value per country (points and pictures) → data/processed/layers
  data/radio.mjs         radio stations of Radio Browser with a place and, when secure, a stream address
  data/energy.mjs        power plants, coal mines and pipelines (Global Energy Monitor)
  data/industry.mjs      LNG terminals, oil and gas fields, steel, cement, iron ore, chemicals
  data/noncommercial.mjs country figures of the non-commercial sources
  data/paleo.mjs         plate model: rotations, today's outlines and capitals assigned to plates
  data/sky.mjs           constellations and stars
  data/covid.mjs         COVID-19 cases, deaths and vaccinations by week, by state and province, and by vaccine
  data/places.mjs        World Heritage (UNESCO), high dams (Global Dam Tracker), meteorites, and places of Wikidata
  data/military.mjs      nuclear warheads (FAS), aircraft carriers (data/curated/carriers.json), internet speed
  data/laws.mjs          paid leave (World Bank), road conventions, airports
  data/blood.mjs         blood types by country (data/curated/blood-types.json)
  data/signs.mjs         the sign language of each country, its family and the laws that recognise it (data/curated/sign-languages.json, sign-language-laws.json)
  data/waves.mjs         what the great tsunamis did: water measured on the coasts, deaths by country, damage
  data/tall.mjs          skyscrapers of Wikidata and OpenStreetMap put together; names, years and heights checked by hand in data/curated/tower-names.json
  data/history.mjs       historical borders cut into files by period, and dated flags
scripts/fetch-species.mjs  the most recorded species and their common names (GBIF)
scripts/fetch-history-flags.mjs  flags dated by Wikidata, public domain files of Wikimedia Commons
scripts/python/             run by fetch.mjs; they write data/raw/layers/out
  build_layers.py        world rasters (NASA GIBS, Köppen, travel time, human footprint) → lossless WebP pictures
  build_nc.py            pictures and figures of Ookla, GEM hazard, fishing effort and light pollution
  build_cells.py         mobile network cells counted into pictures
  build_sharp.py         the sharper tiles of the picture maps (sharp_land.py lists the squares with land)
  build_known.py         the land each part of the world had on record, for the map of the known world (data/curated/known-world.json)
  build_people.py        people and farmland since 10,000 BCE for the history map (HYDE 3.3)
  build_world.py         maps made from large published files: biomes, mining, ships, sun, wind, water, crops, land cover, soils, currents, malaria, travel time to hospitals, hospitals, aircraft (GAIA), age of forests, tides, the mapped sea floor, water gained and lost, distance to the coast, groundwater, time zones and how far the clock is from the Sun, livestock, permafrost
  build_companies.py     the 500 multinationals of the OECD and the UN, hours and holidays of stock exchanges (to run again once a year)
  shrink_place_photos.py photographs of places made small (fetch-place-photos.mjs downloads them with their credits)
  build_forest.py        forest loss, counted from 10 GB of satellite files one at a time
  build_sea.py           the level at which the ocean reaches each square of the land, for the sea level map
  shp.py, ranged.py      a small shapefile reader; parts of a large file asked for by byte ranges
  build_grids.py, build_planets.py, build_paleo.py   heights for the 3D maps and the past continents
  build_stories.py       data of the maps that move: wind and currents, storm seasons, eclipse shadows, depths, aurora, migration, cities, nuclear tests, journeys of animals
  build_landsat.py       pictures of lakes and coasts from 1985 to 2025 (Landsat)
  build_power.py         reads the large power workbook
scripts/validate-data.mjs   fails on any data-quality problem
scripts/coverage-report.mjs docs/COVERAGE.md + coverage matrix
scripts/data-licenses.mjs   DATA_LICENSES.md
scripts/checksums.mjs       data/SHA256SUMS of every compiled file (--check fails on any difference)
scripts/build.mjs           esbuild bundle + CSS + data → dist/ website, dist/api/v1 (scripts/build-api.mjs)
scripts/build-site.mjs      website pages with SEO metadata (countries/, passports/, sections), sitemap.xml, robots.txt
scripts/og-image.mjs        renders the sharing image src/assets/og.png
```

Raw files are not committed (about 16 GB); `data/processed` is (about 500 MB, most of it map layers). The manifest records the SHA-256 of every raw file, so a later run can confirm it compiled from the same inputs; `sources.json` keeps those checksums per source, with the source's `version` (its release where it has one, otherwise the download date). `data/SHA256SUMS` covers the compiled files, and `.gitattributes` keeps them byte for byte so the sums hold on every system. `meta.json` carries `schemaVersion`, raised only when the shape of the compiled files changes.

### Coverage rule

195 sovereign states (193 UN members + Holy See + State of Palestine), plus Kosovo and Taiwan, plus every territory the World Bank reports as a separate economy (21). Status labels follow UN membership and take no political position.

### Latest value rule

For each indicator and country, the most recent year with a value is used, if it is not older than the indicator's `minYear` (2005 by default; later for legal datasets and benchmarks). Values outside the indicator's plausible `range` are excluded and logged in `data/processed/build-notes.json` (e.g. Burundi-scale minimum wages are kept, a 3.9-hour working week is rejected as a unit error).

### Cross-checks between sources

- Emergency numbers from Wikidata are kept only when they match libphonenumber's emergency pattern for the same country.
- Official languages are the ones the Factbook marks official, Wikidata's where it marks none; hand-reviewed exceptions carry their reason in `data/curated/official-languages.json`.
- Nuclear accidents, their deaths, sources, short stories and the photograph of each (a file of Wikimedia Commons, looked at one by one) are in `data/curated/nuclear-accidents.json`; the outlines of the animals of the journeys, with their authors and licences, in `data/curated/animal-shapes.json`.
- Figures that are wrong at their source, or count something else than the rest of their series, are listed in `data/curated/withheld.json` with the reason and a link. The build leaves them out and never puts another number in their place; the validation fails if one comes back.
- Weekends follow CLDR except the reviewed countries that follow python-holidays (`data/curated/weekends.json`).
- COVID-19 vaccines carry a developer, city and first authorisation read by hand in the Wikipedia article named in `data/curated/covid-vaccines.json`. WHO's start day for a country is dropped when it falls before that authorisation or before the country's first dose.
- Calling codes from Wikidata are compared with libphonenumber (mismatches are reported; libphonenumber wins).
- Postal-code examples are checked against their own patterns.
- Electricity mixes must add up to ~100 %, life expectancy totals must lie between male and female values, sector shares must not exceed 100 % beyond net taxes.
- Known land borders (US–CA, FR–ES, ZA–LS, FR–BR…) and known non-borders (GB–FR, JP–KR) are asserted.
- Formatting examples are asserted for hand-verified locales (US, DE, JP, FR, GB, CN, BR, IN).

### Locale choice for formats

For each country WorldShift uses the official (or de facto official) language with the largest population share that has a CLDR locale for that country (`ja-JP`, `de-CH`, `ar-SA`…). Examples are generated at build time with Node's ICU (CLDR 48), so every browser shows identical examples.

## Data schema (embedded `ws-core`)

```js
{
  meta:        { datasetVersion, retrievedFrom, retrievedTo, versions, entities, sovereign, indicators, app },
  categories:  [{ id, label }],
  entities:    [{ id: 'FR', iso3, name, aliases[], status, continent, subregion, income, neighbors[] }],
  indicators:  [{ id, cat, label, unit, fmt, dec, src, code, ts, log, twin, cmp, range, desc, note, minYear, n }],
  values:      { [indicatorId]: { [countryId]: [value, year] } },
  standards:   { [countryId]: { driving, plugs[], voltage[], frequency[], date{}, time{}, number{}, firstDay,
                                weekend[], calendars[], measurement, paper, temperature, speed, currencies[],
                                languages{}, phone{}, emergency[], address{}, timezones{}, capitalZone{},
                                capitals[], highestPoint, climate{}, holidays[], factbook{} } },
  sources:     { [sourceId]: { name, dataset, url, license, licenseUrl, attribution, retrieved, method, limits, indicators[] } },
}
```

`ws-series` holds yearly history as `"start|v,v,,v"` strings (empty = no value), `ws-map` the projected geometry, `ws-flags` the SVG flags.

## Application

- Vanilla ES modules bundled by esbuild into one IIFE. No framework, no runtime dependencies.
- Clean URLs through the History API (`/shift/BR/PT`, `/countries/brazil`); old `#/…` links are redirected. Filters update the URL with `replaceState`.
- `src/js/engine/` contains DOM-free logic (Shift differences, similarity, rankings, rare traits, quiz, country of the day) tested in Node.
- Views render with a small hyperscript helper; text is always inserted as text nodes. Only SVG generated by WorldShift itself is inserted as markup.
- Large visualisations render lazily (`IntersectionObserver`, `<details>` toggles); charts are drawn at their real pixel width with `ResizeObserver` so text stays legible on phones.
- Interface text is written in English in the code inside `tr()`, `trn()` and `trc()` (`src/js/i18n.js`); the English is the key of its translation in `src/locales/<code>.json`. `src/js/boot.js` fetches the visitor's language file (`/assets/locales/<code>.<hash>.json`) before the app starts; English needs no request. Country and language names come from `Intl.DisplayNames`, numbers, dates and lists from `Intl`. Addresses stay English in every language. See [TRANSLATING.md](TRANSLATING.md).

### Size and startup

| Part | Raw JSON |
|---|---|
| Core (entities, indicators, values, standards, sources) | ~1.4 MB |
| History | ~1.3 MB |
| Map (Natural Earth 1:50m, simplified) | ~0.1 MB |
| Flags (218 SVGs) | ~1.1 MB |

All data ships as one content-hashed file (`/assets/data.*.js`, about 7 MB, much smaller once compressed by the host), cached by the browser and the service worker. A unit test keeps the compressed download of app, styles and data under a budget. History values are stored with the precision the interface displays.

Map layers (`/assets/layers/`, about 390 MB in all, 160 MB of them sharper tiles) are not part of that file: each one is loaded when its map is opened, a tile when it comes into view, and cached from then on. Their URLs carry a content hash (`?v=`).

### Map layers

Every page under `/maps` is framed by `views/mapshell.js`: a panel of all maps with a search that also finds indicators, and the open map, every one in the same frame and shape. A country picked on any map (`?country=BR`) gets a card (`views/countrycard.js`); its figures (`views/countrystats.js`, geometry in `engine/area.js`) are calculated in the browser from the data of that map, and each card says how. The country pages (`views/countrynature.js`) draw their earthquake, volcano, climate zone, language, airport and power plant blocks, and the layers of the map beside the guide, from the same files and calculations. `src/js/maplayers.js` is the registry of the maps of `/map` that do not colour countries: points (`views/layermap.js`), pictures (same file) and tools (`views/maptools.js`, `views/truesize.js`). Pictures are in the projection of the site's map. Each level of a picture has its own colour, listed with its value in `extras.layers.rasters`, and the images are lossless, so the app reads the value under the pointer from the pixel. NASA GIBS pictures are first decoded with the colour map NASA publishes for the layer.

The choices of a map (the switch between flat map and globe, lists, sliders and the time line) stand on the map itself on wide windows: `src/js/views/maphud.js` moves the rows into a holder at its top, and puts them back above the map on phones, on upright tablets and with two maps side by side.

`layers/timezones.json`, `layers/sunclock.webp` and `layers/sunclocksummer.webp` (`scripts/python/build_world.py clocks`) come from Timezone Boundary Builder and the tz database, with the rules of `CLOCK_YEAR`; the same run writes `offsets.json`, from which `scripts/data/standards.mjs` takes the offsets of each country, since Node can hold an older edition. `layers/herd*.webp` (`livestock`) are animals per km² and `layers/permafrost.webp` (`permafrost`) the share of the ground that is frozen, in four classes.

`layers/known-*.webp` and `layers/knownworld.json` (`scripts/python/build_known.py`) come from `data/curated/known-world.json`: each point holds the number of the record that first described it (red + 256 × green, 65535 = never), so `src/js/views/knownmap.js` colours any year from one picture. `known-all.webp` holds the first record of any of the three regions. Every record must name one of the `sources` of the curated file, or the build stops.

`layers/people-*.webp`, `layers/fields-*.webp` and `layers/humanity.json` (`scripts/python/build_people.py`) come from HYDE 3.3: a picture of the people per km² and one of the cropland for each year from 10,000 BCE to 2023 that the history map stops at, with the limits of their classes and the totals of the world.

`layers/conflicts.json` (`scripts/data/conflicts.mjs`) gathers the events of UCDP GED by quarter of a degree and kind of violence, with the deaths of each year, and the totals of each country. `layers/forestage.webp` (`scripts/python/build_world.py forestage`) is the median age of the forest from GAMI, in nine classes, with version 2.0 for the block that version 2.1 leaves empty; the shares of each country are in `layers/country-tables.json`.

**Maps that move.** `src/js/moving/` holds one file for each: a tale (`tale.js`) puts a canvas (`stage.js`), a time line and a legend in the usual frame, and `?era=` chooses it where the map also has a still view (`m.eras` in `maplayers.js`, `moving/index.js`). What they work out is in `src/js/engine/` and is tested against known events (`tests/unit/moving.test.mjs`): `tide.js` adds seven waves of NASA's GOT5.5, `eclipse.js` follows the shadow from NASA's Besselian elements, `tsunami.js` finds the quickest way of a wave over the depths of ETOPO, `cartogram.js` resizes the countries (`?size=1`, only on indicators that count something, never on rates or averages), each keeping its true outline and moved aside so that none lies on another, `towers.js` draws the skyscrapers. `exchanges.js` knows when a stock exchange is open. `then.js` lays the Landsat pictures of a place on the map or the globe where they were taken (`data/processed/layers/water`); `m.ways` adds a third way to look at a map to its Map and Globe switch (the wheel of migration, the skyscrapers side by side). `arrows.js` draws the arrows of migration between regions, and `shades.js` the shades of a chosen country (`migration.js`) or company (`giants.js`): one colour for it and a tone for each amount, `bourses.js` the exchanges with the night over them, and `wheel.js` joins the regions of the migrants. The animations stop where the visitor asked the system for less motion. `m.regions` puts the box of continents beside a map of points (`?r=c:Asia`); the growth of cities and migration have it too. The names of the large cities in each language come from Wikidata (`scripts/python/build_citynames.py`).

### Places in files

Every flat map with a globe has a scale in its lower left corner (`src/js/mapscale.js`: a round distance in kilometres and in miles, worked out at the middle of the view; the globe reports its own) and a button of map details (`src/js/mapdetail.js`, data built by `scripts/data/detail.mjs` from Natural Earth 1:10m into `layers/detail/`, about 5 MB in six files, each asked for only when needed): as the map is enlarged its countries are swapped for sharper ones, and the visitor can show borders of states and provinces, lakes and rivers, main roads, railways and the names of cities. The files are shared by all maps of a visit and fetched in the background once the page is quiet (the sharper countries first, then what is switched on; not on a slow connection or with Save-Data), so that enlarging a map finds them ready. The globe has the same details (painted into its sharper patch) and draws the dots of a point map itself over the ball at screen size (`data-gdot` paths, `drawDots` in `globeview.js`); a map that is not about the present (history, sky, the tools) passes `details: false`.

A map with `m.play` (radio) plays the station of a clicked dot from its own server in an `<audio>` element, only over https (the page's CSP allows `media-src https:`); the site never relays the sound. The page asks the station's server for nothing else: `connect-src` lists only the site's own sources.

Layers with very many places (hospitals) send gathered dots for the world view and keep the single places in files of ten degrees (`m.parts`), asked for as the map is enlarged.

### Figures by country

The figures the picture maps work out for each country are kept in `layers/country-tables.json`, not in the data every visit downloads: `loadTables()` asks for them when a map card or a country page shows them (a unit test holds the first download to a budget).

### Pictures coloured in the browser

The sea level pictures hold numbers instead of colours: the step of a list of levels at which each square of land goes under, found by flooding the relief outward from the ocean. `views/seamap.js` colours them on a canvas for the level chosen, so one set of files serves every level.

### Large fixed editions

Datasets published as one large file that does not change (shipping traffic, solar and wind atlases, water risk, crops, land cover, soils, forest loss, ecoregions, mining areas) are downloaded and compiled only where their raw files are wanted: where the compiled output is already in `data/processed/`, `fetch.mjs` puts it back instead (`keptBuilt`), also under `--force`, so the monthly update does not pull tens of gigabytes. `--rebuild` compiles them again. The wind atlas file is 14 GB; only its 2 km overview is asked for, by byte ranges. The forest files are counted and deleted one at a time.

### Sharper tiles

A picture map is one picture of the world, about 11 km to a pixel. `scripts/python/build_sharp.py` cuts the same data into Web Mercator tiles of 1024 pixels at levels 4 and 5 (about 2.4 and 1.2 km at the equator), writing only squares that hold something; `layers/sharp.json` lists them, so no missing file is ever asked for. `views/tiles.js` fetches those in view once the map is enlarged enough, and the picture then makes way for them. Only the default year of a map has them. Large tiles keep the number of files low: Cloudflare Pages takes up to 20,000, and `scripts/build.mjs` stops when `dist/` has more. For the pictures in `WIDE` the squares of level 5 are 2048 pixels, four in one (`"wide": 5` in the index).

### Globe

`globeview.js` paints the flat SVG map (countries, pictures, dots, lines) into a texture in Web Mercator and wraps it on a sphere in a WebGL 2 shader, or on the processor where there is none. Enlarged past what that texture holds, the part facing the viewer is painted again into a second, finer texture; layers that load by the part in view read it from the map (`data-focus`). Elements with the class `coarse` are the whole picture under sharper tiles (`sharp-tiles`): the globe keeps the former everywhere and adds the latter only in the finer texture.

### 3D

`gl3d.js` draws a sphere of nodes raised by their values, with a picture laid over it for colour (`views/threekit.js`, `views/threed.js`, `views/space3d.js`): elevation, the geoid, population, earthquake hazard, the Moon, Mars, stars, satellites and earthquakes at depth.

### Non-commercial data

A source marked `nc: true` in `scripts/sources.mjs` is shown on the website with a “Non-commercial” mark and is left out of the API and of every download; a unit test checks both.

### Security and privacy

The app makes three kinds of request of its own, and a unit test asserts there are no others: the visitor's country (`src/js/here.js`, Cloudflare's `/cdn-cgi/trace` on the same domain, only the `loc` line, used to fill in “From” on the home page and never cached or stored); the points of a map layer (`/assets/layers/*.json` on the same site, `src/js/maplayers.js`) when that map is opened, and the live maps (`src/js/live.js`). A live map contacts its source (USGS, NOAA SWPC, CelesTrak, or NASA's EONET, Satellite Situation Center and GIBS) from the visitor's browser only after the visitor presses “Just once” or “Always”; no key, cookie or referrer is sent with the data requests, and the answers are drawn as text and numbers, never as markup. The Content Security Policy allows its own files, the hosts listed in `src/js/live.js` and Cloudflare Web Analytics (`script-src https://static.cloudflareinsights.com`, `connect-src 'self' https://cloudflareinsights.com`). The beacon is injected by Cloudflare and is not part of this repository.

## Methodology details

- **Shift.** Practical items compare conventions directly. “Action” items: driving side changes; no socket type in common; voltages more than 15 V apart; weekend changes; different main emergency numbers; DMY ↔ MDY date order. Statistical comparisons are shown only when both countries have values.
- **Purchasing power converter.** `amount ÷ PPP(origin) × PPP(destination)` with household-consumption PPPs, next to the market-exchange-rate conversion. It is shown only if each country's PPP / exchange-rate ratio matches its published price level within 12 % (guards against currency redenominations).
- **Similarity.** z-scores (log-transformed for skewed indicators, clipped at ±3), shared indicators only, equal weight per category, RMS distance in standard deviations; minimum 5 shared indicators and 60 % overlap.
- **Rankings.** Standard competition ranking; a chosen year uses that exact year only.
- **Map classes.** Quantiles (each colour ≈ same number of countries), so skewed indicators remain readable.

## Known gaps and possible extensions

- Statutory working week: would need an openly licensed legal dataset.
- Regional (sub-national) data for large countries.
- Additional interface languages (the string table and Intl-based formatting are ready).
