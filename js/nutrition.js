// Food log: entries, daily totals, goals, streaks, XP/levels and badges.
// Everything gamified is computed from the log itself, so editing or deleting food keeps it honest.
import { state, addDays, ymd } from './store.js';
import { FOODS } from './foods.js';

export function food() {
  state.food ||= {};
  const f = state.food;
  f.days ||= {}; f.custom ||= []; f.favorites ||= []; f.recent ||= [];
  return f;
}
export const dayLog = (date) => food().days[date] || [];
export const allFoods = () => [...food().custom, ...FOODS];
export const findFood = (id) => allFoods().find((x) => x.id === id);
/** The targets that applied on a date, so changing them never re-grades days already logged. */
export function targets(date = ymd()) {
  const log = state.settings.targetLog;
  if (!log?.length || date >= log.at(-1).from) return state.settings.nutrition;
  let cur = log[0]; for (const t of log) if (t.from <= date) cur = t;
  return cur;
}
/** Change the targets from `date` on (default: today). */
export function setTargets({ cal, p, c, f }, date = ymd()) {
  const st = state.settings, next = { cal, p, c, f };
  const log = st.targetLog?.length ? st.targetLog : [{ from: '0000-00-00', ...st.nutrition }];
  st.targetLog = [...log.filter((t) => t.from < date), { from: date, ...next }];
  st.nutrition = next; st.calSince = date;
}
const uid = () => Math.random().toString(36).slice(2, 10);
const r1 = (n) => Math.round(n * 10) / 10;

export function entryTotals(e) {
  return { cal: e.cal * e.qty, p: e.p * e.qty, c: e.c * e.qty, f: e.f * e.qty };
}
export function totals(date, meal) {
  const t = { cal: 0, p: 0, c: 0, f: 0 };
  for (const e of dayLog(date)) {
    if (meal && e.meal !== meal) continue;
    const x = entryTotals(e); t.cal += x.cal; t.p += x.p; t.c += x.c; t.f += x.f;
  }
  return t;
}

export function addEntry(date, fd, qty, meal) {
  const f = food();
  const e = { id: uid(), foodId: fd.id || null, name: fd.name, serving: fd.serving || '', qty, cal: +fd.cal || 0, p: +fd.p || 0, c: +fd.c || 0, f: +fd.f || 0, meal, ts: Date.now() };
  (f.days[date] ||= []).push(e);
  if (fd.id) f.recent = [fd.id, ...f.recent.filter((x) => x !== fd.id)].slice(0, 30);
  return e;
}
export function removeEntry(date, id) {
  const f = food(); f.days[date] = dayLog(date).filter((e) => e.id !== id);
  if (!f.days[date].length) delete f.days[date];
}
export function saveCustomFood(fd) {
  const f = food();
  const item = { id: fd.id || `my-${uid()}`, name: fd.name, serving: fd.serving || '1 serving', cal: r1(+fd.cal || 0), p: r1(+fd.p || 0), c: r1(+fd.c || 0), f: r1(+fd.f || 0), cat: 'My foods' };
  if (fd.source) item.source = fd.source;
  if (fd.code) item.code = String(fd.code);
  f.custom = [item, ...f.custom.filter((x) => x.id !== item.id)];
  return item;
}
/** A food you already saved with this barcode (keeps any fixes you made). */
export function findByCode(variants) {
  return food().custom.find((x) => x.code && variants.includes(String(x.code))) || null;
}
export function toggleFavorite(id) {
  const f = food();
  f.favorites = f.favorites.includes(id) ? f.favorites.filter((x) => x !== id) : [id, ...f.favorites];
  return f.favorites.includes(id);
}
export function copyMeal(fromDate, toDate, meal) {
  const items = dayLog(fromDate).filter((e) => e.meal === meal);
  for (const e of items) (food().days[toDate] ||= []).push({ ...e, id: uid(), ts: Date.now() });
  return items.length;
}

// ---------- saved meals
export const savedMeals = () => (food().meals ||= []);
const mealItem = ({ foodId, name, serving, qty, cal, p, c, f }) => ({ foodId, name, serving, qty, cal, p, c, f });
export const mealCals = (m) => m.items.reduce((t, e) => t + e.cal * e.qty, 0);
export const mealProtein = (m) => m.items.reduce((t, e) => t + e.p * e.qty, 0);
/** Save a list of logged entries as a one-tap meal. The same name replaces the older one. */
export function saveMeal(name, slot, entries) {
  const f = food(), same = savedMeals().find((m) => m.name.toLowerCase() === name.toLowerCase());
  const meal = { id: same?.id || `meal-${uid()}`, name, slot, items: entries.map(mealItem) };
  f.meals = [meal, ...f.meals.filter((m) => m !== same)];
  return meal;
}
/** Log every item of a saved meal; returns the new entry ids (for undo). */
export function logMeal(date, id, slot) {
  const m = savedMeals().find((x) => x.id === id); if (!m) return [];
  return m.items.map((it) => { const e = { ...it, id: uid(), meal: slot, ts: Date.now() }; (food().days[date] ||= []).push(e); return e.id; });
}
export function removeMeal(id) { food().meals = savedMeals().filter((m) => m.id !== id); }
const sig = (list) => list.map((e) => `${e.name}|${e.qty}|${e.cal}`).sort().join('\n');
export const isSavedMeal = (entries) => savedMeals().some((m) => sig(m.items) === sig(entries));

