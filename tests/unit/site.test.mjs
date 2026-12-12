import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, PROCESSED, readJSON } from '../../scripts/lib/util.mjs';
import { slug } from '../../src/js/slug.js';
import { stripLanguage, prefixOf, LANGUAGES } from '../../src/js/i18n.js';
import { SITE } from '../../scripts/lib/site-meta.mjs';

/** The page without its scripts (found by reading, not by a pattern). */
function withoutScripts(html) {
  let out = '', i = 0;
  for (;;) {
    const a = html.indexOf('<script', i);
    const b = a < 0 ? -1 : html.indexOf('</script', a);
    const c = b < 0 ? -1 : html.indexOf('>', b);
    if (c < 0) break;
    out += html.slice(i, a);
    i = c + 1;
  }
  return out + html.slice(i);
}

test('static page slugs are unique, readable and URL-safe', () => {
  const entities = readJSON(path.join(PROCESSED, 'entities.json'));
  const slugs = entities.map((e) => slug(e.name));
  assert.equal(new Set(slugs).size, slugs.length);
  for (const s of slugs) assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(slug("Côte d'Ivoire"), 'cote-d-ivoire');
  assert.equal(slug('Bosnia & Herzegovina'), 'bosnia-and-herzegovina');
});

test('built site has a sitemap that matches the generated pages', { skip: !fs.existsSync(path.join(ROOT, 'dist', 'sitemap.xml')) }, () => {
  const xml = fs.readFileSync(path.join(ROOT, 'dist', 'sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length > 300);
  for (const u of locs) {
    assert.ok(u.startsWith(SITE + '/'));
    const rel = stripLanguage(u.slice(SITE.length));
    const file = path.join(ROOT, 'dist', rel === '/' ? 'index.html' : rel.slice(1) + '.html');
    assert.ok(fs.existsSync(file), rel);
  }
  const page = fs.readFileSync(path.join(ROOT, 'dist', 'countries', 'brazil.html'), 'utf8');
  // the canonical address is written by the app: in the HTML it would also be the one of /pt/countries/brazil
  assert.ok(!page.includes('rel="canonical"'));
  for (const [code] of LANGUAGES) {
    const path_ = code === 'en' ? '/countries/brazil' : `/${prefixOf(code)}/countries/brazil`;
    assert.ok(locs.includes(SITE + path_), `${code} is listed`);
  }
  assert.ok(locs.length <= 50000 && xml.length < 25 * 1024 * 1024, 'within the limits of a sitemap and of a Pages file');
  assert.match(page, /<script src="\/assets\/app\.[0-9a-f]+\.js" integrity="sha384-[A-Za-z0-9+/=]+" defer><\/script>/);
  assert.match(page, /<meta name="description" content="[^"]{60,}">/);
  assert.ok(!/[—]/.test(withoutScripts(page)), 'no em dashes');
  assert.match(fs.readFileSync(path.join(ROOT, 'dist', 'robots.txt'), 'utf8'), /Sitemap: https:\/\/worldshift\.org\/sitemap\.xml/);
});
