'use strict';
/**
 * Upstash Redis(REST) 최소 클라이언트.
 * - Vercel KV / Upstash Marketplace 연동이 만드는 이름이 서로 달라서
 *   UPSTASH_* 와 KV_* 를 모두 폴백으로 읽습니다.
 * - Node 18+ 내장 fetch 만 사용합니다(@upstash/redis 의존성 없음).
 */
const crypto = require('crypto');

const SUBS_KEY = 'sb:push:subs';

/* ---------- 발송 기록·클릭 집계 키 ----------
 * sb:push:notifs            LIST   최근 notificationId (최신순, 최대 MAX_NOTIFS 개)
 * sb:push:notif:<id>        HASH   title·body·tag·url·sent·failed·removed·total·sentAt·dryRun
 * sb:push:clicks:<id>       STRING 총 클릭 수(INCR)
 * sb:push:uniq:<id>         SET    클릭한 기기 endpoint 의 SHA-256 해시 (중복 제외)
 * 보관 기간이 지나면 저절로 사라지도록 모든 키에 TTL 을 겁니다.
 */
const NOTIFS_KEY = 'sb:push:notifs';
const MAX_NOTIFS = 100;
const NOTIF_TTL_SEC = 90 * 24 * 60 * 60;
const NOTIFICATION_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

function notifKey(id) {
  return `sb:push:notif:${id}`;
}

function clicksKey(id) {
  return `sb:push:clicks:${id}`;
}

function uniqueKey(id) {
  return `sb:push:uniq:${id}`;
}

function config() {
  const url =
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_KV_REST_API_URL ||
    '';
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_KV_REST_API_TOKEN ||
    '';
  return {
    url: String(url).trim().replace(/\/+$/, ''),
    token: String(token).trim(),
  };
}

function hasRedis() {
  const { url, token } = config();
  return Boolean(url && token);
}

