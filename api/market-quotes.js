'use strict';
/**
 * GET /api/market-quotes?mode=baseline|live
 *
 * 「시장현황 → 주요 증시」 카드(코스피·코스닥·S&P 500·나스닥·다우존스·비트코인·원/달러 환율)의
 * 시세를 서버에서 모아 돌려줍니다. 브라우저에서 직접 부르면 CORS·차단 문제가 생기므로
 * 서버에서만 외부 공개 API를 부릅니다.
 *
 *  - mode=baseline(기본) : 국내 증시는 가장 최근 **장 마감** 종가, 해외 증시는 **금일 07:00 KST**,
 *                          비트코인은 **금일 09:00 KST 일봉**, 원/달러 환율은 **최근 고시** 환율 기준
 *  - mode=live           : 호출 시각의 실시간(지연) 시세
 *
 * 출처: 네이버 금융 공개 엔드포인트(지수·환율), 업비트 공개 API(비트코인).
 * 한 곳이 실패하면 다른 공개 소스(Yahoo Finance 등)로 한 번 더 시도하고,
 * 그래도 안 되면 그 카드만 ok:false 로 남겨 브라우저가 이전 값을 그대로 두게 합니다.
 */
const { send, methodNotAllowed } = require('./_lib/http');

const KST_MS = 9 * 3600 * 1000;
const DAY = 86400000;
const UA = 'Mozilla/5.0 (compatible; sb-dashboard/1.0; +https://sbdashboard-black.vercel.app)';

/* ---------------------------------------------------------------- 시간 도우미 */
const pad2 = (n) => String(n).padStart(2, '0');

function kstParts(ms) {
  const d = new Date(ms + KST_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
}
function kstYmd(ms) {
  const p = kstParts(ms);
  return `${p.y}${pad2(p.m)}${pad2(p.d)}`;
}
/** 오늘(KST) h:mi 의 epoch */
function kstAt(ms, h, mi) {
  const p = kstParts(ms);
  return Date.UTC(p.y, p.m - 1, p.d, h, mi) - KST_MS;
}
function fmtKst(ms) {
  if (!isFinite(ms)) return '';
  const p = kstParts(ms);
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)} ${pad2(p.h)}:${pad2(p.mi)} KST`;
}
/** "20261217" + 분 → epoch (KST 기준) */
function ymdEpoch(ymd8, minutes) {
  const y = +ymd8.slice(0, 4), m = +ymd8.slice(4, 6), d = +ymd8.slice(6, 8);
  return Date.UTC(y, m - 1, d, 0, 0) - KST_MS + (minutes || 0) * 60000;
}
/** "20261217160000" + 거래소 UTC 오프셋(분) → epoch */
function compactEpoch(s, offsetMin) {
  const t = String(s || '');
  if (t.length < 12) return NaN;
  const y = +t.slice(0, 4), mo = +t.slice(4, 6), d = +t.slice(6, 8), h = +t.slice(8, 10), mi = +t.slice(10, 12);
  return Date.UTC(y, mo - 1, d, h, mi) - (offsetMin || 0) * 60000;
}
/** "2026-12-17T17:04:54-05:00" → UTC 오프셋(분, 예: -300) */
function offsetMinutes(iso) {
  const m = /([+-])(\d{2}):?(\d{2})$/.exec(String(iso || ''));
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/* ------------------------------------------------------------------ 숫자 도우미 */
function num(x) {
  if (typeof x === 'number') return x;
  const n = Number(String(x == null ? '' : x).replace(/[,\s]/g, ''));
  return isFinite(n) ? n : NaN;
}
function fmtNum(v, dp) {
  const n = Number(v);
  if (!isFinite(n)) return '–';
  const s = Math.abs(n).toFixed(dp == null ? 2 : dp);
  const parts = s.split('.');
  const g = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (n < 0 ? '-' : '') + g + (parts[1] ? '.' + parts[1] : '');
}

/* ---------------------------------------------------------------------- HTTP */
async function httpText(url, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || 8000);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' }
    });
    if (!r.ok) throw new Error('http_' + r.status);
    return await r.text();
  } finally {
    clearTimeout(timer);
  }
}
async function httpJson(url, ms) {
  return JSON.parse(await httpText(url, ms));
}

/* ---------------------------------------------------------------------- 카드 */
function card(o) {
  const dp = o.dp == null ? 2 : o.dp;
  const change = Number(o.change);
  const pct = Number(o.pct);
  return {
    ok: true,
    dir: change > 0.0000001 ? 'up' : (change < -0.0000001 ? 'dn' : 'flat'),
    value: fmtNum(o.value, dp),
    change: fmtNum(Math.abs(change), dp),
    changePct: fmtNum(Math.abs(pct), 2),
    asOf: fmtKst(o.asOf),
    dataAt: fmtKst(o.dataAt == null ? o.asOf : o.dataAt),
    state: o.state || '',
    unit: o.unit || '',
    usd: o.usd || null,
    source: o.source || ''
  };
}
/* ------------------------------------------------------------------ 국내 증시 */
/** 네이버 일별 시세(장 마감 종가) — 마감 시각이 cutoff 이전인 마지막 거래일 */
async function krFromNaverDaily(sym, cutoff) {
  const end = kstYmd(Date.now());
  const start = kstYmd(Date.now() - 24 * DAY);
  const txt = await httpText(
    `https://api.finance.naver.com/siseJson.naver?symbol=${sym}&requestType=1` +
    `&startTime=${start}&endTime=${end}&timeframe=day`
  );
  const rows = [];
  const re = /\[\s*"(\d{8})"\s*,\s*-?[\d.]+\s*,\s*-?[\d.]+\s*,\s*-?[\d.]+\s*,\s*(-?[\d.]+)/g;
  let m;
  while ((m = re.exec(txt)) !== null) {
    const close = Number(m[2]);
    if (close > 0) rows.push({ ymd: m[1], close, at: ymdEpoch(m[1], 15 * 60 + 30) });
  }
  const done = rows.filter((r) => r.at <= cutoff).sort((a, b) => a.at - b.at);
  if (done.length < 2) throw new Error('kr_daily_short');
  const last = done[done.length - 1];
  const prev = done[done.length - 2];
  const change = last.close - prev.close;
  return card({
    value: last.close,
    change,
    pct: (change / prev.close) * 100,
    asOf: last.at,
    state: '장 마감',
    source: 'naver'
  });
}

