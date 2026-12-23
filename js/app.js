import {
  state, save, replaceState, resetState, ymd, addDays, fmtDate, parseYmd, fmtW, e1rm, ex, day, doneSets, workingSets,
  sortedSessions, lastEntry, exerciseHistory, bests, suggestion, restFor, getSession, pruneDrafts, weeklyVolume, weekStart,
  bwSorted, bwRolling, sessionHasWork, sessionItems, rangeFor, prefillSets, sessionMinutes, fmtMins, fmtInt, sessionVolume, onSaveFailed, sum,
  inDeload, lighten, unlighten, lighterWeight,
} from './store.js';
import { MUSCLES } from './data.js';
import { mountFigure, figureSVG, FIGURE_KEYS, FIGURE_LABELS, figureNote } from './figures.js';
import { mountLineChart, sparkline } from './charts.js';
import * as nut from './nutrition.js';
import { MEALS } from './foods.js';
import { searchOnline, lookupBarcode } from './online.js';
import { getDetector, startCamera, stopCamera, scanLoop, setTorch, hasTorch, codeVariants } from './scanner.js';
import * as sync from './sync.js';
import * as push from './push.js';
import * as coach from './coach.js';
import { I } from './icons.js';
import { gripOf, gripSVG } from './grips.js';
import * as focus from './focus.js';
import { openRecap, openLatestRecap, maybeAutoRecap, recapWeeks, recapData } from './recap.js';
const recapWeeksLast7 = () => recapData(ymd(new Date()));

// ---------------------------------------------------------------- helpers
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;
const num = (v) => (v === '' || v == null || isNaN(+v) ? '' : +v);
const LEG_MUSCLES = new Set(['quads', 'hamstrings', 'glutes', 'calves']);
const sideWord = (e) => (LEG_MUSCLES.has(e.muscles?.[0]) ? 'leg' : 'arm');


export const APP_VERSION = 'v25';

// ---------------------------------------------------------------- UI state
const ui = { tab: 'today', dayId: null, progMode: 'exercises', weekOffset: 0, pickedToday: null };
const today = () => ymd();

function defaultDayId() {
  const t = today();
  // reopen the most recently active workout from today (there can be more than one)
  const last = (s) => Math.max(s.startedAt || 0, ...s.entries.flatMap((e) => e.sets.map((x) => x.ts || 0)));
  const started = state.sessions.filter((s) => s.date === t && sessionHasWork(s)).sort((a, b) => last(b) - last(a))[0];
  if (started) return started.dayId;
  const wd = parseYmd(t).getDay();
  return state.routine.find((d) => d.weekday === wd)?.id || null;
}

// ---------------------------------------------------------------- navigation
function setTab(tab) {
  ui.tab = tab; ui.bwDate = null; document.body.dataset.tab = tab;
  $$('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  render();
  window.scrollTo(0, 0);
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]:not(body)'); if (b) { haptic(8); setTab(b.dataset.tab); } });

function render() {
  const v = $('#view');
  v.style.animation = 'none'; void v.offsetWidth; v.style.animation = '';
  ({ today: renderToday, history: renderProgress, food: renderFood, body: renderBody, plan: renderPlan })[ui.tab]();
  focus.refresh();
}

// ---------------------------------------------------------------- feedback: haptics, sound, toasts, confetti
function haptic(ms = 12) { if (state.settings.vibrate && navigator.vibrate) try { navigator.vibrate(ms); } catch {} }
let actx = null;
function unlockAudio() {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // mix with your music, and stay quiet on silent
    if (actx.state === 'suspended') actx.resume();
    // play a silent buffer to unlock iOS
    const b = actx.createBuffer(1, 1, 22050); const s = actx.createBufferSource(); s.buffer = b; s.connect(actx.destination); s.start(0);
  } catch {}
}
document.addEventListener('pointerdown', unlockAudio, { once: true });
function chime() {
  if (!state.settings.sound || !actx) return;
  const t0 = actx.currentTime;
  [0, 0.18, 0.36].forEach((dt, i) => {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine'; o.frequency.value = i === 2 ? 1320 : 880;
    g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.35, t0 + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.16);
    o.connect(g).connect(actx.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.2);
  });
}

/** Short synthesized sounds: a click when a set lands, a rising run for a PR. */
function tone(freq, at, len, vol, type = 'triangle', to = freq) {
  const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + len + 0.02);
}
function sound(kind) {
  if (state.settings.taps === false || !actx) return;
  if (actx.state !== 'running') actx.resume();
  if (kind === 'set') { tone(170, 0, 0.11, 0.4, 'sine', 55); tone(2100, 0, 0.025, 0.08, 'square', 1200); }
  else if (kind === 'pr') [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, i === 3 ? 0.5 : 0.16, 0.16));
}

function toast(html, cls = '', ms = 2600) {
  const t = document.createElement('div'); t.className = `toast ${cls}`; t.innerHTML = html;
  $('#toasts').appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, ms);
}

/** Toast with an Undo button. */
function undoToast(msg, fn) {
  toast(`<span>${msg}</span><button class="undo">Undo</button>`, '', 5000);
  const t = $('#toasts').lastElementChild;
  $('.undo', t).onclick = () => { t.remove(); fn(); };
}

function confetti(x, y) {
  const colors = ['#DCC85A', '#D4704C', '#1B1D17', '#B9DC8F', '#565C50'];
  for (let i = 0; i < 28; i++) {
    const c = document.createElement('div'); c.className = 'confetti';
    c.style.background = colors[i % colors.length]; c.style.left = x + 'px'; c.style.top = y + 'px';
    document.body.appendChild(c);
    const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 110;
    c.animate([
      { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 40}px) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${Math.cos(a) * d * 1.1}px, ${Math.sin(a) * d + 90}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
    ], { duration: 1100 + Math.random() * 500, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => c.remove();
  }
}

// ---------------------------------------------------------------- month calendar
const monthStart = (d) => `${d.slice(0, 7)}-01`;
const addMonths = (m, n) => { const d = parseYmd(m); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7) + '-01'; };
/** Month grid (Mon-first). cell(d) returns { cls, html, attrs } for each in-month day. */
function monthGrid(month, cell) {
  const first = parseYmd(month), lead = (first.getDay() + 6) % 7;
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const head = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span class="cg-h">${x}</span>`).join('');
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span></span>';
  for (let i = 1; i <= days; i++) {
    const d = `${month.slice(0, 8)}${String(i).padStart(2, '0')}`; const c = cell(d) || {};
    cells += `<button class="cg-d ${c.cls || ''} ${d === today() ? 'today' : ''} ${d > today() ? 'future' : ''}" ${c.attrs || ''}><b>${i}</b>${c.html || ''}</button>`;
  }
  return `<div class="cg">${head}${cells}</div>`;
}
const monthNav = (month, attr) => `<div class="cg-nav"><button class="mini-btn" ${attr}="-1" aria-label="Previous month">${I.left}</button>
  <b class="grow">${parseYmd(month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</b>
  <button class="mini-btn" ${attr}="1" aria-label="Next month" ${addMonths(month, 1) > today() ? 'disabled' : ''}>${I.right}</button></div>`;

// ---------------------------------------------------------------- keyboard
// iOS keeps the layout viewport full-height when the keyboard opens and just covers the page.
// Track the keyboard's height so bottom sheets can sit above it.
if (window.visualViewport) {
  const vv = window.visualViewport, root = document.documentElement;
  const upd = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    root.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`);
    root.classList.toggle('kb-open', kb > 80);
  };
  vv.addEventListener('resize', upd); vv.addEventListener('scroll', upd); upd();
  // after the keyboard closes iOS can leave the page nudged; snap it back
  document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches?.('input,textarea')) { window.scrollTo(window.scrollX, window.scrollY); upd(); } }, 60));
}

// ---------------------------------------------------------------- sheets
function openSheet(html, onMount, onClose) {
  const wrap = document.createElement('div'); wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grabber"></div>${html}</div>`;
  $('#sheets').appendChild(wrap);
  document.body.style.overflow = 'hidden';
  const sheet = $('.sheet', wrap);
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    onClose?.();
    wrap.classList.add('closing'); sheet.classList.add('closing');
    setTimeout(() => { wrap.remove(); if (!$('#sheets').children.length && !focus.isOpen()) document.body.style.overflow = ''; }, 230);
  };
  $('.sheet-bg', wrap).addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  // swipe down to dismiss from the grabber area
  let sy = null;
  sheet.addEventListener('touchstart', (e) => { sy = sheet.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  sheet.addEventListener('touchmove', (e) => { if (sy == null) return; const dy = e.touches[0].clientY - sy; if (dy > 0 && sheet.scrollTop <= 0) sheet.style.transform = `translateY(${dy}px)`; }, { passive: true });
  sheet.addEventListener('touchend', (e) => { if (sy == null) return; const dy = e.changedTouches[0].clientY - sy; sheet.style.transform = ''; if (dy > 110) close(); sy = null; });
  onMount?.(sheet, close);
  return close;
}
/** Display number; leading zeros are faded, like an instrument readout ("02", "0:45"). */
const lcd = (txt) => { const t = String(txt); const m = t.match(/^([0:]*)(.+)$/); const lead = m && m[1].length < t.length ? m[1] : ''; return `<span class="lcd">${lead ? `<span class="dim">${lead}</span>` : ''}<span class="lit">${t.slice(lead.length)}</span></span>`; };
/** Glowing gradient progress pill; label sits in the unfilled track. */
const glowBar = (pct, label = '', cls = '') => { const w = Math.max(0, Math.min(1, pct)) * 100; return `<div class="cal-bar glow ${cls}"><div class="fill" style="width:${w}%;${w > 0 ? 'min-width:var(--h);' : 'opacity:0;'}"></div>${label ? `<span class="gb-label${w > 72 ? ' on-fill' : ''}">${label}</span>` : ''}</div>`; };
/** Lighten a hex color toward white by k (0..1). */
const tint = (hex, k) => '#' + [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(v + (255 - v) * k).toString(16).padStart(2, '0'); }).join('');
const sheetHead = (title, sub = '') => `<div class="sheet-head"><div class="grow"><h2>${title}</h2>${sub ? `<div class="muted small">${sub}</div>` : ''}</div><button class="close-x" data-close aria-label="Close">${I.x}</button></div>`;

function confirmSheet(title, msg, okLabel, onOk, danger = true) {
  openSheet(`${sheetHead(esc(title))}<p class="muted" style="margin:0 0 18px">${msg}</p>
    <div class="btn-row"><button class="btn secondary" data-close>Cancel</button><button class="btn ${danger ? 'danger' : ''}" id="ok">${okLabel}</button></div>`,
  (sh, close) => { $('#ok', sh).onclick = () => { close(); onOk(); }; });
}

// ---------------------------------------------------------------- rest timer
const TKEY = 'ironlog.timer';
let timer = JSON.parse(localStorage.getItem(TKEY) || 'null');
let timerInt = null;
function startTimer(sec, label, exId) {
  timer = { endAt: Date.now() + sec * 1000, total: sec, label, exId, alerted: false };
  localStorage.setItem(TKEY, JSON.stringify(timer));
  tickTimer(); ensureTimerLoop();
}
function adjustTimer(d) {
  if (!timer) return;
  timer.endAt += d * 1000; timer.total = Math.max(5, timer.total + d);
  if (timer.endAt > Date.now()) timer.alerted = false;
  localStorage.setItem(TKEY, JSON.stringify(timer)); tickTimer();
}
function stopTimer() { timer = null; localStorage.removeItem(TKEY); tickTimer(); }
function ensureTimerLoop() { if (!timerInt) timerInt = setInterval(tickTimer, 250); }
function tickTimer() {
  const el = $('#timer');
  if (!timer) { el.hidden = true; clearInterval(timerInt); timerInt = null; focus.tickRest(null); return; }
  const left = (timer.endAt - Date.now()) / 1000;
  if (left <= 0 && !timer.alerted) {
    timer.alerted = true; localStorage.setItem(TKEY, JSON.stringify(timer));
    if (left > -3) { chime(); if (state.settings.vibrate && navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 300]); }
  }
  if (left < -12) { stopTimer(); return; }
  const done = left <= 0; focus.tickRest(timer, left);
  if (el.hidden || el.dataset.done !== String(done)) {
    el.hidden = false; el.dataset.done = String(done);
    el.className = 'timer' + (done ? ' done' : '');
    el.innerHTML = `<button class="grow" data-t="full" aria-label="Show the timer full screen"><div class="tlabel">${done ? 'Rest over — next set' : `Rest · ${esc(timer.label)}`}</div><div class="time"></div></button>
      ${done ? '' : '<button class="tbtn" data-t="-15">−15</button><button class="tbtn" data-t="15">+15</button>'}
      <button class="tbtn" data-t="x" aria-label="Dismiss timer">${done ? 'Done' : 'Skip'}</button><div class="bar"></div>`;
  }
  $('.time', el).innerHTML = lcd(done ? '0:00' : fmtClock(Math.ceil(left)));
  $('.bar', el).style.width = `${done ? 100 : Math.min(100, (1 - left / timer.total) * 100)}%`;
}
$('#timer').addEventListener('click', (e) => {
  const b = e.target.closest('[data-t]'); if (!b) return;
  haptic(8);
  if (b.dataset.t === 'full') focus.openRest(); else if (b.dataset.t === 'x') stopTimer(); else adjustTimer(+b.dataset.t);
});
if (timer) ensureTimerLoop();

// ---------------------------------------------------------------- wake lock
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && state.settings.wakeLock !== false && 'wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch {}
}

// ================================================================= TODAY
function currentSession() {
  if (!ui.dayId || !day(ui.dayId)) return null;
  const s = getSession(today(), ui.dayId);
  pruneDrafts(s.id);
  return s;
}

/** The latest logged workout of a plan day since Monday, or null. */
const doneThisWeek = (dayId) => sortedSessions().filter((s) => s.dayId === dayId && s.date >= weekStart(today()) && s.date <= today() && sessionHasWork(s)).at(-1) || null;
/** Plan days scheduled earlier this week that haven't been done yet, oldest first. */
function missedDays() {
  const from = weekStart(today()), out = [];
  for (let dt = from; dt < today(); dt = addDays(dt, 1)) for (const d of state.routine) if (d.weekday === parseYmd(dt).getDay() && !doneThisWeek(d.id)) out.push(d);
  return out;
}

function renderToday() {
  if (ui.pickedToday !== today()) { ui.dayId = defaultDayId(); ui.pickedToday = today(); ui.again = null; }
  const t = today(); const wd = parseYmd(t).getDay();
  const d = ui.dayId ? day(ui.dayId) : null;
  // already done earlier this week: show that workout instead of a blank copy for today
  const prev = d && ui.again !== d.id ? doneThisWeek(d.id) : null, past = prev && prev.date !== t ? prev : null;
  const s = past ? null : currentSession();
  save();
  const missed = missedDays();
  const chipSub = (r) => { const x = doneThisWeek(r.id); return x ? `${I.check}${WD[parseYmd(x.date).getDay()]}` : missed.includes(r) ? 'To do' : r.weekday != null ? WD[r.weekday] : 'Any day'; };

  const chips = state.routine.map((r) => `<button class="day-chip ${r.id === ui.dayId ? 'on' : ''}" data-day="${r.id}"><b>${esc(r.name)}</b><small>${chipSub(r)}${r.weekday === wd ? '<span class="dot"></span>' : ''}</small></button>`).join('')
    + `<button class="day-chip ${!ui.dayId ? 'on' : ''}" data-day=""><b>Rest</b><small>Off day</small></button>`;

  let body = '';
  if (past) {
    const sets = past.entries.reduce((n, e) => n + workingSets(e).length, 0), mins = sessionMinutes(past), todo = missed.find((x) => x.id !== d.id);
    body = `<div class="card summary"><span class="lcd-k">Done ${WDL[parseYmd(past.date).getDay()]}</span>
        <div class="sum-line" style="margin:10px 0 0"><div class="sum-big">${lcd(String(sets).padStart(2, '0'))}<span class="of">sets</span></div><div class="sum-side">${mins == null ? '' : fmtMins(mins)}<span>${fmtInt(sessionVolume(past))} lb</span></div></div>
        <button class="go-btn" data-past="${past.id}">See or edit it${I.right}</button></div>
      ${todo ? `<button class="btn" data-day="${todo.id}" style="margin-bottom:10px">Do ${esc(todo.name)} today</button>` : ''}
      <button class="btn secondary" data-again="${d.id}">Do ${esc(d.name)} again today</button>`;
  } else if (!d && missed.length) {
    const m = missed[0];
    body = `<div class="card rest-hero"><h2>${esc(m.name)} is still to do</h2><p class="muted" style="margin:0 0 18px">It was planned for ${WDL[m.weekday]}. You can do it today instead.</p>
      <button class="btn" data-day="${m.id}">Do ${esc(m.name)} today</button><div class="muted small" style="margin-top:12px">Or take today as your rest day.</div></div>`;
  } else if (!d) {
    const next = nextScheduled(t);
    body = `<div class="card rest-hero"><div class="big">${I.moon}</div><h2>Rest day</h2><p class="muted" style="margin:0 0 18px">Recovery is where the growth happens. Eat your ${fmtInt(state.settings.nutrition.cal)} and hit your protein.</p>
      ${next ? `<button class="btn" data-day="${next.d.id}">Train ${esc(next.d.name)} anyway</button><div class="muted small" style="margin-top:12px">Next scheduled: <b style="color:var(--text)">${esc(next.d.name)}</b> · ${WDL[next.d.weekday]}</div>` : ''}</div>`;
  } else {
    const light = inDeload(t) ? `<div class="card notice"><div class="grow"><b>Lighter week</b><span>Weights are set about 10% down until ${fmtDate(state.deload.to, { weekday: 'long' })}. Back to normal after that.</span></div><button class="apply" id="deload-end">End it</button></div>` : '';
    body = light + summaryCard(s, d) + sessionItems(s).map((row, i) => exCard(s, row, i)).join('') +
      `<button class="ghost" id="addtoday" style="width:100%;height:52px;margin-bottom:12px">+ Add exercise to today</button>` +
      `<button class="btn ${sessionHasWork(s) ? '' : 'secondary'}" id="finish">${s.finishedAt ? 'View summary' : 'Finish workout'}</button>`;
  }

  $('#view').innerHTML = `
    <div class="hdr"><div><div class="eyebrow">${WDL[wd]} · ${fmtDate(t)}</div><h1>${d ? esc(d.name) : 'Rest day'}</h1>
      ${d && s ? (() => { const rows = sessionItems(s); const sw = rows.filter((r) => r.sub || r.added).length; return `<div class="sub">${rows.length} exercises · ${rows.reduce((a, r) => a + +r.item.sets, 0)} working sets${sw ? ` · ${sw} changed today` : ''}</div>`; })() : ''}</div></div>
    <div class="days">${chips}</div>${body}`;
  const on = $('.day-chip.on'); on?.scrollIntoView({ inline: 'center', block: 'nearest' });
  keepAwake(!!(s && s.startedAt && !s.finishedAt));
}

function nextScheduled(from) {
  for (let i = 1; i <= 7; i++) {
    const dt = addDays(from, i); const wd = parseYmd(dt).getDay();
    const d = state.routine.find((r) => r.weekday === wd); if (d) return { d, date: dt };
  }
  return null;
}

