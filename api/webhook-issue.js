'use strict';
/**
 * POST /api/webhook-issue — 외부 AI(뮤즈 등)가 시장/기업 리스크 이슈를 감지하면
 * 즉시 대시보드 배너·이슈 탭에 반영하고 전체 웹 푸시까지 보내는 무검수 직행 웹훅입니다.
 *
 * 헤더: Authorization: Bearer <PUSH_ADMIN_SECRET>  또는  x-admin-secret: <PUSH_ADMIN_SECRET>
 * 본문(JSON):
 *   {
 *     "title": "이슈 제목(필수, 120자)",
 *     "lead": "1~2줄 요약(선택)", "body": "상세(선택)",
 *     "level": "high" | "watch" (기본 high),
 *     "date": "YYYY.MM.DD" (기본 오늘 KST),
 *     "src": "출처명(선택)",
 *     "link": "https://…" (http/https 만 허용, 그 밖의 스킴은 제거),
 *     "points": ["핵심 포인트", …] (최대 5개),
 *     "title_ja": "일본어 제목(선택, 200자)", "lead_ja": "일본어 요약(선택, 300자)",
 *     "body_ja": "일본어 상세(선택, 1000자)", "src_ja": "일본어 출처(선택, 120자)",
 *     "points_ja": ["日本語ポイント", …] (선택, 각 200자·최대 5개),
 *     "sendPush": true | false (기본 true — false 면 배너만 등록),
 *     "pushTitle": "푸시 제목(기본 '🚨 모두의 저축은행 이슈 알림')",
 *     "pushBody": "푸시 본문(기본 title)",
 *     "dryRun": true | false (기본 false — true 면 Redis 저장·실제 발송 없이 검증 응답만)
 *   }
 *
 * 동작(dryRun 이 아닐 때):
 *   1) Redis sb:banner:active 에 새 배너를 맨 앞에 추가(최대 10건, 같은 title+date 는 중복으로 보지 않고 앞으로 갱신).
 *   2) sendPush !== false 이면 전체 구독자에게 urgency 'high'·url '/?tab=issues' 로 즉시 발송하고
 *      클릭 집계용 발송 기록(saveNotification)을 남깁니다. 만료(404/410) 구독은 정리합니다.
 *   3) 응답: { ok: true, dryRun, banner, push: { sent, failed, removed, total, notificationId, recorded } }
 */
const crypto = require('crypto');
const webpush = require('web-push');
const {
  hasRedis,
  loadBanners,
  saveBanners,
  loadSubscriptions,
  removeSubscriptionField,
  subField,
  saveNotification,
} = require('./_lib/redis');
const { send, methodNotAllowed, body } = require('./_lib/http');

const MAX_BANNERS = 10;
const MAX_TITLE = 120;
const SITE_URL = 'https://sbdashboard-black.vercel.app';
const ISSUE_URL = '/?tab=issues';
const DEFAULT_PUSH_TITLE = '🚨 모두의 저축은행 이슈 알림';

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

