// State, persistence (localStorage), and workout logic (double progression, PRs, volume).
import { EXERCISES, ROUTINE, HISTORY, DEFAULT_SETTINGS } from './data.js';

const KEY = 'ironlog.v1';
const clone = (o) => JSON.parse(JSON.stringify(o));

export function seedState() {
  const exercises = {};
  for (const e of EXERCISES) exercises[e.id] = { perSide: false, ...clone(e) };
  return {
    version: 1,
    exercises,
    routine: clone(ROUTINE),
    sessions: clone(HISTORY).map((x) => ({ ...x, startedAt: null, finishedAt: null })),
    bodyweight: [],
    settings: clone(DEFAULT_SETTINGS),
    appliedSeeds: HISTORY.map((h) => h.id),
  };
}

/** One-time fixes to logged data. Each runs once per device and is recorded in appliedPatches. */
const PATCHES = [
  // Dec 18 was trained on Friday: file it under Friday's Lower B instead of Lower A.
  { id: 'dec18-lowerA-to-lowerB', run: (s) => relabelSession(s, '2026-12-18', 'lowerA', 'lowerB') },
  // Dec 23: Seated Leg Curl takes over from the Romanian deadlift in Lower A. Only for the log this was asked for:
  // anyone else using the app keeps their plan.
  { id: 'dec23-lowerA-rdl-to-leg-curl', run: (s) => {
    const mine = s.sessions.some((x) => x.date === '2026-12-21' && x.dayId === 'upperA' && x.entries.some((e) => e.sets.some((y) => y.done)));
    const items = s.routine.find((d) => d.id === 'lowerA')?.items, it = items?.find((x) => x.exId === 'rdl');
    if (!mine || !it || items.some((x) => x.exId === 'seated-leg-curl')) return;
    Object.assign(it, { exId: 'seated-leg-curl', sets: 3, repMin: 10, repMax: 15 });
    for (const x of s.sessions) if (x.dayId === 'lowerA' && x.date >= '2026-12-23') {
      const did = (e) => e.sets.some((y) => y.done);
      x.entries = x.entries.filter((e) => e.exId !== 'rdl' || did(e));
      for (const e of x.entries) {
        if (e.exId === 'seated-leg-curl') { delete e.sub; delete e.plan; delete e.added; }
        else if (e.exId === 'rdl') { e.added = true; e.plan = { sets: 3, repMin: 8, repMax: 10 }; } // already did some: keep it as an extra
      }
    }
  } },
];
function applyPatches(s) {
  s.appliedPatches ||= [];
  for (const p of PATCHES) {
    if (s.appliedPatches.includes(p.id)) continue;
    try { p.run(s); } catch (e) { console.warn('patch failed', p.id, e); }
    s.appliedPatches.push(p.id);
  }
  return s;
}

/**
 * Move a session to another plan day (same date). Exercises in the new day's plan stay plan exercises;
 * the rest become "added today" with the sets/reps they had; the new day's other exercises are marked skipped.
 */
function relabelSession(s, date, fromId, toId) {
  const src = s.sessions.find((x) => x.date === date && x.dayId === fromId && x.entries.some((e) => e.sets.some((y) => y.done)));
  const fromDay = s.routine.find((d) => d.id === fromId), toDay = s.routine.find((d) => d.id === toId);
  if (!src || !toDay) return;
  const range = (exId) => {
    const it = fromDay?.items.find((x) => x.exId === exId) || s.routine.flatMap((d) => d.items).find((x) => x.exId === exId);
    const r = s.exercises[exId]?.range;
    return it ? { sets: it.sets, repMin: it.repMin, repMax: it.repMax } : r ? { sets: 3, repMin: r[0], repMax: r[1] } : { sets: 3, repMin: 8, repMax: 12 };
  };
  const entries = src.entries.filter((e) => e.sets.some((y) => y.done)).map((e) => {
    const out = { ...e }; delete out.sub; delete out.added; delete out.plan;
    if (!toDay.items.some((it) => it.exId === e.exId)) { out.added = true; out.plan = e.plan || range(e.exId); }
    return out;
  });
  let dst = s.sessions.find((x) => x.date === date && x.dayId === toId);
  if (dst && dst.entries.some((e) => e.sets.some((y) => y.done))) {
    for (const e of entries) if (!dst.entries.some((x) => x.exId === e.exId && x.sets.some((y) => y.done))) {
      dst.entries = dst.entries.filter((x) => x.exId !== e.exId); dst.entries.push(e);
    }
  } else {
    s.sessions = s.sessions.filter((x) => x !== dst);
    dst = { ...src, id: src.id === 'seed-2026-12-18' ? src.id : `${date}-${toId}-moved`, dayId: toId, entries };
    s.sessions.push(dst);
  }
  dst.skipped = toDay.items.map((it) => it.exId).filter((id) => !dst.entries.some((e) => e.exId === id));
  s.sessions = s.sessions.filter((x) => x !== src || x === dst);
}

