// Travel-guide excerpts from English Wikivoyage (CC BY-SA 4.0).
// For each country article we keep short excerpts of the sections a newcomer needs:
// the introduction, "Respect" (etiquette, communication, punctuality…), tipping, climate,
// opening hours and languages. Excerpts are cut at paragraph or sentence boundaries and
// always link back to the exact revision they come from.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, log } from '../lib/util.mjs';

const LIMITS = { intro: 520, respect: 2600, tipping: 650, climate: 650, hours: 600, talk: 520, eat: 700, drink: 450, safety: 700, health: 550, connect: 500, around: 600 };

/** Splits plain-text extract into a flat list of { level, title, text }. */
function sections(text) {
  const out = [{ level: 1, title: '_intro', text: '' }];
  for (const line of text.split('\n')) {
    const m = /^(={2,5})\s*(.+?)\s*\1\s*$/.exec(line);
    if (m) out.push({ level: m[1].length, title: m[2], text: '' });
    else out[out.length - 1].text += line + '\n';
  }
  return out;
}

/** Section text including its subsections: [{ title, text }] */
function block(secs, titleRe) {
  const i = secs.findIndex((s) => titleRe.test(s.title));
  if (i < 0) return null;
  const parts = [{ title: null, text: secs[i].text }];
  for (let j = i + 1; j < secs.length && secs[j].level > secs[i].level; j++) parts.push({ title: secs[j].title, text: secs[j].text });
  return parts;
}

function clean(t) {
  return t
    .split('\n')
    // no dashes in displayed text: numeric ranges become "10-15", other dashes a comma
    .map((l) => l.replace(/(\d)\s*[–—]\s*(\d)/g, '$1-$2').replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim())
    .filter((l) => l && !/^(See also|Main article|Further information)\b/i.test(l))
    .join('\n');
}

/** Keeps whole paragraphs (then whole sentences) until the limit. */
function trim(text, limit) {
  const paras = clean(text).split('\n');
  let out = '';
  let cut = false;
  for (const p of paras) {
    if ((out + p).length <= limit) { out += (out ? '\n' : '') + p; continue; }
    const room = limit - out.length;
    if (room > 120) {
      const sentences = p.match(/[^.!?]+[.!?]+(\s|$)/g) || [];
      let s = '';
      for (const x of sentences) { if ((s + x).length > room) break; s += x; }
      if (s.trim()) out += (out ? '\n' : '') + s.trim();
    }
    cut = true;
    break;
  }
  return { text: out, cut };
}

function trimParts(parts, limit) {
  const res = [];
  let used = 0;
  let cut = false;
  for (const p of parts) {
    const room = limit - used;
    if (room < 160) { if (clean(p.text)) cut = true; continue; }
    const t = trim(p.text, room);
    if (t.text) { res.push({ title: p.title, text: t.text }); used += t.text.length + (p.title ? p.title.length : 0); }
    if (t.cut) cut = true;
  }
  return res.length ? { parts: res, cut } : null;
}

export function buildGuides(ids) {
  const dir = path.join(RAW, 'wikivoyage');
  const guides = {};
  if (!fs.existsSync(dir)) { log('guides: no Wikivoyage downloads (run npm run fetch wikivoyage)'); return guides; }
  for (const id of ids) {
    const f = path.join(dir, `${id}.json`);
    if (!fs.existsSync(f)) continue;
    const page = Object.values(readJSON(f).query?.pages || {})[0];
    if (!page?.extract || page.missing !== undefined) continue;
    const secs = sections(page.extract);
    const g = {
      title: page.title,
      url: page.fullurl || `https://en.wikivoyage.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
      revid: page.revisions?.[0]?.revid ?? null,
      date: page.revisions?.[0]?.timestamp?.slice(0, 10) ?? null,
    };
    const intro = trim(secs[0].text, LIMITS.intro);
    if (intro.text) g.intro = intro.text;
    const respect = block(secs, /^Respect$/i);
    if (respect) g.respect = trimParts(respect, LIMITS.respect);
    const tip = block(secs, /^Tipping$/i);
    if (tip) g.tipping = trimParts(tip, LIMITS.tipping);
    const climate = block(secs, /^Climate$/i);
    if (climate) g.climate = trimParts(climate, LIMITS.climate);
    const hours = block(secs, /(working|opening|business) hours/i);
    if (hours) g.hours = trimParts(hours, LIMITS.hours);
    const talk = block(secs, /^Talk$/i);
    if (talk) g.talk = trimParts(talk.slice(0, 1), LIMITS.talk);
    const lead = (re, key) => { const b = block(secs, re); if (b) g[key] = trimParts(b.slice(0, 2), LIMITS[key]); };
    lead(/^Eat$/i, 'eat');
    lead(/^Drink$/i, 'drink');
    lead(/^Stay safe$/i, 'safety');
    lead(/^Stay healthy$/i, 'health');
    lead(/^Connect$/i, 'connect');
    lead(/^Get around$/i, 'around');
    for (const k of Object.keys(g)) if (g[k] == null) delete g[k];
    if (g.intro || g.respect) guides[id] = g;
  }
  const n = Object.keys(guides).length;
  log(`guides: ${n} Wikivoyage articles, ${Object.values(guides).filter((g) => g.respect).length} with a Respect section, ${Object.values(guides).filter((g) => g.tipping).length} with tipping`);
  return guides;
}
