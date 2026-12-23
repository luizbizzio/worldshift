// The article that the name of a country takes after a preposition: "do Brasil", "du Brésil", "del Brasile", "der Schweiz".
// The translations write "de {name}"; tr() (src/js/i18n.js) joins the two when the value is the name of a country.
// Only the languages where a name changes nothing but its article (Slavic and other cases are written around it in the texts).
// Names with no article (Portugal and Cuba in Portuguese) are the ones of no list.
const ids = (kinds) => Object.fromEntries(Object.entries(kinds).flatMap(([kind, list]) => list.split(' ').map((id) => [id, kind])));

const PT = ids({
  a: 'AL AM AR AT AU BE BO BY BA BG CI KP KR HR DK DM SK SI ES EE ET FI FR GM GE GR GL GN GQ GW GY HU IN ID IE IS IT JM JO LV LR LT LY MK MY MR MD FM MN NA NG NO NC NZ PF PG PL CF CG DO RO RU RS SL SY SO CH SE TH TZ CZ TN TR UA VE ZM DE DZ SA CO CN CR ER AS IM VA ZA',
  o: 'AF AZ BH BJ BR BT BI KH CA QA KZ TD CL CD EC EG GA HT IQ IR YE JP KW LA LB LS LU ML MW MX NP NE PK PA PY PE KE KG GB SN LK SD SS SR TJ TM UY UZ VN ZW TG DJ XK',
  os: 'US AE NL CM PS',
  as: 'VG VI SB MH MP KY FO TC PH MV SC BS BM KM',
});
const FR = ids({
  la: 'DE BE BY BO BA BG CF CN CO CI KP KR HR DM DO FI FR GM GE GD GR GN GQ GW HU JM JO LV LR LT LY MK MY MR MD MN NA NO NZ NC PF PG PL RO RU RS SL SK SI SE CH SY SO TZ TN TR ZM TH CZ FM',
  'l’': 'ZA AL DZ AD SA AR AM AU AT ES EE ER ET IN ID IE IS IT UA EG AF AZ AO IQ IR UG UY UZ EC SZ',
  le: 'BD BJ BR BF BI KH CM CA CL DK BT SV GA GH GT GY HN JP KZ KE KG XK KW LA LS LB LI LU ML MA MW MX ME MZ NP NI NE NG PK PA PY PE PT QA RW SN SD SS LK SR TJ TD TG TM VE VN VU YE ZW BW BZ CV MM BN CR CG CD GL GB TL',
  les: 'US AE NL PH MV SC BS BM KM FJ AS VG VI SB MH MP KY FO TC PS',
  isle: 'IM VA', // à l’Île de Man
  en: 'IL', // en Israël, d’Israël
  'd’': 'HT OM AW AG', // à Haïti, d’Haïti
});
const IT = ids({
  la: 'BE BO BA BG BY CN CO CI KP KR CR HR DK DM DO FR GM GE DE JM JO GR GN GQ GW GY GL LV LR LT LY MY MK MR MD FM MN NA NG NO NC NZ PF PG PL CF CZ RO RU RS SL SY SK SI SO ES SE CH TZ TH TN TR ZM VA',
  'l’': 'AF AL DZ AD AO SA AR AM AU AT AZ EC EG ER EE ET IN ID IR IQ IE IS IT UA UG HU UY UZ IM FI',
  il: 'BD BH BZ BJ BT BR BF BI KH CM CA CL TD CG CD GA GH JP KZ KE KG KW XK LA LS LB LI LU MW ML MA MX MZ NP NI NE PK PA PY PE PT QA GB RW SN SD SS SR TJ TG TM VE VN GT HN VU ME MM ZA BW',
  lo: 'YE ZW LK',
  gli: 'US AE',
  i: 'NL PS',
  le: 'PH MV BS BM SC KM VG VI SB MH MP KY FO TC FJ',
});
// German declines the name too
const DE = { CH: 'der Schweiz', TR: 'der Türkei', UA: 'der Ukraine', SK: 'der Slowakei', MN: 'der Mongolei', VA: 'der Vatikanstadt', IM: 'der Isle of Man', DO: 'der Dominikanischen Republik', CF: 'der Zentralafrikanischen Republik', US: 'den Vereinigten Staaten', AE: 'den Vereinigten Arabischen Emiraten', NL: 'den Niederlanden', PH: 'den Philippinen', MV: 'den Malediven', BS: 'den Bahamas', KM: 'den Komoren', SC: 'den Seychellen', KY: 'den Kaimaninseln', FO: 'den Färöern', MH: 'den Marshallinseln', SB: 'den Salomonen', MP: 'den Nördlichen Marianen', VG: 'den Britischen Jungferninseln', VI: 'den Amerikanischen Jungferninseln', TC: 'den Turks- und Caicosinseln', PS: 'den Palästinensischen Autonomiegebieten', GB: 'dem Vereinigten Königreich' };

