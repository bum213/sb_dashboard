'use strict';
/**
 * GET /api/push-status
 * 환경변수 설정 여부와 Redis 연결 상태만 알려 줍니다.
 * 비밀값(VAPID 개인키·관리자 시크릿·Redis 토큰)은 절대 응답에 넣지 않습니다.
 */
const { hasRedis, countSubscriptions, redis } = require('./_lib/redis');
const { send, methodNotAllowed } = require('./_lib/http');

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res, 'GET');

  const vapidPublic = Boolean(process.env.VAPID_PUBLIC_KEY);
  const vapidPrivate = Boolean(process.env.VAPID_PRIVATE_KEY);
  const adminSecret = Boolean(process.env.PUSH_ADMIN_SECRET);
  const redisConfigured = hasRedis();

  let redisConnected = false;
  let subscriberCount = null;
  if (redisConfigured) {
    try {
      await redis('PING');
      redisConnected = true;
      subscriberCount = await countSubscriptions();
    } catch (e) {
      redisConnected = false;
    }
  }

  send(res, 200, {
    ok: true,
    redis: redisConfigured,
    redisConfigured,
    redisConnected,
    subscriberCount,
    vapid: vapidPublic && vapidPrivate,
    vapidPublicKey: vapidPublic,
    vapidPrivateKey: vapidPrivate,
    adminSecret,
    vapidSubject: process.env.VAPID_SUBJECT || 'https://sbdashboard-black.vercel.app',
    webPushDependency: true,
    checkedAt: new Date().toISOString(),
  });
};
