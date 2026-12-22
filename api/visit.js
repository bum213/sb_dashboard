'use strict';
/**
 * 일별 중복 제거 방문자 카운터 — 익명 visitorId(랜덤 문자열)만 저장합니다.
 * IP·UA·개인정보 원문은 저장하지 않으며, Redis 키는 모두 90일 TTL 로 저절로 만료됩니다.
 *
 * POST /api/visit (공개)
 *   본문: { visitorId, mode } — visitorId: 영숫자/하이픈 8~64자, mode: 'pwa' | 'web'
 *   오늘(Asia/Seoul) 날짜를 키로 Redis Set 에 중복 제거 저장:
 *     sb:visits:YYYY-MM-DD        전체 유니크 방문자
 *     sb:visits:YYYY-MM-DD:pwa    PWA 앱 유니크 방문자
 *     sb:visits:YYYY-MM-DD:web    웹 링크 유니크 방문자
 *     sb:visit_hits:YYYY-MM-DD    총 열람(중복 포함, INCR)
 *   응답: { ok: true, date, uniqueToday }
 *
 * GET /api/visit?days=7 (관리자)
 *   헤더: Authorization: Bearer <PUSH_ADMIN_SECRET> 또는 x-admin-secret: <PUSH_ADMIN_SECRET>
 *   최근 days일(기본 7, 최대 31, 오늘 포함 내림차순)의
 *   { date, unique, pwa, web, hits } 목록을 돌려줍니다.
 *   응답: { ok: true, today: {...}, days, visits: [...], checkedAt }
 *
 * DELETE /api/visit?date=YYYY-MM-DD&visitorId=...&hits=N (관리자)
 *   검증용으로 넣은 방문 기록을 정리합니다(date 생략 시 오늘 KST).
 *   visitorId 를 세 Set 에서 빼고, hits=N 을 주면 총 열람도 N회 되돌립니다.
 * DELETE /api/visit?date=YYYY-MM-DD&reset=1 (관리자)
 *   그 날짜의 방문자 집계 키 4개(sb:visits:<date>, :pwa, :web, sb:visit_hits:<date>)를 DEL 로 일괄 삭제합니다.
 *   date 생략 시 오늘 KST.
 */
const crypto = require('crypto');
const {
  hasRedis,
  registerVisit,
  loadVisitStats,
  deleteVisitVisitor,
  resetVisitStats,
  VISIT_DATE_RE,
  VISITOR_ID_RE,
} = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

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

/** KST 기준 offsetDays 만큼 이전 날짜 'YYYY-MM-DD' (0 = 오늘) */
function kstDate(offsetDays) {
  const t = new Date(Date.now() + KST_OFFSET_MS - (offsetDays || 0) * 24 * 60 * 60 * 1000);
  const y = t.getUTCFullYear();
  const m = String(t.getUTCMonth() + 1).padStart(2, '0');
  const d = String(t.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 형식(YYYY-MM-DD)과 실제 달력 날짜가 모두 맞는지 */
function isValidDate(s) {
  if (!VISIT_DATE_RE.test(String(s || ''))) return false;
  const parts = s.split('-').map(Number);
  const t = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return (
    t.getUTCFullYear() === parts[0] &&
    t.getUTCMonth() === parts[1] - 1 &&
    t.getUTCDate() === parts[2]
  );
}

function requireAdmin(req, res) {
  const expected = process.env.PUSH_ADMIN_SECRET || '';
  if (!expected) {
    send(res, 503, { ok: false, error: 'admin_secret_not_configured' });
    return false;
  }
  const given = tokenFrom(req);
  if (!given || !safeEqual(given, expected)) {
    send(res, 401, { ok: false, error: 'unauthorized' });
    return false;
  }
  return true;
}

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST' && req.method !== 'DELETE') {
    return methodNotAllowed(res, 'GET, POST, DELETE');
  }
  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });

  /* ---------- 방문 기록 (공개) ---------- */
  if (req.method === 'POST') {
    const input = body(req);
    const visitorId = typeof input.visitorId === 'string' ? input.visitorId.trim() : '';
    const mode = input.mode === 'pwa' || input.mode === 'web' ? input.mode : '';
    if (!VISITOR_ID_RE.test(visitorId)) return send(res, 400, { ok: false, error: 'invalid_visitor_id' });
    if (!mode) return send(res, 400, { ok: false, error: 'invalid_mode' });

    const date = kstDate(0);
    try {
      const result = await registerVisit(date, visitorId, mode);
      return send(res, 200, { ok: true, date, uniqueToday: result.uniqueToday });
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
  }

  /* 이하 GET·DELETE 는 관리자 인증 필요 */
  if (!requireAdmin(req, res)) return;

  const q = query(req);

  /* ---------- 검증용 방문 기록 정리 (관리자) ---------- */
  if (req.method === 'DELETE') {
    const rawDate = typeof q.date === 'string' && q.date.trim() ? q.date.trim() : kstDate(0);
    if (!isValidDate(rawDate)) return send(res, 400, { ok: false, error: 'invalid_date' });
    /* 관리자 전용: reset=1 이면 그 날짜의 방문자 집계 키 4개를 통째로 삭제합니다. */
    if (String(q.reset || '') === '1' || q.reset === true) {
      try {
        const result = await resetVisitStats(rawDate);
        const stats = await loadVisitStats([rawDate]);
        return send(res, 200, { ok: true, date: rawDate, reset: true, deleted: result.deleted, today: stats[0], visits: stats });
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
    }
    const visitorId = typeof q.visitorId === 'string' ? q.visitorId.trim() : '';
    if (!VISITOR_ID_RE.test(visitorId)) return send(res, 400, { ok: false, error: 'invalid_visitor_id' });
    const hits = typeof q.hits === 'string' ? parseInt(q.hits, 10) || 0 : 0;
    try {
      const result = await deleteVisitVisitor(rawDate, visitorId, hits);
      return send(res, 200, {
        ok: true,
        date: rawDate,
        visitorId,
        removed: result.removed,
        hitsRemoved: result.hitsRemoved,
        uniqueRemaining: result.uniqueRemaining,
        hits: result.hits,
      });
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
  }

  /* ---------- 최근 방문자 집계 (관리자) ---------- */
  const days = Math.max(1, Math.min(31, parseInt(q.days, 10) || 7));
  const dates = [];
  for (let i = 0; i < days; i += 1) dates.push(kstDate(i));
  try {
    const visits = await loadVisitStats(dates);
    return send(res, 200, {
      ok: true,
      date: dates[0],
      days,
      today: visits[0],
      visits,
      checkedAt: new Date().toISOString(),
    });
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
};
