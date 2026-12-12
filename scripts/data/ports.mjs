// Container traffic of the busiest ports: the tables of the English Wikipedia article "List of
// busiest container ports" (CC BY-SA 4.0), in thousands of twenty-foot containers (TEU) a year.

const clean = (s) => s.replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!--|-->/g, '').replace(/<\/?ref\b[^>]*>/g, '');

/** The cells of a table row, without their formatting. */
function cells(row) {
  const out = [];
  let depth = 0, cell = null;
  const text = row.replace(/\n\s*[|!]/g, '\u0001').replace(/\|\|/g, (m, i, s) => ((s.slice(0, i).split('[[').length > s.slice(0, i).split(']]').length || s.slice(0, i).split('{{').length > s.slice(0, i).split('}}').length) ? m : '\u0001'));
  for (const ch of text) {
    if (ch === '\u0001') { if (cell !== null) out.push(cell); cell = ''; depth = 0; continue; }
    if (cell !== null) cell += ch;
  }
  if (cell !== null) out.push(cell);
  // "align=left |value": the attributes go
  return out.map((c) => c.replace(/^\s*(?:(?:align|style|data-sort-value|class|colspan|rowspan)\s*=\s*(?:"[^"]*"|[^\s"|]+)(?:\s+|(?=\|)))+\|(?!\|)/, '').trim());
}

const SINCE = 2020; // older figures say little about a port today

/** [{ title (article), name, teu (thousands), year }], one per port, with its newest figure. */
export function parsePorts(wikitext) {
  const found = new Map();
  for (const table of clean(wikitext).split('{|').slice(1).map((t) => t.split('\n|}')[0])) {
    const rows = table.split(/\n\|-[^\n]*/);
    const head = cells(rows[0].replace(/\n\s*\|\+[^\n]*/, ''));
    const years = head.map((c) => (/^(19|20)\d\d$/.test(c.trim()) ? Number(c) : null));
    const first = years.findIndex(Boolean), port = head.findIndex((c) => c.trim() === 'Port');
    if (first < 0 || port < 0) continue;
    for (const row of rows.slice(1)) {
      const c = cells(row);
      const link = /\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]/.exec(c[port] || '');
      if (!link) continue;
      for (let i = first; i < years.length; i++) {
        const raw = /^[\d.,]+/.exec((c[i] || '').replace(/[\s*^]/g, ''))?.[0];
        if (!years[i] || years[i] < SINCE || !raw) continue;
        // "4.804" is four thousand eight hundred and four; "5,567.9" has a decimal
        const title = link[1].trim().replace(/^./, (x) => x.toUpperCase());
        const teu = Math.round(Number(/\.\d{3}(\D|$)/.test(raw) ? raw.replace(/[.,]/g, '') : raw.replace(/,/g, '')));
        const held = found.get(title);
        if (teu > 0 && (!held || years[i] > held.year)) found.set(title, { title, name: (link[2] || link[1]).trim(), teu, year: years[i] });
        break;
      }
    }
  }
  return [...found.values()].sort((a, b) => b.teu - a.teu);
}
