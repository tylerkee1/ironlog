// Weekly recap ("Wrapped"): a full-screen story of the past 7 days (Saturday → Friday).
// Opens by itself the first time the app is opened from Saturday 8 AM on; any week can be replayed from Progress.
import { state, save, addDays, parseYmd, ymd, fmtDate, sortedSessions, workingSets, sessionMinutes, ex, day, bwRolling, e1rm, fmtW, fmtInt, sessionVolume, sum } from './store.js';
import * as nut from './nutrition.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const int = fmtInt;

/** The Friday that ends the most recent recap week, given "now" (recaps unlock Saturday 08:00 local). */
export function latestRecapEnd(now = new Date()) {
  const d = new Date(now); const back = (d.getDay() + 1) % 7; // days since Saturday
  d.setDate(d.getDate() - back);
  if (back === 0 && now.getHours() < 8) d.setDate(d.getDate() - 7);
  d.setDate(d.getDate() - 1);
  return ymd(d);
}

export function recapData(end) {
  const start = addDays(end, -6), pStart = addDays(start, -7), pEnd = addDays(start, -1);
  const all = sortedSessions();
  const sess = all.filter((s) => s.date >= start && s.date <= end);
  const prev = all.filter((s) => s.date >= pStart && s.date <= pEnd);
  const vol = sum(sess, sessionVolume), prevVol = sum(prev, sessionVolume);
  const sets = sum(sess, (s) => sum(s.entries, (e) => workingSets(e).length));
  const mins = sum(sess, (s) => sessionMinutes(s) || 0);
  const prs = [], lifts = [];
  for (const s of sess) for (const e of s.entries) for (const x of workingSets(e)) {
    const name = ex(e.exId)?.name || e.exId;
    lifts.push({ name, w: x.w, r: x.r, e1: e1rm(x.w, x.r) });
    if (x.pr) prs.push({ name, w: x.w, r: x.r, e1: e1rm(x.w, x.r), date: s.date });
  }
  prs.sort((a, b) => b.e1 - a.e1);
  const prByEx = []; for (const p of prs) if (!prByEx.some((q) => q.name === p.name)) prByEx.push(p);
  const top = lifts.sort((a, b) => b.e1 - a.e1)[0] || null;

  // food
  const g = nut.targets(end), days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const st = days.map((d) => ({ d, ...nut.status(d) }));
  const logged = st.filter((x) => x.n);
  const avgCal = logged.length ? sum(logged, (x) => x.t.cal) / logged.length : 0;
  const avgP = logged.length ? sum(logged, (x) => x.t.p) / logged.length : 0;
  const counts = {};
  for (const d of days) for (const e of nut.dayLog(d)) { const k = e.name.split(',')[0].trim(); counts[k] = (counts[k] || 0) + 1; }
  const favFood = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || null;
  const bestDay = logged.slice().sort((a, b) => Math.abs(a.t.cal - g.cal) - Math.abs(b.t.cal - g.cal))[0] || null;

  // body: 7-day average at the end of this week vs the end of last week
  const roll = bwRolling();
  const inWeek = roll.filter((p) => p.date >= start && p.date <= end);
  const endAvg = roll.filter((p) => p.date <= end).at(-1);
  const prevAvg = roll.filter((p) => p.date <= pEnd).at(-1);
  const change = endAvg && prevAvg && prevAvg.date >= addDays(pEnd, -6) && endAvg.date >= start ? endAvg.avg - prevAvg.avg : null;
  const [lo, hi] = state.settings.gainTarget;

  return {
    start, end, planned: state.routine.length,
    sessions: sess, vol, prevVol, sets, mins, prs: prByEx, prCount: prs.length, top,
    food: { days: st, logged: logged.length, calHit: st.filter((x) => x.calHit).length, pHit: st.filter((x) => x.pHit).length, avgCal, avgP, goalCal: g.cal, goalP: g.p, favFood, bestDay, streak: nut.streak('calHit', end).n },
    body: { n: inWeek.length, first: inWeek[0]?.w, last: inWeek.at(-1)?.w, endAvg: endAvg?.avg, change, lo, hi },
    hasData: sess.length > 0 || logged.length > 0 || inWeek.length > 0,
  };
}

