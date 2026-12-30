'use strict';
/**
 * GET /api/market-quotes?mode=baseline|live
 *
 * 「시장현황 → 주요 시장」 카드(코스피·코스닥·S&P 500·나스닥·다우존스·비트코인·원/달러 환율·원/100엔 환율)의
 * 시세를 서버에서 모아 돌려줍니다. 브라우저에서 직접 부르면 CORS·차단 문제가 생기므로
 * 서버에서만 외부 공개 API를 부릅니다.
 *
 *  - mode=baseline(기본) : 국내 증시는 가장 최근 **장 마감** 종가, 해외 증시는 **금일 07:00 KST**,
 *                          비트코인은 **금일 09:00 KST 일봉**, 원/달러·원/100엔 환율은 **최근 고시** 환율 기준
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

/* ---------------------------------------------------------------- 원/100엔 환율 (v115) */
/**
 * 네이버 금융 환율(하나은행 고시회차) — FX_JPYKRW 의 가장 최근 고시 환율(100엔당 원화).
 *  - closePrice(820.89) 는 100엔 기준 원화 값이라 단위 변환이 필요 없습니다.
 */
async function jpykrwNaver(now, live) {
  const j = await httpJson('https://api.stock.naver.com/marketindex/exchange/FX_JPYKRW');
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

/** 마지막 폴백: Yahoo Finance JPYKRW=X — 1엔당 원화(8.187)라 100엔 기준으로 ×100 해서 맞춥니다 */
async function jpykrwYahoo(now, live) {
  const j = await httpJson('https://query1.finance.yahoo.com/v8/finance/chart/JPYKRW=X?range=1d&interval=1d');
  const r = (j.chart && j.chart.result && j.chart.result[0]) || null;
  if (!r) throw new Error('yahoo_fx_empty');
  const meta = r.meta || {};
  const raw = num(meta.regularMarketPrice);
  const value = raw * 100;
  if (!(value > 0)) throw new Error('yahoo_fx_empty');
  const prevRaw = num(meta.chartPreviousClose);
  const prev = prevRaw * 100;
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

  const [kospi, kosdaq, sp500, nasdaq, dow, btc, usd, usdkrw, jpykrw] = await Promise.all([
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
    one('usdkrw', () => usdkrwNaver(now, live), () => usdkrwYahoo(now, live)),
    one('jpykrw', () => jpykrwNaver(now, live), () => jpykrwYahoo(now, live))
  ]);

  if (btc && btc.ok && usd) btc.usd = usd;

  const cards = { kospi, kosdaq, sp500, nasdaq, dow, btc, usdkrw, jpykrw };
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

/* ================================================================
   일별 시계열(추이 차트) — GET /api/market-quotes?history=1&symbol=kospi&range=1m|3m|1y
   · 국내 지수(KOSPI·KOSDAQ): 네이버 금융 일별 시세(siseJson.naver) → Yahoo Finance 폴백
   · 해외 지수(S&P 500·나스닥·다우): 네이버 금융 해외지수 일별(api.stock.naver.com, 60건씩) → Yahoo 폴백
   · 비트코인: 업비트 일봉(KRW-BTC, 200개씩 이어 붙이기) → Yahoo BTC-KRW 폴백
   · 원/달러 환율: 네이버 금융 환율 일별(front-api marketIndex) → Yahoo KRW=X 폴백
   · 원/100엔 환율: 네이버 금융 환율 일별(FX_JPYKRW, 100엔당 원화) → Yahoo JPYKRW=X(1엔당 ×100) 폴백
   · 종료된 거래일만 포함하고 오름차순 [['YYYY-MM-DD', 종가], ...] 로 돌려줍니다.
   ================================================================ */
const HISTORY_SYMBOLS = {
  kospi:  { name: '코스피',       kind: 'kr',  code: 'KOSPI',   yahoo: '^KS11',  dp: 2, unit: '' },
  kosdaq: { name: '코스닥',       kind: 'kr',  code: 'KOSDAQ',  yahoo: '^KQ11',  dp: 2, unit: '' },
  sp500:  { name: 'S&P 500',      kind: 'us',  code: '.INX',    yahoo: '^GSPC',  dp: 2, unit: '' },
  nasdaq: { name: '나스닥 종합',  kind: 'us',  code: '.IXIC',   yahoo: '^IXIC',  dp: 2, unit: '' },
  dow:    { name: '다우존스',     kind: 'us',  code: '.DJI',    yahoo: '^DJI',   dp: 2, unit: '' },
  btc:    { name: '비트코인',     kind: 'btc', market: 'KRW-BTC', yahoo: 'BTC-KRW', dp: 0, unit: '원' },
  usdkrw: { name: '원/달러 환율', kind: 'fx',  code: 'FX_USDKRW', yahoo: 'KRW=X',  dp: 2, unit: '원' },
  jpykrw: { name: '원/100엔 환율', kind: 'fx', code: 'FX_JPYKRW', yahoo: 'JPYKRW=X', dp: 2, unit: '원', yahooMul: 100 }
};
const HISTORY_ALIASES = {
  's&p500': 'sp500', 's&p 500': 'sp500', 'snp500': 'sp500', 'us500': 'sp500',
  'usd/krw': 'usdkrw', 'usdkrw': 'usdkrw', 'usd-krw': 'usdkrw', 'fx': 'usdkrw',
  'jpy/krw': 'jpykrw', 'jpykrw': 'jpykrw', 'jpy-krw': 'jpykrw', 'jpy': 'jpykrw', '100yen': 'jpykrw',
  'btc/krw': 'btc', 'btckrw': 'btc', 'bitcoin': 'btc',
  's&p': 'sp500', 'dji': 'dow', 'dowjones': 'dow', 'ixic': 'nasdaq'
};
const HISTORY_RANGES = {
  '1m': { days: 31,  yahoo: '1mo', pages: 1 },
  '3m': { days: 92,  yahoo: '3mo', pages: 2 },
  '1y': { days: 366, yahoo: '1y',  pages: 5 }
};
const HISTORY_TTL = 15 * 60 * 1000;   /* v82: 5분 → 15분(일별 종가는 하루 몇 번만 바뀜) */
const HISTORY_CACHE = new Map();

/** KST 기준 오늘 'YYYY-MM-DD' */
function kstIsoToday(now) {
  const p = kstParts(now);
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
}
/** 기간 시작일 'YYYY-MM-DD' — 1개월/3개월/1년 전 같은 날(달력 기준) */
function historyStartYmd(range, now) {
  const p = kstParts(now);
  let y = p.y, m = p.m;
  if (range === '1m') m -= 1;
  else if (range === '3m') m -= 3;
  else y -= 1;
  while (m <= 0) { m += 12; y -= 1; }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const d = Math.min(p.d, lastDay);
  return `${y}-${pad2(m)}-${pad2(d)}`;
}
function roundN(v, dp) {
  const n = Number(v);
  if (!isFinite(n)) return NaN;
  return Number(n.toFixed(dp == null ? 2 : dp));
}
/** { 'YYYY-MM-DD': 종가 } → 기간 안의 오름차순 [[날짜, 종가], ...] */
function pointsFromMap(out, startYmd, endYmd, dp) {
  return Object.keys(out || {})
    .filter((d) => d >= startYmd && d <= endYmd && out[d] > 0)
    .sort()
    .map((d) => [d, roundN(out[d], dp)]);
}
function summarizePoints(pts, dp) {
  const n = pts.length;
  const first = pts[0], last = pts[n - 1];
  let hi = pts[0], lo = pts[0];
  for (let i = 1; i < n; i++) {
    if (pts[i][1] > hi[1]) hi = pts[i];
    if (pts[i][1] < lo[1]) lo = pts[i];
  }
  const ch = last[1] - first[1];
  const pct = first[1] ? (ch / first[1]) * 100 : 0;
  return {
    count: n,
    start: { d: first[0], c: first[1] },
    end: { d: last[0], c: last[1] },
    high: { d: hi[0], c: hi[1] },
    low: { d: lo[0], c: lo[1] },
    change: roundN(ch, dp),
    changePct: roundN(pct, 2)
  };
}

/* ---- 국내 지수: 네이버 일별 시세 ---- */
async function histKrNaver(code, startYmd, endYmd, now) {
  const s = startYmd.replace(/-/g, ''), e = endYmd.replace(/-/g, '');
  const txt = await httpText(
    `https://api.finance.naver.com/siseJson.naver?symbol=${encodeURIComponent(code)}&requestType=1` +
    `&startTime=${s}&endTime=${e}&timeframe=day`
  );
  const out = {};
  const re = /\[\s*"(\d{8})"\s*,\s*-?[\d.]+\s*,\s*-?[\d.]+\s*,\s*-?[\d.]+\s*,\s*(-?[\d.]+)/g;
  let m;
  while ((m = re.exec(txt)) !== null) {
    const close = Number(m[2]);
    const ymd = m[1];
    const d = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
    const at = ymdEpoch(ymd, 15 * 60 + 30);   /* 장 마감 15:30 KST 이후만 확정 종가 */
    if (close > 0 && at <= now) out[d] = close;
  }
  return out;
}

/* ---- 해외 지수: 네이버 해외지수 일별(60건씩 page) ---- */
async function histUsNaver(code, startYmd, endYmd, now, pages) {
  const reqs = [];
  for (let p = 1; p <= (pages || 1); p++) {
    reqs.push(httpJson(`https://api.stock.naver.com/index/${encodeURIComponent(code)}/price?pageSize=60&page=${p}`));
  }
  const lists = await Promise.all(reqs);
  const out = {};
  for (const list of lists) {
    for (const it of (Array.isArray(list) ? list : [])) {
      const iso = String(it.localTradedAt || '');
      const d = iso.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const zone = iso.length >= 25 ? iso.slice(19) : '';
      const end = zone ? Date.parse(`${d}T16:00:00${zone}`) : NaN;
      const close = num(it.closePriceRaw != null ? it.closePriceRaw : it.closePrice);
      if (!(close > 0) || !isFinite(end) || end > now) continue;   /* 진행 중인 세션 제외 */
      if (out[d] == null) out[d] = close;
    }
  }
  return out;
}

/* ---- 원/달러 환율: 네이버 금융 환율 일별(하나은행 고시, 60건씩 page) ---- */
async function histFxNaver(code, startYmd, endYmd, now, pages) {
  const reqs = [];
  for (let p = 1; p <= (pages || 1); p++) {
    reqs.push(httpJson(`https://m.stock.naver.com/front-api/marketIndex/prices?category=exchange&reutersCode=${encodeURIComponent(code)}&page=${p}&pageSize=60`));
  }
  const lists = await Promise.all(reqs);
  const out = {};
  for (const j of lists) {
    const arr = (j && Array.isArray(j.result)) ? j.result : [];
    for (const it of arr) {
      const d = String(it.localTradedAt || '').slice(0, 10);
      const close = num(it.closePrice);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !(close > 0)) continue;
      if (out[d] == null) out[d] = close;
    }
  }
  return out;
}

/* ---- 비트코인: 업비트 일봉(KRW-BTC, 200개씩 to 커서로 이어 붙이기) ---- */
async function histBtcUpbit(market, startYmd, endYmd, now, maxPages) {
  const out = {};
  let to = '';
  for (let p = 0; p < (maxPages || 1); p++) {
    const arr = await httpJson(
      `https://api.upbit.com/v1/candles/days?market=${encodeURIComponent(market)}&count=200` +
      (to ? '&to=' + encodeURIComponent(to) : '')
    );
    if (!Array.isArray(arr) || !arr.length) break;
    for (const c of arr) {
      const d = String(c.candle_date_time_kst || '').slice(0, 10);
      const start = Date.parse(String(c.candle_date_time_utc || '') + 'Z');
      const close = num(c.trade_price);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !(close > 0) || !isFinite(start)) continue;
      if (start + DAY > now) continue;   /* 진행 중인 오늘 일봉 제외 */
      out[d] = close;
    }
    const oldest = arr[arr.length - 1] || {};
    const oldestD = String(oldest.candle_date_time_kst || '').slice(0, 10);
    if (!oldestD || oldestD <= startYmd) break;
    const nextTo = String(oldest.candle_date_time_utc || '');
    if (!nextTo || nextTo === to) break;
    to = nextTo;
  }
  return out;
}

/* ---- 폴백: Yahoo Finance 일봉 ---- */
async function histYahoo(sym, startYmd, endYmd, now, yahooRange, kind, mul) {
  const j = await httpJson(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${yahooRange}&interval=1d`
  );
  const r = (j.chart && j.chart.result && j.chart.result[0]) || null;
  if (!r) throw new Error('yahoo_empty');
  const meta = r.meta || {};
  const off = Number(meta.gmtoffset || 0) * 1000;
  const ts = r.timestamp || [];
  const closes = ((r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || []);
  const today = kstIsoToday(now);
  const out = {};
  for (let i = 0; i < ts.length; i++) {
    const close = Number(closes[i]);
    if (!(close > 0) || !isFinite(ts[i])) continue;
    const tms = ts[i] * 1000;
    const d = new Date(tms + off).toISOString().slice(0, 10);
    if (d < startYmd || d > endYmd) continue;
    if (kind === 'kr' || kind === 'us') {
      if (tms + 6.5 * 3600 * 1000 > now) continue;   /* 진행 중인 세션 제외 */
    } else if (d === today) {
      continue;   /* 환율·비트코인은 오늘 일봉을 확정 종가로 쓰지 않음 */
    }
    out[d] = close * (mul || 1);
  }
  return out;
}

async function buildHistory(symbol, range) {
  const spec = HISTORY_SYMBOLS[symbol];
  const rspec = HISTORY_RANGES[range];
  const now = Date.now();
  const startYmd = historyStartYmd(range, now);
  const endYmd = kstIsoToday(now);
  const errors = [];
  const msgOf = (e) => String((e && e.message) || e);
  let pts = [];
  let source = '';

  try {
    let out;
    if (spec.kind === 'kr') out = await histKrNaver(spec.code, startYmd, endYmd, now);
    else if (spec.kind === 'us') out = await histUsNaver(spec.code, startYmd, endYmd, now, rspec.pages);
    else if (spec.kind === 'fx') out = await histFxNaver(spec.code, startYmd, endYmd, now, rspec.pages);
    else out = await histBtcUpbit(spec.market, startYmd, endYmd, now, range === '1y' ? 2 : 1);
    pts = pointsFromMap(out, startYmd, endYmd, spec.dp);
    source = spec.kind === 'btc' ? 'upbit' : 'naver';
    if (pts.length < 2) errors.push('primary: short ' + pts.length);
  } catch (e) {
    errors.push('primary: ' + msgOf(e));
    pts = [];
  }

  if (pts.length < 2) {
    try {
      const out = await histYahoo(spec.yahoo, startYmd, endYmd, now, rspec.yahoo, spec.kind, spec.yahooMul);
      pts = pointsFromMap(out, startYmd, endYmd, spec.dp);
      source = 'yahoo';
      if (pts.length < 2) errors.push('fallback: short ' + pts.length);
    } catch (e2) {
      errors.push('fallback: ' + msgOf(e2));
    }
  }

  if (pts.length < 2) {
    const err = new Error('history_unavailable');
    err.errors = errors;
    throw err;
  }

  return {
    ok: true,
    symbol,
    name: spec.name,
    range,
    unit: spec.unit,
    dp: spec.dp,
    from: startYmd,
    to: endYmd,
    points: pts,
    summary: summarizePoints(pts, spec.dp),
    source,
    asOf: pts[pts.length - 1][0],
    generatedAt: new Date(now).toISOString(),
    generatedLabel: fmtKst(now),
    errors
  };
}

async function getHistory(symbol, range) {
  const key = symbol + '|' + range;
  const hit = HISTORY_CACHE.get(key);
  const now = Date.now();
  if (hit && now - hit.at < HISTORY_TTL) return hit.body;
  const body = await buildHistory(symbol, range);
  HISTORY_CACHE.set(key, { at: now, body });
  return body;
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
  let u = null;
  try { u = new URL(req.url || '/api/market-quotes', 'http://localhost'); } catch (e) { /* 기본값 유지 */ }

  /* 일별 시계열(추이 차트): ?history=1&symbol=kospi&range=1m|3m|1y */
  const histFlag = u ? u.searchParams.get('history') : null;
  if (histFlag && histFlag !== '0' && histFlag !== 'false') {
    const symRaw = String((u && u.searchParams.get('symbol')) || '').trim().toLowerCase();
    const symbol = HISTORY_ALIASES[symRaw] || symRaw;
    const rangeRaw = String((u && u.searchParams.get('range')) || '3m').trim().toLowerCase();
    const range = rangeRaw === '1mo' ? '1m' : (rangeRaw === '3mo' ? '3m' : (rangeRaw === '1yr' || rangeRaw === '12m' ? '1y' : rangeRaw));
    if (!HISTORY_SYMBOLS[symbol]) {
      return send(res, 400, { ok: false, error: 'invalid_symbol', symbols: Object.keys(HISTORY_SYMBOLS) });
    }
    if (!HISTORY_RANGES[range]) {
      return send(res, 400, { ok: false, error: 'invalid_range', ranges: Object.keys(HISTORY_RANGES) });
    }
    try {
      const body = await getHistory(symbol, range);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      /* v82: 일별 종가는 하루에 몇 번만 바뀌므로 CDN 30분 캐시 + 1시간 stale 허용(서버 메모리 캐시 15분) */
      res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
      return res.end(JSON.stringify(body));
    } catch (e) {
      return send(res, 502, { ok: false, symbol, range, error: String((e && e.message) || e), errors: (e && e.errors) || [] });
    }
  }

  let mode = 'baseline';
  try {
    if (u && u.searchParams.get('mode') === 'live') mode = 'live';
  } catch (e) { /* 기본값 유지 */ }
  try {
    const body = await getQuotes(mode);
    send(res, 200, body);
  } catch (e) {
    send(res, 502, { ok: false, mode, error: String((e && e.message) || e) });
  }
};

module.exports.__test = {
  build, getQuotes, getHistory, buildHistory, fmtNum, fmtKst, kstAt, ymdEpoch, compactEpoch, offsetMinutes,
  krFromNaverDaily, usBaseline, btcBaseline, usdkrwNaver, usdkrwYahoo, jpykrwNaver, jpykrwYahoo,
  HISTORY_SYMBOLS, HISTORY_RANGES, historyStartYmd, summarizePoints, pointsFromMap,
  histKrNaver, histUsNaver, histFxNaver, histBtcUpbit, histYahoo
};