function summaryCard(s, d) {
  const total = s.entries.reduce((a, e) => a + e.sets.filter((x) => !x.warmup).length, 0);
  const done = s.entries.reduce((a, e) => a + workingSets(e).length, 0);
  const vol = sessionVolume(s);
  const prs = s.entries.reduce((a, e) => a + e.sets.filter((x) => x.done && x.pr).length, 0);
  const pct = total ? done / total : 0, work = sessionHasWork(s), mins = sessionMinutes(s), N = 40, lit = Math.round(pct * N);
  const ticks = Array.from({ length: N }, (_, i) => `<i class="${i < lit ? 'on' : ''}"></i>`).join('');
  return `<div class="card summary" id="summary">
    <div class="sum-line"><div class="sum-big">${lcd(String(done).padStart(2, '0'))}<span class="of">/${total} sets</span></div>
      ${work ? `<button class="sum-side" data-dur>${mins == null ? 'Set time' : fmtMins(mins)}<span>${fmtInt(vol)} lb${prs ? ` · ${prs} PR${prs === 1 ? '' : 's'}` : ''}</span></button>` : ''}</div>
    <div class="tuner">${ticks}</div>
    <button class="go-btn" id="gofocus">${s.finishedAt ? 'Open workout' : work ? 'Continue workout' : 'Start workout'}${I.right}</button></div>`;
}

function exCard(s, row, idx) {
  const { item, entry } = row;
  const e = ex(item.exId);
  const last = lastEntry(item.exId, s.id);
  const work = entry.sets.filter((x) => !x.warmup);
  const complete = work.length > 0 && work.every((x) => x.done);
  const sug = item.repMax && !entry.deload && (last || !complete) ? suggestion(item, e, last) : null;
  const stalled = !entry.deload && !complete && sug?.kind !== 'plan' && coach.isStalled(item.exId, item, s.id);
  const side = sideWord(e);
  let n = 0;
  const rows = entry.sets.map((x, i) => {
    const tag = x.warmup ? 'W' : ++n;
    return `<div class="set ${x.done ? 'done' : ''}" data-i="${i}">
      <button class="set-tag ${x.warmup ? 'wu' : ''}" data-act="warm" aria-label="Toggle warm-up">${tag}</button>
      <input class="num-in" data-f="w" inputmode="decimal" enterkeyhint="next" value="${x.w === '' ? '' : fmtW(x.w)}" placeholder="lb" aria-label="Weight">
      <input class="num-in" data-f="r" inputmode="numeric" pattern="[0-9]*" enterkeyhint="done" value="${x.r === '' ? '' : x.r}" placeholder="${item.repMax || 'reps'}" aria-label="Reps">
      <button class="check" data-act="log" aria-label="Log set">${I.check}</button>
      ${x.done && x.pr ? '<span class="pr-badge">PR</span>' : ''}
    </div>`;
  }).join('');
  const lastTxt = last ? doneSets(last.entry).map((x) => `${x.warmup ? '<span class="k">' : ''}${fmtW(x.w)}×${x.r}${x.warmup ? '</span>' : ''}`).join(', ') : '';
  const sugHTML = sug ? `<div class="target ${sug.kind === 'up' ? 'up' : ''}"><div class="t-ico">${sug.kind === 'up' ? I.up : I.target}</div><div class="grow"><b>${esc(sug.headline)}</b><span>${esc(sug.detail)}</span></div>${sug.weight != null && entry.sets.some((x) => !x.done && !x.warmup) ? '<button class="apply" data-act="apply">Apply</button>' : ''}</div>` : '';
  const lightHTML = entry.deload ? `<div class="target"><div class="t-ico">${I.down}</div><div class="grow"><b>Lighter session</b><span>About 10% down, ${item.repMin} easy reps. Stop well short of failure.</span></div>${inDeload(s.date) ? '' : '<button class="apply" data-act="unlight">Undo</button>'}</div>`
    : stalled ? `<div class="target stall"><div class="t-ico">${I.down}</div><div class="grow"><b>Stalled for ${coach.STALL_N} sessions</b><span>Try a lighter day at ${fmtW(lighterWeight(Math.max(0, ...workingSets(last.entry).map((x) => x.w))))} lb, then push again next time.</span></div><button class="apply" data-act="light">Go lighter</button></div>` : '';
  const notes = [e.note && `<b>${esc(e.note)}</b>`, entry.note && `Today: ${esc(entry.note)}`, last?.entry.note && `Last time: ${esc(last.entry.note)}`].filter(Boolean);
  return `<section class="card ex ${complete ? 'complete' : ''}" data-ex="${item.exId}">
    <div class="ex-head"><button class="thumb" data-act="howto" aria-label="How to do ${esc(e.name)}">${figureSVG(e.illus, 0.5)}${complete ? `<i>${I.check}</i>` : ''}</button>
      <div class="grow"><div class="ex-title">${esc(e.name)}</div><div class="ex-meta">${item.sets} × ${item.repMin}–${item.repMax}${e.perSide ? ` per ${side}` : ''} · rest ${fmtClock(restFor(e))}</div>
        ${row.sub ? `<div class="swap-tag">In place of ${esc(ex(row.sub)?.name || row.sub)} · today</div>` : row.added ? '<div class="swap-tag">+ Added today</div>' : ''}</div>
      <button class="mini-btn" data-act="menu" aria-label="Exercise options">${I.more}</button></div>
    ${notes.length ? `<button class="note-line" data-act="note">${I.edit}<span>${notes.join('<br>')}</span></button>` : ''}
    ${last || sug ? `<div class="last">${last ? `<div><span class="k">Last · ${fmtDate(last.session.date)}</span> <span class="sets">${lastTxt}</span>${e.perSide ? ` <span class="k">/${side}</span>` : ''}</div>` : ''}${lightHTML}${sugHTML}</div>` : ''}
    <div class="sets-h"><span>Set</span><span>lb${e.equipment === 'dumbbell' ? ' / DB' : ''}</span><span>Reps${e.perSide ? ` / ${side}` : ''}</span><span></span></div>
    ${rows}
    ${entry.next ? `<button class="next-line" data-act="next">${I.target}<span class="grow">Next time: <b>${fmtW(entry.next.w)} lb × ${entry.next.rMin}${entry.next.rMax > entry.next.rMin ? `–${entry.next.rMax}` : '+'}</b></span><span class="muted">Edit</span></button>` : ''}
    <button class="add-set" data-act="add">+ Add set</button>
  </section>`;
}

function rerenderCard(exId) {
  focus.refresh();
  const s = currentSession(); const d = day(ui.dayId);
  const card = $(`[data-ex="${exId}"]`); if (!card) return render();
  const rows = sessionItems(s); const idx = rows.findIndex((r) => r.entry.exId === exId);
  if (idx < 0) return render();
  card.outerHTML = exCard(s, rows[idx], idx);
  const sum = $('#summary'); if (sum) sum.outerHTML = summaryCard(s, d);
  const fin = $('#finish'); if (fin) fin.className = `btn ${sessionHasWork(s) ? '' : 'secondary'}`;
}

// --- Today interactions (event delegation)
$('#view').addEventListener('click', (e) => {
  if (ui.tab !== 'today') return;
  const pastBtn = e.target.closest('[data-past]'); if (pastBtn) return openSessionDetail(pastBtn.dataset.past);
  const again = e.target.closest('[data-again]'); if (again) { ui.again = again.dataset.again; haptic(8); return render(); }
  const dayBtn = e.target.closest('[data-day]');
  if (dayBtn) { haptic(8); ui.dayId = dayBtn.dataset.day || null; render(); return; }
  if (e.target.closest('#gofocus')) return focus.openFocus();
  if (e.target.closest('#finish')) return finishWorkout();
  if (e.target.closest('#deload-end')) return endLighterWeek();
  if (e.target.closest('#addtoday')) return addToToday();
  if (e.target.closest('[data-dur]')) return editDuration(currentSession(), render);
  const act = e.target.closest('[data-act]'); if (!act) return;
  const card = act.closest('[data-ex]'); const exId = card.dataset.ex;
  const s = currentSession(); const entry = s.entries.find((x) => x.exId === exId);
  const row = act.closest('.set'); const i = row ? +row.dataset.i : -1;
  switch (act.dataset.act) {
    case 'howto': return openHowTo(exId);
    case 'menu': return openExerciseActions(exId);
    case 'note': return openNotes(exId);
    case 'plates': return openPlates(exId);
    case 'light': lighten(entry, todayRow(exId).item, s.id); haptic(10); break;
    case 'unlight': unlighten(entry, todayRow(exId).item, s.id); haptic(6); break;
    case 'next': return openNextTarget(exId);
    case 'warm': entry.sets[i].warmup = !entry.sets[i].warmup; haptic(6); break;
    case 'add': addSet(exId); break;
    case 'apply': applyTarget(exId); break;
    case 'log': return logSet(s, entry, i, row);
  }
  save(); rerenderCard(exId);
});

$('#view').addEventListener('input', (e) => {
  const inp = e.target.closest('.num-in[data-f]'); if (!inp || ui.tab !== 'today') return;
  const exId = inp.closest('[data-ex]').dataset.ex; const i = +inp.closest('.set').dataset.i;
  const entry = currentSession().entries.find((x) => x.exId === exId);
  entry.sets[i][inp.dataset.f] = num(inp.value.replace(',', '.'));
  save();
});
$('#view').addEventListener('focusin', (e) => { const inp = e.target.closest('.num-in'); if (inp) setTimeout(() => inp.select(), 0); });
$('#view').addEventListener('keydown', (e) => {
  const inp = e.target.closest('.num-in[data-f]'); if (!inp || e.key !== 'Enter') return;
  e.preventDefault();
  if (inp.dataset.f === 'w') inp.closest('.set').querySelector('[data-f="r"]').focus(); else inp.blur();
});

function addSet(exId) {
  const entry = todayRow(exId).entry, lw = entry.sets.filter((x) => !x.warmup).at(-1) || entry.sets.at(-1);
  entry.sets.push({ w: lw?.w ?? '', r: lw?.r ?? '', warmup: false, done: false }); haptic(6); save();
}
/** Remove the last set that isn't done yet (or the last one, if all are). */
function removeSet(exId) {
  const sets = todayRow(exId).entry.sets; let k = sets.findLastIndex((x) => !x.done); if (k < 0) k = sets.length - 1;
  if (k >= 0) sets.splice(k, 1); haptic(6); save(true);
}
/** Fill the sets still to do with the suggested weight and reps. */
function applyTarget(exId) {
  const s = currentSession(), { item, entry } = todayRow(exId), sug = suggestion(item, ex(exId), lastEntry(exId, s.id));
  let j = 0;
  for (const x of entry.sets) if (!x.warmup) { if (!x.done) { x.w = sug.weight; x.r = sug.reps[j] ?? sug.reps.at(-1); } j++; }
  while (j < item.sets) { entry.sets.push({ w: sug.weight, r: sug.reps[j] ?? item.repMin, warmup: false, done: false }); j++; }
  haptic(10); save(); toast(`Target applied · ${fmtW(sug.weight)} lb`);
}

/** Record a set, check it for a PR, and start the rest timer. Returns null if it can't be logged, else { pr }. */
function commitSet(s, entry, i, w, r) {
  const x = entry.sets[i], e = ex(entry.exId);
  if (r === '' || r == null || r <= 0) { toast('Enter reps first'); return null; }
  Object.assign(x, { w: w === '' || w == null ? 0 : w, r, done: true, ts: Date.now() });
  s.startedAt ||= Date.now(); s.finishedAt = null;
  let pr = null; // needs earlier history to count
  if (!x.warmup && x.w > 0) {
    const b = bests(entry.exId, x), e1 = e1rm(x.w, x.r), base = { name: e.name, w: x.w, r: x.r, e1 };
    if (b.best1 > 0) pr = x.w > b.bestW ? { ...base, kind: 'weight', prev: b.bestW } : e1 > b.best1 + 0.05 ? { ...base, kind: 'e1rm', prev: b.best1 } : null;
  }
  x.pr = !!pr;
  save(); haptic(pr ? 30 : 14); if (!pr) sound('set');
  if (s.entries.some((en) => en.sets.some((y) => !y.done))) startTimer(restFor(e, x), e.name, entry.exId); else stopTimer();
  keepAwake(true);
  return { pr };
}
function unlogSet(entry, i) { const x = entry.sets[i]; x.done = false; x.pr = false; save(); }

function logSet(s, entry, i, row) {
  if (entry.sets[i].done) { unlogSet(entry, i); rerenderCard(entry.exId); return; }
  // read live values from the inputs (in case of pending input events)
  const w = num(row.querySelector('[data-f="w"]').value.replace(',', '.')), r = num(row.querySelector('[data-f="r"]').value);
  const res = commitSet(s, entry, i, w, r); if (!res) { row.querySelector('[data-f="r"]').focus(); return; }
  rerenderCard(entry.exId);
  const newRow = $(`[data-ex="${entry.exId}"] .set[data-i="${i}"]`);
  newRow?.classList.add('pop', 'flash');
  if (res.pr) { const b = newRow.querySelector('.check').getBoundingClientRect(); focus.showPR(res.pr, b.left + b.width / 2, b.top + b.height / 2); }
  // all sets in this exercise done → gentle scroll to the next card
  const work = entry.sets.filter((y) => !y.warmup);
  if (work.length && work.every((y) => y.done)) {
    const next = $(`[data-ex="${entry.exId}"]`)?.nextElementSibling;
    if (next?.matches('.ex')) setTimeout(() => next.scrollIntoView({ behavior: 'smooth', block: 'start' }), 600);
  }
}

function finishWorkout(last = false) {
  const s = currentSession();
  if (!sessionHasWork(s)) { toast('Log at least one set first'); return; }
  if (!s.finishedAt) s.finishedAt = Date.now();
  if (!s.startedAt) { const ts = s.entries.flatMap((e) => e.sets.filter((x) => x.done && x.ts).map((x) => x.ts)); if (ts.length) s.startedAt = Math.min(...ts); }
  save(true); keepAwake(false); stopTimer(); focus.closeRest();
  render();
  focus.finishStory(s, { last: last === true, editTime: () => editDuration(s, () => finishWorkout(true)) });
  if (!s.celebrated) { s.celebrated = true; save(); sound('pr'); setTimeout(() => confetti(innerWidth / 2, innerHeight / 3), 300); }
}

/** Manually set how long a workout took. durationMin = null means "work it out from the set times". */
function editDuration(s, after) {
  const cur = sessionMinutes(s);
  const h = cur == null ? '' : Math.floor(cur / 60), m = cur == null ? '' : cur % 60;
  openSheet(`${sheetHead('Workout length', `${esc(day(s.dayId)?.name || 'Workout')} · ${fmtDate(s.date, { weekday: 'short', month: 'short', day: 'numeric' })}`)}
    <div class="chips" style="margin:0 0 14px">${[45, 60, 75, 90, 105, 120].map((x) => `<button class="chip" data-q="${x}" style="font-size:14px;padding:9px 14px">${fmtMins(x)}</button>`).join('')}</div>
    <div class="grid2"><label class="field"><span>Hours</span><input class="input" id="du-h" inputmode="numeric" value="${h}" placeholder="1"></label>
      <label class="field"><span>Minutes</span><input class="input" id="du-m" inputmode="numeric" value="${m}" placeholder="10"></label></div>
    <button class="btn" id="du-save">Save</button>
    ${s.durationMin != null ? '<div class="spacer"></div><button class="btn secondary sm" id="du-auto">Use the automatic time</button>' : ''}`,
  (sh, close) => {
    $$('[data-q]', sh).forEach((b) => b.onclick = () => { const x = +b.dataset.q; $('#du-h', sh).value = Math.floor(x / 60); $('#du-m', sh).value = x % 60; });
    $('#du-save', sh).onclick = () => {
      const total = (+$('#du-h', sh).value || 0) * 60 + (+$('#du-m', sh).value || 0);
      if (total < 1 || total > 600) { toast('Enter a time between 1 minute and 10 hours'); return; }
      s.durationMin = total; save(true); close(); toast(`Saved · ${fmtMins(total)}`); setTimeout(after, 240);
    };
    $('#du-auto', sh)?.addEventListener('click', () => { s.durationMin = null; save(true); close(); setTimeout(after, 240); });
  });
}

// ================================================================= TODAY: swap / add / remove / next target
function todayRow(exId) { return sessionItems(currentSession()).find((r) => r.entry.exId === exId); }

function openExerciseActions(exId) {
  const s = currentSession(); const row = todayRow(exId); if (!row) return;
  const e = ex(exId), slot = row.sub || (row.plan && row.plan.exId), canSide = e.perSide || !['barbell', 'bodyweight'].includes(e.equipment);
  const opt = (id, icon, t, sub, cls = '') => `<button class="list-row ${cls}" data-a="${id}"><div class="mini-btn">${icon}</div><div class="grow"><div class="t">${t}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div></button>`;
  openSheet(`${sheetHead(esc(e.name), row.sub ? `Swapped in for ${esc(ex(row.sub).name)} today` : row.added ? 'Added just for today' : `${esc(day(s.dayId).name)} plan exercise`)}
    <div class="card flat">
      ${opt('howto', I.play, 'How to do it', 'Animation, form cues, common mistakes')}
      ${slot ? opt('swap', I.swap, 'Swap exercise', `Today only — your ${esc(day(s.dayId).name)} plan stays the same`) : ''}
      ${row.sub ? opt('restore', I.left, `Back to ${esc(ex(row.sub).name)}`, 'Undo today’s swap') : ''}
      ${opt('note', I.edit, 'Notes', 'Seat height, grip, how it felt')}
      ${opt('plates', I.disc, coach.barOf(e) != null ? 'Plates & warm-up' : 'Warm-up sets', 'What to load, and ramp-up sets')}
      ${opt('rm', I.minus, 'Remove a set', 'Takes off the last set not done yet')}
      ${canSide ? opt('side', I.side, e.perSide ? `Counted per ${sideWord(e)}` : `Count per ${sideWord(e)}`, e.perSide ? 'Volume counts both sides. Tap to turn off.' : 'For one side at a time: volume counts both') : ''}
      ${row.entry.deload ? '' : opt('light', I.down, 'Go lighter today', 'About 10% less weight, easy reps')}
      ${opt('next', I.target, entry0(row).next ? 'Edit next-time target' : 'Set next-time target', 'Shows as your target next session')}
      ${row.sub ? opt('perm', I.check, 'Make this swap permanent', `Replace ${esc(ex(row.sub).name)} in the plan`) : ''}
      ${row.added ? opt('addplan', I.plus, `Add to ${esc(day(s.dayId).name)} plan`, 'Keep it in this day from now on') : ''}
      ${!row.sub && !row.added ? opt('plan', I.edit, 'Edit in plan', 'Sets, rep range, rest, weight jump') : ''}
      ${opt('remove', I.trash, 'Skip today', 'Remove it from today’s workout', 'del')}
    </div>`,
  (sh, close) => {
    $$('[data-a]', sh).forEach((b) => b.onclick = () => {
      const a = b.dataset.a; close();
      setTimeout(() => {
        if (a === 'swap') swapExercise(exId);
        else if (a === 'howto') openHowTo(exId);
        else if (a === 'rm') { removeSet(exId); rerenderCard(exId); }
        else if (a === 'side') { e.perSide = !e.perSide; save(true); rerenderCard(exId); }
        else if (a === 'note') openNotes(exId);
        else if (a === 'plates') openPlates(exId);
        else if (a === 'light') { lighten(row.entry, row.item, s.id); save(true); rerenderCard(exId); toast(row.entry.deload ? 'Lighter session set' : 'Log this exercise once first'); }
        else if (a === 'restore') restoreSlot(exId);
        else if (a === 'next') openNextTarget(exId);
        else if (a === 'plan') openItemEditor(s.dayId, exId);
        else if (a === 'perm') makeSwapPermanent(exId);
        else if (a === 'addplan') { const it = { exId, ...row.item }; day(s.dayId).items.push(it); delete row.entry.added; delete row.entry.plan; save(true); render(); toast(`Added to ${esc(day(s.dayId).name)}`); }
        else if (a === 'remove') skipToday(exId);
      }, 240);
    });
  });
}
const entry0 = (row) => row.entry;