/** 네이버 현재 지수(실시간) */
async function krLive(sym, now) {
  const b = await httpJson(`https://m.stock.naver.com/api/index/${sym}/basic`);
  const value = num(b.closePriceRaw != null ? b.closePriceRaw : b.closePrice);
  const change = num(b.compareToPreviousClosePriceRaw != null ? b.compareToPreviousClosePriceRaw : b.compareToPreviousClosePrice);
  const pct = num(b.fluctuationsRatioRaw != null ? b.fluctuationsRatioRaw : b.fluctuationsRatio);
  if (!(value > 0)) throw new Error('kr_live_empty');
  const traded = Date.parse(b.localTradedAt);
  const open = /OPEN/i.test(String(b.marketStatus || ''));
  return card({
    value,
    change,
    pct,
    asOf: now,
    dataAt: isFinite(traded) ? traded : now,
    state: open ? '실시간' : '장 마감',
    source: 'naver'
  });
}

/* ------------------------------------------------------------------ 해외 증시 */
/**
 * 네이버 일별 종가 이력 — 최신 세션이 앞에 옵니다.
 * localTradedAt 은 거래소 현지시각(+오프셋)이므로 그 날짜의 16:00 을 세션 마감으로 계산합니다.
 */
async function usDailySessions(code) {
  const list = await httpJson(`https://api.stock.naver.com/index/${code}/price?pageSize=14&page=1`);
  const rows = (Array.isArray(list) ? list : [])
    .map((it) => {
      const iso = String(it.localTradedAt || '');
      const date = iso.slice(0, 10);
      const zone = iso.length >= 25 ? iso.slice(19) : '';
      const end = date && zone ? Date.parse(`${date}T16:00:00${zone}`) : NaN;
      return {
        end,
        close: num(it.closePriceRaw != null ? it.closePriceRaw : it.closePrice),
        change: num(it.compareToPreviousClosePriceRaw != null ? it.compareToPreviousClosePriceRaw : it.compareToPreviousClosePrice),
        pct: num(it.fluctuationsRatioRaw != null ? it.fluctuationsRatioRaw : it.fluctuationsRatio)
      };
    })
    .filter((r) => r.close > 0 && isFinite(r.end));
  if (!rows.length) throw new Error('us_daily_empty');
  return rows;
}

