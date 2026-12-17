'use strict';
/** JSON 응답 도우미 — 캐시 금지(비밀값은 절대 담지 않습니다) */
function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(body));
}

function methodNotAllowed(res, allow) {
  res.setHeader('Allow', allow);
  send(res, 405, { ok: false, error: 'method_not_allowed' });
}

/** Vercel은 Content-Type: application/json 이면 req.body 를 객체로 줍니다. */
function body(req) {
  const b = req.body;
  if (!b) return {};
  if (typeof b === 'string') {
    try {
      return JSON.parse(b);
    } catch (e) {
      return {};
    }
  }
  if (Buffer.isBuffer(b)) {
    try {
      return JSON.parse(b.toString('utf8'));
    } catch (e) {
      return {};
    }
  }
  return b;
}

module.exports = { send, methodNotAllowed, body };