function focusTip(R) {
  const tips = [];
  if (R.sessions.length < R.planned) tips.push([R.planned - R.sessions.length, `Get all ${R.planned} workouts in — you hit ${R.sessions.length}.`]);
  if (R.food.logged < 5) tips.push([3, 'Log food on more days — aim for every day.']);
  else if (R.food.pHit < 5) tips.push([2.5, `Protein: hit ${R.food.goalP} g on 5+ days (you hit ${R.food.pHit}).`]);
  else if (R.food.calHit < 5) tips.push([2, `Calories: land in range on 5+ days (you hit ${R.food.calHit}).`]);
  if (R.body.change != null && R.body.change < R.body.lo) tips.push([2.2, state.settings.autoCal === false ? 'Weight is climbing slower than planned — add ~200 cal a day.' : 'Weight is climbing slower than planned — hit your calorie target every day.']);
  if (R.body.change != null && R.body.change > R.body.hi + 0.25) tips.push([2.1, state.settings.autoCal === false ? 'Weight is climbing fast — trim ~150 cal a day.' : 'Weight is climbing fast — stay close to your calorie target.']);
  if (R.body.n < 4) tips.push([1, 'Weigh in at least 4 mornings so the trend means something.']);
  tips.sort((a, b) => b[0] - a[0]);
  return tips[0]?.[1] || 'Everything on target. Same again next week — and add a rep where you can.';
}

