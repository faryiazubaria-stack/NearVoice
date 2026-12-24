import webpush from 'web-push';
import { getStore } from '@netlify/blobs';

export const config = { path: '/api/push' };

export default async (req) => {
  const { VAPID_PUBLIC: pub, VAPID_PRIVATE: prv, URL: site } = process.env;
  if (req.method === 'GET') return Response.json({ key: pub });
  let b;
  try { b = await req.json(); } catch { return new Response('bad', { status: 400 }); }
  const num = String((b.op === 'ring' ? b.to : b.num) || '');
  if (!/^\d{10,15}$/.test(num)) return new Response('bad', { status: 400 });
  const store = getStore('subs');
  if (b.op === 'sub') await store.setJSON(num, b.sub);
  else if (b.op === 'unsub') await store.delete(num);
  else if (b.op === 'ring') {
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