export let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch (e) { console.warn('load failed', e); }
  const s = applyPatches(seedState());
  localStorage.setItem(KEY, JSON.stringify(s));
  return s;
}

function migrate(s) {
  s.settings = { ...clone(DEFAULT_SETTINGS), ...(s.settings || {}) };
  s.bodyweight ||= []; s.sessions ||= []; s.routine ||= clone(ROUTINE); s.exercises ||= {};
  // New library exercises shipped in later versions
  for (const e of EXERCISES) if (!s.exercises[e.id]) s.exercises[e.id] = { perSide: false, ...clone(e) };
  // Seed sessions shipped in later versions (each applied once; deleting it later won't bring it back)
  s.appliedSeeds ||= ['seed-2026-12-17'];
  for (const h of HISTORY) {
    if (s.appliedSeeds.includes(h.id)) continue;
    s.appliedSeeds.push(h.id);
    if (s.sessions.some((x) => x.id === h.id)) continue;
    const same = s.sessions.find((x) => x.date === h.date && x.dayId === h.dayId);
    if (same && same.entries.some((e) => e.sets.some((x) => x.done))) {
      // already logged something that day: only add exercises that aren't there yet
      for (const e of h.entries) {
        const cur = same.entries.find((x) => x.exId === e.exId);
        if (!cur) same.entries.push(clone(e));
        else if (!cur.sets.some((x) => x.done)) Object.assign(cur, clone(e));
      }
    } else {
      if (same) s.sessions = s.sessions.filter((x) => x !== same);
      s.sessions.push({ ...clone(h), startedAt: null, finishedAt: null });
    }
  }
  return applyPatches(s);
}

// Derived lists are read many times per screen; keep them until the next change (save) or the end of the current task.
let memo = {};
function memoized(key, make) {
  if (memo.sessions !== state.sessions || memo.bodyweight !== state.bodyweight) memo = { sessions: state.sessions, bodyweight: state.bodyweight };
  if (!(key in memo)) { if (!memo.queued) { memo.queued = true; queueMicrotask(clearMemo); } memo[key] = make(); }
  return memo[key];
}
function clearMemo() { memo = {}; }

let onFail = () => {}, failed = false;
/** Run fn once when the phone refuses to store data (storage full), so it is never lost silently. */
export const onSaveFailed = (fn) => { onFail = fn; };
let saveTimer = null, lastWritten = null;
const savedListeners = [];
/** Run fn after any save that actually changed the data (used by cloud sync). */
export const onSaved = (fn) => savedListeners.push(fn);
export function save(now = false) {
  clearTimeout(saveTimer); clearMemo();
  const write = () => {
    try {
      const { meta, ...data } = state; const body = JSON.stringify(data);
      if (body === lastWritten) return;
      const first = lastWritten === null;
      if (!first) state.meta = { ...(meta || {}), updatedAt: Date.now() };
      localStorage.setItem(KEY, JSON.stringify(state)); lastWritten = body; failed = false;
      if (!first) savedListeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
    } catch (e) { console.error(e); if (!failed) { failed = true; onFail(e); } }
  };
  if (now) write(); else saveTimer = setTimeout(write, 150);
}
window.addEventListener('pagehide', () => save(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) save(true); });

export function replaceState(next) { state = migrate(next); save(true); }
export function resetState() { state = seedState(); save(true); }

