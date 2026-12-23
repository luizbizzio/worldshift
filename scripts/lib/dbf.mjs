// Minimal reader of dBASE tables (the .dbf of a shapefile): the wanted columns of every row, as text.
/** Text in UTF-8 where it is valid, else in Windows-1252. */
const decode = (b) => { const t = b.toString('utf8'); return (t.includes('�') ? new TextDecoder('windows-1252').decode(b) : t).trim(); };

export function* readDBF(buf, want) {
  const rows = buf.readUInt32LE(4), head = buf.readUInt16LE(8), size = buf.readUInt16LE(10);
  const cols = [];
  for (let p = 32, at = 1; buf[p] !== 13; p += 32) {
    const name = buf.toString('latin1', p, p + 11).split('\0')[0];
    if (want.includes(name)) cols.push([name, at, at + buf[p + 16]]);
    at += buf[p + 16];
  }
  for (let i = 0; i < rows; i++) {
    const p = head + i * size;
    yield Object.fromEntries(cols.map(([name, a, b]) => [name, decode(buf.subarray(p + a, p + b))]));
  }
}
