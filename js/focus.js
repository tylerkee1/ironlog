// Workout mode: one exercise at a time on a black screen, plus the full-screen rest, the PR moment and the finish story.
// The data and the actions live in app.js; it hands them over once through initFocus().
import { state, ymd, fmtW, fmtInt, fmtDate, fmtMins, ex, day, sessionItems, sessionMinutes, sessionVolume, workingSets, doneSets, lastEntry, suggestion, e1rm, sortedSessions, lighterWeight } from './store.js';
import { mountFigure } from './figures.js';
import { I } from './icons.js';
import { gripOf, gripSVG } from './grips.js';
import { STALL_N, isStalled } from './coach.js';
import { playStory } from './recap.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;
const FKEY = 'kettle.focus'; // reopen where you were if iPhone closes the app mid-workout

let A = {}; // actions from app.js
let el = null, exId = null, cur = null, figure = null, figureKey = '', clockInt = 0, showGrip = false;
export function initFocus(actions) { A = actions; }
export const isOpen = () => !!el;

const rows = () => sessionItems(A.session());
const firstUndone = (en) => en.sets.findIndex((x) => !x.done);
const hasUndone = (r) => r.entry.sets.some((x) => !x.done);
/** The next exercise with sets left after `id`, wrapping around to any that were passed over. */
function nextRow(id) {
  const R = rows(), at = R.findIndex((r) => r.entry.exId === id);
  return [...R.slice(at + 1), ...R.slice(0, Math.max(0, at))].find(hasUndone) || null;
}
/** What comes after the set just logged: more of the same exercise, or the next one. */
export function nextUp(id) {
  const s = A.session(); if (!s) return null;
  const R = rows(), r = R.find((x) => x.entry.exId === id && hasUndone(x)) || nextRow(id); if (!r) return null;
  const i = firstUndone(r.entry), x = r.entry.sets[i];
  return { name: ex(r.entry.exId).name, set: setName(r.entry, i), of: r.entry.sets.filter((y) => !y.warmup).length, warmup: !!x.warmup, w: x.w, r: x.r };
}
const setName = (en, i) => (en.sets[i].warmup ? 'Warm-up' : `Set ${en.sets.slice(0, i + 1).filter((y) => !y.warmup).length}`);
const load = (x) => `${x.w === '' || x.w == null ? '' : x.w === 0 ? 'Bodyweight · ' : `${fmtW(x.w)} lb × `}${x.r || ''}${x.w === 0 && x.r ? ' reps' : ''}`;

// ================================================================= workout mode
export function openFocus(id = null) {
  const s = A.session(); if (!s) return;
  const R = rows(); if (!R.length) return;
  exId = R.some((r) => r.entry.exId === id) ? id : (R.find(hasUndone) || R[0]).entry.exId; cur = null;
  if (!el) {
    el = document.createElement('div'); el.className = 'fx'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Workout mode');
    el.innerHTML = '<div class="fx-top"></div><div class="fx-bars"></div><div class="fx-stage"></div><div class="fx-foot"></div>';
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    wire(); clockInt = setInterval(drawTop, 1000);
  }
  draw(1); A.awake();
}
export function closeFocus() {
  if (!el) return;
  const x = el; el = null; clearInterval(clockInt); figure?.destroy(); figure = null; figureKey = '';
  localStorage.removeItem(FKEY); document.body.style.overflow = '';
  x.classList.add('out'); setTimeout(() => x.remove(), 240);
  A.render(); $(`[data-ex="${exId}"]`)?.scrollIntoView({ block: 'center' });
}
/** Reopen after the app was closed in the middle of a workout. */
export function resume() {
  try {
    const f = JSON.parse(localStorage.getItem(FKEY) || 'null'), s = A.session();
    if (f && s && f.date === s.date && f.dayId === s.dayId && s.startedAt && !s.finishedAt) openFocus(f.exId); else localStorage.removeItem(FKEY);
  } catch {}
}
/** Data changed underneath (a menu action, a sync): redraw, following the exercise if it is still there. */
export function refresh() {
  if (!el) return;
  const s = A.session(), R = s ? rows() : [];
  if (!R.length) return closeFocus();
  if (!R.some((r) => r.entry.exId === exId)) { exId = R[Math.min(lastIdx, R.length - 1)].entry.exId; cur = null; }
  draw(0);
}

