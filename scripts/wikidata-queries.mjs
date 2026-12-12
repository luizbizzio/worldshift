// SPARQL queries against the Wikidata Query Service (data: CC0 1.0).
// Step 1 (`items`) lists every non-dissolved item with an ISO 3166-1 alpha-2 code (P297).
// The pipeline keeps, per code, the item with the most sitelinks (the main country article)
// and adds Kosovo (Q1246, user-assigned code XK). Step 2 queries properties for exactly
// those items using a VALUES block, which keeps every query small and fast.

export const ITEMS_QUERY = `SELECT ?item ?code ?sitelinks ?itemLabel WHERE {
  ?item wdt:P297 ?code .
  ?item wikibase:sitelinks ?sitelinks .
  FILTER NOT EXISTS { ?item wdt:P576 ?dissolved }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}`;

export const EXTRA_ITEMS = [{ item: 'Q1246', code: 'XK' }];

const LABEL = `SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }`;
const values = (items) => `VALUES (?item ?code) { ${items.map((i) => `(wd:${i.item} "${i.code}")`).join(' ')} }`;

export const PROPERTY_QUERIES = {
  electricity: (it) => `SELECT ?item ?code ?volt ?freq WHERE {
    ${values(it)}
    ?item p:P2884 ?st . ?st wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
    ?st psv:P2884 [ wikibase:quantityAmount ?volt ] .
    OPTIONAL { ?st pq:P2144 ?freq }
  }`,
  plugs: (it) => `SELECT ?item ?code ?plug ?plugLabel WHERE {
    ${values(it)}
    ?item p:P2853 ?st . ?st wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
    ?st ps:P2853 ?plug .
    ${LABEL}
  }`,
  driving: (it) => `SELECT ?item ?code ?side ?sideLabel WHERE {
    ${values(it)}
    ?item p:P1622 ?st . ?st wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
    ?st ps:P1622 ?side .
    FILTER NOT EXISTS { ?st pq:P582 ?ended }
    ${LABEL}
  }`,
  calling: (it) => `SELECT ?item ?code ?cc WHERE {
    ${values(it)}
    ?item wdt:P474 ?cc .
  }`,
  emergency: (it) => `SELECT ?item ?code ?num ?numLabel ?role ?roleLabel WHERE {
    ${values(it)}
    ?item p:P2852 ?st . ?st wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
    ?st ps:P2852 ?num .
    OPTIONAL { ?st pq:P366 ?role }
    ${LABEL}
  }`,
  capital: (it) => `SELECT ?item ?code ?cap ?capLabel ?coord WHERE {
    ${values(it)}
    ?item wdt:P36 ?cap .
    OPTIONAL { ?cap wdt:P625 ?coord }
    ${LABEL}
  }`,
  languages: (it) => `SELECT ?item ?code ?l ?lLabel ?rank ?part ?end WHERE {
    ${values(it)}
    ?item p:P37 ?st .
    ?st ps:P37 ?l ; wikibase:rank ?rank .
    OPTIONAL { ?st pq:P518 ?part }
    OPTIONAL { ?st pq:P582 ?end }
    ${LABEL}
  }`,
  tld: (it) => `SELECT ?item ?code ?tld ?tldLabel WHERE {
    ${values(it)}
    ?item wdt:P78 ?tld .
    ${LABEL}
  }`,
  government: (it) => `SELECT ?item ?code ?gov ?govLabel WHERE {
    ${values(it)}
    ?item wdt:P122 ?gov .
    ${LABEL}
  }`,
  elevation: (it) => `SELECT ?item ?code ?hp ?hpLabel ?hpElev ?lp ?lpLabel ?lpElev WHERE {
    ${values(it)}
    OPTIONAL { ?item wdt:P610 ?hp . OPTIONAL { ?hp wdt:P2044 ?hpElev } }
    OPTIONAL { ?item wdt:P1589 ?lp . OPTIONAL { ?lp wdt:P2044 ?lpElev } }
    ${LABEL}
  }`,
  fips: (it) => `SELECT ?item ?code ?fips WHERE {
    ${values(it)}
    ?item wdt:P901 ?fips .
  }`,
  wikivoyage: (it) => `SELECT ?item ?code ?title WHERE {
    ${values(it)}
    ?article schema:about ?item ; schema:isPartOf <https://en.wikivoyage.org/> ; schema:name ?title .
  }`,
  symbols: (it) => `SELECT ?item ?code ?anthem ?anthemLabel ?motto WHERE {
    ${values(it)}
    OPTIONAL { ?item p:P85 ?as . ?as ps:P85 ?anthem . FILTER NOT EXISTS { ?as pq:P582 [] } }
    OPTIONAL { ?item wdt:P1451 ?motto . }
    ${LABEL}
  }`,
  demonym: (it) => `SELECT ?item ?code ?dem WHERE {
    ${values(it)}
    ?item wdt:P1549 ?dem . FILTER(LANG(?dem) = "en")
  }`,
};

/** Picks one item per ISO code: the one with most sitelinks. */
export function pickItems(itemsJson) {
  const best = new Map();
  for (const b of itemsJson.results.bindings) {
    const code = b.code.value;
    if (!/^[A-Z]{2}$/.test(code)) continue;
    const item = b.item.value.split('/').pop();
    const links = Number(b.sitelinks.value);
    const prev = best.get(code);
    if (!prev || links > prev.links) best.set(code, { item, code, links, label: b.itemLabel?.value });
  }
  const list = [...best.values()].sort((a, b) => a.code.localeCompare(b.code));
  for (const extra of EXTRA_ITEMS) if (!best.has(extra.code)) list.push({ ...extra, links: 0 });
  return list;
}
