// Training and nutrition advice: stalled lifts, plate loading, warm-up ramps, PR flags, automatic calorie target.
// Pure logic, no screens.
import { state, addDays, ymd, parseYmd, ex, exerciseHistory, sortedSessions, workingSets, e1rm, sum } from './store.js';
import * as nut from './nutrition.js';

// ---------- stalled lifts
export const STALL_N = 3;
const repsAt = (entry, w) => sum(workingSets(entry).filter((x) => x.w === w), (x) => x.r);
/**
 * True when none of the last 3 sessions beat the ones just before them: no better estimated max, no heavier top set,
 * and no extra reps at the top weight. Lighter (deload) sessions reset the count.
 */
export function isStalled(exId, item, exceptSession, on = ymd()) {
  let h = exerciseHistory(exId).filter((x) => x.session.id !== exceptSession && x.top);
  h = h.slice(h.map((x) => !!x.entry.deload).lastIndexOf(true) + 1);
  if (h.length < STALL_N + 1 || h.at(-1).session.date < addDays(on, -28)) return false;
  const tail = h.slice(-STALL_N), before = h.slice(-STALL_N - 3, -STALL_N);
  const best1 = Math.max(...before.map((x) => x.best1rm)), bestW = Math.max(...before.map((x) => x.top.w));
  const bestReps = Math.max(...before.filter((x) => x.top.w === bestW).map((x) => repsAt(x.entry, bestW)));
  if (tail.some((x) => x.best1rm > best1 + 0.05 || x.top.w > bestW || (x.top.w === bestW && repsAt(x.entry, bestW) > bestReps))) return false;
  // every set already at the top of the range: the answer is more weight, not a lighter week
  const last = h.at(-1);
  return !(item?.repMax && workingSets(last.entry).filter((x) => x.w === last.top.w).every((x) => x.r >= item.repMax));
}
/** Stalled lifts in the current plan. */
export function stalledLifts() {
  const seen = new Set();
  return state.routine.flatMap((d) => d.items).filter((it) => ex(it.exId) && !seen.has(it.exId) && seen.add(it.exId) && isStalled(it.exId, it));
}

// ---------- plates & warm-ups
export const PLATES = [45, 35, 25, 10, 5, 2.5];
/** Bar weight for an exercise; null = not loaded with plates. */
export const barOf = (e) => (e.bar !== undefined ? e.bar : e.equipment === 'barbell' ? 45 : null);
/** Plates for each side, heaviest first. `off` is what can't be made with standard plates (total, both sides). */
export function platesFor(total, bar) {
  let side = (total - bar) / 2; const per = [];
  if (side < 0) return { per, off: 0, under: true };
  for (const p of PLATES) while (side >= p - 1e-9) { per.push(p); side -= p; }
  return { per, off: Math.round(side * 200) / 100, under: false };
}
/** Ramp-up sets for a working weight: [{ w, r }], lightest first. */
export function warmupRamp(w, e) {
  const bar = barOf(e); if (!(w > 0)) return [];
  const steps = e.type === 'compound' ? [[0.5, 8], [0.7, 5], [0.85, 3]] : [[0.5, 12], [0.75, 6]];
  const out = [];
  if (bar && w > bar * 1.2) out.push({ w: bar, r: 10 });
  for (const [k, r] of steps) {
    const x = Math.round(w * k / 5) * 5;
    if (x > (out.at(-1)?.w ?? 0) && x >= (bar || 0) && x < w) out.push({ w: x, r });
  }
  return out;
}

// ---------- PR flags
/** Recompute the PR marks of one exercise from its whole history (after a past workout was added or changed). */
export function recomputePRs(exId) {
  let best1 = 0, bestW = 0;
  for (const s of sortedSessions()) for (const en of s.entries) if (en.exId === exId) for (const x of en.sets) {
    if (!x.done) continue;
    if (x.warmup || !(x.w > 0)) { x.pr = false; continue; }
    const e1 = e1rm(x.w, x.r);
    x.pr = best1 > 0 && (x.w > bestW || e1 > best1 + 0.05);
    best1 = Math.max(best1, e1); bestW = Math.max(bestW, x.w);
  }
}