/** Redis 명령 실행: redis('HLEN', SUBS_KEY) → 결과값 */
async function redis(...command) {
  const { url, token } = config();
  if (!url || !token) {
    const err = new Error('redis_not_configured');
    err.code = 'redis_not_configured';
    throw err;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    cache: 'no-store',
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (e) {
    json = null;
  }
  if (!res.ok || (json && json.error)) {
    const err = new Error('redis_request_failed');
    err.code = 'redis_request_failed';
    err.status = res.status;
    throw err;
  }
  return json ? json.result : null;
}

/**
 * 여러 명령을 한 번에 보냅니다(Upstash REST 파이프라인).
 * 결과는 명령 순서대로의 값 배열입니다. 파이프라인이 지원되지 않으면 순차 실행으로 폴백합니다.
 */
async function redisPipeline(commands) {
  const { url, token } = config();
  if (!url || !token) {
    const err = new Error('redis_not_configured');
    err.code = 'redis_not_configured';
    throw err;
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
      cache: 'no-store',
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch (e) {
      json = null;
    }
    if (!res.ok || !Array.isArray(json)) throw new Error('pipeline_unsupported');
    const bad = json.find((item) => item && item.error);
    if (bad) {
      const err = new Error('redis_request_failed');
      err.code = 'redis_request_failed';
      err.status = res.status;
      throw err;
    }
    return json.map((item) => (item ? item.result : null));
  } catch (e) {
    if (e && e.code === 'redis_request_failed') throw e;
    // 폴백: 명령을 하나씩 실행
    const out = [];
    for (const command of commands) out.push(await redis(...command));
    return out;
  }
}

/** 구독 endpoint → 해시 필드(중복 방지·길이 제한 회피용 sha256) */
function subField(endpoint) {
  return crypto.createHash('sha256').update(String(endpoint)).digest('hex');
}

/** 저장된 구독 전체 (해시 값은 JSON 문자열) */
async function loadSubscriptions() {
  const flat = await redis('HGETALL', SUBS_KEY);
  if (!flat) return [];
  const out = [];
  if (Array.isArray(flat)) {
    for (let i = 0; i < flat.length; i += 2) {
      const value = flat[i + 1];
      if (!value) continue;
      try {
        out.push(JSON.parse(value));
      } catch (e) {
        /* 깨진 값은 건너뜁니다 */
      }
    }
  } else if (typeof flat === 'object') {
    Object.keys(flat).forEach((k) => {
      try {
        out.push(JSON.parse(flat[k]));
      } catch (e) {}
    });
  }
  return out.filter((s) => s && s.endpoint);
}

async function countSubscriptions() {
  const n = await redis('HLEN', SUBS_KEY);
  return typeof n === 'number' ? n : parseInt(n, 10) || 0;
}

const SUB_FIELD_RE = /^[0-9a-f]{64}$/;

async function saveSubscription(record) {
  const field = subField(record.endpoint);
  await redis('HSET', SUBS_KEY, field, JSON.stringify(record));
  return field;
}

/** 해시 필드(subField(endpoint))로 구독 1건 읽기 (없으면 null) */
async function getSubscriptionByField(field) {
  if (!SUB_FIELD_RE.test(String(field || ''))) return null;
  const raw = await redis('HGET', SUBS_KEY, field);
  if (!raw) return null;
  try {
    const rec = JSON.parse(raw);
    return rec && rec.endpoint ? rec : null;
  } catch (e) {
    return null;
  }
}

/** 구독 그룹 지정/해제 — group 은 'core' 또는 '' */
async function setSubscriptionGroup(field, group) {
  const rec = await getSubscriptionByField(field);
  if (!rec) return null;
  const next = group === 'core' ? 'core' : '';
  if ((rec.group || '') !== next) {
    rec.group = next;
    rec.groupUpdatedAt = new Date().toISOString();
    await saveSubscription(rec);
  }
  return rec;
}

async function removeSubscription(endpoint) {
  const field = subField(endpoint);
  const removed = await redis('HDEL', SUBS_KEY, field);
  return typeof removed === 'number' ? removed : parseInt(removed, 10) || 0;
}

async function removeSubscriptionField(field) {
  const removed = await redis('HDEL', SUBS_KEY, field);
  return typeof removed === 'number' ? removed : parseInt(removed, 10) || 0;
}

/** 발송 1건 기록 저장 (LIST 앞에 id 를 넣고 최대 MAX_NOTIFS 개만 유지) */
async function saveNotification(record) {
  const id = String(record.id || '');
  if (!NOTIFICATION_ID_RE.test(id)) throw new Error('invalid_notification_id');
  const flat = [];
  Object.keys(record).forEach((k) => {
    const v = record[k];
    if (v === undefined || v === null) return;
    flat.push(k, String(v));
  });
  await redisPipeline([
    ['HSET', notifKey(id), ...flat],
    ['EXPIRE', notifKey(id), NOTIF_TTL_SEC],
    ['LPUSH', NOTIFS_KEY, id],
    ['LTRIM', NOTIFS_KEY, 0, MAX_NOTIFS - 1],
    ['EXPIRE', NOTIFS_KEY, NOTIF_TTL_SEC],
  ]);
  return id;
}

/** 발송 기록 존재 여부 (없는 id 로 들어오는 클릭·쓰레기 데이터를 막습니다) */
async function notificationExists(id) {
  if (!NOTIFICATION_ID_RE.test(String(id || ''))) return false;
  const n = await redis('EXISTS', notifKey(id));
  return (typeof n === 'number' ? n : parseInt(n, 10) || 0) > 0;
}

/**
 * 클릭 1건 집계.
 * - clicks      : 총 클릭 수(같은 기기 반복 클릭 포함)
 * - uniqueClicks: endpoint SHA-256 해시 기준 중복 제외 확인 기기 수
 * endpoint 가 없으면(구독을 못 얻은 경우) 총 클릭 수만 셉니다.
 */
async function registerClick(id, endpointHash) {
  const now = new Date().toISOString();
  const commands = [['INCR', clicksKey(id)]];
  if (endpointHash) commands.push(['SADD', uniqueKey(id), endpointHash]);
  const uniqueIndex = commands.length;
  commands.push(['SCARD', uniqueKey(id)]);
  commands.push(['HSET', notifKey(id), 'lastClickAt', now]);
  commands.push(['EXPIRE', clicksKey(id), NOTIF_TTL_SEC]);
  commands.push(['EXPIRE', uniqueKey(id), NOTIF_TTL_SEC]);
  const results = await redisPipeline(commands);
  const clicks = results[0];
  const uniqueClicks = results[uniqueIndex];
  return {
    clicks: typeof clicks === 'number' ? clicks : parseInt(clicks, 10) || 0,
    uniqueClicks: typeof uniqueClicks === 'number' ? uniqueClicks : parseInt(uniqueClicks, 10) || 0,
  };
}

/** 최근 발송 id 목록 (최신순) */
async function listNotificationIds(limit) {
  const n = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const ids = await redis('LRANGE', NOTIFS_KEY, 0, n - 1);
  return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && x) : [];
}

