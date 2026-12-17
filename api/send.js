'use strict';
/**
 * POST /api/send
 * 헤더: Authorization: Bearer <PUSH_ADMIN_SECRET>  또는  x-admin-secret: <PUSH_ADMIN_SECRET>
 * 본문: { title, body, url, tag, urgency }
 * 저장된 모든 구독자에게 web-push 로 알림을 보내고, 만료(404/410) 구독은 지웁니다.
 */
const crypto = require('crypto');
const webpush = require('web-push');
const { hasRedis, loadSubscriptions, removeSubscriptionField, subField } = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'https://sbdashboard-black.vercel.app';
const SITE_URL = 'https://sbdashboard-black.vercel.app';

function tokenFrom(req) {
  const auth = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (m) return m[1].trim();
  const h = req.headers['x-admin-secret'];
  return typeof h === 'string' ? h.trim() : '';
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function normalizeUrl(raw) {
  if (!raw || typeof raw !== 'string') return '/';
  try {
    const u = new URL(raw, SITE_URL);
    if (u.origin !== SITE_URL && u.origin !== 'http://localhost:3000') {
      // 같은 사이트 밖으로 보내지 않습니다.
      return '/';
    }
    return u.pathname + u.search + u.hash;
  } catch (e) {
    return '/';
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return methodNotAllowed(res, 'POST');

  const expected = process.env.PUSH_ADMIN_SECRET || '';
  if (!expected) return send(res, 503, { ok: false, error: 'admin_secret_not_configured' });
  const given = tokenFrom(req);
  if (!given || !safeEqual(given, expected)) return send(res, 401, { ok: false, error: 'unauthorized' });

  const publicKey = process.env.VAPID_PUBLIC_KEY || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY || '';
  if (!publicKey || !privateKey) return send(res, 503, { ok: false, error: 'vapid_not_configured' });
  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });

  const payloadIn = body(req);
  const title = String(payloadIn.title || '저축은행 업권현황').slice(0, 120);
  const message = String(payloadIn.body || '').slice(0, 400);
  const tag = String(payloadIn.tag || 'sb-update').slice(0, 64);
  const urgency = payloadIn.urgency === 'high' ? 'high' : payloadIn.urgency === 'low' ? 'low' : 'normal';
  const payload = JSON.stringify({ title, body: message, url: normalizeUrl(payloadIn.url), tag });

  let subs;
  try {
    subs = await loadSubscriptions();
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
  if (!subs.length) return send(res, 200, { ok: true, sent: 0, failed: 0, removed: 0, total: 0 });

  try {
    webpush.setVapidDetails(VAPID_SUBJECT, publicKey, privateKey);
  } catch (e) {
    return send(res, 500, { ok: false, error: 'vapid_invalid' });
  }

  let sent = 0;
  let failed = 0;
  let removed = 0;
  const CHUNK = 20;

  for (let i = 0; i < subs.length; i += CHUNK) {
    const chunk = subs.slice(i, i + CHUNK);
    await Promise.all(
      chunk.map(async (sub) => {
        const field = subField(sub.endpoint);
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys },
            payload,
            { TTL: 60 * 60 * 12, urgency, vapidDetails: { subject: VAPID_SUBJECT, publicKey, privateKey } }
          );
          sent += 1;
        } catch (err) {
          const status = err && (err.statusCode || err.status);
          if (status === 404 || status === 410) {
            try {
              await removeSubscriptionField(field);
              removed += 1;
            } catch (e) {
              failed += 1;
            }
          } else {
            failed += 1;
          }
        }
      })
    );
  }

  return send(res, 200, { ok: true, sent, failed, removed, total: subs.length });
};
