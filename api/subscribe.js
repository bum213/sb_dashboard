'use strict';
/**
 * POST   /api/subscribe  { endpoint, keys:{p256dh, auth} }  (또는 { subscription:{...} })
 * DELETE /api/subscribe  { endpoint }
 * 구독을 Redis 해시(sb:push:subs)에 저장/삭제합니다.
 */
const { hasRedis, saveSubscription, removeSubscription, countSubscriptions } = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

function pickSubscription(raw) {
  const src = raw && raw.subscription ? raw.subscription : raw;
  if (!src || typeof src !== 'object') return null;
  const endpoint = typeof src.endpoint === 'string' ? src.endpoint.trim() : '';
  const keys = src.keys && typeof src.keys === 'object' ? src.keys : {};
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';
  if (!endpoint || !p256dh || !auth) return null;
  let url;
  try {
    url = new URL(endpoint);
  } catch (e) {
    return null;
  }
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') return null;
  if (endpoint.length > 2048) return null;
  return { endpoint, keys: { p256dh, auth } };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST' && req.method !== 'DELETE') return methodNotAllowed(res, 'POST, DELETE');

  // 브라우저에서 온 요청이 다른 사이트에서 온 것이면 받지 않습니다(구독 저장소 오남용 방지).
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin && !/^https?:\/\/(sbdashboard-black\.vercel\.app|localhost(:\d+)?|127\.0\.0\.1(:\d+)?)$/.test(origin)) {
    return send(res, 403, { ok: false, error: 'origin_not_allowed' });
  }

  const payload = body(req);

  if (req.method === 'DELETE') {
    const endpoint =
      (payload && (payload.endpoint || (payload.subscription && payload.subscription.endpoint))) || '';
    if (typeof endpoint !== 'string' || !endpoint.trim()) {
      return send(res, 400, { ok: false, error: 'endpoint_required' });
    }
    if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });
    try {
      const removed = await removeSubscription(endpoint.trim());
      return send(res, 200, { ok: true, removed });
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
  }

  const sub = pickSubscription(payload);
  if (!sub) return send(res, 400, { ok: false, error: 'invalid_subscription' });
  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });

  const record = {
    endpoint: sub.endpoint,
    keys: sub.keys,
    ua: String(req.headers['user-agent'] || '').slice(0, 180),
    createdAt: new Date().toISOString(),
  };
  try {
    await saveSubscription(record);
    let total = null;
    try {
      total = await countSubscriptions();
    } catch (e) {}
    return send(res, 200, { ok: true, total });
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
};
