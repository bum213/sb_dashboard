/* 모두의 저축은행 — 재무·여신 탭 3단계: 금리·경영지표 상관관계 / 당기순이익 시뮬레이터 금리 시나리오 연동
 * -----------------------------------------------------------------------------
 * · index.html 의 재무·여신 탭(#view-banks)에 들어올 때 fin-rates.js · fin-rates.json 을 1회 지연 로딩합니다.
 * · 재무·여신 하위 메뉴: 재무현황·결산 시뮬레이터(기존) / 여신 구조·건전성 지표(기존) / 금리·경영지표 상관(신규)
 * · 데이터(공개·실측):
 *     - fin-rates.json: ECOS 817Y002·722Y001·121Y002·121Y004, KOFIA 은행채 AAA 1·3년, 저축은행중앙회 79개사 상품금리,
 *       funding-data.json lag.dl(전가율 DL 누적계수). 분기 평균/분기 말 집계는 tmp/build_fin_rates.py 에서 원문 일별·월별 값으로만 계산.
 *     - index.html TS: 79개사 분기 시계열(2024.09~2026.09, 2026-09 통일경영공시 · 2024-09~2026-06 FISIS)과 79개사 합계(TS.agg, v113 동기화).
 *       ROE·ROA만 분기 당기순이익×4÷기말 자기자본·총자산으로 파생.
 * · 값이 없는 칸은 null 로 두고 임의 추정·보간하지 않습니다. LLM·외부 AI API 미사용.
 *   모든 문장은 관측 수치와 사전에 정한 규칙으로만 만들고, 상관관계를 인과관계로 단정하지 않습니다.
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.FinRates) return;

  var DATA_URL = '/fin-rates.json';
  var DATA = null, D = null, mounted = false;
  var builtLang = { corr: '', sim: '' };
  var activeSub = 'main';

  /* ---------- 공통 유틸 ---------- */
  function isJa() {
    try {
      if (window.SB_I18N && typeof window.SB_I18N.current === 'function') return window.SB_I18N.current() === 'ja';
      return localStorage.getItem('sb-lang') === 'ja';
    } catch (e) { return false; }
  }
  function T(ko, ja) { return isJa() ? ja : ko; }
  function langKey() { return isJa() ? 'ja' : 'ko'; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function escAttr(s) { return esc(s).replace(/'/g, '&#39;'); }

  /* v54: 내 기준 저축은행 — index.html 의 window.SBMyBank 와 sb:mybank 이벤트 */
  function myBankName() { return (window.SBMyBank && window.SBMyBank.name) ? window.SBMyBank.name : ''; }
  function syncTargetToMyBank(name) {
    var want = name || '__agg__';
    var t = byId('fr-target');
    if (t) {
      var ok = false;
      for (var i = 0; i < t.options.length; i++) if (t.options[i].value === want) { ok = true; break; }
      if (!ok) want = '__agg__';
      t.value = want;
    }
    state.target = want;
    if (mounted && D && byId('fr-kpis')) {
      try { syncControls(); } catch (e) {}
      try { renderAll(); } catch (e) {}
    }
    try { if (window.SBMyBank && window.SBMyBank.apply) window.SBMyBank.apply(document.getElementById('fr-root')); } catch (e) {}
  }
  document.addEventListener('sb:mybank', function (e) {
    syncTargetToMyBank((e && e.detail && e.detail.name) || '');
  });
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function byId(id) { return document.getElementById(id); }
  function fNum(v, d) { return isNum(v) ? Number(v).toFixed(d == null ? 2 : d) : '–'; }
  function fSigned(v, d) {
    if (!isNum(v)) return '–';
    var m = Math.pow(10, d == null ? 2 : d);
    var r = Math.round(v * m) / m;
    if (Object.is(r, -0)) r = 0;
    return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(d == null ? 2 : d);
  }
  function fPct(v, d) { var s = fSigned(v, d == null ? 2 : d); return s === '–' ? s : s + '%'; }
  function fBp(v, d) { var s = fSigned(v, d == null ? 1 : d); return s === '–' ? s : s + 'bp'; }
  function fInt(v) { return isNum(v) ? Math.round(v).toLocaleString('ko-KR') : '–'; }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function niceStep(range, count) {
    if (!(range > 0)) return 1;
    var raw = range / Math.max(1, count - 1);
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var norm = raw / mag;
    var step = norm < 1.5 ? 1 : norm < 2.25 ? 2 : norm < 3.5 ? 2.5 : norm < 7 ? 5 : 10;
    return step * mag;
  }
  function niceBounds(lo, hi, count) {
    if (!isNum(lo) || !isNum(hi)) { lo = 0; hi = 1; }
    if (hi === lo) { var d0 = Math.abs(lo) * 0.1 || 1; lo -= d0; hi += d0; }
    var pad = (hi - lo) * 0.08;
    lo -= pad; hi += pad;
    var step = niceStep(hi - lo, count);
    var min = Math.floor(lo / step + 1e-9) * step;
    var max = Math.ceil(hi / step - 1e-9) * step;
    var ticks = [];
    for (var v = min; v <= max + step * 1e-6; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
    if (ticks.length < 2) ticks = [min, max];
    return { min: min, max: max, step: step, ticks: ticks };
  }
  function fmtTick(v, step) {
    var dec = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
    return Number(v).toFixed(dec);
  }

  function showTip(tip, wrap, html, cx, cy) {
    if (!tip || !wrap) return;
    tip.innerHTML = html;
    tip.hidden = false;
    var wr = wrap.getBoundingClientRect();
    var lx = cx - wr.left, ly = cy - wr.top;
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var left = lx + 14;
    if (left + tw > wrap.clientWidth - 4) left = lx - tw - 14;
    if (left < 4) left = 4;
    var top = Math.max(4, Math.min(wrap.clientHeight - th - 4, ly - th - 10));
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }
  var TIP_KEYS = {};
  function tipIsOpen(id) { var t = byId(id); return !!(t && !t.hidden); }
  function hideTipEl(id) { var t = byId(id); if (t) t.hidden = true; TIP_KEYS[id] = null; }
  function hideAllTips() { ['fr-overlay-tip', 'fr-scatter-tip'].forEach(function (id) { hideTipEl(id); }); }
  if (typeof window.__sbRegisterTipCleanup === 'function') window.__sbRegisterTipCleanup(hideAllTips);
  function tipRow(color, label, value) {
    return '<div class="t-row"><span class="t-k"><i style="background:' + color + '"></i>' + esc(label) + '</span><span class="t-v">' + esc(value) + '</span></div>';
  }

  /* ---------- 지표 정의 ---------- */
  var IND = [
    { id: 'assets', group: 'size', gKo: '규모·재무', gJa: '規模・財務', ko: '총자산', ja: '総資産', unit: '억원', unitJa: '億ウォン', dec: 0, amount: true },
    { id: 'loans', group: 'size', gKo: '규모·재무', gJa: '規模・財務', ko: '총여신', ja: '総与信', unit: '억원', unitJa: '億ウォン', dec: 0, amount: true },
    { id: 'deposits', group: 'size', gKo: '규모·재무', gJa: '規模・財務', ko: '총수신', ja: '総受信', unit: '억원', unitJa: '億ウォン', dec: 0, amount: true },
    { id: 'equity', group: 'size', gKo: '규모·재무', gJa: '規模・財務', ko: '자기자본', ja: '自己資本', unit: '억원', unitJa: '億ウォン', dec: 0, amount: true },
    { id: 'netIncomeQ', group: 'profit', gKo: '수익성', gJa: '収益性', ko: '분기 당기순이익', ja: '四半期当期純利益', unit: '억원', unitJa: '億ウォン', dec: 1, amount: true },
    { id: 'netIncomeYtd', group: 'profit', gKo: '수익성', gJa: '収益性', ko: '누적 당기순이익', ja: '累計当期純利益', unit: '억원', unitJa: '億ウォン', dec: 1, amount: true },
    { id: 'roe', group: 'profit', gKo: '수익성', gJa: '収益性', ko: 'ROE(분기 연환산)', ja: 'ROE（四半期年換算）', unit: '%', unitJa: '%', dec: 2, derived: true },
    { id: 'roa', group: 'profit', gKo: '수익성', gJa: '収益性', ko: 'ROA(분기 연환산)', ja: 'ROA（四半期年換算）', unit: '%', unitJa: '%', dec: 2, derived: true },
    { id: 'bis', group: 'health', gKo: '건전성', gJa: '健全性', ko: 'BIS비율', ja: 'BIS比率', unit: '%', unitJa: '%', dec: 2 },
    { id: 'delinqRate', group: 'health', gKo: '건전성', gJa: '健全性', ko: '연체율', ja: '延滞率', unit: '%', unitJa: '%', dec: 2 },
    { id: 'nplRate', group: 'health', gKo: '건전성', gJa: '健全性', ko: '고정이하여신비율', ja: '固定以下与信比率', unit: '%', unitJa: '%', dec: 2 },
    { id: 'liquidityRatio', group: 'health', gKo: '건전성', gJa: '健全性', ko: '유동성비율', ja: '流動性比率', unit: '%', unitJa: '%', dec: 2 }
  ];
  var IND_BY = {};
  IND.forEach(function (x) { IND_BY[x.id] = x; });
  function indLabel(ind) { return isJa() ? ind.ja : ind.ko; }
  function indUnit(ind) { return isJa() ? (ind.unitJa || ind.unit) : ind.unit; }

  /* ---------- 상태 ---------- */
  var state = {
    target: '__agg__',   // '__agg__' | 저축은행 이름
    rate: 'sb_dep12m',   // fin-rates.json rateIndicators id
    metric: 'bis',       // IND id
    lag: 0,              // 0..4 (금리가 지표보다 k분기 선행: 금리 t−k vs 지표 t)
    basis: 'avg',        // 'avg' | 'end'
    mode: 'level',       // 'level' | 'diff'
    corr: 'pearson'      // 'pearson' | 'spearman'
  };

  /* ---------- 데이터 로드·준비 ---------- */
  function loadData() {
    if (DATA) return Promise.resolve(DATA);
    return fetch(DATA_URL, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) { DATA = j; return DATA; });
  }

  var BANK_SHORT = {};
  function initBanks() {
    BANK_SHORT = {};
    try {
      if (typeof BANKS !== 'undefined' && BANKS) {
        BANKS.forEach(function (b) { BANK_SHORT[b.name] = b.short || b.name; });
      }
    } catch (e) {}
  }
  function shortOf(name) {
    if (name === '__agg__') return T('업권(79개사)', '業界（79社）');
    var s = BANK_SHORT[name] || name;
    if (!isJa()) return s;
    var dict = window.SB_JA_DICT || {};
    return dict[s] || dict[name] || s;
  }
  function jaText(s) {
    if (!isJa()) return s;
    var dict = window.SB_JA_DICT || {};
    return dict[s] || s;
  }

  function prepare() {
    D = {
      rateById: {},
      rateQuarters: DATA.meta.rateQuarters.slice(),
      tsQuarters: DATA.meta.tsQuarters.slice(),
      tsLabels: []
    };
    DATA.rateIndicators.forEach(function (r) { D.rateById[r.id] = r; });
    try {
      if (typeof TS !== 'undefined' && TS.periods) {
        D.tsQuarters = TS.periods.slice();
        D.tsLabels = (TS.labels || TS.periods).slice();
      }
    } catch (e) {}
    initBanks();
  }

  function quarters() { return D ? D.tsQuarters : []; }
  function shiftQuarter(q, d) {
    var y = parseInt(q.slice(0, 4), 10), m = parseInt(q.slice(5, 7), 10);
    var idx = y * 4 + (m / 3 - 1) + d;
    var ny = Math.floor(idx / 4);
    var nm = ((idx % 4) + 4) % 4 * 3 + 3;
    return ny + '-' + pad2(nm);
  }

  var _seriesCache = {};
  function getSeries(target, metricId) {
    if (typeof TS === 'undefined' || !TS.banks) return null;
    var key = target + '|' + metricId;
    if (_seriesCache[key]) return _seriesCache[key];
    var ind = IND_BY[metricId];
    var out = null;
    if (!ind) return null;
    if (metricId === 'roe' || metricId === 'roa') {
      var ni, den;
      if (target === '__agg__') {
        ni = TS.agg.netIncomeQ;
        den = metricId === 'roe' ? TS.agg.equity : TS.agg.assets;
        out = ni.map(function (v, i) { return isNum(v) && isNum(den[i]) && den[i] !== 0 ? v * 4 / den[i] * 100 : null; });
      } else {
        var b = null;
        for (var i = 0; i < TS.banks.length; i++) if (TS.banks[i].name === target) { b = TS.banks[i]; break; }
        if (b) {
          ni = b.v.netIncomeQ;
          den = metricId === 'roe' ? b.v.equity : b.v.assets;
          out = ni.map(function (v, j) { return isNum(v) && isNum(den[j]) && den[j] !== 0 ? v * 4 / den[j] * 100 : null; });
        }
      }
    } else if (target === '__agg__') {
      if (TS.agg[metricId]) out = TS.agg[metricId].slice();
      else out = TS.periods.map(function (p, i) {
        var s = 0, n = 0;
        TS.banks.forEach(function (b) { var v = b.v[metricId] ? b.v[metricId][i] : null; if (isNum(v)) { s += v; n++; } });
        return n ? s / n : null;
      });
    } else {
      var bk = null;
      for (var j = 0; j < TS.banks.length; j++) if (TS.banks[j].name === target) { bk = TS.banks[j]; break; }
      if (bk && bk.v[metricId]) out = bk.v[metricId].slice();
    }
    if (out) _seriesCache[key] = out;
    return out;
  }

  function rateArray(rateId, basis) {
    var ri = D.rateById[rateId];
    if (!ri) return null;
    return basis === 'end' ? ri.end : ri.avg;
  }

  /* 시차 k: 금리(t−k) ↔ 지표(t). 수준값이면 지표 9개 분기 모두 t−k 금리를 확보(시차 무관 N=9),
     분기 변화면 지표 Δ 8개 분기 × 금리 Δ(t−k)로 N=8. */
  function buildPairs(rateId, metricId, lag, basis, mode, target) {
    if (!D) return [];
    var qs = quarters();
    var rqs = D.rateQuarters;
    var arr = rateArray(rateId, basis);
    var ind = getSeries(target, metricId);
    if (!arr || !ind) return [];
    var pts = [];
    var i, ti;
    if (mode === 'diff') {
      for (ti = 1; ti < qs.length; ti++) {
        var tq = qs[ti];
        var rq = shiftQuarter(tq, -lag);
        var rqPrev = shiftQuarter(rq, -1);
        var i1 = rqs.indexOf(rq), i0 = rqs.indexOf(rqPrev);
        if (i1 < 0 || i0 < 0) continue;
        var x1 = arr[i1], x0 = arr[i0];
        var y1 = ind[ti], y0 = ind[ti - 1];
        if (!isNum(x1) || !isNum(x0) || !isNum(y1) || !isNum(y0)) continue;
        pts.push({ ti: ti, q: tq, rq: rq, x: x1 - x0, y: y1 - y0 });
      }
    } else {
      for (ti = 0; ti < qs.length; ti++) {
        var tq2 = qs[ti];
        var rq2 = shiftQuarter(tq2, -lag);
        var ri2 = rqs.indexOf(rq2);
        if (ri2 < 0) continue;
        var x = arr[ri2], y = ind[ti];
        if (!isNum(x) || !isNum(y)) continue;
        pts.push({ ti: ti, q: tq2, rq: rq2, x: x, y: y });
      }
    }
    return pts;
  }

  /* ---------- 통계 ---------- */
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; }
  function pearson(xs, ys) {
    var n = xs.length;
    if (n < 3) return null;
    var mx = mean(xs), my = mean(ys);
    var sxx = 0, syy = 0, sxy = 0;
    for (var i = 0; i < n; i++) {
      var dx = xs[i] - mx, dy = ys[i] - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    if (sxx <= 1e-12 || syy <= 1e-12) return null;
    return sxy / Math.sqrt(sxx * syy);
  }
  function rankArr(a) {
    var idx = a.map(function (v, i) { return i; }).sort(function (i, j) { return a[i] - a[j]; });
    var r = new Array(a.length);
    for (var i = 0; i < idx.length;) {
      var j = i;
      while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[i]]) j++;
      var rk = (i + j) / 2 + 1;
      for (var k = i; k <= j; k++) r[idx[k]] = rk;
      i = j + 1;
    }
    return r;
  }
  function spearman(xs, ys) { return pearson(rankArr(xs), rankArr(ys)); }
  function olsFit(xs, ys) {
    var n = xs.length;
    if (n < 2) return { slope: null, intercept: null, r2: null };
    var mx = mean(xs), my = mean(ys), sxx = 0, sxy = 0, syy = 0;
    for (var i = 0; i < n; i++) { var dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    if (sxx <= 1e-12) return { slope: null, intercept: null, r2: null };
    var slope = sxy / sxx, intercept = my - slope * mx;
    var r = (sxx > 0 && syy > 0) ? sxy / Math.sqrt(sxx * syy) : null;
    return { slope: slope, intercept: intercept, r2: r == null ? null : r * r };
  }
  function statsFromPts(pts) {
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var r = pearson(xs, ys), rho = spearman(xs, ys);
    var fit = olsFit(xs, ys);
    return { pts: pts, n: pts.length, r: r, rho: rho, slope: fit.slope, intercept: fit.intercept, r2: fit.r2 };
  }
  function statsFor(rateId, metricId, lag, basis, mode, target) {
    return statsFromPts(buildPairs(rateId, metricId, lag, basis, mode, target));
  }
  function currentStats() { return statsFromPts(currentPairs()); }
  function currentPairs() { return buildPairs(state.rate, state.metric, state.lag, state.basis, state.mode, state.target); }
  function selValue(st) { return st.corr === 'spearman' ? st.rho : st.r; }
  function strengthWord(r) {
    if (!isNum(r)) return T('계산 불가', '計算不可');
    var a = Math.abs(r);
    if (a >= 0.7) return T('강한 상관', '強い相関');
    if (a >= 0.4) return T('중간 정도 상관', '中程度の相関');
    if (a >= 0.2) return T('약한 상관', '弱い相関');
    return T('거의 없는 상관', 'ほぼ相関なし');
  }

  /* ---------- 값 포맷 ---------- */
  function fmtRateVal(v) { return isNum(v) ? Number(v).toFixed(3) + '%' : '–'; }
  function fmtDeltaRate(v) { var s = fSigned(v, 3); return s === '–' ? s : s + '%p'; }
  function fmtIndVal(ind, v, isDiff) {
    if (!isNum(v)) return '–';
    if (ind.amount) {
      if (isDiff) { var s = fSigned(v, 1); return s + T('억원', '億ウォン'); }
      return (ind.dec ? Number(v).toFixed(ind.dec) : Math.round(v).toLocaleString('ko-KR')) + T('억원', '億ウォン');
    }
    return isDiff ? fSigned(v, 2) + '%p' : Number(v).toFixed(ind.dec) + '%';
  }
  function metricShort(ind) { return isJa() ? ind.ja : ind.ko; }
  function rateLabel(ri) { return isJa() ? ri.ja : ri.label; }
  function rateShort(ri) { return isJa() ? ri.ja : ri.short; }
  function basisLabel(b) { return b === 'end' ? T('분기 말', '四半期末') : T('분기 평균', '四半期平均'); }
  function modeLabel(m) { return m === 'diff' ? T('분기 변화', '四半期変化') : T('수준값', '水準値'); }
  function corrTypeLabel(c) { return c === 'spearman' ? T('스피어만', 'スピアマン') : T('피어슨', 'ピアソン'); }
  function targetLabel() {
    if (state.target === '__agg__') return T('업권(79개사)', '業界（79社）');
    return shortOf(state.target);
  }

  /* ---------- 규칙 기반 요약 문장 ---------- */
  function conditionsLine() {
    var L = DATA.latest, R = L.rates, prod = L.productSb12m;
    if (isJa()) {
      return '基準四半期 2026.09 開示（79社）・最新金利 ' + L.date + ' 基準：基準金利 ' + fNum(R.bok.value, 2) + '%（' + R.bok.date + ' ' + fBp(R.bok.eventBp, 0) + '）、国債3年 ' + fNum(R.ktb3.value, 3) + '%（' + fBp(R.ktb3.chg1mBp, 1) + '・前月比）、貯蓄銀行 12M 定期預金平均 ' + fNum(prod.avg, 2) + '%（商品79社, ' + prod.date + '）／' + fNum(R.sb_dep12m.value, 2) + '%（ECOS ' + R.sb_dep12m.date + '）';
    }
    return '기준 분기 2026.09 공시(79개사) · 최신 금리 ' + L.date + ' 기준: 기준금리 ' + fNum(R.bok.value, 2) + '%(' + R.bok.date + ' ' + fBp(R.bok.eventBp, 0) + '), 국고채 3년 ' + fNum(R.ktb3.value, 3) + '%(' + fBp(R.ktb3.chg1mBp, 1) + ', 전월 대비), 저축은행 12M 정기예금 평균 ' + fNum(prod.avg, 2) + '%(상품 79개사, ' + prod.date + ') / ' + fNum(R.sb_dep12m.value, 2) + '%(ECOS ' + R.sb_dep12m.date + ')';
  }

  function renderCorrInsight() {
    var host = byId('fr-insight');
    if (!host) return;
    var st = currentStats();
    var ri = D.rateById[state.rate], ind = IND_BY[state.metric];
    var v = selValue(st);
    var period = state.mode === 'diff' ? T('2024.12~2026.09 지표 분기 변화', '2024.12〜2026.09 指標の四半期変化') : T('2024.09~2026.09 지표 분기', '2024.09〜2026.09 指標四半期');
    var lagTxt = T('시차 ' + state.lag + '분기(금리 t−' + state.lag + ')', 'ラグ' + state.lag + '四半期（金利 t−' + state.lag + '）');
    var pairTxt = T('선택 조합: ', '選択組み合わせ：') + rateLabel(ri) + '(' + basisLabel(state.basis) + ', ' + lagTxt + ') ↔ ' + indLabel(ind) + '(' + targetLabel() + ') — ' +
      T('피어슨 r=', 'ピアソン r=') + fSigned(st.r, 2) + ' · ' + T('스피어만 ρ=', 'スピアマン ρ=') + fSigned(st.rho, 2) +
      ' (N=' + st.n + ', ' + period + '). ' + strengthWord(v) + (isNum(v) ? (v > 0 ? T(' (같은 방향)', '（同方向）') : v < 0 ? T(' (반대 방향)', '（逆方向）') : '') : '') + '.';
    var caveat = T('표본이 수준값 9개 분기·분기 변화 8개로 작아 통계적 유의성은 낮습니다. 상관관계는 인과관계가 아니며, 수준값은 공통 추세에 따른 허위 상관이 섞일 수 있어 분기 변화 모드와 함께 확인하세요.',
      '標本は水準値9四半期・四半期変化8四半期と少なく、統計的有意性は低いです。相関は因果関係ではなく、水準値は共通トレンドによる見せかけの相関が混ざるため、四半期変化モードと併せて確認してください。');
    host.innerHTML = '<div class="card mr-brief fr-insight">' +
      '<div class="chart-head"><div><h3>' + T('금리·경영지표 요약', '金利・経営指標サマリー') + ' <span class="tag">' + T('규칙 기반', 'ルールベース') + '</span></h3>' +
      '<p class="chart-sub">' + T('관측 수치와 사전에 정한 규칙으로만 생성합니다', '観測数値と事前に定めたルールのみで生成します') + '</p></div></div>' +
      '<ul class="mr-brief-list">' +
      '<li class="mr-brief-item"><div class="mr-brief-top"><span class="mr-tag">' + T('기준', '基準') + '</span></div><p>' + esc(conditionsLine()) + '</p></li>' +
      '<li class="mr-brief-item"><div class="mr-brief-top"><span class="mr-tag ok">' + T('상관 결과', '相関結果') + '</span></div><p>' + esc(pairTxt) + '</p></li>' +
      '<li class="mr-brief-item"><div class="mr-brief-top"><span class="mr-tag warn">' + T('해석 주의', '解釈の注意') + '</span></div><p>' + esc(caveat) + '</p></li>' +
      '</ul></div>';
  }

  /* ---------- 상관관계 패널 빌드 ---------- */
  function optionHtml(val, label, selected) {
    return '<option value="' + escAttr(val) + '"' + (selected ? ' selected' : '') + '>' + esc(label) + '</option>';
  }
  function buildTargetOptions() {
    var h = optionHtml('__agg__', T('업권(79개사)', '業界（79社）'), state.target === '__agg__');
    var names = [];
    try { if (typeof TS !== 'undefined' && TS.banks) names = TS.banks.map(function (b) { return b.name; }); } catch (e) {}
    names.forEach(function (n) {
      h += optionHtml(n, shortOf(n) + (shortOf(n) !== n ? ' · ' + jaText(n) : ''), state.target === n);
    });
    return h;
  }
  function buildRateOptions() {
    var groups = [], byG = {};
    DATA.rateIndicators.forEach(function (ri) {
      var g = isJa() ? ri.groupJa : ri.group;
      if (!byG[g]) { byG[g] = []; groups.push(g); }
      byG[g].push(ri);
    });
    var h = '';
    groups.forEach(function (g) {
      h += '<optgroup label="' + escAttr(g) + '">';
      byG[g].forEach(function (ri) { h += optionHtml(ri.id, rateLabel(ri), state.rate === ri.id); });
      h += '</optgroup>';
    });
    return h;
  }
  function buildMetricOptions() {
    var groups = [], byG = {};
    IND.forEach(function (ind) {
      var g = isJa() ? ind.gJa : ind.gKo;
      if (!byG[g]) { byG[g] = []; groups.push(g); }
      byG[g].push(ind);
    });
    var h = '';
    groups.forEach(function (g) {
      h += '<optgroup label="' + escAttr(g) + '">';
      byG[g].forEach(function (ind) { h += optionHtml(ind.id, indLabel(ind), state.metric === ind.id); });
      h += '</optgroup>';
    });
    return h;
  }
  function segHtml(id, items, cur) {
    return '<div class="mr-seg fr-seg" id="' + id + '" role="group">' + items.map(function (it) {
      return '<button type="button" data-val="' + escAttr(it.v) + '" aria-pressed="' + (String(it.v) === String(cur) ? 'true' : 'false') + '">' + esc(it.t) + '</button>';
    }).join('') + '</div>';
  }

  function buildCorrPanel() {
    var root = byId('fr-root');
    if (!root) return;
    var lagItems = [];
    for (var k = 0; k <= 4; k++) lagItems.push({ v: k, t: k + T('분기', '四半期') });
    root.innerHTML =
      '<div id="fr-insight"></div>' +
      '<div class="card fr-mb fr-ctl-card">' +
      '<div class="mr-controls fr-controls">' +
        '<div class="mr-ctl-row"><span class="mr-ctl-label">' + T('대상', '対象') + '</span>' +
          '<select id="fr-target" class="fd-sel" aria-label="' + escAttr(T('분석 대상', '分析対象')) + '">' + buildTargetOptions() + '</select>' +
          '<span class="fr-ctl-hint">' + T('업권 = 금액 79개사 합계 · 비율 79개사 단순평균 · ROE/ROA 합산 기준', '業界＝金額79社合計・比率79社単純平均・ROE/ROA合算基準') + '</span></div>' +
        '<div class="mr-ctl-row"><span class="mr-ctl-label">' + T('금리 지표', '金利指標') + '</span>' +
          '<select id="fr-rate" class="fd-sel" aria-label="' + escAttr(T('금리 지표', '金利指標')) + '">' + buildRateOptions() + '</select></div>' +
        '<div class="mr-ctl-row"><span class="mr-ctl-label">' + T('경영지표', '経営指標') + '</span>' +
          '<select id="fr-metric" class="fd-sel" aria-label="' + escAttr(T('경영지표', '経営指標')) + '">' + buildMetricOptions() + '</select></div>' +
        '<div class="mr-ctl-row"><span class="mr-ctl-label">' + T('금리 기준', '金利基準') + '</span>' +
          segHtml('fr-basis', [{ v: 'avg', t: T('분기 평균', '四半期平均') }, { v: 'end', t: T('분기 말', '四半期末') }], state.basis) +
          '<span class="fr-ctl-hint">' + T('월별 ECOS 수신금리는 분기 평균=3개월 평균, 분기 말=마지막 달 값', '月別ECOS預金金利は四半期平均＝3か月平均、四半期末＝最終月の値') + '</span></div>' +
        '<div class="mr-ctl-row"><span class="mr-ctl-label">' + T('비교 방식', '比較方式') + '</span>' +
          segHtml('fr-mode', [{ v: 'level', t: T('수준값', '水準値') }, { v: 'diff', t: T('분기 변화', '四半期変化') }], state.mode) +
          '<span class="fr-ctl-hint">' + T('분기 변화 = 금리·지표 모두 전분기 대비 차분(Δ)', '四半期変化＝金利・指標とも前四半期比の差分（Δ）') + '</span></div>' +
        '<div class="mr-ctl-row"><span class="mr-ctl-label">' + T('상관계수', '相関係数') + '</span>' +
          segHtml('fr-corrtype', [{ v: 'pearson', t: T('피어슨', 'ピアソン') }, { v: 'spearman', t: T('스피어만', 'スピアマン') }], state.corr) + '</div>' +
        '<div class="mr-ctl-row"><span class="mr-ctl-label">' + T('시차', 'ラグ') + '</span>' +
          segHtml('fr-lag', lagItems, state.lag) +
          '<span class="fr-ctl-hint">' + T('시차 k = 금리(t−k)와 경영지표(t) 비교 (금리가 k분기 선행)', 'ラグk＝金利(t−k)と経営指標(t)を比較（金利がk四半期先行）') + '</span></div>' +
      '</div>' +
      '<p class="mr-note" id="fr-ctl-note">' + T('기준일: 금리는 2026-09 분기(분기 평균/분기 말)까지, 경영지표는 79개사 분기 시계열 2026.09.30(2024.09~2026.09)입니다. 결측은 보간하지 않고 해당 쌍을 제외합니다.',
        '基準日：金利は2026-09四半期（四半期平均／四半期末）まで、経営指標は79社の四半期時系列 2026.09.30（2024.09〜2026.09）です。欠測は補間せず該当ペアを除外します。') + '</p>' +
      '</div>' +
      '<div class="mr-kpis fr-mb" id="fr-kpis"></div>' +
      '<p class="mr-note fr-mb" id="fr-kpi-note"></p>' +
      '<div class="chart-grid fr-chart-grid">' +
        '<div class="card fr-chart-card">' +
          '<div class="chart-head"><div><h3 id="fr-overlay-title">' + T('시계열 오버레이', '時系列オーバーレイ') + '</h3><p class="chart-sub" id="fr-overlay-sub"></p></div></div>' +
          '<div class="mr-chart-wrap" id="fr-overlay-wrap"><svg id="fr-overlay" class="mr-svg" role="img"></svg><div class="mr-tip" id="fr-overlay-tip" hidden></div></div>' +
          '<div class="mr-legend" id="fr-overlay-legend"></div>' +
        '</div>' +
        '<div class="card fr-chart-card">' +
          '<div class="chart-head"><div><h3 id="fr-scatter-title">' + T('산점도 · 추세선', '散布図・回帰直線') + '</h3><p class="chart-sub" id="fr-scatter-sub"></p></div></div>' +
          '<div class="mr-chart-wrap" id="fr-scatter-wrap"><svg id="fr-scatter" class="mr-svg" role="img"></svg><div class="mr-tip" id="fr-scatter-tip" hidden></div></div>' +
          '<div class="mr-legend" id="fr-scatter-legend"></div>' +
        '</div>' +
      '</div>' +
      '<div class="card fr-mb fr-heat-card">' +
        '<div class="chart-head"><div><h3>' + T('상관계수 히트맵 — 경영지표 × 시차(0~4분기)', '相関係数ヒートマップ — 経営指標 × ラグ（0〜4四半期）') + '</h3><p class="chart-sub" id="fr-heat-sub"></p></div></div>' +
        '<div class="fr-heat-wrap"><table class="fr-heat" id="fr-heat"></table></div>' +
        '<p class="mr-note">' + T('색: 빨강(+ 상관) / 파랑(− 상관), 진할수록 |r|가 큽니다. 칸을 누르면 그 지표·시차로 차트가 바뀝니다. N은 유효 쌍 수이며 시차와 무관하게 수준값 9·분기 변화 8입니다(금리 시계열이 공시 시점보다 길어 t−k 금리를 모두 확보).',
          '色：赤（＋相関）／青（−相関）、濃いほど|r|が大きい。セルを押すとその指標・ラグにチャートが切り替わります。Nは有効ペア数で、ラグにかかわらず水準値9・四半期変化8です（金利時系列が開示時点より長く、t−k金利をすべて確保）。') + '</p>' +
      '</div>' +
      '<div class="card fr-mb fr-rank-card">' +
        '<div class="chart-head"><div><h3>' + T('상관 순위표', '相関ランキング') + '</h3><p class="chart-sub" id="fr-rank-sub"></p></div></div>' +
        '<div class="mr-table-wrap"><table class="mr-table" id="fr-rank"></table></div>' +
        '<p class="mr-note">' + T('현재 선택한 대상·금리 기준·비교 방식·시차에서 8개 금리 지표 × 12개 경영지표 = 96쌍 중 선택한 상관계수의 |r| 상위 20쌍입니다. 행을 누르면 해당 조합으로 이동합니다. 피크 시차는 시차 0~4 중 |r|가 가장 큰 시차와 그 값을 함께 적습니다.',
          '現在選択した対象・金利基準・比較方式・ラグで、8金利指標 × 12経営指標＝96ペアのうち選択した相関係数の|r|上位20ペアです。行を押すとその組み合わせに移動します。ピークラグはラグ0〜4のうち|r|が最大のラグとその値です。') + '</p>' +
      '</div>' +
      '<p class="mr-note" id="fr-source-note">' + T('출처: 한국은행 ECOS 817Y002·722Y001·121Y002·121Y004, 금융투자협회 은행채 AAA 1·3년, 저축은행중앙회 79개사 12M 상품금리(2027-01-01), 79개사 2026.09.30 통일경영공시·FISIS. ROE·ROA는 분기 당기순이익×4 ÷ 기말 자기자본·총자산으로 계산한 파생 지표입니다.',
        '出典：韓国銀行 ECOS 817Y002・722Y001・121Y002・121Y004、金融投資協会 銀行債 AAA 1・3年、貯蓄銀行中央会 79社 12M商品金利（2027-01-01）、79社 2026.09.30 統一経営開示・FISIS。ROE・ROAは四半期当期純利益×4 ÷ 期末自己資本・総資産で計算した派生指標です。') + '</p>';

    /* 이벤트 */
    byId('fr-target').addEventListener('change', function () { state.target = this.value; renderAll(); });
    byId('fr-rate').addEventListener('change', function () { state.rate = this.value; renderAll(); });
    byId('fr-metric').addEventListener('change', function () { state.metric = this.value; renderAll(); });
    bindSeg('fr-basis', function (v) { state.basis = v; });
    bindSeg('fr-mode', function (v) { state.mode = v; });
    bindSeg('fr-corrtype', function (v) { state.corr = v; });
    bindSeg('fr-lag', function (v) { state.lag = parseInt(v, 10) || 0; });
    var heat = byId('fr-heat');
    heat.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-ind]') : null;
      if (!b) return;
      state.metric = b.getAttribute('data-ind');
      state.lag = parseInt(b.getAttribute('data-lag'), 10) || 0;
      syncControls();
      renderAll();
    });
    var rank = byId('fr-rank');
    function rankActivate(e) {
      var tr = e.target && e.target.closest ? e.target.closest('tr[data-rate]') : null;
      if (!tr) return;
      if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
      if (e.type === 'keydown') e.preventDefault();
      state.rate = tr.getAttribute('data-rate');
      state.metric = tr.getAttribute('data-ind');
      syncControls();
      renderAll();
    }
    rank.addEventListener('click', rankActivate);
    rank.addEventListener('keydown', rankActivate);
    builtLang.corr = langKey();
  }

  function bindSeg(id, setter) {
    var host = byId(id);
    if (!host) return;
    host.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-val]') : null;
      if (!b) return;
      setter(b.getAttribute('data-val'));
      host.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      renderAll();
    });
  }

  function syncControls() {
    var t = byId('fr-target'), r = byId('fr-rate'), m = byId('fr-metric');
    if (t) t.value = state.target;
    if (r) r.value = state.rate;
    if (m) m.value = state.metric;
    function press(id, val) {
      var host = byId(id); if (!host) return;
      host.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-val')) === String(val) ? 'true' : 'false'); });
    }
    press('fr-basis', state.basis);
    press('fr-mode', state.mode);
    press('fr-corrtype', state.corr);
    press('fr-lag', state.lag);
  }

  /* ---------- KPI ---------- */
  function renderKpis() {
    var host = byId('fr-kpis'); if (!host) return;
    var st = currentStats();
    var ind = IND_BY[state.metric], ri = D.rateById[state.rate];
    var last = st.pts.length ? st.pts[st.pts.length - 1] : null;
    var vSel = selValue(st);
    var isDiff = state.mode === 'diff';
    var lagTxt = T('시차 ' + state.lag + '분기', 'ラグ' + state.lag + '四半期');
    var firstQ = st.pts.length ? st.pts[0].q : '–';
    var html = '';
    html += '<div class="mr-kpi"><div class="l">' + T('피어슨 r', 'ピアソン r') + '</div><div class="v">' + fSigned(st.r, 2) + '</div><div class="s">' + esc(strengthWord(st.r)) + '</div></div>';
    html += '<div class="mr-kpi"><div class="l">' + T('스피어만 ρ', 'スピアマン ρ') + '</div><div class="v">' + fSigned(st.rho, 2) + '</div><div class="s">' + T('순위 기준 상관', '順位ベースの相関') + '</div></div>';
    html += '<div class="mr-kpi"><div class="l">' + T('표본 수 N', '標本数 N') + '</div><div class="v">' + st.n + '<small>' + T('쌍', 'ペア') + '</small></div><div class="s">' + esc(firstQ.slice(2).replace('-', '.') + '~' + (st.pts.length ? st.pts[st.pts.length - 1].q.slice(2).replace('-', '.') : '–') + ' · ' + lagTxt) + '</div></div>';
    html += '<div class="mr-kpi"><div class="l">' + T('최신 쌍 값', '最新ペア値') + '</div><div class="v" style="font-size:15px">' + (last ? esc(fmtIndVal(ind, last.y, isDiff)) : '–') + '</div><div class="s">' + (last ? esc(rateShort(ri) + ' ' + (isDiff ? fmtDeltaRate(last.x) : fmtRateVal(last.x)) + ' (' + last.q.replace('-', '.') + ')') : '–') + '</div></div>';
    host.innerHTML = html;
    var note = byId('fr-kpi-note');
    if (note) {
      note.textContent = T('선택 상관계수: ', '選択相関係数：') + corrTypeLabel(state.corr) + ' · ' + modeLabel(state.mode) + ' · ' + basisLabel(state.basis) + ' · ' + targetLabel() + ' · ' + rateLabel(ri) + ' ↔ ' + indLabel(ind) + ' · ' + lagTxt +
        T('. 표본 수 N은 결측을 제외한 실제 쌍 수이며 값이 없는 칸은 보간하지 않았습니다.', '。標本数Nは欠測を除いた実際のペア数で、欠測値は補間していません。');
    }
  }

  /* ---------- SVG 공통 ---------- */
  function svgText(x, y, txt, cls, anchor, extra) {
    return '<text x="' + (Math.round(x * 10) / 10) + '" y="' + (Math.round(y * 10) / 10) + '"' + (cls ? ' class="' + cls + '"' : '') +
      (anchor ? ' text-anchor="' + anchor + '"' : '') + (extra ? ' ' + extra : '') + '>' + esc(txt) + '</text>';
  }

  function drawOverlay() {
    var wrap = byId('fr-overlay-wrap'), svg = byId('fr-overlay');
    if (!wrap || !svg) return;
    hideTipEl('fr-overlay-tip');
    var W = Math.round(wrap.clientWidth);
    if (!W) return;
    var narrow = W < 520;
    var H = narrow ? 300 : 320;
    var mg = { l: narrow ? 46 : 56, r: narrow ? 44 : 60, t: 20, b: narrow ? 46 : 34 };
    var pw = W - mg.l - mg.r, ph = H - mg.t - mg.b;
    var qs = quarters(), n = qs.length;
    var ind = IND_BY[state.metric], ri = D.rateById[state.rate];
    var isDiff = state.mode === 'diff';
    var pts = currentPairs();
    var X = function (ti) { return mg.l + (n > 1 ? ti / (n - 1) : 0.5) * pw; };
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    if (pts.length < 2) {
      svg.innerHTML = svgText(W / 2, H / 2, T('표본이 부족해 그릴 수 없습니다', '標本不足のため描画できません'), 'mr-tick', 'middle');
      wrap.onpointermove = null; wrap.onpointerdown = null; wrap.onpointerleave = null;
      return;
    }
    var xv = pts.map(function (p) { return p.x; }), yv = pts.map(function (p) { return p.y; });
    var bR = niceBounds(Math.min.apply(null, xv), Math.max.apply(null, xv), narrow ? 3 : 4);
    var bI = niceBounds(Math.min.apply(null, yv), Math.max.apply(null, yv), narrow ? 3 : 4);
    var YL = function (v) { return mg.t + (bR.max - v) / (bR.max - bR.min) * ph; };
    var YR = function (v) { return mg.t + (bI.max - v) / (bI.max - bI.min) * ph; };
    var s = '';
    /* 가로 그리드 + 왼쪽 눈금(금리) */
    bR.ticks.forEach(function (v) {
      var y = YL(v);
      s += '<line class="mr-grid" x1="' + mg.l + '" y1="' + y.toFixed(1) + '" x2="' + (W - mg.r) + '" y2="' + y.toFixed(1) + '"/>';
      s += svgText(mg.l - 5, y + 3.5, fmtTick(v, bR.step), 'mr-tick', 'end');
    });
    /* 오른쪽 눈금(지표) */
    bI.ticks.forEach(function (v) {
      var y = YR(v);
      if (y < mg.t - 1 || y > mg.t + ph + 1) return;
      s += svgText(W - mg.r + 5, y + 3.5, ind.amount ? fmtTick(v, bI.step) : fmtTick(v, bI.step), 'mr-tick', 'start');
    });
    /* 축 제목 */
    s += svgText(mg.l, 12, (isDiff ? 'Δ' : '') + rateShort(ri) + ' (' + (isDiff ? '%p' : '%') + ')', 'mr-tick', 'start', 'style="fill:#1d4ed8;font-weight:800"');
    s += svgText(W - mg.r, 12, (isDiff ? 'Δ' : '') + metricShort(ind) + ' (' + (isDiff && !ind.amount ? '%p' : indUnit(ind)) + ')', 'mr-tick', 'end', 'style="fill:#ea580c;font-weight:800"');
    /* 0선(변화 모드) */
    if (isDiff && bR.min < 0 && bR.max > 0) {
      s += '<line class="mr-zero" x1="' + mg.l + '" y1="' + YL(0).toFixed(1) + '" x2="' + (W - mg.r) + '" y2="' + YL(0).toFixed(1) + '" style="stroke:#94a3b8;stroke-dasharray:4 4;stroke-width:1.2"/>';
    }
    /* x축 눈금 */
    qs.forEach(function (q, i) {
      var x = X(i);
      var lab = q.slice(2).replace('-', '.');
      if (narrow) {
        s += '<line x1="' + x.toFixed(1) + '" y1="' + (mg.t + ph) + '" x2="' + x.toFixed(1) + '" y2="' + (mg.t + ph + 4) + '" stroke="#cfdae8"/>';
        s += '<text class="mr-tick" x="' + x.toFixed(1) + '" y="' + (mg.t + ph + 14) + '" text-anchor="end" transform="rotate(-42 ' + x.toFixed(1) + ' ' + (mg.t + ph + 14) + ')">' + esc(lab) + '</text>';
      } else {
        s += svgText(x, H - 8, lab, 'mr-tick', 'middle');
      }
    });
    /* 선분 경로 */
    function pathFor(fn) {
      var d = '', prev = null;
      pts.forEach(function (p) {
        var x = X(p.ti), y = fn(p);
        if (prev !== null && p.ti === prev + 1) d += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
        else d += ' M' + x.toFixed(1) + ' ' + y.toFixed(1);
        prev = p.ti;
      });
      return d.trim();
    }
    s += '<path d="' + pathFor(function (p) { return YL(p.x); }) + '" fill="none" stroke="#1d4ed8" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
    s += '<path d="' + pathFor(function (p) { return YR(p.y); }) + '" fill="none" stroke="#ea580c" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
    pts.forEach(function (p, idx) {
      var last = idx === pts.length - 1;
      var xr = X(p.ti), yr = YL(p.x), yi = YR(p.y);
      s += '<circle cx="' + xr.toFixed(1) + '" cy="' + yr.toFixed(1) + '" r="' + (last ? 4.4 : 3.2) + '" fill="' + (last ? '#1d4ed8' : '#fff') + '" stroke="#1d4ed8" stroke-width="2"/>';
      s += '<circle cx="' + xr.toFixed(1) + '" cy="' + yi.toFixed(1) + '" r="' + (last ? 4.4 : 3.2) + '" fill="' + (last ? '#ea580c' : '#fff') + '" stroke="#ea580c" stroke-width="2"/>';
    });
    svg.innerHTML = s;
    svg.setAttribute('aria-label', rateLabel(ri) + ' ' + T('와 ', 'と ') + indLabel(ind) + ' ' + T('시계열 오버레이', '時系列オーバーレイ'));

    /* 범례 */
    var lg = byId('fr-overlay-legend');
    if (lg) {
      lg.innerHTML = '<span class="lg"><i style="background:#1d4ed8"></i>' + esc(rateLabel(ri)) + ' <small>(' + basisLabel(state.basis) + (state.lag ? ', t−' + state.lag : '') + ')</small></span>' +
        '<span class="lg"><i style="background:#ea580c"></i>' + esc(indLabel(ind)) + ' <small>(' + esc(targetLabel()) + ', ' + T('지표 t', '指標 t') + ')</small></span>';
    }

    /* 호버·탭 툴팁 */
    var tip = byId('fr-overlay-tip');
    function showAt(ev, tap) {
      var rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      var px = (ev.clientX - rect.left) * (W / rect.width);
      var best = null, bd = 1e18;
      pts.forEach(function (p) { var d = Math.abs(X(p.ti) - px); if (d < bd) { bd = d; best = p; } });
      if (!best) return;
      /* 같은 분기 지점을 한 번 더 누르면 닫는다(터치·PC 클릭). */
      if (tap && TIP_KEYS['fr-overlay-tip'] === best.q && tipIsOpen('fr-overlay-tip')) { hideTipEl('fr-overlay-tip'); return; }
      var html = '<div class="t-date">' + esc(best.q.replace('-', '.')) + ' · ' + esc(T('시차 ' + state.lag + '분기', 'ラグ' + state.lag + '四半期')) + '</div>' +
        tipRow('#1d4ed8', (isDiff ? 'Δ' : '') + rateShort(ri) + ' (' + best.rq.replace('-', '.') + ')', isDiff ? fmtDeltaRate(best.x) : fmtRateVal(best.x)) +
        tipRow('#ea580c', (isDiff ? 'Δ' : '') + metricShort(ind) + ' (' + best.q.replace('-', '.') + ')', fmtIndVal(ind, best.y, isDiff));
      TIP_KEYS['fr-overlay-tip'] = best.q;
      showTip(tip, wrap, html, ev.clientX, ev.clientY);
    }
    wrap.onpointermove = function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && !e.pressure) return; showAt(e, false); };
    wrap.onpointerdown = function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; showAt(e, true); };
    wrap.onpointerleave = function (e) { if (e.pointerType === 'mouse') hideTipEl('fr-overlay-tip'); };
  }

  function drawScatter() {
    var wrap = byId('fr-scatter-wrap'), svg = byId('fr-scatter');
    if (!wrap || !svg) return;
    hideTipEl('fr-scatter-tip');
    var W = Math.round(wrap.clientWidth);
    if (!W) return;
    var narrow = W < 520;
    var H = narrow ? 290 : 320;
    var mg = { l: narrow ? 46 : 54, r: 14, t: 20, b: narrow ? 40 : 34 };
    var pw = W - mg.l - mg.r, ph = H - mg.t - mg.b;
    var ind = IND_BY[state.metric], ri = D.rateById[state.rate];
    var isDiff = state.mode === 'diff';
    var pts = currentPairs();
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    if (pts.length < 2) {
      svg.innerHTML = svgText(W / 2, H / 2, T('표본이 부족해 그릴 수 없습니다', '標本不足のため描画できません'), 'mr-tick', 'middle');
      wrap.onpointermove = null; wrap.onpointerdown = null; wrap.onpointerleave = null;
      return;
    }
    var xv = pts.map(function (p) { return p.x; }), yv = pts.map(function (p) { return p.y; });
    var bX = niceBounds(Math.min.apply(null, xv), Math.max.apply(null, xv), narrow ? 3 : 4);
    var bY = niceBounds(Math.min.apply(null, yv), Math.max.apply(null, yv), narrow ? 3 : 4);
    var X = function (v) { return mg.l + (v - bX.min) / (bX.max - bX.min) * pw; };
    var Y = function (v) { return mg.t + (bY.max - v) / (bY.max - bY.min) * ph; };
    var s = '';
    bX.ticks.forEach(function (v) {
      var x = X(v);
      if (x < mg.l - 1 || x > mg.l + pw + 1) return;
      s += '<line class="mr-grid-v" x1="' + x.toFixed(1) + '" y1="' + mg.t + '" x2="' + x.toFixed(1) + '" y2="' + (mg.t + ph) + '"/>';
      s += svgText(x, H - (narrow ? 22 : 10), fmtTick(v, bX.step), 'mr-tick', 'middle');
    });
    bY.ticks.forEach(function (v) {
      var y = Y(v);
      if (y < mg.t - 1 || y > mg.t + ph + 1) return;
      s += '<line class="mr-grid" x1="' + mg.l + '" y1="' + y.toFixed(1) + '" x2="' + (mg.l + pw) + '" y2="' + y.toFixed(1) + '"/>';
      s += svgText(mg.l - 5, y + 3.5, fmtTick(v, bY.step), 'mr-tick', 'end');
    });
    s += svgText(mg.l, 12, (isDiff ? 'Δ' : '') + rateShort(ri) + ' (' + (isDiff ? '%p' : '%') + ')', 'mr-tick', 'start', 'style="fill:#1d4ed8;font-weight:800"');
    s += svgText(mg.l + pw, 12, (isDiff ? 'Δ' : '') + metricShort(ind) + ' (' + (isDiff && !ind.amount ? '%p' : indUnit(ind)) + ')', 'mr-tick', 'end', 'style="fill:#ea580c;font-weight:800"');
    /* OLS 추세선 */
    var st = statsFromPts(pts);
    if (isNum(st.slope)) {
      var x1 = bX.min, x2 = bX.max;
      var y1 = st.intercept + st.slope * x1, y2 = st.intercept + st.slope * x2;
      var clampY = function (v) { return Math.max(mg.t, Math.min(mg.t + ph, Y(v))); };
      s += '<line x1="' + X(x1).toFixed(1) + '" y1="' + clampY(y1).toFixed(1) + '" x2="' + X(x2).toFixed(1) + '" y2="' + clampY(y2).toFixed(1) + '" stroke="#475569" stroke-width="1.6" stroke-dasharray="6 4"/>';
    }
    var ptsPx = [];
    pts.forEach(function (p, i) {
      var cx = X(p.x), cy = Y(p.y);
      ptsPx.push({ p: p, cx: cx, cy: cy });
      var last = i === pts.length - 1;
      s += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (last ? 5.2 : 4.2) + '" fill="' + (last ? '#ea580c' : '#0d9488') + '" stroke="#fff" stroke-width="1.4"/>';
      if (narrow || last || i === 0) {
        s += svgText(cx + (last ? -6 : 6), cy + (last ? -8 : -6), p.q.slice(2).replace('-', '.'), 'mr-tick', last ? 'end' : 'start', 'style="font-size:9.5px"');
      }
    });
    svg.innerHTML = s;
    svg.setAttribute('aria-label', rateLabel(ri) + ' ' + T('대 ', '対 ') + indLabel(ind) + ' ' + T('산점도', '散布図'));

    var lg = byId('fr-scatter-legend');
    if (lg) {
      lg.innerHTML = '<span class="lg"><i style="background:#0d9488"></i>' + T('분기별 쌍 ', '四半期別ペア ') + pts.length + T('개', '点') + '</span>' +
        '<span class="lg"><i class="dash" style="color:#475569"></i>' + T('OLS 추세선', 'OLS回帰直線') + '</span>' +
        '<span class="lg"><small>' + T('r²=', 'r²=') + fNum(st.r2, 2) + ' · ' + T('기울기=', '傾き=') + fNum(st.slope, 3) + '</small></span>';
    }

    var tip = byId('fr-scatter-tip');
    function showAt(ev, tap) {
      var rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      var px = (ev.clientX - rect.left) * (W / rect.width), py = (ev.clientY - rect.top) * (H / rect.height);
      var best = null, bd = 1e18;
      ptsPx.forEach(function (o) { var d = (o.cx - px) * (o.cx - px) + (o.cy - py) * (o.cy - py); if (d < bd) { bd = d; best = o; } });
      if (!best) return;
      var p = best.p;
      /* 같은 분기 점을 한 번 더 누르면 닫는다(터치·PC 클릭). */
      if (tap && TIP_KEYS['fr-scatter-tip'] === p.q && tipIsOpen('fr-scatter-tip')) { hideTipEl('fr-scatter-tip'); return; }
      var html = '<div class="t-date">' + esc(p.q.replace('-', '.')) + ' · ' + esc(T('시차 ' + state.lag + '분기', 'ラグ' + state.lag + '四半期')) + '</div>' +
        tipRow('#1d4ed8', (isDiff ? 'Δ' : '') + rateShort(ri) + ' (' + p.rq.replace('-', '.') + ')', isDiff ? fmtDeltaRate(p.x) : fmtRateVal(p.x)) +
        tipRow('#ea580c', (isDiff ? 'Δ' : '') + metricShort(ind) + ' (' + p.q.replace('-', '.') + ')', fmtIndVal(ind, p.y, isDiff));
      TIP_KEYS['fr-scatter-tip'] = p.q;
      showTip(tip, wrap, html, ev.clientX, ev.clientY);
    }
    wrap.onpointermove = function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && !e.pressure) return; showAt(e, false); };
    wrap.onpointerdown = function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; showAt(e, true); };
    wrap.onpointerleave = function (e) { if (e.pointerType === 'mouse') hideTipEl('fr-scatter-tip'); };
  }

  /* ---------- 히트맵 ---------- */
  function renderHeat() {
    var tbl = byId('fr-heat'); if (!tbl) return;
    var ri = D.rateById[state.rate];
    var sub = byId('fr-heat-sub');
    if (sub) sub.textContent = rateLabel(ri) + ' · ' + targetLabel() + ' · ' + basisLabel(state.basis) + ' · ' + modeLabel(state.mode) + ' · ' + corrTypeLabel(state.corr) + ' ' + T('상관계수, 시차 0~4분기', '相関係数、ラグ0〜4四半期');
    var nByLag = [];
    for (var k = 0; k <= 4; k++) nByLag.push(statsFor(state.rate, state.metric, k, state.basis, state.mode, state.target).n);
    var h = '<thead><tr><th class="l">' + T('경영지표', '経営指標') + '</th>';
    for (k = 0; k <= 4; k++) {
      h += '<th' + (k === state.lag ? ' class="sel"' : '') + '>' + T('시차 ' + k, 'ラグ' + k) + '<small>N=' + nByLag[k] + '</small></th>';
    }
    h += '</tr></thead><tbody>';
    IND.forEach(function (ind) {
      h += '<tr' + (ind.id === state.metric ? ' class="selrow"' : '') + '><th class="l">' + esc(indLabel(ind)) + '<small>' + esc(indUnit(ind)) + (ind.derived ? ' · ' + T('파생', '派生') : '') + '</small></th>';
      for (var lag = 0; lag <= 4; lag++) {
        var st = statsFor(state.rate, ind.id, lag, state.basis, state.mode, state.target);
        var v = selValue(st);
        var bg = '#f8fafc', fg = '#475569', txt = '–';
        if (isNum(v)) {
          var a = Math.min(0.82, 0.10 + Math.abs(v) * 0.72);
          bg = v >= 0 ? 'rgba(180,35,24,' + a.toFixed(2) + ')' : 'rgba(29,78,216,' + a.toFixed(2) + ')';
          fg = Math.abs(v) > 0.52 ? '#ffffff' : '#0b1528';
          txt = fSigned(v, 2);
        }
        var sel = (ind.id === state.metric && lag === state.lag);
        var aria = indLabel(ind) + ' × ' + rateLabel(ri) + ' ' + T('시차 ', 'ラグ') + lag + ' — ' + corrTypeLabel(state.corr) + ' ' + txt + ', N=' + st.n;
        h += '<td class="cell' + (sel ? ' sel' : '') + '" style="background:' + bg + ';color:' + fg + '">' +
          '<button type="button" data-ind="' + escAttr(ind.id) + '" data-lag="' + lag + '" aria-label="' + escAttr(aria) + '" title="' + escAttr(aria) + '">' + txt + '</button></td>';
      }
      h += '</tr>';
    });
    h += '</tbody>';
    tbl.innerHTML = h;
  }

  /* ---------- 순위표 ---------- */
  function renderRank() {
    var tbl = byId('fr-rank'); if (!tbl) return;
    var sub = byId('fr-rank-sub');
    var stt = state;
    var rows = [];
    DATA.rateIndicators.forEach(function (ri) {
      IND.forEach(function (ind) {
        var s0 = statsFor(ri.id, ind.id, stt.lag, stt.basis, stt.mode, stt.target);
        var cur = selValue(s0);
        var peakLag = stt.lag, peakVal = cur;
        for (var k = 0; k <= 4; k++) {
          if (k === stt.lag) continue;
          var sk = statsFor(ri.id, ind.id, k, stt.basis, stt.mode, stt.target);
          var vk = selValue(sk);
          if (isNum(vk) && (!isNum(peakVal) || Math.abs(vk) > Math.abs(peakVal))) { peakVal = vk; peakLag = k; }
        }
        rows.push({ ri: ri, ind: ind, r: s0.r, rho: s0.rho, n: s0.n, cur: cur, peakLag: peakLag, peakVal: peakVal });
      });
    });
    rows.sort(function (a, b) {
      var av = isNum(a.cur) ? Math.abs(a.cur) : -1, bv = isNum(b.cur) ? Math.abs(b.cur) : -1;
      return bv - av;
    });
    var top = rows.slice(0, 20);
    if (sub) sub.textContent = T('시차 ' + stt.lag + '분기', 'ラグ' + stt.lag + '四半期') + ' · ' + targetLabel() + ' · ' + basisLabel(stt.basis) + ' · ' + modeLabel(stt.mode) + ' · ' + T('선택 상관계수(' + corrTypeLabel(stt.corr) + ') |r| 상위 20쌍', '選択相関係数(' + corrTypeLabel(stt.corr) + ') |r| 上位20ペア');
    var h = '<thead><tr><th>' + T('순위', '順位') + '</th><th>' + T('금리 지표', '金利指標') + '</th><th>' + T('경영지표', '経営指標') + '</th><th>' + T('피어슨 r', 'ピアソン r') + '</th><th>' + T('스피어만 ρ', 'スピアマン ρ') + '</th><th>N</th><th>' + T('피크 시차', 'ピークラグ') + '</th></tr></thead><tbody>';
    top.forEach(function (row, i) {
      var sel = row.ri.id === stt.rate && row.ind.id === stt.metric;
      var rowAria = rateLabel(row.ri) + ' × ' + indLabel(row.ind) + ' ' + T('시차 ', 'ラグ ') + stt.lag + ' — ' + T('피어슨 ', 'ピアソン ') + fSigned(row.r, 2) + ', ' + T('스피어만 ', 'スピアマン ') + fSigned(row.rho, 2);
      h += '<tr data-rate="' + escAttr(row.ri.id) + '" data-ind="' + escAttr(row.ind.id) + '" tabindex="0" role="button"' + (sel ? ' class="selrow"' : '') + ' aria-label="' + escAttr(rowAria) + '">' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + esc(rateLabel(row.ri)) + '</td>' +
        '<td>' + esc(indLabel(row.ind)) + '<small>' + esc(targetLabel()) + '</small></td>' +
        '<td' + (Math.abs(row.r) >= 0.7 ? ' style="font-weight:800"' : '') + '>' + fSigned(row.r, 2) + '</td>' +
        '<td>' + fSigned(row.rho, 2) + '</td>' +
        '<td>' + row.n + '</td>' +
        '<td>' + T('시차 ' + row.peakLag, 'ラグ' + row.peakLag) + ' <small>(' + fSigned(row.peakVal, 2) + ')</small></td></tr>';
    });
    h += '</tbody>';
    tbl.innerHTML = h;
  }

  function renderAll() {
    if (!mounted || !D || typeof TS === 'undefined') return;
    var root = byId('fr-root');
    if (!root || !byId('fr-kpis')) return;
    renderCorrInsight();
    renderKpis();
    drawOverlay();
    drawScatter();
    renderHeat();
    renderRank();
  }

  /* =====================================================================
     시뮬레이터 금리 시나리오 연동 UI
     ===================================================================== */
  function getSimVals() {
    var on = byId('sim-rate-on');
    return {
      on: !!(on && on.getAttribute('aria-pressed') === 'true'),
      bp: parseFloat((byId('sim-rate-bp') || {}).value) || 0,
      ptDep: parseFloat((byId('sim-pt-dep') || {}).value),
      ptLoan: parseFloat((byId('sim-pt-loan') || {}).value) || 0,
      reset: parseFloat((byId('sim-reset') || {}).value)
    };
  }

  function buildSimUI(preserve) {
    var box = byId('fr-sim-rate');
    if (!box || !DATA) return;
    var prev = preserve ? getSimVals() : null;
    var defDep = Math.round(DATA.passThrough.defaultDep * 1000) / 10; // 63.1
    var defBank = Math.round(DATA.passThrough.bank['6'].cum * 1000) / 10; // 57.5
    var v = prev || { on: false, bp: 0, ptDep: defDep, ptLoan: 0, reset: 100 };
    if (!isNum(v.ptDep)) v.ptDep = defDep;
    if (!isNum(v.reset)) v.reset = 100;
    box.innerHTML =
      '<div class="fr-sim-head">' +
        '<button type="button" class="fr-sim-toggle" id="sim-rate-on" aria-pressed="' + (v.on ? 'true' : 'false') + '">' + T('금리 시나리오 연동', '金利シナリオ連動') + '</button>' +
        '<span class="fr-sim-state" id="sim-rate-state"></span>' +
      '</div>' +
      '<div class="fr-sim-body" id="fr-sim-rate-ctl"' + (v.on ? '' : ' hidden') + '>' +
        '<div class="sim-ctrl">' +
          '<div class="row"><span class="lb">' + T('⑤ 기준금리 변동 가정', '⑤ 基準金利変動の仮定') + '</span><span class="vv" id="sim-v-rate-bp"></span></div>' +
          '<p class="hint">' + T('기준금리 인상(+)/인하(−) 가정 (기본 0bp · −100 ~ +100bp)', '基準金利の引上（＋）／引下（−）仮定（基本0bp・−100〜＋100bp）') + '</p>' +
          '<input type="range" class="sim-range" id="sim-rate-bp" min="-100" max="100" step="5" value="' + v.bp + '" aria-label="' + escAttr(T('기준금리 변동 가정(bp)', '基準金利変動の仮定(bp)')) + '">' +
          '<div class="sim-presets fr-sim-presets" id="fr-rate-presets" role="group" aria-label="' + escAttr(T('금리 시나리오 프리셋', '金利シナリオのプリセット')) + '">' +
            '<button type="button" data-bp="0">' + T('동결', '凍結') + '</button>' +
            '<button type="button" data-bp="-25">−25bp</button>' +
            '<button type="button" data-bp="-50">−50bp</button>' +
            '<button type="button" data-bp="25">+25bp</button>' +
            '<button type="button" data-bp="50">+50bp</button>' +
          '</div>' +
        '</div>' +
        '<div class="sim-ctrl">' +
          '<div class="row"><span class="lb">' + T('⑥ 수신금리 전가율', '⑥ 預金金利の転嫁率') + '</span><span class="vv" id="sim-v-pt-dep"></span></div>' +
          '<p class="hint">' + T('기준금리 변동이 수신금리에 반영되는 비율 — 저축은행 DL K=6 실측 63.1% (은행 57.5%) · 0~150%', '基準金利変動が預金金利へ反映される比率 — 貯蓄銀行 DL K=6 実測 63.1%（銀行 57.5%）・0〜150%') + '</p>' +
          '<input type="range" class="sim-range" id="sim-pt-dep" min="0" max="150" step="0.1" value="' + v.ptDep + '" aria-label="' + escAttr(T('수신금리 전가율(%)', '預金金利転嫁率(%)')) + '">' +
          '<div class="sim-presets fr-sim-presets" id="fr-pt-presets" role="group" aria-label="' + escAttr(T('수신 전가율 참고값', '預金転嫁率の参考値')) + '">' +
            '<button type="button" data-pt="' + defDep + '">' + T('DL K=6 ', 'DL K=6 ') + defDep + '%</button>' +
            '<button type="button" data-pt="' + defBank + '">' + T('은행 K=6 ', '銀行 K=6 ') + defBank + '%</button>' +
            '<button type="button" data-pt="0">0%</button>' +
          '</div>' +
        '</div>' +
        '<div class="sim-ctrl">' +
          '<div class="row"><span class="lb">' + T('⑦ 여신금리 전가율', '⑦ 貸出金利の転嫁率') + '</span><span class="vv" id="sim-v-pt-loan"></span></div>' +
          '<p class="hint">' + T('공시에 대출금리 전가율이 없어 가정값(기본 0%) — 올리면 이자수익 변화가 함께 반영됩니다', '開示に貸出金利転嫁率がないため仮定値（基本0%）— 上げると利息収益の変化も反映されます') + '</p>' +
          '<input type="range" class="sim-range" id="sim-pt-loan" min="0" max="150" step="0.1" value="' + v.ptLoan + '" aria-label="' + escAttr(T('여신금리 전가율(%)', '貸出金利転嫁率(%)')) + '">' +
        '</div>' +
        '<div class="sim-ctrl">' +
          '<div class="row"><span class="lb">' + T('⑧ 금리 재설정 비중', '⑧ 金利リセット比率') + '</span><span class="vv" id="sim-v-reset"></span></div>' +
          '<p class="hint">' + T('연내 금리 재가격 비중 가정 (기본 100% · 0~100%) — 만기 구조·고정금리 비중 대용', '年内の金利再設定比率の仮定（基本100%・0〜100%）— 満期構造・固定金利比率の代替') + '</p>' +
          '<input type="range" class="sim-range" id="sim-reset" min="0" max="100" step="5" value="' + v.reset + '" aria-label="' + escAttr(T('금리 재설정 비중(%)', '金利リセット比率(%)')) + '">' +
        '</div>' +
      '</div>';

    var onBtn = byId('sim-rate-on');
    onBtn.addEventListener('click', function () {
      var on = onBtn.getAttribute('aria-pressed') !== 'true';
      onBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      byId('fr-sim-rate-ctl').hidden = !on;
      callRenderSim();
    });
    ['sim-rate-bp', 'sim-pt-dep', 'sim-pt-loan', 'sim-reset'].forEach(function (id) {
      var el = byId(id);
      if (el) el.addEventListener('input', function () { syncSimPresets(); callRenderSim(); });
    });
    var rp = byId('fr-rate-presets');
    if (rp) rp.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-bp]') : null;
      if (!b) return;
      byId('sim-rate-bp').value = b.getAttribute('data-bp');
      syncSimPresets();
      callRenderSim();
    });
    var pp = byId('fr-pt-presets');
    if (pp) pp.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-pt]') : null;
      if (!b) return;
      byId('sim-pt-dep').value = b.getAttribute('data-pt');
      syncSimPresets();
      callRenderSim();
    });
    builtLang.sim = langKey();
    syncSimPresets();
  }

  function callRenderSim() {
    try { if (typeof window.renderSim === 'function') window.renderSim(); } catch (e) {}
  }

  function syncSimPresets() {
    var bpEl = byId('sim-rate-bp'), depEl = byId('sim-pt-dep');
    if (!bpEl) return;
    var bp = parseFloat(bpEl.value) || 0;
    var rp = byId('fr-rate-presets');
    if (rp) rp.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', parseFloat(b.getAttribute('data-bp')) === bp ? 'true' : 'false'); });
    var dep = parseFloat(depEl.value);
    var pp = byId('fr-pt-presets');
    if (pp) pp.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', Math.abs(parseFloat(b.getAttribute('data-pt')) - dep) < 0.05 ? 'true' : 'false'); });
  }

  function ensureSimUI() {
    var box = byId('fr-sim-rate');
    if (!box || !DATA) return;
    if (!byId('sim-rate-on') || builtLang.sim !== langKey()) buildSimUI(!!byId('sim-rate-on'));
  }

  function simInsight(b, s, c) {
    var R = DATA.latest.rates, prod = DATA.latest.productSb12m;
    var bankName = shortOf(b.name);
    var lines = [];
    var L1 = (isJa()
      ? '基準銀行 ' + bankName + ' · 基準四半期 2026.09 開示の年間換算 ' + fInt(c.base) + '億ウォン · 基準金利 ' + fNum(R.bok.value, 2) + '%（' + R.bok.date + ' ' + fBp(R.bok.eventBp, 0) + '）· 国債3年 ' + fNum(R.ktb3.value, 3) + '%（' + fBp(R.ktb3.chg1mBp, 1) + '・前月比）· 貯蓄銀行 12M 定期預金平均 ' + fNum(prod.avg, 2) + '%（商品79社, ' + prod.date + '）'
      : '기준 은행 ' + bankName + ' · 기준 분기 2026.09 공시의 연환산 ' + fInt(c.base) + '억원 · 기준금리 ' + fNum(R.bok.value, 2) + '%(' + R.bok.date + ' ' + fBp(R.bok.eventBp, 0) + ') · 국고채 3년 ' + fNum(R.ktb3.value, 3) + '%(' + fBp(R.ktb3.chg1mBp, 1) + ', 전월 대비) · 저축은행 12M 정기예금 평균 ' + fNum(prod.avg, 2) + '%(상품 79개사, ' + prod.date + ')');
    lines.push(L1);

    if (!s.rateOn) {
      lines.push(isJa()
        ? '金利シナリオ連動は現在オフです（既存の①〜④要因のみ反映）。オンにすると基準金利変動 × 預金転嫁率（DL K=6 実測 63.1%）で調達金利・利息費用・当期純利益の感応度を計算します。'
        : '금리 시나리오 연동은 현재 꺼짐입니다(기존 ①~④ 요인만 반영). 켜면 기준금리 변동 × 수신 전가율(DL K=6 실측 63.1%)로 조달금리·이자비용·당기순이익 민감도를 계산합니다.');
    } else {
      var pct = c.base ? c.net / Math.abs(c.base) * 100 : null;
      if (Math.abs(s.rateBp) < 0.01) {
        lines.push(isJa()
          ? '基準金利変動 0bp（凍結）シナリオ — 転嫁効果 0億ウォン。プリセット（−25／−50／＋25bp）やスライダーで変動幅を変えると感応度が計算されます。'
          : '기준금리 변동 0bp(동결) 시나리오 — 전가 효과 0억원. 프리셋(−25 / −50 / +25bp)이나 슬라이더로 변동폭을 바꾸면 민감도가 계산됩니다.');
      } else {
        var depTxt = fSigned(c.depRate, 3) + '%p', loanTxt = fSigned(c.loanRate, 3) + '%p';
        var costTxt = (isJa() ? '' : '') + fSigned(c.interestExpense, 0) + (isJa() ? '億ウォン' : '억원');
        var intTxt = fSigned(c.rateNet, 0) + (isJa() ? '億ウォン' : '억원');
        var netTxt = fSigned(c.net, 0) + (isJa() ? '億ウォン' : '억원');
        lines.push(isJa()
          ? '基準金利 ' + fSigned(s.rateBp, 0) + 'bp 仮定 · 預金転嫁率 ' + fNum(s.ptDep, 1) + '% · 貸出転嫁率 ' + fNum(s.ptLoan, 1) + '% · リセット ' + fInt(s.resetPct) + '% → 調達金利 ' + depTxt + '、貸出金利 ' + loanTxt + '、年間利息費用 ' + costTxt + '、純利息利益 ' + intTxt + '、当期純利益 ' + netTxt + '（基準年換算比 ' + (pct == null ? '–' : fSigned(pct, 1) + '%') + '）。'
          : '기준금리 ' + fSigned(s.rateBp, 0) + 'bp 가정 · 수신 전가율 ' + fNum(s.ptDep, 1) + '% · 여신 전가율 ' + fNum(s.ptLoan, 1) + '% · 재설정 ' + fInt(s.resetPct) + '% → 조달금리 ' + depTxt + ', 여신금리 ' + loanTxt + ', 연간 이자비용 ' + costTxt + ', 순이자이익 ' + intTxt + ', 당기순이익 ' + netTxt + '(기준 연환산 대비 ' + (pct == null ? '–' : fSigned(pct, 1) + '%') + ').');
      }
    }
    var pt = DATA.passThrough;
    lines.push(isJa()
      ? '預金転嫁率 ' + fNum(pt.defaultDep * 100, 1) + '% は貯蓄銀行 DL K=6 累積係数 Σβ（' + (pt.cycle ? pt.cycle.from + '〜' + pt.cycle.to : '2021-12〜2026-11') + ' 月別回帰、R² ' + fNum(pt.sb['6'].r2, 2) + '、n=' + pt.sb['6'].n + '）の実測参考値です。貸出転嫁率・リセット比率は開示にない仮定で、実際の満期構造・再設定の時差は反映していません。'
      : '수신 전가율 ' + fNum(pt.defaultDep * 100, 1) + '%는 저축은행 DL K=6 누적계수 Σβ(' + (pt.cycle ? pt.cycle.from + '~' + pt.cycle.to : '2021-12~2026-11') + ' 월별 회귀, R² ' + fNum(pt.sb['6'].r2, 2) + ', n=' + pt.sb['6'].n + ') 실측 참고값입니다. 여신 전가율·재설정 비중은 공시에 없는 가정이며 실제 만기 구조·재설정 시차는 반영하지 않았습니다.');
    var host = byId('fr-sim-insight');
    if (!host) return;
    host.innerHTML = '<div class="card mr-brief fr-insight">' +
      '<div class="chart-head"><div><h3>' + T('금리·수익성 요약', '金利・収益性サマリー') + ' <span class="tag">' + T('규칙 기반', 'ルールベース') + '</span></h3>' +
      '<p class="chart-sub">' + T('시뮬레이터 입력값과 관측 금리에 맞춰 바로 갱신됩니다', 'シミュレーター入力値と観測金利に合わせて即時に更新されます') + '</p></div></div>' +
      '<ul class="mr-brief-list">' +
      '<li class="mr-brief-item"><div class="mr-brief-top"><span class="mr-tag">' + T('기준·금리 여건', '基準・金利環境') + '</span></div><p>' + esc(lines[0]) + '</p></li>' +
      '<li class="mr-brief-item"><div class="mr-brief-top"><span class="mr-tag ' + (s.rateOn ? 'ok' : '') + '">' + (s.rateOn ? T('시나리오 민감도', 'シナリオ感応度') : T('금리 시나리오', '金利シナリオ')) + '</span></div><p>' + esc(lines[1]) + '</p></li>' +
      '<li class="mr-brief-item"><div class="mr-brief-top"><span class="mr-tag warn">' + T('가정·한계', '仮定・限界') + '</span></div><p>' + esc(lines[2]) + '</p></li>' +
      '</ul></div>';
  }

  function updateSimOutput(s, c, b) {
    if (!DATA) return;
    var vBp = byId('sim-v-rate-bp'), vDep = byId('sim-v-pt-dep'), vLoan = byId('sim-v-pt-loan'), vReset = byId('sim-v-reset');
    if (vBp) vBp.textContent = (Math.abs(s.rateBp) < 0.01 ? '0bp' : fSigned(s.rateBp, 0) + 'bp');
    if (vDep) vDep.textContent = fNum(s.ptDep, 1) + '%';
    if (vLoan) vLoan.textContent = fNum(s.ptLoan, 1) + '%';
    if (vReset) vReset.textContent = fInt(s.resetPct) + '%';
    var stEl = byId('sim-rate-state');
    if (stEl) stEl.textContent = s.rateOn ? T('켜짐 — ⑤~⑧ 금리 요인 반영', 'オン — ⑤〜⑧ 金利要因を反映') : T('꺼짐 — 기존 ①~④ 요인만 반영', 'オフ — 既存の①〜④要因のみ反映');
    syncSimPresets();

    var out = byId('sim-rate-out');
    if (out) {
      if (!s.rateOn) { out.hidden = true; out.innerHTML = ''; }
      else {
        out.hidden = false;
        var unit = T('억원', '億ウォン');
        function cell(lb, val, cls) {
          return '<div class="fr-rate-cell"><div class="k">' + esc(lb) + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + esc(val) + '</div></div>';
        }
        var costCls = c.interestExpense < 0 ? 'good' : c.interestExpense > 0 ? 'bad' : '';
        var incCls = c.interestIncome > 0 ? 'good' : c.interestIncome < 0 ? 'bad' : '';
        var netCls = c.rateNet > 0 ? 'good' : c.rateNet < 0 ? 'bad' : '';
        var scenHtml = '';
        if (typeof window.simCalc === 'function') {
          var sRows = [0, -25, -50, 25, 50].map(function (bp) {
            var c2 = window.simCalc(b, Object.assign({}, s, { rateOn: true, rateBp: bp }));
            return { bp: bp, net: c2.net, newv: c.base + c2.net };
          });
          var zeroNet = sRows[0].net;
          scenHtml = '<div class="cap" style="margin-top:10px">' + T('금리 시나리오별 예상 당기순이익 비교 (현재 ①~④·전가율·재설정 유지)', '金利シナリオ別の予想当期純利益比較（現在の①〜④・転嫁率・リセットを維持）') + '</div>' +
            '<table class="fr-scen"><thead><tr><th>' + T('기준금리 변동', '基準金利変動') + '</th><th>' + T('예상 당기순이익', '予想当期純利益') + '</th><th>' + T('0bp 대비', '0bp比') + '</th></tr></thead><tbody>' +
            sRows.map(function (r) {
              var isCur = Math.abs(r.bp - s.rateBp) < 0.01;
              return '<tr' + (isCur ? ' class="cur"' : '') + '><td>' + (r.bp === 0 ? T('동결 0bp', '凍結 0bp') : fSigned(r.bp, 0) + 'bp') + '</td>' +
                '<td>' + (r.newv < 0 ? '−' : '') + Math.abs(Math.round(r.newv)).toLocaleString('ko-KR') + unit + '</td>' +
                '<td>' + (r.bp === 0 ? '–' : fSigned(r.net - zeroNet, 0) + unit) + '</td></tr>';
            }).join('') + '</tbody></table>';
        }
        out.innerHTML = '<div class="cap">' + T('금리 시나리오 결과 (연간)', '金利シナリオの結果（年間）') + '</div><div class="fr-rate-cells">' +
          cell(T('조달금리 변동', '調達金利変動'), fSigned(c.depRate, 3) + '%p', '') +
          cell(T('여신금리 변동', '貸出金利変動'), fSigned(c.loanRate, 3) + '%p', '') +
          cell(T('연간 이자비용 변화', '年間利息費用の変化'), fSigned(c.interestExpense, 0) + unit, costCls) +
          cell(T('연간 이자수익 변화', '年間利息収益の変化'), fSigned(c.interestIncome, 0) + unit, incCls) +
          cell(T('순이자이익 변화', '純利息利益の変化'), fSigned(c.rateNet, 0) + unit, netCls) +
          '</div>' + scenHtml;
      }
    }
    var foot = byId('sim-rate-foot');
    if (foot) {
      if (!s.rateOn) { foot.hidden = true; foot.innerHTML = ''; }
      else {
        foot.hidden = false;
        var ptf = DATA.passThrough || {}, cyc = ptf.cycle || {}, s6 = (ptf.sb && ptf.sb['6']) || {};
        var perTxt = (cyc.from && cyc.to) ? cyc.from + '~' + cyc.to : '';
        var perTxtJa = (cyc.from && cyc.to) ? cyc.from + '〜' + cyc.to : '';
        var defPct = fNum((ptf.defaultDep != null ? ptf.defaultDep : 0) * 100, 1) + '%';
        foot.innerHTML = '<b>' + T('금리 시나리오 계산식·가정', '金利シナリオの計算式・仮定') + '</b> — ' +
          T('① 조달금리 변동 = 기준금리 변동 가정 × 수신 전가율 × 재설정 비중. ' +
            '② 여신금리 변동 = 기준금리 변동 가정 × 여신 전가율 × 재설정 비중. ' +
            '③ 연간 이자비용 변화 = 총수신(' + fInt(b.fund.dep.tot) + '억원) × 조달금리 변동, 연간 이자수익 변화 = 변화 후 여신 잔액(' + fInt(c.L1) + '억원) × 여신금리 변동. ' +
            '④ 두 변화의 합(순이자이익 변화)을 기존 ①~④ 요인과 함께 세전 손익에 반영하고 같은 실효세율 24.2%를 적용했습니다. ' +
            '⑤ 수신 전가율 기본 ' + defPct + '는 저축은행 DL K=6 실측 누적계수(Σβ, ' + perTxt + ', R² ' + fNum(s6.r2, 2) + ', n=' + s6.n + ')이고, 여신 전가율·재설정 비중은 공개 공시에 없어 가정입니다. 실제 만기 구조·고정금리 비중·금리 재설정 시차·예수금 잔액 변화는 반영하지 않았습니다.',
            '① 調達金利変動＝基準金利変動の仮定 × 預金転嫁率 × リセット比率。' +
            '② 貸出金利変動＝基準金利変動の仮定 × 貸出転嫁率 × リセット比率。' +
            '③ 年間利息費用の変化＝総受信（' + fInt(b.fund.dep.tot) + '億ウォン）× 調達金利変動、年間利息収益の変化＝変化後の与信残高（' + fInt(c.L1) + '億ウォン）× 貸出金利変動。' +
            '④ 二つの変化の合計（純利息利益の変化）を既存の①〜④要因と合わせて税引前損益に反映し、同じ実効税率24.2%を適用しました。' +
            '⑤ 預金転嫁率の基本' + defPct + 'は貯蓄銀行 DL K=6 実測累積係数（Σβ、' + perTxtJa + '、R² ' + fNum(s6.r2, 2) + '、n=' + s6.n + '）で、貸出転嫁率・リセット比率は公開開示にない仮定です。実際の満期構造・固定金利比率・金利再設定の時差・預金残高の変化は反映していません。');
      }
    }
    simInsight(b, s, c);
  }

  /* ---------- show / lang / resize ---------- */
  function show(sub) {
    if (activeSub !== (sub || 'main')) hideAllTips();
    activeSub = sub || 'main';
    if (!mounted || !D) return;
    ensureSimUI();
    if (activeSub === 'corr') {
      if (builtLang.corr !== langKey() || !byId('fr-kpis')) buildCorrPanel();
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { renderAll(); });
      });
    }
  }

  function rerenderForLang() {
    if (!mounted || !D) return;
    if (activeSub === 'corr' && byId('fr-root') && document.getElementById('view-banks') && document.getElementById('view-banks').classList.contains('active')) {
      buildCorrPanel();
      renderAll();
    } else {
      builtLang.corr = '';
    }
    if (byId('fr-sim-rate')) {
      buildSimUI(true);
      callRenderSim();
    } else {
      builtLang.sim = '';
    }
  }

  var globalBound = false;
  function bindGlobal() {
    if (globalBound) return;
    globalBound = true;
    document.addEventListener('click', function (e) {
      var lb = e.target && e.target.closest ? e.target.closest('.lang-btn') : null;
      if (lb) setTimeout(rerenderForLang, 40);
      ['fr-overlay-tip', 'fr-scatter-tip'].forEach(function (id) {
        var t = byId(id);
        if (!t || t.hidden) return;
        var w = t.parentElement;
        if (w && !w.contains(e.target)) hideTipEl(id);
      });
    });
    var rt = 0;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () {
        var sec = document.getElementById('view-banks');
        if (!sec || !sec.classList.contains('active') || !D) return;
        if (activeSub === 'corr') { drawOverlay(); drawScatter(); }
      }, 160);
    });
  }

  function mount() {
    if (mounted && D) return Promise.resolve(window.FinRates);
    return loadData().then(function () {
      prepare();
      mounted = true;
      bindGlobal();
      if (myBankName()) state.target = myBankName();
      ensureSimUI();
      show(activeSub);
      callRenderSim();
      return window.FinRates;
    }).catch(function (e) {
      var msg = T('금리·경영지표 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', '金利・経営指標データを読み込めませんでした。少し後でもう一度お試しください。');
      ['fr-root', 'fr-sim-insight'].forEach(function (id) {
        var el = byId(id);
        if (el && !el.children.length) el.innerHTML = '<p class="sec-desc" style="padding:24px 0;color:#475569;font-weight:600">' + esc(msg) + '</p>';
      });
      throw e;
    });
  }

  window.FinRates = {
    mount: mount,
    show: show,
    ensureSimUI: ensureSimUI,
    updateSimOutput: updateSimOutput,
    get mounted() { return mounted && !!D; },
    setSub: function (s) { activeSub = s || 'main'; },
    /* v113: TS.agg 가 79개사 합계로 바뀔 때 호출 — 14개사 집계로 계산해 둔 시계열 캐시를 비우고 다시 그립니다.
       상관 패널이 아직 만들어지지 않았으면 다음 buildCorrPanel 때 새 값으로 계산됩니다. */
    _invalidate: function () {
      _seriesCache = {};
      try { if (mounted && D && byId('fr-kpis')) renderAll(); } catch (e) {}
    },
    _debug: function () {
      var st = mounted ? currentStats() : null;
      return { ready: !!D, sub: activeSub, state: JSON.parse(JSON.stringify(state)), stats: st ? { n: st.n, r: st.r, rho: st.rho } : null };
    }
  };
})();
