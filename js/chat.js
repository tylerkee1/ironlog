// Coach tab: the chat screen, first-time setup and coach settings. The talking to Claude happens in ai.js.
import * as ai from './ai.js';
import { ymd, fmtInt, ex } from './store.js';
import { stalledLifts } from './coach.js';
import * as nut from './nutrition.js';
import { I } from './icons.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let A = {}, streaming = '', status = '', draft = '';
const onTab = () => document.body.dataset.tab === 'coach';

/** Small, safe formatter: everything is escaped first, then **bold**, lists and paragraphs are added. */
export function format(src) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '$1').replace(/(^|[\s(])\*([^\s*][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
  let out = '', list = '', para = [];
  const flushP = () => { if (para.length) out += `<p>${para.join('<br>')}</p>`; para = []; };
  const flushL = () => { if (list) out += `</${list}>`; list = ''; };
  for (const line of src.split('\n')) {
    const b = line.match(/^\s*[-*•]\s+(.*)/), n = line.match(/^\s*(\d+)[.)]\s+(.*)/), h = line.match(/^#{1,4}\s+(.*)/);
    if (b || n) { flushP(); const tag = b ? 'ul' : 'ol'; if (list !== tag) { flushL(); out += n ? `<ol start="${n[1]}">` : '<ul>'; list = tag; } out += `<li>${inline(b ? b[1] : n[2])}</li>`; }
    else if (!line.trim()) flushP(); // a blank line inside a list keeps the list going
    else { flushL(); if (h) { flushP(); out += `<p><b>${inline(h[1])}</b></p>`; } else para.push(inline(line)); }
  }
  flushP(); flushL(); return out;
}

function starters() {
  const st = nut.status(ymd()), g = nut.targets(), stalled = stalledLifts()[0], left = g.cal - st.t.cal;
  return [
    stalled ? `Why is my ${ex(stalled.exId).name.toLowerCase()} stuck, and what should I do?` : 'Which lift is progressing best, and which is lagging?',
    left > 300 ? `What should I eat to get my last ${fmtInt(left)} calories today?` : 'Am I eating enough to keep gaining?',
    'How did my last week of training go?',
    'Is my plan missing anything?',
  ];
}

export function initChat(actions) {
  A = actions;
  A.view.addEventListener('click', (e) => {
    if (!onTab()) return;
    const s = e.target.closest('[data-ask]'); if (s) return send(s.dataset.ask);
    const b = e.target.closest('[data-c]'); if (!b) return;
    switch (b.dataset.c) {
      case 'send': return ai.busy() ? ai.stop() : send($('#cq').value);
      case 'retry': return send(null);
      case 'settings': return openSettings();
      case 'new': return ai.chat.view.length ? A.confirmSheet('Start a new chat?', 'This conversation is deleted from your phone.', 'New chat', () => { ai.newChat(); streaming = status = ''; renderCoach(); }, false) : null;
      case 'connect': return connect(b);
    }
  });
  A.view.addEventListener('input', (e) => { if (e.target.id === 'cq') { draft = e.target.value; grow(e.target); } });
  A.view.addEventListener('keydown', (e) => { if (e.target.id === 'cq' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!ai.busy()) send(e.target.value); } });
}
const grow = (t) => { t.style.height = 'auto'; t.style.height = `${Math.min(130, t.scrollHeight)}px`; };

export function renderCoach() {
  if (!ai.hasKey()) return renderSetup();
  const c = ai.chat;
  A.view.innerHTML = `<div class="hdr"><div><div class="eyebrow">Claude ${ai.model().name}</div><h1>Coach</h1></div>
      <div class="row"><button class="plan-btn" data-c="new" id="cnew">New chat</button><button class="icon-btn plain" data-c="settings" aria-label="Coach settings">${I.gear}</button></div></div>
    <div id="chat" aria-live="polite"></div>
    <div class="composer"><textarea id="cq" rows="1" placeholder="Ask your coach" aria-label="Your question" maxlength="4000">${esc(draft)}</textarea><button data-c="send" id="csend"></button></div>`;
  paint(); grow($('#cq'));
  if (c.view.length) window.scrollTo(0, document.body.scrollHeight);
}
function paint() {
  const box = $('#chat'); if (!box) return;
  const c = ai.chat, busy = ai.busy(); $('#cnew').hidden = !c.view.length;
  box.innerHTML = c.view.length ? c.view.map((m) => (m.role === 'user' ? `<div class="msg me">${esc(m.text).replace(/\n/g, '<br>')}</div>`
    : m.role === 'error' ? `<div class="msg err"><span>${esc(m.text)}</span><button data-c="retry">Try again</button></div>`
      : `<div class="msg coach">${format(m.text)}${m.stopped ? '<small>Stopped</small>' : m.cut ? '<small>Cut off</small>' : ''}</div>`)).join('')
    + (c.tokens > 120000 ? '<p class="chat-note">This chat is getting long, so each question costs more. A new chat is cheaper.</p>' : '')
    : `<p class="chat-hi">Ask about your lifts, your food or anything fitness. I can see your workouts, food log and weigh-ins.</p><div class="asks">${starters().map((q) => `<button data-ask="${esc(q)}">${esc(q)}${I.right}</button>`).join('')}</div>`;
  if (busy) box.insertAdjacentHTML('beforeend', '<div class="msg coach chat-live"><div id="cstream"></div><span id="cstatus"></span></div>');
  paintLive(); const b = $('#csend'); b.innerHTML = busy ? I.stop : I.send; b.setAttribute('aria-label', busy ? 'Stop' : 'Send');
}
let queued = false;
function paintLive() {
  const s = $('#cstream'); if (!s) return;
  s.innerHTML = format(streaming); const l = $('#cstatus'); l.textContent = status; l.hidden = !status;
}
const nearEnd = () => window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 140;

async function send(text) {
  if (ai.busy()) return;
  if (text !== null) { text = text.trim(); if (!text) return; }
  A.haptic(8); draft = ''; streaming = ''; status = 'Thinking';
  const cq = $('#cq'); if (cq) { cq.value = ''; grow(cq); cq.blur(); }
  const job = ai.ask(text, (u) => {
    if (u.text != null) { streaming = u.text; status = ''; } else status = u.status;
    if (queued) return; queued = true;
    requestAnimationFrame(() => { queued = false; if (!onTab()) return; const stick = nearEnd(); paintLive(); if (stick) window.scrollTo(0, document.body.scrollHeight); });
  });
  paint(); window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  await job;
  streaming = status = ''; if (onTab() && ai.hasKey()) { const stick = nearEnd(); paint(); if (stick) window.scrollTo(0, document.body.scrollHeight); }
}

function renderSetup() {
  A.view.innerHTML = `<div class="hdr"><div><div class="eyebrow">Powered by Claude</div><h1>Coach</h1></div></div>
    <div class="card lcd-panel coach-hero"><h2>A coach that has read your whole log.</h2><p>Ask why a lift is stuck, what to eat tonight, or how to train around a busy week. The answers use your real numbers.</p></div>
    <div class="card"><b>Set up once</b><ol class="steps">
      <li>Open the <a href="${ai.KEYS_URL}" target="_blank" rel="noopener">Claude Console</a>, sign in or create an account, and add a little credit. It’s separate from a Claude subscription.</li>
      <li>Set a <a href="${ai.LIMITS_URL}" target="_blank" rel="noopener">monthly spend limit</a> so it can’t surprise you.</li>
      <li>Create an API key, copy it and paste it here.</li></ol>
      <label class="field"><span>API key</span><input class="input" id="ckey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-ant-…"></label>
      <button class="btn" data-c="connect">Connect</button></div>
    <p class="muted small" style="margin:14px 4px">You pay Anthropic for what you use, usually a few cents a question. The key stays on this phone and is left out of cloud sync and backups. When you ask something, the parts of your log it needs are sent to Anthropic.</p>`;
}
async function connect(btn) {
  const key = $('#ckey').value.trim(); if (!key) return A.toast('Paste your API key first');
  btn.disabled = true; btn.textContent = 'Checking…';
  try { await ai.connect(key); A.toast('Your coach is ready'); if (onTab()) renderCoach(); }
  catch (e) { A.toast(esc(e.message), '', 5000); btn.disabled = false; btn.textContent = 'Connect'; }
}
function openSettings() {
  A.openSheet(`${A.sheetHead('Coach settings')}
    <div class="section-title" style="margin-top:4px">Model</div>
    <div class="seg" id="cmodel">${ai.MODELS.map((m) => `<button data-m="${m.id}" class="${m.id === ai.model().id ? 'on' : ''}">${m.name}</button>`).join('')}</div>
    <p class="muted small" style="margin:10px 2px 0">Both cost the same: $4 per million tokens in, $20 out. Anthropic keeps Opus 5.6 requests for 30 days.</p>
    <div class="section-title">This chat</div><div class="card"><b>About $${ai.chat.cost < 0.005 ? '0.00' : ai.chat.cost.toFixed(2)}</b><div class="muted small">An estimate. The Claude Console has your real usage.</div></div>
    <a class="btn secondary sm" href="${ai.LIMITS_URL}" target="_blank" rel="noopener">Spend limit</a><div class="spacer"></div>
    <button class="btn danger sm" id="cforget">Remove key from this phone</button>`,
  (sh, close) => {
    $('#cmodel', sh).onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; ai.setModel(b.dataset.m); sh.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x === b)); $('.eyebrow').textContent = `Claude ${ai.model().name}`; A.haptic(6); };
    $('#cforget', sh).onclick = () => A.confirmSheet('Remove the key?', 'The coach stops working on this phone. To switch the key off everywhere, delete it in the Claude Console too.', 'Remove', () => { ai.stop(); ai.forgetKey(); close(); renderCoach(); });
  });
}
