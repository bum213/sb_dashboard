'use strict';
/**
 * POST /api/push-click
 * 본문: { notificationId, tag, endpoint }
 * 서비스워커(sw.js)의 notificationclick 에서 호출합니다.
 *  - clicks       : 해당 알림의 총 클릭 수(같은 기기 반복 클릭 포함)
 *  - uniqueClicks : endpoint SHA-256 해시 기준 중복 제외 확인 기기 수
 * 기록에 없는 notificationId 는 받지 않습니다(쓰레기 데이터 방지).
 * 이 요청이 실패해도 서비스워커는 페이지를 정상적으로 엽니다.
 */
const crypto = require('crypto');
const { hasRedis, notificationExists, registerClick, NOTIFICATION_ID_RE } = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

/** endpoint → SHA-256 해시(원문은 저장하지 않습니다). 형식이 이상하면 빈 값 */
function endpointHash(endpoint) {
  const raw = typeof endpoint === 'string' ? endpoint.trim() : '';
  if (!raw || raw.length > 2048) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return '';
  } catch (e) {
    return '';
  }
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function originAllowed(origin) {
  if (typeof origin !== 'string' || !origin) return true; // curl·헤더 미전송 클라이언트
  return /^https?:\/\/(sbdashboard-black\.vercel\.app|localhost(:\d+)?|127\.0\.0\.1(:\d+)?)$/.test(origin);
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return methodNotAllowed(res, 'POST');

  if (!originAllowed(req.headers.origin)) {
    return send(res, 403, { ok: false, error: 'origin_not_allowed' });
  }

  const payload = body(req);
  const notificationId = typeof payload.notificationId === 'string' ? payload.notificationId.trim() : '';
  if (!NOTIFICATION_ID_RE.test(notificationId)) {
    return send(res, 400, { ok: false, error: 'invalid_notification_id' });
  }
  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });

  const tag = typeof payload.tag === 'string' ? payload.tag.slice(0, 64) : '';
  const hash = endpointHash(payload.endpoint);

  try {
    if (!(await notificationExists(notificationId))) {
      return send(res, 404, { ok: false, error: 'unknown_notification' });
    }
    const counts = await registerClick(notificationId, hash);
    return send(res, 200, {
      ok: true,
      notificationId,
      tag,
      clicks: counts.clicks,
      uniqueClicks: counts.uniqueClicks,
      counted: hash ? 'click+unique' : 'click',
    });
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
};