// ---------- dates (local time, YYYY-MM-DD)
export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const SHORT = { month: 'short', day: 'numeric' }, fmts = new Map();
/** Building a date formatter is slow (toLocaleDateString does it every call), so reuse one per format. */
export const fmtDate = (s, opts = SHORT) => {
  const k = JSON.stringify(opts); let f = fmts.get(k);
  if (!f) fmts.set(k, f = new Intl.DateTimeFormat('en-US', opts));
  return f.format(parseYmd(s));
};
const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const fmtInt = (n) => intFmt.format(Math.round(n));
export const weekStart = (s) => { const d = parseYmd(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return ymd(d); };

// ---------- numbers
export const sum = (list, f) => list.reduce((t, x, i) => t + f(x, i), 0);
export const fmtW = (w) => (w == null || w === '' ? '–' : (Math.round(w * 100) / 100).toString());
export const e1rm = (w, r) => (!w || !r ? 0 : r === 1 ? w : w * (1 + r / 30)); // Epley

// ---------- lookups
export const ex = (id) => state.exercises[id];
export const day = (id) => state.routine.find((d) => d.id === id);
export const doneSets = (entry) => (entry?.sets || []).filter((x) => x.done);
export const workingSets = (entry) => doneSets(entry).filter((x) => !x.warmup);
export const sessionHasWork = (s) => s.entries.some((e) => doneSets(e).length);

/** Logged sessions, oldest first. Shared list: copy it before sorting or reversing. */
export function sortedSessions() {
  return memoized('sorted', () => state.sessions.filter(sessionHasWork).sort((a, b) => (a.date === b.date ? (a.startedAt || 0) - (b.startedAt || 0) : a.date < b.date ? -1 : 1)));
}
/** Pounds moved in working sets; per-arm / per-leg exercises count both sides. */
export const entryVolume = (e) => workingSets(e).reduce((a, x) => a + (x.w || 0) * (x.r || 0), 0) * (ex(e.exId)?.perSide ? 2 : 1);
export const sessionVolume = (s) => s.entries.reduce((a, e) => a + entryVolume(e), 0);

/**
 * Most recent previous entry for an exercise, excluding a given session. Lighter (deload) sessions are skipped, so the
 * next normal session picks up where you left off. `before` limits it to earlier dates.
 */
export function lastEntry(exId, excludeSessionId, before = null) {
  const list = sortedSessions();
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].id === excludeSessionId || (before && list[i].date >= before)) continue;
    const e = list[i].entries.find((x) => x.exId === exId && !x.deload && doneSets(x).length);
    if (e) return { session: list[i], entry: e };
  }
  return null;
}

/** All (session, entry) pairs for an exercise in date order. */
export function exerciseHistory(exId) {
  const out = [];
  for (const s of sortedSessions()) {
    const e = s.entries.find((x) => x.exId === exId && doneSets(x).length);
    if (e) {
      const work = workingSets(e);
      const top = work.reduce((b, x) => (!b || x.w > b.w || (x.w === b.w && x.r > b.r) ? x : b), null);
      const best1rm = Math.max(0, ...work.map((x) => e1rm(x.w, x.r)));
      out.push({ session: s, entry: e, top, best1rm, volume: work.reduce((a, x) => a + x.w * x.r, 0) });
    }
  }
  return out;
}

/** Best e1RM / heaviest weight for an exercise before a given moment (excluding a set object). */
export function bests(exId, excludeSet) {
  let best1 = 0, bestW = 0;
  for (const s of state.sessions) for (const e of s.entries) {
    if (e.exId !== exId) continue;
    for (const x of e.sets) {
      if (!x.done || x.warmup || x === excludeSet) continue;
      best1 = Math.max(best1, e1rm(x.w, x.r)); bestW = Math.max(bestW, x.w);
    }
  }
  return { best1, bestW };
}

/**
 * Double progression.
 * Work in the rep range; once the top of the range is hit on every working set, add weight.
 * Returns { kind, weight, reps[], headline, detail }.
 */
