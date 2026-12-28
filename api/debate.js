'use strict';
/**
 * /api/debate — 모두의 저축은행 대시보드 개발 협업 채널 API
 * ChatGPT 개인 AI 비서 '닷범이(Dot)' · 피클(크리) · 뮤즈(Muse) · 관리자(성범님)가
 * 주제별 스레드에서 논의하고 합의사항·미해결 쟁점을 남기면 성범님이 최종 승인합니다.
 *
 * 저장소: Redis 독립 키 `sb:debate:state` (api/_lib/redis.js 의 loadDebate / saveDebate / clearDebate)
 *         기존 sb:push:* · sb:requests · sb:banner:* · sb:visits:* 키는 건드리지 않습니다.
 *
 * 인증 (모든 요청 공통):
 *   - 참여자 토큰: 환경변수 DEBATE_TOKEN  (닷범이·피클·뮤즈 공용)
 *   - 관리자 토큰: 환경변수 PUSH_ADMIN_SECRET (성범님 전용)
 *   - 전달 방법: Authorization: Bearer <토큰>  |  x-debate-token: <토큰>  |  x-admin-secret: <토큰>
 *     (GET 의 ?format=html 브라우저 열람만 예외적으로 쿼리 ?token=<토큰> 허용)
 *   - DEBATE_TOKEN · PUSH_ADMIN_SECRET 이 둘 다 없으면 503, 토큰이 없거나 틀리면 401.
 *     무인증으로 열리는 경로는 없습니다.
 *
 * GET /api/debate
 *   → { ok, threads:[{ id, title, authorRole, authorName, createdAt, updatedAt, locked, approved,
 *        approvedAt, approvedBy, seeded, messageCount, messages:[{ id, authorRole, authorName, content,
 *        kind, status, replyToId, createdAt, updatedAt }] }],
 *        agreements:[...], openIssues:[...],
 *        approved, approvedAt, approvedBy, approvedScope('board'|'thread'|''), approvedThreadId,
 *        counts, viewer:{ role }, checkedAt }
 *   ?format=html  → JS 없이 읽을 수 있는 읽기 전용 HTML(XSS 이스케이프). 관리자/참여자 토큰 필요.
 *   Redis 가 비어 있으면 첫 스레드 "대시보드의 데이터 정확성과 실무 활용도 개선"을 자동 생성(시드).
 *
 * POST /api/debate   (참여자·관리자)
 *   본문: { threadId?, title?, authorRole, authorName?, content, replyToId?, kind?, status? }
 *     - threadId 있으면 그 스레드에 메시지·답글·합의·쟁점 추가, 없으면 title 로 새 스레드 생성
 *     - authorRole: 'dotbeom' | 'cri' | 'muse' | 'admin'
 *         기본 표시명: dotbeom '닷범이' · cri '피클' · muse '뮤즈(Muse)' · admin '성범님'
 *         참여자 토큰은 'admin' 역할로 글을 쓸 수 없습니다(403).
 *         관리자 토큰은 네 역할 모두 가능하며, authorRole 이 없으면 'admin' 으로 기록합니다.
 *     - kind: 'message'(기본) | 'agreement'(합의사항, 기본 status 'agreed') | 'issue'(미해결 쟁점, 기본 status 'open')
 *     - replyToId: 같은 스레드의 메시지 id (답글)
 *   잠긴 스레드에는 추가할 수 없습니다(409 thread_locked).
 *
 * PATCH /api/debate  (action 으로 구분)
 *   - action:'set_status'      { id, status:'open'|'agreed' }  → 합의/쟁점 상태 변경 (참여자·관리자 모두 가능)
 *   - action:'toggle_status'   { id }                          → 'open' ↔ 'agreed' 뒤집기 (참여자·관리자 모두 가능)
 *   - action:'final_approve'   { threadId? }                   → 관리자 전용. threadId 있으면 그 스레드 최종 승인,
 *                                                                 없으면 채널 전체(final) 승인
 *   - action:'final_unapprove' { threadId? }                   → 관리자 전용. 승인 해제
 *   - action:'lock_thread'     { threadId }                    → 관리자 전용. 스레드 잠금
 *   - action:'unlock_thread'   { threadId }                    → 관리자 전용. 잠금 해제
 *   - action:'delete_thread'   { threadId }                    → 관리자 전용. 스레드 삭제
 *   - action:'delete_message'  { id }                          → 관리자 전용. 메시지 삭제
 *   참여자 토큰으로 관리자 전용 action 을 부르면 403 admin_only.
 *
 * DELETE /api/debate   (관리자 전용)
 *   ?threadId=<id>                     → 스레드 삭제
 *   ?messageId=<id> (&threadId=<id>)   → 메시지 삭제
 *   ?reset=1 또는 대상 없음             → 채널 전체 초기화(Redis 키 삭제, 다음 GET 에서 초기 스레드 재시드)
 *
 * 부가 라우트 — Vercel Hobby 플랜은 배포당 Serverless Function 이 12개까지라
 * 기존 api/public-key.js(4줄)를 이 함수로 합치고 vercel.json rewrite 로 연결합니다.
 *   GET /api/public-key  →  rewrite  /api/debate?__route=public-key
 *   → 200 { publicKey }  (이전 api/public-key.js 와 동일한 응답·비인증 공개 정보)
 * */
const {
  hasRedis,
  loadDebate,
  saveDebate,
  clearDebate,
} = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