// ---------- automatic calorie target
const SPAN = 14, MIN_WEIGHINS = 8, MIN_FOOD = 10, CAL_PER_LB_WEEK = 500; // ~3,500 cal per lb
/** Weight trend in lb/week from a straight-line fit. */
export function trend(points) {
  const xs = points.map((p) => parseYmd(p.date) / 864e5), n = xs.length, mx = sum(xs, (x) => x) / n, my = sum(points, (p) => p.w) / n;
  const den = sum(xs, (x) => (x - mx) ** 2);
  return den ? sum(xs, (x, i) => (x - mx) * (points[i].w - my)) / den * 7 : 0;
}
/**
 * Look at the last 14 days of weigh-ins and food. Returns { kind, text, ... }:
 *   wait   – not enough data yet            ok     – gaining at the planned pace
 *   intake – off pace, but because the target wasn't being eaten     change – new target in `to`
 */
export function calorieCheck(on = ymd()) {
  const from = addDays(on, -(SPAN - 1)), since = state.settings.calSince, g = nut.targets(on), [lo, hi] = state.settings.gainTarget;
  const bw = state.bodyweight.filter((p) => p.date >= from && p.date <= on).sort((a, b) => (a.date < b.date ? -1 : 1));
  const days = Array.from({ length: SPAN - 1 }, (_, i) => nut.totals(addDays(from, i)).cal).filter((c) => c > 0); // today isn't finished
  if (since && addDays(since, SPAN) > on) return { kind: 'wait', text: `Target changed recently. Next check on ${addDays(since, SPAN)}.`, next: addDays(since, SPAN) };
  const spread = bw.length ? (parseYmd(bw.at(-1).date) - parseYmd(bw[0].date)) / 864e5 : 0;
  if (bw.length < MIN_WEIGHINS || spread < 9.5 || days.length < MIN_FOOD) return { kind: 'wait', weighins: bw.length, food: days.length,
    text: `Needs ${MIN_WEIGHINS} weigh-ins and ${MIN_FOOD} logged food days in the last 2 weeks. You have ${Math.min(bw.length, 99)} and ${days.length}.` };
  const rate = trend(bw), avg = Math.round(sum(days, (c) => c) / days.length), slow = rate < lo, fast = rate > hi + 0.25;
  const pace = `${rate >= 0 ? '+' : '−'}${Math.abs(rate).toFixed(1)} lb/week`;
  if (!slow && !fast) return { kind: 'ok', rate, avg, text: `On pace at ${pace}. No change needed.` };
  if (slow ? avg < g.cal * 0.95 : avg > g.cal * 1.05) return { kind: 'intake', rate, avg,
    text: `${pace}, but you averaged ${avg.toLocaleString('en-US')} cal a day against a ${g.cal.toLocaleString('en-US')} target. Hit the target first; then it can be adjusted.` };
  const step = Math.round(Math.max(-200, Math.min(200, ((lo + hi) / 2 - rate) * CAL_PER_LB_WEEK)) / 50) * 50;
  const cal = Math.max(1500, Math.min(6000, g.cal + step));
  if (cal === g.cal) return { kind: 'ok', rate, avg, text: `Close to pace at ${pace}. No change needed.` };
  // protein and fat stay put; carbs absorb the change
  return { kind: 'change', rate, avg, pace, from: g, to: { ...g, cal, c: Math.max(50, Math.round(g.c + (cal - g.cal) / 4)) } };
}
/** Run the check and apply any change. Returns the change (or null). */
export function autoAdjust(on = ymd()) {
  if (state.settings.autoCal === false) return null;
  const r = calorieCheck(on); if (r.kind !== 'change') return null;
  nut.setTargets(r.to, on);
  state.settings.calNote = { date: on, from: r.from, to: r.to, pace: r.pace };
  return state.settings.calNote;
}
