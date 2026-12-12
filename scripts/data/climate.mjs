// Climate at each capital from daily ERA5 data (Open-Meteo historical API, 2021–2024, CC BY 4.0):
// monthly mean temperature and rainfall, plus the Köppen–Geiger climate type computed from them
// (rules of Peel, Finlayson & McMahon, 2007). ERA5 sunshine and rainy-day counts are not used:
// checked against station normals they run far too high (e.g. London ~2,800 h of sun a year
// against ~1,500 h measured; Singapore ~300 rainy days against ~170).
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, log } from '../lib/util.mjs';

export const KOPPEN = {
  Af: 'Tropical rainforest', Am: 'Tropical monsoon', Aw: 'Tropical savanna', As: 'Tropical savanna (dry summer)',
  BWh: 'Hot desert', BWk: 'Cold desert', BSh: 'Hot semi-arid', BSk: 'Cold semi-arid',
  Csa: 'Mediterranean, hot summer', Csb: 'Mediterranean, warm summer', Csc: 'Mediterranean, cool summer',
  Cwa: 'Humid subtropical, dry winter', Cwb: 'Subtropical highland', Cwc: 'Subpolar highland',
  Cfa: 'Humid subtropical', Cfb: 'Oceanic', Cfc: 'Subpolar oceanic',
  Dsa: 'Continental, hot dry summer', Dsb: 'Continental, warm dry summer', Dsc: 'Subarctic, dry summer', Dsd: 'Subarctic, very cold dry summer',
  Dwa: 'Continental, hot summer, dry winter', Dwb: 'Continental, warm summer, dry winter', Dwc: 'Subarctic, dry winter', Dwd: 'Subarctic, very cold dry winter',
  Dfa: 'Humid continental, hot summer', Dfb: 'Humid continental, warm summer', Dfc: 'Subarctic', Dfd: 'Subarctic, very cold winter',
  ET: 'Tundra', EF: 'Ice cap',
};

/** Köppen–Geiger type from 12 monthly mean temperatures (°C) and precipitation totals (mm). */
export function koppen(T, P, lat) {
  const MAT = T.reduce((a, b) => a + b, 0) / 12;
  const MAP = P.reduce((a, b) => a + b, 0);
  const Thot = Math.max(...T), Tcold = Math.min(...T);
  const Tmon10 = T.filter((t) => t > 10).length;
  const summer = lat >= 0 ? [3, 4, 5, 6, 7, 8] : [9, 10, 11, 0, 1, 2];
  const winter = [...Array(12).keys()].filter((m) => !summer.includes(m));
  const Ps = summer.map((m) => P[m]), Pw = winter.map((m) => P[m]);
  const Psdry = Math.min(...Ps), Pswet = Math.max(...Ps), Pwdry = Math.min(...Pw), Pwwet = Math.max(...Pw);
  const Pdry = Math.min(...P);
  const sumS = Ps.reduce((a, b) => a + b, 0), sumW = Pw.reduce((a, b) => a + b, 0);
  const Pth = sumW >= 0.7 * MAP ? 2 * MAT : sumS >= 0.7 * MAP ? 2 * MAT + 28 : 2 * MAT + 14;
  if (Thot < 10) return Thot > 0 ? 'ET' : 'EF';
  if (MAP < 10 * Pth) return (MAP < 5 * Pth ? 'BW' : 'BS') + (MAT >= 18 ? 'h' : 'k');
  if (Tcold >= 18) return Pdry >= 60 ? 'Af' : Pdry >= 100 - MAP / 25 ? 'Am' : 'Aw';
  // dry-summer and dry-winter tests can both pass; the wetter half of the year decides
  const isS = Psdry < 40 && Psdry < Pwwet / 3, isW = Pwdry < Pswet / 10;
  const second = isS && isW ? (sumS > sumW ? 'w' : 's') : isS ? 's' : isW ? 'w' : 'f';
  const third = Thot >= 22 ? 'a' : Tmon10 >= 4 ? 'b' : Tcold < -38 ? 'd' : 'c';
  return (Tcold > 0 ? 'C' : 'D') + second + (Tcold > 0 && third === 'd' ? 'c' : third);
}

const r1 = (v) => Math.round(v * 10) / 10;

export function buildClimate(ids, standards) {
  const dir = path.join(RAW, 'openmeteo');
  const out = {};
  const numeric = [];
  if (!fs.existsSync(dir)) return { climate: out, numeric };
  for (const id of ids) {
    const f = path.join(dir, `${id}.json`);
    const cap = standards[id]?.capitals?.[0];
    if (!fs.existsSync(f) || cap?.lat == null) continue;
    const d = readJSON(f).daily;
    if (!d?.time?.length) continue;
    const acc = Array.from({ length: 12 }, () => ({ t: 0, nt: 0, p: 0 }));
    const years = new Set();
    d.time.forEach((day, i) => {
      const m = Number(day.slice(5, 7)) - 1;
      years.add(day.slice(0, 4));
      const a = acc[m];
      if (d.temperature_2m_mean[i] != null) { a.t += d.temperature_2m_mean[i]; a.nt++; }
      if (d.precipitation_sum[i] != null) a.p += d.precipitation_sum[i];
    });
    const ny = years.size;
    if (ny < 3 || acc.some((a) => !a.nt)) continue;
    const months = acc.map((a) => [r1(a.t / a.nt), Math.round(a.p / ny)]);
    const T = months.map((m) => m[0]), P = months.map((m) => m[1]);
    const k = koppen(T, P, cap.lat);
    const rainYear = P.reduce((a, b) => a + b, 0);
    out[id] = { city: cap.name, k, months, period: `${Math.min(...years)}–${Math.max(...years)}` };
    numeric.push(['cap_rain', id, 2024, rainYear]);
  }
  log(`climate: ${Object.keys(out).length} capitals with ERA5 monthly normals`);
  return { climate: out, numeric };
}
