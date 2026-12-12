// Site address, logo and <head> metadata shared by the app build and the static pages.
export const SITE = 'https://worldshift.org';

// Logo: a globe cut at the equator with its halves slid apart, the "shift" between two ways of
// living. The PNG app icons (scripts/python/icons.py) draw the same shapes.
export const LOGO_PATHS = '<path class="lg-a" d="M8.5 14.5a11 11 0 0 1 22 0z"/><path class="lg-b" d="M1.5 17.5h22a11 11 0 0 1-22 0z"/>';
export const LOGO = `<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">${LOGO_PATHS}</svg>`;
export const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0b1220"/><g transform="translate(3.2 3.2) scale(.8)"><path fill="#e9ecf0" d="M8.5 14.5a11 11 0 0 1 22 0z"/><path fill="#4d9bff" d="M1.5 17.5h22a11 11 0 0 1-22 0z"/></g></svg>';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ld = (j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`;

export const HOME_META = {
  title: 'WorldShift: how the world lives',
  description: 'Compare countries on money, health, work, nature and daily habits: country guides, maps, rankings and passports. Free and built on open data.',
  path: '/',
  type: 'website',
  jsonld: [{
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${SITE}/#website`, name: 'WorldShift', url: `${SITE}/`, inLanguage: 'en', description: 'How the world lives: countries compared with open data.' },
      { '@type': 'WebApplication', name: 'WorldShift', url: `${SITE}/`, applicationCategory: 'ReferenceApplication', operatingSystem: 'Any', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } },
    ],
  }],
};

/** <head> tags for one page: title, description, Open Graph, Twitter, JSON-LD. No canonical: src/js/router.js writes it. */
export function headTags({ title, description, path, type = 'article', jsonld = [], noindex = false }) {
  const url = SITE + path;
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<meta name="robots" content="${noindex ? 'noindex' : 'index, follow, max-image-preview:large'}">`,
    `<meta property="og:type" content="${type}">`,
    '<meta property="og:site_name" content="WorldShift">',
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${SITE}/og.png">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:locale" content="en_US">',
    '<meta name="twitter:card" content="summary_large_image">',
    ...jsonld.map(ld),
  ].join('\n');
}