export function suggestion(item, exercise, last) {
  const { sets: n, repMin, repMax } = item;
  const inc = exercise.increment || 0;
  if (!last) {
    return { kind: 'new', weight: null, reps: Array(n).fill(repMin), headline: 'First time — find your weight',
      detail: `Pick a weight you can do for ~${repMin}–${Math.min(repMin + 2, repMax)} clean reps on set 1.` };
  }
  const work = workingSets(last.entry);
  if (!work.length) return suggestion(item, exercise, null);
  const nx = last.entry.next;
  if (nx && nx.w != null) {
    const lo = nx.rMin || repMin, hi = nx.rMax || repMax;
    return { kind: 'plan', weight: nx.w, reps: Array(n).fill(lo), headline: `Your target: ${fmtW(nx.w)} lb × ${lo}${hi > lo ? `–${hi}` : '+'}`,
      detail: nx.note || `Set last time. Hit ${hi} on all sets → add weight.` };
  }
  const topW = Math.max(...work.map((x) => x.w));
  const atTop = work.filter((x) => x.w === topW);
  const allMax = atTop.every((x) => x.r >= repMax);

  // Lighter sets before the top weight count as ramp-up: if every set at the top weight hit the top
  // of the range, it's time to add weight.
  if (allMax) {
    const next = topW + inc;
    if (!inc) {
      return { kind: 'up', weight: topW, reps: Array(n).fill(repMax), headline: `Top of range hit — add reps or load`,
        detail: `You hit ${repMax} on every set. Add a rep, a pause, or hold a weight.` };
    }
    const all = atTop.length >= n ? `all ${n} sets` : atTop.length > 1 ? `all ${atTop.length} sets` : 'your top set';
    return { kind: 'up', weight: next, reps: Array(n).fill(repMin), headline: `Go up to ${fmtW(next)} lb`,
      detail: `You hit ${repMax}+ on ${all} at ${fmtW(topW)}. Aim for ${repMin}+ reps on every set at ${fmtW(next)}.` };
  }

  const reps = [];
  for (let i = 0; i < n; i++) {
    const prev = atTop[i]?.r;
    reps.push(prev == null ? repMin : Math.min(repMax, prev + 1));
  }
  const nextW = inc ? fmtW(topW + inc) : null;
  const rule = nextW ? `Hit ${repMax} on all ${n} sets → go up to ${nextW}.` : `Hit ${repMax} on all ${n} sets, then add load.`;
  if (atTop.length < n) {
    return { kind: 'consolidate', weight: topW, reps, headline: `All ${n} sets at ${fmtW(topW)}`,
      detail: `Only ${atTop.length} set${atTop.length > 1 ? 's' : ''} at ${fmtW(topW)} last time. Aim ${repMin}+ on each. ${rule}` };
  }
  if (atTop.some((x) => x.r < repMin)) {
    return { kind: 'build', weight: topW, reps, headline: `Stay at ${fmtW(topW)} — build reps`,
      detail: `Some sets were under ${repMin}. Beat last time: ${reps.join(', ')}. ${rule}` };
  }
  return { kind: 'stay', weight: topW, reps, headline: `Stay at ${fmtW(topW)} — beat ${atTop.map((x) => x.r).join(', ')}`,
    detail: `Target ${reps.join(', ')}. ${rule}` };
}

export function restFor(exercise, set) {
  const st = state.settings;
  if (set?.warmup) return st.restWarmup;
  if (exercise.rest) return exercise.rest;
  return exercise.type === 'compound' ? st.restCompound : st.restIsolation;
}

// ---------- sessions
const uid = () => Math.random().toString(36).slice(2, 10);

/** Find or create the draft/active session for (date, dayId). */
export function getSession(date, dayId) {
  let s = state.sessions.find((x) => x.date === date && x.dayId === dayId);
  if (!s) {
    s = { id: `${date}-${dayId}-${uid()}`, date, dayId, entries: [], startedAt: null, finishedAt: null };
    state.sessions.push(s);
  }
  syncSessionToRoutine(s);
  return s;
}

/** Ensure a session has an entry (pre-filled with last time) for each routine item. */
export function syncSessionToRoutine(s) {
  const d = day(s.dayId);
  if (!d) return;
  for (const item of d.items) {
    if ((s.skipped || []).includes(item.exId)) continue;
    if (s.entries.some((e) => e.exId === item.exId || e.sub === item.exId)) continue;
    const entry = { exId: item.exId, sets: prefillSets(item, s.id) };
    if (inDeload(s.date)) lighten(entry, item, s.id);
    s.entries.push(entry);
  }
}

// ---------- lighter sessions (deload)
export const inDeload = (date) => !!state.deload && date >= state.deload.from && date <= state.deload.to;
/** About 90% of a weight, rounded to something loadable. */
export function lighterWeight(w) {
  const step = w < 30 ? 2.5 : 5, x = Math.round(w * 0.9 / step) * step;
  return Math.max(0, x < w ? x : w - step);
}
/** Turn an exercise into a lighter session: sets not done yet drop to ~90% of last time's top weight, bottom of the rep range. */
export function lighten(entry, item, sessionId) {
  const last = lastEntry(entry.exId, sessionId); if (!last) return;
  const top = Math.max(0, ...workingSets(last.entry).map((x) => x.w));
  entry.deload = true;
  for (const x of entry.sets) if (!x.done && !x.warmup) { x.w = lighterWeight(top); x.r = item.repMin; }
}
export function unlighten(entry, item, sessionId) {
  delete entry.deload;
  const normal = prefillSets(item, sessionId).filter((x) => !x.warmup); let j = 0;
  for (const x of entry.sets) if (!x.warmup) { if (!x.done) { x.w = normal[j]?.w ?? x.w; x.r = normal[j]?.r ?? x.r; } j++; }
}

