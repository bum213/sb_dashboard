'use strict';
/**
 * GET    /api/subscribers
 *   헤더: Authorization: Bearer <PUSH_ADMIN_SECRET>  또는  x-admin-secret: <PUSH_ADMIN_SECRET>
 *   Redis sb:push:subs 의 구독 목록을 안전한 요약만 담아 돌려줍니다.
 *   절대 노출하지 않음: keys(p256dh/auth), endpoint 원문.
 *   반환 항목: { id(subField 해시), provider, ua(요약), uaRaw(원문 일부), createdAt, group }
 *   함께 반환: { ok, total, coreCount, checkedAt }
 *
 * PATCH | POST /api/subscribers   { id, group }  또는  { ids: [...], group }
 *   group: 'core' | ''  — 해당 구독 레코드의 group 만 바꿉니다(createdAt·keys 등은 유지).
 *   반환: { ok, updated, id?, group, results?, total, coreCount }
 */
const crypto = require('crypto');
const {
  hasRedis,
  loadSubscriptions,
  subField,
  setSubscriptionGroup,
  SUB_FIELD_RE,
} = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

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

/** endpoint 도메인으로 푸시 서비스 구분 (endpoint 원문은 밖으로 내보내지 않습니다) */
function providerOf(endpoint) {
  let host = '';
  try {
    host = new URL(String(endpoint)).hostname.toLowerCase();
  } catch (e) {
    return '기타';
  }
  if (host === 'push.apple.com' || host.endsWith('.push.apple.com')) return 'Apple APNs';
  if (host === 'fcm.googleapis.com' || host === 'android.googleapis.com' || host.endsWith('.fcm.googleapis.com')) {
    return 'Google FCM';
  }
  if (host === 'updates.push.services.mozilla.com' || host.endsWith('.push.services.mozilla.com')) return 'Mozilla';
  return '기타';
}

/** User-Agent 를 OS · 브라우저 짧은 요약으로 */
function summarizeUa(ua) {
  const s = String(ua || '');
  if (!s) return '기기 정보 없음';
  let os = '';
  if (/iPhone/.test(s)) os = 'iPhone';
  else if (/iPad/.test(s)) os = 'iPad';
  else if (/Android/.test(s)) os = 'Android';
  else if (/Windows NT/.test(s)) os = 'Windows';
  else if (/Macintosh|Mac OS X/.test(s)) os = 'Mac';
  else if (/Linux/.test(s)) os = 'Linux';
  let br = '';
  if (/KAKAOTALK/i.test(s)) br = 'KakaoTalk';
  else if (/Edg\//.test(s)) br = 'Edge';
  else if (/SamsungBrowser\//.test(s)) br = 'Samsung Internet';
  else if (/CriOS\//.test(s) || /Chrome\//.test(s)) br = 'Chrome';
  else if (/FxiOS\//.test(s) || /Firefox\//.test(s)) br = 'Firefox';
  else if (/Safari\//.test(s) && /Version\//.test(s)) br = 'Safari';
  else if (/Safari\//.test(s)) br = 'Safari';
  const parts = [os, br].filter(Boolean);
  return parts.length ? parts.join(' · ') : '알 수 없는 기기';
}

/** 공개해도 안전한 요약만 — keys·endpoint 원문은 절대 넣지 않습니다. */
function publicSubscriber(rec) {
  const uaRaw = String(rec.ua || '');
  return {
    id: subField(rec.endpoint),
    provider: providerOf(rec.endpoint),
    ua: summarizeUa(uaRaw),
    uaRaw: uaRaw.slice(0, 120),
    createdAt: rec.createdAt || '',
    group: rec.group === 'core' ? 'core' : '',
  };
}

function counts(list) {
  return {
    total: list.length,
    coreCount: list.filter((r) => r.group === 'core').length,
  };
}

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'PATCH' && req.method !== 'POST') {
    return methodNotAllowed(res, 'GET, PATCH, POST');
  }

  const expected = process.env.PUSH_ADMIN_SECRET || '';
  if (!expected) return send(res, 503, { ok: false, error: 'admin_secret_not_configured' });
  const given = tokenFrom(req);
  if (!given || !safeEqual(given, expected)) return send(res, 401, { ok: false, error: 'unauthorized' });
  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });

  if (req.method === 'GET' || req.method === 'HEAD') {
    try {
      const list = (await loadSubscriptions()).map(publicSubscriber);
      list.sort((a, b) => {
        const ca = a.group === 'core' ? 0 : 1;
        const cb = b.group === 'core' ? 0 : 1;
        if (ca !== cb) return ca - cb;
        return String(a.createdAt).localeCompare(String(b.createdAt));
      });
      const { total, coreCount } = counts(list);
      return send(res, 200, { ok: true, total, coreCount, subscribers: list, checkedAt: new Date().toISOString() });
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
  }

  // PATCH | POST: { id, group } 또는 { ids: [...], group }
  const payload = body(req);
  const group = payload && payload.group;
  if (group !== 'core' && group !== '') return send(res, 400, { ok: false, error: 'invalid_group' });

  const batch = Array.isArray(payload && payload.ids) ? payload.ids : null;
  const ids = batch ? batch : payload && typeof payload.id === 'string' ? [payload.id] : [];
  if (!ids.length) return send(res, 400, { ok: false, error: 'subscriber_id_required' });
  if (ids.length > 100) return send(res, 400, { ok: false, error: 'too_many_ids' });
  if (ids.some((id) => typeof id !== 'string' || !SUB_FIELD_RE.test(id))) {
    return send(res, 400, { ok: false, error: 'invalid_subscriber_id' });
  }

  try {
    const results = [];
    for (const id of ids) {
      const rec = await setSubscriptionGroup(id, group);
      results.push({ id, found: Boolean(rec), group: rec ? rec.group || '' : '' });
    }
    const updated = results.filter((r) => r.found).length;
    if (!updated) return send(res, 404, { ok: false, error: 'subscriber_not_found' });
    const all = await loadSubscriptions();
    const { total, coreCount } = counts(all);
    return send(
      res,
      200,
      Object.assign(
        { ok: true, updated, group, total, coreCount },
        batch ? { results } : { id: ids[0] }
      )
    );
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
};
