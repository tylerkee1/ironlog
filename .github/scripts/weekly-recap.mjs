// Sends the weekly recap as a Web Push notification (RFC 8291 encryption, RFC 8292 signing). No dependencies.
// Workflow logs are public: never print the gist id, push addresses or any personal numbers here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const b64 = (b) => Buffer.from(b).toString('base64url');
const un64 = (s) => Buffer.from(s, 'base64url');

export function encrypt(text, keys) {
  const ua = un64(keys.p256dh), auth = un64(keys.auth), salt = crypto.randomBytes(16);
  const dh = crypto.createECDH('prime256v1'), pub = dh.generateKeys();
  const ikm = crypto.hkdfSync('sha256', dh.computeSecret(ua), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]), 32);
  const key = crypto.hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = crypto.hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12);
  const c = crypto.createCipheriv('aes-128-gcm', Buffer.from(key), Buffer.from(nonce));
  const body = Buffer.concat([c.update(text, 'utf8'), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([pub.length]), pub, body]);
}

export function vapidHeader(endpoint, vapid, subject) {
  const pub = un64(vapid.publicKey);
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: vapid.privateKey, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  const part = (o) => b64(JSON.stringify(o));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
  return `vapid t=${head}.${b64(crypto.sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }))}, k=${vapid.publicKey}`;
}

/** Milliseconds to wait before sending, or null when it isn't time (local clock = process.env.TZ). */
export function waitMs(now = new Date()) {
  if (now.getDay() !== 6) return null;
  const at = new Date(now); at.setHours(8, 0, 0, 0);
  const d = at - now;
  return d > 75 * 60e3 || d < -4 * 3600e3 ? null : Math.max(0, d);
}

/** Reuse the app's own recap code, with the synced data standing in for the phone's storage. */
export async function recapText(state) {
  const data = JSON.stringify(state);
  globalThis.localStorage = { getItem: (k) => (k === 'ironlog.v1' ? data : null), setItem() {}, removeItem() {} };
  globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.document = { addEventListener() {} };
  const { recapData, latestRecapEnd, recapLine } = await import('../../js/recap.js');
  const R = recapData(latestRecapEnd());
  return R.hasData ? recapLine(R) : null;
}

async function readGist(id) {
  const url = `https://api.github.com/gists/${id}`, h = { Accept: 'application/vnd.github+json', 'User-Agent': 'kettle-recap' };
  let r = await fetch(url, { headers: { ...h, Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } });
  if (!r.ok) r = await fetch(url, { headers: h });
  if (!r.ok) throw new Error(`Could not read the sync data (GitHub answered ${r.status}). Is KETTLE_GIST_ID right?`);
  const { files } = await r.json();
  return async (name) => { const f = files?.[name]; if (!f) return null;
    const text = f.truncated ? await (await fetch(f.raw_url)).text() : f.content;
    try { return JSON.parse(text); } catch { throw new Error(`${name} is damaged.`); } // JSON errors quote the data, so don't print them
  };
}

async function main() {
  const id = (process.env.KETTLE_GIST_ID || '').trim(), test = !!process.env.TEST_SEND;
  if (!id) { if (test) throw new Error('The KETTLE_GIST_ID secret is missing. The app shows how to add it in Plan → Settings.'); return console.log('Not set up; nothing to do.'); }
  let file = await readGist(id);
  let push = await file('kettle-push.json');
  if (!push?.subs?.length) { if (test) throw new Error('No phone has turned on the notification yet.'); return console.log('No phone registered.'); }
  process.env.TZ = push.tz || 'UTC';
  if (!test) {
    const ms = waitMs(); if (ms == null) return console.log('Not 8 AM Saturday there; nothing to do.');
    if (ms) { console.log('Waiting for 8:00.'); await new Promise((r) => setTimeout(r, ms)); file = await readGist(id); push = await file('kettle-push.json'); }
  }
  let body = 'Tap to see your workouts, food and progress.';
  try {
    const line = await recapText((await file('kettle-sync.json'))?.state);
    if (line) body = line; else if (!test) return console.log('Nothing logged this week; not sending.');
  } catch { console.log('Could not build the summary; sending the plain message.'); }
  const msg = JSON.stringify({ title: 'Your week is wrapped', body });
  let ok = 0;
  for (const s of push.subs) {
    const r = await fetch(s.endpoint, { method: 'POST', body: encrypt(msg, s.keys), headers: {
      Authorization: vapidHeader(s.endpoint, push.vapid, push.app), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' } }).catch(() => ({ status: 'network error' }));
    if (r.ok) ok++; else console.log(`Push service answered ${r.status}${r.status === 410 || r.status === 404 ? ' (that phone is no longer registered; opening Kettle fixes it)' : ''}`);
  }
  console.log(`Sent to ${ok} of ${push.subs.length} phone(s).`);
  if (!ok) throw new Error('The notification could not be delivered.');
  fs.writeFileSync('.recap-sent', 'sent'); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'sent=true\n');
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.error(e.message); process.exit(1); });
