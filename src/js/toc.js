// The "On this page" list of the long pages: marks the section being read. The section chosen in
// the list stays marked until the reader scrolls on; near the end of the page, where the last
// sections can no longer reach the top, the reading line moves down so each one still gets its turn.

/**
 * tocSpy(links, sections, chosen) → stop(). `links` carry data-sec, `sections` have ids "sec-<id>",
 * `chosen` is the section asked for in the address, if any.
 */
export function tocSpy(links, sections, chosen) {
  let held = chosen || null; // the section the reader picked, until they scroll by hand
  const mark = (id) => links.forEach((a) => {
    const on = a.dataset.sec === id;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
  });
  // a handful of sections: read straight from each scroll event
  function read() {
    if (held) { mark(held); return; }
    const height = window.innerHeight, base = height * 0.25;
    const left = document.documentElement.scrollHeight - height - window.scrollY, zone = height * 0.75;
    const line = left < zone ? base + (height - base) * (1 - Math.max(0, left) / zone) : base;
    let at = sections[0];
    for (const s of sections) if (s.getBoundingClientRect().top <= line) at = s;
    mark(at.id.replace('sec-', ''));
  }
  const free = () => { held = null; };
  const BY_HAND = ['wheel', 'touchstart', 'keydown', 'mousedown'];
  window.addEventListener('scroll', read, { passive: true });
  window.addEventListener('resize', read);
  for (const type of BY_HAND) window.addEventListener(type, free, { passive: true, capture: true });
  for (const a of links) {
    a.addEventListener('click', () => {
      held = a.dataset.sec;
      mark(held);
      // the same section again does not change the address, so it is scrolled to here
      setTimeout(() => document.getElementById(`sec-${a.dataset.sec}`)?.scrollIntoView({ block: 'start' }), 0);
    });
  }
  read();
  return () => {
    window.removeEventListener('scroll', read);
    window.removeEventListener('resize', read);
    for (const type of BY_HAND) window.removeEventListener(type, free, { capture: true });
  };
}
