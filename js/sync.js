// Cloud sync through a secret GitHub Gist in the user's own account.
// No server: the app talks to api.github.com with a token that has only the "gist" scope.
//
// Change detection uses content hashes. After every successful sync, local and cloud hold the same
// data, whose hash is kept as `base`. Next time:
//   local == base, cloud == base  -> nothing to do
//   local changed, cloud == base  -> upload
//   local == base, cloud changed  -> download
//   both changed                  -> merge (union of workouts, food entries, weigh-ins), then upload
import { state, onSaved, replaceState } from './store.js';

const SKEY = 'kettle.sync';
const FILE = 'kettle-sync.json';
const API = 'https://api.github.com';
export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=Kettle%20sync';

let cfg = load();
let running = null, pushTimer = null, onApplied = () => {}, onStatus = () => {};

function load() { try { return JSON.parse(localStorage.getItem(SKEY) || 'null') || {}; } catch { return {}; } }
function store() { localStorage.setItem(SKEY, JSON.stringify(cfg)); onStatus(status()); }

export const isConnected = () => !!(cfg.token && cfg.gistId);
export function status() {
  return { connected: isConnected(), login: cfg.login || '', lastSync: cfg.lastSync || 0, error: cfg.error || '', authError: !!cfg.authError, busy: !!running };
}

// ---------- hashing: the data minus bookkeeping
const strip = (s) => { const o = { ...s }; delete o.meta; return o; };
function hash(s) {
  const str = JSON.stringify(strip(s));
  let h1 = 0x811c9dc5, h2 = 0x12345678;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + str.length.toString(36);
}