function swapExercise(exId) {
  const s = currentSession(); const row = todayRow(exId);
  const slot = row.sub || row.plan.exId; const slotItem = day(s.dayId).items.find((it) => it.exId === slot);
  const inToday = s.entries.map((x) => x.exId);
  openExercisePicker('Swap for…', `Replacing ${esc(ex(exId).name)} today only`, inToday.filter((x) => x !== slot), (newId) => {
    const at = s.entries.indexOf(row.entry);
    const keep = doneSets(row.entry).length > 0;
    if (keep) { delete row.entry.sub; row.entry.added = true; row.entry.plan = row.item; } // keep sets already logged
    else s.entries.splice(at, 1);
    s.entries = s.entries.filter((x) => !(x.exId === slot && !doneSets(x).length)); // drop untouched plan entry
    if (newId !== slot) {
      const plan = rangeFor(newId, slotItem);
      const ne = { exId: newId, sub: slot, plan, sets: prefillSets({ exId: newId, ...plan }, s.id) };
      if (inDeload(s.date)) lighten(ne, plan, s.id);
      s.entries.splice(keep ? at + 1 : at, 0, ne);
    }
    save(true); render(); haptic(12);
    toast(newId === slot ? `Back to ${esc(ex(slot).name)}` : `Swapped in ${esc(ex(newId).name)} · today only`);
  });
}

function restoreSlot(exId) {
  const s = currentSession(); const row = todayRow(exId); const slot = row.sub;
  const go = () => {
    const at = s.entries.indexOf(row.entry);
    if (doneSets(row.entry).length) { delete row.entry.sub; row.entry.added = true; row.entry.plan = row.item; }
    else s.entries.splice(at, 1);
    s.skipped = (s.skipped || []).filter((x) => x !== slot);
    const it = day(s.dayId).items.find((x) => x.exId === slot);
    s.entries.splice(Math.max(0, at), 0, { exId: slot, sets: prefillSets(it, s.id) });
    save(true); render(); toast(`Back to ${esc(ex(slot).name)}`);
  };
  go();
}

function makeSwapPermanent(exId) {
  const s = currentSession(); const row = todayRow(exId); const d = day(s.dayId);
  confirmSheet('Make swap permanent?', `${esc(ex(exId).name)} replaces ${esc(ex(row.sub).name)} in ${esc(d.name)} from now on (${row.item.sets} × ${row.item.repMin}–${row.item.repMax}). Your history is kept.`, 'Replace in plan', () => {
    const it = d.items.find((x) => x.exId === row.sub);
    it.exId = exId; it.sets = row.item.sets; it.repMin = row.item.repMin; it.repMax = row.item.repMax;
    delete row.entry.sub; delete row.entry.plan;
    save(true); render(); toast('Plan updated');
  }, false);
}

function skipToday(exId) {
  const s = currentSession(); const row = todayRow(exId);
  const go = () => {
    s.entries = s.entries.filter((x) => x !== row.entry);
    const slot = row.sub || (row.plan && row.plan.exId);
    if (slot) s.skipped = [...new Set([...(s.skipped || []), slot])];
    save(true); render(); toast(`Skipped ${esc(ex(exId).name)} today`);
  };
  if (doneSets(row.entry).length) confirmSheet('Skip and delete sets?', `You've logged ${doneSets(row.entry).length} set(s) of ${esc(ex(exId).name)} today. They'll be deleted.`, 'Delete', go);
  else go();
}

