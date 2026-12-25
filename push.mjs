import { createSign } from 'node:crypto';
import webpush from 'web-push';
import { getStore } from '@netlify/blobs';

async function fcm(token, data) {
  const sa = JSON.parse(process.env.FCM_SA), now = Math.floor(Date.now() / 1000);
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: sa.token_uri, iat: now, exp: now + 3600 });
  const jwt = head + '.' + createSign('RSA-SHA256').update(head).sign(sa.private_key, 'base64url');
  const auth = await (await fetch(sa.token_uri, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) })).json();
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST', headers: { authorization: 'Bearer ' + auth.access_token },
    body: JSON.stringify({ message: { token, data, android: { priority: 'HIGH', ttl: '45s' } } })
  });
  if (!r.ok) throw new Error('FCM ' + r.status);
}

export const config = { path: '/api/push' };

export default async (req) => {
  const { VAPID_PUBLIC: pub, VAPID_PRIVATE: prv, URL: site } = process.env;
  if (req.method === 'GET') return Response.json({ key: pub });
  let b;
  try { b = await req.json(); } catch { return new Response('bad', { status: 400 }); }
  const num = String((b.op === 'ring' ? b.to : b.num) || '');
  if (!/^\d{10,15}$/.test(num)) return new Response('bad', { status: 400 });
  const store = getStore('subs');
  if (b.op === 'fcm') await getStore('fcm').set(num, String(b.token));
  else if (b.op === 'sub') await store.setJSON(num, b.sub);
  else if (b.op === 'unsub') { await store.delete(num); await getStore('fcm').delete(num); }
  else if (b.op === 'ring') {
    const token = await getStore('fcm').get(num);
    if (token && process.env.FCM_SA) {
      await fcm(token, { name: String(b.name || b.from).slice(0, 30) });
      return new Response('ok');
    }
    const sub = await store.get(num, { type: 'json' });
    if (!sub) return new Response('none', { status: 404 });
    webpush.setVapidDetails(site, pub, prv);
    const who = String(b.name || b.from).slice(0, 30);
    await webpush.sendNotification(sub, JSON.stringify({
      title: who + ' is calling',
      body: (b.video ? 'Video' : 'Voice') + ' call. Tap to open.'
    }), { TTL: 45, urgency: 'high' });
  }
  return new Response('ok');
};