// ---------- GitHub API
async function gh(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts, cache: 'no-store',
    headers: { Authorization: `Bearer ${opts.token || cfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (res.status === 401) throw Object.assign(new Error('GitHub rejected the token. It may have expired or been deleted.'), { auth: true });
  if (res.status === 404) throw Object.assign(new Error('Sync file not found on GitHub.'), { missing: true });
  if (!res.ok) throw new Error(`GitHub error ${res.status}`);
  return res;
}
async function readGist(id) {
  const g = await (await gh(`/gists/${id}`)).json();
  const f = g.files?.[FILE];
  if (!f) return null;
  const text = f.truncated ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content;
  const doc = JSON.parse(text);
  return doc?.state ? doc.state : null;
}
const payload = (s) => JSON.stringify({ files: { [FILE]: { content: JSON.stringify({ app: 'Kettle', savedAt: new Date().toISOString(), state: s }) } } });
const writeGist = (id, s) => gh(`/gists/${id}`, { method: 'PATCH', body: payload(s) });
async function createGist(s) {
  const r = await gh('/gists', { method: 'POST', body: JSON.stringify({ description: 'Kettle workout app — sync data (managed by the app)', public: false, ...JSON.parse(payload(s)) }) });
  return (await r.json()).id;
}
async function findGist(token) {
  for (let page = 1; page <= 5; page++) {
    const list = await (await gh(`/gists?per_page=100&page=${page}`, { token })).json();
    const hit = list.find((g) => g.files && g.files[FILE]);
    if (hit) return hit.id;
    if (list.length < 100) return null;
  }
  return null;
}

/** Other small files kept next to the sync data in the same gist (used by the weekly notification). */
export const gistId = () => cfg.gistId || '';
export async function readExtra(name) {
  const f = (await (await gh(`/gists/${cfg.gistId}`)).json()).files?.[name];
  return f ? JSON.parse(f.content) : null;
}
export const writeExtra = (name, obj) => gh(`/gists/${cfg.gistId}`, { method: 'PATCH', body: JSON.stringify({ files: { [name]: { content: JSON.stringify(obj) } } }) });

// ---------- merge (both sides changed)
const doneCount = (s) => (s.entries || []).reduce((n, e) => n + (e.sets || []).filter((x) => x.done).length, 0);
export function merge(local, remote) {
  const lt = local.meta?.updatedAt || 0, rt = remote.meta?.updatedAt || 0;
  const [newer, older] = lt >= rt ? [local, remote] : [remote, local];
  const out = JSON.parse(JSON.stringify(newer));

  // workouts: union by id, then one per date+day, keeping the one with more logged sets
  const byId = new Map();
  for (const s of [...(older.sessions || []), ...(newer.sessions || [])]) {
    const cur = byId.get(s.id);
    if (!cur || doneCount(s) >= doneCount(cur)) byId.set(s.id, s);
  }
  const byDay = new Map();
  for (const s of byId.values()) {
    const k = `${s.date}|${s.dayId}`, cur = byDay.get(k);
    if (!cur || doneCount(s) > doneCount(cur)) byDay.set(k, s);
  }
  out.sessions = JSON.parse(JSON.stringify([...byDay.values()]));

  // weigh-ins: one per date, newer side wins
  const bw = new Map();
  for (const p of [...(older.bodyweight || []), ...(newer.bodyweight || [])]) bw.set(p.date, p);
  out.bodyweight = [...bw.values()].sort((a, b) => (a.date < b.date ? -1 : 1));

  // food: union of entries per day, custom foods by id, favorites union
  const fo = older.food || {}, fn = newer.food || {};
  out.food = JSON.parse(JSON.stringify(fn));
  out.food.days ||= {};
  for (const [date, list] of Object.entries(fo.days || {})) {
    const cur = out.food.days[date] || [];
    const ids = new Set(cur.map((e) => e.id));
    out.food.days[date] = [...cur, ...list.filter((e) => !ids.has(e.id))].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  }
  const custom = new Map();
  for (const c of [...(fo.custom || []), ...(fn.custom || [])]) custom.set(c.id, c);
  out.food.custom = [...custom.values()];
  const meals = new Map();
  for (const m of [...(fo.meals || []), ...(fn.meals || [])]) meals.set(m.id, m);
  out.food.meals = [...meals.values()];
  out.food.favorites = [...new Set([...(fn.favorites || []), ...(fo.favorites || [])])];
  out.food.recent = [...new Set([...(fn.recent || []), ...(fo.recent || [])])].slice(0, 30);

  for (const k of ['appliedSeeds', 'appliedPatches']) out[k] = [...new Set([...(newer[k] || []), ...(older[k] || [])])];
  out.meta = { ...(out.meta || {}), updatedAt: Date.now() };
  return out;
}

// ---------- the sync step
export function syncNow() {
  if (!isConnected()) return Promise.resolve();
  if (running) return running;
  onStatus({ ...status(), busy: true });
  running = (async () => {
    try {
      let remote = null;
      try { remote = await readGist(cfg.gistId); } catch (e) { if (!e.missing) throw e; cfg.gistId = await createGist(state); }
      // hash after the download: anything logged while it was in flight must count as a local change
      const L = hash(state);
      const R = remote ? hash(remote) : null;
      if (!remote || R === cfg.base) {
        if (L !== cfg.base || !remote) await writeGist(cfg.gistId, state);
        cfg.base = L;
      } else if (L === cfg.base || L === R) {
        replaceState(remote); clearTimeout(pushTimer); cfg.base = hash(state); onApplied('Synced from the cloud');
      } else {
        const m = merge(state, remote);
        replaceState(m); clearTimeout(pushTimer); const M = hash(state); await writeGist(cfg.gistId, state); cfg.base = M; onApplied('Merged with the cloud');
      }
      cfg.lastSync = Date.now(); cfg.error = ''; cfg.authError = false;
    } catch (e) {
      cfg.error = e.auth ? e.message : navigator.onLine === false ? 'Offline — will sync when you’re back online.' : (e.message || 'Sync failed');
      if (e.auth) cfg.authError = true;
    } finally { running = null; store(); }
  })();
  return running;
}

/** Connect with a token: find the existing sync file or create one, then sync (merging if both sides have data). */
export async function connect(token) {
  token = token.trim();
  const res = await gh('/user', { token });
  const scopes = res.headers.get('x-oauth-scopes');
  if (scopes != null && !scopes.split(',').map((s) => s.trim()).includes('gist')) throw new Error('That token is missing the “gist” permission. Create one with the button above.');
  const user = await res.json();
  const gistId = await findGist(token);
  cfg = { token, login: user.login, gistId, base: '', lastSync: 0 };
  if (!gistId) { const C = hash(state); cfg.gistId = await createGist(state); cfg.base = C; cfg.lastSync = Date.now(); }
  store();
  if (gistId) {
    // First sync on this device: if this device holds only the starter data, take the cloud copy as is.
    const remote = await readGist(gistId);
    if (remote && isPristine(state)) { replaceState(remote); clearTimeout(pushTimer); cfg.base = hash(state); cfg.lastSync = Date.now(); store(); onApplied('Restored from the cloud'); return; }
  }
  await syncNow();
}
export function disconnect() { cfg = {}; localStorage.removeItem(SKEY); onStatus(status()); }

/** True when the device holds nothing the user logged themselves (fresh install). */
function isPristine(s) {
  const f = s.food || {};
  const anyFood = Object.values(f.days || {}).some((d) => d.length) || (f.custom || []).length;
  const anySession = (s.sessions || []).some((x) => !String(x.id).startsWith('seed-') && (x.entries || []).some((e) => (e.sets || []).some((y) => y.done)));
  return !anyFood && !anySession && !(s.bodyweight || []).length;
}

/** Start background sync. applied(msg) runs after cloud data replaced local data (re-render). */
export function initSync({ applied, statusChanged } = {}) {
  onApplied = applied || onApplied; onStatus = statusChanged || onStatus;
  onSaved(() => { if (!isConnected()) return; clearTimeout(pushTimer); pushTimer = setTimeout(syncNow, 2500); });
  document.addEventListener('visibilitychange', () => {
    if (!isConnected()) return;
    if (document.hidden) { if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; syncNow(); } }
    else syncNow();
  });
  addEventListener('online', () => isConnected() && syncNow());
  if (isConnected()) syncNow();
}
