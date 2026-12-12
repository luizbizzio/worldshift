// The long run: population and GDP per person for centuries, from the Maddison Project Database 2023
// (Bolt and van Zanden, University of Groningen, CC BY 4.0). The estimates are historians' and sparse before 1800; they
// are kept apart from the World Bank series (other price base, other method) and never joined to them.
// Reads data/raw/maddison/mpd2023_web.xlsx (https://doi.org/10.34894/INZBF2, file mpd2023_web.xlsx) and writes
// data/processed/longrun.json: { pop: { id: [[year, people]] }, gdp: { id: [[year, 2011 international dollars]] } }.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = path.join(ROOT, 'data', 'raw', 'maddison', 'mpd2023_web.xlsx');
const OUT = path.join(ROOT, 'data', 'processed', 'longrun.json');

/** Reads the files of a zip (an .xlsx is one) that are deflated or stored. */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    files[name] = () => (method === 0 ? raw : zlib.inflateRawSync(raw)).toString('utf8');
    p += 46 + nlen + xlen + clen;
  }
  return files;
}

export function buildLongrun() {
  const zip = unzip(fs.readFileSync(SOURCE));
  const strings = [...zip['xl/sharedStrings.xml']().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
  const sheet = (n) => {
    const rows = [];
    for (const r of zip[`xl/worksheets/sheet${n}.xml`]().matchAll(/<row [^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = {};
      for (const c of r[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const v = /<v>([\s\S]*?)<\/v>/.exec(c[3] || '');
        if (v) row[c[1]] = /t="s"/.test(c[2]) ? strings[+v[1]] : v[1];
      }
      rows[+r[1]] = row;
    }
    return rows;
  };
  const entities = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'processed', 'entities.json'), 'utf8'));
  const idOf = Object.fromEntries((Array.isArray(entities) ? entities : Object.values(entities)).map((e) => [e.iso3, e.id]));
  const read = (rows, scale) => {
    const head = rows[3]; // row 3: ISO3 codes; rows 4 on: a year each
    const out = {};
    for (const col of Object.keys(head).filter((c) => c !== 'A')) {
      const id = idOf[head[col]]; // the old states (USSR, Yugoslavia, Czechoslovakia) have no country of today
      if (!id) continue;
      const pts = [];
      for (let r = 4; r < rows.length; r++) {
        const v = rows[r]?.[col];
        if (v !== undefined && v !== '' && Number.isFinite(+v)) pts.push([+rows[r].A, Math.round(+v * scale)]);
      }
      if (pts.length >= 3) out[id] = pts;
    }
    return out;
  };
  // sheet 4: population in thousands; sheet 3: GDP per person in 2011 international dollars
  return { pop: read(sheet(4), 1000), gdp: read(sheet(3), 1) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = buildLongrun();
  fs.writeFileSync(OUT, JSON.stringify(data));
  const first = (o) => Object.values(o).map((p) => p[0][0]);
  console.log(`longrun: population ${Object.keys(data.pop).length} countries, GDP ${Object.keys(data.gdp).length}; ${(fs.statSync(OUT).size / 1024).toFixed(0)} KiB`);
  console.log(`  population from year 1500 or earlier: ${first(data.pop).filter((y) => y <= 1500).length}, from 1900 or earlier: ${first(data.pop).filter((y) => y <= 1900).length}`);
}