function str(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** 한 줄 필드(제목 등) — 줄바꿈·탭은 공백으로 접습니다. */
function line(v, max) {
  return typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max) : '';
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

function newNotificationId() {
  return `n${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
}

/** 링크는 http:// · https:// 주소만 허용합니다(javascript: 등 다른 스킴은 제거). */
function cleanHttpLink(raw) {
  const v = str(raw, 500);
  if (!v || !/^https?:\/\//i.test(v)) return '';
  try {
    const u = new URL(v);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString();
  } catch (e) {
    return '';
  }
}

function normalizeLevel(raw) {
  const v = str(raw, 20).toLowerCase();
  // 대시보드 배너는 'high'(긴급) | 'notice'(주목) 두 가지로 그립니다. 'watch' 는 'notice' 로 매핑합니다.
  return v === 'watch' || v === 'notice' ? 'notice' : 'high';
}

function readFields(input) {
  const out = {
    date: str(input.date, 20) || todayKst(),
    level: normalizeLevel(input.level),
    title: line(input.title, MAX_TITLE),
    lead: str(input.lead, 300),
    body: str(input.body, 1000),
    src: str(input.src, 120),
    link: cleanHttpLink(input.link),
  };
  if (Array.isArray(input.points)) {
    out.points = input.points.map((p) => str(p, 200)).filter(Boolean).slice(0, 5);
  }
  // 선택 필드: 일본어 번역 — 요청에 들어 있을 때만 저장합니다(기존 한국어·_ja 값은 보존).
  if (typeof input.title_ja === 'string') out.title_ja = line(input.title_ja, 200);
  if (typeof input.lead_ja === 'string') out.lead_ja = str(input.lead_ja, 300);
  if (typeof input.body_ja === 'string') out.body_ja = str(input.body_ja, 1000);
  if (typeof input.src_ja === 'string') out.src_ja = str(input.src_ja, 120);
  if (Array.isArray(input.points_ja)) {
    out.points_ja = input.points_ja.map((p) => str(p, 200)).filter(Boolean).slice(0, 5);
  }
  return out;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return methodNotAllowed(res, 'POST');

  const expected = process.env.PUSH_ADMIN_SECRET || '';
  if (!expected) return send(res, 503, { ok: false, error: 'admin_secret_not_configured' });
  const given = tokenFrom(req);
  if (!given || !safeEqual(given, expected)) return send(res, 401, { ok: false, error: 'unauthorized' });

  const input = body(req);
  const fields = readFields(input);
  if (!fields.title) return send(res, 400, { ok: false, error: 'title_required' });

  const dryRun = input.dryRun === true || input.dryRun === 'true';
  const doPush = !(input.sendPush === false || input.sendPush === 'false');
  const now = new Date().toISOString();

  if (dryRun) {
    return send(res, 200, {
      ok: true,
      dryRun: true,
      banner: { id: null, ...fields, createdAt: now },
      push: {
        sent: 0,
        failed: 0,
        removed: 0,
        total: 0,
        notificationId: null,
        recorded: false,
        skipped: doPush ? 'dry_run' : 'sendPush_false',
      },
    });
  }

  if (!hasRedis()) return send(res, 503, { ok: false, error: 'redis_not_configured' });

  const publicKey = process.env.VAPID_PUBLIC_KEY || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY || '';
  if (doPush && (!publicKey || !privateKey)) return send(res, 503, { ok: false, error: 'vapid_not_configured' });

  let subs = [];
  if (doPush) {
    try {
      subs = await loadSubscriptions();
    } catch (e) {
      return send(res, 502, { ok: false, error: 'redis_request_failed' });
    }
  }

  // 1) 배너 저장 — 새 이슈를 맨 앞에 두고, 같은 title+date 가 이미 있으면 그 항목을 앞으로 갱신합니다.
  let current;
  try {
    current = await loadBanners();
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }
  const dup = current.find((b) => b && b.title === fields.title && b.date === fields.date) || null;
  const banner = dup
    ? { ...dup, ...fields, id: dup.id, createdAt: dup.createdAt || now, updatedAt: now }
    : { id: newBannerId(), ...fields, createdAt: now };
  const next = [banner, ...current.filter((b) => b !== dup)].slice(0, MAX_BANNERS);
  try {
    await saveBanners(next);
  } catch (e) {
    return send(res, 502, { ok: false, error: 'redis_request_failed' });
  }

  // 2) 전체 푸시(sendPush !== false)
  const push = { sent: 0, failed: 0, removed: 0, total: 0, notificationId: null, recorded: false };
  if (!doPush) {
    push.skipped = 'sendPush_false';
    return send(res, 200, { ok: true, dryRun: false, banner, push });
  }

  const pushTitle = line(input.pushTitle, MAX_TITLE) || DEFAULT_PUSH_TITLE;
  const pushBody = str(input.pushBody, 400) || fields.title;
  const tag = `sb-urgent-${banner.id}`.slice(0, 64);
  const notificationId = newNotificationId();

  // sw.js 는 payload.data 의 notificationId·tag 로 클릭을 집계합니다(/api/send 와 같은 형식).
  const payload = JSON.stringify({
    title: pushTitle,
    body: pushBody,
    url: ISSUE_URL,
    tag,
    notificationId,
    data: { notificationId, tag, url: ISSUE_URL },
  });

  let { sent, failed, removed } = push;

  if (subs.length) {
    try {
      webpush.setVapidDetails(process.env.VAPID_SUBJECT || SITE_URL, publicKey, privateKey);
    } catch (e) {
      return send(res, 500, { ok: false, error: 'vapid_invalid', banner });
    }

    const CHUNK = 20;
    for (let i = 0; i < subs.length; i += CHUNK) {
      const chunk = subs.slice(i, i + CHUNK);
      await Promise.all(
        chunk.map(async (sub) => {
          const field = subField(sub.endpoint);
          try {
            await webpush.sendNotification(
              { endpoint: sub.endpoint, keys: sub.keys },
              payload,
              {
                TTL: 60 * 60 * 12,
                urgency: 'high',
                vapidDetails: { subject: process.env.VAPID_SUBJECT || SITE_URL, publicKey, privateKey },
              }
            );
            sent += 1;
          } catch (err) {
            const status = err && (err.statusCode || err.status);
            if (status === 404 || status === 410) {
              try {
                await removeSubscriptionField(field);
                removed += 1;
              } catch (e) {
                failed += 1;
              }
            } else {
              failed += 1;
            }
          }
        })
      );
    }
  }

  const sentAt = new Date().toISOString();
  let recorded = true;
  try {
    await saveNotification({
      id: notificationId,
      title: pushTitle,
      body: pushBody,
      tag,
      url: ISSUE_URL,
      urgency: 'high',
      sent,
      failed,
      removed,
      total: subs.length,
      target: 'all',
      sentAt,
      dryRun: 'false',
    });
  } catch (e) {
    recorded = false; // 발송·배너 저장은 끝났으므로 기록 실패만 알립니다.
  }

  return send(res, 200, {
    ok: true,
    dryRun: false,
    banner,
    push: { sent, failed, removed, total: subs.length, notificationId, recorded },
  });
};