let lastIdx = 0;
function draw(dir) {
  const s = A.session(), R = rows(), at = R.findIndex((r) => r.entry.exId === exId), row = R[at]; lastIdx = at;
  localStorage.setItem(FKEY, JSON.stringify({ date: s.date, dayId: s.dayId, exId }));
  const { entry, item } = row, e = ex(exId), sets = entry.sets;
  if (cur == null || !sets[cur]) cur = firstUndone(entry);
  const allDone = cur < 0, x = sets[cur];
  drawTop();
  $('.fx-bars', el).innerHTML = R.map((r, i) => { const n = r.entry.sets.length, d = r.entry.sets.filter((y) => y.done).length; return `<button data-go="${r.entry.exId}" class="${i === at ? 'on' : ''}" aria-label="${esc(ex(r.entry.exId).name)}, ${d} of ${n} sets"><i><b style="width:${n ? d / n * 100 : 0}%"></b></i></button>`; }).join('');

  const last = lastEntry(exId, s.id), stalled = !entry.deload && !allDone && isStalled(exId, item, s.id);
  const sug = item.repMax && !entry.deload ? suggestion(item, e, last) : null;
  const differs = sug?.weight != null && sets.some((y) => !y.done && !y.warmup && +y.w !== sug.weight);
  const side = e.perSide ? ` per ${A.side(e)}` : '';
  const goal = entry.deload ? `<div class="fx-goal"><b>Lighter session</b><span>Easy reps, well short of failure</span></div>`
    : stalled && sug?.kind !== 'plan' ? `<div class="fx-goal bad"><b>Stalled for ${STALL_N} sessions</b><button data-f="light">Go lighter · ${fmtW(lighterWeight(Math.max(0, ...workingSets(last.entry).map((y) => y.w))))} lb</button></div>`
      : sug ? `<div class="fx-goal ${sug.kind}"><b>${esc(sug.headline)}</b>${differs ? `<button data-f="apply">Use ${fmtW(sug.weight)} lb</button>` : last ? `<span>Last time ${workingSets(last.entry).map((y) => `${fmtW(y.w)}×${y.r}`).join(', ')}</span>` : ''}</div>` : '';
  const note = [e.note, last?.entry.note && `Last time: ${last.entry.note}`].filter(Boolean).join(' · ');
  const stage = $('.fx-stage', el);
  const grip = gripOf(e), key = exId + (grip && showGrip ? ':hands' : '');
  if (figureKey !== key) { // keep the animation running while only numbers change
    figure?.destroy(); figure = null; figureKey = key;
    stage.innerHTML = `<div class="fx-slide" style="--from:${dir * 40}px"><button class="fx-fig" data-f="howto" aria-label="How to do ${esc(e.name)}"><span></span></button><div class="fx-info"></div></div>`;
    if (grip) $('.fx-slide', stage).insertAdjacentHTML('afterbegin', `<div class="fx-view"><button data-f="motion" class="${showGrip ? '' : 'on'}">Motion</button><button data-f="hands" class="${showGrip ? 'on' : ''}">Hands</button></div>`);
    if (grip && showGrip) { $('.fx-fig span', stage).innerHTML = gripSVG(grip); $('.fx-fig', stage).insertAdjacentHTML('afterend', `<p class="fx-hands"><b>${grip.short}.</b> ${grip.palms}.</p>`); }
    else figure = mountFigure($('.fx-fig span', stage), e.illus);
  }
  $('.fx-info', stage).innerHTML = `<h2>${esc(e.name)}</h2><div class="fx-meta">${item.sets} × ${item.repMin}–${item.repMax}${side}${row.sub ? ' · swapped in' : row.added ? ' · added today' : ''}</div>${goal}${note ? `<button class="fx-note" data-f="note">${I.edit}<span>${esc(note)}</span></button>` : ''}
    <div class="fx-sets">${sets.map((y, i) => `<button data-set="${i}" class="${y.done ? 'done' : ''} ${y.pr && y.done ? 'pr' : ''} ${i === cur ? 'on' : ''}" aria-label="${setName(entry, i)}">${y.done ? `${fmtW(y.w)}×${y.r}` : y.warmup ? 'W' : sets.slice(0, i + 1).filter((z) => !z.warmup).length}</button>`).join('')}<button data-f="add" class="add" aria-label="Add a set">+</button></div>`;

  const nx = nextRow(exId);
  $('.fx-foot', el).innerHTML = allDone
    ? `<div class="fx-clear">${I.check}<span>${nx ? 'Exercise done' : 'That’s every set'}</span></div><button class="fx-log" data-f="${nx ? 'next' : 'finish'}">${nx ? `Next: ${esc(ex(nx.entry.exId).name)}` : 'Finish workout'}</button>`
    : `<div class="fx-dials">${[['w', `lb${e.equipment === 'dumbbell' ? ' each' : ''}`, 'decimal', 'Weight'], ['r', `reps${side}`, 'numeric', 'Reps']].map(([k, u, mode, label]) => `<div class="fx-dial"><input data-dial="${k}" inputmode="${mode}" value="${x[k] === '' ? '' : k === 'w' ? fmtW(x[k]) : x[k]}" placeholder="–" aria-label="${label}"><span>${u}</span>
        <div><button data-step="${k}|-1" aria-label="Less ${label.toLowerCase()}">${I.minus}</button><button data-step="${k}|1" aria-label="More ${label.toLowerCase()}">${I.plus}</button></div></div>`).join('')}</div>
      <button class="fx-log ${x.done ? 'undo' : ''}" data-f="log">${x.done ? 'Undo this set' : `Log ${setName(entry, cur).toLowerCase()}`}</button>`;
}
function drawTop() {
  if (!el) return;
  const s = A.session(); if (!s) return;
  const t = A.timer(), left = t ? Math.ceil((t.endAt - Date.now()) / 1000) : 0, m = sessionMinutes(s);
  const html = `<button class="fx-ic" data-f="close" aria-label="Back to the full list">${I.list}</button>
    ${t && left > 0 ? `<button class="fx-chip" data-f="rest">Rest ${clock(left)}</button>` : `<div class="fx-title">${esc(day(s.dayId)?.name || 'Workout')}${s.startedAt && m != null ? `<span>${fmtMins(m)}</span>` : ''}</div>`}
    <button class="fx-ic" data-f="menu" aria-label="More options">${I.more}</button>`;
  const top = $('.fx-top', el); if (top.dataset.h !== html) { top.innerHTML = html; top.dataset.h = html; }
}
function go(id, dir) { if (!id || id === exId) return; exId = id; cur = null; A.haptic(6); draw(dir); }
function move(d) { const R = rows(), i = R.findIndex((r) => r.entry.exId === exId) + d; if (R[i]) go(R[i].entry.exId, d); }