/** id 목록의 발송 기록 + 클릭 집계를 한 번에 읽기 */
async function loadNotificationStats(ids) {
  if (!ids.length) return [];
  const commands = [];
  ids.forEach((id) => {
    commands.push(['HGETALL', notifKey(id)]);
    commands.push(['GET', clicksKey(id)]);
    commands.push(['SCARD', uniqueKey(id)]);
  });
  const results = await redisPipeline(commands);
  const out = [];
  for (let i = 0; i < ids.length; i += 1) {
    const flat = results[i * 3];
    const clicks = results[i * 3 + 1];
    const unique = results[i * 3 + 2];
    if (!flat) continue; // 기록 만료(TTL)
    const rec = {};
    if (Array.isArray(flat)) {
      for (let j = 0; j < flat.length; j += 2) rec[flat[j]] = flat[j + 1];
    } else if (typeof flat === 'object') {
      Object.assign(rec, flat);
    }
    if (!Object.keys(rec).length) continue;
    out.push({
      id: ids[i],
      title: rec.title || '',
      body: rec.body || '',
      tag: rec.tag || '',
      url: rec.url || '/',
      sentAt: rec.sentAt || '',
      sent: parseInt(rec.sent, 10) || 0,
      failed: parseInt(rec.failed, 10) || 0,
      removed: parseInt(rec.removed, 10) || 0,
      total: parseInt(rec.total, 10) || 0,
      clicks: typeof clicks === 'number' ? clicks : parseInt(clicks, 10) || 0,
      uniqueClicks: typeof unique === 'number' ? unique : parseInt(unique, 10) || 0,
      lastClickAt: rec.lastClickAt || '',
      dryRun: rec.dryRun === 'true',
      target: rec.target === 'core' ? 'core' : 'all',
    });
  }
  return out;
}

/** 발송 기록·클릭 집계 삭제 (테스트 데이터 정리·오발송 정정용) */
async function deleteNotification(id) {
  if (!NOTIFICATION_ID_RE.test(String(id || ''))) return 0;
  await redisPipeline([
    ['LREM', NOTIFS_KEY, 0, id],
    ['DEL', notifKey(id), clicksKey(id), uniqueKey(id)],
  ]);
  return 1;
}

/* ---------- 동적 긴급 배너 ----------
 * sb:banner:active  STRING  JSON 배열 [{ id, date, level, title, lead?, body?, src?, link?, createdAt }]
 * TTL 없음 — 관리자가 내릴 때(DELETE /api/banner)까지 유지합니다.
 */
const BANNER_KEY = 'sb:banner:active';

async function loadBanners() {
  const raw = await redis('GET', BANNER_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((b) => b && typeof b === 'object' && b.id && b.title);
  } catch (e) {
    return [];
  }
}

async function saveBanners(list) {
  if (!Array.isArray(list) || !list.length) {
    await redis('DEL', BANNER_KEY);
    return;
  }
  await redis('SET', BANNER_KEY, JSON.stringify(list));
}