function addToToday() {
  const s = currentSession(); const d = day(s.dayId);
  openExercisePicker('Add to today', `Just for this ${esc(d.name)} session`, s.entries.map((x) => x.exId), (exId) => {
    if ((s.skipped || []).includes(exId)) { s.skipped = s.skipped.filter((x) => x !== exId); getSession(s.date, s.dayId); }
    else {
      const plan = rangeFor(exId);
      const ne = { exId, added: true, plan, sets: prefillSets({ exId, ...plan }, s.id) };
      if (inDeload(s.date)) lighten(ne, plan, s.id);
      s.entries.push(ne);
    }
    save(true); render(); toast(`Added ${esc(ex(exId).name)}`);
    setTimeout(() => $(`[data-ex="${exId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  });
}

// ================================================================= NOTES, PLATES & WARM-UP, LIGHTER WEEK
function openNotes(exId) {
  const e = ex(exId), entry = todayRow(exId).entry;
  openSheet(`${sheetHead('Notes', esc(e.name))}
    <label class="field"><span>Always show</span><input class="input" id="nt-e" maxlength="200" value="${esc(e.note || '')}" placeholder="e.g. Seat 4, close grip"></label>
    <label class="field"><span>Just today</span><textarea class="input area" id="nt-t" rows="3" maxlength="500" placeholder="e.g. Left shoulder felt off">${esc(entry.note || '')}</textarea></label>
    <p class="muted small" style="margin-top:0">Today’s note shows up again next time you do this exercise. It’s kept once you log a set.</p>
    <button class="btn" id="nt-save">Save</button>`,
  (sh, close) => { $('#nt-save', sh).onclick = () => {
    const a = $('#nt-e', sh).value.trim(), b = $('#nt-t', sh).value.trim();
    if (a) e.note = a; else delete e.note;
    if (b) entry.note = b; else delete entry.note;
    save(true); close(); rerenderCard(exId); toast('Note saved');
  }; });
}

const BARS = [['45', 'Barbell · 45 lb'], ['35', 'Light bar · 35 lb'], ['25', 'EZ / short bar · 25 lb'], ['15', 'Training bar · 15 lb'], ['0', 'Plates only, no bar'], ['', 'Not plate-loaded']];
function openPlates(exId) {
  const s = currentSession(), entry = todayRow(exId).entry, e = ex(exId);
  const w0 = entry.sets.find((x) => !x.warmup && !x.done && x.w)?.w || Math.max(0, ...entry.sets.filter((x) => !x.warmup).map((x) => +x.w || 0));
  openSheet(`${sheetHead(coach.barOf(e) != null ? 'Plates & warm-up' : 'Warm-up sets', esc(e.name))}
    <div class="srv"><button class="step" data-st="-5" aria-label="5 lb less">−</button><input class="num-in grow" id="pl-w" inputmode="decimal" value="${w0 || ''}" placeholder="lb" aria-label="Working weight"><button class="step" data-st="5" aria-label="5 lb more">+</button></div>
    <label class="field" style="margin-top:14px"><span>Loaded with</span><select class="input" id="pl-bar">${BARS.map(([v, l]) => `<option value="${v}" ${String(coach.barOf(e) ?? '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div id="pl-out"></div>
    <button class="btn" id="pl-add">Add warm-up sets</button>`,
  (sh, close) => {
    const val = () => +$('#pl-w', sh).value.replace(',', '.') || 0;
    const side = (w) => { const p = coach.platesFor(w, coach.barOf(e)); return p.under ? '' : p.per.length ? `${p.per.join(' + ')} per side` : coach.barOf(e) ? 'empty bar' : ''; };
    const draw = () => {
      const w = val(), bar = coach.barOf(e), ramp = coach.warmupRamp(w, e); let plates = '';
      if (bar != null && w > 0) {
        const p = coach.platesFor(w, bar);
        plates = p.under ? `<div class="plates-msg">That’s lighter than the ${bar} lb bar.</div>` : `<div class="plates"><i class="sleeve"></i>${p.per.map((x) => `<span class="plate p${String(x).replace('.', '_')}">${x}</span>`).join('')}<i class="sleeve end"></i></div>
          <div class="plates-msg"><b>${p.per.length ? `${p.per.join(' + ')} on each side` : 'Just the bar'}</b>${p.off ? `<br>${fmtW(p.off)} lb short: standard plates can’t make ${fmtW(w)} exactly.` : ''}</div>`;
      }
      $('#pl-out', sh).innerHTML = `${plates}${ramp.length ? `<div class="section-title">Warm-up ramp</div><div class="card flat">${ramp.map((x) => `<div class="list-row"><div class="grow"><div class="t">${fmtW(x.w)} lb × ${x.r}</div>${bar != null && side(x.w) ? `<div class="s">${side(x.w)}</div>` : ''}</div></div>`).join('')}</div>` : `<p class="muted small" style="text-align:center">${w ? 'Light enough to start without a ramp.' : 'Enter your working weight.'}</p>`}`;
      $('#pl-add', sh).hidden = !ramp.length;
    };
    draw();
    $('#pl-w', sh).addEventListener('input', draw);
    $$('[data-st]', sh).forEach((b) => b.onclick = () => { $('#pl-w', sh).value = Math.max(0, val() + +b.dataset.st); haptic(6); draw(); });
    $('#pl-bar', sh).onchange = (ev) => { e.bar = ev.target.value === '' ? null : +ev.target.value; save(true); draw(); };
    $('#pl-add', sh).onclick = () => {
      const ramp = coach.warmupRamp(val(), e).map((x) => ({ w: x.w, r: x.r, warmup: true, done: false }));
      entry.sets = entry.sets.filter((x) => !x.warmup || x.done); // replaces warm-ups not done yet
      const at = entry.sets.findIndex((x) => !x.warmup); entry.sets.splice(at < 0 ? entry.sets.length : at, 0, ...ramp);
      save(true); close(); rerenderCard(exId); toast(`Added ${ramp.length} warm-up set${ramp.length === 1 ? '' : 's'}`);
    };
  }, () => { if (ui.tab === 'today') rerenderCard(exId); });
}

function eachUndoneToday(fn) {
  for (const s of state.sessions) if (s.date === today() && !s.finishedAt) for (const r of sessionItems(s)) if (r.entry.sets.some((x) => !x.done)) fn(r.entry, r.item, s.id);
}
function startLighterWeek() {
  confirmSheet('Start a lighter week?', 'For the next 7 days Kettle sets your weights about 10% lower. After that it goes back to the weights you had, and stalled lifts get a fresh start.', 'Start', () => {
    state.deload = { from: today(), to: addDays(today(), 6) };
    eachUndoneToday(lighten); save(true); render(); toast('Lighter week started');
  }, false);
}
function endLighterWeek() {
  state.deload = null; eachUndoneToday((entry, item, id) => entry.deload && unlighten(entry, item, id));
  save(true); render(); toast('Back to normal weights');
}

function openNextTarget(exId) {
  const s = currentSession(); const row = todayRow(exId); const entry = row.entry; const it = row.item;
  const sug = suggestion(it, ex(exId), lastEntry(exId, s.id));
  const nx = entry.next || { w: sug.weight ?? '', rMin: it.repMin, rMax: it.repMax, note: '' };
  openSheet(`${sheetHead('Next-time target', esc(ex(exId).name))}
    <p class="muted small" style="margin-top:0">Shown as your target the next time you do this exercise, instead of the automatic suggestion.</p>
    <div class="grid3"><label class="field"><span>Weight lb</span><input class="input" id="nx-w" inputmode="decimal" value="${nx.w === '' ? '' : fmtW(nx.w)}"></label>
      <label class="field"><span>Reps min</span><input class="input" id="nx-lo" inputmode="numeric" value="${nx.rMin}"></label>
      <label class="field"><span>Reps max</span><input class="input" id="nx-hi" inputmode="numeric" value="${nx.rMax}"></label></div>
    <label class="field"><span>Note (optional)</span><input class="input" id="nx-note" value="${esc(nx.note || '')}" placeholder="e.g. 170 for all 4 sets"></label>
    <button class="btn" id="nx-save">Save target</button>${entry.next ? '<div class="spacer"></div><button class="btn danger sm" id="nx-clear">Clear target</button>' : ''}`,
  (sh, close) => {
    $('#nx-save', sh).onclick = () => {
      const w = num($('#nx-w', sh).value.replace(',', '.')); if (w === '') { toast('Enter a weight'); return; }
      const lo = Math.max(1, +$('#nx-lo', sh).value || it.repMin); const hi = Math.max(lo, +$('#nx-hi', sh).value || lo);
      entry.next = { w, rMin: lo, rMax: hi, note: $('#nx-note', sh).value.trim() };
      save(true); close(); rerenderCard(exId); toast('Target saved for next time');
    };
    $('#nx-clear', sh)?.addEventListener('click', () => { delete entry.next; save(true); close(); rerenderCard(exId); });
  });
}

// ================================================================= HOW-TO SHEET
function openHowTo(exId) {
  const e = ex(exId);
  let player = null; const g = gripOf(e);
  const yt = `https://www.youtube.com/results?search_query=${encodeURIComponent(e.name + ' proper form')}`;
  openSheet(`${sheetHead(esc(e.name), (e.muscles || []).map((m) => MUSCLES[m]).join(' · '))}
    <div class="fig"><div class="figure"></div><span class="phase">Start</span></div>
    <div class="seg" id="figseg"><button data-m="start">Start</button><button data-m="loop" class="on">▶ Animate</button><button data-m="end">End</button></div>
    <div class="fig-note">${esc(figureNote(e.illus))}</div>
    ${g ? `<div class="section-title">Where your hands go</div><div class="fig grip">${gripSVG(g)}<span class="phase">${g.view}</span></div>
      <div class="grip-key"><span><i></i>Your hands</span><span><i class="sh"></i>Shoulder width</span></div>
      <div class="card grip-card"><b>${g.short}</b><p>${g.find}</p><p>${g.palms}.</p><p>${g.check}</p></div>` : ''}
    ${e.cues?.length ? `<div class="section-title">Form cues</div><ul class="cues do">${e.cues.map((c, i) => `<li><span class="b">${i + 1}</span><span>${esc(c)}</span></li>`).join('')}</ul>` : ''}
    ${e.mistakes?.length ? `<div class="section-title">Common mistakes</div><ul class="cues dont">${e.mistakes.map((c) => `<li><span class="b">✕</span><span>${esc(c)}</span></li>`).join('')}</ul>` : ''}
    <a class="yt" href="${yt}" target="_blank" rel="noopener">${I.yt} Watch form videos on YouTube</a>`,
  (sh) => {
    const ph = $('.phase', sh);
    const labels = { start: 'Start', up: 'Lift', end: 'End', down: 'Lower' };
    player = mountFigure($('.figure', sh), e.illus, (p) => { ph.textContent = labels[p] || p; });
    $('#figseg', sh).addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-m]'); if (!b) return;
      $$('#figseg button', sh).forEach((x) => x.classList.toggle('on', x === b));
      player.setMode(b.dataset.m); haptic(6);
    });
  }, () => player?.destroy());
}

// ================================================================= PROGRESS
function renderProgress() {
  const seg = [['exercises', 'Exercises'], ['sessions', 'Workouts'], ['volume', 'Volume']].map(([m, l]) => `<button data-pm="${m}" class="${ui.progMode === m ? 'on' : ''}">${l}</button>`).join('');
  let body = '';
  if (ui.progMode === 'exercises') body = progExercises();
  else if (ui.progMode === 'sessions') body = progSessions();
  else body = progVolume();
  const n = sortedSessions().length;
  $('#view').innerHTML = `<div class="hdr"><div><div class="eyebrow">${n} workout${n === 1 ? '' : 's'} logged</div><h1>Progress</h1></div><button class="recap-btn" id="recaps">${I.spark}<span>Weekly<br>recap</span></button></div>
    <div class="seg seg-top" id="pmseg">${seg}</div>${body}`;
}

function openRecapList() {
  const weeks = recapWeeks();
  const last7 = addDays(today(), 0);
  const row = (R, label) => `<button class="list-row" data-recap="${R.end}"><div class="grow"><div class="t">${label}</div>
    <div class="s">${R.sessions.length}/${R.planned} workouts · ${R.food.calHit}/7 calorie days · ${R.prCount} PR${R.prCount === 1 ? '' : 's'}</div></div>${I.chev}</button>`;
  openSheet(`${sheetHead('Weekly recaps', 'A new one opens every Saturday at 8 AM')}
    <div class="card flat">${row({ ...recapWeeksLast7(), end: last7 }, 'Last 7 days (so far)')}</div>
    ${weeks.length ? `<div class="section-title">Past weeks</div><div class="card flat">${weeks.map((R) => row(R, `${fmtDate(R.start)} – ${fmtDate(R.end)}`)).join('')}</div>` : '<p class="muted small" style="text-align:center">Finished weeks show up here every Saturday.</p>'}`,
  (sh, close) => sh.addEventListener('click', (e) => { const b = e.target.closest('[data-recap]'); if (b) { close(); setTimeout(() => openRecap(b.dataset.recap), 240); } }));
}

function progExercises() {
  const used = new Set(); state.routine.forEach((d) => d.items.forEach((it) => used.add(it.exId)));
  const ids = [...new Set([...used, ...Object.keys(state.exercises)])].filter((id) => ex(id));
  const rows = ids.map((id) => ({ id, h: exerciseHistory(id) }));
  const withH = rows.filter((r) => r.h.length).sort((a, b) => (a.h.at(-1).session.date < b.h.at(-1).session.date ? 1 : -1));
  const without = rows.filter((r) => !r.h.length);
  const row = ({ id, h }) => {
    const e = ex(id); const lastH = h.at(-1), pts = h.filter((x) => !x.entry.deload && x.best1rm > 0).slice(-8).map((x) => x.best1rm);
    const sub = lastH ? `${lastH.top ? `${fmtW(lastH.top.w)}×${lastH.top.r} · ` : ''}${fmtDate(lastH.session.date)}` : 'No sets yet';
    const d = pts.length > 1 ? Math.round((pts.at(-1) / pts[0] - 1) * 100) : null, pr = lastH && workingSets(lastH.entry).some((x) => x.pr);
    return `<button class="list-row" data-exd="${id}"><div class="thumb">${figureSVG(e.illus, 1)}</div><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${sub}</div></div>
      ${pts.length > 1 ? `${sparkline(pts, { dot: pr ? 'var(--yellow)' : 'var(--go)' })}<b class="delta ${d < 0 ? 'down' : ''}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}%</b>` : I.chev}</button>`;
  };
  const stalled = coach.stalledLifts();
  const stallCard = inDeload(today()) ? `<div class="card notice"><div class="grow"><b>Lighter week</b><span>Runs until ${fmtDate(state.deload.to, { weekday: 'long' })}.</span></div><button class="apply" data-endlight>End it</button></div>`
    : stalled.length ? `<div class="card notice"><div class="grow"><b>${stalled.length} lift${stalled.length === 1 ? '' : 's'} stalled</b><span>${stalled.map((it) => esc(ex(it.exId).name)).join(', ')}. No progress in ${coach.STALL_N} sessions.${stalled.length > 1 ? ' A lighter week can help you recover and move past it.' : ' Try one lighter session.'}</span></div>${stalled.length > 1 ? '<button class="apply" data-light>Lighter week</button>' : ''}</div>` : '';
  return `${strengthCard()}${stallCard}${withH.length ? `<div class="section-title">Lifts<span class="muted">Last 8 sessions</span></div>` : ''}${withH.length ? `<div class="card flat">${withH.map(row).join('')}</div>` : '<div class="card empty"><b>No history yet</b>Log your first workout and your lifts will show up here.</div>'}
    ${without.length ? `<div class="section-title">Not logged yet</div><div class="card flat">${without.map(row).join('')}</div>` : ''}`;
}

/** Overall strength: average week-to-week change in estimated max across every lift trained in both weeks, chained together. */
function strengthIndex(weeks = 10) {
  const byLift = {}, from = addDays(weekStart(today()), -7 * (weeks - 1));
  for (const id of Object.keys(state.exercises)) for (const h of exerciseHistory(id)) if (h.session.date >= from && !h.entry.deload && h.best1rm > 0) {
    const w = weekStart(h.session.date), m = (byLift[id] ||= {}); m[w] = Math.max(m[w] || 0, h.best1rm);
  }
  const out = [], prev = {}; let idx = 100;
  for (let i = 0; i < weeks; i++) {
    const w = addDays(from, 7 * i), ch = []; let any = false;
    for (const [id, m] of Object.entries(byLift)) if (m[w]) { any = true; if (prev[id]) ch.push(m[w] / prev[id]); prev[id] = m[w]; }
    if (ch.length) idx *= sum(ch, (x) => x) / ch.length;
    if (any) out.push(idx);
  }
  return out;
}
function strengthCard() {
  const pts = strengthIndex(); if (pts.length < 2) return '';
  const d = pts.at(-1) - 100, n = pts.length;
  return `<div class="card lcd-panel strength"><div><span class="lcd-k">Overall strength</span><div class="big">${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}<small>%</small></div><span class="cap">over ${n} training weeks</span></div>${sparkline(pts, { w: 150, h: 74, stroke: 'var(--lcd-on)', dot: 'var(--lcd-on)', fill: true })}</div>`;
}

function progSessions() {
  const list = sortedSessions().slice().reverse();
  ui.wkMonth ||= monthStart(today());
  const byDate = {}; for (const s of list) (byDate[s.date] ||= []).push(s);
  const short = (name) => (name || 'W').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const grid = monthGrid(ui.wkMonth, (d) => {
    const ss = byDate[d]; if (!ss) return d < today() ? { attrs: `data-log="${d}" aria-label="Add a workout on ${fmtDate(d)}"` } : null;
    const prs = ss.some((s) => s.entries.some((e) => e.sets.some((x) => x.done && x.pr)));
    return { cls: 'hit', attrs: `data-sess="${ss[0].id}"`, html: `<small>${esc(short(day(ss[0].dayId)?.name))}</small>${prs ? '<i class="prdot"></i>' : ''}` };
  });
  const inMonth = list.filter((s) => s.date.slice(0, 7) === ui.wkMonth.slice(0, 7)).length;
  const row = (s) => {
    const sets = s.entries.reduce((a, e) => a + workingSets(e).length, 0);
    const vol = sessionVolume(s);
    const prs = s.entries.reduce((a, e) => a + e.sets.filter((x) => x.done && x.pr).length, 0);
    return `<button class="list-row" data-sess="${s.id}"><div class="grow"><div class="t">${esc(day(s.dayId)?.name || 'Workout')} <span class="muted" style="font-weight:600">· ${fmtDate(s.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span></div>
      <div class="s">${s.entries.filter((e) => doneSets(e).length).length} exercises · ${sets} sets · ${fmtInt(vol)} lb${prs ? ` · ${prs} PR${prs === 1 ? '' : 's'}` : ''}</div></div>${I.chev}</button>`;
  };
  // group by Mon–Sun week, newest first
  const weeks = new Map(); for (const s of list) { const w = weekStart(s.date); if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push(s); }
  const planned = state.routine.length;
  const shown = [...weeks.entries()].slice(0, ui.wkShown ||= 8), older = weeks.size - shown.length;
  const groups = shown.map(([w, ss]) => {
    const vol = ss.reduce((a, s) => a + sessionVolume(s), 0);
    return `<div class="section-title">${w === weekStart(today()) ? 'This week' : `Week of ${fmtDate(w)}`}<span class="muted" style="text-transform:none;letter-spacing:0">${ss.length}/${planned} workouts · ${fmtInt(vol)} lb</span></div>
      <div class="card flat">${ss.map(row).join('')}</div>`;
  }).join('');
  return `<div class="card">${monthNav(ui.wkMonth, 'data-wm')}${grid}
      <div class="cg-legend"><span><i class="sw hit"></i>Workout</span><span><i class="prdot"></i>New PR</span><span class="muted">${inMonth} this month</span></div>
      <button class="btn secondary sm" data-log="" style="margin-top:14px">+ Add a past workout</button><p class="muted small" style="text-align:center;margin:8px 0 0">Or tap an empty day.</p></div>
    ${groups}${older ? `<button class="btn secondary sm" data-older style="width:100%">Show older workouts</button>` : ''}`;
}

function progVolume() {
  const ws = addDays(weekStart(today()), ui.weekOffset * 7);
  const vol = weeklyVolume(ws);
  const MAX = 24;
  const rows = Object.entries(MUSCLES).map(([k, label]) => {
    const n = vol[k] || 0;
    return `<div class="vol-row"><span>${label}</span><div class="vol-track"><div class="vol-band" style="left:${10 / MAX * 100}%;width:${10 / MAX * 100}%"></div><div class="vol-fill" style="width:${Math.min(100, n / MAX * 100)}%;${n > 0 && n < 10 ? 'opacity:.6' : ''}"></div></div><span class="n">${Math.round(n * 2) / 2}</span></div>`;
  }).join('');
  const total = Object.values(vol).reduce((a, b) => a + b, 0);
  return `<div class="card"><div class="row" style="margin-bottom:10px"><button class="mini-btn" data-wk="-1" aria-label="Previous week"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
    <div class="grow" style="text-align:center"><b>${ui.weekOffset === 0 ? 'This week' : `Week of ${fmtDate(ws)}`}</b><div class="muted small">${fmtDate(ws)} – ${fmtDate(addDays(ws, 6))}</div></div>
    <button class="mini-btn" data-wk="1" ${ui.weekOffset >= 0 ? 'disabled' : ''} aria-label="Next week"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div>
    ${rows}
    <div class="legend" style="margin-top:12px"><span><i style="background:var(--go)"></i>Hard sets</span><span><i style="background:rgba(27,29,23,.16);height:10px"></i>10–20 sets/wk hypertrophy zone</span></div>
    <p class="muted small" style="margin:10px 0 0">Working sets per muscle. Primary muscle counts 1, secondary muscles ½. Total: <b style="color:var(--text)">${Math.round(total)}</b>.</p></div>`;
}

$('#view').addEventListener('click', (e) => {
  if (ui.tab !== 'history') return;
  const pm = e.target.closest('[data-pm]'); if (pm) { ui.progMode = pm.dataset.pm; haptic(6); renderProgress(); return; }
  if (e.target.closest('#recaps')) return openRecapList();
  if (e.target.closest('[data-light]')) return startLighterWeek();
  if (e.target.closest('[data-endlight]')) return endLighterWeek();
  const lg = e.target.closest('[data-log]'); if (lg) return openWorkoutEditor(null, lg.dataset.log || addDays(today(), -1));
  const wm = e.target.closest('[data-wm]'); if (wm && !wm.disabled) { ui.wkMonth = addMonths(ui.wkMonth, +wm.dataset.wm); haptic(6); renderProgress(); return; }
  if (e.target.closest('[data-older]')) { ui.wkShown += 12; renderProgress(); return; }
  const wk = e.target.closest('[data-wk]'); if (wk && !wk.disabled) { ui.weekOffset += +wk.dataset.wk; renderProgress(); return; }
  const ed = e.target.closest('[data-exd]'); if (ed) return openExerciseDetail(ed.dataset.exd);
  const ss = e.target.closest('[data-sess]'); if (ss) return openSessionDetail(ss.dataset.sess);
});

function openExerciseDetail(exId) {
  const e = ex(exId); const h = exerciseHistory(exId);
  const best1 = Math.max(0, ...h.map((x) => x.best1rm)); const heavy = Math.max(0, ...h.map((x) => x.top?.w || 0));
  const list = h.slice().reverse().map((x) => `<div class="hs-ex"><div class="row"><b class="grow">${fmtDate(x.session.date, { weekday: 'short', month: 'short', day: 'numeric' })}</b><span class="muted small">${x.entry.deload ? 'Lighter · ' : ''}e1RM ${Math.round(x.best1rm)}</span></div>
    ${x.entry.note ? `<div class="hs-note">${esc(x.entry.note)}</div>` : ''}<div class="hs-sets">${doneSets(x.entry).map((y) => `<span class="pill ${y.warmup ? 'wu' : y === x.top ? 'top' : ''}">${fmtW(y.w)}×${y.r}${y.pr ? '<em>PR</em>' : ''}</span>`).join('')}</div></div>`).join('');
  openSheet(`${sheetHead(esc(e.name), (e.muscles || []).map((m) => MUSCLES[m]).join(' · '))}
    <div class="stat-row" style="margin:4px 0 14px"><div class="stat"><b>${best1 ? Math.round(best1) : '–'}</b><span>Best e1RM</span></div><div class="stat"><b>${heavy ? fmtW(heavy) : '–'}</b><span>Heaviest</span></div><div class="stat"><b>${h.length}</b><span>Sessions</span></div></div>
    <div class="card lcd-panel chart-host" id="exchart"></div>
    <button class="btn secondary sm" id="howto2">${'▶ How to do it'}</button>
    <div class="section-title">History</div><div class="card">${list || '<div class="empty">No sets logged yet.</div>'}</div>`,
  (sh) => {
    const pts = h.filter((x) => x.top);
    mountLineChart($('#exchart', sh), {
      series: [
        { label: 'Top set weight', color: '#7FAE55', points: pts.map((x) => ({ date: x.session.date, y: x.top.w })) },
        { label: 'Estimated 1RM', color: '#5C9FD6', points: pts.map((x) => ({ date: x.session.date, y: Math.round(x.best1rm) })) },
      ],
      readout: (d) => {
        const x = pts.find((p) => p.session.date === d); if (!x) return '';
        return `<div class="r"><span>${fmtDate(d)} · top set</span><b>${fmtW(x.top.w)} × ${x.top.r}</b></div><div class="r"><span>e1RM</span><b>${Math.round(x.best1rm)}</b></div>`;
      },
    });
    $('#howto2', sh).onclick = () => openHowTo(exId);
  });
}

function openSessionDetail(id) {
  const s = state.sessions.find((x) => x.id === id); if (!s) return;
  const body = () => s.entries.filter((e) => doneSets(e).length && ex(e.exId)).map((e) => `<div class="hs-ex"><b>${esc(ex(e.exId).name)}</b>${e.sub ? ` <span class="muted small">in place of ${esc(ex(e.sub)?.name || '')}</span>` : ''}
    ${e.note ? `<div class="hs-note">${esc(e.note)}</div>` : ''}<div class="hs-sets">${doneSets(e).map((y) => `<button class="pill ${y.warmup ? 'wu' : ''}" data-ed>${y.warmup ? 'W ' : ''}${fmtW(y.w)}×${y.r}${y.pr ? '<em>PR</em>' : ''}</button>`).join('')}</div></div>`).join('');
  openSheet(`${sheetHead(esc(day(s.dayId)?.name || 'Workout'), fmtDate(s.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}
    <button class="list-row card" id="sdur" style="margin-bottom:12px"><div class="grow"><div class="s">Workout length</div><div class="t">${fmtMins(sessionMinutes(s))}</div></div><span class="muted small">Edit ✎</span></button>
    <div class="card" id="sbody">${body()}</div><button class="btn secondary" id="editsess" style="margin-bottom:10px">Edit workout</button>
    <button class="btn danger sm" id="delsess">Delete this workout</button>`,
  (sh, close) => {
    const edit = () => { close(); setTimeout(() => openWorkoutEditor(s), 240); };
    $('#sbody', sh).addEventListener('click', (ev) => { if (ev.target.closest('[data-ed]')) edit(); });
    $('#editsess', sh).onclick = edit;
    $('#sdur', sh).onclick = () => { close(); setTimeout(() => editDuration(s, () => openSessionDetail(id)), 240); };
    $('#delsess', sh).onclick = () => confirmSheet('Delete workout?', 'This removes every set in this session.', 'Delete', () => {
      state.sessions = state.sessions.filter((x) => x.id !== id); s.entries.forEach((x) => coach.recomputePRs(x.exId)); save(true); close(); render();
    });
  });
}

/**
 * Fix a logged workout, or add one that was never logged (s = null). Works on a copy; only ticked sets are kept.
 */
function openWorkoutEditor(s, date = null) {
  const isNew = !s;
  const dayFor = (d) => state.routine.find((r) => r.weekday === parseYmd(d).getDay())?.id || state.routine[0]?.id;
  const d = isNew ? { date, dayId: dayFor(date), entries: [] } : { date: s.date, dayId: s.dayId, entries: s.entries.map((e) => ({ ...e, sets: e.sets.map((x) => ({ ...x })) })) };
  const fill = () => { d.entries = (day(d.dayId)?.items || []).filter((it) => ex(it.exId)).map((it) => ({ exId: it.exId, sets: prefillSets(it, null, d.date) })); };
  if (isNew) fill();
  const ticked = () => d.entries.some((e) => e.sets.some((x) => x.done));
  const card = (e, k) => { let n = 0; return `<div class="card" data-k="${k}"><div class="row"><b class="grow">${esc(ex(e.exId)?.name || e.exId)}</b><button class="chip" data-x="all">${e.sets.length && e.sets.every((x) => x.done) ? 'Untick all' : 'Tick all'}</button></div>
    <div class="sets-h"><span>Set</span><span>lb</span><span>Reps</span><span></span></div>
    ${e.sets.map((x, i) => `<div class="set ${x.done ? 'done' : ''}" data-i="${i}"><button class="set-tag ${x.warmup ? 'wu' : ''}" data-x="warm" aria-label="Toggle warm-up">${x.warmup ? 'W' : ++n}</button>
      <input class="num-in" data-f="w" inputmode="decimal" value="${x.w === '' ? '' : fmtW(x.w)}" placeholder="lb" aria-label="Weight"><input class="num-in" data-f="r" inputmode="numeric" value="${x.r}" placeholder="reps" aria-label="Reps">
      <button class="check" data-x="tick" aria-label="Did this set">${I.check}</button></div>`).join('')}
    <div class="ex-actions"><button class="ghost" data-x="add">+ Add set</button></div></div>`; };
  openSheet(`${sheetHead(isNew ? 'Add a past workout' : 'Edit workout', 'Only ticked sets are saved')}
    <div class="grid2"><label class="field"><span>Date</span><input class="input date" type="date" id="we-date" max="${today()}" value="${d.date}"></label>
      <label class="field"><span>Workout</span><select class="input" id="we-day">${state.routine.map((r) => `<option value="${r.id}" ${r.id === d.dayId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}${day(d.dayId) ? '' : `<option value="${esc(d.dayId)}" selected>Workout</option>`}</select></label></div>
    <div id="we-list"></div>
    <button class="btn secondary sm" id="we-ex" style="margin-bottom:12px">+ Add exercise</button>
    <button class="btn" id="we-save">${isNew ? 'Save workout' : 'Save changes'}</button>`,
  (sh, close) => {
    const draw = () => { $('#we-list', sh).innerHTML = d.entries.map(card).join(''); };
    draw();
    const list = $('#we-list', sh), at = (el) => d.entries[+el.closest('[data-k]').dataset.k];
    list.addEventListener('input', (ev) => { const f = ev.target.dataset.f; if (f) at(ev.target).sets[+ev.target.closest('.set').dataset.i][f] = num(ev.target.value.replace(',', '.')); });
    list.addEventListener('focusin', (ev) => { if (ev.target.matches('.num-in')) setTimeout(() => ev.target.select(), 0); });
    list.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-x]'); if (!b) return;
      const e = at(b), x = e.sets[+b.closest('.set')?.dataset.i]; haptic(6);
      if (b.dataset.x === 'warm') x.warmup = !x.warmup;
      else if (b.dataset.x === 'add') { const l = e.sets.at(-1); e.sets.push({ w: l?.w ?? '', r: l?.r ?? '', warmup: false, done: true }); }
      else if (b.dataset.x === 'all') { const on = !e.sets.every((y) => y.done); e.sets.forEach((y) => { y.done = on; }); }
      else { if (!x.done && !(x.r > 0)) { toast('Enter reps first'); return; } x.done = !x.done; }
      draw();
    });
    $('#we-date', sh).onchange = (ev) => { if (!ev.target.value) { ev.target.value = d.date; return; } d.date = ev.target.value; if (isNew && !ticked()) { d.dayId = dayFor(d.date); $('#we-day', sh).value = d.dayId; fill(); draw(); } };
    $('#we-day', sh).onchange = (ev) => { d.dayId = ev.target.value; if (isNew && !ticked()) { fill(); draw(); } };
    $('#we-ex', sh).onclick = () => openExercisePicker('Add exercise', 'To this workout only', d.entries.map((e) => e.exId), (id) => {
      d.entries.push({ exId: id, added: true, plan: rangeFor(id), sets: prefillSets({ exId: id, ...rangeFor(id) }, s?.id, d.date) }); draw();
    });
    $('#we-save', sh).onclick = () => {
      if (d.date > today()) { toast('Pick today or an earlier date'); return; }
      if (!ticked()) { toast('Tick the sets you did'); return; }
      if (d.entries.some((e) => e.sets.some((x) => x.done && !(x.r > 0)))) { toast('Every ticked set needs reps'); return; }
      const clash = state.sessions.find((x) => x !== s && x.date === d.date && x.dayId === d.dayId);
      if (clash && sessionHasWork(clash)) { toast(`${esc(day(d.dayId)?.name || 'That workout')} is already logged on ${fmtDate(d.date)}. Edit that one instead.`, '', 4500); return; }
      const live = d.date === today() && !s?.finishedAt; // today's open workout keeps the sets still to do
      const entries = d.entries.map((e) => ({ ...e, sets: e.sets.filter((x) => x.done || live).map((x) => ({ ...x, w: x.w === '' && x.done ? 0 : x.w })) })).filter((e) => live || e.sets.length);
      const touched = new Set([...(s?.entries || []), ...entries].map((e) => e.exId));
      state.sessions = state.sessions.filter((x) => x !== clash);
      const out = s || { id: `${d.date}-${d.dayId}-${Math.random().toString(36).slice(2, 10)}`, startedAt: null, finishedAt: null };
      if (s && s.date !== d.date) { // the clock times belong to the old date; keep only the length
        out.durationMin = sessionMinutes(s); out.startedAt = out.finishedAt = null; entries.forEach((e) => e.sets.forEach((x) => { delete x.ts; }));
      }
      Object.assign(out, { date: d.date, dayId: d.dayId, entries });
      if (!s) state.sessions.push(out);
      if (!live) out.skipped = (day(d.dayId)?.items || []).map((it) => it.exId).filter((id) => !entries.some((e) => e.exId === id || e.sub === id));
      save(true); touched.forEach(coach.recomputePRs); save(true);
      ui.wkMonth = monthStart(d.date); ui.pickedToday = null; close(); render(); toast(isNew ? 'Workout added' : 'Workout updated');
    };
  });
}

// ================================================================= BODY
function renderBody() {
  const list = bwSorted(); const roll = bwRolling();
  const t = ui.bwDate || today(), isToday = t === today(); const todays = list.find((p) => p.date === t);
  const lastW = todays?.w ?? list.filter((p) => p.date < t).at(-1)?.w ?? list[0]?.w ?? 160;
  const auto = state.settings.autoCal !== false, check = auto ? coach.calorieCheck() : null;
  const cur = roll.at(-1);
  // weekly rate: rolling avg now vs rolling avg ~7 days earlier
  let rate = null;
  if (cur) {
    const prev = roll.filter((p) => p.date <= addDays(cur.date, -7)).at(-1);
    if (prev && prev.date >= addDays(cur.date, -14)) {
      const days = (parseYmd(cur.date) - parseYmd(prev.date)) / 864e5;
      rate = (cur.avg - prev.avg) / days * 7;
    }
  }
  const [lo, hi] = state.settings.gainTarget;
  const rateBadge = rate == null ? `<span class="badge info">Needs 8+ days</span>`
    : rate < lo ? `<span class="badge warn">${auto ? 'Slower than planned' : 'Below target: add ~200 cal/day'}</span>`
    : rate > hi + 0.25 ? `<span class="badge warn">${auto ? 'Faster than planned' : 'Fast: consider −150 cal/day'}</span>`
    : `<span class="badge ok">On target</span>`;
  const n = state.settings.nutrition;
  $('#view').innerHTML = `<div class="hdr"><div><div class="eyebrow">Lean bulk · +${lo}–${hi} lb/wk</div><h1>Body</h1></div></div>
    <div class="card lcd-panel body-hero"><div class="row"><span class="lcd-k grow">7-day average</span>${rateBadge}</div>
      <div class="row bh"><div class="big">${cur ? cur.avg.toFixed(1) : '–'}<small>lb</small></div><div class="bh-rate"><b>${rate == null ? '–' : (rate >= 0 ? '+' : '−') + Math.abs(rate).toFixed(2)}</b><span>lb / week</span></div></div>
      <div class="chart-host" id="bwchart"></div></div>
    <div class="card"><div class="row" style="margin-bottom:10px"><b class="grow">${isToday ? 'Today’s weigh-in' : 'Weigh-in'}${todays ? ' · saved' : ''}</b><input class="input date sm" type="date" id="bwdate" max="${today()}" value="${t}" aria-label="Weigh-in date"></div>
      <div class="bw-entry"><button class="step" data-bw="-0.2" aria-label="Less">−</button><input class="num-in grow" id="bwin" inputmode="decimal" value="${fmtW(lastW)}" aria-label="Body weight in lb"><button class="step" data-bw="0.2" aria-label="More">+</button><button class="btn" id="bwsave">${todays ? 'Update' : 'Save'}</button></div>
      <p class="muted small" style="margin:10px 0 0">Every morning, after the bathroom, before eating.</p></div>
    ${calNoteCard()}
    <div class="card"><div class="toggle" style="padding:0"><span><b>Automatic calorie target</b><div class="muted small" style="font-weight:500">${auto ? esc(check.next ? `Target changed recently. Next check ${fmtDate(check.next)}.` : check.text || 'Updating your target.') : 'Off. Your target only changes when you edit it.'}</div></span><button class="switch ${auto ? 'on' : ''}" id="autocal" aria-label="Automatic calorie target"></button></div></div>
    <div class="section-title">Today's fuel <button class="chip" id="editmac">Targets</button></div>
    ${(() => { const ft = nut.status(today()).t; const pc = (v, t) => Math.min(100, t ? v / t * 100 : 0); return `<button class="card fuel-mini" id="gofood">
      <div class="row"><b class="grow">${fmtInt(ft.cal)} <span class="muted" style="font-weight:600">/ ${fmtInt(n.cal)} cal</span></b><span class="chip on">Log food →</span></div>
      ${glowBar(n.cal ? ft.cal / n.cal : 0, '', 'sm')}
      <div class="macros">${[['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']].map(([k, l]) => `<div><b>${Math.round(ft[k])}/${n[k]}g</b><span>${l}</span></div>`).join('')}<div><b>${(n.p / (cur?.avg || lastW)).toFixed(2)}</b><span>g P / lb</span></div></div></button>`; })()}
    ${list.length ? `<div class="section-title">Recent</div><div class="card flat">${roll.slice().reverse().slice(0, 21).map((p) => `<div class="list-row"><button class="grow" style="text-align:left" data-bwedit="${p.date}" aria-label="Edit ${fmtDate(p.date)}"><div class="t">${fmtW(p.w)} lb</div><div class="s">${fmtDate(p.date, { weekday: 'short', month: 'short', day: 'numeric' })} · avg ${p.avg.toFixed(1)}</div></button><button class="mini-btn del" data-bwdel="${p.date}" aria-label="Delete entry">${I.trash}</button></div>`).join('')}</div>` : ''}`;
  mountLineChart($('#bwchart'), {
    empty: 'Log a few weigh-ins to see your trend.', minPad: 1,
    series: [
      { label: 'Daily weight', color: '#52634A', line: false, r: 3.5, points: roll.map((p) => ({ date: p.date, y: p.w })) },
      { label: '7-day average', color: '#B9DC8F', dots: false, width: 2.5, points: roll.map((p) => ({ date: p.date, y: +p.avg.toFixed(2) })) },
    ],
    readout: (d) => { const p = roll.find((q) => q.date === d); return p ? `<div class="r"><span>${fmtDate(d)}</span><b>${fmtW(p.w)}</b></div><div class="r"><span>7-day avg</span><b>${p.avg.toFixed(1)}</b></div>` : ''; },
  });
}

$('#view').addEventListener('click', (e) => {
  if (ui.tab !== 'body') return;
  const st = e.target.closest('[data-bw]');
  if (st) { const inp = $('#bwin'); inp.value = fmtW(Math.round(((+inp.value || 0) + +st.dataset.bw) * 10) / 10); haptic(6); return; }
  if (e.target.closest('#bwsave')) {
    const w = +$('#bwin').value.replace(',', '.');
    if (!(w > 50 && w < 600)) { toast('Enter a valid weight'); return; }
    const t = ui.bwDate || today(); const ex0 = state.bodyweight.find((p) => p.date === t);
    if (ex0) ex0.w = w; else state.bodyweight.push({ date: t, w });
    ui.bwDate = null; save(true); haptic(14); toast(`Saved ${fmtW(w)} lb${t === today() ? '' : ` for ${fmtDate(t)}`}`); if (!runAutoCal()) renderBody(); return;
  }
  const be = e.target.closest('[data-bwedit]'); if (be) { ui.bwDate = be.dataset.bwedit; renderBody(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (e.target.closest('#autocal')) { state.settings.autoCal = state.settings.autoCal === false; save(true); haptic(6); if (!runAutoCal()) renderBody(); return; }
  if (calNoteClick(e)) return;
  const del = e.target.closest('[data-bwdel]');
  if (del) return confirmSheet('Delete weigh-in?', fmtDate(del.dataset.bwdel, { weekday: 'long', month: 'short', day: 'numeric' }), 'Delete', () => {
    state.bodyweight = state.bodyweight.filter((p) => p.date !== del.dataset.bwdel); save(true); renderBody();
  });
  if (e.target.closest('#editmac')) return openTargets(renderBody);
  if (e.target.closest('#gofood')) { ui.foodDate = today(); return setTab('food'); }
});

$('#view').addEventListener('change', (e) => { if (e.target.id !== 'bwdate') return; const v = e.target.value; ui.bwDate = v && v <= today() ? v : null; renderBody(); });

// --- automatic calorie target: explain each change, and let it be undone
function calNoteCard() {
  const n = state.settings.calNote; if (!n || n.seen) return '';
  return `<div class="card notice"><div class="grow"><b>Calorie target ${n.to.cal > n.from.cal ? 'raised' : 'lowered'} to ${fmtInt(n.to.cal)}</b><span>You’ve been at ${esc(n.pace)}, and the plan is +${state.settings.gainTarget.join('–')}. It was ${fmtInt(n.from.cal)}; carbs changed, protein and fat didn’t.</span>
    <div class="notice-btns"><button class="chip on" data-cn="ok">Got it</button><button class="chip" data-cn="undo">Undo</button></div></div></div>`;
}
function calNoteClick(e) {
  const b = e.target.closest('[data-cn]'); if (!b) return false;
  const n = state.settings.calNote; n.seen = true;
  if (b.dataset.cn === 'undo') { nut.setTargets(n.from); toast(`Back to ${fmtInt(n.from.cal)} cal. Next check in 2 weeks.`); }
  save(true); haptic(6); render(); return true;
}
function runAutoCal() {
  const n = coach.autoAdjust(); if (!n) return false;
  save(true); render(); toast(`Calorie target is now ${fmtInt(n.to.cal)}`, '', 4000); return true;
}

// ================================================================= FOOD
const MACROS = [
  { k: 'p', name: 'Protein', color: '#5C9FD6' },
  { k: 'c', name: 'Carbs', color: '#7FAE55' },
  { k: 'f', name: 'Fat', color: '#D96A9A' },
];
const r0 = (n) => Math.round(n);
const fmtQty = (q) => (q === 0.5 ? '½' : q === 0.25 ? '¼' : q === 0.75 ? '¾' : q === 1.5 ? '1½' : String(Math.round(q * 100) / 100));

/** "4/7 cal · 3/7 protein" for a Mon–Sun week (only days up to today count). */
function weekHits(ws) {
  let c = 0, p = 0, n = 0;
  for (let i = 0; i < 7; i++) { const d = addDays(ws, i); if (d > today()) break; const st = nut.status(d); n++; if (st.calHit) c++; if (st.pHit) p++; }
  return `${c}/${n} cal · ${p}/${n} protein`;
}
function openFoodCalendar() {
  let month = monthStart(ui.foodDate || today());
  const body = () => {
    let logged = 0, cal = 0, p = 0, calSum = 0, pSum = 0;
    const grid = monthGrid(month, (d) => {
      const st = nut.status(d); if (!st.n) return { attrs: `data-cd="${d}"` };
      logged++; calSum += st.t.cal; pSum += st.t.p; if (st.calHit) cal++; if (st.pHit) p++;
      const pct = Math.round(st.t.cal / (nut.targets(d).cal || 1) * 100);
      return { cls: st.calHit ? 'hit' : 'logged', attrs: `data-cd="${d}"`, html: `<small>${pct}%</small>${st.pHit ? '<i class="pdot"></i>' : ''}` };
    });
    return `${monthNav(month, 'data-cm')}${grid}
      <div class="cg-legend"><span><i class="sw hit"></i>Calories hit</span><span><i class="sw logged"></i>Logged, missed</span><span><i class="pdot"></i>Protein hit</span></div>
      <div class="stat-row cg-stats"><div class="stat"><b>${logged}</b><span>Days logged</span></div><div class="stat"><b>${cal}</b><span>Cal goal hit</span></div><div class="stat"><b>${p}</b><span>Protein hit</span></div>
        <div class="stat"><b>${logged ? fmtInt(Math.round(calSum / logged)) : '–'}</b><span>Avg cal</span></div></div>
      <p class="muted small" style="text-align:center;margin:6px 0 0">Tap a day to see what you ate.${logged ? ` Avg protein ${Math.round(pSum / logged)} g.` : ''}</p>`;
  };
  openSheet(`${sheetHead('Food history', 'Every day you logged, and whether you hit your goals')}<div id="fcalbody">${body()}</div>`, (sh, close) => {
    sh.addEventListener('click', (e) => {
      const m = e.target.closest('[data-cm]'); if (m && !m.disabled) { month = addMonths(month, +m.dataset.cm); $('#fcalbody', sh).innerHTML = body(); haptic(6); return; }
      const c = e.target.closest('[data-cd]'); if (c && c.dataset.cd <= today()) { ui.foodDate = c.dataset.cd; close(); renderFood(); haptic(8); }
    });
  });
}

function renderFood() {
  ui.foodDate ||= today();
  const date = ui.foodDate, isToday = date === today();
  const g = nut.targets(date), st = nut.status(date), t = st.t;
  const prog = nut.progress(), calS = nut.streak('calHit'), pS = nut.streak('pHit');
  const pct = g.cal ? t.cal / g.cal : 0;
  const left = g.cal - t.cal;
  const heroMsg = !st.n ? 'Nothing logged yet — let’s eat.' : st.calHit ? (left > 0 ? `Goal hit! ${fmtInt(left)} cal of wiggle room` : `Goal hit! +${fmtInt(-left)} over`) : left > 0 ? `${fmtInt(left)} cal to go` : `${fmtInt(-left)} over target`;
  // week strip (Mon–Sun containing the selected date)
  const ws = weekStart(date);
  const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map((d) => {
    const s = nut.status(d), dg = nut.targets(d), p = dg.cal ? Math.min(1, s.t.cal / dg.cal) : 0, C = 2 * Math.PI * 15;
    return `<button class="wk-day ${d === date ? 'sel' : ''} ${d > today() ? 'future' : ''}" data-fd="${d}">
      <span>${WD[parseYmd(d).getDay()][0]}</span>
      <svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" class="trk"/><circle cx="18" cy="18" r="15" class="fil ${s.calHit ? 'hit' : ''}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p)}"/>${s.calHit ? '<text x="18" y="22.5" text-anchor="middle">✓</text>' : ''}</svg>
      <i class="${s.pHit ? 'on' : ''}"></i></button>`;
  }).join('');
  const goal = (on, icon, label, n) => `<button class="hg ${on ? 'on' : ''}" data-goals aria-label="${label}: ${on ? 'hit' : 'not yet'}">${I[on ? 'check' : icon]}<b>${label}</b><span>${on && !n ? 'Hit' : n ? `${n}-day streak` : 'Not yet'}</span></button>`;
  const meals = MEALS.map((m) => {
    const items = nut.dayLog(date).filter((e) => e.meal === m.id); const mt = nut.totals(date, m.id);
    const yItems = nut.dayLog(addDays(date, -1)).filter((e) => e.meal === m.id);
    return `<div class="card meal"><div class="meal-h"><span class="mi">${I[m.icon]}</span><b class="grow">${m.name}</b><span class="muted small">${items.length ? `${fmtInt(mt.cal)} cal · ${r0(mt.p)}g P` : ''}</span></div>
      ${items.map((e) => { const x = nut.entryTotals(e); return `<button class="food-row" data-fe="${e.id}"><div class="grow"><div class="fn">${esc(e.name)}</div><div class="fs">${fmtQty(e.qty)} × ${esc(e.serving)} · ${r0(x.p)}P ${r0(x.c)}C ${r0(x.f)}F</div></div><b>${fmtInt(x.cal)}</b></button>`; }).join('')}
      ${!items.length ? savedChips(m.id) : ''}
      <div class="meal-actions"><button class="ghost" data-fadd="${m.id}">+ Add food</button>${!items.length && yItems.length ? `<button class="ghost" data-fcopy="${m.id}" style="flex:none;padding:0 12px">↻ Yesterday</button>` : ''}${items.length && !nut.isSavedMeal(items) ? `<button class="ghost" data-fsave="${m.id}" style="flex:none;padding:0 14px">☆ Save meal</button>` : ''}</div></div>`;
  }).join('');
  const lvlC = 2 * Math.PI * 20;
  $('#view').innerHTML = `
    <div class="hdr"><div><div class="eyebrow">${isToday ? 'Today' : fmtDate(date, { weekday: 'long' })} · ${fmtDate(date)}</div><h1>Fuel</h1></div>
      <button class="lvl" id="lvl" aria-label="Level ${prog.level}, view achievements"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" class="trk"/><circle cx="24" cy="24" r="20" class="fil" stroke-dasharray="${lvlC}" stroke-dashoffset="${lvlC * (1 - prog.into / prog.span)}"/></svg><b>${prog.level}</b><span>${prog.title}</span></button></div>
    <div class="week-head"><button class="mini-btn" data-fw="-7" aria-label="Previous week">${I.left}</button>
      <div class="grow"><b>${ws === weekStart(today()) ? 'This week' : `Week of ${fmtDate(ws)}`}</b><span class="muted small"> · ${weekHits(ws)}</span></div>
      ${isToday ? '' : '<button class="chip" id="ftoday">Today</button>'}
      <button class="mini-btn" data-fw="7" aria-label="Next week" ${addDays(ws, 7) > today() ? 'disabled' : ''}>${I.right}</button>
      <button class="mini-btn cal-btn" id="fcal" aria-label="Open calendar">${I.cal}</button></div>
    <div class="week">${week}</div>
    ${isToday ? calNoteCard() : ''}
    <div class="card hero ${st.calHit ? 'won' : ''}">
      <div class="row" style="align-items:flex-end"><div class="grow"><div class="k">Calories</div><div class="big">${lcd(Math.round(t.cal))}<span class="of">/${g.cal}</span></div></div>
        <button class="chip" id="fgoals">Targets</button></div>
      ${glowBar(pct, `${Math.round(pct * 100)}%`, pct > 1.15 ? 'over' : '')}
      <div class="hero-msg">${heroMsg}</div>
      <div class="macro-bars">${MACROS.map((m) => { const v = t[m.k], tg = g[m.k]; const p = tg ? Math.min(1, v / tg) : 0; return `<div class="mb"><div class="row"><span class="dot" style="background:${m.color}"></span><span class="grow">${m.name}</span><b>${r0(v)}</b><span class="muted">/${tg}g</span></div><div class="bar"><div style="width:${p * 100}%;${p > 0 ? 'min-width:12px;' : ''}background:linear-gradient(90deg,${tint(m.color, .45)},${m.color});box-shadow:0 0 14px ${m.color}66"></div></div></div>`; }).join('')}</div>
      <div class="hgoals">${goal(st.calHit, 'flame', 'Calories', isToday ? calS.n : 0)}${goal(st.pHit, 'bolt', 'Protein', isToday ? pS.n : 0)}${goal(st.dialed, 'target', 'Macros', 0)}</div>
    </div>
    ${meals}
    <p class="muted small" style="text-align:center">Food values are typical averages — check your labels and add your own foods for exact numbers.</p>`;
}

$('#view').addEventListener('click', (e) => {
  if (ui.tab !== 'food') return;
  const d = e.target.closest('[data-fd]'); if (d) { if (d.dataset.fd <= today()) { ui.foodDate = d.dataset.fd; haptic(6); renderFood(); } return; }
  const fw = e.target.closest('[data-fw]'); if (fw && !fw.disabled) { let nd = addDays(ui.foodDate, +fw.dataset.fw); if (nd > today()) nd = today(); ui.foodDate = nd; haptic(6); renderFood(); return; }
  if (e.target.closest('#ftoday')) { ui.foodDate = today(); haptic(6); renderFood(); return; }
  if (e.target.closest('#fcal')) return openFoodCalendar();
  if (e.target.closest('#lvl, [data-goals]')) return openAchievements();
  if (e.target.closest('#fgoals')) return openTargets(renderFood);
  if (calNoteClick(e)) return;
  const sm = e.target.closest('[data-sm]'); if (sm) return logSavedMeal(sm.dataset.sm, sm.dataset.slot);
  const fs = e.target.closest('[data-fsave]'); if (fs) return openSaveMeal(fs.dataset.fsave);
  const add = e.target.closest('[data-fadd]'); if (add) return openFoodSearch(add.dataset.fadd);
  const cp = e.target.closest('[data-fcopy]');
  if (cp) { const before = snapshot(); const n = nut.copyMeal(addDays(ui.foodDate, -1), ui.foodDate, cp.dataset.fcopy); save(true); renderFood(); celebrate(before); toast(`Copied ${n} item${n === 1 ? '' : 's'} from yesterday`); return; }
  const fe = e.target.closest('[data-fe]'); if (fe) return openEntryEditor(fe.dataset.fe);
});

// --- saved meals
const mealSub = (m) => `${fmtInt(nut.mealCals(m))} cal · ${r0(nut.mealProtein(m))}g protein`;
/** Saved meals for this part of the day, one tap to log. */
function savedChips(slot) {
  const list = nut.savedMeals().filter((m) => m.slot === slot).slice(0, 4);
  return list.map((m) => `<button class="saved-meal" data-sm="${m.id}" data-slot="${slot}"><span class="grow"><b>${esc(m.name)}</b><span>${mealSub(m)}</span></span>${I.plus}</button>`).join('');
}
function logSavedMeal(id, slot) {
  const date = ui.foodDate, before = snapshot(), m = nut.savedMeals().find((x) => x.id === id); if (!m) return;
  const ids = nut.logMeal(date, id, slot);
  save(true); renderFood(); haptic(14); celebrate(before);
  undoToast(`Logged ${esc(m.name)}`, () => { ids.forEach((x) => nut.removeEntry(date, x)); save(true); if (ui.tab === 'food') renderFood(); });
}
function openSaveMeal(slot) {
  const items = nut.dayLog(ui.foodDate).filter((e) => e.meal === slot), name = MEALS.find((m) => m.id === slot).name;
  openSheet(`${sheetHead('Save as a meal', `${items.length} item${items.length === 1 ? '' : 's'} · ${fmtInt(sum(items, (e) => e.cal * e.qty))} cal`)}
    <label class="field"><span>Name</span><input class="input" id="sm-name" maxlength="40" value="${esc(`Usual ${name.toLowerCase()}`)}"></label>
    <p class="muted small" style="margin-top:0">It shows up under ${esc(name)} whenever that’s empty, and in Add food → ★ Saved. Using the same name again replaces it.</p>
    <button class="btn" id="sm-save">Save meal</button>`,
  (sh, close) => { $('#sm-save', sh).onclick = () => {
    const n = $('#sm-name', sh).value.trim(); if (!n) { toast('Give it a name'); return; }
    nut.saveMeal(n, slot, items); save(true); close(); renderFood(); toast(`Saved ${esc(n)}`);
  }; });
}
function openMealInfo(id) {
  const m = nut.savedMeals().find((x) => x.id === id); if (!m) return;
  openSheet(`${sheetHead(esc(m.name), mealSub(m))}
    <div class="card flat">${m.items.map((e) => `<div class="list-row"><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${fmtQty(e.qty)} × ${esc(e.serving)} · ${fmtInt(e.cal * e.qty)} cal</div></div></div>`).join('')}</div>
    <label class="field"><span>Name</span><input class="input" id="mi-name" maxlength="40" value="${esc(m.name)}"></label>
    <label class="field"><span>Show under</span><select class="input" id="mi-slot">${MEALS.map((x) => `<option value="${x.id}" ${x.id === m.slot ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>
    <button class="btn" id="mi-save">Save</button><div class="spacer"></div><button class="btn danger sm" id="mi-del">Delete saved meal</button>`,
  (sh, close) => {
    $('#mi-save', sh).onclick = () => { m.name = $('#mi-name', sh).value.trim() || m.name; m.slot = $('#mi-slot', sh).value; save(true); close(); renderFood(); };
    $('#mi-del', sh).onclick = () => confirmSheet('Delete saved meal?', `${esc(m.name)}. Food you already logged stays.`, 'Delete', () => { nut.removeMeal(id); save(true); close(); renderFood(); });
  });
}

/** Before/after comparison so adding food can celebrate goals, level-ups and badges. */
function snapshot() { const p = nut.progress(); return { st: nut.status(ui.foodDate), level: p.level, badges: nut.unlockedBadges(p) }; }
function celebrate(before) {
  const p = nut.progress(); const st = nut.status(ui.foodDate); const msgs = [];
  if (!before.st.calHit && st.calHit) msgs.push(`Calorie goal hit! +${nut.XP.cal} XP`);
  if (!before.st.pHit && st.pHit) msgs.push(`Protein goal hit! +${nut.XP.p} XP`);
  if (!before.st.dialed && st.dialed) msgs.push(`Macros dialed in! +${nut.XP.dialed} XP`);
  if (p.level > before.level) msgs.push(`Level up! Lv ${p.level} · ${p.title}`);
  for (const b of nut.BADGES) if (b.test(p) && !before.badges.includes(b.id)) msgs.push(`${I[b.icon]}Badge unlocked: ${b.name}`);
  if (msgs.length) {
    haptic(30);
    msgs.forEach((m, i) => setTimeout(() => toast(m, 'pr', 3200), i * 700));
    const bar = $('.cal-bar'); const r = bar?.getBoundingClientRect();
    confetti(r ? r.left + r.width * 0.8 : innerWidth / 2, r ? r.top : innerHeight / 3);
  }
}

function foodRow(fd, attr = 'pf') {
  const fav = nut.food().favorites.includes(fd.id);
  return `<button class="list-row" data-${attr}="${esc(fd.id)}" data-name="${esc(fd.name.toLowerCase())}"><div class="grow"><div class="t">${fav ? '★ ' : ''}${esc(fd.name)}</div><div class="s">${esc(fd.serving)} · ${fmtInt(fd.cal)} cal · ${r0(fd.p)}P ${r0(fd.c)}C ${r0(fd.f)}F</div></div>${I.plus.replace('<svg', '<svg class="chev"')}</button>`;
}

function openFoodSearch(meal) {
  const F = nut.food();
  const lists = {
    recent: F.recent.map(nut.findFood).filter(Boolean),
    favorites: F.favorites.map(nut.findFood).filter(Boolean),
    mine: F.custom,
    all: nut.allFoods(),
  };
  const start = lists.recent.length ? 'recent' : 'all';
  const mealName = MEALS.find((m) => m.id === meal).name;
  let timer = 0; let ctl = null;
  openSheet(`${sheetHead(`Add to ${mealName}`)}
    <div class="fq-row"><input class="input" id="fq" type="search" enterkeyhint="search" placeholder="Search foods, brands…" autocomplete="off"><button class="scan-btn" id="fscan" aria-label="Scan a barcode">${I.barcode}</button></div>
    <div class="seg" id="ftabs">${[['recent', 'Recent'], ['favorites', '★ Saved'], ['mine', 'My foods'], ['all', 'All']].map(([k, l]) => `<button data-ft="${k}" class="${k === start ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="btn-row" style="margin:8px 0 10px"><button class="btn secondary sm" id="fquick">⚡ Quick add</button><button class="btn secondary sm" id="fnew">＋ New food</button><button class="btn secondary sm" id="fpaste" aria-label="Paste a meal">📋 Paste</button></div>
    <div class="card flat" id="flist"></div>`,
  (sh, close) => {
    let tab = start; let online = { q: '', state: 'idle', items: [] };
    const onlineHTML = (q) => {
      if (q.length < 3) return '';
      const mine = new Set(nut.food().custom.map((x) => x.id));
      const items = online.q === q ? online.items.filter((x) => !mine.has(x.id)) : [];
      const body = online.q !== q || online.state === 'loading' ? '<div class="ol-msg"><span class="spin"></span>Searching the online database…</div>'
        : online.state === 'error' ? `<div class="ol-msg">${navigator.onLine === false ? 'You\'re offline. Online search needs internet.' : 'Couldn\'t reach the online database. Try again in a moment.'}</div>`
        : items.length ? items.map((fd) => foodRow(fd, 'po')).join('') : `<div class="ol-msg">Nothing online for “${esc(q)}” either. Tap <b>＋ New food</b> to add it from the label.</div>`;
      return `<div class="ol-head">🌐 Online · Open Food Facts</div>${body}`;
    };
    const draw = () => {
      const raw = $('#fq', sh).value.trim(); const q = raw.toLowerCase();
      const src = q ? lists.all : lists[tab];
      const words = q.split(/\s+/).filter(Boolean);
      const items = src.filter((fd) => words.every((w) => fd.name.toLowerCase().includes(w)));
      const local = items.length ? items.slice(0, q ? 25 : 80).map((fd) => foodRow(fd)).join('')
        : q.length >= 3 ? '' : `<div class="empty">${q ? 'Keep typing to search online too.' : tab === 'recent' ? 'Foods you log show up here.' : tab === 'favorites' ? (nut.savedMeals().length ? '' : 'Tap ☆ on a food to save it here.') : 'Foods you create show up here.'}</div>`;
      const meals = q || tab === 'favorites' ? nut.savedMeals().filter((m) => words.every((w) => m.name.toLowerCase().includes(w))).map((m) => `<div class="list-row"><button class="grow" style="text-align:left" data-ml="${m.id}"><div class="t">${esc(m.name)}</div><div class="s">Saved meal · ${mealSub(m)}</div></button><button class="mini-btn" data-mi="${m.id}" aria-label="Edit saved meal">${I.edit}</button></div>`).join('') : '';
      $('#flist', sh).innerHTML = meals + (meals && !items.length ? '' : local) + onlineHTML(q);
    };
    const lookup = () => {
      clearTimeout(timer); ctl?.abort();
      const q = $('#fq', sh).value.trim().toLowerCase();
      if (q.length < 3) return;
      timer = setTimeout(async () => {
        ctl = new AbortController(); const my = ctl;
        online = { q, state: 'loading', items: [] }; draw();
        try { const items = await searchOnline(q, my.signal); if (my.signal.aborted) return; online = { q, state: 'done', items }; }
        catch (e) { if (my.signal.aborted) return; online = { q, state: 'error', items: [] }; }
        if ($('#fq', sh)?.value.trim().toLowerCase() === q) draw();
      }, 450);
    };
    draw();
    $('#fq', sh).addEventListener('input', () => { draw(); lookup(); });
    $('#ftabs', sh).addEventListener('click', (ev) => { const b = ev.target.closest('[data-ft]'); if (!b) return; tab = b.dataset.ft; $$('#ftabs button', sh).forEach((x) => x.classList.toggle('on', x === b)); $('#fq', sh).value = ''; draw(); });
    $('#flist', sh).addEventListener('click', (ev) => {
      const ml = ev.target.closest('[data-ml]'), mi = ev.target.closest('[data-mi]');
      if (ml || mi) { ctl?.abort(); close(); setTimeout(() => (ml ? logSavedMeal(ml.dataset.ml, meal) : openMealInfo(mi.dataset.mi)), 240); return; }
      const b = ev.target.closest('[data-pf],[data-po]'); if (!b) return;
      let fd;
      if (b.dataset.po) { const hit = online.items.find((x) => x.id === b.dataset.po); if (!hit) return; fd = nut.saveCustomFood(hit); save(true); }
      else fd = nut.findFood(b.dataset.pf);
      ctl?.abort(); close(); setTimeout(() => openServing(fd, meal), 240);
    });
    $('#fscan', sh).onclick = () => { ctl?.abort(); close(); setTimeout(() => openScanner(meal), 200); };
    getDetector().catch(() => {}); // warm up the barcode reader in the background
    $('#fquick', sh).onclick = () => { close(); setTimeout(() => openFoodForm(meal, true), 240); };
    $('#fnew', sh).onclick = () => { close(); setTimeout(() => openFoodForm(meal, false, $('#fq', sh).value.trim()), 240); };
    $('#fpaste', sh).onclick = async () => { let text = ''; try { text = await navigator.clipboard.readText(); } catch {} close(); setTimeout(() => openPasteMeal(meal, text), 240); };
  }, () => { clearTimeout(timer); ctl?.abort(); });
}

/** Full-screen camera that reads a product barcode, then looks the product up. */
function openScanner(meal) {
  const el = document.createElement('div'); el.className = 'scan';
  el.innerHTML = `<video playsinline muted autoplay></video>
    <div class="scan-frame"><i></i></div>
    <div class="scan-top"><button class="close-x" id="sc-x" aria-label="Close">${I.x}</button><b>Scan a barcode</b><button class="close-x" id="sc-torch" aria-label="Flashlight" hidden>🔦</button></div>
    <div class="scan-bottom"><div class="scan-msg" id="sc-msg"><span class="spin"></span>Starting the camera…</div>
      <button class="btn secondary sm" id="sc-type">⌨︎ Type the number instead</button></div>`;
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  const video = $('video', el); const msg = (h) => { $('#sc-msg', el).innerHTML = h; };
  let stream = null; let stop = null; let done = false; let torch = false;
  const close = () => {
    if (done) return; done = true; stop?.(); stopCamera(stream);
    el.classList.add('closing');
    setTimeout(() => { el.remove(); if (!$('#sheets').children.length && !focus.isOpen()) document.body.style.overflow = ''; }, 200);
  };
  $('#sc-x', el).onclick = close;
  $('#sc-type', el).onclick = () => { close(); setTimeout(() => openBarcodeEntry(meal), 150); };
  $('#sc-torch', el).onclick = async () => { torch = !torch; await setTorch(stream, torch).catch(() => {}); $('#sc-torch', el).classList.toggle('on', torch); };
  (async () => {
    try {
      const camera = startCamera(video);
      stream = await camera;
      if (done) { stopCamera(stream); return; }
      msg('<span class="spin"></span>Loading the barcode reader…');
      const det = await getDetector();
      if (done) return;
      msg('Fit the barcode inside the box');
      if (hasTorch(stream)) $('#sc-torch', el).hidden = false;
      stop = scanLoop(video, det, (code) => { haptic(25); el.classList.add('hit'); setTimeout(() => { close(); handleBarcode(code, meal); }, 180); });
    } catch (e) {
      if (done) return;
      const n = e?.name;
      msg(n === 'NotAllowedError' ? 'Camera access is off for Kettle. Allow it when asked, or turn it on in iPhone Settings › Safari › Camera. You can also type the number.'
        : n === 'NotFoundError' || n === 'NotSupportedError' || n === 'OverconstrainedError' ? 'No camera found on this device. Type the barcode number instead.'
        : stream ? 'The barcode reader didn’t load. Check your connection, or type the number.' : 'Couldn’t start the camera. Type the barcode number instead.');
    }
  })();
}

function openBarcodeEntry(meal) {
  openSheet(`${sheetHead('Type a barcode', 'The numbers under the bars, usually 12 or 13 digits')}
    <input class="input" id="bc-in" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="e.g. 036632019448" style="font-size:22px;letter-spacing:.08em;text-align:center">
    <div class="spacer"></div><button class="btn" id="bc-go">Look it up</button>`,
  (sh, close) => {
    const go = () => { const v = $('#bc-in', sh).value.replace(/\D/g, ''); if (v.length < 8) { toast('Barcodes have 8 to 14 digits'); return; } close(); setTimeout(() => handleBarcode(v, meal), 240); };
    $('#bc-go', sh).onclick = go;
    $('#bc-in', sh).addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
    setTimeout(() => $('#bc-in', sh)?.focus(), 300);
  });
}

async function handleBarcode(code, meal) {
  const vars = codeVariants(code);
  const mine = nut.findByCode(vars);
  if (mine) { openServing(mine, meal); return; }
  const ctl = new AbortController();
  let closeWait = openSheet(`${sheetHead('Looking it up…', `Barcode ${esc(code)}`)}<div class="ol-msg" style="justify-content:center;padding:28px"><span class="spin"></span>Checking Open Food Facts</div>`, null, () => { ctl.abort(); closeWait = null; });
  let r;
  try { r = await lookupBarcode(vars, ctl.signal); } catch { r = { error: true }; }
  if (!closeWait) return; // user closed it
  closeWait(); closeWait = null;
  await new Promise((res) => setTimeout(res, 240));
  if (r && !r.missing && !r.error) {
    const fd = nut.saveCustomFood(r); save(true); haptic(14);
    openServing(fd, meal); return;
  }
  const offline = r?.error || navigator.onLine === false;
  openSheet(`${sheetHead(offline ? 'Couldn’t look it up' : 'Not in the database yet', `Barcode ${esc(code)}${r?.name ? ` · ${esc(r.name)}` : ''}`)}
    <p class="muted" style="margin:4px 0 16px;line-height:1.5">${offline ? 'You look offline, or the food database didn’t answer. Try again in a moment.' : r?.name ? 'This product is listed but has no nutrition info. Add it once from the label and it will scan instantly from now on.' : 'Add it once from the nutrition label. Kettle remembers the barcode, so next time it scans instantly.'}</p>
    ${offline ? '<button class="btn" id="nf-retry">Try again</button><div class="spacer"></div>' : '<button class="btn" id="nf-add">＋ Add it from the label</button><div class="spacer"></div>'}
    <button class="btn secondary sm" id="nf-scan">📷 Scan something else</button>`,
  (sh, close) => {
    $('#nf-add', sh)?.addEventListener('click', () => { close(); setTimeout(() => openFoodForm(meal, false, r?.name || '', { code: vars[0] }), 240); });
    $('#nf-retry', sh)?.addEventListener('click', () => { close(); setTimeout(() => handleBarcode(code, meal), 240); });
    $('#nf-scan', sh).onclick = () => { close(); setTimeout(() => openScanner(meal), 200); };
  });
}

/** Pick servings + meal for a food (new entry), or edit an existing entry. */
function openServing(fd, meal, entry = null) {
  let qty = entry ? entry.qty : 1; let ml = entry ? entry.meal : meal;
  const base = entry || fd;
  const favId = fd?.id;
  const mineFd = !entry && fd?.cat === 'My foods' ? fd : null;
  openSheet(`${sheetHead(esc(base.name), `${esc(base.serving)}${fd?.source === 'off' ? ' · <span class="src-tag">Open Food Facts</span>' : ''}`)}
    <div class="srv"><button class="step" data-q="-0.5">−</button><input class="num-in grow" id="sq" inputmode="decimal" value="${fmtQty(qty) === '½' ? 0.5 : qty}"><button class="step" data-q="0.5">+</button></div>
    <div class="chips" style="justify-content:center;margin:10px 0 4px">${[0.5, 1, 1.5, 2, 3].map((x) => `<button class="chip" data-qs="${x}">${fmtQty(x)}×</button>`).join('')}</div>
    <div class="preview" id="sprev"></div>
    <div class="seg" id="smeal">${MEALS.map((m) => `<button data-m="${m.id}" class="${m.id === ml ? 'on' : ''}">${m.icon}</button>`).join('')}</div>
    <div class="muted small" id="smname" style="text-align:center;margin-bottom:12px"></div>
    <button class="btn" id="sadd">${entry ? 'Save' : 'Add to log'}</button>
    ${mineFd ? `<div class="spacer"></div><button class="btn secondary sm" id="sedit">✎ ${mineFd.source === 'off' ? 'Numbers look off? Fix this food' : 'Edit this food'}</button>` : ''}
    ${favId ? `<div class="spacer"></div><button class="btn secondary sm" id="sfav">${nut.food().favorites.includes(favId) ? '★ Saved to favorites' : '☆ Save to favorites'}</button>` : ''}
    ${entry ? '<div class="spacer"></div><button class="btn danger sm" id="sdel">Remove from log</button>' : ''}`,
  (sh, close) => {
    const upd = () => {
      const x = { cal: base.cal * qty, p: base.p * qty, c: base.c * qty, f: base.f * qty };
      $('#sprev', sh).innerHTML = `<div><b>${fmtInt(x.cal)}</b><span>cal</span></div>${MACROS.map((m) => `<div><b style="color:${m.color}">${r0(x[m.k])}g</b><span>${m.name}</span></div>`).join('')}`;
      $('#smname', sh).textContent = MEALS.find((m) => m.id === ml).name;
    };
    const setQ = (q) => { qty = Math.max(0.25, Math.round(q * 100) / 100); $('#sq', sh).value = qty; upd(); };
    upd();
    $$('[data-q]', sh).forEach((b) => b.onclick = () => { setQ(qty + +b.dataset.q); haptic(6); });
    $$('[data-qs]', sh).forEach((b) => b.onclick = () => { setQ(+b.dataset.qs); haptic(6); });
    $('#sq', sh).addEventListener('input', (ev) => { const v = parseFloat(ev.target.value.replace(',', '.')); if (v > 0) { qty = v; upd(); } });
    $('#smeal', sh).addEventListener('click', (ev) => { const b = ev.target.closest('[data-m]'); if (!b) return; ml = b.dataset.m; $$('#smeal button', sh).forEach((x) => x.classList.toggle('on', x === b)); upd(); });
    $('#sfav', sh)?.addEventListener('click', (ev) => { const on = nut.toggleFavorite(favId); ev.target.textContent = on ? '★ Saved to favorites' : '☆ Save to favorites'; save(true); haptic(8); });
    $('#sadd', sh).onclick = () => {
      const before = snapshot();
      if (entry) { entry.qty = qty; entry.meal = ml; } else nut.addEntry(ui.foodDate, fd, qty, ml);
      save(true); close(); haptic(14); renderFood();
      if (!entry) toast(`+ ${esc(fd.name)} · ${fmtInt(fd.cal * qty)} cal`);
      celebrate(before);
    };
    $('#sedit', sh)?.addEventListener('click', () => { close(); setTimeout(() => openFoodForm(ml, false, '', mineFd), 240); });
    $('#sdel', sh)?.addEventListener('click', () => { nut.removeEntry(ui.foodDate, entry.id); save(true); close(); renderFood(); toast('Removed'); });
  });
}

function openEntryEditor(id) {
  const entry = nut.dayLog(ui.foodDate).find((e) => e.id === id); if (!entry) return;
  openServing(entry.foodId ? nut.findFood(entry.foodId) || null : null, entry.meal, entry);
}

/** Quick add (just numbers) or create a reusable food from a nutrition label. */
function openFoodForm(meal, quick, name = '', edit = null) {
  const val = (k) => (edit ? esc(String(edit[k] ?? '')) : '');
  openSheet(`${sheetHead(quick ? 'Quick add' : edit?.id ? 'Edit food' : 'New food', quick ? 'Log numbers without saving a food' : edit?.id ? 'Match it to your label. Saved for next time.' : edit?.code ? `Barcode ${esc(edit.code)} · type it in once and it scans instantly next time` : 'Saved to My foods so you can reuse it')}
    <label class="field"><span>Name${quick ? ' (optional)' : ''}</span><input class="input" id="ff-name" value="${edit?.name ? val('name') : esc(name)}" placeholder="${quick ? 'Quick add' : 'e.g. Costco rotisserie chicken'}"></label>
    ${quick ? '' : `<label class="field"><span>Serving size</span><input class="input" id="ff-srv" value="${val('serving')}" placeholder="e.g. 1 cup, 2 oz, 1 bar"></label>`}
    <div class="grid2"><label class="field"><span>Protein g</span><input class="input" id="ff-p" inputmode="decimal" value="${val('p')}"></label>
      <label class="field"><span>Carbs g</span><input class="input" id="ff-c" inputmode="decimal" value="${val('c')}"></label>
      <label class="field"><span>Fat g</span><input class="input" id="ff-f" inputmode="decimal" value="${val('f')}"></label>
      <label class="field"><span>Calories</span><input class="input" id="ff-cal" inputmode="decimal" value="${val('cal')}" placeholder="auto"></label></div>
    <p class="muted small" style="margin-top:-4px">Leave calories blank to work them out from the macros (4/4/9 per gram).</p>
    <button class="btn" id="ff-save">${quick ? 'Add to log' : 'Save & choose servings'}</button>`,
  (sh, close) => {
    const v = (id) => parseFloat(($(id, sh).value || '').replace(',', '.')) || 0;
    const auto = () => { $('#ff-cal', sh).placeholder = `auto · ${fmtInt(v('#ff-p') * 4 + v('#ff-c') * 4 + v('#ff-f') * 9)}`; };
    ['#ff-p', '#ff-c', '#ff-f'].forEach((id) => $(id, sh).addEventListener('input', auto));
    $('#ff-save', sh).onclick = () => {
      const p = v('#ff-p'), c = v('#ff-c'), f = v('#ff-f'); const cal = v('#ff-cal') || Math.round(p * 4 + c * 4 + f * 9);
      const nm = $('#ff-name', sh).value.trim();
      if (!cal) { toast('Enter calories or macros'); return; }
      if (!quick && !nm) { toast('Give the food a name'); return; }
      if (quick) {
        const before = snapshot();
        nut.addEntry(ui.foodDate, { name: nm || 'Quick add', serving: 'quick add', cal, p, c, f }, 1, meal);
        save(true); close(); renderFood(); toast(`+ ${fmtInt(cal)} cal`); celebrate(before);
      } else {
        const fd = nut.saveCustomFood({ ...(edit || {}), name: nm, serving: $('#ff-srv', sh).value.trim() || '1 serving', cal, p, c, f });
        save(true); close(); setTimeout(() => openServing(fd, meal), 240);
      }
    };
  });
}

/** Paste a meal: a line like  kettle:{"items":[{"name":"…","cal":500,"p":30,"c":40,"f":20},{"id":"egg","qty":2}]}
 *  Items name a built-in/saved food by id (with qty), or give their own numbers. Shows a preview before adding. */
function parsePastedMeal(text) {
  const m = String(text || '').match(/kettle:\s*(\{[\s\S]*\})/i);
  if (!m) return null;
  let doc; try { doc = JSON.parse(m[1]); } catch { return null; }
  const num = (x, max) => Math.max(0, Math.min(max, +x || 0));
  const items = (Array.isArray(doc.items) ? doc.items : []).slice(0, 30).map((it) => {
    const qty = num(it.qty ?? 1, 50) || 1;
    const known = it.id ? nut.findFood(String(it.id)) : null;
    if (known) return { fd: known, qty };
    const fd = { name: String(it.name || 'Food').slice(0, 80), serving: String(it.serving || '1 serving').slice(0, 40), cal: num(it.cal, 5000), p: num(it.p, 500), c: num(it.c, 500), f: num(it.f, 500) };
    if (!fd.cal) fd.cal = Math.round(fd.p * 4 + fd.c * 4 + fd.f * 9);
    return fd.cal ? { fd, qty } : null;
  }).filter(Boolean);
  const meal = MEALS.some((x) => x.id === doc.meal) ? doc.meal : null;
  return items.length ? { items, meal } : null;
}
function openPasteMeal(meal, text = '') {
  const parsed = parsePastedMeal(text);
  if (!parsed) {
    return openSheet(`${sheetHead('Paste a meal', 'Paste the line Claude gave you (it starts with kettle:)')}
      <textarea class="input" id="pm-text" rows="5" style="height:auto;padding:12px 14px;font-size:16px" placeholder="kettle:{…}"></textarea>
      <button class="btn" id="pm-go" style="margin-top:12px">Preview</button>`,
    (sh, close) => { $('#pm-go', sh).onclick = () => {
      const t = $('#pm-text', sh).value; if (!parsePastedMeal(t)) return toast('That doesn’t look like a Kettle meal line');
      close(); setTimeout(() => openPasteMeal(meal, t), 240);
    }; });
  }
  const ml = parsed.meal || meal; const mealName = MEALS.find((m) => m.id === ml).name;
  const tot = parsed.items.reduce((t, { fd, qty }) => ({ cal: t.cal + fd.cal * qty, p: t.p + fd.p * qty, c: t.c + fd.c * qty, f: t.f + fd.f * qty }), { cal: 0, p: 0, c: 0, f: 0 });
  openSheet(`${sheetHead(`Add to ${mealName}`, `${parsed.items.length} item${parsed.items.length > 1 ? 's' : ''} · ${fmtInt(tot.cal)} cal · ${Math.round(tot.p)}P ${Math.round(tot.c)}C ${Math.round(tot.f)}F`)}
    <div class="card flat">${parsed.items.map(({ fd, qty }) => `<div class="list-row"><div class="grow"><div class="t">${esc(fd.name)}</div><div class="s">${qty === 1 ? '' : `${qty} × `}${esc(fd.serving || '')} · ${Math.round(fd.p * qty)}P ${Math.round(fd.c * qty)}C ${Math.round(fd.f * qty)}F</div></div><b>${fmtInt(fd.cal * qty)}</b></div>`).join('')}</div>
    <button class="btn" id="pm-add" style="margin-top:14px">Add all to ${esc(mealName)}</button>`,
  (sh, close) => { $('#pm-add', sh).onclick = () => {
    const before = snapshot();
    for (const { fd, qty } of parsed.items) nut.addEntry(ui.foodDate, fd, qty, ml);
    save(true); close(); renderFood(); toast(`+ ${fmtInt(tot.cal)} cal`); celebrate(before); haptic(14);
  }; });
}

function openAchievements() {
  const p = nut.progress(); const got = nut.unlockedBadges(p);
  const calS = nut.streak('calHit'), pS = nut.streak('pHit');
  openSheet(`${sheetHead(`Level ${p.level} · ${p.title}`, `${fmtInt(p.xp)} XP total · ${fmtInt(p.span - p.into)} XP to level ${p.level + 1}`)}
    <div class="xpbar"><div style="width:${(p.into / p.span) * 100}%"></div></div>
    <div class="stat-row" style="justify-content:space-around;text-align:center;margin:16px 0">
      <div class="stat"><b>${calS.n}</b><span>Calorie streak</span></div><div class="stat"><b>${pS.n}</b><span>Protein streak</span></div><div class="stat"><b>${p.bestCal}</b><span>Best streak</span></div></div>
    <div class="section-title">Badges · ${got.length}/${nut.BADGES.length}</div>
    <div class="badges">${nut.BADGES.map((b) => `<div class="bdg ${got.includes(b.id) ? 'on' : ''}"><div class="bi">${I[b.icon]}</div><b>${b.name}</b><span>${b.desc}</span></div>`).join('')}</div>
    <div class="section-title">How to earn XP</div>
    <div class="card small" style="line-height:1.7">
      Hitting calories means 95–115% of your target.<br>
      +${nut.XP.log} XP per food logged (up to ${nut.XP.logCap}/day)<br>
      +${nut.XP.cal} XP for hitting calories, plus +${nut.XP.streakPerDay} per day of streak (up to +${nut.XP.streakCap})<br>
      +${nut.XP.p} XP for hitting protein<br>
      +${nut.XP.dialed} XP when all three macros land within 10%</div>`);
}

function openTargets(after) {
  const n = state.settings.nutrition;
  openSheet(`${sheetHead('Daily targets')}<div class="grid2">
    <label class="field"><span>Calories</span><input class="input" id="m-cal" inputmode="numeric" value="${n.cal}"></label>
    <label class="field"><span>Protein g</span><input class="input" id="m-p" inputmode="numeric" value="${n.p}"></label>
    <label class="field"><span>Carbs g</span><input class="input" id="m-c" inputmode="numeric" value="${n.c}"></label>
    <label class="field"><span>Fat g</span><input class="input" id="m-f" inputmode="numeric" value="${n.f}"></label></div>
    <div class="grid2"><label class="field"><span>Target gain min lb/wk</span><input class="input" id="g-lo" inputmode="decimal" value="${state.settings.gainTarget[0]}"></label>
    <label class="field"><span>Target gain max lb/wk</span><input class="input" id="g-hi" inputmode="decimal" value="${state.settings.gainTarget[1]}"></label></div>
    ${state.settings.autoCal === false ? '' : '<p class="muted small" style="margin-top:0">Automatic calorie target is on: Kettle rechecks this against your weight trend every 2 weeks. Turn it off on the Body tab.</p>'}
    <button class="btn" id="msave">Save</button>`, (sh, close) => {
    $('#msave', sh).onclick = () => {
      const nx = { cal: +$('#m-cal', sh).value || 0, p: +$('#m-p', sh).value || 0, c: +$('#m-c', sh).value || 0, f: +$('#m-f', sh).value || 0 };
      if (['cal', 'p', 'c', 'f'].some((k) => nx[k] !== n[k])) nut.setTargets(nx);
      state.settings.gainTarget = [+$('#g-lo', sh).value || 0.5, +$('#g-hi', sh).value || 1];
      save(true); close(); after();
    };
  });
}

// ================================================================= PLAN
function renderPlan() {
  $('#view').innerHTML = `<div class="hdr"><div><div class="eyebrow">Upper / Lower · double progression</div><h1>Plan</h1></div><div class="row"><button class="icon-btn plain" id="settings" aria-label="Settings">${I.gear}</button></div></div>
    ${state.routine.map((d) => `<div class="section-title"><span>${esc(d.name)} · ${d.weekday != null ? WDL[d.weekday] : 'Any day'}</span><button class="chip" data-dayedit="${d.id}">Edit day</button></div>
      <div class="card flat">${d.items.map((it, i) => { const e = ex(it.exId); if (!e) return ''; return `<div class="list-row">
        <div class="thumb">${figureSVG(e.illus, 0.5)}</div>
        <button class="grow" style="text-align:left" data-itemedit="${d.id}|${it.exId}"><div class="t">${esc(e.name)}</div><div class="s">${it.sets} × ${it.repMin}–${it.repMax}${e.perSide ? ` /${sideWord(e)}` : ''} · rest ${fmtClock(restFor(e))} · +${e.increment || 0} lb</div></button>
        <button class="mini-btn" data-mv="${d.id}|${i}|-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${I.up}</button>
        <button class="mini-btn" data-mv="${d.id}|${i}|1" ${i === d.items.length - 1 ? 'disabled' : ''} aria-label="Move down">${I.down}</button></div>`; }).join('')}
        <button class="list-row" data-additem="${d.id}" style="color:var(--accent);font-weight:700;justify-content:center">+ Add exercise</button></div>`).join('')}
    <div class="spacer"></div><button class="btn secondary" id="settings2">${'Settings, backup & restore'}</button>
    <p class="muted small" style="text-align:center;margin-top:14px">Kettle ${APP_VERSION}</p>`;
}

$('#view').addEventListener('click', (e) => {
  if (ui.tab !== 'plan') return;
  if (e.target.closest('#settings, #settings2')) return openSettings();
  const mv = e.target.closest('[data-mv]');
  if (mv && !mv.disabled) {
    const [dId, i, dir] = mv.dataset.mv.split('|'); const d = day(dId); const a = +i, b = a + +dir;
    [d.items[a], d.items[b]] = [d.items[b], d.items[a]]; save(); haptic(6); renderPlan(); return;
  }
  const ie = e.target.closest('[data-itemedit]'); if (ie) { const [dId, exId] = ie.dataset.itemedit.split('|'); return openItemEditor(dId, exId); }
  const ai = e.target.closest('[data-additem]'); if (ai) return openAddExercise(ai.dataset.additem);
  const de = e.target.closest('[data-dayedit]'); if (de) return openDayEditor(de.dataset.dayedit);
});

const restOpts = [0, 45, 60, 75, 90, 120, 150, 180, 240];
function openItemEditor(dayId, exId) {
  const d = day(dayId); const it = d?.items.find((x) => x.exId === exId); const e = ex(exId);
  if (!it) { openHowTo(exId); return; }
  openSheet(`${sheetHead('Edit exercise', `${esc(d.name)} · changes to name, rest & form apply everywhere`)}
    <label class="field"><span>Name</span><input class="input" id="f-name" value="${esc(e.name)}"></label>
    <div class="grid3"><label class="field"><span>Sets</span><input class="input" id="f-sets" inputmode="numeric" value="${it.sets}"></label>
      <label class="field"><span>Reps min</span><input class="input" id="f-min" inputmode="numeric" value="${it.repMin}"></label>
      <label class="field"><span>Reps max</span><input class="input" id="f-max" inputmode="numeric" value="${it.repMax}"></label></div>
    <div class="grid2"><label class="field"><span>Weight jump (lb)</span><input class="input" id="f-inc" inputmode="decimal" value="${e.increment ?? 5}"></label>
      <label class="field"><span>Rest</span><select class="input" id="f-rest">${restOpts.map((r) => `<option value="${r}" ${(e.rest || 0) === r ? 'selected' : ''}>${r ? fmtClock(r) : `Auto (${fmtClock(e.type === 'compound' ? state.settings.restCompound : state.settings.restIsolation)})`}</option>`).join('')}</select></label></div>
    <div class="grid2"><label class="field"><span>Type</span><select class="input" id="f-type"><option value="compound" ${e.type === 'compound' ? 'selected' : ''}>Compound</option><option value="isolation" ${e.type !== 'compound' ? 'selected' : ''}>Isolation</option></select></label>
      <label class="field"><span>Main muscle</span><select class="input" id="f-mus">${Object.entries(MUSCLES).map(([k, v]) => `<option value="${k}" ${e.muscles?.[0] === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <label class="field"><span>Illustration</span><select class="input" id="f-ill">${FIGURE_KEYS.map((k) => `<option value="${k}" ${e.illus === k ? 'selected' : ''}>${FIGURE_LABELS[k]}</option>`).join('')}</select></label>
    <div class="toggle"><span>Log per arm / per leg</span><button class="switch ${e.perSide ? 'on' : ''}" id="f-side" aria-label="Per side"></button></div>
    <div class="spacer"></div><button class="btn" id="f-save">Save</button><div class="spacer"></div>
    <button class="btn danger sm" id="f-del">Remove from ${esc(d.name)}</button>`,
  (sh, close) => {
    $('#f-side', sh).onclick = (ev) => ev.currentTarget.classList.toggle('on');
    $('#f-save', sh).onclick = () => {
      const mn = Math.max(1, +$('#f-min', sh).value || 1), mx = Math.max(mn, +$('#f-max', sh).value || mn);
      it.sets = Math.max(1, Math.min(10, +$('#f-sets', sh).value || 3)); it.repMin = mn; it.repMax = mx;
      e.name = $('#f-name', sh).value.trim() || e.name; e.increment = +$('#f-inc', sh).value || 0; e.rest = +$('#f-rest', sh).value || 0;
      e.type = $('#f-type', sh).value; const m = $('#f-mus', sh).value; e.muscles = [m, ...(e.muscles || []).filter((x) => x !== m)];
      e.illus = $('#f-ill', sh).value; e.perSide = $('#f-side', sh).classList.contains('on');
      syncDraftSets(dayId, it);
      save(true); close(); render(); toast('Saved');
    };
    $('#f-del', sh).onclick = () => confirmSheet(`Remove ${e.name}?`, `It will be removed from ${esc(d.name)}. Your logged history is kept.`, 'Remove', () => {
      d.items = d.items.filter((x) => x !== it);
      const s = state.sessions.find((x) => x.date === today() && x.dayId === dayId);
      if (s) s.entries = s.entries.filter((x) => x.exId !== exId || doneSets(x).length);
      save(true); close(); render();
    });
  });
}

/** When the set count changes, grow/shrink today's draft rows to match. */
function syncDraftSets(dayId, it) {
  const s = state.sessions.find((x) => x.date === today() && x.dayId === dayId); if (!s) return;
  const entry = s.entries.find((x) => x.exId === it.exId); if (!entry) return;
  let work = entry.sets.filter((x) => !x.warmup).length;
  while (work < it.sets) { const lw = entry.sets.at(-1); entry.sets.push({ w: lw?.w ?? '', r: lw?.r ?? '', warmup: false, done: false }); work++; }
  for (let j = entry.sets.length - 1; j >= 0 && work > it.sets; j--) if (!entry.sets[j].warmup && !entry.sets[j].done) { entry.sets.splice(j, 1); work--; }
}

function openAddExercise(dayId) {
  const d = day(dayId);
  openExercisePicker(`Add to ${esc(d.name)}`, '', d.items.map((it) => it.exId), (exId) => {
    d.items.push({ exId, ...rangeFor(exId) }); save(true); render(); toast(`Added ${esc(ex(exId).name)}`);
  });
}

/** Searchable exercise list + "create new". onPick(exId) runs after the sheet closes. */
function openExercisePicker(title, sub, excludeIds, onPick) {
  const avail = Object.values(state.exercises).filter((e) => !excludeIds.includes(e.id)).sort((a, b) => a.name.localeCompare(b.name));
  openSheet(`${sheetHead(title, sub)}
    <input class="input" id="q" placeholder="Search exercises" autocomplete="off">
    <div class="card flat" style="margin-top:10px" id="lib">${avail.map((e) => `<button class="list-row" data-pick="${e.id}" data-name="${esc(e.name.toLowerCase())}"><div class="thumb">${figureSVG(e.illus, 0.5)}</div><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${(e.muscles || []).map((m) => MUSCLES[m]).join(', ')}</div></div>${I.plus.replace('<svg', '<svg class="chev"')}</button>`).join('')}</div>
    <div class="section-title">Or create a new one</div>
    <label class="field"><span>Name</span><input class="input" id="n-name" placeholder="e.g. Cable fly"></label>
    <div class="grid2"><label class="field"><span>Main muscle</span><select class="input" id="n-mus">${Object.entries(MUSCLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="field"><span>Type</span><select class="input" id="n-type"><option value="isolation">Isolation</option><option value="compound">Compound</option></select></label></div>
    <div class="grid2"><label class="field"><span>Equipment</span><select class="input" id="n-eq"><option value="machine">Machine</option><option value="cable">Cable</option><option value="dumbbell">Dumbbell</option><option value="barbell">Barbell</option><option value="bodyweight">Bodyweight</option></select></label>
      <label class="field"><span>Illustration</span><select class="input" id="n-ill">${FIGURE_KEYS.map((k) => `<option value="${k}">${FIGURE_LABELS[k]}</option>`).join('')}</select></label></div>
    <button class="btn" id="n-add">Create & add</button>`,
  (sh, close) => {
    const add = (exId) => { close(); onPick(exId); };
    $('#q', sh).addEventListener('input', (ev) => { const q = ev.target.value.toLowerCase(); $$('[data-pick]', sh).forEach((b) => { b.hidden = !b.dataset.name.includes(q); }); });
    $('#lib', sh).addEventListener('click', (ev) => { const b = ev.target.closest('[data-pick]'); if (b) add(b.dataset.pick); });
    $('#n-add', sh).onclick = () => {
      const name = $('#n-name', sh).value.trim(); if (!name) { toast('Give it a name'); return; }
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Math.random().toString(36).slice(2, 6);
      const eq = $('#n-eq', sh).value;
      state.exercises[id] = { id, name, type: $('#n-type', sh).value, equipment: eq, increment: eq === 'machine' || eq === 'cable' ? 10 : 5, muscles: [$('#n-mus', sh).value], illus: $('#n-ill', sh).value, perSide: false, cues: [], mistakes: [] };
      add(id);
    };
  });
}

function openDayEditor(dayId) {
  const d = day(dayId);
  openSheet(`${sheetHead('Edit day')}
    <label class="field"><span>Name</span><input class="input" id="d-name" value="${esc(d.name)}"></label>
    <label class="field"><span>Scheduled on</span><select class="input" id="d-wd"><option value="">Any day (pick manually)</option>${WDL.map((w, i) => `<option value="${i}" ${d.weekday === i ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
    <p class="muted small">The Workout tab auto-opens the day scheduled for today. Two days can't share a weekday — the other one becomes "Any day".</p>
    <button class="btn" id="d-save">Save</button>`,
  (sh, close) => {
    $('#d-save', sh).onclick = () => {
      d.name = $('#d-name', sh).value.trim() || d.name;
      const wd = $('#d-wd', sh).value === '' ? null : +$('#d-wd', sh).value;
      if (wd != null) state.routine.forEach((r) => { if (r !== d && r.weekday === wd) r.weekday = null; });
      d.weekday = wd; ui.pickedToday = null;
      save(true); close(); render();
    };
  });
}

// ================================================================= SETTINGS / BACKUP
function openSettings() {
  const st = state.settings;
  const sel = (id, val, opts) => `<select class="input" id="${id}">${opts.map((o) => `<option value="${o}" ${val === o ? 'selected' : ''}>${fmtClock(o)}</option>`).join('')}</select>`;
  const sw = (id, on, label, sub = '') => `<div class="toggle"><span>${label}${sub ? `<div class="muted small" style="font-weight:500">${sub}</div>` : ''}</span><button class="switch ${on ? 'on' : ''}" data-sw="${id}" aria-label="${label}"></button></div>`;
  openSheet(`${sheetHead('Settings')}
    <div class="section-title" style="margin-top:4px">Rest timer defaults</div>
    <div class="grid3"><label class="field"><span>Compound</span>${sel('s-comp', st.restCompound, [90, 120, 150, 180, 210, 240])}</label>
      <label class="field"><span>Isolation</span>${sel('s-iso', st.restIsolation, [45, 60, 75, 90, 120])}</label>
      <label class="field"><span>Warm-up</span>${sel('s-wu', st.restWarmup, [30, 45, 60, 90])}</label></div>
    ${sw('sound', st.sound, 'Sound when rest is over')}
    ${sw('taps', st.taps !== false, 'Set and PR sounds', 'Plays alongside your music. Silent mode mutes it.')}
    ${sw('vibrate', st.vibrate, 'Vibration', 'Works on Android. iPhone browsers don’t allow web apps to vibrate.')}
    ${sw('wakeLock', st.wakeLock !== false, 'Keep screen awake during workouts')}
    <div class="section-title">Cloud sync</div>
    <div class="card" id="syncbox">${syncBox()}</div>
    <div class="section-title">Weekly recap notification</div>
    <div class="card" id="pushbox">${pushBox()}</div>
    <div class="section-title">Backup</div>
    <div class="btn-row"><button class="btn secondary sm" id="exp">Export JSON</button><button class="btn secondary sm" id="imp">Import JSON</button></div>
    <input type="file" id="impf" accept="application/json,.json" hidden>
    <p class="muted small">${sync.isConnected() ? 'Cloud sync keeps a copy in your GitHub account. A file backup is still handy now and then.' : 'Without cloud sync, everything is stored on this device only. Export a backup now and then, and before switching phones.'}</p>
    <div class="section-title">Danger zone</div>
    <button class="btn danger sm" id="reset">Reset everything to the starting plan</button>
    <p class="muted small" style="text-align:center;margin-top:18px">Kettle ${APP_VERSION} · works offline · ${sortedSessions().length} workouts · ${state.bodyweight.length} weigh-ins</p>`,
  (sh, close) => {
    const upd = () => { st.restCompound = +$('#s-comp', sh).value; st.restIsolation = +$('#s-iso', sh).value; st.restWarmup = +$('#s-wu', sh).value; save(true); };
    ['#s-comp', '#s-iso', '#s-wu'].forEach((id) => $(id, sh).addEventListener('change', upd));
    $$('[data-sw]', sh).forEach((b) => b.addEventListener('click', () => { b.classList.toggle('on'); st[b.dataset.sw] = b.classList.contains('on'); save(true); haptic(6); }));
    mountSyncBox(sh); mountPushBox(sh);
    $('#exp', sh).onclick = exportData;
    $('#imp', sh).onclick = () => $('#impf', sh).click();
    $('#impf', sh).onchange = async (ev) => {
      const file = ev.target.files[0]; if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || !data.exercises || !data.routine || !Array.isArray(data.sessions)) throw new Error('Not a Kettle backup');
        confirmSheet('Replace all data?', `This backup has ${data.sessions.length} sessions and ${(data.bodyweight || []).length} weigh-ins. It will replace what's on this device.`, 'Import', () => {
          replaceState(data); ui.pickedToday = null; close(); render(); toast('Backup restored ✓');
        }, false);
      } catch (err) { toast(`Import failed: ${esc(err.message)}`); }
      ev.target.value = '';
    };
    $('#reset', sh).onclick = () => confirmSheet('Reset everything?', 'Deletes all logged workouts and weigh-ins and restores the starting plan and seed history. Export a backup first!', 'Reset', () => {
      resetState(); stopTimer(); ui.pickedToday = null; close(); render(); toast('Reset complete');
    });
  });
}


