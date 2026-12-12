// Local preferences (recently explored countries, quiz progress, choices). Stored only in this
// browser's localStorage; nothing is ever sent anywhere.
const KEY = 'worldshift:v1';
let state = { recent: [], quiz: { answered: 0, correct: 0, streak: 0, best: 0, byType: {} }, daily: {}, prefs: {} };
let available = true;

try {
  const raw = localStorage.getItem(KEY);
  if (raw) state = { ...state, ...JSON.parse(raw) };
} catch {
  available = false;
}

function save() {
  if (!available) return;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { available = false; }
}

export const store = {
  get recent() { return state.recent; },
  get quiz() { return state.quiz; },
  visit(id) {
    state.recent = [id, ...state.recent.filter((x) => x !== id)].slice(0, 12);
    save();
  },
  pref(k, v) {
    if (v === undefined) return state.prefs[k];
    state.prefs[k] = v; save();
    return v;
  },
  recordQuiz(type, correct) {
    const q = state.quiz;
    q.answered++;
    if (correct) { q.correct++; q.streak++; q.best = Math.max(q.best, q.streak); } else q.streak = 0;
    const t = (q.byType[type] ||= { answered: 0, correct: 0 });
    t.answered++; if (correct) t.correct++;
    save();
  },
  /** Daily quiz results by date: { 'YYYY-MM-DD': [true, false, …] } (the last 60 days are kept). */
  daily(date, results) {
    state.daily ||= {};
    if (results === undefined) return state.daily[date] || null;
    state.daily[date] = results;
    const keys = Object.keys(state.daily).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - 60))) { delete state.daily[k]; delete state.dailyTime?.[k]; }
    save();
    return results;
  },
  get dailyHistory() { return state.daily || {}; },
  /** Time spent on a daily round, in milliseconds. */
  dailyTime(date, ms) {
    state.dailyTime ||= {};
    if (ms === undefined) return state.dailyTime[date] ?? null;
    state.dailyTime[date] = Math.round(ms); save();
    return ms;
  },
  resetQuiz() { state.quiz = { answered: 0, correct: 0, streak: 0, best: 0, byType: {} }; save(); },
  get persistent() { return available; },
};
