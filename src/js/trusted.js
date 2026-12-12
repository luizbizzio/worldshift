import { tr } from './i18n.js';
// Trusted Types: the Content Security Policy asks the browser to pass every string written into
// the page as HTML (innerHTML and the like) or loaded as a script through this policy first.
// The app builds its own markup (SVG maps, icons, tables) and escapes the text it takes from data
// and live sources; this policy is a second line of defence that refuses markup able to run code.
// Browsers without Trusted Types ignore it.

const BAD_HTML = [
  /<\s*(script|iframe|object|embed|frame|frameset|base|meta|link|form)\b/i, // elements that run or load code
  /<[^>]*\son[a-z]+\s*=/i, // event handler attributes (onclick=, onerror=…)
  /(href|src|xlink:href|action|formaction)\s*=\s*["']?\s*(javascript|vbscript|data:text\/html)/i, // script URLs
];
// scripts may come from this site, and from the Cloudflare Web Analytics beacon when it is on
const SCRIPT_ORIGINS = [location.origin, 'https://static.cloudflareinsights.com'];

if (window.trustedTypes?.createPolicy) {
  try {
    window.trustedTypes.createPolicy('default', {
      createHTML(s) {
        for (const re of BAD_HTML) if (re.test(s)) throw new TypeError(tr('Markup refused by the Trusted Types policy'));
        return s;
      },
      createScript() { throw new TypeError(tr('Scripts from strings are not allowed')); },
      createScriptURL(s) {
        const u = new URL(s, location.href);
        if (!SCRIPT_ORIGINS.includes(u.origin)) throw new TypeError(tr('Script from {origin} refused', { origin: u.origin }));
        return u.href;
      },
    });
  } catch { /* a policy of that name already exists */ }
}
