// Builds the list of countries and territories covered by WorldShift.
//
// Coverage rule:
//   • the 193 UN member states + the 2 UN General Assembly non-member observer states
//     (Holy See, State of Palestine) = 195 "widely recognized sovereign states";
//   • Kosovo and Taiwan (partially recognized, with reliable data available);
//   • territories that the World Bank reports as separate economies (WDI), because they
//     have their own statistics.
// Names come from Unicode CLDR (English), with a short documented list of display overrides.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, parseCSVObjects } from '../lib/util.mjs';

// United Nations Member States (https://www.un.org/en/about-us/member-states), ISO 3166-1 alpha-2.
export const UN_MEMBERS = `AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH
CM CA CF TD CL CN CO KM CG CR CI HR CU CY CZ KP CD DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT
GN GW GY HT HN HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU
MX FM MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PA PG PY PE PH PL PT QA KR MD RO RU RW KN LC VC WS SM ST
SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TJ TH TL TG TO TT TN TR TM TV UG UA AE GB TZ US UY UZ VU VE VN
YE ZM ZW`.split(/\s+/).filter(Boolean);

export const UN_OBSERVERS = ['VA', 'PS'];
export const PARTIALLY_RECOGNIZED = ['XK', 'TW'];

// Display-name overrides (CLDR names are kept as search aliases).
const NAME_OVERRIDES = {
  CD: 'DR Congo', // CLDR: "Congo - Kinshasa", variant "Congo (DRC)"
  CG: 'Congo', // CLDR: "Congo - Brazzaville", variant "Congo (Republic)"
  HK: 'Hong Kong', // CLDR alt-short
  MO: 'Macao', // CLDR alt-short
  PS: 'Palestine', // CLDR alt-short
  MM: 'Myanmar', // CLDR alt-short
  VA: 'Vatican City',
};

// Base UN M49 subregions used for regional filters (codes as used by CLDR).
const CONTINENTS = { '002': 'Africa', '019': 'Americas', '142': 'Asia', '150': 'Europe', '009': 'Oceania' };
const SUBREGIONS = ['011', '014', '015', '017', '018', '029', '013', '005', '021', '030', '034', '035', '143', '145', '039', '151', '154', '155', '053', '054', '057', '061'];

export function buildEntities() {
  if (UN_MEMBERS.length !== 193 || new Set(UN_MEMBERS).size !== 193) {
    throw new Error(`UN member list must contain 193 unique codes, has ${UN_MEMBERS.length}`);
  }
  const cldr = (f) => readJSON(path.join(RAW, 'cldr', f));
  const territories = cldr('cldr-localenames-full__main__en__territories.json').main.en.localeDisplayNames.territories;
  const containment = cldr('cldr-core__supplemental__territoryContainment.json').supplemental.territoryContainment;
  const codeMappings = cldr('cldr-core__supplemental__codeMappings.json').supplemental.codeMappings;

  // WDI economies
  const wdiCountries = parseCSVObjects(fs.readFileSync(path.join(RAW, 'wdi', 'WDICountry.csv'), 'utf8'));
  const wdiByIso2 = {};
  for (const r of wdiCountries) {
    if (!r['Region']) continue; // aggregates have no region
    let iso2 = r['2-alpha code'];
    if (r['Country Code'] === 'XKX') iso2 = 'XK';
    if (!/^[A-Z]{2}$/.test(iso2) || !territories[iso2]) continue;
    wdiByIso2[iso2] = r;
  }

  const sovereign = new Set([...UN_MEMBERS, ...UN_OBSERVERS]);
  const codes = new Set([...sovereign, ...PARTIALLY_RECOGNIZED, ...Object.keys(wdiByIso2)]);

  // M49 lookups
  const parentOf = {};
  for (const [parent, v] of Object.entries(containment)) {
    if (!/^\d{3}$/.test(parent) || v._grouping) continue;
    for (const child of v._contains || []) if (!parentOf[child]) parentOf[child] = [];
    for (const child of v._contains || []) parentOf[child].push(parent);
  }
  const subregionOf = (code) => (parentOf[code] || []).find((p) => SUBREGIONS.includes(p));
  const continentOf = (sub) => (parentOf[sub] || []).find((p) => CONTINENTS[p]) || (sub === '002' ? '002' : null);

  const entities = [];
  for (const id of [...codes].sort()) {
    const sub = subregionOf(id);
    let cont = sub ? continentOf(sub) : null;
    if (!cont && sub) {
      // Africa's base subregions sit below "Sub-Saharan Africa" (202)
      const mid = (parentOf[sub] || [])[0];
      cont = mid ? continentOf(mid) : null;
    }
    const wdi = wdiByIso2[id];
    const iso3 = id === 'XK' ? 'XKX' : codeMappings[id]?._alpha3 || wdi?.['Country Code'] || null;
    const cldrName = territories[id];
    const name = (NAME_OVERRIDES[id] || cldrName).replace(/ & /g, ' and ');
    const aliases = new Set([cldrName, territories[`${id}-alt-short`], territories[`${id}-alt-variant`], wdi?.['Short Name'], wdi?.['Table Name'], wdi?.['Long Name']].filter(Boolean).map((s) => s.replace(/ & /g, ' and ')));
    aliases.delete(name);
    entities.push({
      id,
      iso3,
      name,
      aliases: [...aliases].sort(),
      status: UN_MEMBERS.includes(id) ? 'un_member' : UN_OBSERVERS.includes(id) ? 'un_observer' : PARTIALLY_RECOGNIZED.includes(id) ? 'partially_recognized' : 'territory',
      continent: CONTINENTS[cont] || null,
      subregion: sub ? territories[sub].replace(/ & /g, ' and ') : null,
      wbRegion: wdi?.['Region'] || null,
      incomeGroup: wdi?.['Income Group'] || null,
    });
  }
  return entities;
}
