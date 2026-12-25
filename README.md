<p align="center">
  <img src="docs/logo.svg" width="88" height="88" alt="WorldShift logo">
</p>

<h1 align="center">WorldShift</h1>

<p align="center"><b>How the world lives.</b><br>
An open atlas of everyday life in 218 countries and territories: money, health, work, nature, passports and the small things that change when you move.</p>

<p align="center">
  <a href="https://worldshift.org"><b>worldshift.org</b></a> ·
  <a href="#features">Features</a> ·
  <a href="#embed-it">Embed</a> ·
  <a href="#data-and-api">Data and API</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
<img src="docs/screenshots/home.png" width="92%" alt="The WorldShift home page">
</p>

WorldShift answers questions like *what changes if I move from the United States to Japan?*, *which passport opens the most doors?* or *how has life expectancy moved since 1960?* Every value shows its source and reference year, and comes from an openly licensed dataset. The few sources that forbid commercial use are marked “Non-commercial”.

It is a static website: no backend, no accounts, no advertising and no cookies. After the first visit it also works offline. It is available in 42 languages.

## Features

<table>
<tr><td><b>Shift</b></td><td>Pick where you are from and where you are going. See the side of the road, plugs and voltage, how dates, times and money are written, emergency numbers, working time, prices with a purchasing-power converter, health and climate, and what stays the same.</td></tr>
<tr><td><b>Countries</b></td><td>A page for each of 218 countries and territories: everyday essentials, maps of its earthquakes, climate and languages, differences computed from the data, yearly trends and, for many countries, <b>centuries of population and income</b> (Maddison Project).</td></tr>
<tr><td><b>Passports</b></td><td>199 passports ranked three ways, a world map for each one coloured by entry rule, and passports compared or combined.</td></tr>
<tr><td><b>Maps</b></td><td>More than 100 maps, flat or as a globe, some in 3D, with a year slider on the indicators that have history and an option that resizes the countries by the data.</td></tr>
<tr><td><b>Compare</b> and <b>Rankings</b></td><td>Up to five countries side by side, or one indicator for every country. No overall country score.</td></tr>
<tr><td><b>Timeline</b></td><td>Yearly history since 1960 for up to eight countries. Gaps are shown, never filled in.</td></tr>
<tr><td><b>Country twins</b></td><td>The countries most and least like yours, with the reason shown.</td></tr>
<tr><td><b>Quiz</b></td><td>A country to find every day by its shape, daily and unlimited rounds with photos, flags, shapes and capitals, and a fill-in map.</td></tr>
<tr><td><b>The world now</b></td><td>Live counters of the people alive, births and deaths this year, each linking to its map.</td></tr>
<tr><td><b>Embed</b></td><td>Put any map, ranking or comparison on your own page with one line of code.</td></tr>
</table>

<p align="center">
<img src="docs/screenshots/explore.png" width="49%" alt="A country page">
<img src="docs/screenshots/map.png" width="49%" alt="World map of driving sides">
<img src="docs/screenshots/globe.png" width="49%" alt="Life expectancy on the globe, with a year slider">
<img src="docs/screenshots/power.png" width="49%" alt="Power plants of the world by fuel">
<img src="docs/screenshots/population3d.png" width="49%" alt="Population density raised from the globe">
<img src="docs/screenshots/compare.png" width="49%" alt="Four countries compared">
</p>

## The maps

| Group | Examples |
|---|---|
| Land and nature | biomes, elevation (also 3D), glaciers, permafrost, livestock, the geoid, the most remote places, where a species has been recorded, journeys of animals, the age of forests |
| Oceans and water | the mapped sea floor, water gained and lost since 1984, sea level rise, tides hour by hour, ocean currents with a bottle to throw in, waves, water stress, groundwater, rivers and lakes, reefs |
| Health | the COVID-19 pandemic week by week and its vaccines, hospitals, malaria, blood types, time to reach a hospital |
| Hazards | earthquakes and faults (also 3D), volcanic eruptions, tsunamis and the way of their waves, lightning, fires, hurricane seasons played day by day |
| Climate | climate zones, air temperature, rain, wind, snow, sea temperature month by month |
| People and places | population density (also 3D), time zones and how far the clock is from the Sun, spoken languages, sign languages, migration between countries, the growth of cities to 2050, armed conflicts, nuclear tests, nuclear accidents, World Heritage sites |
| Transport and infrastructure | shipping routes, airports, skyscrapers on the map and side by side, metro systems, radio stations, data centers, railways |
| Energy and industry | power plants by fuel, coal mines, pipelines, steel and cement plants, critical minerals |
| Companies and markets | stock exchanges open now, external debt, the size of stock markets, the largest multinationals |
| Earth history | the continents over 540 million years, people, farmland and states since 10,000 BCE, the land on record in Europe, the Islamic world and China year by year, fossils |
| Sky and space | solar eclipses to 2100 with the shadow minute by minute, the aurora on every day since 1932, satellites, the Moon, Mercury, Venus, Mars and Saturn in 3D, nearby stars, launch sites |
| Tools | the true size of countries, antipodes |