const entryNow = () => rows().find((r) => r.entry.exId === exId).entry;
function step(k, d) {
  const x = entryNow().sets[cur], inc = k === 'r' ? 1 : (ex(exId).increment || 5);
  const v = Math.max(0, Math.round(((+x[k] || 0) + d * inc) * 100) / 100); x[k] = v;
  const inp = $(`[data-dial="${k}"]`, el); inp.value = k === 'w' ? fmtW(v) : v;
  inp.classList.remove('bump'); void inp.offsetWidth; inp.classList.add('bump'); A.save();
}
function wire() {
  let hold = 0, sx = null, sy = 0;
  const stop = () => { clearTimeout(hold); hold = 0; };
  el.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-step]'); if (!b) return;
    e.preventDefault(); const [k, d] = b.dataset.step.split('|'); step(k, +d); A.haptic(6);
    let wait = 380; const again = () => { step(k, +d); wait = Math.max(70, wait * 0.7); hold = setTimeout(again, wait); }; hold = setTimeout(again, wait);
  });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, stop);
  // keyboards and screen readers activate buttons without a pointer
  el.addEventListener('keydown', (e) => { const b = e.target.closest('[data-step]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const [k, d] = b.dataset.step.split('|'); step(k, +d); } else if (e.key === 'Enter' && e.target.dataset.dial) e.target.blur(); });
  el.addEventListener('input', (e) => { const k = e.target.dataset.dial; if (k) { entryNow().sets[cur][k] = A.num(e.target.value.replace(',', '.')); A.save(); } });
  el.addEventListener('focusin', (e) => { if (e.target.dataset.dial) setTimeout(() => e.target.select(), 0); });
  el.addEventListener('touchstart', (e) => { sx = e.touches.length === 1 && !e.target.closest('input, [data-step]') ? e.touches[0].clientX : null; sy = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', (e) => { if (sx == null) return; const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; sx = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) { e.preventDefault(); move(dx < 0 ? 1 : -1); } });
  el.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]'); if (g) { const R = rows(), i = (id) => R.findIndex((r) => r.entry.exId === id); return go(g.dataset.go, i(g.dataset.go) > i(exId) ? 1 : -1); }
    const st = e.target.closest('[data-set]'); if (st) { cur = +st.dataset.set; A.haptic(6); return draw(0); }
    const b = e.target.closest('[data-f]'); if (!b) return;
    switch (b.dataset.f) {
      case 'close': return closeFocus();
      case 'menu': return A.menu(exId);
      case 'howto': return A.howTo(exId);
      case 'note': return A.notes(exId);
      case 'rest': return openRest();
      case 'motion': case 'hands': showGrip = b.dataset.f === 'hands'; A.haptic(6); return draw(0);
      case 'apply': A.apply(exId); return draw(0);
      case 'light': A.light(exId); return draw(0);
      case 'add': A.addSet(exId); cur = null; return draw(0);
      case 'next': { const n = nextRow(exId); return go(n?.entry.exId, 1); }
      case 'finish': closeFocus(); return A.finish();
      case 'log': return logCurrent(e);
    }
  });
}
function logCurrent(e) {
  const en = entryNow(), x = en.sets[cur];
  document.activeElement?.blur?.();
  if (x.done) { A.unlog(en, cur); return draw(0); }
  const res = A.log(en, cur, x.w, x.r); if (!res) return;
  const done = exId, i = cur; cur = null; draw(0);
  const chip = $(`[data-set="${i}"]`, el); chip?.classList.add('slam');
  el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
  const after = () => { // rest covers the screen while the next exercise slides in underneath
    if (!el || !A.timer()) return;
    openRest();
    if (exId === done && !hasUndone(rows().find((r) => r.entry.exId === done) || { entry: { sets: [] } })) { const n = nextRow(done); if (n) { exId = n.entry.exId; cur = null; draw(1); } }
  };
  if (res.pr) showPR(res.pr, e.clientX || innerWidth / 2, e.clientY || innerHeight * 0.8, after); else setTimeout(after, 420);
}

// ================================================================= full-screen rest: the screen drains as time runs out
let rest = null;
export const restOpen = () => !!rest;
export function openRest() {
  const t = A.timer(); if (!t || rest) return;
  rest = document.createElement('div'); rest.className = 'rest'; rest.dataset.mode = '';
  document.body.appendChild(rest);
  rest.addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]'); if (!b) return; A.haptic(8);
    if (b.dataset.r === 'min') closeRest(); else if (b.dataset.r === 'x') { A.stopTimer(); closeRest(); } else A.adjust(+b.dataset.r);
  });
  A.tick();
}
export function closeRest() {
  if (!rest) return; const r = rest; rest = null; r.classList.add('out'); setTimeout(() => r.remove(), 220); A.tick();
}
/** Called by the timer loop. t = null when the timer was stopped. */
export function tickRest(t, left) {
  if (!rest) return;
  if (!t) return closeRest();
  const over = left <= 0, mode = over ? 'go' : 'run';
  if (rest.dataset.mode !== mode) {
    rest.dataset.mode = mode; const n = nextUp(t.exId);
    const next = n ? `<div class="rs-next"><span>${over ? 'Now' : 'Next'}</span><b>${esc(n.name)}</b><em>${n.set}${n.warmup ? '' : ` of ${n.of}`}${load(n) ? ` · ${load(n)}` : ''}</em></div>` : '';
    const face = `<div class="rs-head"><span>${over ? 'Rest is over' : 'Rest'}</span><button data-r="min" aria-label="Shrink the timer">${I.shrink}</button></div>
      <div class="rs-time">${over ? 'GO' : ''}</div>${next}
      <div class="rs-btns">${over ? '<button data-r="x" class="wide">Start the set</button>' : '<button data-r="-15">−15</button><button data-r="x" class="wide">Skip rest</button><button data-r="15">+15</button>'}</div>`;
    rest.className = `rest ${mode}`;
    rest.innerHTML = over ? `<div class="rs-face">${face}</div>` : `<div class="rs-face">${face}</div><div class="rs-face fill" aria-hidden="true">${face.replaceAll('<button ', '<button tabindex="-1" ')}</div>`;
  }
  if (over) return;
  rest.querySelectorAll('.rs-time').forEach((x) => { x.textContent = clock(Math.ceil(left)); });
  rest.style.setProperty('--gone', `${Math.max(0, Math.min(100, (1 - left / t.total) * 100))}%`);
}