/** 실시간(지연) 지수 — 장중이면 현재 지수, 마감 뒤에는 그날 종가 */
async function usBasic(code) {
  const b = await httpJson(`https://api.stock.naver.com/index/${code}/basic`);
  const value = num(b.closePriceRaw != null ? b.closePriceRaw : b.closePrice);
  const change = num(b.compareToPreviousClosePriceRaw != null ? b.compareToPreviousClosePriceRaw : b.compareToPreviousClosePrice);
  const pct = num(b.fluctuationsRatioRaw != null ? b.fluctuationsRatioRaw : b.fluctuationsRatio);
  if (!(value > 0)) throw new Error('us_empty');
  const tradedAt = Date.parse(b.localTradedAt);
  return {
    value,
    change,
    pct,
    tradedAt,
    status: String(b.marketStatus || '')
  };
}

/** 기준 모드: 기준 시각(기본 07:00 KST) 전에 마감된 마지막 세션의 종가 */
async function usBaseline(code, cutoff) {
  const rows = (await usDailySessions(code)).filter((r) => r.end <= cutoff).sort((a, b) => a.end - b.end);
  if (rows.length < 2) throw new Error('us_no_closed_session');
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  const change = isFinite(last.change) ? last.change : last.close - prev.close;
  const pct = isFinite(last.pct) ? last.pct : (change / prev.close) * 100;
  return card({
    value: last.close,
    change,
    pct,
    asOf: cutoff,
    dataAt: last.end,
    state: '기준',
    source: 'naver'
  });
}

/** 실시간 모드: 조회 시각의 지수 */
async function usLive(code, now) {
  let b;
  try {
    b = await usBasic(code);
  } catch (e) {
    const rows = (await usDailySessions(code)).sort((a, b2) => a.end - b2.end);
    const last = rows[rows.length - 1];
    const prev = rows[rows.length - 2];
    const change = isFinite(last.change) ? last.change : last.close - prev.close;
    return card({
      value: last.close,
      change,
      pct: isFinite(last.pct) ? last.pct : (change / prev.close) * 100,
      asOf: now,
      dataAt: last.end,
      state: '장 마감',
      source: 'naver'
    });
  }
  const open = /OPEN/i.test(b.status);
  return card({
    value: b.value,
    change: b.change,
    pct: b.pct,
    asOf: now,
    dataAt: isFinite(b.tradedAt) ? b.tradedAt : now,
    state: open ? '실시간' : '장 마감',
    source: 'naver'
  });
}