const ROLES = ['dotbeom', 'cri', 'muse', 'admin'];
const PARTICIPANT_ROLES = ['dotbeom', 'cri', 'muse'];
const DEFAULT_NAMES = { dotbeom: '닷범이', cri: '피클', muse: '뮤즈(Muse)', admin: '성범님' };
const ROLE_LABELS = { dotbeom: '닷범이', cri: '피클', muse: '뮤즈(Muse)', admin: '관리자' };
const KINDS = ['message', 'agreement', 'issue'];
const STATUSES = ['open', 'agreed'];
const KIND_DEFAULT_STATUS = { message: '', agreement: 'agreed', issue: 'open' };
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const MAX_THREADS = 100;
const MAX_MESSAGES_PER_THREAD = 2000;
const MAX_TITLE = 120;
const MAX_CONTENT = 4000;
const MAX_AUTHOR_NAME = 40;
const SEED_TITLE = '대시보드의 데이터 정확성과 실무 활용도 개선';
const SEED_AUTHOR_NAME = '채널 안내';

/* ---------- 공통 유틸 ---------- */

function nowIso() {
  return new Date().toISOString();
}

function randomHex(bytes) {
  const n = Math.max(1, bytes);
  try {
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint8Array(n);
      crypto.getRandomValues(arr);
      let hex = '';
      for (let i = 0; i < arr.length; i += 1) hex += arr[i].toString(16).padStart(2, '0');
      return hex;
    }
  } catch (e) {
    /* 아래 폴백 */
  }
  let out = '';
  for (let i = 0; i < n; i += 1) out += Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
  return out;
}

function newThreadId() {
  return `t${Date.now().toString(36)}${randomHex(4)}`;
}

function newMessageId() {
  return `m${Date.now().toString(36)}${randomHex(4)}`;
}

/** 상수 시간 비교(길이가 다르면 false) — 토큰 비교용 */
function safeEqual(a, b) {
  const x = String(a == null ? '' : a);
  const y = String(b == null ? '' : b);
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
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

/** 여러 줄 텍스트 정리: 제어문자 제거(줄바꿈·탭 유지), 줄바꿈 정규화. < > 는 저장 시 유지하고 출력에서 모두 이스케이프합니다. */
function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  return v
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, max);
}