Live maps contact their source only after the visitor presses “Just once” or “Always”.

## Embed it

Every map, ranking and comparison has an **Embed** button that gives a line like this:

```html
<iframe src="https://worldshift.org/embed/maps/life_exp" width="100%" height="560"
        style="border:0" loading="lazy" allowfullscreen title="WorldShift"></iframe>
```

The embedded view has no menus, keeps the source, licence and “Non-commercial” notices, follows the language of the page it was copied from, and opens links in a new tab. Embedded pages are not indexed by search engines.

## Data and API

Every number can be downloaded from the **Data and API** page: choose indicators and countries, latest values or every year, as CSV or JSON. The site also serves a static API, with no key and CORS enabled:

| Endpoint | Content |
|---|---|
| `/api/v1/index.json` | list of endpoints |
| `/api/v1/countries.json` · `.csv` | countries and territories |
| `/api/v1/indicators.json` · `.csv` | indicators, units, sources, licences |
| `/api/v1/indicators/{id}.json` · `.csv` | latest value per country (JSON also has the yearly history) |
| `/api/v1/countries/{ISO2}.json` | every indicator for one country |
| `/api/v1/sources.json` | sources, versions, licences and required credits |
| `/api/v1/SHA256SUMS` | SHA-256 of every file above |

Data keep the licence of their source. **Non-commercial data is not in the API** or the download buttons; `index.json` and `sources.json` list what was left out.

<table>
<tr><td>Countries and territories</td><td>218 (193 UN members, 2 observer states, Kosovo, Taiwan and 21 territories)</td></tr>
<tr><td>Statistical indicators</td><td>240, plus about 40 everyday-standard fields per country</td></tr>
<tr><td>Indicators with yearly history</td><td>69, from 1960 where available</td></tr>
<tr><td>Sources</td><td>152, among them the World Bank, ILOSTAT, UN agencies, Our World in Data, Copernicus, Wikidata, OpenStreetMap, USGS and NASA</td></tr>
</table>

The principles: every statistic has a source and a reference year; missing values stay missing (never zero, never estimated by WorldShift); only openly licensed data is used; AI is not used as a data source, with one exception that the site states (how far the land reached in the map The known world is a rough drawing made with its help); cultural notes are quoted from Wikivoyage with a link to the exact revision.

See [DATA_LICENSES.md](DATA_LICENSES.md) for every dataset and its licence, [docs/COVERAGE.md](docs/COVERAGE.md) for coverage per indicator, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design.

### Built from open data, in the open

The compiled dataset is committed to the repository together with a SHA-256 list of every file, so anyone can check a copy. Each refresh is made from the downloaded sources, validated and committed by the maintainer, so it can be reviewed and traced in Git.

## Languages

42 languages, including right-to-left ones (Arabic, Hebrew, Persian, Urdu). Numbers, dates, plurals and country names follow each language. Translations are produced with AI and then checked in a second pass, so some will be imperfect: the footer of every translated page has a link to report a translation error, and [docs/TRANSLATING.md](docs/TRANSLATING.md) explains how to fix one.

## Privacy and security

No accounts, no advertising and no cookies set by WorldShift. The site uses [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/), which does not use cookies or fingerprint visitors. Everything is served from the site itself, except live maps, which ask their source directly only after the visitor agrees. Recently viewed countries and quiz progress stay in the browser.

The site ships a strict Content Security Policy, Trusted Types, Subresource Integrity and security headers, and its GitHub workflows are pinned and run with read-only tokens. To report a vulnerability, see [SECURITY.md](SECURITY.md). The privacy policy is at `/privacy`.

## Limitations

- National figures hide regional differences (climate, prices, time zones, laws in federal states).
- Coverage varies: microstates and territories often lack survey-based statistics.
- Some topics are absent on purpose because no open, reliable, comparable source exists, such as item prices and rents.
- Long-run history (Maddison) is a set of historians’ estimates and is kept apart from the yearly series.
- Map boundaries are Natural Earth’s de facto boundaries and imply no position on disputes.

## Open source

WorldShift is plain JavaScript with no framework and no server, and it builds deterministically. How to run it, test it and refresh the data is in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md); [CONTRIBUTING.md](CONTRIBUTING.md) explains how to report a data error or add an indicator, a source or a translation.

## Related projects

Other tools compare countries, including [Our World in Data](https://ourworldindata.org/), [Gapminder](https://www.gapminder.org/), [If It Were My Home](https://ifitweremyhome.com/) and [MyLifeElsewhere](https://www.mylifeelsewhere.com/). WorldShift focuses on the practical, everyday side of moving between countries: standards and conventions next to statistics, with a source for every value, a site that works offline and no overall country scores.

## License

Source code: © 2026 Luiz Bizzio, [Apache License 2.0](LICENSE). The WorldShift name and logo are not covered by this licence. Data, images and fonts keep the licences of their sources: see [DATA_LICENSES.md](DATA_LICENSES.md) and [NOTICE](NOTICE).