// ---------------------------------------------------------------- cloud sync UI
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : fmtDate(ymd(new Date(t))); };
function syncBox() {
  const st = sync.status();
  if (!st.connected) return `
    <p style="margin:0 0 12px;line-height:1.5">Keep a copy of your workouts, food log and weigh-ins in your GitHub account, so a new phone or a reinstall picks up where you left off.</p>
    <ol class="muted small" style="margin:0 0 14px;padding-left:18px;line-height:1.6">
      <li>Tap <b>Create token</b> and sign in to GitHub.</li>
      <li>Set <b>Expiration</b> to <b>No expiration</b>, keep only <b>gist</b> ticked, then tap <b>Generate token</b>.</li>
      <li>Copy the token, come back, paste it below.</li></ol>
    <a class="btn secondary sm" href="${sync.TOKEN_URL}" target="_blank" rel="noopener" style="margin-bottom:10px">Create token on GitHub ↗</a>
    <label class="field" style="margin-bottom:10px"><span>GitHub token</span><input class="input" id="sync-tok" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ghp_…"></label>
    <button class="btn sm" id="sync-go" style="width:100%">Turn on sync</button>
    <p class="muted small" style="margin:10px 0 0">Data is saved as a secret gist: not listed or searchable, but anyone with its exact link could open it. The token can only touch your gists.</p>`;
  return `
    <div class="row" style="gap:10px"><div class="grow"><b>${st.error ? 'Sync problem' : st.busy ? 'Syncing…' : 'Synced'}</b>
      <div class="muted small">${st.error ? esc(st.error) : `GitHub · ${esc(st.login)} · ${st.lastSync ? ago(st.lastSync) : 'not yet'}`}</div></div>
      <button class="chip" id="sync-now">Sync now</button></div>
    ${st.authError ? `<label class="field" style="margin:12px 0 10px"><span>New GitHub token</span><input class="input" id="sync-tok" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ghp_…"></label>
      <div class="btn-row"><a class="btn secondary sm" href="${sync.TOKEN_URL}" target="_blank" rel="noopener">Create token ↗</a><button class="btn sm" id="sync-go">Reconnect</button></div>` : ''}
    <button class="btn secondary sm" id="sync-off" style="width:100%;margin-top:12px">Turn off sync on this device</button>`;
}
function mountSyncBox(sh) {
  const box = $('#syncbox', sh); if (!box) return;
  const paint = () => { box.innerHTML = syncBox(); wire(); mountPushBox(sh, true); };
  const wire = () => {
    const go = $('#sync-go', box);
    if (go) go.onclick = async () => {
      const tok = $('#sync-tok', box).value.trim();
      if (!tok) return toast('Paste your GitHub token first');
      go.disabled = true; go.textContent = 'Connecting…';
      try { await sync.connect(tok); toast('Cloud sync is on ✓'); }
      catch (e) { toast(esc(e.message || 'Could not connect')); }
      paint();
    };
    const now = $('#sync-now', box);
    if (now) now.onclick = async () => { now.textContent = 'Syncing…'; await sync.syncNow(); paint(); };
    const off = $('#sync-off', box);
    if (off) off.onclick = () => confirmSheet('Turn off sync?', 'This device stops syncing and forgets the token. Your data stays on this phone and in your GitHub gist.', 'Turn off', () => { sync.disconnect(); paint(); }, false);
  };
  wire();
  syncPaint = paint;
}
let syncPaint = null;

