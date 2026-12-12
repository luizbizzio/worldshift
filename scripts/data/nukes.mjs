// Nuclear warheads by country, from two English Wikipedia articles (CC BY-SA 4.0):
// "Historical nuclear weapons stockpiles and nuclear tests by country" (a table every five years or
// so, after Norris and Kristensen) and the newest figures of "List of states with nuclear weapons"
// (after the Federation of American Scientists). A cell given as a range or "at least" is left out:
// only single figures are taken, never a middle of two.

const IDS = {
  'United States': 'US', Russia: 'RU', 'Russian Federation': 'RU', 'United Kingdom': 'GB', France: 'FR', China: 'CN', India: 'IN', Pakistan: 'PK',
  'North Korea': 'KP', Israel: 'IL', 'South Africa': 'ZA', Kazakhstan: 'KZ', Ukraine: 'UA', Belarus: 'BY', Lithuania: 'LT',
};
const clean = (s) => s.replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!--|-->/g, '').replace(/<\/?ref\b[^>]*>/g, '');
const table = (text, from) => { const a = text.indexOf('{|', Math.max(0, from)); return text.slice(a, text.indexOf('\n|}', a)); };
const cellsOf = (row) => row.split(/\n\s*[|!]|\|\||!!/).slice(1).map((c) => c.replace(/^\s*(?:style|align|class|rowspan|colspan)\s*=\s*(?:"[^"]*"|'[^']*'|[^|\s]+)[^|[{]*\|/, '').trim());
/** The country a cell names: the label of its links, whichever is a country of the list. */
function country(cell) {
  const names = [...cell.matchAll(/\[\[(?:[^\]|]*\|)?([^\]|]+)\]\]/g)].map((m) => m[1].trim());
  return names.map((n) => IDS[n]).find(Boolean) || (/Russia/.test(cell) ? 'RU' : null);
}
const exact = (s) => (/^[\d,]+$/.test(s) ? Number(s.replace(/,/g, '')) : null);

/** [{ id, year, value }] of the history table. */
export function parseHistory(wikitext) {
  const text = clean(wikitext);
  const rows = table(text, text.indexOf('Global nuclear weapons stockpiles') - 200).split(/\n\|-[^\n]*/);
  const head = rows.find((r) => /!\s*Country/.test(r));
  const years = cellsOf(head).map((c) => (/^(19|20)\d\d$/.test(c) ? Number(c) : null));
  const first = years.findIndex(Boolean);
  const out = [];
  for (const row of rows.slice(rows.indexOf(head) + 1)) {
    const cells = cellsOf(row), id = country(cells[0] || '');
    if (!id) continue;
    const values = cells.slice(1);
    years.slice(first).forEach((year, i) => {
      if (!year) return;
      const dated = /^([\d,]+)\s*\((\d{4})\)$/.exec(values[i] || '');
      const value = dated ? exact(dated[1]) : exact(values[i] || '');
      if (value > 0) out.push({ id, year: dated ? Number(dated[2]) : year, value });
    });
  }
  return out;
}

/** [{ id, year, value }]: the total of each state in the overview table, as of the year the article gives. */
export function parseCurrent(wikitext) {
  const text = clean(wikitext);
  const year = Number(/Federation of American Scientists[\s\S]{0,400}?\{\{[Aa]s of\|(\d{4})/.exec(text)?.[1]);
  if (!year) throw new Error('warheads: the year of the figures was not found');
  const out = [];
  for (const row of table(text, text.indexOf('Overview of nuclear states') - 200).split(/\n\|-[^\n]*/)) {
    const cells = cellsOf(row), id = country(cells[0] || '');
    const value = exact(cells[1] || '');
    if (id && value > 0) out.push({ id, year, value });
  }
  return out;
}
