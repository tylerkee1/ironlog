// Saturday "your week is wrapped" notification.
// The phone stores its push address and the signing key in the sync gist (kettle-push.json).
// A scheduled GitHub Action reads them and sends the notification: .github/workflows/weekly-recap.yml
import * as sync from './sync.js';

const PKEY = 'kettle.push', FILE = 'kettle-push.json';
let cfg = (() => { try { return JSON.parse(localStorage.getItem(PKEY) || 'null') || {}; } catch { return {}; } })();
const store = () => localStorage.setItem(PKEY, JSON.stringify(cfg));

export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const denied = () => supported() && Notification.permission === 'denied';
export const isOn = () => supported() && !!cfg.on && Notification.permission === 'granted';
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** The GitHub repo hosting this copy (https://<owner>.github.io/<repo>/), or '' if it isn't the signed-in user's. */
export function repoUrl(login, loc = location) {
  const owner = loc.hostname.match(/^([a-z0-9-]+)\.github\.io$/i)?.[1], repo = loc.pathname.split('/')[1];
  return owner && repo && owner.toLowerCase() === (login || '').toLowerCase() ? `https://github.com/${owner}/${repo}` : '';
}

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function newKeys() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { publicKey: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), privateKey: (await crypto.subtle.exportKey('jwk', k.privateKey)).d };
}

export async function enable() {
  // ask first: iOS only shows the prompt directly after a tap
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') throw new Error('Notifications weren’t allowed.');
  await register();
}

async function register() {
  const reg = await navigator.serviceWorker.ready;
  const doc = (await sync.readExtra(FILE)) || {};
  doc.vapid ||= await newKeys();
  let sub = await reg.pushManager.getSubscription();
  if (sub && b64u(sub.options.applicationServerKey) !== doc.vapid.publicKey) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(doc.vapid.publicKey) });
  cfg.id ||= Math.random().toString(36).slice(2, 12);
  const { endpoint, keys } = sub.toJSON();
  doc.subs = [...(doc.subs || []).filter((s) => s.id !== cfg.id && s.endpoint !== endpoint), { id: cfg.id, endpoint, keys }].slice(-5);
  doc.tz = zone(); doc.app = location.origin + location.pathname;
  await sync.writeExtra(FILE, doc);
  cfg = { ...cfg, on: true, endpoint, tz: doc.tz, gist: sync.gistId() }; store();
}

export async function disable() {
  const id = cfg.id; cfg = { id }; store();
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  await sub?.unsubscribe();
  if (!sync.isConnected()) return;
  const doc = await sync.readExtra(FILE);
  if (doc) { doc.subs = (doc.subs || []).filter((s) => s.id !== id); await sync.writeExtra(FILE, doc); }
}

/** On launch: phones sometimes replace the push address, and the time zone changes when travelling. */
export async function refresh() {
  if (!isOn() || !sync.isConnected()) return;
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub?.endpoint !== cfg.endpoint || zone() !== cfg.tz || sync.gistId() !== cfg.gist) await register();
  } catch (e) { console.warn('push refresh failed', e); }
}
