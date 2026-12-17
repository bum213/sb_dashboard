'use strict';
/** GET /api/public-key → 푸시 구독에 쓰는 VAPID 공개키(공개 정보) */
const { send, methodNotAllowed } = require('./_lib/http');

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res, 'GET');
  send(res, 200, { publicKey: process.env.VAPID_PUBLIC_KEY || '' });
};