// ---------------------------------------------------------------- weekly recap notification UI
function pushBox() {
  const p = (t) => `<p style="margin:0;line-height:1.5">${t}</p>`;
  if (!push.supported()) return p('Notifications work in the installed app: open Kettle from its icon on your Home Screen (iPhone needs iOS 16.4 or later).');
  if (!sync.isConnected()) return p('Get a notification every Saturday at 8 AM when your week is ready. <b>Turn on Cloud sync first</b> — the reminder is sent from your own GitHub account.');
  const repo = push.repoUrl(sync.status().login);
  if (!repo) return p('The Saturday notification is sent by the GitHub account that hosts this copy of Kettle, so it only works for its owner.');
  if (!push.isOn()) return `${p('Get a notification every Saturday at 8 AM when your week is ready.')}
    ${push.denied() ? '<p class="muted small" style="margin:10px 0 0">Notifications are blocked for Kettle. Allow them in iPhone Settings → Notifications → Kettle.</p>' : ''}
    <button class="btn sm" id="push-on" style="width:100%;margin-top:12px">Turn on notification</button>`;
  return `<b>On for this phone</b><div class="muted small">Saturdays at 8 AM, ${esc(push.zone())} time</div>
    <ol class="muted small" style="margin:12px 0;padding-left:18px;line-height:1.6">
      <li>One-time setup: tap <b>Copy code</b>, then <b>Open GitHub</b>.</li>
      <li>Name: <b>KETTLE_GIST_ID</b>. Secret: paste the code. Tap <b>Add secret</b>.</li>
      <li>To test: tap <b>Send a test</b>, then <b>Run workflow</b> on GitHub.</li></ol>
    <div class="btn-row"><button class="btn sm" id="push-copy">Copy code</button><a class="btn secondary sm" href="${repo}/settings/secrets/actions/new" target="_blank" rel="noopener">Open GitHub ↗</a></div>
    <a class="btn secondary sm" href="${repo}/actions/workflows/weekly-recap.yml" target="_blank" rel="noopener" style="margin-top:10px">Send a test ↗</a>
    <button class="btn secondary sm" id="push-off" style="width:100%;margin-top:10px">Turn off notification</button>`;
}
function mountPushBox(sh, repaint = false) {
  const box = $('#pushbox', sh); if (!box) return;
  if (repaint) box.innerHTML = pushBox();
  const on = $('#push-on', box), off = $('#push-off', box), copy = $('#push-copy', box);
  const run = (btn, busy, fn, done) => { btn.onclick = async () => { btn.disabled = true; btn.textContent = busy; try { await fn(); toast(done); } catch (e) { toast(esc(e.message || 'That didn’t work')); } mountPushBox(sh, true); }; };
  if (on) run(on, 'Turning on…', push.enable, 'Phone is ready — finish the GitHub step');
  if (off) run(off, 'Turning off…', push.disable, 'Notification is off');
  if (copy) copy.onclick = async () => { try { await navigator.clipboard.writeText(sync.gistId()); toast('Code copied'); } catch { toast(`Code: ${esc(sync.gistId())}`, '', 15000); } };
}

