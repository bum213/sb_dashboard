'use strict';
/**
 * 동적 긴급 배너 API — Vercel 재배포 없이 대시보드 배너를 바로 바꿉니다.
 *
 * GET    /api/banner (공개)
 *   Redis(sb:banner:active)에 저장된 동적 배너 목록을 돌려줍니다.
 *   응답: { ok, count, banners: [{ id, date, level, title, lead?, body?, src?, link?, createdAt }], checkedAt }
 *   배너에는 선택 필드인 일본어 번역(title_ja?, lead_ja?, body_ja?, src_ja?, points_ja?[])가 함께 실릴 수 있습니다.
 *   Cache-Control: no-store — 대시보드(index.html)는 페이지 로드 시 이 값을 받아
 *   정적 URGENT_ISSUES 배열과 합쳐 긴급 배너·이슈 카드를 다시 그립니다.
 *
 * POST   /api/banner (관리자)
 *   헤더: Authorization: Bearer <PUSH_ADMIN_SECRET> 또는 x-admin-secret: <PUSH_ADMIN_SECRET>
 *   본문: { title, level?, date?, lead?, body?, src?, link?, points?, id?, mode?,
 *           title_ja?, lead_ja?, body_ja?, src_ja?, points_ja?[] }
 *     - 제목(title) 필수. level 은 'high'(긴급, 기본) | 'notice'(주목). date 를 비우면 오늘(KST).
 *     - 일본어 필드(_ja)는 선택이며, 요청에 들어 있을 때만 저장합니다(기존 값은 보존).
 *       title_ja ≤200 · lead_ja ≤300 · body_ja ≤1000 · src_ja ≤120 · points_ja 각 ≤200(최대 5개).
 *     - id 가 현재 목록에 있으면 그 항목을 수정합니다.
 *     - mode: 'add' 이면 기존 목록 뒤에 추가합니다(최대 10건).
 *     - 기본은 현재 활성 배너를 이 배너 하나로 교체합니다.
 *
 * DELETE /api/banner (관리자)
 *   ?id=<bannerId> → 해당 배너만 제거 / id 없이 호출 → 동적 배너 전체 비우기.
 */
const crypto = require('crypto');
const { hasRedis, loadBanners, saveBanners } = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

const MAX_BANNERS = 10;
const BANNER_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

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

function str(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** 오늘 날짜(KST) — 표시용 'YYYY.MM.DD' */
function todayKst() {
  const t = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const y = t.getUTCFullYear();
  const m = String(t.getUTCMonth() + 1).padStart(2, '0');
  const d = String(t.getUTCDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

function newBannerId() {
  return `b${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
}

/** 링크는 http(s) 주소 또는 같은 사이트 내부 경로('/…')만 허용합니다. */
function cleanLink(raw) {
  const v = str(raw, 500);
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  return '';
}

/** 요청 본문 → 저장할 배너 필드(없는 값은 덮어쓰지 않도록 입력된 것만) */
function readFields(input) {
  const out = {
    title: str(input.title, 200),
    lead: str(input.lead, 300),
    body: str(input.body, 1000),
    src: str(input.src, 120),
    link: cleanLink(input.link),
    date: str(input.date, 20),
    level: input.level === 'notice' ? 'notice' : 'high',
  };
  if (Array.isArray(input.points)) {
    out.points = input.points.map((p) => str(p, 200)).filter(Boolean).slice(0, 5);
  }
  // 선택 필드: 일본어 번역 — 요청에 들어 있을 때만 덮어씁니다(한국어 전용 등록·수정은 그대로 동작).
  if (typeof input.title_ja === 'string') out.title_ja = str(input.title_ja, 200);
  if (typeof input.lead_ja === 'string') out.lead_ja = str(input.lead_ja, 300);
  if (typeof input.body_ja === 'string') out.body_ja = str(input.body_ja, 1000);
  if (typeof input.src_ja === 'string') out.src_ja = str(input.src_ja, 120);
  if (Array.isArray(input.points_ja)) {
    out.points_ja = input.points_ja.map((p) => str(p, 200)).filter(Boolean).slice(0, 5);
  }
  return out;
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

  if (req.method === 'GET' || req.method === 'HEAD') {
    if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured', banners: [] });
    try {
      const banners = await loadBanners();
      return send(res, 200, {
        ok: true,
        count: banners.length,
        banners,
        checkedAt: new Date().toISOString(),
      });
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed', banners: [] });
    }
  }

  // 이하 POST · DELETE는 관리자 인증이 필요합니다.
  if (!requireAdmin(req, res)) return;
  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });

  let current;
  try {
    current = await loadBanners();
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }

  if (req.method === 'DELETE') {
    const q = query(req);
    const id = typeof q.id === 'string' ? q.id.trim() : '';
    if (id && !BANNER_ID_RE.test(id)) return send(res, 400, { ok: false, error: 'invalid_banner_id' });
    const next = id ? current.filter((b) => b.id !== id) : [];
    try {
      await saveBanners(next);
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
    return send(res, 200, {
      ok: true,
      deleted: id || 'all',
      removed: current.length - next.length,
      count: next.length,
      banners: next,
    });
  }

  // POST — 배너 등록/수정
  const input = body(req);
  const fields = readFields(input);
  if (!fields.title) return send(res, 400, { ok: false, error: 'title_required' });
  if (!fields.date) fields.date = todayKst();
  const now = new Date().toISOString();
  const wantedId = typeof input.id === 'string' ? input.id.trim() : '';
  const addMode = input.mode === 'add' || input.mode === 'append' || input.append === true;

  let next;
  let savedId;
  const existing = wantedId && BANNER_ID_RE.test(wantedId) ? current.find((b) => b.id === wantedId) : null;
  if (existing) {
    savedId = existing.id;
    next = current.map((b) =>
      b.id === existing.id ? { ...b, ...fields, id: existing.id, createdAt: b.createdAt || now, updatedAt: now } : b
    );
  } else {
    savedId = wantedId && BANNER_ID_RE.test(wantedId) && !addMode ? wantedId : newBannerId();
    const banner = { id: savedId, ...fields, createdAt: now };
    if (addMode) next = current.concat([banner]).slice(-MAX_BANNERS);
    else next = [banner]; // 기본: 현재 활성 배너 교체
  }

  try {
    await saveBanners(next);
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
  const banner = next.find((b) => b.id === savedId) || null;
  return send(res, 200, {
    ok: true,
    banner,
    count: next.length,
    banners: next,
    replaced: !existing && !addMode,
    updated: Boolean(existing),
  });
};