// ---------- slides
function slides(R) {
  const range = `${fmtDate(R.start)} – ${fmtDate(R.end)}`;
  const n = (v, fmt = int) => `<b class="wr-n" data-to="${v}" data-fmt="${fmt === int ? 'int' : 'dec'}">${fmt(v)}</b>`;
  const volDelta = R.prevVol ? Math.round((R.vol - R.prevVol) / R.prevVol * 100) : null;
  const out = [];
  out.push({ th: 'lcd', html: `<div class="wr-k">Your week · ${esc(range)}</div><div class="wr-hero">WEEK<br>WRAPPED</div>
    <p class="wr-p">${R.sessions.length} workout${R.sessions.length === 1 ? '' : 's'} · ${R.food.logged} days of food · ${R.body.n} weigh-in${R.body.n === 1 ? '' : 's'}</p><div class="wr-hint">Tap to continue</div>` });
  out.push({ th: 'yellow', html: `<div class="wr-k">Workouts</div><div class="wr-big">${n(R.sessions.length)}<span>/${R.planned}</span></div>
    <p class="wr-p">${R.sessions.length >= R.planned ? 'Every planned session. Perfect week.' : R.sessions.length ? 'sessions done this week.' : 'No workouts logged this week.'}</p>
    <div class="wr-grid"><div>${n(R.vol)}<span>lb moved${volDelta != null ? ` · ${volDelta >= 0 ? '+' : ''}${volDelta}% vs last week` : ''}</span></div><div>${n(R.sets)}<span>working sets</span></div>
    ${R.mins ? `<div><b class="wr-n">${R.mins >= 60 ? `${Math.floor(R.mins / 60)}h ${R.mins % 60}m` : `${R.mins}m`}</b><span>under the bar</span></div>` : ''}</div>
    <div class="wr-list">${R.sessions.map((s) => `<div><span>${esc(day(s.dayId)?.name || 'Workout')}</span><span>${fmtDate(s.date, { weekday: 'short' })}</span></div>`).join('')}</div>` });
  if (R.sessions.length) out.push({ th: 'lcd', html: R.prCount
    ? `<div class="wr-k">Personal records</div><div class="wr-big">${n(R.prCount)}<span> PR${R.prCount === 1 ? '' : 's'}</span></div>
      <div class="wr-list big">${R.prs.slice(0, 4).map((p) => `<div><span>${esc(p.name)}</span><b>${fmtW(p.w)} × ${p.r}</b></div>`).join('')}</div>`
    : `<div class="wr-k">Top lift</div><div class="wr-hero sm">${esc(R.top?.name || '')}</div><div class="wr-big">${R.top ? `${fmtW(R.top.w)}<span> lb × ${R.top.r}</span>` : '–'}</div>
      <p class="wr-p">No new PRs this week. ${R.top ? `Estimated 1-rep max ${int(R.top.e1)} lb.` : ''}</p>` });
  const F = R.food;
  out.push({ th: 'coral', html: `<div class="wr-k">Fuel</div><div class="wr-big">${n(F.avgCal)}<span> cal</span></div>
    <p class="wr-p">${F.logged ? `Average per day, over the ${F.logged} day${F.logged === 1 ? '' : 's'} you logged. Goal ${int(F.goalCal)}.` : 'No food logged this week.'}</p>
    <div class="wr-dots">${F.days.map((x) => `<div class="${x.calHit ? 'hit' : x.n ? 'miss' : ''}"><i></i><span>${'MTWTFSS'[(parseYmd(x.d).getDay() + 6) % 7]}</span>${x.pHit ? '<em></em>' : ''}</div>`).join('')}</div>
    <div class="wr-legend"><span><i class="hit"></i>Calories on target</span><span><i class="miss"></i>Logged</span><span><em></em>Protein hit</span></div>
    <div class="wr-grid"><div>${n(F.calHit)}<span>days on calories</span></div><div>${n(F.pHit)}<span>days on protein</span></div><div>${n(F.avgP)}<span>g protein/day</span></div></div>
    ${F.favFood ? `<p class="wr-p sm">Most logged: <b>${esc(F.favFood[0])}</b> (${F.favFood[1]}×)</p>` : ''}` });
  const B = R.body;
  out.push({ th: 'olive', html: `<div class="wr-k">Body</div>${B.change != null
    ? `<div class="wr-big">${B.change >= 0 ? '+' : '−'}${Math.abs(B.change).toFixed(1)}<span> lb</span></div>
      <p class="wr-p">7-day average now ${B.endAvg.toFixed(1)} lb. Target +${B.lo}–${B.hi} lb/week: <b>${B.change < B.lo ? 'a little slow' : B.change > B.hi + 0.25 ? 'a little fast' : 'right on target'}</b>.</p>`
    : B.n ? `<div class="wr-big">${fmtW(B.last)}<span> lb</span></div><p class="wr-p">${B.n} weigh-in${B.n === 1 ? '' : 's'} this week. A full week before and after gives you a trend.</p>`
      : `<div class="wr-hero sm">No weigh-ins</div><p class="wr-p">Weigh in each morning — the weekly trend is what steers your calories.</p>`}
    ${B.n ? `<div class="wr-grid"><div>${n(B.n)}<span>weigh-ins</span></div>${B.first != null ? `<div><b class="wr-n">${fmtW(B.first)} → ${fmtW(B.last)}</b><span>first → last</span></div>` : ''}</div>` : ''}` });
  out.push({ th: 'paper', html: `<div class="wr-k">The week in one screen · ${esc(range)}</div>
    <div class="wr-sum">
      <div class="lcd"><span>Workouts</span><b>${R.sessions.length}/${R.planned}</b></div>
      <div class="yellow"><span>PRs</span><b>${R.prCount}</b></div>
      <div class="coral"><span>Calorie days</span><b>${F.calHit}/7</b></div>
      <div class="olive"><span>Protein days</span><b>${F.pHit}/7</b></div>
      <div class="lcd wide"><span>Volume</span><b>${int(R.vol)} lb</b></div>
      <div class="paper2 wide"><span>Weight trend</span><b>${B.change != null ? `${B.change >= 0 ? '+' : '−'}${Math.abs(B.change).toFixed(1)} lb` : '–'}</b></div>
    </div>
    <div class="wr-focus"><span>Focus for next week</span>${esc(focusTip(R))}</div>
    <button class="wr-done" data-wr-close>Done</button>` });
  return out;
}