// ================================================================= PR moment
export function showPR(pr, x, y, then) {
  const d = document.createElement('div'); d.className = 'prx'; d.setAttribute('role', 'status');
  d.style.setProperty('--x', `${x}px`); d.style.setProperty('--y', `${y}px`);
  d.innerHTML = `<div class="prx-in"><span class="prx-k">${I.trophy}New record</span><div class="prx-big">${fmtW(pr.w)}</div><div class="prx-reps">lb × ${pr.r} rep${+pr.r === 1 ? '' : 's'}</div><h2>${esc(pr.name)}</h2>
    <p>${pr.kind === 'weight' ? `Your heaviest ever. The old best was ${fmtW(pr.prev)} lb.` : `Estimated one-rep max ${Math.round(pr.e1)} lb, up from ${Math.round(pr.prev)}.`}</p></div><span class="prx-tap">Tap to continue</span>`;
  document.body.appendChild(d); A.prSound();
  let over = false;
  const end = () => { if (over) return; over = true; clearTimeout(auto); d.classList.add('out'); setTimeout(() => d.remove(), 260); then?.(); };
  const auto = setTimeout(end, 3000); setTimeout(() => { if (!over) A.confetti(innerWidth / 2, innerHeight * 0.4); }, 280);
  setTimeout(() => d.addEventListener('click', end), 250); // the tap that logged the set must not also dismiss it
}

