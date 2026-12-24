'use strict';
/**
 * 기능·내용 요청 API — 대시보드 '요청' 탭에서 보내는 개선 아이디어를 Redis에 보관합니다.
 *
 * GET    /api/requests (공개)
 *   ?status=pending|reviewing|completed|rejected 로 거를 수 있습니다.
 *   응답: { ok, count, requests: [{ id, author, content, status, reply, createdAt, updatedAt }], checkedAt }
 *   최신순(createdAt 내림차순)으로 돌려줍니다.
 *
 * POST   /api/requests (공개)
 *   본문: { author?, content }
 *     - author: 닉네임(선택, 최대 40자, 비우면 '익명')
 *     - content: 요청 내용(필수, 5~1000자)
 *   status 'pending'으로 저장하고 201로 응답합니다.
 *   같은 내용의 연속 도배(60초 이내 동일 내용)는 429로 차단합니다.
 *
 * PATCH  /api/requests (관리자)
 *   헤더: Authorization: Bearer <PUSH_ADMIN_SECRET> 또는 x-admin-secret
 *   본문: { id, status?, reply? } — status(pending|reviewing|completed|rejected)와
 *         안내 메모(reply, 최대 500자)를 갱신합니다.
 *
 * DELETE /api/requests?id=... (관리자)
 *   테스트·스팸 정리용 삭제입니다.
 */
const crypto = require('crypto');
const { hasRedis, loadRequests, saveRequests } = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const STATUSES = ['pending', 'reviewing', 'completed', 'rejected'];
const MAX_REQUESTS = 500;
const MIN_CONTENT = 5;
const MAX_CONTENT = 1000;
const MAX_AUTHOR = 40;
const MAX_REPLY = 500;
const DUP_WINDOW_MS = 60 * 1000;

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

/**
 * 사용자 입력 정리 — 제어문자를 걷어내고 HTML 태그에 쓰이는 <, > 는 제거합니다.
 * (프론트에서도 textContent 로 그리므로 이중으로 XSS 를 막습니다.)
 */
function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  return v
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function newRequestId() {
  return `r${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeRequest(r) {
  return {
    id: String(r.id),
    author: typeof r.author === 'string' && r.author ? r.author : '익명',
    content: typeof r.content === 'string' ? r.content : '',
    status: STATUSES.includes(r.status) ? r.status : 'pending',
    reply: typeof r.reply === 'string' ? r.reply : '',
    createdAt: r.createdAt || '',
    updatedAt: r.updatedAt || r.createdAt || '',
  };
}

function sortNewestFirst(list) {
  return list.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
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
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST' && req.method !== 'PATCH' && req.method !== 'DELETE') {
    return methodNotAllowed(res, 'GET, POST, PATCH, DELETE');
  }
  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured', requests: [] });

  if (req.method === 'GET' || req.method === 'HEAD') {
    let list;
    try {
      list = await loadRequests();
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed', requests: [] });
    }
    const q = query(req);
    const status = typeof q.status === 'string' ? q.status.trim() : '';
    if (status && !STATUSES.includes(status)) {
      return send(res, 400, { ok: false, error: 'invalid_status', requests: [] });
    }
    let out = sortNewestFirst(list.map(normalizeRequest));
    if (status) out = out.filter((r) => r.status === status);
    return send(res, 200, {
      ok: true,
      count: out.length,
      total: list.length,
      requests: out,
      checkedAt: nowIso(),
    });
  }

  /* 이하 쓰기 요청 */
  let current;
  try {
    current = (await loadRequests()).map(normalizeRequest);
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }

  if (req.method === 'POST') {
    const input = body(req);
    const author = cleanText(input.author, MAX_AUTHOR) || '익명';
    const content = cleanText(input.content, MAX_CONTENT);
    if (!content) return send(res, 400, { ok: false, error: 'content_required' });
    if (content.length < MIN_CONTENT) return send(res, 400, { ok: false, error: 'content_too_short', min: MIN_CONTENT });
    if (typeof input.content === 'string' && input.content.trim().length > MAX_CONTENT) {
      return send(res, 400, { ok: false, error: 'content_too_long', max: MAX_CONTENT });
    }
    const now = Date.now();
    const duplicate = current.some((r) => r.content === content && now - Date.parse(r.createdAt || 0) < DUP_WINDOW_MS);
    if (duplicate) return send(res, 429, { ok: false, error: 'duplicate_request' });

    const stamp = nowIso();
    const request = {
      id: newRequestId(),
      author,
      content,
      status: 'pending',
      reply: '',
      createdAt: stamp,
      updatedAt: stamp,
    };
    const next = [request].concat(current).slice(0, MAX_REQUESTS);
    try {
      await saveRequests(next);
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
    return send(res, 201, { ok: true, request, count: next.length });
  }

  /* PATCH · DELETE 는 관리자 인증 필요 */
  if (!requireAdmin(req, res)) return;

  if (req.method === 'PATCH') {
    const input = body(req);
    const id = typeof input.id === 'string' ? input.id.trim() : '';
    if (!id || !REQUEST_ID_RE.test(id)) return send(res, 400, { ok: false, error: 'invalid_request_id' });
    const idx = current.findIndex((r) => r.id === id);
    if (idx < 0) return send(res, 404, { ok: false, error: 'request_not_found' });
    let status = current[idx].status;
    let reply = current[idx].reply;
    let touched = false;
    if (typeof input.status === 'string' && input.status.trim()) {
      const s = input.status.trim();
      if (!STATUSES.includes(s)) return send(res, 400, { ok: false, error: 'invalid_status' });
      status = s;
      touched = true;
    }
    if (typeof input.reply === 'string') {
      reply = cleanText(input.reply, MAX_REPLY);
      touched = true;
    }
    if (!touched) return send(res, 400, { ok: false, error: 'nothing_to_update' });
    const updated = Object.assign({}, current[idx], { status, reply, updatedAt: nowIso() });
    const next = current.slice();
    next[idx] = updated;
    try {
      await saveRequests(next);
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
    return send(res, 200, { ok: true, request: updated, count: next.length });
  }

  /* DELETE */
  const q = query(req);
  const id = typeof q.id === 'string' ? q.id.trim() : '';
  if (!id || !REQUEST_ID_RE.test(id)) return send(res, 400, { ok: false, error: 'invalid_request_id' });
  const next = current.filter((r) => r.id !== id);
  try {
    await saveRequests(next);
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
  return send(res, 200, {
    ok: true,
    deleted: id,
    removed: current.length - next.length,
    count: next.length,
  });
};