// ---------- goals
// Bulking: calories count as hit between 95% and 115% of target; protein at ~100%; "dialed" = all 3 macros within ±10%.
export function status(date) {
  const t = totals(date), g = targets(date), n = dayLog(date).length;
  const calHit = n > 0 && t.cal >= g.cal * 0.95 && t.cal <= g.cal * 1.15;
  const pHit = n > 0 && t.p >= g.p * 0.98;
  const dialed = n > 0 && [['p', g.p], ['c', g.c], ['f', g.f]].every(([k, v]) => v > 0 && Math.abs(t[k] - v) / v <= 0.1);
  return { t, n, calHit, pHit, dialed };
}

/** Consecutive days a goal was hit, ending today (or yesterday, if today isn't hit yet). */
export function streak(key, date = ymd()) {
  let d = status(date)[key] ? date : addDays(date, -1), n = 0;
  while (status(d)[key]) { n++; d = addDays(d, -1); }
  return { n, alive: n > 0, today: status(date)[key] };
}

// ---------- XP & levels
export const XP = { log: 5, logCap: 30, cal: 50, p: 50, dialed: 30, streakPerDay: 5, streakCap: 50 };
const TITLES = ['Rookie', 'Grinder', 'Builder', 'Beast', 'Titan', 'Juggernaut', 'Colossus', 'Legend', 'Mythic', 'Olympian'];
const need = (lvl) => 100 * (lvl - 1) * lvl / 2; // total XP needed to reach a level: 0, 100, 300, 600, 1000…

export function dayXP(date, calStreakBefore = 0) {
  const s = status(date);
  if (!s.n) return 0;
  let xp = Math.min(XP.logCap, s.n * XP.log);
  if (s.calHit) xp += XP.cal + Math.min(XP.streakCap, calStreakBefore * XP.streakPerDay);
  if (s.pHit) xp += XP.p;
  if (s.dialed) xp += XP.dialed;
  return xp;
}

export function progress() {
  const dates = Object.keys(food().days).filter((d) => dayLog(d).length).sort();
  let xp = 0, run = 0, prev = null, bestCal = 0, bestP = 0, runP = 0, dialedDays = 0, logs = 0;
  for (const d of dates) {
    const s = status(d);
    const consecutive = prev && addDays(prev, 1) === d;
    xp += dayXP(d, consecutive ? run : 0);
    run = s.calHit ? (consecutive ? run + 1 : 1) : 0;
    runP = s.pHit ? (consecutive ? runP + 1 : 1) : 0;
    bestCal = Math.max(bestCal, run); bestP = Math.max(bestP, runP);
    if (s.dialed) dialedDays++;
    logs += s.n; prev = d;
  }
  let level = 1; while (xp >= need(level + 1)) level++;
  const from = need(level), to = need(level + 1);
  return {
    xp, level, title: TITLES[Math.min(level - 1, TITLES.length - 1)], into: xp - from, span: to - from,
    bestCal, bestP, dialedDays, logs, days: dates.length,
  };
}

export const BADGES = [
  { id: 'first', icon: 'plate', name: 'First Bite', desc: 'Log your first food', test: (p) => p.logs >= 1 },
  { id: 'p3', icon: 'bolt', name: 'Protein Pro', desc: 'Hit protein 3 days in a row', test: (p) => p.bestP >= 3 },
  { id: 'cal7', icon: 'flame', name: 'Surplus Week', desc: 'Hit calories 7 days in a row', test: (p) => p.bestCal >= 7 },
  { id: 'dialed', icon: 'target', name: 'Dialed In', desc: 'All 3 macros within 10% in a day', test: (p) => p.dialedDays >= 1 },
  { id: 'p14', icon: 'trophy', name: 'Protein Machine', desc: 'Hit protein 14 days in a row', test: (p) => p.bestP >= 14 },
  { id: 'cal30', icon: 'peak', name: 'Bulk Mode', desc: 'Hit calories 30 days in a row', test: (p) => p.bestCal >= 30 },
  { id: 'logs100', icon: 'book', name: 'Logbook', desc: 'Log 100 foods', test: (p) => p.logs >= 100 },
  { id: 'lvl5', icon: 'crown', name: 'Titan', desc: 'Reach level 5', test: (p) => p.level >= 5 },
];
export const unlockedBadges = (p = progress()) => BADGES.filter((b) => b.test(p)).map((b) => b.id);