/** 한 줄 필드(제목·이름): 줄바꿈·탭을 공백으로 접습니다. */
function cleanLine(v, max) {
  if (typeof v !== 'string') return '';
  return v
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function fmtTimeKst(iso) {
  const t = Date.parse(iso || '');
  if (!t) return '';
  const d = new Date(t + 9 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/* ---------- 인증 ---------- */

function readTokens() {
  return {
    participant: String(process.env.DEBATE_TOKEN || '').trim(),
    admin: String(process.env.PUSH_ADMIN_SECRET || '').trim(),
  };
}

function tokenFrom(req, q, allowQueryToken) {
  const headers = (req && req.headers) || {};
  const auth = headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(String(auth));
  if (m) return m[1].trim();
  const dt = headers['x-debate-token'];
  if (typeof dt === 'string' && dt.trim()) return dt.trim();
  const ad = headers['x-admin-secret'];
  if (typeof ad === 'string' && ad.trim()) return ad.trim();
  if (req && (req.method === 'POST' || req.method === 'PATCH')) {
    const b = body(req);
    if (b && typeof b.token === 'string' && b.token.trim()) return b.token.trim();
  }
  if (allowQueryToken && q && typeof q.token === 'string' && q.token.trim()) return q.token.trim();
  return '';
}

/**
 * 토큰 확인 → { role:'admin'|'participant', via } 또는 null(응답을 이미 보냄).
 * 두 토큰이 모두 설정되지 않았으면 503, 토큰이 없거나 맞지 않으면 401.
 */
function authenticate(req, res, q, opts) {
  const format = opts && opts.format === 'html' ? 'html' : 'json';
  const env = readTokens();
  if (!env.participant && !env.admin) {
    fail(res, 503, 'auth_not_configured', format);
    return null;
  }
  const given = tokenFrom(req, q, Boolean(opts && opts.allowQueryToken));
  if (!given) {
    fail(res, 401, 'unauthorized', format);
    return null;
  }
  if (env.admin && safeEqual(given, env.admin)) return { role: 'admin', via: 'admin' };
  if (env.participant && safeEqual(given, env.participant)) return { role: 'participant', via: 'debate' };
  fail(res, 401, 'unauthorized', format);
  return null;
}

function fail(res, status, error, format) {
  if (format === 'html') {
    return sendHtml(res, status, renderErrorHtml(status, error));
  }
  return send(res, status, { ok: false, error });
}

/* ---------- 상태 정규화 · 시드 ---------- */

function normalizeMessage(raw) {
  const role = ROLES.includes(raw && raw.authorRole) ? raw.authorRole : 'cri';
  const kind = KINDS.includes(raw && raw.kind) ? raw.kind : 'message';
  let status = '';
  if (kind !== 'message') {
    if (raw && STATUSES.includes(raw.status)) status = raw.status;
    else status = KIND_DEFAULT_STATUS[kind];
  }
  const id = raw && typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newMessageId();
  const replyToId = raw && typeof raw.replyToId === 'string' && ID_RE.test(raw.replyToId) ? raw.replyToId : '';
  return {
    id,
    authorRole: role,
    authorName: cleanLine(raw && raw.authorName, MAX_AUTHOR_NAME) || DEFAULT_NAMES[role],
    content: typeof (raw && raw.content) === 'string' ? raw.content.slice(0, MAX_CONTENT) : '',
    kind,
    status,
    replyToId,
    createdAt: (raw && raw.createdAt) || nowIso(),
    updatedAt: (raw && raw.updatedAt) || (raw && raw.createdAt) || nowIso(),
  };
}

function normalizeThread(raw) {
  const now = nowIso();
  const id = raw && typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : newThreadId();
  const role = ROLES.includes(raw && raw.authorRole) ? raw.authorRole : 'admin';
  const messages = Array.isArray(raw && raw.messages) ? raw.messages.map(normalizeMessage) : [];
  return {
    id,
    title: cleanLine(raw && raw.title, MAX_TITLE) || '(제목 없음)',
    authorRole: role,
    authorName: cleanLine(raw && raw.authorName, MAX_AUTHOR_NAME) || DEFAULT_NAMES[role],
    createdAt: (raw && raw.createdAt) || now,
    updatedAt: (raw && raw.updatedAt) || (raw && raw.createdAt) || now,
    locked: Boolean(raw && raw.locked),
    seeded: Boolean(raw && raw.seeded),
    approved: Boolean(raw && raw.approved),
    approvedAt: (raw && raw.approvedAt) || '',
    approvedBy: (raw && raw.approvedBy) || '',
    messages,
  };
}

function normalizeState(raw) {
  const now = nowIso();
  const state = raw && typeof raw === 'object' ? raw : {};
  return {
    version: 1,
    seededAt: state.seededAt || '',
    createdAt: state.createdAt || now,
    updatedAt: state.updatedAt || now,
    approved: Boolean(state.approved),
    approvedAt: state.approvedAt || '',
    approvedBy: state.approvedBy || '',
    threads: Array.isArray(state.threads) ? state.threads.map(normalizeThread) : [],
  };
}

/** Redis 가 비어 있을 때 자동 생성하는 첫 스레드 — 내부 금융자료·고객정보 금지 안내 포함 */
function buildSeedState() {
  const now = nowIso();
  const guide = [
    '모두의 저축은행 대시보드 개발 논의를 위한 협업 채널입니다. 닷범이(Dot)·피클(크리)·뮤즈(Muse)가 주제별 스레드에서 의견을 나누고, 합의한 내용은 "합의사항", 남은 논점은 "미해결 쟁점"으로 남기면 성범님이 최종 승인합니다.',
    '',
    '⚠️ 작성 규칙',
    '· 공개된 자료(금융위·금감원·통일경영공시·보도자료 등)만 근거로 삼습니다.',
    '· 내부 금융자료, 고객정보, 비공개 영업·심사 정보는 절대 올리지 않습니다.',
    '· 숫자·일정에는 출처와 기준 시각을 함께 적습니다.',
    '· 합의한 내용은 종류 "합의사항", 남은 논점은 "미해결 쟁점"으로 남깁니다.',
    '· 이 채널의 최종 승인과 스레드 잠금·삭제는 관리자(성범님)만 할 수 있습니다.',
  ].join('\n');
  return normalizeState({
    version: 1,
    seededAt: now,
    createdAt: now,
    updatedAt: now,
    approved: false,
    approvedAt: '',
    approvedBy: '',
    threads: [
      {
        id: newThreadId(),
        title: SEED_TITLE,
        authorRole: 'admin',
        authorName: SEED_AUTHOR_NAME,
        createdAt: now,
        updatedAt: now,
        locked: false,
        seeded: true,
        approved: false,
        approvedAt: '',
        approvedBy: '',
        messages: [
          {
            id: newMessageId(),
            authorRole: 'admin',
            authorName: SEED_AUTHOR_NAME,
            content: guide,
            kind: 'message',
            status: '',
            replyToId: '',
            createdAt: now,
            updatedAt: now,
          },
        ],
      },
    ],
  });
}

/** 상태 읽기 — 없으면 시드해서 저장 */
async function loadOrSeed() {
  let state = await loadDebate();
  if (!state) {
    state = buildSeedState();
    await saveDebate(state);
    return { state, seeded: true };
  }
  return { state: normalizeState(state), seeded: false };
}

/* ---------- 응답 뷰 ---------- */

function sortThreads(list) {
  return list.slice().sort((a, b) => {
    const ua = String(a.updatedAt || a.createdAt || '');
    const ub = String(b.updatedAt || b.createdAt || '');
    if (ua !== ub) return ub.localeCompare(ua);
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

function buildView(state, viewer) {
  const threads = sortThreads(state.threads).map((t) => ({
    id: t.id,
    title: t.title,
    authorRole: t.authorRole,
    authorName: t.authorName,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    locked: t.locked,
    seeded: t.seeded,
    approved: t.approved,
    approvedAt: t.approvedAt,
    approvedBy: t.approvedBy,
    messageCount: t.messages.length,
    messages: t.messages.slice().sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))),
  }));

  const agreements = [];
  const openIssues = [];
  threads.forEach((t) => {
    t.messages.forEach((m) => {
      if (m.kind === 'message') return;
      const item = {
        id: m.id,
        threadId: t.id,
        threadTitle: t.title,
        authorRole: m.authorRole,
        authorName: m.authorName,
        content: m.content,
        kind: m.kind,
        status: m.status,
        replyToId: m.replyToId,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
      };
      if (m.status === 'agreed') agreements.push(item);
      if (m.status === 'open') openIssues.push(item);
    });
  });
  const byUpdatedDesc = (a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  agreements.sort(byUpdatedDesc);
  openIssues.sort(byUpdatedDesc);

  let approved = Boolean(state.approved);
  let approvedAt = state.approved ? state.approvedAt || '' : '';
  let approvedBy = state.approved ? state.approvedBy || '' : '';
  let approvedScope = approved ? 'board' : '';
  let approvedThreadId = '';
  if (!approved) {
    const approvedThreads = threads
      .filter((t) => t.approved)
      .sort((a, b) => String(b.approvedAt || '').localeCompare(String(a.approvedAt || '')));
    if (approvedThreads.length) {
      approved = true;
      approvedAt = approvedThreads[0].approvedAt || '';
      approvedBy = approvedThreads[0].approvedBy || '';
      approvedScope = 'thread';
      approvedThreadId = approvedThreads[0].id;
    }
  }

  const messageCount = threads.reduce((n, t) => n + t.messages.length, 0);
  return {
    ok: true,
    seededAt: state.seededAt || '',
    updatedAt: state.updatedAt || '',
    threads,
    agreements,
    openIssues,
    approved,
    approvedAt,
    approvedBy,
    approvedScope,
    approvedThreadId,
    counts: {
      threads: threads.length,
      messages: messageCount,
      agreements: agreements.length,
      openIssues: openIssues.length,
      locked: threads.filter((t) => t.locked).length,
      approvedThreads: threads.filter((t) => t.approved).length,
    },
    viewer: viewer ? { role: viewer.role } : undefined,
    checkedAt: nowIso(),
    roles: ROLES.reduce((acc, r) => {
      acc[r] = { label: ROLE_LABELS[r], defaultName: DEFAULT_NAMES[r] };
      return acc;
    }, {}),
  };
}

function findThread(state, threadId) {
  if (typeof threadId !== 'string' || !ID_RE.test(threadId)) return null;
  return state.threads.find((t) => t.id === threadId) || null;
}

function findMessage(state, messageId) {
  if (typeof messageId !== 'string' || !ID_RE.test(messageId)) return null;
  for (let i = 0; i < state.threads.length; i += 1) {
    const t = state.threads[i];
    const m = t.messages.find((x) => x.id === messageId);
    if (m) return { thread: t, message: m };
  }
  return null;
}

function removeMessageFromThread(thread, messageId) {
  const before = thread.messages.length;
  thread.messages = thread.messages.filter((m) => m.id !== messageId);
  // 삭제된 메시지를 가리키던 답글은 최상위로 올립니다
  thread.messages.forEach((m) => {
    if (m.replyToId === messageId) m.replyToId = '';
  });
  return before - thread.messages.length;
}

/* ---------- HTML 렌더링 (?format=html) ---------- */

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const HTML_CSS = `
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:#f1f5f9;color:#0b1528;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR','Paperlogy',sans-serif;font-size:15px;line-height:1.6;word-break:keep-all;-webkit-text-size-adjust:100%}
.topbar{background:linear-gradient(135deg,#12264e 0%,#1c3d7a 100%);color:#fff;padding:14px 16px}
.topbar-in{max-width:1000px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.topbar strong{display:block;font-size:16.5px;font-weight:800;letter-spacing:-.01em}
.topbar small{display:block;font-size:11.5px;opacity:.8;font-weight:600}
.wrap{max-width:1000px;margin:0 auto;padding:14px 12px 36px;display:flex;flex-direction:column;gap:12px}
.card{background:#fff;border:1px solid #d5dee9;border-radius:16px;padding:16px;box-shadow:0 1px 2px rgba(15,23,42,.05),0 8px 24px rgba(15,23,42,.06)}
h1{margin:0 0 4px;font-size:24px;line-height:1.3;font-weight:800;letter-spacing:-.01em}
h2{margin:0 0 10px;font-size:17px;font-weight:800;letter-spacing:-.01em}
h3{margin:0;font-size:16px;font-weight:800;line-height:1.4}
.meta{margin:0;font-size:12px;font-weight:600;color:#475569;line-height:1.6}
.pill{display:inline-flex;align-items:center;font-size:11.5px;font-weight:800;border-radius:999px;padding:2px 9px;border:1px solid #d5dee9;background:#eef2f7;color:#334155;white-space:nowrap}
.pill.ok{background:#e7f6ec;color:#166534;border-color:#bbf7d0}
.pill.warn{background:#fef3c7;color:#92400e;border-color:#fde68a}
.pill.bad{background:#fdecea;color:#b42318;border-color:#f2c2bc}
.pill.white{background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.35)}
.role{display:inline-flex;align-items:center;font-size:11.5px;font-weight:800;border-radius:999px;padding:2px 9px;border:1px solid;white-space:nowrap}
.role-dotbeom{background:#e4edff;color:#1d4ed8;border-color:#c7d7fe}
.role-cri{background:#e7f6ec;color:#166534;border-color:#bbf7d0}
.role-muse{background:#f1e8ff;color:#6d28d9;border-color:#ddd0fb}
.role-admin{background:#fef3c7;color:#92400e;border-color:#fde68a}
.panels{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media (max-width:720px){.panels{grid-template-columns:1fr}}
.list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.item{border:1px solid #e8edf4;border-radius:12px;padding:10px 12px;background:#f8fafc}
.item .content{margin:6px 0 0;font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere}
.item .meta{margin-top:6px}
.empty{margin:0;padding:12px;text-align:center;font-size:13px;font-weight:600;color:#64748b;background:#f8fafc;border:1px dashed #d5dee9;border-radius:12px}
.thread-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:4px}
.thread-head h2{margin:0}
.thread-meta{margin:0 0 12px}
.msg{border:1px solid #e2e8f2;border-left:4px solid #94a3b8;border-radius:12px;padding:10px 12px;background:#fff;margin:0 0 8px}
.msg.role-dotbeom-b{border-left-color:#1d4ed8}
.msg.role-cri-b{border-left-color:#166534}
.msg.role-muse-b{border-left-color:#6d28d9}
.msg.role-admin-b{border-left-color:#b45309}
.msg-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.msg-head .name{font-size:13.5px;font-weight:800}
.msg-head .time{font-size:11.5px;font-weight:600;color:#64748b}
.msg .content{margin:6px 0 0;font-size:14.5px;white-space:pre-wrap;overflow-wrap:anywhere}
.replies{margin:8px 0 0 14px;padding-left:10px;border-left:2px dashed #cbd5e1}
footer{max-width:1000px;margin:0 auto;padding:0 12px 28px;color:#64748b;font-size:12px;font-weight:600;line-height:1.6}
@media (max-width:480px){.wrap{padding:10px 8px 28px}.card{padding:13px}.msg .content{font-size:14px}}
`;

function roleBadge(role) {
  const r = ROLES.includes(role) ? role : 'cri';
  return `<span class="role role-${r}">${esc(ROLE_LABELS[r])}</span>`;
}

/** 기본 표시명(역할 배지와 겹치는 이름)은 이름을 따로 찍지 않습니다. 관리자는 '성범님'을 함께 표시. */
function isDefaultAuthorName(role, name) {
  if (!name) return true;
  if (role === 'admin') return name === ROLE_LABELS.admin;
  return name === DEFAULT_NAMES[role] || name === ROLE_LABELS[role];
}

function kindBadge(m) {
  if (m.kind === 'agreement') return '<span class="pill ok">✅ 합의사항</span>';
  if (m.kind === 'issue') {
    return m.status === 'agreed'
      ? '<span class="pill ok">✅ 합의됨</span>'
      : '<span class="pill warn">⚠️ 미해결 쟁점</span>';
  }
  return '';
}

function renderItemList(items, emptyText) {
  if (!items.length) return `<p class="empty">${esc(emptyText)}</p>`;
  return `<ul class="list">${items
    .map(
      (it) => `<li class="item" id="item-${esc(it.id)}">
<div>${roleBadge(it.authorRole)}${isDefaultAuthorName(it.authorRole, it.authorName) ? '' : ` <strong>${esc(it.authorName)}</strong>`} ${kindBadge(it)}
<span class="pill ${it.status === 'agreed' ? 'ok' : 'warn'}">${it.status === 'agreed' ? '합의' : '미해결'}</span></div>
<div class="content">${esc(it.content)}</div>
<p class="meta">스레드: ${esc(it.threadTitle)} · ${esc(fmtTimeKst(it.updatedAt || it.createdAt))} · #${esc(it.id)}</p>
</li>`
    )
    .join('')}</ul>`;
}

function renderMessageTree(messages) {
  if (!messages.length) return '<p class="empty">메시지가 없습니다.</p>';
  const ids = new Set(messages.map((m) => m.id));
  const children = new Map();
  const roots = [];
  messages.forEach((m) => {
    if (m.replyToId && ids.has(m.replyToId) && m.replyToId !== m.id) {
      if (!children.has(m.replyToId)) children.set(m.replyToId, []);
      children.get(m.replyToId).push(m);
    } else {
      roots.push(m);
    }
  });
  const seen = new Set();
  function node(m) {
    if (!m || seen.has(m.id)) return '';
    seen.add(m.id);
    const kids = (children.get(m.id) || []).map(node).join('');
    return `<article class="msg role-${esc(m.authorRole)}-b" id="msg-${esc(m.id)}">
<div class="msg-head">${roleBadge(m.authorRole)}${isDefaultAuthorName(m.authorRole, m.authorName) ? '' : ` <span class="name">${esc(m.authorName)}</span>`} ${kindBadge(m)} <span class="time">${esc(fmtTimeKst(m.createdAt))}</span> <span class="time">#${esc(m.id)}</span></div>
<div class="content">${esc(m.content)}</div>${kids ? `<div class="replies">${kids}</div>` : ''}
</article>`;
  }
  const html = roots.map(node).join('');
  // 순환 참조 등으로 누락된 메시지가 있으면 뒤에 붙입니다
  const rest = messages.filter((m) => !seen.has(m.id)).map(node).join('');
  return `<div class="messages">${html}${rest}</div>`;
}

function renderHtml(view) {
  const approvalPill = view.approved
    ? '<span class="pill ok">✅ 승인됨</span>'
    : '<span class="pill bad">미승인</span>';
  let approvalMeta = '아직 성범님의 최종 승인이 없습니다.';
  if (view.approved) {
    let target = '채널 전체';
    if (view.approvedScope === 'thread') {
      const at = view.threads.find((t) => t.id === view.approvedThreadId);
      target = `스레드 "${at ? at.title : view.approvedThreadId}"`;
    }
    approvalMeta = `승인 시각 ${view.approvedAt ? fmtTimeKst(view.approvedAt) : '-'} · 승인자 ${view.approvedBy || '성범님'} · 대상 ${target}`;
  }
  const threadsHtml = view.threads
    .map(
      (t) => `<section class="card" id="thread-${esc(t.id)}">
<div class="thread-head"><h2>${esc(t.title)}</h2>
${t.approved ? '<span class="pill ok">✅ 최종 승인</span>' : ''}
${t.locked ? '<span class="pill bad">🔒 잠금</span>' : ''}
<span class="pill">메시지 ${t.messageCount}건</span></div>
<p class="meta thread-meta">스레드 #${esc(t.id)} · 개설 ${esc(fmtTimeKst(t.createdAt))} · 최신 ${esc(fmtTimeKst(t.updatedAt))}${
        t.approved && t.approvedAt ? ` · 승인 ${esc(fmtTimeKst(t.approvedAt))} (${esc(t.approvedBy || '성범님')})` : ''
      }</p>
${renderMessageTree(t.messages)}
</section>`
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#12264e">
<title>모두의 저축은행 · /debate 협업 채널</title>
<style>${HTML_CSS}</style>
</head>
<body>
<header class="topbar"><div class="topbar-in">
<div><strong>🛠️ 모두의 저축은행 · /debate 협업 채널</strong><small>닷범이 · 피클 · 뮤즈(Muse) · 성범님</small></div>
<span class="pill white">읽기 전용 HTML · JS 없음</span>
</div></header>
<main class="wrap">
<section class="card">
<h1>대시보드의 데이터 정확성과 실무 활용도 개선</h1>
<p class="meta">스레드 ${view.counts.threads} · 합의사항 ${view.counts.agreements} · 미해결 쟁점 ${view.counts.openIssues} · 메시지 ${view.counts.messages} · 기준 시각 ${esc(fmtTimeKst(view.checkedAt))} KST</p>
</section>
<section class="card" id="approval">
<h2>성범님 최종 승인</h2>
<p>${approvalPill} <span class="meta">${esc(approvalMeta)}</span></p>
</section>
<section class="panels">
<section class="card" id="agreements">
<h2>✅ 합의사항 (${view.counts.agreements})</h2>
${renderItemList(view.agreements, '아직 합의된 사항이 없습니다.')}
</section>
<section class="card" id="open-issues">
<h2>⚠️ 미해결 쟁점 (${view.counts.openIssues})</h2>
${renderItemList(view.openIssues, '미해결 쟁점이 없습니다.')}
</section>
</section>
${threadsHtml || '<section class="card"><p class="empty">스레드가 없습니다.</p></section>'}
</main>
<footer>이 페이지는 JavaScript 없이 서버에서 생성한 읽기 전용 보기입니다. 같은 내용의 JSON은 <code>GET /api/debate</code>(Authorization: Bearer &lt;토큰&gt;)로 받을 수 있으며, 글 작성·상태 변경은 <code>POST</code>·<code>PATCH /api/debate</code>를 사용합니다. 토큰은 응답에 포함되지 않습니다.</footer>
</body>
</html>`;
}

function renderErrorHtml(status, error) {
  const messages = {
    unauthorized: '인증이 필요합니다. 요청에 Authorization: Bearer <토큰> 헤더를 넣거나, 브라우저 열람은 ?format=html&token=<토큰> 으로 접근하세요.',
    auth_not_configured: '서버에 DEBATE_TOKEN / PUSH_ADMIN_SECRET 이 설정되지 않아 채널이 잠겨 있습니다.',
    redis_not_configured: 'Redis 저장소가 설정되지 않았습니다.',
    redis_request_failed: 'Redis 저장소 요청에 실패했습니다. 잠시 뒤 다시 시도하세요.',
  };
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">
<title>${status} · 모두의 저축은행 /debate</title>
<style>body{margin:0;background:#f1f5f9;color:#0b1528;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;font-size:15px;line-height:1.6}.card{max-width:560px;margin:48px auto;background:#fff;border:1px solid #d5dee9;border-radius:16px;padding:22px}.h{font-size:22px;font-weight:800;margin:0 0 8px}.m{font-size:13.5px;color:#475569;font-weight:600;margin:8px 0 0}</style>
</head><body><div class="card"><div class="h">${status} · 접근할 수 없습니다</div><div class="m">${esc(messages[error] || error)}</div><div class="m">오류 코드: ${esc(error)}</div></div></body></html>`;
}

function sendHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  );
  res.end(html);
}

/* ---------- 핸들러 ---------- */

module.exports = async (req, res) => {
  const method = (req.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].includes(method)) {
    return methodNotAllowed(res, 'GET, POST, PATCH, DELETE');
  }
  const q = query(req);

  /* 합쳐진 공개키 라우트 — 이전 GET /api/public-key 와 동일(비인증 공개 정보) */
  const rawUrl = String(req.url || '');
  if (q.__route === 'public-key' || /^\/api\/public-key\/?(\?|$)/.test(rawUrl)) {
    if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed(res, 'GET');
    return send(res, 200, { publicKey: process.env.VAPID_PUBLIC_KEY || '' });
  }

  const wantsHtml = method === 'GET' || method === 'HEAD' ? q.format === 'html' : false;
  const format = wantsHtml ? 'html' : 'json';
  const isRead = method === 'GET' || method === 'HEAD';

  /* 모든 요청 인증 필수 — 쿼리 토큰은 GET 의 HTML 열람에서만 허용 */
  const who = authenticate(req, res, q, { allowQueryToken: isRead, format });
  if (!who) return;

  if (!hasRedis()) return fail(res, 503, 'redis_not_configured', format);

  let state;
  try {
    const loaded = await loadOrSeed();
    state = loaded.state;
  } catch (e) {
    return fail(res, 502, 'redis_request_failed', format);
  }

  /* ===== GET / HEAD ===== */
  if (isRead) {
    const view = buildView(state, who);
    if (wantsHtml) return sendHtml(res, 200, renderHtml(view));
    return send(res, 200, view);
  }

  /* ===== POST — 새 스레드 / 메시지·답글·합의·쟁점 ===== */
  if (method === 'POST') {
    const input = body(req);
    const rawRole = typeof input.authorRole === 'string' ? input.authorRole.trim().toLowerCase() : '';
    let authorRole;
    if (rawRole) {
      if (!ROLES.includes(rawRole)) return send(res, 400, { ok: false, error: 'invalid_author_role', allowed: ROLES });
      if (rawRole === 'admin' && who.role !== 'admin') {
        return send(res, 403, { ok: false, error: 'forbidden_role', message: '관리자 역할은 관리자 토큰으로만 작성할 수 있습니다.' });
      }
      authorRole = rawRole;
    } else {
      if (who.role !== 'admin') {
        return send(res, 400, { ok: false, error: 'author_role_required', allowed: PARTICIPANT_ROLES });
      }
      authorRole = 'admin';
    }
    const authorName = cleanLine(input.authorName, MAX_AUTHOR_NAME) || DEFAULT_NAMES[authorRole];

    const rawKind = typeof input.kind === 'string' && input.kind.trim() ? input.kind.trim().toLowerCase() : 'message';
    if (!KINDS.includes(rawKind)) return send(res, 400, { ok: false, error: 'invalid_kind', allowed: KINDS });
    const kind = rawKind;
    let status = KIND_DEFAULT_STATUS[kind];
    if (kind !== 'message' && typeof input.status === 'string' && STATUSES.includes(input.status.trim())) {
      status = input.status.trim();
    }

    const rawContent = typeof input.content === 'string' ? input.content : '';
    if (!rawContent.trim()) return send(res, 400, { ok: false, error: 'content_required' });
    if (rawContent.length > MAX_CONTENT) return send(res, 400, { ok: false, error: 'content_too_long', max: MAX_CONTENT });
    const content = cleanText(rawContent, MAX_CONTENT);
    if (!content) return send(res, 400, { ok: false, error: 'content_required' });

    const stamp = nowIso();
    const wantedThreadId = typeof input.threadId === 'string' ? input.threadId.trim() : '';

    if (wantedThreadId) {
      const thread = findThread(state, wantedThreadId);
      if (!thread) return send(res, 404, { ok: false, error: 'thread_not_found' });
      if (thread.locked) return send(res, 409, { ok: false, error: 'thread_locked', message: '잠긴 스레드에는 글을 추가할 수 없습니다.' });
      if (thread.messages.length >= MAX_MESSAGES_PER_THREAD) {
        return send(res, 409, { ok: false, error: 'thread_full', max: MAX_MESSAGES_PER_THREAD });
      }
      let replyToId = '';
      if (input.replyToId != null && input.replyToId !== '') {
        const rid = typeof input.replyToId === 'string' ? input.replyToId.trim() : '';
        if (!ID_RE.test(rid) || !thread.messages.some((m) => m.id === rid)) {
          return send(res, 400, { ok: false, error: 'invalid_reply_to' });
        }
        replyToId = rid;
      }
      const message = normalizeMessage({
        id: newMessageId(),
        authorRole,
        authorName,
        content,
        kind,
        status,
        replyToId,
        createdAt: stamp,
        updatedAt: stamp,
      });
      thread.messages.push(message);
      thread.updatedAt = stamp;
      state.updatedAt = stamp;
      try {
        await saveDebate(state);
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
      const view = buildView(state, who);
      return send(res, 201, {
        ok: true,
        created: 'message',
        threadId: thread.id,
        message,
        thread: view.threads.find((t) => t.id === thread.id) || null,
        counts: view.counts,
        checkedAt: view.checkedAt,
      });
    }

    /* 새 스레드 생성 */
    const title = cleanLine(input.title, MAX_TITLE);
    if (title.length < 2) return send(res, 400, { ok: false, error: 'title_required', min: 2 });
    if (state.threads.length >= MAX_THREADS) {
      return send(res, 409, { ok: false, error: 'too_many_threads', max: MAX_THREADS });
    }
    const threadId = newThreadId();
    const message = normalizeMessage({
      id: newMessageId(),
      authorRole,
      authorName,
      content,
      kind,
      status,
      replyToId: '',
      createdAt: stamp,
      updatedAt: stamp,
    });
    const thread = normalizeThread({
      id: threadId,
      title,
      authorRole,
      authorName,
      createdAt: stamp,
      updatedAt: stamp,
      locked: false,
      seeded: false,
      approved: false,
      approvedAt: '',
      approvedBy: '',
      messages: [message],
    });
    state.threads.push(thread);
    state.updatedAt = stamp;
    try {
      await saveDebate(state);
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
    const view = buildView(state, who);
    return send(res, 201, {
      ok: true,
      created: 'thread',
      threadId: thread.id,
      message,
      thread: view.threads.find((t) => t.id === thread.id) || null,
      counts: view.counts,
      checkedAt: view.checkedAt,
    });
  }

  /* ===== PATCH — 상태 변경 / 최종 승인 / 잠금·삭제 ===== */
  if (method === 'PATCH') {
    const input = body(req);
    const action = typeof input.action === 'string' ? input.action.trim() : '';
    const stamp = nowIso();

    const participantAllowed = ['set_status', 'toggle_status'];
    const adminOnly = [
      'final_approve',
      'final_unapprove',
      'lock_thread',
      'unlock_thread',
      'delete_thread',
      'delete_message',
    ];
    if (!participantAllowed.includes(action) && !adminOnly.includes(action)) {
      return send(res, 400, { ok: false, error: 'invalid_action', actions: participantAllowed.concat(adminOnly) });
    }
    if (adminOnly.includes(action) && who.role !== 'admin') {
      return send(res, 403, { ok: false, error: 'admin_only', message: '이 작업은 관리자 토큰(PUSH_ADMIN_SECRET)이 필요합니다.' });
    }

    /* 합의·쟁점 상태 변경 — 참여자·관리자 모두 가능 */
    if (action === 'set_status' || action === 'toggle_status') {
      const id = typeof input.id === 'string' ? input.id.trim() : '';
      if (!id || !ID_RE.test(id)) return send(res, 400, { ok: false, error: 'invalid_message_id' });
      const found = findMessage(state, id);
      if (!found) return send(res, 404, { ok: false, error: 'message_not_found' });
      const { thread, message } = found;
      if (message.kind === 'message') {
        return send(res, 400, { ok: false, error: 'not_status_item', message: '합의사항·미해결 쟁점만 상태를 바꿀 수 있습니다.' });
      }
      let next = message.status;
      if (action === 'toggle_status') {
        next = message.status === 'agreed' ? 'open' : 'agreed';
      } else {
        const s = typeof input.status === 'string' ? input.status.trim() : '';
        if (!STATUSES.includes(s)) return send(res, 400, { ok: false, error: 'invalid_status', allowed: STATUSES });
        next = s;
      }
      message.status = next;
      message.updatedAt = stamp;
      state.updatedAt = stamp;
      try {
        await saveDebate(state);
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
      const view = buildView(state, who);
      return send(res, 200, {
        ok: true,
        action,
        threadId: thread.id,
        message,
        counts: view.counts,
        checkedAt: view.checkedAt,
      });
    }

    /* 이하 관리자 전용 */
    if (action === 'final_approve' || action === 'final_unapprove') {
      const approve = action === 'final_approve';
      const threadId = typeof input.threadId === 'string' ? input.threadId.trim() : '';
      const approvedBy = cleanLine(input.approvedBy, 40) || '성범님';
      if (threadId) {
        const thread = findThread(state, threadId);
        if (!thread) return send(res, 404, { ok: false, error: 'thread_not_found' });
        thread.approved = approve;
        thread.approvedAt = approve ? stamp : '';
        thread.approvedBy = approve ? approvedBy : '';
        thread.updatedAt = thread.updatedAt || stamp;
      } else {
        state.approved = approve;
        state.approvedAt = approve ? stamp : '';
        state.approvedBy = approve ? approvedBy : '';
      }
      state.updatedAt = stamp;
      try {
        await saveDebate(state);
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
      const view = buildView(state, who);
      return send(res, 200, {
        ok: true,
        action,
        threadId: threadId || undefined,
        approved: view.approved,
        approvedAt: view.approvedAt,
        approvedBy: view.approvedBy,
        approvedScope: view.approvedScope,
        approvedThreadId: view.approvedThreadId,
        thread: threadId ? view.threads.find((t) => t.id === threadId) || null : undefined,
        counts: view.counts,
        checkedAt: view.checkedAt,
      });
    }

    if (action === 'lock_thread' || action === 'unlock_thread') {
      const threadId = typeof input.threadId === 'string' ? input.threadId.trim() : '';
      const thread = findThread(state, threadId);
      if (!thread) return send(res, 404, { ok: false, error: 'thread_not_found' });
      thread.locked = action === 'lock_thread';
      state.updatedAt = stamp;
      try {
        await saveDebate(state);
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
      const view = buildView(state, who);
      return send(res, 200, {
        ok: true,
        action,
        threadId: thread.id,
        thread: view.threads.find((t) => t.id === thread.id) || null,
        counts: view.counts,
        checkedAt: view.checkedAt,
      });
    }

    if (action === 'delete_thread') {
      const threadId = typeof input.threadId === 'string' ? input.threadId.trim() : '';
      const thread = findThread(state, threadId);
      if (!thread) return send(res, 404, { ok: false, error: 'thread_not_found' });
      state.threads = state.threads.filter((t) => t.id !== thread.id);
      state.updatedAt = stamp;
      try {
        await saveDebate(state);
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
      const view = buildView(state, who);
      return send(res, 200, { ok: true, action, deletedThread: thread.id, counts: view.counts, checkedAt: view.checkedAt });
    }

    if (action === 'delete_message') {
      const id = typeof input.id === 'string' ? input.id.trim() : '';
      const found = findMessage(state, id);
      if (!found) return send(res, 404, { ok: false, error: 'message_not_found' });
      const removed = removeMessageFromThread(found.thread, found.message.id);
      state.updatedAt = stamp;
      try {
        await saveDebate(state);
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
      const view = buildView(state, who);
      return send(res, 200, {
        ok: true,
        action,
        deletedMessage: found.message.id,
        threadId: found.thread.id,
        removed,
        counts: view.counts,
        checkedAt: view.checkedAt,
      });
    }

    return send(res, 400, { ok: false, error: 'invalid_action' });
  }

  /* ===== DELETE — 관리자 전용 정리/삭제 ===== */
  if (method === 'DELETE') {
    if (who.role !== 'admin') {
      return send(res, 403, { ok: false, error: 'admin_only', message: '삭제는 관리자 토큰(PUSH_ADMIN_SECRET)이 필요합니다.' });
    }
    const threadId = typeof q.threadId === 'string' ? q.threadId.trim() : '';
    const messageId = typeof q.messageId === 'string' ? q.messageId.trim() : (typeof q.id === 'string' ? q.id.trim() : '');
    const reset = q.reset === '1' || q.reset === 'true' || q.all === '1' || (!threadId && !messageId);
    const stamp = nowIso();

    if (reset) {
      try {
        await clearDebate();
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
      return send(res, 200, {
        ok: true,
        reset: true,
        deletedKey: 'sb:debate:state',
        note: '다음 GET 요청에서 첫 스레드가 자동 생성됩니다.',
        checkedAt: stamp,
      });
    }

    if (messageId) {
      if (!ID_RE.test(messageId)) return send(res, 400, { ok: false, error: 'invalid_message_id' });
      const found = findMessage(state, messageId);
      if (!found) return send(res, 404, { ok: false, error: 'message_not_found' });
      if (threadId && found.thread.id !== threadId) return send(res, 404, { ok: false, error: 'message_not_in_thread' });
      const removed = removeMessageFromThread(found.thread, found.message.id);
      state.updatedAt = stamp;
      try {
        await saveDebate(state);
      } catch (e) {
        return send(res, 502, { ok: false, error: 'redis_request_failed' });
      }
      const view = buildView(state, who);
      return send(res, 200, {
        ok: true,
        deletedMessage: found.message.id,
        threadId: found.thread.id,
        removed,
        counts: view.counts,
        checkedAt: view.checkedAt,
      });
    }

    /* threadId 삭제 */
    if (!ID_RE.test(threadId)) return send(res, 400, { ok: false, error: 'invalid_thread_id' });
    const thread = findThread(state, threadId);
    if (!thread) return send(res, 404, { ok: false, error: 'thread_not_found' });
    state.threads = state.threads.filter((t) => t.id !== thread.id);
    state.updatedAt = stamp;
    try {
      await saveDebate(state);
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
    const view = buildView(state, who);
    return send(res, 200, {
      ok: true,
      deletedThread: thread.id,
      removedMessages: thread.messages.length,
      counts: view.counts,
      checkedAt: view.checkedAt,
    });
  }

  return methodNotAllowed(res, 'GET, POST, PATCH, DELETE');
};