/** 마지막 폴백: Yahoo Finance 일봉(장 마감) — 세션 시작 + 6.5시간을 마감으로 봅니다 */
async function yahooLast(sym, cutoff, now, live) {
  const j = await httpJson(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1mo&interval=1d`
  );
  const r = (j.chart && j.chart.result && j.chart.result[0]) || null;
  if (!r) throw new Error('yahoo_empty');
  const ts = r.timestamp || [];
  const closes = ((r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || []);
  const rows = ts
    .map((t, i) => ({ at: t * 1000 + 6.5 * 3600 * 1000, close: Number(closes[i]) }))
    .filter((x) => x.close > 0 && isFinite(x.at));
  const meta = r.meta || {};
  if (live) {
    const price = num(meta.regularMarketPrice);
    const done = rows.filter((x) => x.at <= now);
    const prev = done.length ? done[done.length - 1].close : NaN;
    if (!(price > 0)) throw new Error('yahoo_live_empty');
    const change = isFinite(prev) ? price - prev : 0;
    return card({
      value: price,
      change,
      pct: isFinite(prev) && prev ? (change / prev) * 100 : 0,
      asOf: now,
      dataAt: meta.regularMarketTime ? meta.regularMarketTime * 1000 : now,
      state: '실시간',
      source: 'yahoo'
    });
  }
  const done = rows.filter((x) => x.at <= cutoff).sort((a, b) => a.at - b.at);
  if (done.length < 2) throw new Error('yahoo_short');
  const last = done[done.length - 1];
  const prev = done[done.length - 2];
  const change = last.close - prev.close;
  return card({
    value: last.close,
    change,
    pct: (change / prev.close) * 100,
    asOf: cutoff,
    dataAt: last.at,
    state: '장 마감',
    source: 'yahoo'
  });
}

/* ------------------------------------------------------------------ 비트코인 */
async function btcBaseline(cutoff) {
  const arr = await httpJson('https://api.upbit.com/v1/candles/days?market=KRW-BTC&count=7');
  const candles = (arr || [])
    .map((c) => {
      const start = Date.parse(String(c.candle_date_time_utc) + 'Z');
      return {
        start,
        end: start + DAY,
        close: num(c.trade_price),
        change: num(c.change_price),
        rate: num(c.change_rate)
      };
    })
    .filter((c) => isFinite(c.start) && c.close > 0)
    .sort((a, b) => a.start - b.start);
  const done = candles.filter((c) => c.end <= cutoff);
  if (!done.length) throw new Error('btc_no_candle');
  const c = done[done.length - 1];
  return card({
    value: c.close,
    change: c.change,
    pct: c.rate * 100,
    asOf: c.end,
    dp: 0,
    unit: '원',
    state: '일봉',
    source: 'upbit'
  });
}

async function btcLive(now) {
  const t = (await httpJson('https://api.upbit.com/v1/ticker?markets=KRW-BTC'))[0];
  const value = num(t && t.trade_price);
  if (!(value > 0)) throw new Error('btc_empty');
  const change = num(t.signed_change_price != null ? t.signed_change_price : t.change_price);
  const rate = num(t.signed_change_rate != null ? t.signed_change_rate : t.change_rate);
  return card({
    value,
    change,
    pct: rate * 100,
    asOf: now,
    dataAt: t.trade_timestamp ? Number(t.trade_timestamp) : now,
    dp: 0,
    unit: '원',
    state: '실시간',
    source: 'upbit'
  });
}

/** 비트코인 달러 병기 — 업비트 USDT 마켓(근사값). 실패하면 표시하지 않습니다. */
async function btcUsd() {
  try {
    const t = (await httpJson('https://api.upbit.com/v1/ticker?markets=USDT-BTC', 5000))[0];
    const v = num(t && t.trade_price);
    return v > 0 ? fmtNum(v, 0) : null;
  } catch (e) {
    return null;
  }
}

/* ---------------------------------------------------------------- 원/달러 환율 */
/**
 * 네이버 금융 환율(하나은행 고시회차) — FX_USDKRW 의 가장 최근 고시 환율.
 *  - closePrice(1,333.90) · fluctuations(-4.60) · fluctuationsRatio(-0.34) · localTradedAt
 *  - 원/달러 환율은 사실상 24시간 거래되므로 baseline 도 「최근 고시」 값(고시 시각 = asOf)을 그대로 보여 줍니다.
 */
async function usdkrwNaver(now, live) {
  const j = await httpJson('https://api.stock.naver.com/marketindex/exchange/FX_USDKRW');
  const ex = j && j.exchangeInfo;
  if (!ex) throw new Error('fx_empty');
  const value = num(ex.closePrice);
  if (!(value > 0)) throw new Error('fx_empty');
  const change = num(ex.fluctuations);
  const pct = num(ex.fluctuationsRatio);
  const traded = Date.parse(ex.localTradedAt);
  const open = /OPEN/i.test(String(ex.marketStatus || ''));
  return card({
    value,
    change: isFinite(change) ? change : 0,
    pct: isFinite(pct) ? pct : 0,
    asOf: live ? now : (isFinite(traded) ? traded : now),
    dataAt: isFinite(traded) ? traded : now,
    state: live && open ? '실시간' : '최근 고시',
    unit: '원',
    source: 'naver'
  });
}

/** 마지막 폴백: Yahoo Finance KRW=X — regularMarketPrice(실시간)와 직전 종가(chartPreviousClose) */
async function usdkrwYahoo(now, live) {
  const j = await httpJson('https://query1.finance.yahoo.com/v8/finance/chart/KRW=X?range=1d&interval=1d');
  const r = (j.chart && j.chart.result && j.chart.result[0]) || null;
  if (!r) throw new Error('yahoo_fx_empty');
  const meta = r.meta || {};
  const value = num(meta.regularMarketPrice);
  if (!(value > 0)) throw new Error('yahoo_fx_empty');
  const prev = num(meta.chartPreviousClose);
  const change = isFinite(prev) && prev > 0 ? value - prev : 0;
  const traded = meta.regularMarketTime ? meta.regularMarketTime * 1000 : now;
  return card({
    value,
    change,
    pct: isFinite(prev) && prev > 0 ? (change / prev) * 100 : 0,
    asOf: live ? now : traded,
    dataAt: traded,
    state: live ? '실시간' : '최근 고시',
    unit: '원',
    source: 'yahoo'
  });
}

/* ---------------------------------------------------------------- 모드별 조립 */
async function build(mode) {
  const now = Date.now();
  const live = mode === 'live';
  const cutoffKr = Math.min(now, kstAt(now, 15, 30));
  const cutoffUs = Math.min(now, kstAt(now, 7, 0));
  const cutoffBtc = Math.min(now, kstAt(now, 9, 0));

  const errors = [];

  async function one(where, primary, fallback) {
    try {
      return await primary();
    } catch (e) {
      errors.push(where + ': ' + String((e && e.message) || e));
      if (!fallback) return { ok: false, error: String((e && e.message) || e) };
      try {
        return await fallback();
      } catch (e2) {
        errors.push(where + '(fallback): ' + String((e2 && e2.message) || e2));
        return { ok: false, error: String((e && e.message) || e) };
      }
    }
  }

  const [kospi, kosdaq, sp500, nasdaq, dow, btc, usd, usdkrw] = await Promise.all([
    live
      ? one('kospi', () => krLive('KOSPI', now), () => yahooLast('^KS11', cutoffKr, now, true))
      : one('kospi', () => krFromNaverDaily('KOSPI', cutoffKr),
          () => yahooLast('^KS11', cutoffKr, now, false).catch(() => krLive('KOSPI', now))),
    live
      ? one('kosdaq', () => krLive('KOSDAQ', now), () => yahooLast('^KQ11', cutoffKr, now, true))
      : one('kosdaq', () => krFromNaverDaily('KOSDAQ', cutoffKr),
          () => yahooLast('^KQ11', cutoffKr, now, false).catch(() => krLive('KOSDAQ', now))),
    live
      ? one('sp500', () => usLive('.INX', now), () => yahooLast('^GSPC', cutoffUs, now, true))
      : one('sp500', () => usBaseline('.INX', cutoffUs), () => yahooLast('^GSPC', cutoffUs, now, false)),
    live
      ? one('nasdaq', () => usLive('.IXIC', now), () => yahooLast('^IXIC', cutoffUs, now, true))
      : one('nasdaq', () => usBaseline('.IXIC', cutoffUs), () => yahooLast('^IXIC', cutoffUs, now, false)),
    live
      ? one('dow', () => usLive('.DJI', now), () => yahooLast('^DJI', cutoffUs, now, true))
      : one('dow', () => usBaseline('.DJI', cutoffUs), () => yahooLast('^DJI', cutoffUs, now, false)),
    live
      ? one('btc', () => btcLive(now), () => btcBaseline(cutoffBtc))
      : one('btc', () => btcBaseline(cutoffBtc), () => btcLive(now)),
    btcUsd(),
    one('usdkrw', () => usdkrwNaver(now, live), () => usdkrwYahoo(now, live))
  ]);

  if (btc && btc.ok && usd) btc.usd = usd;

  const cards = { kospi, kosdaq, sp500, nasdaq, dow, btc, usdkrw };
  const anyOk = Object.keys(cards).some((k) => cards[k] && cards[k].ok);
  return {
    ok: anyOk,
    mode,
    generatedAt: new Date(now).toISOString(),
    generatedLabel: fmtKst(now),
    cards,
    errors
  };
}

/* 대표 함수 — 실시간은 15초, 기준값은 90초 캐시 */
const CACHE = new Map();
const TTL = { baseline: 90000, live: 15000 };

async function getQuotes(mode) {
  const hit = CACHE.get(mode);
  const now = Date.now();
  if (hit && now - hit.at < (TTL[mode] || 30000)) return hit.body;
  const body = await build(mode);
  if (body.ok) CACHE.set(mode, { at: now, body });
  return body;
}

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res, 'GET');
  let mode = 'baseline';
  try {
    const u = new URL(req.url || '/api/market-quotes', 'http://localhost');
    if (u.searchParams.get('mode') === 'live') mode = 'live';
  } catch (e) { /* 기본값 유지 */ }
  try {
    const body = await getQuotes(mode);
    send(res, 200, body);
  } catch (e) {
    send(res, 502, { ok: false, mode, error: String((e && e.message) || e) });
  }
};

module.exports.__test = { build, getQuotes, fmtNum, fmtKst, kstAt, ymdEpoch, compactEpoch, offsetMinutes, krFromNaverDaily, usBaseline, btcBaseline, usdkrwNaver, usdkrwYahoo };
