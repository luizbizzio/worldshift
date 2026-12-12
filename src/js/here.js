// Which country the visitor is in, as the host sees it. Cloudflare answers /cdn-cgi/trace on every
// site it serves, so this is a request to the site itself: no other service, no permission prompt,
// no location of the device. Only the country line is read, and nothing is stored or sent on.
// Anywhere else (a local copy, another host) the answer has no such line and the result is null.
let asked;

export function visitorCountry() {
  return (asked ||= fetch('/cdn-cgi/trace', { cache: 'no-store', credentials: 'omit' })
    .then((r) => (r.ok ? r.text() : ''))
    .then((text) => /^loc=([A-Z]{2})\r?$/m.exec(text)?.[1] || null)
    .catch(() => null));
}