/* ---------- 일별 중복 제거 방문자 ----------
 * sb:visits:<YYYY-MM-DD>        SET    전체 유니크 방문자 (익명 visitorId)
 * sb:visits:<YYYY-MM-DD>:pwa    SET    홈 화면 앱(PWA) 유니크 방문자
 * sb:visits:<YYYY-MM-DD>:web    SET    웹 링크 유니크 방문자
 * sb:visit_hits:<YYYY-MM-DD>    STRING 총 열람(중복 포함, INCR)
 * IP·UA·개인정보 원문은 저장하지 않으며, 모든 키에 90일 TTL 을 겁니다.
 */
const VISIT_TTL_SEC = 90 * 24 * 60 * 60;
const VISIT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VISITOR_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

function visitKeys(date) {
  return {
    all: `sb:visits:${date}`,
    pwa: `sb:visits:${date}:pwa`,
    web: `sb:visits:${date}:web`,
    hits: `sb:visit_hits:${date}`,
  };
}

function toInt(v) {
  return typeof v === 'number' ? v : parseInt(v, 10) || 0;
}

/** 방문 1건 기록: 전체·모드별 Set 에 중복 제거로 넣고 총 열람을 1 올립니다. */
async function registerVisit(date, visitorId, mode) {
  if (!VISIT_DATE_RE.test(String(date || ''))) throw new Error('invalid_date');
  if (!VISITOR_ID_RE.test(String(visitorId || ''))) throw new Error('invalid_visitor_id');
  const keys = visitKeys(date);
  const modeKey = mode === 'pwa' ? keys.pwa : keys.web;
  const results = await redisPipeline([
    ['SADD', keys.all, visitorId],
    ['SADD', modeKey, visitorId],
    ['INCR', keys.hits],
    ['EXPIRE', keys.all, VISIT_TTL_SEC],
    ['EXPIRE', keys.pwa, VISIT_TTL_SEC],
    ['EXPIRE', keys.web, VISIT_TTL_SEC],
    ['EXPIRE', keys.hits, VISIT_TTL_SEC],
    ['SCARD', keys.all],
  ]);
  return {
    added: toInt(results[0]),
    hits: toInt(results[2]),
    uniqueToday: toInt(results[7]),
  };
}

/** 여러 날짜의 방문자 집계를 한 번에 읽기 → [{ date, unique, pwa, web, hits }] */
async function loadVisitStats(dates) {
  if (!Array.isArray(dates) || !dates.length) return [];
  const commands = [];
  dates.forEach((date) => {
    const k = visitKeys(date);
    commands.push(['SCARD', k.all], ['SCARD', k.pwa], ['SCARD', k.web], ['GET', k.hits]);
  });
  const results = await redisPipeline(commands);
  return dates.map((date, i) => {
    const o = i * 4;
    return {
      date,
      unique: toInt(results[o]),
      pwa: toInt(results[o + 1]),
      web: toInt(results[o + 2]),
      hits: toInt(results[o + 3]),
    };
  });
}

/**
 * 검증용으로 넣은 방문 1건 정리(관리자 전용).
 * - visitorId 를 전체·PWA·웹 Set 에서 뺍니다.
 * - hitsToRemove > 0 이면 총 열람도 그만큼 되돌립니다(0 미만으로는 내리지 않음).
 */
async function deleteVisitVisitor(date, visitorId, hitsToRemove) {
  if (!VISIT_DATE_RE.test(String(date || ''))) throw new Error('invalid_date');
  if (!VISITOR_ID_RE.test(String(visitorId || ''))) throw new Error('invalid_visitor_id');
  const keys = visitKeys(date);
  const n = Math.max(0, Math.min(1000, parseInt(hitsToRemove, 10) || 0));
  const commands = [
    ['SREM', keys.all, visitorId],
    ['SREM', keys.pwa, visitorId],
    ['SREM', keys.web, visitorId],
  ];
  if (n > 0) commands.push(['DECRBY', keys.hits, n]);
  const hitsIndex = n > 0 ? 3 : -1;
  const cardIndex = commands.length;
  commands.push(['SCARD', keys.all], ['GET', keys.hits]);
  const results = await redisPipeline(commands);
  let hits = toInt(results[cardIndex + 1]);
  if (hits < 0) {
    await redisPipeline([['SET', keys.hits, 0, 'KEEPTTL']]);
    hits = 0;
  }
  return {
    removed: toInt(results[0]),
    hitsRemoved: hitsIndex >= 0 ? n : 0,
    uniqueRemaining: toInt(results[cardIndex]),
    hits,
  };
}