async function exportData() {
  const json = JSON.stringify({ ...state, exportedAt: new Date().toISOString(), app: 'Kettle' }, null, 2);
  const name = `kettle-backup-${today()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'Kettle backup' }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Backup downloaded');
}

// ================================================================= boot
const BUSY = '.sheet-wrap, .wrapd, .fx, .rest, .prx'; // never reload or change targets underneath these
focus.initFocus({
  session: currentSession, timer: () => timer, tick: tickTimer, stopTimer, adjust: adjustTimer, awake: () => keepAwake(!!currentSession()?.startedAt),
  render, save, haptic, num, side: sideWord, confetti, prSound: () => sound('pr'),
  menu: openExerciseActions, howTo: openHowTo, notes: openNotes, apply: applyTarget, addSet, finish: finishWorkout,
  light: (id) => { const r = todayRow(id); lighten(r.entry, r.item, currentSession().id); save(); haptic(10); },
  log: (entry, i, w, r) => commitSet(currentSession(), entry, i, w, r), unlog: unlogSet,
});
for (const k of ['kettle.ai', 'kettle.chat']) localStorage.removeItem(k); // left over from the coach in v21
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  tickTimer();
  if (ui.tab === 'today' && ui.pickedToday !== today()) render();
  if (ui.tab === 'today') { const s = ui.dayId && state.sessions.find((x) => x.date === today() && x.dayId === ui.dayId); keepAwake(!!(s && s.startedAt && !s.finishedAt)); }
});

onSaveFailed(() => toast('Your phone’s storage for Kettle is full, so new entries aren’t being saved. Export a backup in Plan → Settings.', '', 12000));

sync.initSync({
  applied: (msg) => { if (!focus.isOpen()) ui.pickedToday = null; render(); toast(msg); },
  statusChanged: () => { if (syncPaint && document.getElementById('syncbox')) syncPaint(); },
});

const startTab = new URLSearchParams(location.search).get('tab');
setTab(['today', 'history', 'food', 'body', 'plan'].includes(startTab) ? startTab : 'today');
if (ui.tab === 'today') focus.resume();
save(true); // baseline, so the first real change counts as one
const fromNotification = () => { if (!openLatestRecap()) { ui.progMode = 'sessions'; setTab('history'); } };
if (new URLSearchParams(location.search).has('recap')) { history.replaceState(null, '', location.pathname); setTimeout(fromNotification, 300); }
else setTimeout(() => maybeAutoRecap(), 700);
setTimeout(() => push.refresh(), 4000);
// after the first sync, so the decision uses the newest weigh-ins and never fights another device
const dailyCheck = async () => { await sync.syncNow(); if (!document.querySelector(BUSY) && !document.activeElement?.matches?.('input, textarea')) runAutoCal(); };
setTimeout(dailyCheck, 3000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(() => maybeAutoRecap(), 700); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'open-recap') fromNotification(); });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // iPhone home-screen apps often resume instead of relaunching: check for updates whenever the app comes back
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg?.update().catch(() => {}); });
  }).catch((e) => console.warn('SW failed', e));
  // When a new version takes over, reload once so it's used right away (data is saved first)
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    // not while a form is open or something is being typed: that text would be lost
    const go = () => { if (document.querySelector(BUSY) || document.activeElement?.matches?.('input, textarea')) return setTimeout(go, 3000); save(true); location.reload(); };
    go();
  });
}
