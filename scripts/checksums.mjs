// SHA-256 checksums of the compiled dataset (every file in data/processed), written to
// data/SHA256SUMS in the usual `sha256sum` format so anyone can check a copy with
// `sha256sum -c SHA256SUMS` from the data/ folder.
//
//   node scripts/checksums.mjs          write data/SHA256SUMS
//   node scripts/checksums.mjs --check  fail if a file changed, appeared or disappeared since
//
// The checksums of the raw downloads are kept per source in data/processed/sources.json.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, PROCESSED, sha256 } from './lib/util.mjs';

const DATA = path.join(ROOT, 'data');
const OUT = path.join(DATA, 'SHA256SUMS');

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  return d.isDirectory() ? walk(p) : [p];
});

export function sumLines(root, base = root) {
  return walk(root)
    .map((f) => path.relative(base, f).split(path.sep).join('/'))
    .sort()
    .map((rel) => `${sha256(fs.readFileSync(path.join(base, rel)))}  ${rel}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT, 'scripts', 'checksums.mjs')) {
  const lines = sumLines(PROCESSED, DATA);
  if (process.argv.includes('--check')) {
    const old = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').trim().split('\n') : [];
    const was = new Map(old.map((l) => [l.slice(66), l.slice(0, 64)]));
    const now = new Map(lines.map((l) => [l.slice(66), l.slice(0, 64)]));
    const bad = [
      ...[...now].filter(([f, h]) => was.get(f) !== h).map(([f]) => (was.has(f) ? 'changed: ' : 'not listed: ') + f),
      ...[...was.keys()].filter((f) => !now.has(f)).map((f) => 'missing: ' + f),
    ];
    if (bad.length) {
      console.error(`[checksums] data/SHA256SUMS does not match data/processed (${bad.length}):\n  ${bad.slice(0, 20).join('\n  ')}\nRun npm run checksums after rebuilding the data.`);
      process.exit(1);
    }
    console.log(`[checksums] ${lines.length} files match data/SHA256SUMS`);
  } else {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
    console.log(`[checksums] wrote data/SHA256SUMS (${lines.length} files)`);
  }
}