// ---------- player
const DUR = 6500;
export const openRecap = (end) => playStory(slides(recapData(end)));
/** Full-screen story: slides are { th: colour theme, html }. Tap to move, hold to pause. */
export function playStory(S, { label = 'Close recap', onClose, act, start = 0 } = {}) {
  const el = document.createElement('div'); el.className = 'wrapd';
  el.innerHTML = `<div class="wr-bars">${S.map(() => '<i><b></b></i>').join('')}</div>
    <button class="wr-x" data-wr-close aria-label="${label}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <div class="wr-stage"></div>`;
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  const stage = el.querySelector('.wr-stage'), bars = [...el.querySelectorAll('.wr-bars b')];
  let i = 0, t0 = 0, paused = false, held = 0, raf = 0;
  const countUp = (root) => root.querySelectorAll('.wr-n[data-to]').forEach((b) => {
    const to = +b.dataset.to; const t1 = performance.now();
    const step = (now) => { const k = Math.min(1, (now - t1) / 900), e = 1 - (1 - k) ** 3; b.textContent = int(to * e); if (k < 1 && b.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  const show = (k) => {
    i = Math.max(0, Math.min(S.length - 1, k));
    el.className = `wrapd th-${S[i].th}`;
    stage.innerHTML = `<div class="wr-slide">${S[i].html}</div>`;
    bars.forEach((b, j) => { b.style.width = j < i ? '100%' : '0%'; });
    t0 = performance.now(); held = 0; countUp(stage);
  };
  const close = () => { cancelAnimationFrame(raf); el.classList.add('out'); setTimeout(() => { el.remove(); document.body.style.overflow = ''; }, 220); onClose?.(); };
  const tick = (now) => {
    if (!paused) {
      const k = Math.min(1, (now - t0 - held) / DUR); bars[i].style.width = `${k * 100}%`;
      if (k >= 1 && i < S.length - 1) show(i + 1);
    }
    raf = requestAnimationFrame(tick);
  };
  let pressAt = 0, pauseStart = 0;
  el.addEventListener('pointerdown', () => { pressAt = performance.now(); paused = true; pauseStart = pressAt; });
  el.addEventListener('pointerup', (e) => {
    paused = false; held += performance.now() - pauseStart;
    if (e.target.closest('[data-wr-close]')) return close();
    const b = e.target.closest('[data-wr-act]'); if (b) return act?.(b.dataset.wrAct, close);
    if (performance.now() - pressAt > 350) return; // long press = pause only
    const x = e.clientX / window.innerWidth;
    if (x < 0.3) show(i - 1); else if (i === S.length - 1) { /* stay on summary */ } else show(i + 1);
  });
  el.addEventListener('pointercancel', () => { paused = false; });
  show(start); raf = requestAnimationFrame(tick);
  return close;
}

/** Show this week's recap once, from Saturday 8 AM, if there is anything to show. */
export function maybeAutoRecap(now = new Date()) {
  const end = latestRecapEnd(now);
  state.recapsSeen ||= [];
  if (state.recapsSeen.includes(end)) return false;
  const live = state.sessions.some((s) => s.startedAt && !s.finishedAt && s.date === ymd(now));
  if (live || document.querySelector('.sheet-wrap, .wrapd, .fx')) return false;
  if (!recapData(end).hasData) return false;
  state.recapsSeen.push(end); state.recapsSeen = state.recapsSeen.slice(-60); save(true);
  openRecap(end);
  return true;
}

/** Open the latest recap on request (tapping the Saturday notification). Returns false if that week is empty. */
export function openLatestRecap(now = new Date()) {
  if (document.querySelector('.wrapd')) return true;
  const end = latestRecapEnd(now);
  if (!recapData(end).hasData) return false;
  state.recapsSeen = [...new Set([...(state.recapsSeen || []), end])].slice(-60); save(true);
  openRecap(end);
  return true;
}

/** One line for the notification, e.g. "4/4 workouts · 2 PRs · 5/7 calorie days". */
export function recapLine(R) {
  const out = [`${R.sessions.length}/${R.planned} workouts`];
  if (R.prCount) out.push(`${R.prCount} PR${R.prCount === 1 ? '' : 's'}`);
  if (R.food.logged) out.push(`${R.food.calHit}/7 calorie days`);
  if (R.body.change != null) out.push(`${R.body.change >= 0 ? '+' : '−'}${Math.abs(R.body.change).toFixed(1)} lb`);
  return out.join(' · ');
}

/** Weeks (by ending Friday) that have any data, newest first. */
export function recapWeeks(now = new Date()) {
  const out = []; let end = latestRecapEnd(now);
  for (let k = 0; k < 52; k++) { const R = recapData(end); if (R.hasData) out.push(R); end = addDays(end, -7); }
  return out;
}
