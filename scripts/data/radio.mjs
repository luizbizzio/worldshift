// Radio stations of the world with a place on the map, from the Radio Browser community database
// (public domain; scripts/fetch.mjs `radiobrowser`). Only stations its checks found working, with
// coordinates, a name and a country the site knows, and only those a browser can play: scripts/check-radio.mjs asks
// each one. The stream address is kept without "https://".
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON } from '../lib/util.mjs';

/** The first kind of music or talk a station's tags name, by the order of this list. */
const GENRES = [
  ['Sport', /\b(sports?|deportes?|football|soccer|futebol|fútbol)\b/],
  ['News and talk', /\b(news|talk|noticias?|notizie|nachrichten|actualit|informaci|information|politic|current affairs|journal)/],
  ['Religion', /\b(christian|gospel|catholic|cristian|religio|islam|quran|koran|church|worship|bible|evang|praise|jesus|orthodox|iglesia)/],
  ['Rock and metal', /\b(rock|metal|punk|grunge|alternative|indie|hard ?core)\b/],
  ['Hip hop and R&B', /\b(hip[ -]?hop|rap|r&b|rnb|urban|reggae|soul|funk|trap|reggaeton)\b/],
  ['Dance and electronic', /\b(dance|electronic|electro|edm|house|techno|trance|club|dubstep|chill ?out|lounge|ambient|dj|disco)\b/],
  ['Jazz, blues and classical', /\b(jazz|blues|classical|classic music|opera|orchestra|baroque|symphon|swing)\b/],
  ['Folk and regional', /\b(regional|folk|country|world|latin|latina|tropical|cumbia|salsa|bachata|ranchera|mariachi|norte[nñ]|sertanejo|forr[oó]|samba|pagode|mpb|bollywood|schlager|volksmusik|traditional|tradicional|flamenco|reggaeton|merengue|vallenato|banda|arabic|turkish|greek|indian|african|celtic)\b/],
  ['Pop and hits', /\b(pop|hits?|top ?40|charts?|oldies|adult contemporary|easy listening|80s|90s|70s|60s|00s|decades|retro)\b/],
  ['Community and public', /\b(community|public radio|campus|universit|college|student|school|local radio|rural)/],
];

const LANGS = [['English', /english|american|british|inglés|ingles/], ['Spanish', /spanish|espa[nñ]ol|castellano|catal[aà]n|spain/], ['German', /german|deutsch/], ['Portuguese', /portugu|brasil|brazil/], ['French', /french|fran[cç]ais/],
  ['Dutch', /dutch|nederlands|flemish/], ['Italian', /ital/], ['Arabic', /arab/]];

const genreOf = (tags) => {
  const t = ` ${tags.toLowerCase()} `;
  return GENRES.find(([, re]) => re.test(t))?.[0] || 'Other or not stated';
};
const languageOf = (text) => {
  const first = text.split(',')[0].trim().toLowerCase();
  if (!first) return 'Not stated';
  return LANGS.find(([, re]) => re.test(first))?.[0] || 'Other languages';
};
// names are typed by volunteers: control characters and runs of spaces are removed, the length is capped
const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function buildRadio(ids) {
  const dir = path.join(RAW, 'radiobrowser');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^stations-\d+\.json$/.test(f)).sort() : [];
  if (!files.length) throw new Error('radio: no stations in data/raw/radiobrowser (run `npm run fetch radiobrowser`)');
  const asked = path.join(dir, 'checked.json');
  if (!fs.existsSync(asked)) throw new Error('radio: the streams were not checked (run `node scripts/check-radio.mjs`)');
  const checked = readJSON(asked);
  const seen = new Set(), streams = new Set(), rows = [];
  for (const f of files) {
    for (const s of readJSON(path.join(dir, f))) {
      if (seen.has(s.stationuuid)) continue;
      seen.add(s.stationuuid);
      const lat = Number(s.geo_lat), lon = Number(s.geo_long);
      const name = clean(s.name, 70);
      const country = String(s.countrycode || '').toUpperCase();
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0) || s.lastcheckok !== 1 || !ids.includes(country)) continue;
      // the address that played when it was asked (null: no answer that day, so the one listed); a stream is kept only as
      // a plain https address, and a station without one, or that asks for a password, is left out
      const address = checked[s.url_resolved] ?? s.url_resolved;
      let url = null;
      try {
        const u = new URL(String(address || ''));
        if (u.protocol === 'https:' && !u.username && !u.password && String(address).length <= 300) url = String(address).slice('https://'.length);
      } catch { /* not an address */ }
      if (!url) continue;
      const key = url.toLowerCase();
      if (streams.has(key)) continue;
      streams.add(key);
      // the station's own website, kept as a plain web address (https without its prefix)
      let site = null;
      try {
        const u = new URL(String(s.homepage || ''));
        if (/^https?:$/.test(u.protocol) && !u.username && !u.password && String(s.homepage).length <= 120) site = u.protocol === 'https:' ? u.href.slice('https://'.length) : u.href;
      } catch { /* not an address */ }
      rows.push([Math.round(lon * 100) / 100, Math.round(lat * 100) / 100, name, country, genreOf(String(s.tags || '')), languageOf(String(s.language || '')), Math.max(0, Math.min(1e6, Number(s.votes) || 0)), url, s.hls ? 1 : 0, site]);
    }
  }
  if (rows.length < 15000) throw new Error(`radio: only ${rows.length} stations`);
  // the best voted are drawn last, so they lie on top
  return { cols: ['lon', 'lat', 'name', 'country', 'genre', 'lang', 'votes', 'url', 'hls', 'site'], rows: rows.sort((a, b) => a[6] - b[6] || a[2].localeCompare(b[2])) };
}
