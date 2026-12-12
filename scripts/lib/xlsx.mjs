// Minimal XLSX reader: returns sheets as arrays of row arrays (strings / numbers).
// Enough for the tabular World Bank workbooks used by the pipeline.
import { openZip } from './zip.mjs';

function decodeXML(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function textOf(xml) {
  // Concatenate all <t> nodes (handles rich text runs); ignore phonetic runs (<rPh>).
  const clean = xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '');
  let out = '';
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g;
  let m;
  while ((m = re.exec(clean))) out += m[1] ? decodeXML(m[1]) : '';
  return out;
}

function colIndex(ref) {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function readXLSX(file) {
  const zip = openZip(file);
  const shared = [];
  if (zip.has('xl/sharedStrings.xml')) {
    const xml = zip.readText('xl/sharedStrings.xml');
    const re = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(xml))) shared.push(textOf(m[1]));
  }
  const wb = zip.readText('xl/workbook.xml');
  const rels = zip.readText('xl/_rels/workbook.xml.rels');
  const relMap = {};
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /Id="([^"]+)"/.exec(m[1])?.[1];
    const target = /Target="([^"]+)"/.exec(m[1])?.[1];
    if (id && target) relMap[id] = target.replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  const sheets = {};
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = decodeXML(/name="([^"]+)"/.exec(m[1])[1]);
    const rid = /r:id="([^"]+)"/.exec(m[1])[1];
    const target = 'xl/' + relMap[rid];
    sheets[name] = () => parseSheet(zip.readText(target), shared);
  }
  return sheets; // lazy: call sheets[name]() to parse
}

function parseSheet(xml, shared) {
  const rows = [];
  const rowRe = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const rIdx = Number(/\br="(\d+)"/.exec(rm[0])?.[1] || rows.length + 1) - 1;
    const row = [];
    const body = rm[1] || '';
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    while ((cm = cellRe.exec(body))) {
      const attrs = cm[1];
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const t = /\bt="([^"]+)"/.exec(attrs)?.[1];
      const inner = cm[2] || '';
      let v = null;
      if (t === 'inlineStr') v = textOf(inner);
      else {
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        if (vm) {
          const raw = decodeXML(vm[1]);
          if (t === 's') v = shared[Number(raw)];
          else if (t === 'str' || t === 'e') v = raw;
          else if (t === 'b') v = raw === '1';
          else v = Number(raw);
        }
      }
      const idx = ref ? colIndex(ref) : row.length;
      row[idx] = v;
    }
    rows[rIdx] = row;
  }
  return rows.map((r) => r || []);
}