export function prefillSets(item, sessionId, before = null) {
  const last = lastEntry(item.exId, sessionId, before);
  const sets = [];
  if (last) {
    const prev = doneSets(last.entry);
    for (const x of prev) sets.push({ w: x.w, r: x.r, warmup: !!x.warmup, done: false });
    const work = sets.filter((x) => !x.warmup).length;
    const lw = sets.filter((x) => !x.warmup).at(-1);
    for (let i = work; i < item.sets; i++) sets.push({ w: lw?.w ?? '', r: lw?.r ?? item.repMin, warmup: false, done: false });
  } else {
    for (let i = 0; i < item.sets; i++) sets.push({ w: '', r: '', warmup: false, done: false });
  }
  return sets;
}

/** Remove empty drafts from other days so history stays clean. */
export function pruneDrafts(keepId) {
  state.sessions = state.sessions.filter((s) => s.id === keepId || sessionHasWork(s));
}

// ---------- weekly volume (hard sets per muscle; secondary muscles count 0.5)
export function weeklyVolume(weekStartYmd) {
  const end = addDays(weekStartYmd, 7);
  const out = {};
  for (const s of sortedSessions()) {
    if (s.date < weekStartYmd || s.date >= end) continue;
    for (const e of s.entries) {
      const exr = ex(e.exId); if (!exr) continue;
      const n = workingSets(e).length;
      (exr.muscles || []).forEach((m, i) => { out[m] = (out[m] || 0) + n * (i === 0 ? 1 : 0.5); });
    }
  }
  return out;
}

// ---------- bodyweight
export function bwSorted() { return [...state.bodyweight].sort((a, b) => (a.date < b.date ? -1 : 1)); }
/** 7-day rolling average for each logged day (calendar window, not entry count). */
export function bwRolling() {
  return memoized('rolling', () => {
    const list = bwSorted(); let lo = 0;
    return list.map((p, i) => {
      const from = addDays(p.date, -6);
      while (list[lo].date < from) lo++;
      let sum = 0; for (let j = lo; j <= i; j++) sum += list[j].w;
      return { date: p.date, w: p.w, avg: sum / (i - lo + 1) };
    });
  });
}

/** Sets/reps to use for an exercise outside its plan slot: its plan item on any day, else its own default, else a fallback. */
export function rangeFor(exId, fallback = { sets: 3, repMin: 8, repMax: 12 }) {
  for (const d of state.routine) { const it = d.items.find((x) => x.exId === exId); if (it) return { sets: it.sets, repMin: it.repMin, repMax: it.repMax }; }
  const r = ex(exId)?.range;
  return r ? { sets: fallback.sets, repMin: r[0], repMax: r[1] } : { ...fallback };
}

/**
 * What to show for a session, in order: each plan item (or what it was swapped for today),
 * then anything added just for today. Returns [{ item, entry, plan, sub }].
 */
export function sessionItems(s) {
  const d = day(s.dayId); const out = []; const used = new Set();
  for (const it of d?.items || []) {
    if (!ex(it.exId)) continue;
    const entry = s.entries.find((e) => e.sub === it.exId) || s.entries.find((e) => e.exId === it.exId && !e.sub);
    if (!entry || !ex(entry.exId)) continue;
    used.add(entry);
    out.push(entry.sub
      ? { entry, sub: it.exId, plan: it, item: { exId: entry.exId, ...(entry.plan || rangeFor(entry.exId, it)) } }
      : { entry, plan: it, item: it });
  }
  for (const e of s.entries) {
    if (used.has(e) || !ex(e.exId) || (!e.added && !doneSets(e).length)) continue;
    out.push({ entry: e, added: true, item: { exId: e.exId, ...(e.plan || rangeFor(e.exId, { sets: Math.max(1, workingSets(e).length) })) } });
  }
  // A workout that's already been logged keeps the order it was done in
  if (sessionHasWork(s) && out.every((r) => doneSets(r.entry).length)) out.sort((a, b) => s.entries.indexOf(a.entry) - s.entries.indexOf(b.entry));
  return out;
}

/**
 * Workout length in minutes, or null if unknown. A manual value (durationMin) wins; otherwise it's
 * first logged set (or start) → finish (or last set). Anything over 5 hours is treated as unknown,
 * e.g. sets entered at home hours later.
 */
export function sessionMinutes(s, now = Date.now()) {
  if (s.durationMin != null) return s.durationMin;
  const ts = s.entries.flatMap((e) => e.sets.filter((x) => x.done && x.ts).map((x) => x.ts));
  const start = s.startedAt || (ts.length ? Math.min(...ts) : null);
  const end = s.finishedAt || (ts.length ? Math.max(...ts) : null) || now;
  if (!start || !end || end < start) return null;
  const m = Math.round((end - start) / 60000);
  return m > 300 ? null : Math.max(1, m);
}
export const fmtMins = (m) => (m == null ? '—' : m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`);