// ================================================================= finish story
/** Lifts compared with the last time each one was trained. */
function versusLast(s) {
  return s.entries.filter((e) => workingSets(e).length && !e.deload && ex(e.exId)).map((e) => {
    const p = lastEntry(e.exId, s.id, s.date); if (!p) return null;
    const best = (en) => Math.max(0, ...workingSets(en).map((x) => e1rm(x.w, x.r))), a = best(p.entry), b = best(e);
    return a > 0 ? { name: ex(e.exId).name, d: (b - a) / a * 100 } : null;
  }).filter(Boolean).sort((a, b) => b.d - a.d);
}
export function finishStory(s, { editTime, last = false }) {
  const vol = sessionVolume(s), sets = s.entries.reduce((n, e) => n + workingSets(e).length, 0), mins = sessionMinutes(s);
  const name = day(s.dayId)?.name || 'Workout', prev = sortedSessions().filter((x) => x.dayId === s.dayId && x.date < s.date).at(-1);
  const pv = prev ? sessionVolume(prev) : 0, delta = pv ? Math.round((vol - pv) / pv * 100) : null;
  const prs = s.entries.flatMap((e) => { const b = workingSets(e).filter((x) => x.pr).sort((p, q) => e1rm(q.w, q.r) - e1rm(p.w, p.r))[0]; return b ? [{ name: ex(e.exId)?.name || '', ...b }] : []; });
  const vs = versusLast(s), up = vs.filter((v) => v.d > 0.5);
  const n = (v) => `<b class="wr-n" data-to="${Math.round(v)}" data-fmt="int">${fmtInt(v)}</b>`;
  const S = [{ th: 'lcd', html: `<div class="wr-k">${esc(name)} · ${fmtDate(s.date, { weekday: 'long' })}</div><div class="wr-hero">DONE</div><div class="wr-big fit">${n(vol)}<span> lb</span></div>
    <p class="wr-p">moved over ${sets} set${sets === 1 ? '' : 's'}${mins ? ` in ${fmtMins(mins)}` : ''}.${delta ? ` ${Math.abs(delta)}% ${delta > 0 ? 'more' : 'less'} than last ${esc(name)}.` : ''}</p><div class="wr-hint">Tap to continue</div>` }];
  if (prs.length) S.push({ th: 'yellow', html: `<div class="wr-k">Personal records</div><div class="wr-big">${n(prs.length)}<span> PR${prs.length === 1 ? '' : 's'}</span></div><div class="wr-list big">${prs.slice(0, 6).map((p) => `<div><span>${esc(p.name)}</span><b>${fmtW(p.w)} × ${p.r}</b></div>`).join('')}</div>` });
  S.push({ th: 'paper', html: `<div class="wr-k">${esc(name)} · ${fmtDate(s.date)}</div>
    <div class="wr-sum"><button class="lcd" data-wr-act="time"><span>Time · edit</span><b>${mins == null ? 'Set' : fmtMins(mins)}</b></button><div class="lcd"><span>Sets</span><b>${sets}</b></div><div class="lcd"><span>Volume</span><b>${fmtInt(vol)} lb</b></div><div class="${prs.length ? 'yellow' : 'paper2'}"><span>PRs</span><b>${prs.length}</b></div></div>
    ${vs.length ? `<div class="wr-k" style="margin-top:6px">Stronger than last time on ${up.length} of ${vs.length}</div><div class="wr-list">${vs.slice(0, 5).map((v) => `<div><span>${esc(v.name)}</span><b>${v.d > 0.5 ? `+${v.d.toFixed(0) === '0' ? '1' : v.d.toFixed(0)}%` : v.d < -0.5 ? `−${Math.max(1, Math.round(-v.d))}%` : 'Same'}</b></div>`).join('')}</div>` : ''}
    <button class="wr-done" data-wr-close>Done</button>` });
  playStory(S, { label: 'Close summary', start: last ? S.length - 1 : 0, act: (a, close) => { if (a === 'time') { close(); setTimeout(editTime, 240); } } });
}
