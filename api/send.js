'use strict';
/**
 * POST /api/send
 * 헤더: Authorization: Bearer <PUSH_ADMIN_SECRET>  또는  x-admin-secret: <PUSH_ADMIN_SECRET>
 * 본문: { title, body, url, tag, urgency, target, dryRun }
 * urgency: 'high' | 'normal' | 'low' — 생략하거나 그 밖의 값이면 기본값 'high'(Web Push Protocol urgency).
 * target: 'all'(기본) | 'core' — 'core' 면 group === 'core' 인 구독자에게만 발송합니다.
 * 저장된 구독자에게 web-push 로 알림을 보내고, 만료(404/410) 구독은 지웁니다.
 * 발송 1건마다 고유 notificationId 를 만들어 payload 의 data 에 넣고,
 * Redis 에 발송 기록(sb:push:notif:<id>)과 클릭 집계 키를 남깁니다.
 * dryRun: true 면 실제 발송 없이 발송 기록만 남깁니다(관리자 검증용 — 구독자에게 푸시가 가지 않음).
 */
const crypto = require('crypto');
const webpush = require('web-push');
const {
  hasRedis,
  loadSubscriptions,
  removeSubscriptionField,
  subField,
  saveNotification,
} = require('./_lib/redis');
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

/** 고유 알림 id: 시간(36진수) + 무작위 8자 → 예) n3k9x2ab1f3c9d2e */
function newNotificationId() {
  return `n${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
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
  const urgency = payloadIn.urgency === 'low' ? 'low' : payloadIn.urgency === 'normal' ? 'normal' : 'high';
  const targetUrl = normalizeUrl(payloadIn.url);
  const dryRun = payloadIn.dryRun === true || payloadIn.dryRun === 'true';
  const target = payloadIn.target === 'core' ? 'core' : 'all';
  const notificationId = newNotificationId();

  // 서비스워커(sw.js)는 payload.data 의 notificationId·tag 로 클릭을 집계합니다.
  const payload = JSON.stringify({
    title,
    body: message,
    url: targetUrl,
    tag,
    notificationId,
    data: { notificationId, tag, url: targetUrl },
  });

  let subs;
  try {
    subs = await loadSubscriptions();
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
  if (target === 'core') subs = subs.filter((s) => s && s.group === 'core');

  let sent = 0;
  let failed = 0;
  let removed = 0;

  if (!dryRun && subs.length) {
    try {
      webpush.setVapidDetails(VAPID_SUBJECT, publicKey, privateKey);
    } catch (e) {
      return send(res, 500, { ok: false, error: 'vapid_invalid' });
    }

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
  }

  const sentAt = new Date().toISOString();
  let recorded = true;
  try {
    await saveNotification({
      id: notificationId,
      title,
      body: message,
      tag,
      url: targetUrl,
      urgency,
      sent,
      failed,
      removed,
      total: subs.length,
      target,
      sentAt,
      dryRun: dryRun ? 'true' : 'false',
    });
  } catch (e) {
    recorded = false; // 발송 자체는 성공했으므로 기록 실패만 알립니다.
  }

  return send(res, 200, {
    ok: true,
    notificationId,
    recorded,
    dryRun,
    target,
    sent,
    failed,
    removed,
    total: subs.length,
    sentAt,
    // dryRun 검증용: 실제로 보내려 했던 payload (data.notificationId 포함 확인)
    ...(dryRun ? { payload: JSON.parse(payload) } : {}),
  });
};