/**
 * 하루치 방문자 집계 키 4개를 한 번에 삭제(관리자 전용 reset).
 * - sb:visits:<date>, sb:visits:<date>:pwa, sb:visits:<date>:web, sb:visit_hits:<date>
 */
async function resetVisitStats(date) {
  if (!VISIT_DATE_RE.test(String(date || ''))) throw new Error('invalid_date');
  const keys = visitKeys(date);
  const deleted = await redis('DEL', keys.all, keys.pwa, keys.web, keys.hits);
  return { deleted: toInt(deleted), keys: [keys.all, keys.pwa, keys.web, keys.hits] };
}

/* ---------- 기능·내용 요청 ----------
 * sb:requests  STRING  JSON 배열 [{ id, author, content, status, reply, createdAt, updatedAt }]
 * TTL 없음 — 관리자가 정리(DELETE /api/requests)할 때까지 유지합니다.
 */
const REQUESTS_KEY = 'sb:requests';

async function loadRequests() {
  const raw = await redis('GET', REQUESTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r) => r && typeof r === 'object' && r.id && typeof r.content === 'string');
  } catch (e) {
    return [];
  }
}

async function saveRequests(list) {
  if (!Array.isArray(list) || !list.length) {
    await redis('DEL', REQUESTS_KEY);
    return;
  }
  await redis('SET', REQUESTS_KEY, JSON.stringify(list));
}

/* ---------- /debate 협업 채널 ----------
 * sb:debate:state  STRING  JSON { version, seededAt, createdAt, updatedAt, approved, approvedAt, approvedBy,
 *                                 threads: [{ id, title, authorRole, authorName, createdAt, updatedAt, locked,
 *                                             approved, approvedAt, approvedBy, messages: [...] }] }
 * 독립 키 — 기존 sb:push:* · sb:requests · sb:banner:* · sb:visits:* 키와 완전히 분리되어
 * 협업 채널의 읽기·쓰기가 대시보드 운영 데이터에 영향을 주지 않습니다.
 * TTL 없음 — 관리자가 정리(DELETE /api/debate)할 때까지 유지합니다.
 */
const DEBATE_KEY = 'sb:debate:state';

async function loadDebate() {
  const raw = await redis('GET', DEBATE_KEY);
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.threads)) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

async function saveDebate(state) {
  if (!state || typeof state !== 'object') throw new Error('invalid_debate_state');
  await redis('SET', DEBATE_KEY, JSON.stringify(state));
  return state;
}

async function clearDebate() {
  const deleted = await redis('DEL', DEBATE_KEY);
  return typeof deleted === 'number' ? deleted : parseInt(deleted, 10) || 0;
}

module.exports = {
  DEBATE_KEY,
  loadDebate,
  saveDebate,
  clearDebate,
  SUBS_KEY,
  NOTIFS_KEY,
  NOTIFICATION_ID_RE,
  BANNER_KEY,
  loadBanners,
  saveBanners,
  REQUESTS_KEY,
  loadRequests,
  saveRequests,
  hasRedis,
  redis,
  redisPipeline,
  subField,
  saveNotification,
  notificationExists,
  registerClick,
  listNotificationIds,
  loadNotificationStats,
  deleteNotification,
  loadSubscriptions,
  countSubscriptions,
  saveSubscription,
  getSubscriptionByField,
  setSubscriptionGroup,
  SUB_FIELD_RE,
  removeSubscription,
  removeSubscriptionField,
  VISIT_TTL_SEC,
  VISIT_DATE_RE,
  VISITOR_ID_RE,
  visitKeys,
  registerVisit,
  loadVisitStats,
  deleteVisitVisitor,
  resetVisitStats,
};
