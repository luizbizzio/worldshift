// Asks ahead for the other pictures of a map's time line (its other months and years), a few at a
// time and quietly, so that moving the line does not wait. Nothing is held in memory here: the
// pictures stay in the browser's cache. A visitor who asks the browser to save data is left alone.

/** Calls `fn` after `wait` ms, unless the visitor saves data or has a slow line. Returns the canceller. */
export function whenIdle(wait, fn) {
  const line = navigator.connection;
  if (line?.saveData || /(^|-)2g$/.test(line?.effectiveType || '')) return () => {};
  const timer = setTimeout(fn, wait);
  return () => clearTimeout(timer);
}

/** preload(addresses, wait) → stop(). The addresses are asked for in the order given. */
export function preload(urls, wait = 500) {
  const queue = [...urls];
  const next = () => {
    const url = queue.shift();
    if (!url) return;
    const img = new Image();
    img.fetchPriority = 'low';
    img.onload = img.onerror = next;
    img.src = url;
  };
  // after the picture on screen, three at a time
  const cancel = whenIdle(wait, () => { next(); next(); next(); });
  return () => { cancel(); queue.length = 0; };
}
