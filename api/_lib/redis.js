'use strict';
/**
 * Upstash Redis(REST) 최소 클라이언트.
 * - Vercel KV / Upstash Marketplace 연동이 만드는 이름이 서로 달라서
 *   UPSTASH_* 와 KV_* 를 모두 폴백으로 읽습니다.
 * - Node 18+ 내장 fetch 만 사용합니다(@upstash/redis 의존성 없음).
 */
const crypto = require('crypto');

const SUBS_KEY = 'sb:push:subs';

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

async function saveSubscription(record) {
  const field = subField(record.endpoint);
  await redis('HSET', SUBS_KEY, field, JSON.stringify(record));
  return field;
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

module.exports = {
  SUBS_KEY,
  hasRedis,
  redis,
  subField,
  loadSubscriptions,
  countSubscriptions,
  saveSubscription,
  removeSubscription,
  removeSubscriptionField,
};
