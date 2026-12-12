// Typefaces (SIL Open Font License 1.1), self-hosted, Latin and Latin Extended subsets:
//   IBM Plex Sans 400–700 for text, UI, tables and numbers;
//   Source Serif 4 (variable weight) for page titles only.
// Served as separate, cached files.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './util.mjs';

const DIR = path.join(ROOT, 'node_modules', '@fontsource', 'ibm-plex-sans', 'files');
const SERIF_DIR = path.join(ROOT, 'node_modules', '@fontsource-variable', 'source-serif-4', 'files');
const RANGES = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
};
const WEIGHTS = [400, 500, 600, 700];
export const FONT_FILES = [
  ...Object.keys(RANGES).flatMap((sub) => WEIGHTS.map((w) => ({ family: 'IBM Plex Sans', dir: DIR, sub, w: String(w), file: `ibm-plex-sans-${sub}-${w}-normal.woff2` }))),
  ...Object.keys(RANGES).map((sub) => ({ family: 'Source Serif 4', dir: SERIF_DIR, sub, w: '200 900', file: `source-serif-4-${sub}-wght-normal.woff2` })),
];
export const fontsAvailable = () => FONT_FILES.every((f) => fs.existsSync(path.join(f.dir, f.file)));

/** @font-face rules. `url(f)` returns the URL for one file name. */
export function fontFaceCSS(url) {
  if (!fontsAvailable()) return '';
  return FONT_FILES.map(({ family, sub, w, file }) => `@font-face{font-family:"${family}";font-style:normal;font-weight:${w};font-display:swap;src:url(${url(file)}) format("woff2");unicode-range:${RANGES[sub]}}`).join('');
}

/** Copies the font files (and their licences) to `dir` and returns their names. */
export function copyFonts(dir) {
  if (!fontsAvailable()) return [];
  fs.mkdirSync(dir, { recursive: true });
  for (const f of FONT_FILES) fs.copyFileSync(path.join(f.dir, f.file), path.join(dir, f.file));
  fs.copyFileSync(path.join(DIR, '..', 'LICENSE'), path.join(dir, 'OFL.txt'));
  fs.copyFileSync(path.join(SERIF_DIR, '..', 'LICENSE'), path.join(dir, 'OFL-source-serif-4.txt'));
  return FONT_FILES.map((f) => f.file);
}
