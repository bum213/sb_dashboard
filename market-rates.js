/* 모두의 저축은행 — 시장현황 금리·자금조달 분석 (Market Rate & Funding Intelligence, 1단계)
 * -----------------------------------------------------------------------------
 * · index.html 의 시장현황 탭을 열 때 market-rates.js · market-rates.json 을 1회 지연 로딩합니다.
 * · 시장현황 하위 메뉴: 시장현황 요약(기존) / 금리 통합 추이 / 국고채 수익률 곡선 / 금리 스프레드
 *   + 시장현황 요약 상단의 규칙 기반 시장 브리핑.
 * · 데이터(공개): 한국은행 ECOS 817Y002(시장금리 일별)·722Y001(기준금리)·121Y002·121Y004(수신금리 월별),
 *   금융투자협회 채권정보센터 채권시가평가기준수익률(은행채 AAA 1·3년), 미 연준 FOMC 결정(목표 범위).
 * · 값이 없는 날·만기는 null 로 두며 임의 추정·보간하지 않습니다. LLM·외부 AI API 미사용 — 모든 문장은
 *   관측 수치와 사전에 정한 규칙으로만 만들고, 미래 금리 방향·개별 회사 경영 상태를 단정하지 않습니다.
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.MarketRates) return;

  var DATA_URL = '/market-rates.json';
  var DATA = null;
  var D = null;                 // prepared data helpers
  var mounted = false;

  /* ---------- 정적 정의 ---------- */
  var PERIODS = [
    { id: '1M', label: '1개월', ja: '1ヶ月', months: 1 },
    { id: '3M', label: '3개월', ja: '3ヶ月', months: 3 },
    { id: '6M', label: '6개월', ja: '6ヶ月', months: 6 },
    { id: '1Y', label: '1년', ja: '1年', months: 12 },
    { id: '3Y', label: '3년', ja: '3年', months: 36 },
    { id: '5Y', label: '5년', ja: '5年', months: 60 }
  ];
  var FREQS = [
    { id: 'D', label: '일별', ja: '日別' },
    { id: 'W', label: '주별', ja: '週別' },
    { id: 'M', label: '월별', ja: '月別' }
  ];

  /* 금리 통합 추이 지표 15종 — 색상은 국채금리 5년 추이 모달(v37)과 같은 고대비 계열을 재사용 */
  var INDICATORS = [
    { id: 'bok_base', name: '한국은행 기준금리', ja: '韓国銀行基準金利', short: '한은 기준금리', shortJa: '韓銀基準金利', group: '정책금리', color: '#ea580c', kind: 'step', freq: 'D' },
    { id: 'fed_upper', name: '미국 연준 기준금리(목표범위 상단)', ja: '米連準基準金利（目標範囲上限）', short: '미 연준(상단)', shortJa: '米連準(上限)', group: '정책금리', color: '#1d4ed8', kind: 'step', freq: 'D' },
    { id: 'ktb1', name: '국고채 1년', ja: '国債1年', short: '국고 1년', shortJa: '国債1年', group: '국고채', color: '#0891b2', kind: 'line', freq: 'D' },
    { id: 'ktb3', name: '국고채 3년', ja: '国債3年', short: '국고 3년', shortJa: '国債3年', group: '국고채', color: '#0284c7', kind: 'line', freq: 'D' },
    { id: 'ktb5', name: '국고채 5년', ja: '国債5年', short: '국고 5년', shortJa: '国債5年', group: '국고채', color: '#059669', kind: 'line', freq: 'D' },
    { id: 'ktb10', name: '국고채 10년', ja: '国債10年', short: '국고 10년', shortJa: '国債10年', group: '국고채', color: '#dc2626', kind: 'line', freq: 'D' },
    { id: 'cd91', name: 'CD 91일', ja: 'CD 91日', short: 'CD 91일', shortJa: 'CD 91日', group: '단기시장', color: '#7c3aed', kind: 'line', freq: 'D' },
    { id: 'cp91', name: 'CP 91일', ja: 'CP 91日', short: 'CP 91일', shortJa: 'CP 91日', group: '단기시장', color: '#db2777', kind: 'line', freq: 'D' },
    { id: 'kofr', name: 'KOFR', ja: 'KOFR', short: 'KOFR', shortJa: 'KOFR', group: '단기시장', color: '#ca8a04', kind: 'line', freq: 'D' },
    { id: 'bank_aaa1', name: '은행채 AAA 1년', ja: '銀行債 AAA 1年', short: '은행채 AAA 1년', shortJa: '銀行債 AAA 1年', group: '신용', color: '#4f46e5', kind: 'line', freq: 'D' },
    { id: 'bank_aaa3', name: '은행채 AAA 3년', ja: '銀行債 AAA 3年', short: '은행채 AAA 3년', shortJa: '銀行債 AAA 3年', group: '신용', color: '#9333ea', kind: 'line', freq: 'D' },
    { id: 'corp_aa3', name: '회사채 AA- 3년', ja: '社債 AA- 3年', short: '회사채 AA- 3년', shortJa: '社債 AA- 3年', group: '신용', color: '#b45309', kind: 'line', freq: 'D' },
    { id: 'corp_bbb3', name: '회사채 BBB- 3년', ja: '社債 BBB- 3年', short: '회사채 BBB- 3년', shortJa: '社債 BBB- 3年', group: '신용', color: '#9f1239', kind: 'line', freq: 'D' },
    { id: 'bank_dep12m', name: '은행 12개월 정기예금 평균', ja: '銀行 12ヶ月定期預金 平均', short: '은행 12M 예금', shortJa: '銀行 12M 預金', group: '수신', color: '#0f766e', kind: 'line', freq: 'M' },
    { id: 'sb_dep12m', name: '저축은행 12개월 정기예금 평균', ja: '貯蓄銀行 12ヶ月定期預金 平均', short: '저축은행 12M 예금', shortJa: '貯蓄銀行 12M 預金', group: '수신', color: '#65a30d', kind: 'line', freq: 'M' }
  ];
  var GROUP_ORDER = ['정책금리', '국고채', '단기시장', '신용', '수신'];
  var GROUP_JA = { '정책금리': '政策金利', '국고채': '国債', '단기시장': '短期市場', '신용': '信用', '수신': '受信' };
  var IND = {};
  INDICATORS.forEach(function (x) { IND[x.id] = x; });

  /* 국고채 수익률 곡선 만기 8종 */
  var CURVE_MATS = [
    { y: 1, name: '1년', ja: '1年', id: 'ktb1' },
    { y: 2, name: '2년', ja: '2年', id: 'ktb2' },
    { y: 3, name: '3년', ja: '3年', id: 'ktb3' },
    { y: 5, name: '5년', ja: '5年', id: 'ktb5' },
    { y: 10, name: '10년', ja: '10年', id: 'ktb10' },
    { y: 20, name: '20년', ja: '20年', id: 'ktb20' },
    { y: 30, name: '30년', ja: '30年', id: 'ktb30' },
    { y: 50, name: '50년', ja: '50年', id: 'ktb50' }
  ];
  var BENCHES = [
    { id: 'cur', label: '현재', ja: '現在', color: '#1d4ed8' },
    { id: 'w1', label: '1주 전', ja: '1週間前', color: '#0d9488', days: 7 },
    { id: 'm1', label: '1개월 전', ja: '1ヶ月前', color: '#ea580c', months: 1 },
    { id: 'm3', label: '3개월 전', ja: '3ヶ月前', color: '#9333ea', months: 3 },
    { id: 'y1', label: '1년 전', ja: '1年前', color: '#dc2626', months: 12 },
    { id: 'custom', label: '사용자 지정일', ja: '指定日', color: '#475569', custom: true }
  ];

  /* 금리 스프레드 14종 — 단위 bp (1%p = 100bp) */
  var SPREADS = [
    { id: 'ktb1_bok', group: '정책·시장', short: '국고1Y−한은', label: '국고채 1년 − 한국은행 기준금리', ja: '国債1年 − 韓国銀行基準金利', jaShort: '国債1Y−韓銀', a: 'ktb1', b: 'bok_base', freq: 'D', color: '#0891b2' },
    { id: 'ktb3_bok', group: '정책·시장', short: '국고3Y−한은', label: '국고채 3년 − 한국은행 기준금리', ja: '国債3年 − 韓国銀行基準金利', jaShort: '国債3Y−韓銀', a: 'ktb3', b: 'bok_base', freq: 'D', color: '#0284c7' },
    { id: 'ktb10_bok', group: '정책·시장', short: '국고10Y−한은', label: '국고채 10년 − 한국은행 기준금리', ja: '国債10年 − 韓国銀行基準金利', jaShort: '国債10Y−韓銀', a: 'ktb10', b: 'bok_base', freq: 'D', color: '#dc2626' },
    { id: 'ktb10_ktb3', group: '장단기', short: '10Y−3Y', label: '국고채 10년 − 국고채 3년', ja: '国債10年 − 国債3年', jaShort: '10Y−3Y', a: 'ktb10', b: 'ktb3', freq: 'D', color: '#2563eb' },
    { id: 'ktb10_ktb1', group: '장단기', short: '10Y−1Y', label: '국고채 10년 − 국고채 1년', ja: '国債10年 − 国債1年', jaShort: '10Y−1Y', a: 'ktb10', b: 'ktb1', freq: 'D', color: '#059669' },
    { id: 'ktb30_ktb10', group: '장단기', short: '30Y−10Y', label: '국고채 30년 − 국고채 10년', ja: '国債30年 − 国債10年', jaShort: '30Y−10Y', a: 'ktb30', b: 'ktb10', freq: 'D', color: '#7c3aed' },
    { id: 'corp_aa3_ktb3', group: '신용', short: 'AA- 3Y−국고3Y', label: '회사채 AA- 3년 − 국고채 3년', ja: '社債 AA- 3年 − 国債3年', jaShort: 'AA- 3Y−国債3Y', a: 'corp_aa3', b: 'ktb3', freq: 'D', color: '#ea580c' },
    { id: 'corp_bbb3_ktb3', group: '신용', short: 'BBB- 3Y−국고3Y', label: '회사채 BBB- 3년 − 국고채 3년', ja: '社債 BBB- 3年 − 国債3年', jaShort: 'BBB- 3Y−国債3Y', a: 'corp_bbb3', b: 'ktb3', freq: 'D', color: '#9f1239' },
    { id: 'corp_bbb3_aa3', group: '신용', short: 'BBB-−AA-', label: '회사채 BBB- 3년 − 회사채 AA- 3년', ja: '社債 BBB- 3年 − 社債 AA- 3年', jaShort: 'BBB-−AA-', a: 'corp_bbb3', b: 'corp_aa3', freq: 'D', color: '#b45309' },
    { id: 'bank_aaa1_ktb1', group: '신용', short: '은행AAA1Y−국고1Y', label: '은행채 AAA 1년 − 국고채 1년', ja: '銀行債 AAA 1年 − 国債1年', jaShort: '銀行AAA1Y−国債1Y', a: 'bank_aaa1', b: 'ktb1', freq: 'D', color: '#4f46e5' },
    { id: 'sb_dep_bok', group: '수신', short: '저축은행12M−한은', label: '저축은행 12개월 정기예금 − 한국은행 기준금리', ja: '貯蓄銀行12ヶ月定期預金 − 韓国銀行基準金利', jaShort: '貯蓄12M−韓銀', a: 'sb_dep12m', b: 'bok_base', freq: 'M', color: '#65a30d' },
    { id: 'sb_dep_ktb1', group: '수신', short: '저축은행12M−국고1Y', label: '저축은행 12개월 정기예금 − 국고채 1년', ja: '貯蓄銀行12ヶ月定期預金 − 国債1年', jaShort: '貯蓄12M−国債1Y', a: 'sb_dep12m', b: 'ktb1', freq: 'M', color: '#0f766e' },
    { id: 'sb_dep_bankaaa1', group: '수신', short: '저축은행12M−은행AAA1Y', label: '저축은행 12개월 정기예금 − 은행채 AAA 1년', ja: '貯蓄銀行12ヶ月定期預金 − 銀行債 AAA 1年', jaShort: '貯蓄12M−銀行AAA1Y', a: 'sb_dep12m', b: 'bank_aaa1', freq: 'M', color: '#0d9488' },
    { id: 'sb_dep_bankdep', group: '수신', short: '저축은행12M−은행12M', label: '저축은행 12개월 정기예금 − 은행 12개월 정기예금', ja: '貯蓄銀行12ヶ月定期預金 − 銀行12ヶ月定期預金', jaShort: '貯蓄12M−銀行12M', a: 'sb_dep12m', b: 'bank_dep12m', freq: 'M', color: '#ca8a04' }
  ];
  var SPREAD_GROUPS = ['정책·시장', '장단기', '신용', '수신'];
  var SPREAD_GROUP_JA = { '정책·시장': '政策・市場', '장단기': '長短金利', '信用': '信用', '수신': '受信' };
  var SP = {};
  SPREADS.forEach(function (s) { SP[s.id] = s; });

  /* ---------- 상태 ---------- */
  var state = {
    sub: 'summary',
    rates: { period: '1Y', freq: 'D', selected: { bok_base: true, fed_upper: true, ktb3: true, ktb10: true, bank_aaa1: true, sb_dep12m: true } },
    curve: { bench: { cur: true, w1: false, m1: true, m3: false, y1: true, custom: false }, customDate: '', base: true },
    spread: {
      id: 'ktb10_ktb3', period: '3Y',
      cmp: { ktb10_ktb3: true, corp_aa3_ktb3: true, bank_aaa1_ktb1: true, sb_dep_bankdep: true },
      cmpPeriod: '3Y'
    }
  };
  var rateGeo = null;
  var builtLang = { rates: '', curve: '', spread: '' };
  function langKey() { return isJa() ? 'ja' : 'ko'; }

  /* ---------- 공통 유틸 ---------- */
  function isJa() {
    try {
      if (window.SB_I18N && typeof window.SB_I18N.current === 'function') return window.SB_I18N.current() === 'ja';
      return localStorage.getItem('sb-lang') === 'ja';
    } catch (e) { return false; }
  }
  function T(ko, ja) { return isJa() ? ja : ko; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function bisectRight(arr, x) { var lo = 0, hi = arr.length; while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m] <= x) lo = m + 1; else hi = m; } return lo; }
  function bisectLeft(arr, x) { var lo = 0, hi = arr.length; while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m] < x) lo = m + 1; else hi = m; } return lo; }
  function addMonths(iso, m) {
    var p = iso.split('-').map(Number), y = p[0], mo = p[1] + m, d = p[2];
    y += Math.floor((mo - 1) / 12); mo = ((mo - 1) % 12 + 12) % 12 + 1;
    var dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    if (d > dim) d = dim;
    return y + '-' + pad2(mo) + '-' + pad2(d);
  }
  function addDays(iso, days) {
    var t = Date.parse(iso + 'T00:00:00Z') + days * 86400000;
    return new Date(t).toISOString().slice(0, 10);
  }
  function fmtRate(v) {
    if (v == null) return '–';
    var s = Number(v).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  function fmtSigned(v, dec) {
    if (v == null) return '–';
    var r = Math.round(v * Math.pow(10, dec)) / Math.pow(10, dec);
    if (Object.is(r, -0)) r = 0;
    return (r > 0 ? '+' : r < 0 ? '-' : '') + Math.abs(r).toFixed(dec);
  }
  function fmtBp(d, dec) { var s = fmtSigned(d, dec == null ? 1 : dec); return s === '–' ? s : s + 'bp'; }
  function chgCls(v) { return v > 0 ? 'mr-up' : v < 0 ? 'mr-down' : 'mr-flat'; }
  function bpChg(cur, past) { return past == null ? null : Math.round((cur - past) * 1000) / 10; }

  function niceStep(range, count) {
    if (!(range > 0)) return 1;
    var raw = range / Math.max(1, count - 1);
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var norm = raw / mag;
    var step = norm < 1.5 ? 1 : norm < 2.25 ? 2 : norm < 3.5 ? 2.5 : norm < 7 ? 5 : 10;
    return step * mag;
  }
  function axisTicks(lo, hi, count) {
    var step = niceStep(hi - lo, count);
    var start = Math.ceil(lo / step - 1e-9) * step;
    var out = [];
    for (var v = start; v <= hi + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
    if (out.length < 2) out = [lo, hi];
    else if (out[out.length - 1] < hi - 1e-9) out.push(Math.round((out[out.length - 1] + step) * 1e6) / 1e6);
    return { ticks: out, step: step };
  }
  function fmtTick(v, step) {
    var dec = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
    return v.toFixed(dec);
  }
  function fmtXTick(iso, periodId) {
    var y = iso.slice(2, 4), m = String(Number(iso.slice(5, 7))), d = String(Number(iso.slice(8, 10)));
    if (periodId === '1M' || periodId === '3M') return m + '/' + d;
    return y + '.' + pad2(Number(iso.slice(5, 7)));
  }
  function geomRates() {
    return window.innerWidth <= 640
      ? { small: true, W: 360, H: 250, MG: { l: 36, r: 10, t: 16, b: 26 } }
      : { small: false, W: 680, H: 300, MG: { l: 46, r: 16, t: 16, b: 30 } };
  }
  function geomCurve() {
    return window.innerWidth <= 640
      ? { small: true, W: 360, H: 250, MG: { l: 36, r: 10, t: 16, b: 28 } }
      : { small: false, W: 680, H: 320, MG: { l: 46, r: 16, t: 16, b: 34 } };
  }
  function geomSpread(h) {
    var small = window.innerWidth <= 640;
    if (h === 'cmp') return small ? { small: true, W: 360, H: 230, MG: { l: 40, r: 10, t: 14, b: 26 } } : { small: false, W: 680, H: 280, MG: { l: 46, r: 16, t: 14, b: 28 } };
    return small ? { small: true, W: 360, H: 210, MG: { l: 38, r: 10, t: 12, b: 26 } } : { small: false, W: 680, H: 250, MG: { l: 46, r: 16, t: 14, b: 28 } };
  }

  /* ---------- 데이터 준비 ---------- */
  function loadData() {
    if (DATA) return Promise.resolve(DATA);
    return fetch(DATA_URL, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (raw) { DATA = raw; prepare(); return raw; });
  }

  function stepDaily(events, valIdx) {
    var arr = new Array(D.N), j = 0, cur = events[0][valIdx];
    for (var i = 0; i < D.N; i++) {
      while (j < events.length && events[j][0] <= D.dates[i]) { cur = events[j][valIdx]; j++; }
      arr[i] = cur;
    }
    return arr;
  }

  function prepare() {
    var dates = DATA.dates, N = dates.length;
    D = {
      dates: dates, N: N, ts: dates.map(function (d) { return Date.parse(d + 'T00:00:00Z'); }),
      daily: {}, dateIdx: {}, monthEndIdx: {}, lastIdx: {}, monthlyMap: {}, monthlyDates: [],
      bokEvents: [], fedEvents: [], spreads: {}
    };
    dates.forEach(function (d, i) { D.dateIdx[d] = i; D.monthEndIdx[d.slice(0, 7)] = i; });

    Object.keys(DATA.daily).forEach(function (k) { D.daily[k] = DATA.daily[k].slice(); });

    /* 기준금리(계단형): 한은 — ECOS 722Y001 일별에서 뽑은 결정일 이벤트, 연준 — FOMC 결정일 이벤트 */
    var be = DATA.policy.bok.events, prevR = null;
    D.bokEvents = be.map(function (e) {
      var r = e[1], bp = prevR == null ? 0 : Math.round((r - prevR) * 100);
      var o = { date: e[0], cur: r, prev: prevR, bp: bp }; prevR = r; return o;
    });
    var fe = DATA.policy.fed.events, prevHi = null;
    D.fedEvents = fe.map(function (e) {
      var hi = e[2], bp = prevHi == null ? 0 : Math.round((hi - prevHi) * 100);
      var o = { date: e[0], lo: e[1], hi: hi, prevHi: prevHi, bp: bp }; prevHi = hi; return o;
    });
    D.daily.bok_base = stepDaily(DATA.policy.bok.events, 1);
    D.daily.fed_upper = stepDaily(fe.map(function (e) { return [e[0], e[2]]; }), 1);
    D.daily.fed_lower = stepDaily(fe.map(function (e) { return [e[0], e[1]]; }), 1);

    /* 월별 수신금리 — 공표된 월 값만 그 달 마지막 영업일 위치에 놓음(보간 없음) */
    D.monthlyDates = DATA.monthly.sb_dep12m.dates.slice();
    ['bank_dep12m', 'sb_dep12m'].forEach(function (id) {
      var m = DATA.monthly[id], map = {};
      m.dates.forEach(function (ym, i) { map[ym] = m.values[i]; });
      D.monthlyMap[id] = map;
      var arr = new Array(N).fill(null);
      m.dates.forEach(function (ym) {
        var idx = D.monthEndIdx[ym];
        if (idx !== undefined && idx >= 0) arr[idx] = map[ym];
      });
      D.daily[id] = arr;
    });

    Object.keys(D.daily).forEach(function (id) {
      var a = D.daily[id];
      for (var i = a.length - 1; i >= 0; i--) { if (a[i] != null) { D.lastIdx[id] = i; break; } }
    });

    /* 스프레드 시계열 (bp) */
    SPREADS.forEach(function (sp) {
      var ds = [], vs = [];
      if (sp.freq === 'M') {
        D.monthlyDates.forEach(function (ym) {
          var idx = D.monthEndIdx[ym];
          if (idx === undefined) return;
          var av = D.daily[sp.a][idx];
          var bv = D.monthlyMap[sp.b] ? D.monthlyMap[sp.b][ym] : D.daily[sp.b][idx];
          if (av == null || bv == null) return;
          ds.push(D.dates[idx]); vs.push(Math.round((av - bv) * 1000) / 10);
        });
      } else {
        for (var i = 0; i < N; i++) {
          var a = D.daily[sp.a][i], b = D.daily[sp.b][i];
          if (a == null || b == null) continue;
          ds.push(D.dates[i]); vs.push(Math.round((a - b) * 1000) / 10);
        }
      }
      D.spreads[sp.id] = { dates: ds, values: vs };
    });
  }

  function obsBefore(id, iso) {
    var j = bisectRight(D.dates, iso) - 1, a = D.daily[id];
    while (j >= 0 && a[j] == null) j--;
    return j;
  }
  function obsValueOnOrBefore(id, iso) {
    var j = obsBefore(id, iso);
    return j >= 0 ? D.daily[id][j] : null;
  }
  function periodStartIdx(periodId) {
    var p = null; PERIODS.forEach(function (x) { if (x.id === periodId) p = x; });
    if (!p) p = PERIODS[3];
    var last = D.dates[D.N - 1];
    if (p.months >= 60) return 0;    /* 5년: 전체 데이터(2021-12-23~) */
    var target = addMonths(last, -p.months);
    return Math.max(0, Math.min(D.N - 1, bisectLeft(D.dates, target)));
  }
  function isMonthlyId(id) { return IND[id] && IND[id].freq === 'M'; }

  /* 주기별 포인트: 일별=모든 영업일 / 주별=주별 마지막 관측 / 월별=월별 마지막 관측.
     월별 통계(수신금리)는 주기와 관계없이 공표 월의 마지막 영업일 관측값만 표시합니다. */
  function bucketKey(iso, freq) {
    if (freq === 'M') return iso.slice(0, 7);
    if (freq === 'W') {
      var t = Date.parse(iso + 'T00:00:00Z');
      var dow = (new Date(t).getUTCDay() + 6) % 7;
      return new Date(t - dow * 86400000).toISOString().slice(0, 10);
    }
    return iso;
  }
  function pointsFor(id, freq, i0, i1) {
    var arr = D.daily[id], out = [], i;
    if (isMonthlyId(id) || freq === 'D') {
      for (i = i0; i <= i1; i++) if (arr[i] != null) out.push({ t: D.ts[i], i: i, v: arr[i], d: D.dates[i] });
      return out;
    }
    var last = null, lastKey = null;
    for (i = i0; i <= i1; i++) {
      if (arr[i] == null) continue;
      var k = bucketKey(D.dates[i], freq);
      if (last && lastKey !== null && k !== lastKey) out.push(last);
      last = { t: D.ts[i], i: i, v: arr[i], d: D.dates[i] }; lastKey = k;
    }
    if (last) out.push(last);
    return out;
  }
  function compressStep(pts) {
    if (pts.length < 2) return pts;
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) if (pts[i].v !== pts[i - 1].v) out.push(pts[i]);
    return out;
  }

  function linePath(pts, step, x, y, tEnd) {
    if (!pts.length) return '';
    var d, i;
    if (pts.length === 1) return '';
    if (step) {
      d = 'M' + x(pts[0].t).toFixed(1) + ',' + y(pts[0].v).toFixed(1);
      for (i = 1; i < pts.length; i++) {
        var xx = x(pts[i].t).toFixed(1);
        d += ' L' + xx + ',' + y(pts[i - 1].v).toFixed(1) + ' L' + xx + ',' + y(pts[i].v).toFixed(1);
      }
      if (tEnd != null) d += ' L' + x(tEnd).toFixed(1) + ',' + y(pts[pts.length - 1].v).toFixed(1);
      return d;
    }
    d = 'M' + x(pts[0].t).toFixed(1) + ',' + y(pts[0].v).toFixed(1);
    for (i = 1; i < pts.length; i++) d += ' L' + x(pts[i].t).toFixed(1) + ',' + y(pts[i].v).toFixed(1);
    return d;
  }

  /* ---------- SVG 공통 ---------- */
  function tipShow(tip, wrap, html, clientX, clientY, svgRect) {
    tip.innerHTML = html;
    tip.hidden = false;
    var ww = wrap.clientWidth, tw = tip.offsetWidth, th = tip.offsetHeight;
    var lx = clientX - svgRect.left;
    var left = lx + 14;
    if (left + tw > ww - 4) left = lx - tw - 14;
    if (left < 4) left = 4;
    var top = Math.max(4, Math.min(wrap.clientHeight - th - 4, clientY - svgRect.top - th - 10));
    if (top < 4) top = 4;
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }

  /* =====================================================================
     규칙 기반 시장 브리핑 (시장현황 요약 상단)
     ===================================================================== */
  function computeBrief() {
    var N = D.N, last = D.dates[N - 1];
    var out = [];
    var kb = D.bokEvents[D.bokEvents.length - 1];
    var kf = D.fedEvents[D.fedEvents.length - 1];
    var ktb3 = D.daily.ktb3[N - 1], ktb10 = D.daily.ktb10[N - 1], ktb1 = D.daily.ktb1[N - 1];
    var bokRate = D.daily.bok_base[N - 1];

    /* 1) 정책금리 vs 국고채 3년 */
    if (ktb3 != null && bokRate != null) {
      var d1 = Math.round((ktb3 - bokRate) * 1000) / 10;
      out.push({
        cat: T('정책·시장', '政策・市場'), tone: d1 >= 0 ? 'ok' : 'warn',
        text: d1 >= 0
          ? T('국고채 3년(' + fmtRate(ktb3) + '%)이 한국은행 기준금리(' + fmtRate(bokRate) + '%)보다 ' + Math.abs(d1).toFixed(1) + 'bp 높은 수준에서 거래되고 있습니다.',
            '国債3年（' + fmtRate(ktb3) + '%）は韓国銀行基準金利（' + fmtRate(bokRate) + '%）より' + Math.abs(d1).toFixed(1) + 'bp高い水準で取引されています。')
          : T('국고채 3년(' + fmtRate(ktb3) + '%)이 한국은행 기준금리(' + fmtRate(bokRate) + '%)보다 ' + Math.abs(d1).toFixed(1) + 'bp 낮은 수준에서 거래되고 있습니다.',
            '国債3年（' + fmtRate(ktb3) + '%）は韓国銀行基準金利（' + fmtRate(bokRate) + '%）より' + Math.abs(d1).toFixed(1) + 'bp低い水準で取引されています。'),
        basis: T('근거: ' + last + ' 국고채 3년 ' + fmtRate(ktb3) + '% − 기준금리 ' + fmtRate(bokRate) + '% = ' + fmtSigned(d1, 1) + 'bp · ECOS 817Y002·722Y001',
          '根拠: ' + last + ' 国債3年 ' + fmtRate(ktb3) + '% − 基準金利 ' + fmtRate(bokRate) + '% = ' + fmtSigned(d1, 1) + 'bp · ECOS 817Y002·722Y001'),
        go: 'rates', preset: { select: ['bok_base', 'ktb3', 'ktb10'] }
      });
    }

    /* 2) 수익률 곡선 형태 + 1개월 장단기차 변화 */
    if (ktb10 != null && ktb1 != null && ktb3 != null) {
      var sp101 = Math.round((ktb10 - ktb1) * 1000) / 10;
      var sp103 = Math.round((ktb10 - ktb3) * 1000) / 10;
      var shape = sp101 >= 30 ? T('정상형', '正常型') : sp101 <= -30 ? T('역전형', '逆転型') : T('평탄형', '平坦型');
      var shapeTone = sp101 >= 30 ? 'ok' : sp101 <= -30 ? 'alert' : 'warn';
      var m1 = addMonths(last, -1);
      var j = bisectRight(D.dates, m1) - 1;
      var prev103 = null;
      if (j >= 0 && D.daily.ktb10[j] != null && D.daily.ktb3[j] != null) prev103 = Math.round((D.daily.ktb10[j] - D.daily.ktb3[j]) * 1000) / 10;
      var d103 = prev103 == null ? null : Math.round((sp103 - prev103) * 10) / 10;
      var move = d103 == null ? null : d103 >= 3 ? T('스티프닝(가팔라짐)', 'スティープニング（急勾配化）') : d103 <= -3 ? T('플래트닝(평탄화)', 'フラットニング（平坦化）') : T('유지', '維持');
      var t2 = T('국고채 수익률 곡선은 10년−1년 금리차 ' + fmtSigned(sp101, 1) + 'bp로 ' + shape + '(기준 ±30bp)으로 분류됩니다.',
        '国債利回り曲線は10年−1年金利差 ' + fmtSigned(sp101, 1) + 'bpで' + shape + '（基準±30bp）に分類されます。');
      if (d103 != null) t2 += T(' 10년−3년 금리차는 1개월 전 ' + prev103.toFixed(1) + 'bp에서 ' + sp103.toFixed(1) + 'bp로 ' + Math.abs(d103).toFixed(1) + 'bp ' + (d103 > 0 ? '확대' : d103 < 0 ? '축소' : '유지') + '(스티프닝/플래트닝 기준 ±3bp: ' + move + ').',
        ' 10年−3年金利差は1ヶ月前 ' + prev103.toFixed(1) + 'bpから ' + sp103.toFixed(1) + 'bpへ ' + Math.abs(d103).toFixed(1) + 'bp' + (d103 > 0 ? '拡大' : d103 < 0 ? '縮小' : '維持') + '（基準±3bp: ' + move + '）。');
      out.push({
        cat: T('수익률 곡선', '利回り曲線'), tone: shapeTone, text: t2,
        basis: T('근거: ' + last + ' 10년 ' + fmtRate(ktb10) + '% · 3년 ' + fmtRate(ktb3) + '% · 1년 ' + fmtRate(ktb1) + '% · 분류: 10Y−1Y ±30bp, 스티프닝/플래트닝: 10Y−3Y ±3bp(1개월)',
          '根拠: ' + last + ' 10年 ' + fmtRate(ktb10) + '% · 3年 ' + fmtRate(ktb3) + '% · 1年 ' + fmtRate(ktb1) + '% · 分類: 10Y−1Y ±30bp、スティープニング/フラットニング: 10Y−3Y ±3bp（1ヶ月）'),
        go: 'curve'
      });
    }

    /* 3) 신용 스프레드 vs 최근 1년 평균 */
    var aa = D.spreads.corp_aa3_ktb3;
    if (aa && aa.values.length) {
      var ci = aa.values.length - 1, cur = aa.values[ci], cd = aa.dates[ci];
      var cut = addMonths(cd, -12), sum = 0, n = 0;
      for (var i = 0; i < aa.values.length; i++) if (aa.dates[i] >= cut) { sum += aa.values[i]; n++; }
      var avg = n ? sum / n : null;
      if (avg != null) {
        var diff = Math.round((cur - avg) * 10) / 10;
        out.push({
          cat: T('신용 스프레드', '信用スプレッド'), tone: diff >= 0 ? 'warn' : 'ok',
          text: T('회사채 AA- 3년 신용스프레드(국고채 3년 대비)는 ' + cur.toFixed(1) + 'bp로 최근 1년 평균(' + avg.toFixed(1) + 'bp)을 ' + Math.abs(diff).toFixed(1) + 'bp ' + (diff >= 0 ? '상회' : '하회') + '하고 있습니다.',
            '社債 AA- 3年信用スプレッド（国債3年比）は ' + cur.toFixed(1) + 'bpで、直近1年平均（' + avg.toFixed(1) + 'bp）を ' + Math.abs(diff).toFixed(1) + 'bp ' + (diff >= 0 ? '上回って' : '下回って') + 'います。'),
          basis: T('근거: ' + cd + ' 회사채 AA- 3년 ' + fmtRate(D.daily.corp_aa3[D.lastIdx.corp_aa3]) + '% − 국고채 3년 ' + fmtRate(D.daily.ktb3[D.lastIdx.ktb3]) + '% · 1년 평균 = ' + cd + ' 이전 12개월 관측치 단순평균(' + n + '개)',
            '根拠: ' + cd + ' 社債 AA- 3年 ' + fmtRate(D.daily.corp_aa3[D.lastIdx.corp_aa3]) + '% − 国債3年 ' + fmtRate(D.daily.ktb3[D.lastIdx.ktb3]) + '% · 1年平均 = ' + cd + ' 以前12ヶ月観測値の単純平均（' + n + '件）'),
          go: 'spread', preset: { spread: 'corp_aa3_ktb3' }
        });
      }
    }

    /* 4) 저축은행 − 은행 12개월 정기예금 격차 (월별, 신규취급액 기준) */
    var sb = D.monthlyMap.sb_dep12m, bk = D.monthlyMap.bank_dep12m, md = D.monthlyDates;
    if (md.length >= 2 && sb && bk) {
      var ym = md[md.length - 1], ymPrev = md[md.length - 2];
      var curGap = Math.round((sb[ym] - bk[ym]) * 1000) / 10;
      var prevGap = Math.round((sb[ymPrev] - bk[ymPrev]) * 1000) / 10;
      var dg = Math.round((curGap - prevGap) * 10) / 10;
      out.push({
        cat: T('수신 경쟁', '受信競争'), tone: dg > 0 ? 'warn' : 'ok',
        text: T('저축은행과 은행의 12개월 정기예금 금리 격차(신규취급액 기준)는 ' + ym + ' ' + curGap.toFixed(1) + 'bp로 전월(' + prevGap.toFixed(1) + 'bp) 대비 ' + Math.abs(dg).toFixed(1) + 'bp ' + (dg > 0 ? '확대' : dg < 0 ? '축소' : '유지') + '되었습니다.',
          '貯蓄銀行と銀行の12ヶ月定期預金金利格差（新規取扱額基準）は ' + ym + ' ' + curGap.toFixed(1) + 'bpで、前月（' + prevGap.toFixed(1) + 'bp）比 ' + Math.abs(dg).toFixed(1) + 'bp' + (dg > 0 ? '拡大' : dg < 0 ? '縮小' : '維持') + 'しました。'),
        basis: T('근거: ' + ym + ' 저축은행 ' + fmtRate(sb[ym]) + '% − 은행 ' + fmtRate(bk[ym]) + '% = ' + fmtSigned(curGap, 1) + 'bp · 전월 ' + ymPrev + ' ' + fmtSigned(prevGap, 1) + 'bp · ECOS 121Y004·121Y002 신규취급액 가중평균(월별)',
          '根拠: ' + ym + ' 貯蓄銀行 ' + fmtRate(sb[ym]) + '% − 銀行 ' + fmtRate(bk[ym]) + '% = ' + fmtSigned(curGap, 1) + 'bp · 前月 ' + ymPrev + ' ' + fmtSigned(prevGap, 1) + 'bp · ECOS 121Y004·121Y002 新規取扱額加重平均（月別）'),
        go: 'spread', preset: { spread: 'sb_dep_bankdep' },
        hasNext: true
      });
    }

    /* 5) 기준금리 현황 */
    if (kb && kf) {
      var bokTxt = kb.prev == null ? T('한국은행 기준금리는 ' + fmtRate(kb.cur) + '%입니다.', '韓国銀行基準金利は ' + fmtRate(kb.cur) + '%です。')
        : T('한국은행 기준금리는 ' + kb.date + ' ' + Math.abs(kb.bp) + 'bp ' + (kb.bp > 0 ? '인상' : kb.bp < 0 ? '인하' : '동결') + '되어 ' + fmtRate(kb.cur) + '%입니다(직전 ' + fmtRate(kb.prev) + '%).',
          '韓国銀行基準金利は ' + kb.date + ' に ' + Math.abs(kb.bp) + 'bp ' + (kb.bp > 0 ? '引き上げ' : kb.bp < 0 ? '引き下げ' : '据え置き') + 'され、' + fmtRate(kb.cur) + '%です（直前 ' + fmtRate(kb.prev) + '%）。');
      var fedTxt = T('미국 연방기금금리 목표 범위는 ' + kf.lo.toFixed(2) + '~' + kf.hi.toFixed(2) + '%입니다(' + kf.date + ' FOMC).',
        '米連邦基金金利の目標範囲は ' + kf.lo.toFixed(2) + '~' + kf.hi.toFixed(2) + '%です（' + kf.date + ' FOMC）。');
      out.push({
        cat: T('기준금리', '基準金利'), tone: 'ok', text: bokTxt + ' ' + fedTxt,
        basis: T('근거: 한국은행 「통화정책방향」 결정일 기준(ECOS 722Y001) · 미 연준 FOMC 결정일 기준 목표 범위 · 마지막 결정 이후 변경 없음',
          '根拠: 韓国銀行「通貨政策方向」決定日基準（ECOS 722Y001）· 米連準 FOMC 決定日基準の目標範囲 · 直近決定以降の変更なし'),
        go: 'rates', preset: { select: ['bok_base', 'fed_upper', 'ktb3'] }
      });
    }

    /* 6) 급변 알림 (규칙: 일별 스프레드 전일 |변동| ≥ 5bp, 월별 스프레드 전월 |변동| ≥ 15bp) */
    var alerts = spreadAlerts();
    if (alerts.length) {
      var a0 = alerts[0];
      out.push({
        cat: T('급변 알림', '急変アラート'), tone: 'alert',
        text: T(a0.label + ' 스프레드가 ' + (a0.period === 'D' ? '전일' : '전월') + ' 대비 ' + Math.abs(a0.delta).toFixed(1) + 'bp 변동했습니다(' + a0.prev.toFixed(1) + 'bp → ' + a0.cur.toFixed(1) + 'bp).',
          a0.jaLabel + ' スプレッドが' + (a0.period === 'D' ? '前日' : '前月') + '比 ' + Math.abs(a0.delta).toFixed(1) + 'bp変動しました（' + a0.prev.toFixed(1) + 'bp → ' + a0.cur.toFixed(1) + 'bp）。'),
        basis: T('규칙: 일별 스프레드 전일 |변동| ≥ 5bp · 월별(수신) 전월 |변동| ≥ 15bp · ' + alerts.length + '건 감지',
          'ルール: 日別スプレッド前日 |変動| ≥ 5bp · 月別（受信）前月 |変動| ≥ 15bp · ' + alerts.length + '件検出'),
        go: 'spread', preset: { spread: a0.id }
      });
    }
    return out;
  }

  function renderBriefing() {
    var host = document.getElementById('mr-brief');
    if (!host || !D) return;
    var items = computeBrief();
    var last = D.dates[D.N - 1];
    var html = '<div class="card mr-brief">'
      + '<div class="chart-head"><div><h3>' + T('규칙 기반 시장 브리핑', 'ルールベース市場ブリーフィング') + '</h3>'
      + '<p class="chart-sub">' + T('관측 수치와 사전에 정한 조건만으로 자동 생성합니다(LLM·외부 AI 미사용). 기준일 ' + last + '. 미래 금리 방향은 단정하지 않습니다.',
        '観測値と事前定義の条件のみで自動生成します（LLM・外部AI未使用）。基準日 ' + last + '。将来の金利方向は断定しません。') + '</p></div>'
      + '<span class="unit">' + T('자동 생성', '自動生成') + '</span></div>'
      + '<ul class="mr-brief-list">';
    items.forEach(function (it, idx) {
      html += '<li class="mr-brief-item" data-brief="' + idx + '">'
        + '<div class="mr-brief-top"><span class="mr-tag ' + (it.tone || '') + '">' + esc(it.cat) + '</span>'
        + '<button type="button" class="mr-go" data-go="' + it.go + '" data-brief-idx="' + idx + '">' + T('상세 분석 ›', '詳細分析 ›') + '</button></div>'
        + '<p>' + esc(it.text) + '</p>'
        + '<span class="mr-basis">' + esc(it.basis) + '</span>'
        + '</li>';
    });
    html += '</ul>'
      + '<p class="mkt-note">' + T('출처: 한국은행 ECOS(817Y002·722Y001·121Y002·121Y004), 금융투자협회 채권정보센터 채권시가평가기준수익률(은행채 AAA 1·3년), 미 연준 FOMC. 모든 문장은 실제 관측 수치와 위 규칙으로만 만들며, 시장 환경에 따라 해석이 달라질 수 있습니다.',
        '出所: 韓国銀行 ECOS（817Y002・722Y001・121Y002・121Y004）、金融投資協会 債券情報センター 債券時価評価基準利回り（銀行債 AAA 1・3年）、米連準 FOMC。すべての文は実際の観測値と上記ルールのみで作成し、市場環境により解釈は異なります。') + '</p>'
      + '</div>';
    host.innerHTML = html;
    host.querySelectorAll('.mr-go').forEach(function (b) {
      b.addEventListener('click', function () {
        var it = items[Number(b.getAttribute('data-brief-idx'))];
        goTo(it.go, it.preset);
      });
    });
  }

  /* =====================================================================
     금리 통합 추이
     ===================================================================== */
  function selectedRateIds() {
    return INDICATORS.filter(function (x) { return state.rates.selected[x.id]; }).map(function (x) { return x.id; });
  }

  function rateEventsInWindow(i0, i1) {
    var out = [];
    D.bokEvents.forEach(function (ev, k) {
      if (k === 0) return;
      if (ev.date >= D.dates[i0] && ev.date <= D.dates[i1]) out.push({ bank: 'bok', date: ev.date, bp: ev.bp, prev: ev.prev, cur: ev.cur });
    });
    if (state.rates.selected.fed_upper) {
      D.fedEvents.forEach(function (ev, k) {
        if (k === 0) return;
        if (ev.date >= D.dates[i0] && ev.date <= D.dates[i1]) out.push({ bank: 'fed', date: ev.date, bp: ev.bp, prevHi: ev.prevHi, hi: ev.hi, lo: ev.lo });
      });
    }
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return out;
  }

  function buildRatesPanel() {
    var root = document.getElementById('mr-rates');
    if (!root) return;
    var j = T;
    var chipsHtml = GROUP_ORDER.map(function (g) {
      var list = INDICATORS.filter(function (x) { return x.group === g; });
      return '<div class="mr-chip-group"><span class="mr-chip-group-name">' + esc(j(g, GROUP_JA[g])) + '</span><div class="mr-chips" role="group" aria-label="' + esc(j(g + ' 지표', GROUP_JA[g] + '指標')) + '">'
        + list.map(function (x) {
          return '<button type="button" class="mr-chip" data-ind="' + x.id + '" aria-pressed="' + (state.rates.selected[x.id] ? 'true' : 'false') + '"><i class="sw" style="background:' + x.color + '"></i>' + esc(j(x.short || x.name, x.shortJa || x.ja)) + '</button>';
        }).join('')
        + '</div></div>';
    }).join('');

    root.innerHTML = '<h2 class="sec">' + j('금리 통합 추이', '金利統合推移') + ' <span class="tag">' + j('기준일 ' + D.dates[D.N - 1], '基準日 ' + D.dates[D.N - 1]) + '</span></h2>'
      + '<p class="sec-desc">' + j('한국은행·미 연준 기준금리(계단형)와 국고채·단기시장·신용·수신금리를 한 차트에서 비교합니다. 지표를 눌러 여러 개를 켜고 끌 수 있고, 기준금리 변경 시점과 폭을 함께 표시합니다.',
        '韓国銀行・米連準の基準金利（階段型）と国債・短期市場・信用・受信金利を1つのチャートで比較します。指標を押して複数選択でき、基準金利の変更時点と幅も表示します。') + '</p>'
      + '<div class="card">'
      + '<div class="chart-head"><div><h3>' + j('주요 금리 통합 추이', '主要金利の統合推移') + '</h3><p class="chart-sub">' + j('일별·주별·월별 조회. 기준금리는 결정일 계단형, 시장금리는 선형입니다. 마우스를 올리거나 탭하면 그 날의 값을 보여 줍니다.', '日別・週別・月別照会。基準金利は決定日階段型、市場金利は線形です。マウスを重ねるかタップするとその日の値を表示します。') + '</p></div><span class="unit">' + j('단위: 연 %', '単位：年 %') + '</span></div>'
      + '<div class="mr-controls">'
      + '  <div class="mr-ctl-row"><span class="mr-ctl-label">' + j('기간', '期間') + '</span><div class="mr-seg" id="mr-rate-periods" role="group" aria-label="' + j('조회 기간', '照会期間') + '">'
      + PERIODS.map(function (p) { return '<button type="button" data-period="' + p.id + '" aria-pressed="' + (state.rates.period === p.id ? 'true' : 'false') + '">' + esc(j(p.label, p.ja)) + '</button>'; }).join('') + '</div></div>'
      + '  <div class="mr-ctl-row"><span class="mr-ctl-label">' + j('주기', '周期') + '</span><div class="mr-seg" id="mr-rate-freqs" role="group" aria-label="' + j('조회 주기', '照会周期') + '">'
      + FREQS.map(function (f) { return '<button type="button" data-freq="' + f.id + '" aria-pressed="' + (state.rates.freq === f.id ? 'true' : 'false') + '">' + esc(j(f.label, f.ja)) + '</button>'; }).join('') + '</div></div>'
      + '</div>'
      + '<div class="mr-chart-wrap" id="mr-rate-chartwrap">'
      +   '<svg id="mr-rate-chart" class="mr-svg" viewBox="0 0 680 300" role="img" aria-label="' + j('주요 금리 통합 추이 차트', '主要金利の統合推移チャート') + '"></svg>'
      +   '<div class="mr-tip" id="mr-rate-tip" hidden></div>'
      + '</div>'
      + '<div class="mr-legend" id="mr-rate-legend"></div>'
      + '<div id="mr-rate-events"></div>'
      + '</div>'
      + '<div class="card">'
      + '<div class="mr-subhead"><h4>' + j('지표 선택', '指標選択') + '</h4><span class="u">' + j('복수 선택 가능', '複数選択可') + '</span></div>'
      + '<div id="mr-rate-chips">' + chipsHtml + '</div>'
      + '</div>'
      + '<div class="card">'
      + '<div class="mr-subhead"><h4>' + j('선택 지표 최신값과 변화', '選択指標の最新値と変化') + '</h4><span class="u">' + j('bp = 0.01%p', 'bp = 0.01%p') + '</span></div>'
      + '<div class="mr-table-wrap"><table class="mr-table" id="mr-rate-table"><thead><tr>'
      + '<th>' + j('지표', '指標') + '</th><th>' + j('최신값 (기준일)', '最新値（基準日）') + '</th><th>' + j('전일', '前日') + '</th><th>' + j('전월', '前月') + '</th><th>' + j('전분기', '前四半期') + '</th><th>' + j('전년', '前年') + '</th></tr></thead><tbody></tbody></table></div>'
      + '<p class="mr-note" id="mr-rate-note"></p>'
      + '</div>';

    root.querySelectorAll('#mr-rate-periods button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.rates.period = b.getAttribute('data-period');
        root.querySelectorAll('#mr-rate-periods button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        updateRateViews();
      });
    });
    root.querySelectorAll('#mr-rate-freqs button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.rates.freq = b.getAttribute('data-freq');
        root.querySelectorAll('#mr-rate-freqs button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        updateRateViews();
      });
    });
    root.querySelectorAll('#mr-rate-chips .mr-chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-ind');
        var on = !!state.rates.selected[id];
        if (on && selectedRateIds().length <= 1) return;   /* 최소 1개 */
        state.rates.selected[id] = !on;
        b.setAttribute('aria-pressed', !on ? 'true' : 'false');
        updateRateViews();
      });
    });

    var wrap = root.querySelector('#mr-rate-chartwrap');
    wrap.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch' && e.buttons === 0 && e.pressure === 0) return;
      ratePointer(e, false);
    });
    wrap.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; ratePointer(e, true); });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTip('mr-rate-tip'); });
    builtLang.rates = langKey();
  }

  function ratePointer(e, tap) {
    var wrap = document.getElementById('mr-rate-chartwrap');
    var svg = document.getElementById('mr-rate-chart');
    var tip = document.getElementById('mr-rate-tip');
    if (!wrap || !svg || !tip || !rateGeo) return;
    var rect = svg.getBoundingClientRect();
    var px = (e.clientX - rect.left) / rect.width * rateGeo.W;
    var MG = rateGeo.MG, plotW = rateGeo.W - MG.l - MG.r;
    var frac = Math.min(1, Math.max(0, (px - MG.l) / plotW));
    var t = rateGeo.t0 + frac * (rateGeo.t1 - rateGeo.t0);
    var idx = bisectRight(D.ts, t) - 1;
    if (idx < rateGeo.i0) idx = rateGeo.i0;
    if (idx > rateGeo.i1) idx = rateGeo.i1;
    /* 같은 지점을 한 번 더 누르면 닫는다(터치·PC 클릭). */
    if (tap && TIP_KEYS['mr-rate-tip'] === idx && tipIsOpen('mr-rate-tip')) { hideTip('mr-rate-tip'); return; }
    var html = '<div class="t-date">' + D.dates[idx] + '</div>';
    var ids = selectedRateIds();
    ids.forEach(function (id) {
      var ind = IND[id], v = D.daily[id][idx];
      html += '<div class="t-row"><span class="t-k"><i style="background:' + ind.color + '"></i>' + esc(T(ind.short || ind.name, ind.shortJa || ind.ja)) + '</span>'
        + '<span class="t-v">' + (v == null ? '–' : fmtRate(v) + '%') + '</span></div>';
    });
    var ev = null;
    if (state.rates.selected.bok_base) D.bokEvents.forEach(function (x) { if (x.date === D.dates[idx] && x.prev != null) ev = { bank: T('한국은행', '韓国銀行'), bp: x.bp, prev: x.prev, cur: x.cur }; });
    if (!ev && state.rates.selected.fed_upper) D.fedEvents.forEach(function (x) { if (x.date === D.dates[idx] && x.prevHi != null) ev = { bank: T('미 연준', '米連準'), bp: x.bp, txt: (x.prevHi - 0.25).toFixed(2) + '~' + x.prevHi.toFixed(2) + '% → ' + x.lo.toFixed(2) + '~' + x.hi.toFixed(2) + '%' }; });
    if (ev) {
      html += '<div class="t-date" style="margin-top:4px">' + ev.bank + ' ' + T('기준금리', '基準金利') + ' ' + (ev.bp > 0 ? '+' : '') + ev.bp + 'bp'
        + (ev.txt ? ' (' + ev.txt + ')' : ' (' + fmtRate(ev.prev) + '% → ' + fmtRate(ev.cur) + '%)') + '</div>';
    }
    TIP_KEYS['mr-rate-tip'] = idx;
    tipShow(tip, wrap, html, e.clientX, e.clientY, rect);
  }

  var TIP_KEYS = {};
  function tipIsOpen(id) { var t = document.getElementById(id); return !!(t && !t.hidden); }
  function hideTip(id) {
    var t = document.getElementById(id);
    if (t) t.hidden = true;
    TIP_KEYS[id] = null;
  }
  function hideAllTips() {
    ['mr-rate-tip', 'mr-curve-tip', 'mr-spread-tip', 'mr-spread-cmptip'].forEach(function (id) { hideTip(id); });
  }
  if (typeof window.__sbRegisterTipCleanup === 'function') window.__sbRegisterTipCleanup(hideAllTips);

  function drawRateChart() {
    var svg = document.getElementById('mr-rate-chart');
    if (!svg) return;
    hideTip('mr-rate-tip');
    var g = geomRates();
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    var i0 = periodStartIdx(state.rates.period), i1 = D.N - 1;
    var ids = selectedRateIds(), freq = state.rates.freq;
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var t0 = D.ts[i0], t1 = D.ts[i1];
    var ptsMap = {}, lo = Infinity, hi = -Infinity;
    ids.forEach(function (id) {
      var p = pointsFor(id, freq, i0, i1);
      if (IND[id].kind === 'step' && freq === 'D') p = compressStep(p);
      ptsMap[id] = p;
      for (var k = 0; k < p.length; k++) { if (p[k].v < lo) lo = p[k].v; if (p[k].v > hi) hi = p[k].v; }
    });
    rateGeo = { W: g.W, H: g.H, MG: MG, i0: i0, i1: i1, t0: t0, t1: t1 };
    if (!isFinite(lo) || !isFinite(hi)) {
      svg.innerHTML = '<text x="' + (g.W / 2) + '" y="' + (g.H / 2) + '" text-anchor="middle" class="mr-tick">' + T('표시할 값이 없습니다', '表示できる値がありません') + '</text>';
      return;
    }
    var pad = Math.max(0.03, (hi - lo) * 0.08);
    var ax = axisTicks(lo - pad, hi + pad, g.small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function xOf(t) { return MG.l + plotW * (t - t0) / Math.max(1, (t1 - t0)); }
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, (yHi - yLo)); }
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    var nX = g.small ? 4 : 5, used = {};
    for (var k = 0; k < nX; k++) {
      var idx = Math.round(i0 + (i1 - i0) * k / (nX - 1));
      if (used[idx]) continue; used[idx] = 1;
      var xx = xOf(D.ts[idx]).toFixed(1);
      s += '<line class="mr-grid-v" x1="' + xx + '" y1="' + MG.t + '" x2="' + xx + '" y2="' + (MG.t + plotH) + '"/>';
      var anchor = idx === i0 ? 'start' : idx === i1 ? 'end' : 'middle';
      s += '<text class="mr-tick" x="' + xx + '" y="' + (g.H - 8) + '" text-anchor="' + anchor + '">' + fmtXTick(D.dates[idx], state.rates.period) + '</text>';
    }
    /* 기준금리 변경 시점 표시(상단 삼각형 + 옅은 세로선) */
    rateEventsInWindow(i0, i1).forEach(function (ev) {
      var di = D.dateIdx[ev.date]; if (di == null) return;
      var ex = xOf(D.ts[di]).toFixed(1), col = ev.bank === 'bok' ? '#ea580c' : '#1d4ed8';
      s += '<path d="M' + ex + ',' + (MG.t - 1) + ' l-3.5,-6 l7,0 z" fill="' + col + '" opacity=".9"/>';
      s += '<line x1="' + ex + '" y1="' + MG.t + '" x2="' + ex + '" y2="' + (MG.t + plotH) + '" stroke="' + col + '" stroke-width="1" stroke-dasharray="2 4" opacity=".3"/>';
    });
    ids.forEach(function (id) {
      var ind = IND[id], p = ptsMap[id];
      if (!p.length) return;
      var d = linePath(p, ind.kind === 'step', xOf, yOf, t1);
      if (d) s += '<path d="' + d + '" fill="none" stroke="' + ind.color + '" stroke-width="' + (ind.kind === 'step' ? 2.6 : 2.2) + '" stroke-linejoin="round" stroke-linecap="round"/>';
      if (p.length <= 24) {
        p.forEach(function (q) { s += '<circle cx="' + xOf(q.t).toFixed(1) + '" cy="' + yOf(q.v).toFixed(1) + '" r="2.6" fill="' + ind.color + '" stroke="#fff" stroke-width="1"/>'; });
      }
      var last = p[p.length - 1];
      s += '<circle cx="' + xOf(last.t).toFixed(1) + '" cy="' + yOf(last.v).toFixed(1) + '" r="3.4" fill="' + ind.color + '" stroke="#fff" stroke-width="1.4"/>';
    });
    svg.innerHTML = s;
    svg.setAttribute('aria-label', T('주요 금리 통합 추이: ', '主要金利の統合推移: ') + ids.map(function (id) { return T(IND[id].short || IND[id].name, IND[id].shortJa || IND[id].ja) + ' ' + fmtRate(D.daily[id][D.lastIdx[id]]) + '%'; }).join(', '));
  }

  function renderRateLegend() {
    var el = document.getElementById('mr-rate-legend');
    if (!el) return;
    el.innerHTML = selectedRateIds().map(function (id) {
      var ind = IND[id], li = D.lastIdx[id];
      return '<span class="lg"><i style="background:' + ind.color + '"></i>' + esc(T(ind.short || ind.name, ind.shortJa || ind.ja)) + ' <b>' + fmtRate(D.daily[id][li]) + '%</b> <small style="color:#64748b;font-weight:600">(' + D.dates[li] + ')</small></span>';
    }).join('');
  }

  function renderRateEvents() {
    var el = document.getElementById('mr-rate-events');
    if (!el) return;
    var i0 = periodStartIdx(state.rates.period), i1 = D.N - 1;
    var evs = rateEventsInWindow(i0, i1);
    if (!evs.length) {
      el.innerHTML = '<p class="mr-note">' + T('선택 기간 내 한국은행·미 연준 기준금리 변경은 없습니다.', '選択期間内に韓国銀行・米連準の基準金利変更はありません。') + '</p>';
      return;
    }
    var shown = evs.slice(-8).reverse();
    var html = '<p class="mr-note" style="margin-top:10px"><b>' + T('기준금리 변경 이력(선택 기간)', '基準金利の変更履歴（選択期間）') + '</b>' + (evs.length > 8 ? T(' · 최근 8건 표시(총 ' + evs.length + '건)', ' · 直近8件表示（計' + evs.length + '件）') : '') + '</p><div class="mr-event-list">';
    shown.forEach(function (ev) {
      var bank = ev.bank === 'bok' ? T('한국은행', '韓国銀行') : T('미 연준', '米連準');
      var change = ev.bank === 'bok'
        ? fmtRate(ev.prev) + '% → ' + fmtRate(ev.cur) + '%'
        : (ev.prevHi - 0.25).toFixed(2) + '~' + (ev.prevHi).toFixed(2) + '% → ' + ev.lo.toFixed(2) + '~' + ev.hi.toFixed(2) + '%';
      html += '<div class="mr-event-row"><span class="mr-ev-tag" style="' + (ev.bank === 'fed' ? 'color:#1d4ed8;border-color:#bfdbfe;background:#eff6ff' : 'color:#c2410c;border-color:#fed7aa;background:#fff7ed') + '">' + bank + '</span>'
        + '<b>' + ev.date + '</b> · ' + change + ' <b class="' + chgCls(ev.bp) + '">' + (ev.bp > 0 ? '+' : '') + ev.bp + 'bp</b></div>';
    });
    html += '</div>';
    el.innerHTML = html;
  }

  function renderRateTable() {
    var tb = document.querySelector('#mr-rate-table tbody');
    if (!tb) return;
    var ids = selectedRateIds();
    tb.innerHTML = ids.map(function (id) {
      var ind = IND[id], a = D.daily[id], li = D.lastIdx[id], cur = a[li], cd = D.dates[li];
      var prev = null;
      for (var j = li - 1; j >= 0; j--) { if (a[j] != null) { prev = a[j]; break; } }
      var isM = ind.freq === 'M';
      var m = obsValueOnOrBefore(id, addMonths(cd, -1));
      var q = obsValueOnOrBefore(id, addMonths(cd, -3));
      var y = obsValueOnOrBefore(id, addMonths(cd, -12));
      function cell(curV, pastV) {
        if (pastV == null) return '<span class="mr-flat">–</span>';
        var d = bpChg(curV, pastV);
        return '<span class="' + chgCls(d) + '">' + fmtBp(d) + '</span>';
      }
      return '<tr><td>' + esc(T(ind.name, ind.ja)) + '</td><td><b>' + fmtRate(cur) + '%</b><small>' + cd + '</small></td>'
        + '<td>' + (isM ? '–' : cell(cur, prev)) + '</td><td>' + cell(cur, m) + '</td><td>' + cell(cur, q) + '</td><td>' + cell(cur, y) + '</td></tr>';
    }).join('');
  }

  function renderRateNote() {
    var el = document.getElementById('mr-rate-note');
    if (!el) return;
    var freq = state.rates.freq;
    var txt = T('출처: 한국은행 ECOS 817Y002·722Y001·121Y002·121Y004, 금융투자협회 채권정보센터 시가평가(은행채 AAA 1·3년), 미 연준 FOMC. 일별 금리는 영업일 최종호가수익률 기준이며, KOFR은 1영업일 늦게 공표되어 마지막 날 값이 비어 있습니다(null).',
      '出所: 韓国銀行 ECOS 817Y002・722Y001・121Y002・121Y004、金融投資協会 債券情報センター 時価評価（銀行債 AAA 1・3年）、米連準 FOMC。日別金利は営業日最終呼び値利回り基準で、KOFRは1営業日遅れて公表されるため最終日の値は空欄（null）です。');
    if (freq !== 'M') txt += T(' 주별·월별 보기는 각 주·월의 마지막 관측값이며, 수신금리(은행·저축은행 12개월 정기예금)는 월별 통계여서 공표 월의 마지막 영업일 위치에만 표시됩니다.',
      ' 週別・月別表示は各週・月の最終観測値で、受信金利（銀行・貯蓄銀行 12ヶ月定期預金）は月別統計のため公表月の最終営業日のみに表示されます。');
    if (freq === 'M') txt += T(' 월별 보기는 각 달의 마지막 관측값입니다. 수신금리 월별 통계의 최신 공표월은 ' + D.monthlyDates[D.monthlyDates.length - 1] + '입니다.', ' 月別表示は各月の最終観測値です。受信金利の最新公表月は ' + D.monthlyDates[D.monthlyDates.length - 1] + 'です。');
    txt += T(' 기준금리는 결정일 계단형으로 변경이 없으면 직전 값을 유지합니다. 값이 없는 날·지표는 표시하지 않으며 임의 보간하지 않습니다.', ' 基準金利は決定日階段型で、変更がなければ直前値を維持します。値のない日・指標は表示せず、任意補間はしません。');
    el.textContent = txt;
  }

  function updateRateViews() {
    drawRateChart();
    renderRateLegend();
    renderRateEvents();
    renderRateTable();
    renderRateNote();
  }

  /* =====================================================================
     국고채 수익률 곡선
     ===================================================================== */
  function benchDef(id) { var b = null; BENCHES.forEach(function (x) { if (x.id === id) b = x; }); return b; }
  function benchDate(b) {
    var last = D.dates[D.N - 1];
    if (b.id === 'cur') return last;
    if (b.custom) return state.curve.customDate || null;
    if (b.days) return addDays(last, -b.days);
    if (b.months) return addMonths(last, -b.months);
    return null;
  }
  function resolveBench(b) {
    var target = benchDate(b);
    if (!target) return null;
    var i = bisectRight(D.dates, target) - 1;
    if (i < 0) return null;
    return { id: b.id, label: b.label, ja: b.ja, color: b.color, target: target, date: D.dates[i], idx: i, labelText: T(b.label, b.ja) + ' (' + D.dates[i] + ')' };
  }
  function curveSpreadAt(idx) {
    var k10 = D.daily.ktb10[idx], k3 = D.daily.ktb3[idx], k1 = D.daily.ktb1[idx];
    if (k10 == null || k3 == null || k1 == null) return null;
    return { s103: Math.round((k10 - k3) * 1000) / 10, s101: Math.round((k10 - k1) * 1000) / 10 };
  }
  function shapeOf(s101) {
    if (s101 >= 30) return { id: 'normal', label: T('정상형', '正常型'), tone: 'ok' };
    if (s101 <= -30) return { id: 'inverted', label: T('역전형', '逆転型'), tone: 'alert' };
    return { id: 'flat', label: T('평탄형', '平坦型'), tone: 'warn' };
  }
  function moveOf(delta) {
    if (delta == null) return { label: '–', tone: '' };
    if (delta >= 3) return { label: T('스티프닝', 'スティープニング'), tone: 'warn' };
    if (delta <= -3) return { label: T('플래트닝', 'フラットニング'), tone: 'ok' };
    return { label: T('유지', '維持'), tone: '' };
  }

  function buildCurvePanel() {
    var root = document.getElementById('mr-curve');
    if (!root) return;
    var j = T, last = D.dates[D.N - 1];
    if (!state.curve.customDate) state.curve.customDate = addMonths(last, -6);
    root.innerHTML = '<h2 class="sec">' + j('국고채 수익률 곡선', '国債利回り曲線') + ' <span class="tag">' + j('기준일 ' + last, '基準日 ' + last) + '</span></h2>'
      + '<p class="sec-desc">' + j('만기 1·2·3·5·10·20·30·50년 국고채 수익률을 현재와 1주·1개월·3개월·1년 전, 사용자 지정 기준일과 비교합니다. 형태 분류는 명확한 수치 기준(10년−1년)에 따른 기계적 구분이며 경기 전망이나 향후 기준금리 방향을 단정하지 않습니다.',
        '満期1・2・3・5・10・20・30・50年の国債利回りを、現在と1週・1ヶ月・3ヶ月・1年前、指定日と比較します。形状分類は明確な数値基準（10年−1年）による機械的分類であり、景気見通しや今後の基準金利方向を断定しません。') + '</p>'
      + '<div class="card">'
      + '<div class="chart-head"><div><h3>' + j('만기별 수익률 곡선', '満期別利回り曲線') + '</h3><p class="chart-sub">' + j('가로축은 만기(로그 눈금), 세로축은 수익률(%)입니다. 점에 마우스를 올리거나 탭하면 날짜별 값과 현재 대비 변동을 보여 줍니다.', '横軸は満期（対数目盛）、縦軸は利回り（%）です。点にマウスを重ねるかタップすると日付別の値と現在比の変動を表示します。') + '</p></div><span class="unit">' + j('단위: 연 %', '単位：年 %') + '</span></div>'
      + '<div class="mr-controls"><div class="mr-ctl-row"><span class="mr-ctl-label">' + j('비교', '比較') + '</span><div class="mr-chips" id="mr-curve-benches" role="group" aria-label="' + j('비교 기준일 선택', '比較基準日の選択') + '">'
      + BENCHES.map(function (b) { return '<button type="button" class="mr-chip" data-bench="' + b.id + '" aria-pressed="' + (state.curve.bench[b.id] ? 'true' : 'false') + '"><i class="sw" style="background:' + b.color + '"></i>' + esc(j(b.label, b.ja)) + '</button>'; }).join('')
      + '</div></div>'
      + '<div class="mr-ctl-row"><span class="mr-ctl-label">' + j('지정일', '指定日') + '</span><input type="date" id="mr-curve-date" min="' + D.dates[0] + '" max="' + last + '" value="' + esc(state.curve.customDate) + '" aria-label="' + j('사용자 지정 기준일', '指定基準日') + '" style="font:inherit;font-size:12.5px;font-weight:700;padding:5px 8px;border:1.5px solid var(--line);border-radius:9px;color:var(--ink)">'
      + '<button type="button" class="mr-chip" id="mr-curve-basebtn" aria-pressed="' + (state.curve.base ? 'true' : 'false') + '"><i class="sw" style="background:#ea580c"></i>' + j('한국은행 기준금리선', '韓国銀行基準金利線') + '</button>'
      + '</div></div>'
      + '<div class="mr-chart-wrap" id="mr-curve-chartwrap"><svg id="mr-curve-chart" class="mr-svg" viewBox="0 0 680 320" role="img" aria-label="' + j('국고채 수익률 곡선 차트', '国債利回り曲線チャート') + '"></svg><div class="mr-tip" id="mr-curve-tip" hidden></div></div>'
      + '<div class="mr-legend" id="mr-curve-legend"></div>'
      + '</div>'
      + '<div class="mr-kpis" id="mr-curve-kpis"></div>'
      + '<div class="card"><div class="mr-subhead"><h4>' + j('비교 기준별 요약', '比較基準別の要約') + '</h4><span class="u">' + j('10년−3년 · 10년−1년 · 판정 기준 ±3bp', '10年−3年・10年−1年・判定基準 ±3bp') + '</span></div>'
      + '<div class="mr-table-wrap"><table class="mr-table" id="mr-curve-cmp"><thead><tr><th>' + j('비교 기준', '比較基準') + '</th><th>' + j('기준일', '基準日') + '</th><th>10년−3년</th><th>10년−1년</th><th>' + j('10년−3년 변화', '10年−3年 変化') + '</th><th>' + j('장단기 판정', '長短金利 判定') + '</th></tr></thead><tbody></tbody></table></div>'
      + '<p class="mr-note">' + j('형태 분류 기준(10년−1년 스프레드): +30bp 이상 정상형 · −30bp 초과 +30bp 미만 평탄형 · −30bp 이하 역전형. 스티프닝/플래트닝은 현재 대비 10년−3년 스프레드 변화가 ±3bp 이상일 때만 표시합니다.',
        '形状分類基準（10年−1年スプレッド）: +30bp以上 正常型 · −30bp超 +30bp未満 平坦型 · −30bp以下 逆転型。スティープニング/フラットニングは現在比10年−3年スプレッドの変化が±3bp以上のときのみ表示します。') + '</p></div>'
      + '<div class="card"><div class="mr-subhead"><h4>' + j('만기별 수익률과 변동폭', '満期別利回りと変動幅') + '</h4><span class="u">' + j('괄호 안은 현재 대비 bp', '括弧内は現在比 bp') + '</span></div>'
      + '<div class="mr-table-wrap"><table class="mr-table" id="mr-curve-table"><thead></thead><tbody></tbody></table></div>'
      + '<p class="mr-note">' + j('출처: 한국은행 ECOS 「시장금리(일별)」 817Y002 국고채 1·2·3·5·10·20·30·50년 최종호가수익률. 사용자 지정일이 비영업일이면 그 이전 가장 가까운 영업일 값을 쓰며, 실제 적용된 기준일을 표시합니다. 50년물을 포함한 모든 만기는 ECOS 공표값 그대로이며 결측이면 null로 둡니다.',
        '出所: 韓国銀行 ECOS「市場金利（日別）」817Y002 国債1・2・3・5・10・20・30・50年最終呼び値利回り。指定日が非営業日の場合は直前の営業日の値を使用し、実際に適用した基準日を表示します。50年を含む全満期はECOS公表値のままで、欠損はnullとします。') + '</p></div>';

    root.querySelectorAll('#mr-curve-benches .mr-chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-bench');
        var on = !!state.curve.bench[id];
        if (on) {
          var cnt = enabledBenchCount();
          if (cnt <= 1) return;
          state.curve.bench[id] = false;
        } else {
          state.curve.bench[id] = true;
          if (id === 'custom' && !state.curve.customDate) state.curve.customDate = addMonths(D.dates[D.N - 1], -6);
        }
        b.setAttribute('aria-pressed', state.curve.bench[id] ? 'true' : 'false');
        renderCurveViews();
      });
    });
    var dateInp = root.querySelector('#mr-curve-date');
    dateInp.addEventListener('change', function () {
      var v = dateInp.value;
      if (!v) return;
      state.curve.customDate = v;
      state.curve.bench.custom = true;
      var cb = root.querySelector('#mr-curve-benches .mr-chip[data-bench="custom"]');
      if (cb) cb.setAttribute('aria-pressed', 'true');
      renderCurveViews();
    });
    root.querySelector('#mr-curve-basebtn').addEventListener('click', function () {
      state.curve.base = !state.curve.base;
      this.setAttribute('aria-pressed', state.curve.base ? 'true' : 'false');
      renderCurveViews();
    });

    var wrap = root.querySelector('#mr-curve-chartwrap');
    wrap.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch' && e.buttons === 0 && e.pressure === 0) return;
      curvePointer(e, false);
    });
    wrap.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; curvePointer(e, true); });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTip('mr-curve-tip'); });
    builtLang.curve = langKey();
  }

  function enabledBenchCount() {
    var c = 0; BENCHES.forEach(function (b) { if (state.curve.bench[b.id]) c++; });
    return c;
  }
  function enabledBenches() {
    var out = [];
    BENCHES.forEach(function (b) {
      if (!state.curve.bench[b.id]) return;
      var r = resolveBench(b);
      if (r) out.push(r);
    });
    return out;
  }
  function curveGeoCache() { return window.__mrCurveGeo || null; }

  function curvePointer(e, tap) {
    var wrap = document.getElementById('mr-curve-chartwrap');
    var svg = document.getElementById('mr-curve-chart');
    var tip = document.getElementById('mr-curve-tip');
    var geo = curveGeoCache();
    if (!wrap || !svg || !tip || !geo) return;
    var rect = svg.getBoundingClientRect();
    var px = (e.clientX - rect.left) / rect.width * geo.W;
    var best = null, bd = Infinity;
    geo.points.forEach(function (p) { var d = Math.abs(p.x - px); if (d < bd) { bd = d; best = p; } });
    if (!best) return;
    /* 같은 만기 지점을 한 번 더 누르면 닫는다(터치·PC 클릭). */
    if (tap && TIP_KEYS['mr-curve-tip'] === best.m.id && tipIsOpen('mr-curve-tip')) { hideTip('mr-curve-tip'); return; }
    var curVal = D.daily[best.m.id][D.N - 1];
    var html = '<div class="t-date">' + T(best.m.name, best.m.ja) + T(' 만기', ' 満期') + '</div>';
    geo.benches.forEach(function (b) {
      var v = D.daily[best.m.id][b.idx];
      var dv = (v != null && curVal != null) ? Math.round((v - curVal) * 1000) / 10 : null;
      html += '<div class="t-row"><span class="t-k"><i style="background:' + b.color + '"></i>' + esc(b.labelText) + '</span>'
        + '<span class="t-v">' + (v == null ? '–' : fmtRate(v) + '%') + (b.id === 'cur' || dv == null ? '' : ' <small style="color:#cbd5e1">(' + fmtSigned(dv, 1) + 'bp)</small>') + '</span></div>';
    });
    TIP_KEYS['mr-curve-tip'] = best.m.id;
    tipShow(tip, wrap, html, e.clientX, e.clientY, rect);
  }

  function drawCurveChart() {
    var svg = document.getElementById('mr-curve-chart');
    if (!svg) return;
    hideTip('mr-curve-tip');
    var g = geomCurve(), MG = g.MG, W = g.W, H = g.H;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var plotW = W - MG.l - MG.r, plotH = H - MG.t - MG.b;
    var benches = enabledBenches();
    var logMax = Math.log(50) / Math.LN10;
    function xOfM(y) { return MG.l + plotW * (Math.log(y) / Math.LN10) / logMax; }
    var lo = Infinity, hi = -Infinity, k;
    benches.forEach(function (b) {
      CURVE_MATS.forEach(function (m) { var v = D.daily[m.id][b.idx]; if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; } });
    });
    var baseVal = D.daily.bok_base[D.N - 1];
    if (state.curve.base && baseVal != null) { if (baseVal < lo) lo = baseVal; if (baseVal > hi) hi = baseVal; }
    if (!isFinite(lo) || !isFinite(hi)) { svg.innerHTML = ''; return; }
    var pad = Math.max(0.03, (hi - lo) * 0.1);
    var ax = axisTicks(lo - pad, hi + pad, g.small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    CURVE_MATS.forEach(function (m) {
      var xx = xOfM(m.y).toFixed(1);
      s += '<line class="mr-grid-v" x1="' + xx + '" y1="' + MG.t + '" x2="' + xx + '" y2="' + (MG.t + plotH) + '"/>';
      s += '<text class="mr-tick" x="' + xx + '" y="' + (H - 9) + '" text-anchor="middle"' + (g.small && (m.y === 2 || m.y === 20) ? ' font-size="9"' : '') + '>' + T(m.name, m.ja) + '</text>';
    });
    if (state.curve.base && baseVal != null) {
      var by = yOf(baseVal).toFixed(1);
      s += '<line class="mr-base" x1="' + MG.l + '" y1="' + by + '" x2="' + (MG.l + plotW) + '" y2="' + by + '"/>';
      s += '<text x="' + (MG.l + plotW - 2) + '" y="' + (Number(by) - 4) + '" text-anchor="end" font-size="10.5" font-weight="800" fill="#c2410c">' + T('한국은행 기준금리 ', '韓国銀行基準金利 ') + fmtRate(baseVal) + '%</text>';
    }
    var points = [];
    benches.forEach(function (b) {
      var pts = [];
      CURVE_MATS.forEach(function (m) {
        var v = D.daily[m.id][b.idx];
        if (v == null) return;
        pts.push({ x: xOfM(m.y), y: yOf(v), m: m, v: v });
      });
      if (pts.length > 1) {
        s += '<path d="' + pts.map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ') + '" fill="none" stroke="' + b.color + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
      }
      pts.forEach(function (p) {
        s += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (b.id === 'cur' ? 3.4 : 2.9) + '" fill="' + b.color + '" stroke="#fff" stroke-width="1.2"/>';
        points.push({ x: p.x, m: p.m });
      });
    });
    /* 만기 위치별 포인터 판정용 (가까운 x 하나만 남김) */
    var uniq = [];
    points.forEach(function (p) { if (!uniq.some(function (q) { return q.m.id === p.m.id; })) uniq.push(p); });
    window.__mrCurveGeo = { W: W, H: H, MG: MG, points: uniq, benches: benches };
    svg.innerHTML = s;
    svg.setAttribute('aria-label', T('국고채 수익률 곡선: ', '国債利回り曲線: ') + benches.map(function (b) { return b.labelText + ' 10년 ' + fmtRate(D.daily.ktb10[b.idx]) + '%'; }).join(', '));
  }

  function renderCurveLegend() {
    var el = document.getElementById('mr-curve-legend');
    if (!el) return;
    var benches = enabledBenches();
    el.innerHTML = benches.map(function (b) {
      return '<span class="lg"><i style="background:' + b.color + '"></i>' + esc(b.labelText) + '</span>';
    }).join('') + (state.curve.base ? '<span class="lg"><i class="dash" style="color:#ea580c"></i>' + T('한국은행 기준금리 ', '韓国銀行基準金利 ') + fmtRate(D.daily.bok_base[D.N - 1]) + '%</span>' : '');
  }

  function renderCurveKpis() {
    var el = document.getElementById('mr-curve-kpis');
    if (!el) return;
    var lastI = D.N - 1;
    var cur = curveSpreadAt(lastI);
    if (!cur) { el.innerHTML = ''; return; }
    var shape = shapeOf(cur.s101);
    var benches = enabledBenches().filter(function (b) { return b.id !== 'cur'; });
    /* 가장 가까운 비교 기준(1주→1개월→...) 하나의 10Y−3Y 변화로 스티프닝/플래트닝 판정 */
    var nearest = null;
    var order = ['w1', 'm1', 'm3', 'y1', 'custom'];
    for (var k = 0; k < order.length; k++) { var f = benches.filter(function (b) { return b.id === order[k]; }); if (f.length) { nearest = f[0]; break; } }
    var mv = { label: '–', tone: '' }, dval = null;
    if (nearest) {
      var cs = curveSpreadAt(nearest.idx);
      if (cs) { dval = Math.round((cur.s103 - cs.s103) * 10) / 10; mv = moveOf(dval); }
    }
    var html = '';
    html += '<div class="mr-kpi"><div class="l">10년 − 3년</div><div class="v">' + fmtSigned(cur.s103, 1) + '<small>bp</small></div><div class="s">' + (nearest ? esc(nearest.labelText) + ' 대비 ' + fmtBp(dval) : T('비교 기준을 켜면 변화를 표시합니다', '比較基準をオンにすると変化を表示します')) + '</div></div>';
    html += '<div class="mr-kpi"><div class="l">10년 − 1년</div><div class="v">' + fmtSigned(cur.s101, 1) + '<small>bp</small></div><div class="s">' + T('만기차가 0bp보다 크면 정상 방향', '満期差が0bpより大きければ正常方向') + '</div></div>';
    html += '<div class="mr-kpi"><div class="l">' + T('곡선 형태', '曲線形状') + '</div><div class="v" style="font-size:17px">' + esc(shape.label) + '</div><div class="s">' + T('기준: 10년−1년 ±30bp', '基準: 10年−1年 ±30bp') + '</div></div>';
    html += '<div class="mr-kpi"><div class="l">' + T('장단기 판정', '長短金利判定') + '</div><div class="v" style="font-size:17px">' + esc(mv.label) + '</div><div class="s">' + (nearest ? esc(nearest.labelText) + ' · 10년−3년 ' + fmtBp(dval) : T('기준: 10년−3년 ±3bp', '基準: 10年−3年 ±3bp')) + '</div></div>';
    el.innerHTML = html;
  }

  function renderCurveCmpTable() {
    var tb = document.querySelector('#mr-curve-cmp tbody');
    if (!tb) return;
    var cur = curveSpreadAt(D.N - 1);
    var rows = '', benches = enabledBenches();
    benches.forEach(function (b) {
      var sp = curveSpreadAt(b.idx);
      var d103 = (sp && cur) ? Math.round((cur.s103 - sp.s103) * 10) / 10 : null;
      var mv = moveOf(d103);
      rows += '<tr><td>' + esc(b.labelText) + '</td><td>' + b.date + '</td>'
        + '<td>' + (sp ? fmtSigned(sp.s103, 1) + 'bp' : '–') + '</td>'
        + '<td>' + (sp ? fmtSigned(sp.s101, 1) + 'bp' : '–') + '</td>'
        + '<td>' + (d103 == null ? '–' : '<span class="' + chgCls(d103) + '">' + fmtBp(d103) + '</span>') + '</td>'
        + '<td>' + (b.id === 'cur' ? '–' : esc(mv.label)) + '</td></tr>';
    });
    tb.innerHTML = rows;
  }

  function renderCurveTable() {
    var thead = document.querySelector('#mr-curve-table thead');
    var tbody = document.querySelector('#mr-curve-table tbody');
    if (!thead || !tbody) return;
    var benches = enabledBenches();
    thead.innerHTML = '<tr><th>' + T('만기', '満期') + '</th>' + benches.map(function (b) {
      return '<th>' + esc(b.labelText) + '<small>' + b.date + '</small></th>';
    }).join('') + '</tr>';
    var curIdx = D.N - 1;
    tbody.innerHTML = CURVE_MATS.map(function (m) {
      var curV = D.daily[m.id][curIdx];
      var cells = benches.map(function (b) {
        var v = D.daily[m.id][b.idx];
        if (v == null) return '<td>–</td>';
        var dv = (curV != null) ? Math.round((v - curV) * 1000) / 10 : null;
        return '<td><b>' + fmtRate(v) + '%</b>' + (b.id === 'cur' ? '' : '<small class="' + (dv == null ? '' : chgCls(dv)) + '">' + (dv == null ? '' : '(' + fmtSigned(dv, 1) + 'bp)') + '</small>') + '</td>';
      }).join('');
      return '<tr><td>' + T(m.name, m.ja) + '</td>' + cells + '</tr>';
    }).join('');
  }

  function renderCurveViews() {
    drawCurveChart();
    renderCurveLegend();
    renderCurveKpis();
    renderCurveCmpTable();
    renderCurveTable();
  }

  /* =====================================================================
     금리 스프레드
     ===================================================================== */
  function spreadSeries(id) { return D.spreads[id]; }

  function spreadStats(id) {
    var sp = spreadSeries(id), sdef = SP[id];
    var n = sp.values.length;
    if (!n) return null;
    var li = n - 1, cur = sp.values[li], cd = sp.dates[li];
    var prev = li > 0 ? sp.values[li - 1] : null;
    function lastLE(target) { var i = bisectRight(sp.dates, target) - 1; return i >= 0 ? sp.values[i] : null; }
    var isM = sdef.freq === 'M';
    var chgD = isM ? null : (prev == null ? null : Math.round((cur - prev) * 10) / 10);
    var chgW = isM ? null : (function () { var v = lastLE(addDays(cd, -7)); return v == null ? null : Math.round((cur - v) * 10) / 10; })();
    var chgM = (function () { var v = lastLE(addMonths(cd, -1)); return v == null ? null : Math.round((cur - v) * 10) / 10; })();
    var chgY = (function () { var v = lastLE(addMonths(cd, -12)); return v == null ? null : Math.round((cur - v) * 10) / 10; })();

    function win(months) {
      var start = addMonths(cd, -months), vals = [], dts = [];
      for (var i = 0; i < n; i++) if (sp.dates[i] >= start && sp.dates[i] <= cd) { vals.push(sp.values[i]); dts.push(sp.dates[i]); }
      if (!vals.length) return null;
      var sum = 0, lo = Infinity, hi = -Infinity, loD = '', hiD = '', le = 0;
      for (i = 0; i < vals.length; i++) {
        sum += vals[i];
        if (vals[i] < lo) { lo = vals[i]; loD = dts[i]; }
        if (vals[i] > hi) { hi = vals[i]; hiD = dts[i]; }
        if (vals[i] <= cur) le++;
      }
      return { avg: sum / vals.length, min: lo, minD: loD, max: hi, maxD: hiD, pct: Math.round(le / vals.length * 1000) / 10, count: vals.length };
    }
    var w1 = win(12), w3 = win(36), w5 = win(60);
    return { id: id, cur: cur, date: cd, prev: prev, chgD: chgD, chgW: chgW, chgM: chgM, chgY: chgY, w1: w1, w3: w3, w5: w5, freq: sdef.freq };
  }

  /* 규칙 기반 급변 알림: 일별 스프레드는 전일 |변동| ≥ 5bp, 월별(수신) 스프레드는 전월 |변동| ≥ 15bp */
  function spreadAlerts() {
    var out = [];
    SPREADS.forEach(function (s) {
      var st = spreadStats(s.id);
      if (!st) return;
      var period = s.freq === 'M' ? 'M' : 'D';
      var delta = s.freq === 'M' ? st.chgM : st.chgD;
      var th = s.freq === 'M' ? 15 : 5;
      if (delta != null && Math.abs(delta) >= th) {
        var prev = Math.round((st.cur - delta) * 10) / 10;
        out.push({ id: s.id, label: T(s.label, s.ja), jaLabel: s.ja, short: T(s.short, s.jaShort), period: period, delta: delta, cur: st.cur, prev: prev, date: st.date, th: th });
      }
    });
    out.sort(function (a, b) { return Math.abs(b.delta) - Math.abs(a.delta); });
    return out;
  }

  function buildSpreadPanel() {
    var root = document.getElementById('mr-spread');
    if (!root) return;
    var j = T, last = D.dates[D.N - 1];
    var chips = SPREAD_GROUPS.map(function (grp) {
      var list = SPREADS.filter(function (s) { return s.group === grp; });
      return '<div class="mr-chip-group"><span class="mr-chip-group-name">' + esc(j(grp, SPREAD_GROUP_JA[grp])) + '</span><div class="mr-chips" role="group" aria-label="' + esc(j(grp + ' 스프레드', SPREAD_GROUP_JA[grp] + ' スプレッド')) + '">'
        + list.map(function (s) {
          return '<button type="button" class="mr-chip" data-spread="' + s.id + '" aria-pressed="' + (state.spread.id === s.id ? 'true' : 'false') + '">' + esc(j(s.short, s.jaShort)) + '</button>';
        }).join('') + '</div></div>';
    }).join('');
    var cmpChips = SPREADS.map(function (s) {
      return '<button type="button" class="mr-chip mr-cmpchip" data-cmp="' + s.id + '" aria-pressed="' + (state.spread.cmp[s.id] ? 'true' : 'false') + '"><i class="sw" style="background:' + s.color + '"></i>' + esc(j(s.short, s.jaShort)) + '</button>';
    }).join('');

    root.innerHTML = '<h2 class="sec">' + j('금리 스프레드', '金利スプレッド') + ' <span class="tag">' + j('기준일 ' + last, '基準日 ' + last) + '</span></h2>'
      + '<p class="sec-desc">' + j('정책·시장, 장단기, 신용, 수신금리 스프레드를 bp(1bp = 0.01%p) 단위로 분석합니다. 1·3·5년 평균, 과거 최고·최저, 현재의 분포상 위치, 전일·전주·전월·전년 대비 변화를 보여 주며, 확대·축소의 해석은 시장 환경에 따라 달라질 수 있습니다.',
        '政策・市場、長短金利、信用、受信金利スプレッドをbp（1bp = 0.01%p）単位で分析します。1・3・5年平均、過去最高・最低、現在の分布上の位置、前日・前週・前月・前年比の変化を表示し、拡大・縮小の解釈は市場環境により異なります。') + '</p>'
      + '<div id="mr-spread-alerts"></div>'
      + '<div class="card"><div class="mr-subhead"><h4>' + j('스프레드 선택', 'スプレッド選択') + '</h4><span class="u">' + j('14개 스프레드', '14スプレッド') + '</span></div>'
      + '<div id="mr-spread-chips">' + chips + '</div></div>'
      + '<div class="mr-kpis" id="mr-spread-kpis"></div>'
      + '<div class="card"><div class="chart-head"><div><h3 id="mr-spread-title">' + j('스프레드 추이', 'スプレッド推移') + '</h3><p class="chart-sub" id="mr-spread-sub"></p></div>'
      + '<div class="mr-seg" id="mr-spread-periods" role="group" aria-label="' + j('조회 기간', '照会期間') + '">'
      + [['1Y', '1년', '1年'], ['3Y', '3년', '3年'], ['5Y', '5년', '5年']].map(function (p) { return '<button type="button" data-speriod="' + p[0] + '" aria-pressed="' + (state.spread.period === p[0] ? 'true' : 'false') + '">' + j(p[1], p[2]) + '</button>'; }).join('') + '</div></div>'
      + '<div class="mr-chart-wrap" id="mr-spread-chartwrap"><svg id="mr-spread-chart" class="mr-svg" viewBox="0 0 680 250" role="img" aria-label="' + j('스프레드 추이 차트', 'スプレッド推移チャート') + '"></svg><div class="mr-tip" id="mr-spread-tip" hidden></div></div>'
      + '<div class="mr-legend" id="mr-spread-legend"></div>'
      + '</div>'
      + '<div class="card"><div class="mr-subhead"><h4>' + j('기간별 통계와 분포상 위치', '期間別統計と分布上の位置') + '</h4><span class="u">' + j('단위: bp · 관측치 기준', '単位: bp · 観測値基準') + '</span></div>'
      + '<div class="mr-table-wrap"><table class="mr-table" id="mr-spread-stats"><thead></thead><tbody></tbody></table></div>'
      + '<div id="mr-spread-pct"></div>'
      + '<p class="mr-note" id="mr-spread-note"></p></div>'
      + '<div class="card"><div class="mr-subhead"><h4>' + j('주요 스프레드 통합 비교', '主要スプレッド統合比較') + '</h4>'
      + '<div class="mr-seg" id="mr-spread-cmpperiods" role="group" aria-label="' + j('비교 기간', '比較期間') + '">'
      + [['1Y', '1년', '1年'], ['3Y', '3년', '3年'], ['5Y', '5년', '5年']].map(function (p) { return '<button type="button" data-cyperiod="' + p[0] + '" aria-pressed="' + (state.spread.cmpPeriod === p[0] ? 'true' : 'false') + '">' + j(p[1], p[2]) + '</button>'; }).join('') + '</div></div>'
      + '<div class="mr-chips" id="mr-spread-cmpchips" role="group" aria-label="' + j('비교할 스프레드 선택', '比較するスプレッド選択') + '" style="margin:0 0 10px">' + cmpChips + '</div>'
      + '<div class="mr-chart-wrap" id="mr-spread-cmpwrap"><svg id="mr-spread-cmpchart" class="mr-svg" viewBox="0 0 680 280" role="img" aria-label="' + j('주요 스프레드 통합 비교 차트', '主要スプレッド統合比較チャート') + '"></svg><div class="mr-tip" id="mr-spread-cmptip" hidden></div></div>'
      + '<div class="mr-legend" id="mr-spread-cmplegend"></div>'
      + '<p class="mr-note">' + j('선택한 스프레드를 같은 축(bp)에 표시합니다. 눈금 차이가 크면 범위가 넓은 스프레드에 맞춰 축이 늘어나므로, 비슷한 크기의 스프레드를 함께 선택하면 변화가 더 잘 보입니다.', '選択したスプレッドを同じ軸（bp）に表示します。目盛の差が大きいと範囲の広いスプレッドに合わせて軸が広がるため、同程度の大きさのスプレッドを選ぶと変化が見やすくなります。') + '</p></div>'
      + '<div class="card"><p class="mr-note" style="margin:0">' + j('출처: 한국은행 ECOS(817Y002·722Y001·121Y002·121Y004), 금융투자협회 채권정보센터 시가평가(은행채 AAA 1년), 미 연준 FOMC. 수신금리 스프레드 4종은 ECOS 신규취급액 기준 월별 가중평균금리로 산출해 월별 빈도이며(해당 월 마지막 영업일의 국고채·기준금리·은행채 값과 비교), 상품 최고금리와는 다릅니다. 전일·전주 변화는 월별 스프레드에 표시하지 않습니다. 급변 알림 규칙: 일별 스프레드 전일 |변동| ≥ 5bp, 월별(수신) 전월 |변동| ≥ 15bp. 스프레드 확대·축소의 해석은 시장 환경에 따라 달라질 수 있으며 단정하지 않습니다.',
        '出所: 韓国銀行 ECOS（817Y002・722Y001・121Y002・121Y004）、金融投資協会 債券情報センター 時価評価（銀行債 AAA 1年）、米連準 FOMC。受信金利スプレッド4種はECOS新規取扱額基準の月別加重平均金利で算出する月次頻度で（当該月最終営業日の国債・基準金利・銀行債の値と比較）、商品最高金利とは異なります。前日・前週の変化は月別スプレッドには表示しません。急変アラート規則: 日別スプレッド前日 |変動| ≥ 5bp、月別（受信）前月 |変動| ≥ 15bp。スプレッドの拡大・縮小の解釈は市場環境により異なり、断定しません。') + '</p></div>';

    root.querySelectorAll('#mr-spread-chips .mr-chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-spread');
        if (state.spread.id === id) return;
        state.spread.id = id;
        root.querySelectorAll('#mr-spread-chips .mr-chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        renderSpreadDetail();
      });
    });
    root.querySelectorAll('#mr-spread-periods button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.spread.period = b.getAttribute('data-speriod');
        root.querySelectorAll('#mr-spread-periods button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        drawSpreadChart(); renderSpreadLegend();
      });
    });
    root.querySelectorAll('#mr-spread-cmpchips .mr-chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-cmp');
        var on = !!state.spread.cmp[id];
        var cnt = 0; SPREADS.forEach(function (s) { if (state.spread.cmp[s.id]) cnt++; });
        if (on && cnt <= 1) return;
        state.spread.cmp[id] = !on;
        b.setAttribute('aria-pressed', !on ? 'true' : 'false');
        drawSpreadCmpChart(); renderSpreadCmpLegend();
      });
    });
    root.querySelectorAll('#mr-spread-cmpperiods button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.spread.cmpPeriod = b.getAttribute('data-cyperiod');
        root.querySelectorAll('#mr-spread-cmpperiods button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        drawSpreadCmpChart();
      });
    });
    var wrap = root.querySelector('#mr-spread-chartwrap');
    wrap.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && e.pressure === 0) return; spreadPointer(e, false); });
    wrap.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; spreadPointer(e, true); });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTip('mr-spread-tip'); });
    var cwrap = root.querySelector('#mr-spread-cmpwrap');
    cwrap.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && e.pressure === 0) return; cmpPointer(e, false); });
    cwrap.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; cmpPointer(e, true); });
    cwrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTip('mr-spread-cmptip'); });
    builtLang.spread = langKey();
  }

  function spreadChangeCell(v) {
    if (v == null) return '<span class="mr-flat">–</span>';
    return '<span class="' + chgCls(v) + '">' + fmtBp(v) + '</span>';
  }

  function renderSpreadAlerts() {
    var el = document.getElementById('mr-spread-alerts');
    if (!el) return;
    var alerts = spreadAlerts();
    if (!alerts.length) { el.innerHTML = ''; return; }
    var html = '<div class="mr-alert-box" style="margin:0 0 14px"><span class="tt">' + T('규칙 기반 급변 알림 ' + alerts.length + '건', 'ルールベース急変アラート ' + alerts.length + '件') + '</span><ul>';
    alerts.slice(0, 6).forEach(function (a) {
      html += '<li><b>' + esc(a.short) + '</b> — ' + (a.period === 'D' ? T('전일', '前日') : T('전월', '前月')) + ' 대비 <b>' + fmtBp(a.delta) + '</b> (' + a.prev.toFixed(1) + ' → ' + a.cur.toFixed(1) + 'bp, ' + a.date + ', ' + T('기준', '基準') + ' ±' + a.th + 'bp)</li>';
    });
    html += '</ul><span style="font-size:11.5px;font-weight:600;color:#92400e;line-height:1.45;word-break:keep-all">'
      + T('해석 참고: 금리 수준 변화·정책·신용 여건 등 여러 요인이 겹칠 수 있어, 스프레드 확대·축소만으로 경기나 신용위험을 단정하지 않습니다. 수치와 기준만 표시합니다.',
        '解釈の参考: 金利水準の変化・政策・信用環境など複数の要因が重なるため、スプレッドの拡大・縮小のみで景気や信用リスクを断定しません。数値と基準のみを表示します。') + '</span></div>';
    el.innerHTML = html;
  }

  function renderSpreadDetail() {
    var st = spreadStats(state.spread.id);
    var sdef = SP[state.spread.id];
    if (!st || !sdef) return;
    var kp = document.getElementById('mr-spread-kpis');
    var isM = sdef.freq === 'M';
    if (kp) {
      kp.innerHTML = ''
        + '<div class="mr-kpi"><div class="l">' + T('현재 스프레드', '現在のスプレッド') + '</div><div class="v">' + fmtSigned(st.cur, 1) + '<small>bp</small></div><div class="s">' + T(sdef.label, sdef.ja) + '<br>' + st.date + (isM ? T(' · 월별(신규취급액 기준)', ' · 月別（新規取扱額基準）') : '') + '</div></div>'
        + '<div class="mr-kpi"><div class="l">' + T('전일 대비', '前日比') + '</div><div class="v">' + (st.chgD == null ? '–' : '<span class="' + chgCls(st.chgD) + '">' + fmtSigned(st.chgD, 1) + '</span><small>bp</small>') + '</div><div class="s">' + (st.chgD == null ? T('월별 통계 — 전일 없음', '月別統計 — 前日なし') : T('직전 관측일 대비', '直前観測日比')) + '</div></div>'
        + '<div class="mr-kpi"><div class="l">' + T('전주 대비', '前週比') + '</div><div class="v">' + (st.chgW == null ? '–' : '<span class="' + chgCls(st.chgW) + '">' + fmtSigned(st.chgW, 1) + '</span><small>bp</small>') + '</div><div class="s">' + (st.chgW == null ? T('월별 통계 — 전주 없음', '月別統計 — 前週なし') : T('1주 전(7일) 이전 최근 관측', '1週前(7日)以前直近観測')) + '</div></div>'
        + '<div class="mr-kpi"><div class="l">' + T('전월 대비', '前月比') + '</div><div class="v">' + (st.chgM == null ? '–' : '<span class="' + chgCls(st.chgM) + '">' + fmtSigned(st.chgM, 1) + '</span><small>bp</small>') + '</div><div class="s">' + T('1개월 전 이전 최근 관측', '1ヶ月前以前直近観測') + '</div></div>'
        + '<div class="mr-kpi"><div class="l">' + T('전년 대비', '前年比') + '</div><div class="v">' + (st.chgY == null ? '–' : '<span class="' + chgCls(st.chgY) + '">' + fmtSigned(st.chgY, 1) + '</span><small>bp</small>') + '</div><div class="s">' + T('1년 전 이전 최근 관측', '1年前以前直近観測') + '</div></div>';
    }
    var title = document.getElementById('mr-spread-title');
    if (title) title.textContent = T(sdef.label, sdef.ja);
    var sub = document.getElementById('mr-spread-sub');
    if (sub) sub.textContent = T('선택 기간의 스프레드(bp) 추이 · 0bp 기준선 · 점선은 최근 1년 평균', '選択期間のスプレッド(bp)推移 · 0bp基準線 · 点線は直近1年平均');
    drawSpreadChart(); renderSpreadLegend();
    renderSpreadStats(st, sdef);
  }

  function renderSpreadLegend() {
    var el = document.getElementById('mr-spread-legend');
    if (!el) return;
    var sdef = SP[state.spread.id];
    el.innerHTML = '<span class="lg"><i style="background:' + sdef.color + '"></i>' + esc(T(sdef.label, sdef.ja)) + ' <b>' + fmtSigned(spreadStats(state.spread.id).cur, 1) + 'bp</b></span>'
      + '<span class="lg"><i class="dash" style="color:#64748b"></i>' + T('최근 1년 평균', '直近1年平均') + '</span>'
      + '<span class="lg"><i class="dash" style="color:#0b1528"></i>' + T('0bp 기준선', '0bp基準線') + '</span>';
  }

  function drawSpreadChart() {
    var svg = document.getElementById('mr-spread-chart');
    if (!svg) return;
    hideTip('mr-spread-tip');
    var sdef = SP[state.spread.id], sp = spreadSeries(state.spread.id);
    var g = geomSpread('detail'), MG = g.MG, W = g.W, H = g.H;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var plotW = W - MG.l - MG.r, plotH = H - MG.t - MG.b;
    var cd = sp.dates[sp.dates.length - 1];
    var months = state.spread.period === '1Y' ? 12 : state.spread.period === '3Y' ? 36 : 60;
    var start = state.spread.period === '5Y' ? D.dates[0] : addMonths(cd, -months);
    var pts = [];
    for (var i = 0; i < sp.dates.length; i++) if (sp.dates[i] >= start && sp.dates[i] <= cd) pts.push({ d: sp.dates[i], t: Date.parse(sp.dates[i] + 'T00:00:00Z'), v: sp.values[i] });
    window.__mrSpreadGeo = { W: W, H: H, MG: MG, pts: pts, spreadId: state.spread.id, t0: pts.length ? pts[0].t : 0, t1: pts.length ? pts[pts.length - 1].t : 1 } ;
    if (pts.length < 2) { svg.innerHTML = ''; return; }
    var lo = 0, hi = 0;
    pts.forEach(function (p) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; });
    /* 최근 1년 평균 */
    var cut1y = addMonths(cd, -12), sum = 0, n = 0;
    pts.forEach(function (p) { if (p.d >= cut1y) { sum += p.v; n++; } });
    var avg1y = n ? sum / n : null;
    if (avg1y != null) { if (avg1y < lo) lo = avg1y; if (avg1y > hi) hi = avg1y; }
    var pad = Math.max(2, (hi - lo) * 0.08);
    var ax = axisTicks(lo - pad, hi + pad, g.small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    var t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    function xOf(t) { return MG.l + plotW * (t - t0) / Math.max(1, t1 - t0); }
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    var nX = g.small ? 4 : 5, used = {};
    for (var k = 0; k < nX; k++) {
      var pi = Math.round((pts.length - 1) * k / (nX - 1));
      if (used[pi]) continue; used[pi] = 1;
      var xx = xOf(pts[pi].t).toFixed(1);
      s += '<text class="mr-tick" x="' + xx + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === nX - 1 ? 'end' : 'middle') + '">' + fmtXTick(pts[pi].d, state.spread.period) + '</text>';
    }
    /* 0bp 기준선 */
    if (yLo <= 0 && yHi >= 0) {
      var zy = yOf(0).toFixed(1);
      s += '<line class="mr-zero" x1="' + MG.l + '" y1="' + zy + '" x2="' + (MG.l + plotW) + '" y2="' + zy + '"/>';
    }
    if (avg1y != null) {
      var ay = yOf(avg1y).toFixed(1);
      s += '<line class="mr-avg" x1="' + MG.l + '" y1="' + ay + '" x2="' + (MG.l + plotW) + '" y2="' + ay + '"/>';
      s += '<text x="' + (MG.l + 4) + '" y="' + (Number(ay) - 4) + '" font-size="10" font-weight="800" fill="#475569">' + T('1년 평균 ', '1年平均 ') + avg1y.toFixed(1) + 'bp</text>';
    }
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + xOf(p.t).toFixed(1) + ',' + yOf(p.v).toFixed(1); }).join(' ');
    s += '<path d="' + d + '" fill="none" stroke="' + sdef.color + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
    if (pts.length <= 26) pts.forEach(function (p) { s += '<circle cx="' + xOf(p.t).toFixed(1) + '" cy="' + yOf(p.v).toFixed(1) + '" r="2.6" fill="' + sdef.color + '" stroke="#fff" stroke-width="1"/>'; });
    var lp = pts[pts.length - 1];
    s += '<circle cx="' + xOf(lp.t).toFixed(1) + '" cy="' + yOf(lp.v).toFixed(1) + '" r="3.6" fill="' + sdef.color + '" stroke="#fff" stroke-width="1.4"/>';
    svg.innerHTML = s;
    svg.setAttribute('aria-label', T(sdef.label, sdef.ja) + ' ' + T('스프레드 추이: 현재 ', 'スプレッド推移: 現在 ') + fmtSigned(lp.v, 1) + 'bp');
  }

  function spreadPointer(e, tap) {
    var wrap = document.getElementById('mr-spread-chartwrap'), svg = document.getElementById('mr-spread-chart'), tip = document.getElementById('mr-spread-tip');
    var geo = window.__mrSpreadGeo; if (!wrap || !svg || !tip || !geo || !geo.pts.length) return;
    var rect = svg.getBoundingClientRect();
    var px = (e.clientX - rect.left) / rect.width * geo.W;
    var MG = geo.MG, plotW = geo.W - MG.l - MG.r;
    var frac = Math.min(1, Math.max(0, (px - MG.l) / plotW));
    var t = geo.t0 + frac * (geo.t1 - geo.t0);
    var best = 0, bd = Infinity;
    geo.pts.forEach(function (p, i) { var dd = Math.abs(p.t - t); if (dd < bd) { bd = dd; best = i; } });
    var p = geo.pts[best];
    if (tap && TIP_KEYS['mr-spread-tip'] === p.t && tipIsOpen('mr-spread-tip')) { hideTip('mr-spread-tip'); return; }
    var sdef = SP[geo.spreadId];
    var html = '<div class="t-date">' + p.d + '</div><div class="t-row"><span class="t-k"><i style="background:' + sdef.color + '"></i>' + esc(T(sdef.short, sdef.jaShort)) + '</span><span class="t-v">' + fmtSigned(p.v, 1) + 'bp</span></div>';
    TIP_KEYS['mr-spread-tip'] = p.t;
    tipShow(tip, wrap, html, e.clientX, e.clientY, rect);
  }

  function renderSpreadStats(st, sdef) {
    var thead = document.querySelector('#mr-spread-stats thead'), tbody = document.querySelector('#mr-spread-stats tbody');
    if (!thead || !tbody) return;
    thead.innerHTML = '<tr><th>' + T('구분', '区分') + '</th><th>' + T('값', '値') + '</th><th>' + T('기준일·비고', '基準日・備考') + '</th></tr>';
    function row(k, v, note) { return '<tr><td>' + k + '</td><td><b>' + v + '</b></td><td>' + note + '</td></tr>'; }
    var rows = '';
    rows += row(T('현재', '現在'), fmtSigned(st.cur, 1) + 'bp', st.date);
    rows += row(T('전일 대비', '前日比'), spreadChangeCell(st.chgD), st.chgD == null ? T('월별 통계', '月別統計') : T('직전 관측일', '直前観測日'));
    rows += row(T('전주 대비', '前週比'), spreadChangeCell(st.chgW), st.chgW == null ? T('월별 통계', '月別統計') : T('1주 전 이전 최근 관측', '1週前以前直近観測'));
    rows += row(T('전월 대비', '前月比'), spreadChangeCell(st.chgM), T('1개월 전 이전 최근 관측', '1ヶ月前以前直近観測'));
    rows += row(T('전년 대비', '前年比'), spreadChangeCell(st.chgY), T('1년 전 이전 최근 관측', '1年前以前直近観測'));
    function avgRow(lbl, w) {
      if (!w) return '';
      var diff = Math.round((st.cur - w.avg) * 10) / 10;
      return row(lbl, w.avg.toFixed(1) + 'bp', T('관측치 ' + w.count + '개 · 현재 − 평균 ', '観測値 ' + w.count + '件 · 現在 − 平均 ') + fmtBp(diff));
    }
    rows += avgRow(T('최근 1년 평균', '直近1年平均'), st.w1);
    rows += avgRow(T('최근 3년 평균', '直近3年平均'), st.w3);
    rows += avgRow(T('최근 5년 평균', '直近5年平均'), st.w5);
    if (st.w5) {
      rows += row(T('최근 5년 최고', '直近5年最高'), st.w5.max.toFixed(1) + 'bp', st.w5.maxD);
      rows += row(T('최근 5년 최저', '直近5年最低'), st.w5.min.toFixed(1) + 'bp', st.w5.minD);
      rows += row(T('5년 분포상 위치', '5年分布上の位置'), T('백분위 ', '百分位 ') + st.w5.pct.toFixed(1) + '%', T('관측치 중 현재 값 이하 비중 · 표본 ' + st.w5.count + '개', '観測値のうち現在値以下の割合 · 標本 ' + st.w5.count + '件'));
    }
    tbody.innerHTML = rows;
    var pctEl = document.getElementById('mr-spread-pct');
    if (pctEl && st.w5) {
      pctEl.innerHTML = '<div style="margin-top:10px"><div class="mr-subhead" style="margin-bottom:2px"><h4 style="font-size:13px">' + T('최근 5년 분포에서 현재 위치', '直近5年分布での現在位置') + '</h4><span class="u">' + T('0% = 5년 최저 · 100% = 5년 최고', '0% = 5年最低 · 100% = 5年最高') + '</span></div>'
        + '<div class="mr-pct" role="img" aria-label="' + T('분포상 위치 백분위 ', '分布上の位置 百分位 ') + st.w5.pct.toFixed(1) + '%"><i style="left:' + Math.min(100, Math.max(0, st.w5.pct)).toFixed(1) + '%"></i></div></div>';
    }
    var noteEl = document.getElementById('mr-spread-note');
    if (noteEl) noteEl.textContent = T('통계는 ' + sdef.label + ' 시계열(' + (sdef.freq === 'M' ? '월별, 신규취급액 기준' : '일별') + ')의 관측치만으로 계산합니다. 평균은 단순평균, 최고·최저는 최근 5년 관측치 기준이며, 분포상 위치(백분위)는 최근 5년 관측치 중 현재 값 이하인 값의 비중입니다.',
      '統計は' + sdef.ja + '時系列（' + (sdef.freq === 'M' ? '月別、新規取扱額基準' : '日別') + '）の観測値のみで計算します。平均は単純平均、最高・最低は直近5年観測値基準、分布上の位置（百分位）は直近5年観測値のうち現在値以下の割合です。');
  }

  function cmpSelectedIds() { return SPREADS.filter(function (s) { return state.spread.cmp[s.id]; }).map(function (s) { return s.id; }); }

  function renderSpreadCmpLegend() {
    var el = document.getElementById('mr-spread-cmplegend');
    if (!el) return;
    el.innerHTML = cmpSelectedIds().map(function (id) {
      var s = SP[id], st = dipStats(id);
      return '<span class="lg"><i style="background:' + s.color + '"></i>' + esc(T(s.short, s.jaShort)) + (st ? ' <b>' + fmtSigned(st[st.length - 1].v, 1) + 'bp</b>' : '') + '</span>';
    }).join('');
  }
  function dipStats(id) {
    var sp = spreadSeries(id);
    return sp.dates.map(function (d, i) { return { d: d, v: sp.values[i], t: Date.parse(d + 'T00:00:00Z') }; });
  }

  function drawSpreadCmpChart() {
    var svg = document.getElementById('mr-spread-cmpchart');
    if (!svg) return;
    hideTip('mr-spread-cmptip');
    var ids = cmpSelectedIds();
    var g = geomSpread('cmp'), MG = g.MG, W = g.W, H = g.H;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var plotW = W - MG.l - MG.r, plotH = H - MG.t - MG.b;
    var last = D.dates[D.N - 1];
    var months = state.spread.cmpPeriod === '1Y' ? 12 : state.spread.cmpPeriod === '3Y' ? 36 : 60;
    var start = state.spread.cmpPeriod === '5Y' ? D.dates[0] : addMonths(last, -months);
    var t0 = Date.parse(start + 'T00:00:00Z'), t1 = Date.parse(last + 'T00:00:00Z');
    var series = [], lo = 0, hi = 0;
    ids.forEach(function (id) {
      var all = dipStats(id), pts = all.filter(function (p) { return p.d >= start && p.d <= last; });
      if (!pts.length) return;
      series.push({ id: id, def: SP[id], pts: pts });
      pts.forEach(function (p) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; });
    });
    window.__mrCmpGeo = { W: W, H: H, MG: MG, series: series, t0: t0, t1: t1, start: start, end: last };
    if (!series.length) { svg.innerHTML = ''; return; }
    var pad = Math.max(2, (hi - lo) * 0.08);
    var ax = axisTicks(lo - pad, hi + pad, g.small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function xOf(t) { return MG.l + plotW * (t - t0) / Math.max(1, t1 - t0); }
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    var nX = g.small ? 4 : 5;
    for (var k = 0; k < nX; k++) {
      var tk = t0 + (t1 - t0) * k / (nX - 1);
      var xx = xOf(tk).toFixed(1);
      s += '<line class="mr-grid-v" x1="' + xx + '" y1="' + MG.t + '" x2="' + xx + '" y2="' + (MG.t + plotH) + '"/>';
      var iso = new Date(Math.round(tk / 86400000) * 86400000).toISOString().slice(0, 10);
      s += '<text class="mr-tick" x="' + xx + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === nX - 1 ? 'end' : 'middle') + '">' + fmtXTick(iso, state.spread.cmpPeriod) + '</text>';
    }
    if (yLo <= 0 && yHi >= 0) {
      var zy = yOf(0).toFixed(1);
      s += '<line class="mr-zero" x1="' + MG.l + '" y1="' + zy + '" x2="' + (MG.l + plotW) + '" y2="' + zy + '"/>';
    }
    series.forEach(function (sr) {
      var d = sr.pts.map(function (p, i) { return (i ? 'L' : 'M') + xOf(p.t).toFixed(1) + ',' + yOf(p.v).toFixed(1); }).join(' ');
      s += '<path d="' + d + '" fill="none" stroke="' + sr.def.color + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>';
      var lp = sr.pts[sr.pts.length - 1];
      s += '<circle cx="' + xOf(lp.t).toFixed(1) + '" cy="' + yOf(lp.v).toFixed(1) + '" r="3.2" fill="' + sr.def.color + '" stroke="#fff" stroke-width="1.2"/>';
    });
    svg.innerHTML = s;
    svg.setAttribute('aria-label', T('주요 스프레드 통합 비교 차트', '主要スプレッド統合比較チャート') + ': ' + series.map(function (sr) { return T(sr.def.short, sr.def.jaShort); }).join(', '));
  }

  function cmpPointer(e, tap) {
    var wrap = document.getElementById('mr-spread-cmpwrap'), svg = document.getElementById('mr-spread-cmpchart'), tip = document.getElementById('mr-spread-cmptip');
    var geo = window.__mrCmpGeo; if (!wrap || !svg || !tip || !geo || !geo.series.length) return;
    var rect = svg.getBoundingClientRect();
    var px = (e.clientX - rect.left) / rect.width * geo.W;
    var MG = geo.MG, plotW = geo.W - MG.l - MG.r;
    var frac = Math.min(1, Math.max(0, (px - MG.l) / plotW));
    var t = geo.t0 + frac * (geo.t1 - geo.t0);
    var iso = new Date(t).toISOString().slice(0, 10);
    if (tap && TIP_KEYS['mr-spread-cmptip'] === iso && tipIsOpen('mr-spread-cmptip')) { hideTip('mr-spread-cmptip'); return; }
    var html = '<div class="t-date">' + iso + '</div>';
    geo.series.forEach(function (sr) {
      var best = null, bd = Infinity;
      sr.pts.forEach(function (p) { var dd = Math.abs(p.t - t); if (dd < bd) { bd = dd; best = p; } });
      if (!best) return;
      html += '<div class="t-row"><span class="t-k"><i style="background:' + sr.def.color + '"></i>' + esc(T(sr.def.short, sr.def.jaShort)) + '</span><span class="t-v">' + fmtSigned(best.v, 1) + 'bp <small style="color:#cbd5e1">' + best.d.slice(5) + '</small></span></div>';
    });
    TIP_KEYS['mr-spread-cmptip'] = iso;
    tipShow(tip, wrap, html, e.clientX, e.clientY, rect);
  }

  /* =====================================================================
     하위 메뉴 전환 · 공개 API
     ===================================================================== */
  function goTo(sub, preset) {
    if (sub === 'spread' && preset && preset.spread) state.spread.id = preset.spread;
    if (sub === 'rates' && preset && preset.select) {
      var sel = {};
      preset.select.forEach(function (id) { sel[id] = true; });
      state.rates.selected = sel;
    }
    if (sub === 'curve' && preset && preset.curve) Object.assign(state.curve, preset.curve);
    if (typeof window.applySubTab === 'function') {
      try { window.applySubTab('market', sub); } catch (e) { show(sub); }
    } else show(sub);
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
  }

  var lastShownSub = '';
  function show(sub) {
    if (!sub) sub = state.sub || 'summary';
    if (lastShownSub !== sub) hideAllTips();
    state.sub = sub;
    lastShownSub = sub;
    if (!D) return;
    if (sub === 'summary') { renderBriefing(); return; }
    if (sub === 'rates') {
      if (!document.querySelector('#mr-rates #mr-rate-chart') || builtLang.rates !== langKey()) buildRatesPanel();
      updateRateViews();
      return;
    }
    if (sub === 'curve') {
      if (!document.querySelector('#mr-curve #mr-curve-chart') || builtLang.curve !== langKey()) buildCurvePanel();
      renderCurveViews();
      return;
    }
    if (sub === 'spread') {
      if (!document.querySelector('#mr-spread #mr-spread-chart') || builtLang.spread !== langKey()) {
        buildSpreadPanel();
        renderSpreadAlerts();
        renderSpreadDetail();
        drawSpreadCmpChart();
        renderSpreadCmpLegend();
      } else {
        renderSpreadAlerts();
        renderSpreadDetail();
        drawSpreadCmpChart();
        renderSpreadCmpLegend();
      }
    }
  }

  function rerenderCurrent() {
    if (!D) return;
    if (state.sub === 'summary') { renderBriefing(); return; }
    /* 언어 전환: 패널 문구를 현재 언어로 다시 그립니다(지표 선택·기간 등 상태는 유지). */
    if (state.sub === 'rates') { buildRatesPanel(); updateRateViews(); }
    else if (state.sub === 'curve') { buildCurvePanel(); renderCurveViews(); }
    else if (state.sub === 'spread') {
      buildSpreadPanel(); renderSpreadAlerts(); renderSpreadDetail(); drawSpreadCmpChart(); renderSpreadCmpLegend();
    }
  }

  var globalBound = false;
  function bindGlobal() {
    if (globalBound) return;
    globalBound = true;
    document.addEventListener('click', function (e) {
      var lb = e.target && e.target.closest ? e.target.closest('.lang-btn') : null;
      if (lb) setTimeout(function () { rerenderCurrent(); }, 40);
      ['mr-rate-tip', 'mr-curve-tip', 'mr-spread-tip', 'mr-spread-cmptip'].forEach(function (id) {
        var t = document.getElementById(id);
        if (!t || t.hidden) return;
        var wrap = t.parentElement;
        if (wrap && !wrap.contains(e.target)) hideTip(id);
      });
    });
    var rt = 0;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () {
        var sec = document.getElementById('view-market');
        if (!sec || !sec.classList.contains('active') || !D) return;
        if (state.sub === 'rates') drawRateChart();
        else if (state.sub === 'curve') renderCurveViews();
        else if (state.sub === 'spread') { drawSpreadChart(); drawSpreadCmpChart(); }
      }, 160);
    });
  }

  function mount() {
    if (mounted && D) return Promise.resolve();
    if (mounted && !D) return loadData().then(function () { mounted = true; });
    return loadData().then(function () {
      mounted = true;
      state.curve.customDate = addMonths(D.dates[D.N - 1], -6);
      bindGlobal();
      renderBriefing();
      if (state.sub && state.sub !== 'summary') show(state.sub);
    }).catch(function (e) {
      var msg = T('시장 금리 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', '市場金利データを読み込めませんでした。少し後でもう一度お試しください。');
      ['mr-brief', 'mr-rates', 'mr-curve', 'mr-spread'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.innerHTML = '<p class="sec-desc" style="padding:24px 0;color:#475569;font-weight:600">' + msg + '</p>';
      });
      throw e;
    });
  }

  window.MarketRates = {
    mount: mount,
    show: show,
    goTo: goTo,
    state: state,
    get mounted() { return mounted && !!D; },
    _debug: function () { return { N: D ? D.N : 0, dates: D ? D.dates.length : 0, spreads: D ? Object.keys(D.spreads).length : 0 }; }
  };
})();