const IT_DI = { il: 'del ', lo: 'dello ', la: 'della ', 'l’': 'dell’', i: 'dei ', gli: 'degli ', le: 'delle ' };
const IT_A = { il: 'al ', lo: 'allo ', la: 'alla ', 'l’': 'all’', i: 'ai ', gli: 'agli ', le: 'alle ' };
const IT_IN = { i: 'nei ', gli: 'negli ', le: 'nelle ' };
const space = (article) => (article.endsWith('’') ? article : `${article} `);

/** Each language: its prepositions, and what (preposition, country id, name) becomes. */
const JOIN = {
  'pt-BR': [['de', 'em', 'para', 'com'], (p, id, name) => {
    const k = PT[id];
    return !k ? null : p === 'para' || p === 'com' ? `${p} ${k} ${name}` : `${p === 'de' ? 'd' : 'n'}${k} ${name}`;
  }],
  fr: [['rapport à', 'de', 'en', 'pour'], (p, id, name) => {
    const k = FR[id], to = { la: 'à la ', 'l’': 'à l’', isle: 'à l’', le: 'au ', les: 'aux ' }[k] || 'à ';
    if (p === 'en') return `${k === 'la' || k === 'l’' || k === 'en' ? 'en ' : to}${name}`;
    if (p === 'rapport à') return `rapport ${to}${name}`;
    if (p === 'de') return `${{ la: 'de la ', 'l’': 'de l’', isle: 'de l’', le: 'du ', les: 'des ', en: 'd’', 'd’': 'd’' }[k] || 'de '}${name}`;
    return `pour ${k === 'isle' ? 'l’' : ['la', 'le', 'les', 'l’'].includes(k) ? space(k) : ''}${name}`;
  }],
  it: [['rispetto a', 'intorno a', 'di', 'in', 'per'], (p, id, name) => {
    const k = IT[id];
    if (p === 'in') return `${id === 'IL' ? 'in ' : !k ? 'a ' : id === 'GB' ? 'nel ' : ['CF', 'DO', 'VA'].includes(id) ? 'nella ' : IT_IN[k] || 'in '}${name}`;
    if (!k) return null;
    if (p === 'di') return IT_DI[k] + name;
    if (p === 'per') return `per ${space(k)}${name}`;
    return p.slice(0, -1) + IT_A[k] + name;
  }],
  de: [['in', 'von', 'aus', 'mit', 'zu', 'für'], (p, id, name) => {
    const phrase = DE[id];
    if (phrase && p === 'für') return `für ${phrase.startsWith('dem ') ? 'das' : 'die'} ${name}`;
    return !phrase ? null : `${p} ${phrase}`.replace(/^in dem /, 'im ').replace(/^von dem /, 'vom ').replace(/^zu dem /, 'zum ').replace(/^zu der /, 'zur ');
  }],
};

let countries = new Map();
/** The names of the countries in the language of the visitor: [name, id] pairs. */
export function setCountryNames(pairs) { countries = new Map(pairs); }

/** Joins the prepositions of a translated text to the names of countries that come right after them. */
export function withArticles(locale, text, vars) {
  const rule = JOIN[locale];
  if (!rule || !countries.size) return text;
  const [prepositions, join] = rule;
  return text.replace(new RegExp(`(^|[^\\p{L}])(${prepositions.join('|')}) \\{(name|name2|country)\\}`, 'giu'), (all, before, p, key) => {
    const id = countries.get(vars[key]);
    const out = id && join(p.toLowerCase(), id, vars[key]);
    return !out ? all : before + (p[0] === p[0].toLowerCase() ? out : out[0].toUpperCase() + out.slice(1));
  });
}
