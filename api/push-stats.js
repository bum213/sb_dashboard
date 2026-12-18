'use strict';
/**
 * GET    /api/push-stats?limit=20&includeTest=1
 *   헤더: Authorization: Bearer <PUSH_ADMIN_SECRET>  또는  x-admin-secret: <PUSH_ADMIN_SECRET>
 *   최근 발송 알림별 title·body·tag·url·sentAt·sent·total·target·clicks·uniqueClicks 를 최신순으로 돌려줍니다.
 *   dryRun(관리자 검증용) 기록은 기본으로 빼고, includeTest=1 일 때만 포함합니다.
 * DELETE /api/push-stats?id=<notificationId>
 *   발송 기록과 클릭 집계 키를 지웁니다(테스트 데이터 정리·오발송 정정용).
 */
const crypto = require('crypto');
const {
  hasRedis,
  listNotificationIds,
  loadNotificationStats,
  deleteNotification,
  NOTIFICATION_ID_RE,
} = require('./_lib/redis');
const { send, methodNotAllowed } = require('./_lib/http');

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

function query(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  try {
    const u = new URL(req.url || '/', 'https://sbdashboard-black.vercel.app');
    return Object.fromEntries(u.searchParams.entries());
  } catch (e) {
    return {};
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'DELETE') {
    return methodNotAllowed(res, 'GET, DELETE');
  }

  const expected = process.env.PUSH_ADMIN_SECRET || '';
  if (!expected) return send(res, 503, { ok: false, error: 'admin_secret_not_configured' });
  const given = tokenFrom(req);
  if (!given || !safeEqual(given, expected)) return send(res, 401, { ok: false, error: 'unauthorized' });
  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });

  const q = query(req);

  if (req.method === 'DELETE') {
    const id = typeof q.id === 'string' ? q.id.trim() : '';
    if (!NOTIFICATION_ID_RE.test(id)) return send(res, 400, { ok: false, error: 'invalid_notification_id' });
    try {
      await deleteNotification(id);
      return send(res, 200, { ok: true, deleted: id });
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
  }

  const limit = Math.max(1, Math.min(100, parseInt(q.limit, 10) || 20));
  const includeTest = q.includeTest === '1' || q.includeTest === 'true';

  try {
    // 테스트 기록을 빼야 할 때는 넉넉히 읽어 걸러 낸 뒤 limit 만큼 자릅니다.
    const ids = await listNotificationIds(includeTest ? limit : Math.min(100, limit * 3));
    const rows = (await loadNotificationStats(ids)).filter((r) => includeTest || !r.dryRun);
    const notifications = rows.slice(0, limit);
    const totals = notifications.reduce(
      (acc, r) => {
        acc.sent += r.sent;
        acc.clicks += r.clicks;
        acc.uniqueClicks += r.uniqueClicks;
        return acc;
      },
      { sent: 0, clicks: 0, uniqueClicks: 0 }
    );
    return send(res, 200, {
      ok: true,
      count: notifications.length,
      checkedAt: new Date().toISOString(),
      totals,
      notifications,
    });
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
};
