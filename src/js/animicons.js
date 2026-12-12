// The section icons with moving parts, for the top bar and the home page: a passport that opens,
// ranking bars that rise and fall, a line that climbs. The motion is in css/icons.css and plays
// while the link around the icon (class "ai-host") is hovered or focused.
import { icon } from './ui.js';

const PARTS = {
  shift: '<path class="p1" d="M4 8h13l-3.5-3.5"/><path class="p2" d="M20 16H7l3.5 3.5"/>',
  explore: '<circle cx="12" cy="12" r="9"/><path class="p1" d="m15.5 8.5-2 5-5 2 2-5z"/>',
  passports: '<rect x="5.5" y="3" width="13" height="18" rx="1.5"/><g class="p2"><circle cx="13" cy="9.5" r="2.6"/><path d="M10 15h6.5M10 17.8h4.5"/></g><g class="p1"><rect class="solid" x="5.5" y="3" width="13" height="18" rx="1.5"/><circle cx="12" cy="10.5" r="3"/><path d="M9 10.5h6M12 7.5c-1 1-1 5 0 6M12 7.5c1 1 1 5 0 6M9 17h6"/></g>',
  map: '<path class="p1" d="M9 4 3 6.5V20l6-2.5z"/><path d="m9 4 6 2.5V20l-6-2.5z"/><path class="p2" d="M15 6.5 21 4v13.5L15 20z"/><g class="p3"><path class="solid" d="M12 13c-2.2-2.4-3.3-4.1-3.3-5.8a3.3 3.3 0 0 1 6.6 0c0 1.7-1.1 3.4-3.3 5.8z"/><circle cx="12" cy="7.2" r="1"/></g>',
  compare: '<g class="p1"><rect x="3.5" y="5" width="7" height="14" rx="1.5"/><path class="p3" d="M7 16v-4"/></g><g class="p2"><rect x="13.5" y="5" width="7" height="14" rx="1.5"/><path class="p4" d="M17 16V8.5"/></g>',
  rankings: '<path class="p1" d="M4 20V10"/><path class="p2" d="M10 20V4"/><path class="p3" d="M16 20v-7"/><path d="M22 20H2"/>',
  timeline: '<path d="M3 21h18"/><path class="p1" pathLength="1" d="M3 17l5-6 4 3 4-7 5 5"/>',
  twin: '<circle class="p1" cx="9" cy="12" r="5.5"/><circle class="p2" cx="15" cy="12" r="5.5"/>',
  quiz: '<circle cx="12" cy="12" r="9"/><g class="p1"><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.6v.6"/><path class="p2" d="M12 17.2v.1"/></g>',
  sources: '<path d="M5 4.5h9.5L19 9v10.5H5zM14 4.5V9h5"/><path class="p2" pathLength="1" d="M8.5 13h7"/><path class="p3" pathLength="1" d="M8.5 16.5h7"/>',
  data: '<path class="p1" d="M12 4v11M7 10.5 12 15.5l5-5"/><path class="p2" d="M5 20h14"/>',
};

/** The moving icon of a section, or its still one if it has no moving parts. */
export function liveIcon(name) {
  if (!PARTS[name]) return icon(name);
  return `<svg class="ico ai ai-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PARTS[name]}</svg>`;
}
