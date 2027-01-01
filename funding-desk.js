/* 모두의 저축은행 — 수신 탭 2단계: 은행·저축은행 비교 / 선행·후행 분석 / 수신 경쟁 포지셔닝
 * -----------------------------------------------------------------------------
 * · index.html 의 수신 탭(#view-deposits)에 들어올 때 funding-desk.js · funding-data.json 을 1회 지연 로딩합니다.
 * · 수신 하위 메뉴: 정기예금 순위(기존) / 은행·저축은행 비교 / 선행·후행 분석 / 수신 경쟁 포지셔닝
 * · 데이터(공개):
 *     - 금융감독원 금융상품통합비교공시 금융상품한눈에(finlife.fss.or.kr) 정기예금 6·12·24·36개월 (2026-12-23 조회)
 *     - 저축은행중앙회 소비자포털 79개사 12개월 정기예금 — 완료 월별 스냅샷(2025.12~2026.12, 각 월 마지막 관측일 · index.html DEP79)
 *       + 현재 관측(최신 조회일 스냅샷 = funding-data.json snapshots.days 최신·index.html DEP79.cur)
 *     - 한국은행 ECOS 121Y002·121Y004 월별 신규취급액 금리, 817Y002 시장금리, 722Y001 기준금리 (market-rates.json)
 *     - 14개사 2026.09.30 통일경영공시 (index.html BANKS / TS)
 * · 값이 없는 칸은 null 로 두고 임의 추정·보간하지 않습니다. LLM·외부 AI API 미사용.
 *   모든 문장은 관측 수치와 사전에 정한 규칙으로만 만들고, 사분면 위치만으로 유동성·건전성을 단정하지 않습니다.
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.FundingDesk) return;

  var DATA_URL = '/funding-data.json';
  var DATA = null, D = null, mounted = false;
  var builtLang = { compare: '', lag: '', pos: '' };

  var C_BANK = '#1d4ed8', C_SB = '#0d9488', C_MAX = '#1d4ed8', C_BASE = '#ea580c', C_UP = '#b42318', C_DOWN = '#1d4ed8';
  var C_FAM = { '금융지주': '#1d4ed8', '보험': '#7c3aed', '증권': '#ea580c', '기타': '#0d9488' };
  var FAM_JA = { '금융지주': '金融持株', '보험': '保険', '증권': '証券', '기타': 'その他' };
  /* 은행 약칭 일본어 표기(차트·표) — 저축은행 79개사 약칭은 i18n 사전에 있습니다. */
  var BANK_JA = { '부산': '釜山', '광주': '光州', '전북': '全北', '경남': '慶南', '제주': '済州', '국민': '国民', '신한': '新韓', '하나': 'ハナ', '우리': 'ウリ', '농협': '農協', '기업': '企業', '산업': '産業', '수협': '水協', '카카오': 'カカオ', 'ケ': 'ケ', '케이': 'ケイ', '토스': 'トス', 'iM': 'iM', 'SC': 'SC', 'IBK': 'IBK' };
  var PROD_JA = {
    '정기예금(1년변동금리)': '定期預金（1年変動金利）',
    'OK e-안심앱플러스정기예금6 (변동금리)': 'OK e-安心アプリプラス定期預金6（変動金利）',
    '한투 ACE e-정기예금': 'ハントゥ ACE e-定期預金',
    'e-정기예금': 'e-定期預金',
    '처음만난예금(모바일전용)': '初めて出会う預金（モバイル専用）',
    'Fi 하이브리드 정기예금 (대면)': 'Fi ハイブリッド定期預金（対面）',
    'e-더드림정기예금': 'e-ザ・ドリーム定期預金',
    'DreamBig E-정기예금': 'DreamBig E-定期預金',
    '내맘대로 중도해지 정기예금': '気ままに中途解約定期預金',
    '비대면 회전식 정기예금(변동금리상품)': '非対面回転式定期預金（変動金利商品）',
    '♥회전정기예금(창구 전용) (평촌, 부천)': '♥回転定期預金（窓口専用）（平村、富川）',
    '플러스회전식정기예금': 'プラス回転式定期預金',
    '정기예금': '定期預金'
  };
  function jaCo(s) { return isJa() && BANK_JA[s] ? BANK_JA[s] : s; }
  function jaProd(s) { return isJa() && PROD_JA[s] ? PROD_JA[s] : s; }

  /* ---------- 공통 유틸 ---------- */
  function isJa() {
    try {
      if (window.SB_I18N && typeof window.SB_I18N.current === 'function') return window.SB_I18N.current() === 'ja';
      return localStorage.getItem('sb-lang') === 'ja';
    } catch (e) { return false; }
  }
  function T(ko, ja) { return isJa() ? ja : ko; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function fmt(v, d) { return isNum(v) ? Number(v).toFixed(d == null ? 2 : d) : '–'; }
  function fSigned(v, d) {
    if (!isNum(v)) return '–';
    var m = Math.pow(10, d == null ? 2 : d);
    var r = Math.round(v * m) / m;
    if (Object.is(r, -0)) r = 0;
    return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(d == null ? 2 : d);
  }
  function fBp(v, d) { var s = fSigned(v, d == null ? 1 : d); return s === '–' ? s : s + 'bp'; }
  function fPp(v, d) { var s = fSigned(v, d == null ? 2 : d); return s === '–' ? s : s + '%p'; }
  function chgCls(v) { return !isNum(v) ? 'mr-flat' : v > 0 ? 'mr-up' : v < 0 ? 'mr-down' : 'mr-flat'; }
  function chgSpan(v, fn) { if (!isNum(v)) return '<span class="mr-flat">–</span>'; return '<span class="' + chgCls(v) + '">' + (fn ? fn(v) : fSigned(v, 1)) + '</span>'; }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function escAttr(s) { return esc(s).replace(/'/g, '&#39;'); }

  /* v54: 내 기준 저축은행 — index.html 이 노출한 window.SBMyBank(읽기 전용)와 sb:mybank 이벤트 사용 */
  function myBankName() { return (window.SBMyBank && window.SBMyBank.name) ? window.SBMyBank.name : ''; }
  function isMyBank(n) { try { return !!(window.SBMyBank && window.SBMyBank.is && window.SBMyBank.is(n)); } catch (e) { return false; } }
  function applyMyBank(root) { try { if (window.SBMyBank && window.SBMyBank.apply) window.SBMyBank.apply(root || document); } catch (e) {} }

  function niceStep(range, count) {
    if (!(range > 0)) return 1;
    var raw = range / Math.max(1, count - 1);
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var norm = raw / mag;
    var step = norm < 1.5 ? 1 : norm < 2.25 ? 2 : norm < 3.5 ? 2.5 : norm < 7 ? 5 : 10;
    return step * mag;
  }
  function axisTicks(lo, hi, count) {
    if (!(hi > lo)) { hi = lo + 1; }
    var step = niceStep(hi - lo, count);
    var start = Math.floor(lo / step + 1e-9) * step;
    var end = Math.ceil(hi / step - 1e-9) * step;
    var out = [];
    for (var v = start; v <= end + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
    if (out.length < 2) out = [lo, hi];
    return { ticks: out, step: step };
  }
  function fmtTick(v, step) {
    var d = Math.round(step * 1e6) / 1e6;
    var dec = d >= 1 ? 0 : (Math.abs(d * 10 - Math.round(d * 10)) < 1e-6 ? 1 : (Math.abs(d * 100 - Math.round(d * 100)) < 1e-6 ? 2 : 3));
    return Number(v).toFixed(dec);
  }
  function smallGeom(W, H, ml, mr, mt, mb) { return { small: window.innerWidth <= 640, W: W, H: H, MG: { l: ml, r: mr, t: mt, b: mb } }; }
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
  var TIP_KEYS = {};
  function tipIsOpen(id) { var t = document.getElementById(id); return !!(t && !t.hidden); }
  function hideTipEl(id) { var t = document.getElementById(id); if (t) t.hidden = true; TIP_KEYS[id] = null; }
  function hideAllTips() {
    ['fd-gap-tip', 'fd-hist-tip', 'fd-ev-tip', 'fd-lag-level-tip', 'fd-pos-tip'].forEach(function (id) { hideTipEl(id); });
  }
  if (typeof window.__sbRegisterTipCleanup === 'function') window.__sbRegisterTipCleanup(hideAllTips);

  /* ---------- 데이터 로드 ---------- */
  function loadData() {
    if (DATA) return Promise.resolve(DATA);
    return fetch(DATA_URL, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) { DATA = j; return DATA; });
  }

  /* ---------- v130: 날짜 바인딩 ----------
     화면 문구의 기준일은 문자열 일괄 치환이 아니라 자료 필드에서 각각 읽습니다.
     · 현재 관측일(cur)      = meta.productAsOf (중앙회 79개사 12개월 정기예금 최신 조회일)
     · 금융상품한눈에(fin)   = meta.sources[fss-finlife].asOf
     · 공시 기준일(disc)     = meta.disclosureAsOf (14개사 통일경영공시 분기)
     · ECOS 기준월·발표일    = meta.sources[ecos-121y002-121y004].asOf · meta.ecosReleaseDate (또는 ecosNote의 'YYYY-MM-DD 발표')
     · 월별 이력 마지막 관측 = history.dates[]·dateFull[] 마지막 항목 (완료 월, 새 달 관측으로 덮지 않음) */
  function fdMd(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? m[2] + '/' + m[3] : String(iso || ''); }
  function fdDot(iso) { return String(iso || '').replace(/-/g, '.'); }
  function fdSrcAsOf(id) {
    var s = (DATA && DATA.meta && Array.isArray(DATA.meta.sources)) ? DATA.meta.sources : [];
    for (var i = 0; i < s.length; i++) if (s[i].id === id) return String(s[i].asOf || '');
    return '';
  }
  function fdDates() {
    var meta = (DATA && DATA.meta) || {};
    var cur = String(meta.productAsOf || meta.asOf || '');
    var fin = fdSrcAsOf('fss-finlife');
    var disc = String(meta.disclosureAsOf || fdSrcAsOf('fisis-q3') || '');
    var ecosYm = fdSrcAsOf('ecos-121y002-121y004') || ((DATA && DATA.gapMonthly && DATA.gapMonthly.dates && DATA.gapMonthly.dates.length) ? DATA.gapMonthly.dates[DATA.gapMonthly.dates.length - 1] : '');
    var ecosRel = String(meta.ecosReleaseDate || '');
    if (!ecosRel && meta.ecosNote) { var mm = /(\d{4}-\d{2}-\d{2})\s*발표/.exec(String(meta.ecosNote)); if (mm) ecosRel = mm[1]; }
    var hist = (DATA && DATA.history) || {};
    var hD = Array.isArray(hist.dates) ? hist.dates : [], hF = Array.isArray(hist.dateFull) ? hist.dateFull : [];
    var hn = hD.length;
    return {
      cur: cur, curMd: fdMd(cur), curDot: fdDot(cur),
      fin: fin, finMd: fdMd(fin), finDot: fdDot(fin),
      disc: disc, discDot: fdDot(disc), discMd: fdMd(disc),
      ecosYm: ecosYm, ecosRel: ecosRel, ecosRelDot: fdDot(ecosRel),
      histFirst: hD[0] || '', histLast: hD[hn - 1] || '', histLastFull: hF[hn - 1] || '', histLastMd: fdMd(hF[hn - 1] || ''), histN: hn,
      histFirstYm: String(hF[0] || '').slice(0, 7).replace('-', '.'), histLastYm: String(hF[hn - 1] || '').slice(0, 7).replace('-', '.')
    };
  }
  function fdD() { return (D && D.dates) || fdDates(); }

  function prepare() {
    D = { sub: 'compare' };
    D.mats = DATA.product.maturities;
    D.p = DATA.product;
    D.events = DATA.policy.events;
    D.monthly = DATA.lag.monthly;
    D.corr = DATA.lag.corr;
    D.bankByName = {}; D.bankByShort = {};
    if (typeof BANKS !== 'undefined' && BANKS.length) {
      BANKS.forEach(function (b) { D.bankByName[b.name] = b; D.bankByShort[b.short] = b; });
    }
    D.disclByShort = {};
    DATA.disclosure14.forEach(function (d) { D.disclByShort[d.s] = d; });
    D.tsByName = {}; D.tsByShort = {};
    if (typeof TS !== 'undefined' && TS.banks) {
      TS.banks.forEach(function (b) { D.tsByName[b.name] = b.v; });
      BANKS.forEach(function (b) { if (D.tsByName[b.name]) D.tsByShort[b.short] = D.tsByName[b.name]; });
    }
    D.qLabels = (typeof TS !== 'undefined' && TS.labels) ? TS.labels.slice() : [];
    /* v130: 현재 관측 = snapshots.days 최신 관측(관측일 오름차순 마지막). 월별 이력(DEP79.banks[].t/b — 2026-12-31)과 분리 */
    D.obs = null;
    if (DATA.snapshots && Array.isArray(DATA.snapshots.days) && DATA.snapshots.days.length) {
      var sd = DATA.snapshots.days.slice().sort(function (x, y) { return String(x.date).localeCompare(String(y.date)); });
      var lastObs = sd[sd.length - 1];
      if (lastObs && Array.isArray(lastObs.t) && typeof DEP79 !== 'undefined' && DEP79.banks && lastObs.t.length === DEP79.banks.length) D.obs = lastObs;
    }
    D.curObsDate = (D.obs && D.obs.date) ? D.obs.date : String(DATA.meta.productAsOf || '');
    D.curRateByShort = {};
    if (typeof DEP79 !== 'undefined' && DEP79.banks) {
      D.dep79 = DEP79;
      D.sb79 = DEP79.banks.map(function (b, i) {
        var n = b.t.length - 1;
        return {
          a: b.a, n: b.n,
          max: (D.obs && isNum(D.obs.t[i])) ? D.obs.t[i] : b.t[n],
          base: (D.obs && Array.isArray(D.obs.b)) ? (isNum(D.obs.b[i]) ? D.obs.b[i] : null) : b.b[n],
          prod: (D.obs && Array.isArray(D.obs.p) && D.obs.p[i]) ? D.obs.p[i] : b.p,
          hist: b.t, histBase: b.b
        };
      });
      if (D.obs) {
        var idxByName = {};
        DEP79.banks.forEach(function (b, i) { idxByName[b.n] = i; });
        (DATA.disclosure14 || []).forEach(function (d) {
          var k = idxByName[d.n];
          if (k == null) return;
          D.curRateByShort[d.s] = { td: D.obs.t[k], tdBase: D.obs.b[k], date: D.obs.date };
        });
      }
    } else { D.sb79 = []; }
    D.dates = fdDates();
    /* 금융상품 한눈에 회사별 대표상품 룩업: { '6': {name: obj}, ... } (SB) */
    D.flSB = {}; D.flBank = {};
    D.mats.forEach(function (m) {
      var a = {}, b = {};
      DATA.product.companies[String(m)].sb.forEach(function (c) { a[c.n] = c; });
      DATA.product.companies[String(m)].bank.forEach(function (c) { b[c.n] = c; });
      D.flSB[m] = a; D.flBank[m] = b;
    });
    D.posHist = DATA.posHistory;
    D.histByShort = {};
    Object.keys(DATA.posHistory.byShort).forEach(function (s) { D.histByShort[s] = DATA.posHistory.byShort[s]; });
    D.today = DATA.meta.productAsOf;
    /* v102: 수신 경쟁 포지셔닝 — 14개사 cohort(disclosure14, 공시 평균 수신금리 비교 대상)로 고정 */
    D.cohort = (Array.isArray(DATA.disclosure14) ? DATA.disclosure14 : []).map(function (d) {
      return D.bankByShort[d.s] || D.bankByName[d.n];
    }).filter(function (b) { return !!(b && b.fund); });
    /* v102: 시점은 TS.periods(YYYY-MM)·posHistory.dates에서 동적으로 매핑 — 하드코딩 인덱스 제거 */
    D.periods = buildPosPeriods();
    if (pState.period == null || pState.period < 0 || pState.period >= D.periods.length) pState.period = D.periods.length - 1;
  }

  /* =====================================================================
     SECTION 6 — 은행·저축은행 비교
     ===================================================================== */
  var cState = { pick: ['JT저축은행', 'OK저축은행', '애큐온저축은행'] };

  function buildComparePanel() {
    var root = document.getElementById('fd-compare');
    if (!root) return;
    var FD = fdD();
    root.innerHTML =
      '<h2 class="sec">' + T('은행·저축은행 비교', '銀行・貯蓄銀行比較') + ' <span class="tag">' + T('금리 ' + FD.cur + ' 조회 · 공시 ' + FD.discDot, '金利 ' + FD.cur + ' 照会・開示 ' + FD.discDot) + '</span></h2>'
      + '<p class="sec-desc">' + T('6·12·24·36개월 정기예금 금리를 은행과 저축은행으로 나눠 비교합니다. 막대·상자에 쓰는 금리는 금융회사마다 대표상품 1개(최고 우대금리가 가장 높은 상품, 동률이면 기본금리가 높은 순)를 고른 뒤 계산했고, 기본금리와 최고 우대금리를 구분해 보여 줍니다.',
        '6・12・24・36か月定期預金の金利を銀行と貯蓄銀行に分けて比較します。棒・箱に使う金利は金融会社ごとに代表商品1つ（最高優遇金利が最も高い商品、同率なら基本金利が高い順）を選んで計算し、基本金利と最高優遇金利を区別して示します。') + '</p>'
      + '<div class="mr-kpis" id="fd-cmp-kpis"></div>'
      + '<div class="card mt14">'
      + '  <div class="chart-head"><div><h3>' + T('만기별 정기예금 금리 — 은행 vs 저축은행', '満期別定期預金金利 — 銀行 vs 貯蓄銀行') + '</h3>' + '<span class="fd-badge">' + T('금융상품한눈에 · ' + FD.finMd, '金融商品一目 · ' + FD.finMd) + '</span>'
      +   '<p class="chart-sub">' + T('막대 = 금융회사별 대표상품의 최고 우대금리 평균, ◇ = 같은 상품의 기본금리 평균. 최고 우대금리는 우대조건을 충족했을 때 적용되는 금리입니다.', '棒＝金融会社別代表商品の最高優遇金利平均、◇＝同じ商品の基本金利平均。最高優遇金利は優遇条件を満たした場合に適用される金利です。') + '</p></div>'
      +   '<span class="unit">' + T('단위: 연 %', '単位：年 %') + '</span></div>'
      + '  <div class="mr-legend" id="fd-matbars-legend"></div>'
      + '  <div class="mr-chart-wrap"><svg id="fd-matbars" class="mr-svg" role="img" aria-label="' + escAttr(T('만기별 정기예금 평균금리 비교', '満期別定期預金平均金利比較')) + '"></svg></div>'
      + '  <div class="mr-table-wrap mt10"><table class="mr-table" id="fd-mattable"></table></div>'
      + '  <p class="mr-note" id="fd-mattable-note"></p>'
      + '  <details class="fd-xc" id="fd-mattable-xc" hidden></details>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('만기별 최고 우대금리 분포', '満期別最高優遇金利の分布') + '</h3>' + '<span class="fd-badge">' + T('금융상품한눈에 · ' + FD.finMd, '金融商品一目 · ' + FD.finMd) + '</span>'
      +   '<p class="chart-sub">' + T('상자 = 25~75백분위, 가운데 굵은 선 = 중앙값, 수염 = 최소·최대, 점 하나가 회사 1곳입니다.', '箱＝25〜75パーセンタイル、中央の太線＝中央値、ひげ＝最小・最大、点1つが会社1社です。') + '</p></div>'
      +   '<span class="unit">' + T('단위: 연 %', '単位：年 %') + '</span></div>'
      + '  <div class="mr-legend" id="fd-box-legend"></div>'
      + '  <div class="mr-chart-wrap"><svg id="fd-matbox" class="mr-svg" role="img" aria-label="' + escAttr(T('만기별 최고 우대금리 분포 상자그림', '満期別最高優遇金利の分布箱図')) + '"></svg></div>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('‘업권 평균’ 산출 방식별 비교', '「業界平均」算出方式別の比較') + '</h3>' + '<span class="fd-badge">' + T('금융상품한눈에 ' + FD.finMd + ' · 중앙회 ' + FD.curMd, '金融商品一目 ' + FD.finMd + ' · 中央会 ' + FD.curMd) + '</span>'
      +   '<p class="chart-sub">' + T('같은 업권 평균도 기준(금융회사 기준 · 상품 기준 · 잔액가중)에 따라 달라집니다. 12개월 정기예금 최고 우대금리 기준입니다.', '同じ業界平均でも基準（金融会社基準・商品基準・残高加重）によって異なります。12か月定期預金の最高優遇金利基準です。') + '</p></div></div>'
      + '<p class="fd-diffnote">' + T('출처·기준일 다름: 금융상품한눈에(' + FD.finMd + ') · 중앙회 공시(' + FD.curMd + ') · 공시 평균 수신금리(' + FD.discDot + ')', '出典・基準日が異なる: 金融商品一目(' + FD.finMd + ') · 中央会公示(' + FD.curMd + ') · 開示平均受信金利(' + FD.discDot + ')') + '</p>'
      + '  <div class="mr-table-wrap"><table class="mr-table" id="fd-method-table"></table></div>'
      + '  <p class="mr-note" id="fd-method-note"></p>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('공시 평균 수신금리 vs 12개월 정기예금 상품금리 (14개사)', '開示平均受信金利 vs 12か月定期預金商品金利（14社）') + '</h3>' + '<span class="fd-badge">' + T('중앙회 공시 · ' + FD.curMd + ' · 공시 평균 ' + FD.discMd, '中央会公示 · ' + FD.curMd + ' · 開示平均 ' + FD.discMd) + '</span>'
      +   '<p class="chart-sub">' + T('공시 평균 수신금리 = 예수금 평균잔액 대비 실제 지급 이자율(2026년 1~3분기 누적·연환산, 요구불 예금 포함). 상품금리 = 신규 고객에게 제시하는 12개월 정기예금 기본금리·최고 우대금리(' + FD.cur + '). 두 값은 정의와 기준일이 달라 합산하지 않습니다.', '開示平均受信金利＝預貯金の平均残高に対する実際の支払利息率（2026年1〜3四半期累計・年換算、要求払預金含む）。商品金利＝新規顧客に提示する12か月定期預金の基本金利・最高優遇金利（' + FD.cur + '）。定義と基準日が異なるため合算しません。') + '</p></div></div>'
      + '<p class="fd-diffnote">' + T('출처·기준일 다름: 금융상품한눈에(' + FD.finMd + ') · 중앙회 공시(' + FD.curMd + ') · 공시 평균 수신금리(' + FD.discDot + ')', '出典・基準日が異なる: 金融商品一目(' + FD.finMd + ') · 中央会公示(' + FD.curMd + ') · 開示平均受信金利(' + FD.discDot + ')') + '</p>'
      + '  <div class="mr-table-wrap"><table class="mr-table" id="fd-disc-table"></table></div>'
      + '  <p class="mr-note" id="fd-disc-note"></p>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('은행 vs 저축은행 1년 정기예금 신규취급 금리 격차 추이', '銀行 vs 貯蓄銀行 1年定期預金新規取扱 金利格差の推移') + '</h3><span class="fd-badge" id="fd-gap-badge"></span>'
      +   '<p class="chart-sub" id="fd-gap-sub"></p></div>'
      +   '<span class="unit">' + T('단위: 연 % · 격차 bp', '単位：年 %・格差 bp') + '</span></div>'
      + '  <div class="mr-chart-wrap" id="fd-gap-wrap"><svg id="fd-gap" class="mr-svg" role="img" aria-label="' + escAttr(T('은행·저축은행 12개월 정기예금 금리 격차 추이', '銀行・貯蓄銀行12か月定期預金金利格差の推移')) + '"></svg><div class="mr-tip" id="fd-gap-tip" hidden></div></div>'
      + '  <div class="mr-legend" id="fd-gap-legend"></div>'
      + '  <p class="mr-note" id="fd-gap-note"></p>'
      + '  <details class="fd-xc" id="fd-gap-xc" style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:#64748b;padding:4px 0">' + T('검산·수정 이력 보기', '検算・修正履歴を表示') + '</summary><div id="fd-gap-xc-body" style="font-size:12px;color:#64748b;line-height:1.65;padding:4px 0"></div></details>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('최근 1년 수신금리 인상·인하 타임라인 (79개사)', '直近1年の受信金利 引き上げ・引き下げタイムライン（79社）') + '</h3>' + '<span class="fd-badge">' + T('중앙회 공시 · ' + FD.histLastMd, '中央会公示 · ' + FD.histLastMd) + '</span>'
      +   '<p class="chart-sub">' + T('저축은행중앙회 공시 12개월 정기예금 최고 우대금리 — 월별 스냅샷 ' + FD.histN + '개 시점(' + FD.histFirstYm + '~' + FD.histLastYm + ', 12월은 ' + FD.histLastFull + ' 관측). 2025.12 이전 구간은 일별·월별 상품금리 이력이 없어 임의로 만들지 않았습니다.', '貯蓄銀行中央会開示の12か月定期預金最高優遇金利 — 月別スナップショット' + FD.histN + '時点（' + FD.histFirstYm + '〜' + FD.histLastYm + '、12月は' + FD.histLastFull + '照会）。2025.12以前は日別・月別の商品金利履歴がないため任意に作りません。') + '</p></div></div>'
      + '  <div class="mr-chart-wrap" id="fd-hist-wrap"><svg id="fd-hist" class="mr-svg" role="img" aria-label="' + escAttr(T('79개사 12개월 정기예금 최고금리 월별 추이', '79社12か月定期預金最高金利の月別推移')) + '"></svg><div class="mr-tip" id="fd-hist-tip" hidden></div></div>'
      + '  <div class="mr-legend" id="fd-hist-legend"></div>'
      + '  <div class="mr-table-wrap mt10"><table class="mr-table" id="fd-hist-table"></table></div>'
      + '  <div class="mr-subhead mt14"><h4>' + T('최근 월별 변동 사례', '直近の月別変動事例') + '</h4><span class="u">' + T('79개사 12개월 최고 우대금리, 전월 대비', '79社12か月最高優遇金利、前月比') + '</span></div>'
      + '  <div id="fd-moves" class="mr-event-list"></div>'
      + '  <p class="mr-note" id="fd-hist-note"></p>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('경쟁 저축은행 선택 비교', '競合貯蓄銀行の選択比較') + '</h3>' + '<span class="fd-badge">' + T('중앙회 ' + FD.curMd + ' · 금융상품한눈에 ' + FD.finMd, '中央会 ' + FD.curMd + ' · 金融商品一目 ' + FD.finMd) + '</span>'
      +   '<p class="chart-sub">' + T('비교할 저축은행을 눌러 고르세요(최대 5개). 12개월 중앙회 = 저축은행중앙회 79개사 공시(' + FD.cur + '), 6·12·24·36개월 한눈에 = 금융감독원 금융상품 한눈에(' + FD.fin + '). 각 칸은 최고 우대금리(기본금리) 순입니다.', '比較する貯蓄銀行を押して選んでください（最大5社）。12か月中央会＝貯蓄銀行中央会79社開示（' + FD.cur + '）、6・12・24・36か月一目＝金融監督院金融商品比較公示（' + FD.fin + '）。各欄は最高優遇金利（基本金利）順です。') + '</p></div></div>'
      + '  <div class="pick-label"><span>' + T('저축은행 선택', '貯蓄銀行の選択') + '</span><span class="pick-hint" id="fd-pick-hint"></span>'
      +   '<span class="pick-actions"><button type="button" id="fd-pick-reset">' + T('초기화', '初期化') + '</button></span></div>'
      + '  <div class="bank-picker" id="fd-pick-banks" role="group" aria-label="' + escAttr(T('비교할 저축은행 선택', '比較する貯蓄銀行の選択')) + '"></div>'
      + '<p class="fd-diffnote">' + T('출처·기준일 다름: 금융상품한눈에(' + FD.finMd + ') · 중앙회 공시(' + FD.curMd + ') · 공시 평균 수신금리(' + FD.discDot + ')', '出典・基準日が異なる: 金融商品一目(' + FD.finMd + ') · 中央会公示(' + FD.curMd + ') · 開示平均受信金利(' + FD.discDot + ')') + '</p>'
      + '  <div class="mr-table-wrap"><table class="mr-table" id="fd-pick-table"></table></div>'
      + '  <p class="mr-note" id="fd-pick-note"></p>'
      + '</div>';

    /* picker chips */
    var host = root.querySelector('#fd-pick-banks');
    if (host && D.sb79.length) {
      host.innerHTML = D.sb79.slice().sort(function (a, b) { return a.n.localeCompare(b.n, 'ko'); }).map(function (b) {
        var on = cState.pick.indexOf(b.n) >= 0;
        return '<button type="button" class="chip" data-n="' + escAttr(b.n) + '" data-mybank-name="' + escAttr(b.n) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(b.n.replace(/저축은행$/, '')) + '</button>';
      }).join('');
      host.querySelectorAll('.chip').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var n = btn.getAttribute('data-n');
          var i = cState.pick.indexOf(n);
          if (i >= 0) cState.pick.splice(i, 1);
          else { if (cState.pick.length >= 5) return; cState.pick.push(n); }
          host.querySelectorAll('.chip').forEach(function (x) { x.setAttribute('aria-pressed', cState.pick.indexOf(x.getAttribute('data-n')) >= 0 ? 'true' : 'false'); });
          renderPicker();
        });
      });
      var rst = root.querySelector('#fd-pick-reset');
      if (rst) rst.addEventListener('click', function () {
        cState.pick = [];
        host.querySelectorAll('.chip').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
        renderPicker();
      });
    }
    bindGapPointer(root);
    bindHistPointer(root);
    applyMyBank(root);
    builtLang.compare = langKey();
  }

  function langKey() { return isJa() ? 'ja' : 'ko'; }

  function renderCompareAll() {
    renderCompareKpis();
    drawMatBars();
    drawMatBox();
    renderMatTable();
    renderMethodTable();
    renderDisclosureTable();
    drawGapChart();
    drawHistoryChart();
    renderHistoryTable();
    renderMoves();
    renderPicker();
  }

  function renderCompareKpis() {
    var host = document.getElementById('fd-cmp-kpis');
    if (!host) return;
    var s12 = D.p.stats['12'];
    var gap = (s12.sb.company.meanMax - s12.bank.company.meanMax) * 100;
    var gapBase = (s12.sb.company.meanBase - s12.bank.company.meanBase) * 100;
    var best = s12.sb.company;
    var k = '';
    k += '<div class="mr-kpi"><div class="l">' + T('은행 12개월 최고 우대금리 평균', '銀行 12か月 最高優遇金利 平均') + '</div><div class="v">' + fmt(s12.bank.company.meanMax, 2) + '<small>%</small></div><div class="s">' + T('기본금리 평균 ', '基本金利平均 ') + fmt(s12.bank.company.meanBase, 2) + '% · ' + s12.bank.company.n + T('개사', '社') + '</div></div>';
    k += '<div class="mr-kpi"><div class="l">' + T('저축은행 12개월 최고 우대금리 평균', '貯蓄銀行 12か月 最高優遇金利 平均') + '</div><div class="v">' + fmt(s12.sb.company.meanMax, 2) + '<small>%</small></div><div class="s">' + T('기본금리 평균 ', '基本金利平均 ') + fmt(s12.sb.company.meanBase, 2) + '% · ' + s12.sb.company.n + T('개사(한눈에)', '社（一目）') + '</div></div>';
    k += '<div class="mr-kpi"><div class="l">' + T('저축은행 − 은행 12개월 최고금리 격차', '貯蓄銀行 − 銀行 12か月 最高金利格差') + '</div><div class="v">' + fSigned(gap, 0) + '<small>bp</small></div><div class="s">' + T('기본금리 격차 ', '基本金利格差 ') + fSigned(gapBase, 0) + 'bp · ' + T('최고−기본 차이는 우대조건 폭', '最高−基本の差は優遇条件の幅') + '</div></div>';
    k += '<div class="mr-kpi"><div class="l">' + T('12개월 최고 우대금리 최고 (저축은행)', '12か月 最高優遇金利の最高（貯蓄銀行）') + '</div><div class="v">' + fmt(best.maxMax, 2) + '<small>%</small></div><div class="s">' + esc(best.maxCo) + ' · ' + T('최저 ', '最低 ') + fmt(best.minMax, 2) + '%(' + esc(best.minCo) + ')</div></div>';
    host.innerHTML = k;
  }

  function drawMatBars() {
    var svg = document.getElementById('fd-matbars');
    if (!svg) return;
    var small = window.innerWidth <= 640;
    var g = small ? { W: 360, H: 232, MG: { l: 34, r: 8, t: 16, b: 30 } } : { W: 680, H: 300, MG: { l: 44, r: 14, t: 18, b: 34 } };
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var rows = []; /* per maturity: bank & sb stats */
    var lo = Infinity, hi = -Infinity;
    D.mats.forEach(function (m) {
      var st = D.p.stats[String(m)];
      [['bank', st.bank.company], ['sb', st.sb.company]].forEach(function (x) {
        var o = { m: m, grp: x[0], meanMax: x[1].meanMax, meanBase: x[1].meanBase, n: x[1].n };
        rows.push(o);
        if (o.meanMax < lo) lo = o.meanMax; if (o.meanBase < lo) lo = o.meanBase;
        if (o.meanMax > hi) hi = o.meanMax; if (o.meanBase > hi) hi = o.meanBase;
      });
    });
    var pad = Math.max(0.05, (hi - lo) * 0.22);
    var ax = axisTicks(Math.floor((lo - pad) * 100) / 100, Math.ceil((hi + pad) * 100) / 100, small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    var nG = D.mats.length, groupW = plotW / nG;
    var bw = Math.min(small ? 15 : 26, groupW * 0.28);
    D.mats.forEach(function (m, gi) {
      var cx = MG.l + groupW * (gi + 0.5);
      var xb = cx - bw - 2, xs = cx + 2;
      s += '<text class="mr-tick" x="' + cx.toFixed(1) + '" y="' + (g.H - 10) + '" text-anchor="middle">' + m + T('개월', 'か月') + '</text>';
      var cols = [['bank', xb, C_BANK], ['sb', xs, C_SB]];
      cols.forEach(function (c) {
        var r = rows.filter(function (o) { return o.m === m && o.grp === c[0]; })[0];
        if (!r) return;
        var y = yOf(r.meanMax), base = MG.t + plotH, hgt = Math.max(1, base - y);
        s += '<rect x="' + c[1].toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hgt.toFixed(1) + '" rx="3" fill="' + c[2] + '" opacity=".88"/>';
        /* base marker diamond */
        var yb = yOf(r.meanBase);
        var cx2 = c[1] + bw / 2;
        s += '<path d="M' + cx2.toFixed(1) + ',' + (yb - 5).toFixed(1) + ' L' + (cx2 + 5).toFixed(1) + ',' + yb.toFixed(1) + ' L' + cx2.toFixed(1) + ',' + (yb + 5).toFixed(1) + ' L' + (cx2 - 5).toFixed(1) + ',' + yb.toFixed(1) + ' Z" fill="#fff" stroke="' + C_BASE + '" stroke-width="2"/>';
        if (!small) {
          var ly = (Math.abs(yb - y) < 14) ? (y - 16) : (y - 4);
          s += '<text class="mr-tick" x="' + cx2.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" style="font-size:10.5px">' + r.meanMax.toFixed(2) + '</text>';
        }
      });
    });
    s += '<line class="mr-zero" x1="' + MG.l + '" y1="' + (MG.t + plotH) + '" x2="' + (MG.l + plotW) + '" y2="' + (MG.t + plotH) + '"/>';
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = s;
    var lg = document.getElementById('fd-matbars-legend');
    if (lg) lg.innerHTML =
      '<span class="lg"><i style="background:' + C_BANK + '"></i>' + T('은행 최고 우대금리 평균', '銀行 最高優遇金利平均') + '</span>'
      + '<span class="lg"><i style="background:' + C_SB + '"></i>' + T('저축은행 최고 우대금리 평균', '貯蓄銀行 最高優遇金利平均') + '</span>'
      + '<span class="lg"><i style="background:' + C_BASE + '; width:9px; height:9px; transform:rotate(45deg); border-radius:1px"></i>' + T('기본금리 평균', '基本金利平均') + '</span>';
  }

  function drawMatBox() {
    var svg = document.getElementById('fd-matbox');
    if (!svg) return;
    var small = window.innerWidth <= 640;
    var g = small ? { W: 360, H: 300, MG: { l: 72, r: 8, t: 10, b: 26 } } : { W: 680, H: 320, MG: { l: 98, r: 14, t: 12, b: 30 } };
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var rows = [];
    var lo = Infinity, hi = -Infinity;
    D.mats.forEach(function (m) {
      [['bank', '은행', '銀行'], ['sb', '저축은행', '貯蓄銀行']].forEach(function (grp) {
        var st = D.p.stats[String(m)][grp[0]].company;
        var cs = D.p.companies[String(m)][grp[0]];
        rows.push({ m: m, grp: grp[0], label: m + 'M ' + T(grp[1], grp[2]), st: st, dots: cs.map(function (c) { return c.max; }) });
        if (st.p25Max < lo) lo = st.p25Max; if (st.maxMax > hi) hi = st.maxMax; if (st.minMax < lo) lo = st.minMax;
      });
    });
    var pad = Math.max(0.05, (hi - lo) * 0.06);
    var ax = axisTicks(Math.floor((lo - pad) * 100) / 100, Math.ceil((hi + pad) * 100) / 100, small ? 4 : 6);
    var xLo = ax.ticks[0], xHi = ax.ticks[ax.ticks.length - 1];
    function xOf(v) { return MG.l + plotW * (v - xLo) / Math.max(1e-9, xHi - xLo); }
    var rowH = plotH / rows.length;
    var s = '';
    ax.ticks.forEach(function (v) {
      var xx = xOf(v).toFixed(1);
      s += '<line class="mr-grid-v" x1="' + xx + '" y1="' + MG.t + '" x2="' + xx + '" y2="' + (MG.t + plotH) + '"/>';
      s += '<text class="mr-tick" x="' + xx + '" y="' + (g.H - 8) + '" text-anchor="middle">' + fmtTick(v, ax.step) + '</text>';
    });
    rows.forEach(function (r, i) {
      var cy = MG.t + rowH * (i + 0.5), col = r.grp === 'bank' ? C_BANK : C_SB, st = r.st;
      var y1 = cy - 4, y2 = cy + 4;
      s += '<text class="mr-tick" x="' + (MG.l - 6) + '" y="' + (cy + 3.5) + '" text-anchor="end" style="font-size:' + (small ? 9.5 : 11) + 'px">' + esc(r.label) + '</text>';
      s += '<line x1="' + xOf(st.minMax).toFixed(1) + '" y1="' + cy + '" x2="' + xOf(st.maxMax).toFixed(1) + '" y2="' + cy + '" stroke="#94a3b8" stroke-width="1.4"/>';
      s += '<line x1="' + xOf(st.p25Max).toFixed(1) + '" y1="' + y1 + '" x2="' + xOf(st.p25Max).toFixed(1) + '" y2="' + y2 + '" stroke="' + col + '" stroke-width="1.6"/>';
      s += '<line x1="' + xOf(st.p75Max).toFixed(1) + '" y1="' + y1 + '" x2="' + xOf(st.p75Max).toFixed(1) + '" y2="' + y2 + '" stroke="' + col + '" stroke-width="1.6"/>';
      s += '<rect x="' + xOf(st.p25Max).toFixed(1) + '" y="' + (cy - 8) + '" width="' + Math.max(1, xOf(st.p75Max) - xOf(st.p25Max)).toFixed(1) + '" height="16" rx="3" fill="' + col + '" opacity=".18" stroke="' + col + '" stroke-width="1.3"/>';
      s += '<line x1="' + xOf(st.medianMax).toFixed(1) + '" y1="' + (cy - 8) + '" x2="' + xOf(st.medianMax).toFixed(1) + '" y2="' + (cy + 8) + '" stroke="' + col + '" stroke-width="2.4"/>';
      r.dots.forEach(function (v) {
        s += '<circle cx="' + xOf(v).toFixed(1) + '" cy="' + cy + '" r="1.8" fill="' + col + '" opacity=".5"/>';
      });
      s += '<title>' + esc(r.label + ': ' + T('중앙값 ', '中央値 ') + st.medianMax.toFixed(2) + '%, 25~75% ' + st.p25Max.toFixed(2) + '~' + st.p75Max.toFixed(2) + '%, ' + T('최소 ', '最小 ') + st.minMax.toFixed(2) + '%~' + T('최대 ', '最大 ') + st.maxMax.toFixed(2) + '% (' + st.n + T('개사)', '社)')) + '</title>';
    });
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = s;
    var lg = document.getElementById('fd-box-legend');
    if (lg) lg.innerHTML = '<span class="lg"><i style="background:' + C_BANK + '"></i>' + T('은행', '銀行') + '</span><span class="lg"><i style="background:' + C_SB + '"></i>' + T('저축은행', '貯蓄銀行') + '</span><span class="lg">' + T('굵은 선 = 중앙값 · 점 = 회사별 최고 우대금리', '太線＝中央値・点＝会社別最高優遇金利') + '</span>';
  }

  /* v102: 교차검증(12개월) — product.companies['12'].sb(금융상품 한눈에, 12/23)와
     disclosure14(저축은행중앙회 최신 관측)를 은행명으로 직접 대사해 고정 템플릿으로 문구를 만듭니다.
     · 서로 다른 출처·기준일 비교라 방향(▲▼·인하·인상) 표시는 붙이지 않고 '일치·상이·미공시'만 셉니다.
     · 본문에는 개수 한 줄만, 상이 은행 명단은 펼침(details)·툴팁(title)으로 내립니다. */
  function crossCheck12Reconcile() {
    var prod = (DATA && DATA.product) || {};
    var c12 = (prod.companies && prod.companies['12'] && Array.isArray(prod.companies['12'].sb)) ? prod.companies['12'].sb : [];
    var d14 = Array.isArray(DATA && DATA.disclosure14) ? DATA.disclosure14 : [];
    var byName = {}, byShort = {};
    c12.forEach(function (c) { if (c.n) byName[c.n] = c; if (c.s) byShort[c.s] = c; });
    var res = { compared: 0, same: 0, diff: 0, missing: 0, diffRows: [], missingRows: [] };
    d14.forEach(function (d) {
      var c = byName[d.n] || byShort[d.s] || byShort[d.n] || byName[d.s];
      if (!c) { res.missing++; res.missingRows.push(d); return; }
      res.compared++;
      var eqMax = isNum(c.max) && isNum(d.td) && Math.abs(c.max - d.td) < 0.005;
      var eqBase = isNum(c.base) && isNum(d.tdBase) && Math.abs(c.base - d.tdBase) < 0.005;
      if (eqMax && eqBase) res.same++;
      else { res.diff++; res.diffRows.push({ d: d, c: c }); }
    });
    return res;
  }
  /* 고정 템플릿: 「{비교대상}개 중 {일치}개 일치·{상이}개 상이, 별도 {미공시}개 미공시」 — 상이 0개면 「전부 일치」 */
  function crossCheck12Summary(rec) {
    if (!rec || !rec.compared) return '';
    var ko = rec.compared + '개 중 ' + (rec.diff === 0 ? '전부 일치' : rec.same + '개 일치·' + rec.diff + '개 상이') + (rec.missing ? ', 별도 ' + rec.missing + '개 미공시' : '');
    var ja = rec.compared + '社中 ' + (rec.diff === 0 ? '全て一致' : rec.same + '社一致・' + rec.diff + '社相違') + (rec.missing ? '、別途' + rec.missing + '社未公示' : '');
    return T(ko, ja);
  }
  function crossCheck12DetailLines(rec) {
    var lines = [];
    if (!rec) return lines;
    if (rec.diffRows.length) {
      lines.push(T('상이: ', '相違: ') + rec.diffRows.map(function (x) {
        return (x.d.n || x.d.s) + '(' + T('한눈에 ', '一目 ') + fmt(x.c.max, 2) + '% · ' + T('중앙회 ', '中央会 ') + fmt(x.d.td, 2) + '%)';
      }).join(' · '));
    }
    if (rec.missingRows.length) {
      lines.push(T('미공시: ', '未公示: ') + rec.missingRows.map(function (d) { return (d.n || d.s) + T('(한눈에 12개월 미공시)', '（一目12か月未公示）'); }).join(' · '));
    }
    lines.push(T('두 출처·기준일이 달라 차이는 시점 차이로만 읽어야 합니다.', '2つの出典・基準日が異なるため、差は時点の違いとしてのみ読んでください。'));
    return lines;
  }
  function paintCrossCheckDetails() {
    var xc = document.getElementById('fd-mattable-xc');
    if (!xc) return;
    var rec = crossCheck12Reconcile();
    if (!rec.diff && !rec.missing) { xc.hidden = true; xc.innerHTML = ''; return; }
    var lines = crossCheck12DetailLines(rec);
    var sumTxt = T('상이 ' + rec.diff + '개사 · 미공시 ' + rec.missing + '개사 명단 보기', '相違' + rec.diff + '社・未公示' + rec.missing + '社の一覧を見る');
    xc.hidden = false;
    xc.innerHTML = '<summary title="' + escAttr(lines.join(' / ')) + '">' + esc(sumTxt) + '</summary><div class="fd-xc-body">' + lines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div>';
  }

  function renderMatTable() {
    var tbl = document.getElementById('fd-mattable');
    if (!tbl) return;
    var FD = fdD();
    var h = '<thead><tr><th>' + T('만기', '満期') + '</th><th>' + T('구분', '区分') + '</th><th>' + T('회사 수', '会社数') + '</th><th>' + T('평균 기본', '平均 基本') + '</th><th>' + T('평균 최고', '平均 最高') + '</th><th>' + T('중앙값 최고', '中央値 最高') + '</th><th>' + T('상위 25% 하한', '上位25%下限') + '</th><th>' + T('하위 25% 상한', '下位25%上限') + '</th><th>' + T('최고', '最高') + '</th><th>' + T('최저', '最低') + '</th></tr></thead><tbody>';
    D.mats.forEach(function (m) {
      [['bank', '은행', '銀行'], ['sb', '저축은행', '貯蓄銀行']].forEach(function (grp, gi) {
        var c = D.p.stats[String(m)][grp[0]].company;
        h += '<tr' + (gi === 0 ? ' style="border-top:2px solid var(--line-2)"' : '') + '>'
          + (gi === 0 ? '<td rowspan="2"><b>' + m + T('개월', 'か月') + '</b></td>' : '')
          + '<td>' + T(grp[1], grp[2]) + '</td><td>' + c.n + '</td><td>' + fmt(c.meanBase, 2) + '</td><td><b>' + fmt(c.meanMax, 2) + '</b></td>'
          + '<td>' + fmt(c.medianMax, 2) + '</td><td>' + fmt(c.p75Max, 2) + '</td><td>' + fmt(c.p25Max, 2) + '</td>'
          + '<td>' + fmt(c.maxMax, 2) + ' <small style="display:inline">' + esc(jaCo(c.maxCo)) + '</small></td>'
          + '<td>' + fmt(c.minMax, 2) + ' <small style="display:inline">' + esc(jaCo(c.minCo)) + '</small></td></tr>';
      });
    });
    tbl.innerHTML = h + '</tbody>';
    var note = document.getElementById('fd-mattable-note');
    if (note) {
      var fsb = D.p.fsb79_12, cc = D.p.crossCheck12;
      var xcRec = crossCheck12Reconcile(), xcSum = crossCheck12Summary(xcRec);
      note.innerHTML = T(
        '※ 금액·금리 단위 연 %. 기본금리 = 우대조건을 반영하지 않은 세전 이자율, 최고 우대금리 = 상품에 공시된 최고 우대조건을 모두 충족했을 때의 금리입니다. '
        + '금융상품 한눈에 공시 회사 수는 만기별로 은행 18·18·15·13개사, 저축은행 79·67·76·57개사(6·12·24·36개월 순)로 다릅니다 — 공시가 없는 회사는 평균에서 빠집니다. '
        + '12개월 저축은행을 저축은행중앙회 79개사 기준(' + FD.curDot + ')으로 보면 평균 최고 ' + fmt(fsb.meanMax, 2) + '%, 중앙값 ' + fmt(fsb.medianMax, 2) + '%, 최고 ' + fmt(fsb.maxMax, 2) + '%(' + esc(D.sb79 ? D.sb79.filter(function (x) { return x.max === fsb.maxMax; }).map(function (x) { return x.a; }).join('·') : '') + '), 최저 ' + fmt(fsb.minMax, 2) + '%로 한눈에 ' + cc.finlifeN + '개사 평균(' + fmt(cc.finlifeMeanMax, 2) + '%)과 ' + Math.abs(cc.diffPp).toFixed(2) + '%p 차이입니다(기준일 차이 ' + FD.finMd + ' vs ' + FD.curMd + ' — 두 공시가 모두 있는 ' + esc(xcSum) + '). '
        + '비교대상 14개사 평균은 6·12·24·36개월 각각 ' + D.mats.map(function (m) { return fmt(D.p.bench14[String(m)].meanMax, 2) + '%(' + D.p.bench14[String(m)].n + '개사)'; }).join(' · ') + '입니다.',
        '※ 単位は年％。基本金利＝優遇条件を反映しない税引前金利、最高優遇金利＝商品に開示された最高優遇条件をすべて満たした場合の金利です。'
        + '金融商品一目公示の会社数は満期別に銀行18・18・15・13社、貯蓄銀行79・67・76・57社（6・12・24・36か月順）で異なります — 公示のない会社は平均から除かれます。'
        + '12か月貯蓄銀行を貯蓄銀行中央会79社基準（' + FD.curDot + '基準）で見ると平均最高' + fmt(fsb.meanMax, 2) + '％、中央値' + fmt(fsb.medianMax, 2) + '％、最高' + fmt(fsb.maxMax, 2) + '％、最低' + fmt(fsb.minMax, 2) + '％で、一目' + cc.finlifeN + '社平均（' + fmt(cc.finlifeMeanMax, 2) + '％）と' + Math.abs(cc.diffPp).toFixed(2) + '％pの差です（基準日の差 ' + FD.finMd + ' vs ' + FD.curMd + ' — 両方に公示がある' + esc(xcSum) + '）。'
        + '比較対象14社の平均は6・12・24・36か月それぞれ' + D.mats.map(function (m) { return fmt(D.p.bench14[String(m)].meanMax, 2) + '％（' + D.p.bench14[String(m)].n + '社）'; }).join(' · ') + 'です。'
      );
      paintCrossCheckDetails();
    }
  }

  function renderMethodTable() {
    var tbl = document.getElementById('fd-method-table');
    if (!tbl) return;
    var FD = fdD();
    var s12 = D.p.stats['12'];
    var bw = D.p.balanceWeighted, fsb = D.p.fsb79_12;
    var h = '<thead><tr><th>' + T('산출 방식', '算出方式') + '</th><th>' + T('은행', '銀行') + '</th><th>' + T('저축은행', '貯蓄銀行') + '</th><th>' + T('대상 범위·비고', '対象範囲・備考') + '</th></tr></thead><tbody>';
    h += '<tr><td><b>' + T('금융회사 기준 단순평균', '金融会社基準 単純平均') + '</b><small>' + T('회사마다 대표상품 1개', '会社ごとに代表商品1つ') + '</small></td>'
      + '<td><b>' + fmt(s12.bank.company.meanMax, 2) + '%</b><small>' + T('기본 ', '基本 ') + fmt(s12.bank.company.meanBase, 2) + '% · ' + s12.bank.company.n + T('개사', '社') + '</small></td>'
      + '<td><b>' + fmt(s12.sb.company.meanMax, 2) + '%</b><small>' + T('기본 ', '基本 ') + fmt(s12.sb.company.meanBase, 2) + '% · ' + s12.sb.company.n + T('개사(한눈에) · 중앙회 79개사 ', '社（一目）・中央会79社 ') + fmt(fsb.meanMax, 2) + '%</small></td>'
      + '<td>' + T('각 사의 대표상품(최고 우대금리 최고, 동률 시 기본금리 높은 순)에 같은 가중치(1/회사 수)를 준 단순평균. 회사 규모를 반영하지 않습니다.', '各社の代表商品（最高優遇金利が最高、同率なら基本金利が高い順）に同じ重み（1/会社数）を与えた単純平均。会社規模は反映しません。') + '</td></tr>';
    h += '<tr><td><b>' + T('상품 기준 단순평균', '商品基準 単純平均') + '</b><small>' + T('공시 상품옵션 전체', '公示商品オプション全体') + '</small></td>'
      + '<td><b>' + fmt(s12.bank.product.meanMax, 2) + '%</b><small>' + T('기본 ', '基本 ') + fmt(s12.bank.product.meanBase, 2) + '% · ' + s12.bank.product.n + T('개 상품옵션', '個商品オプション') + '</small></td>'
      + '<td><b>' + fmt(s12.sb.product.meanMax, 2) + '%</b><small>' + T('기본 ', '基本 ') + fmt(s12.sb.product.meanBase, 2) + '% · ' + s12.sb.product.n + T('개 상품옵션', '個商品オプション') + '</small></td>'
      + '<td>' + T('금융상품 한눈에 검색결과 행(상품·단리/복리 이자계산방식 단위)을 그대로 평균. 한 회사가 여러 상품을 공시하면 많이 담을수록 평균에 더 반영됩니다.', '金融商品一目検索結果の行（商品・単利/複利の利息計算方式単位）をそのまま平均。1社が複数商品を公示すると多く含むほど平均に反映されます。') + '</td></tr>';
    h += '<tr><td><b>' + T('잔액가중 평균', '残高加重平均') + '</b><small>' + T('14개사 예수금 가중', '14社預貯金加重') + '</small></td>'
      + '<td>–</td>'
      + '<td><b>' + fmt(bw.max12Weighted, 2) + '%</b><small>' + T('기본 ', '基本 ') + fmt(bw.base12Weighted, 2) + '% · ' + T('14개사 예수금 ', '14社預貯金 ') + Math.round(bw.totDep).toLocaleString('ko-KR') + T('억원', '億ウォン') + '</small></td>'
      + '<td>' + T(FD.discDot + ' 공시 예수금 잔액으로 가중 — 규모가 큰 교보SBI·OK·한국투자·웰컴·애큐온의 금리가 크게 반영됩니다. 이 값은 비교 패널의 14개사 가중 값입니다(79개사 전체 가중 평균이 아니라 예수금 잔액 비교가 가능한 14개사 가중).', FD.discDot + '公示の預貯金残高で加重 — 規模の大きい教保SBI・OK・韓国投資・ウェルカム・アキュオン金利が大きく反映されます。この値は比較パネルの14社加重値です（79社全体の加重平均ではなく、預貯金残高の比較が可能な14社による加重）。') + '</td></tr>';
    h += '<tr><td><b>' + T('잔액가중 공시 평균 수신금리', '残高加重 開示平均受信金利') + '</b><small>' + T('14개사 예수금 평잔 가중', '14社預貯金平残加重') + '</small></td>'
      + '<td>–</td><td><b>' + fmt(bw.discRateWeighted, 2) + '%</b><small>' + T('단순평균 ', '単純平均 ') + fmt(bw.simpleMeanDiscRate14, 2) + '%</small></td>'
      + '<td>' + T('공시 예수금 이자금액 합계 ÷ 평균잔액 합계 (2026년 1~9월 누적 × 12/9). 공시 평균 수신금리(실제 지급 기준)의 잔액가중 값입니다.', '公示の預貯金利息金額合計 ÷ 平均残高合計（2026年1〜9月累計 × 12/9）。公示の平均受信金利（実支払基準）の残高加重値。') + '</td></tr>';
    tbl.innerHTML = h + '</tbody>';
    var note = document.getElementById('fd-method-note');
    if (note) note.textContent = T(
      '※ 위 표는 모두 12개월 정기예금 최고 우대금리 기준입니다. ‘금융회사 기준’은 대시보드의 다른 표·순위(79개사 12개월 순위의 ' + fmt(fsb.meanMax, 2) + '%)와 같은 방식이고, ‘상품 기준’은 공개 검색결과 행 단위라 상품 수가 많은 회사가 더 크게 반영됩니다. 어떤 방식을 쓰는지 항상 함께 밝혀 두었습니다.',
      '※ 上の表はすべて12か月定期預金の最高優遇金利基準です。「金融会社基準」はダッシュボードの他の表・順位（79社12か月順位の' + fmt(fsb.meanMax, 2) + '％）と同じ方式で、「商品基準」は公開検索結果の行単位のため商品数の多い会社がより大きく反映されます。どの方式を用いたかを常に併記しています。');
  }

  function renderDisclosureTable() {
    var tbl = document.getElementById('fd-disc-table');
    if (!tbl) return;
    var FD = fdD();
    var rows = DATA.disclosure14.slice().sort(function (a, b) { return b.rate - a.rate; });
    var h = '<thead><tr><th>' + T('저축은행', '貯蓄銀行') + '</th><th>' + T('공시 평균 수신금리', '開示平均受信金利') + '<small>' + T('2026 1~3분기 누적·연환산', '2026 1〜3四半期累計・年換算') + '</small></th>'
      + '<th>' + T('12M 기본금리', '12M 基本金利') + '</th><th>' + T('12M 최고 우대금리', '12M 最高優遇金利') + '</th>'
      + '<th>' + T('최고−공시평균', '最高−開示平均') + '</th><th>' + T('대표 상품', '代表商品') + '</th></tr></thead><tbody>';
    rows.forEach(function (d) {
      var gap = (d.td - d.rate) * 100;
      h += '<tr data-mybank="' + escAttr(d.n) + '"><td><b data-mybank-name="' + escAttr(d.n) + '">' + esc(d.s) + '</b> <button type="button" class="rm-act" data-bank="' + escAttr(d.n) + '" style="padding:1px 7px;font-size:11px;margin-left:4px">' + T('상세', '詳細') + '</button></td>'
        + '<td>' + fmt(d.rate, 2) + '</td><td>' + fmt(d.tdBase, 2) + '</td><td><b>' + fmt(d.td, 2) + '</b></td>'
        + '<td>' + chgSpan(gap, function (v) { return fSigned(v, 0) + 'bp'; }) + '</td>'
        + '<td style="text-align:left; white-space:normal; max-width:220px">' + esc(jaProd(d.tdProd)) + '</td></tr>';
    });
    tbl.innerHTML = h + '</tbody>';
    tbl.querySelectorAll('button[data-bank]').forEach(function (b) {
      b.addEventListener('click', function () { openBankByName(b.getAttribute('data-bank')); });
    });
    applyMyBank(tbl);
    var avg = function (fn) { return rows.reduce(function (s, x) { return s + fn(x); }, 0) / rows.length; };
    var note = document.getElementById('fd-disc-note');
    if (note) note.textContent = T(
      '※ 공시 평균 수신금리(2026년 1~9월 누적, 예수금 평균잔액 대비 이자율 × 12/9)는 요구불·기존 고금리 예금까지 포함한 실제 조달 평균이고, 12개월 정기예금 상품금리는 지금 신규 가입할 때 받는 금리입니다. 14개사 단순평균은 공시 평균 ' + fmt(avg(function (x) { return x.rate; }), 2) + '%, 12M 기본 ' + fmt(avg(function (x) { return x.tdBase; }), 2) + '%, 12M 최고 ' + fmt(avg(function (x) { return x.td; }), 2) + '%이고, 두 값의 차(최고−공시평균)가 큰 은행일수록 신규 예금 유치에 높은 금리를 쓰고 있다는 뜻으로 읽을 수 있습니다(기준일 ' + FD.discDot + ' vs ' + FD.curDot + ' 차이 있음).',
      '※ 開示平均受信金利（2026年1〜9月累計、預貯金平均残高に対する利息率×12/9）は要求払・既存の高金利預金まで含む実際の調達平均で、12か月定期預金の商品金利は今新規契約するときに受け取る金利です。14社単純平均は開示平均' + fmt(avg(function (x) { return x.rate; }), 2) + '％、12M基本' + fmt(avg(function (x) { return x.tdBase; }), 2) + '％、12M最高' + fmt(avg(function (x) { return x.td; }), 2) + '％で、その差（最高−開示平均）が大きい銀行ほど新規預金誘致に高い金利を使っていると読めます（基準日' + FD.discDot + ' vs ' + FD.curDot + 'の差あり）。');
  }

  /* ---------- gap chart (ECOS monthly) ---------- */
  var gapGeo = null;
  function drawGapChart() {
    var svg = document.getElementById('fd-gap');
    if (!svg) return;
    hideTipEl('fd-gap-tip');
    var FD = fdD();
    var G = DATA.gapMonthly, n = G.dates.length;
    /* v109: 배지·부제·검산 상세를 데이터(pgapMonthly·lag·meta)에서 동적 생성 — 하드코딩 날짜·수치 제거 */
    var provList = (DATA.meta && DATA.meta.ecosProvisional) || [];
    var gLast = G.dates[n - 1] || '', gPrev = n > 1 ? G.dates[n - 2] : '';
    function ymK(ym) { return ym ? String(+ym.slice(5, 7)) + '월' : ''; }
    function ymJ(ym) { return ym ? String(+ym.slice(5, 7)) + '月' : ''; }
    var gProv = provList.indexOf(gLast) >= 0;
    var bd = document.getElementById('fd-gap-badge');
    if (bd) bd.textContent = T(
      '한국은행 ECOS · ' + gLast + (gProv ? ' 잠정' : ''),
      '韓国銀行 ECOS · ' + gLast + (gProv ? ' 暫定' : ''));
    var gs = document.getElementById('fd-gap-sub');
    if (gs) gs.textContent = T(
      '한국은행 ECOS 월별 1년 정기예금 신규취급 가중평균금리(' + G.dates[0] + '~' + gLast + ')' + (gProv ? ' · ' + ymK(gLast) + '은 잠정치' : '') + '. 격차 ' + fSigned(G.gapBp[n - 1], 0) + 'bp(전월 ' + fSigned(G.gapBp[n - 2], 0) + 'bp). 상품별 공시금리가 아니라 그 달 신규 가입분의 평균 실적입니다.',
      '韓国銀行ECOSの月別1年定期預金新規取扱加重平均金利（' + G.dates[0] + '〜' + gLast + '）' + (gProv ? ' · ' + ymJ(gLast) + 'は暫定値' : '') + '。格差 ' + fSigned(G.gapBp[n - 1], 0) + 'bp（前月 ' + fSigned(G.gapBp[n - 2], 0) + 'bp）。商品別の開示金利ではなく、その月の新規契約分の平均実績です。');
    var gx = document.getElementById('fd-gap-xc-body');
    if (gx) {
      var cyg = (DATA.lag && DATA.lag.cycle) || {}, dlg = (DATA.lag && DATA.lag.dl) || {};
      var glines = [];
      if (gProv) glines.push(T('· 잠정·수정 이력: ' + gLast + '은 한국은행 「금융기관 가중평균금리」 발표(' + FD.ecosRel + ') 잠정치(p)로 이후 수정될 수 있습니다. 과거 월 값은 수정하지 않았습니다.',
        '· 暫定・修正履歴：' + gLast + 'は韓国銀行「金融機関加重平均金利」発表（' + FD.ecosRel + '）の暫定値（p）で、後に修正される場合があります。過去月の値は修正していません。'));
      if (cyg.from) glines.push(T('· 표본 누적 전가율 ' + cyg.from + '→' + cyg.to + ': 기준금리 ' + fSigned(cyg.policyBp, 0) + 'bp → 은행 ' + fSigned(cyg.bankBp, 0) + 'bp(' + cyg.bankPct + '%) · 저축은행 ' + fSigned(cyg.sbBp, 0) + 'bp(' + cyg.sbPct + '%)',
        '· 標本累積転嫁率 ' + cyg.from + '→' + cyg.to + '：基準金利 ' + fSigned(cyg.policyBp, 0) + 'bp → 銀行 ' + fSigned(cyg.bankBp, 0) + 'bp（' + cyg.bankPct + '%）・貯蓄銀行 ' + fSigned(cyg.sbBp, 0) + 'bp（' + cyg.sbPct + '%）'));
      if (dlg.bank && dlg.bank['6'] && dlg.sb && dlg.sb['6']) glines.push(T('· 분산시차 회귀 6개월 누적계수 Σβ: 은행 ' + fmt(dlg.bank['6'].cum, 3) + ' · 저축은행 ' + fmt(dlg.sb['6'].cum, 3) + ' (n=' + dlg.bank['6'].n + ')',
        '· 分散ラグ回帰6か月累積係数 Σβ：銀行 ' + fmt(dlg.bank['6'].cum, 3) + '・貯蓄銀行 ' + fmt(dlg.sb['6'].cum, 3) + '（n=' + dlg.bank['6'].n + '）'));
      var pev = (DATA.policy && Array.isArray(DATA.policy.events) && DATA.policy.events.length) ? DATA.policy.events[DATA.policy.events.length - 1] : null;
      var peMd = pev ? fdMd(pev.date) : '';
      glines.push(T('· ' + gLast + ' 수신금리는 월 전체 평균이라 ' + peMd + ' 기준금리 인상의 전가로 단정하지 않습니다.', '· ' + gLast + 'の受信金利は月全体の平均のため、' + peMd + 'の基準金利引き上げの転嫁と断定しません。'));
      gx.innerHTML = glines.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('');
    }
    var small = window.innerWidth <= 640;
    var g = small ? { W: 360, H: 270, MG: { l: 34, r: 8, t: 12, b: 30 } } : { W: 680, H: 330, MG: { l: 44, r: 12, t: 14, b: 32 } };
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var lineH = plotH * 0.70, gapTop = MG.t + lineH + 24, gapH = plotH - lineH - 24;
    var vals = G.bank.concat(G.sb).filter(isNum);
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = Math.max(0.1, (hi - lo) * 0.12);
    var ax = axisTicks(Math.floor((lo - pad) * 10) / 10, Math.ceil((hi + pad) * 10) / 10, small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function xOf(i) { return MG.l + plotW * i / (n - 1); }
    function yOf(v) { return MG.t + lineH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var maxGap = Math.max.apply(null, G.gapBp.map(Math.abs).concat([10]));
    function yGap(v) { return gapTop + gapH - gapH * (Math.abs(v) / (maxGap * 1.15)); }
    gapGeo = { W: g.W, H: g.H, MG: MG, n: n, xOf: null };
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    /* x labels: every ~6 or 12 months */
    var every = small ? 12 : 6;
    for (var i = 0; i < n; i += every) {
      var xx = xOf(i).toFixed(1);
      s += '<line class="mr-grid-v" x1="' + xx + '" y1="' + MG.t + '" x2="' + xx + '" y2="' + (MG.t + plotH) + '"/>';
      s += '<text class="mr-tick" x="' + xx + '" y="' + (g.H - 8) + '" text-anchor="middle">' + G.dates[i].slice(2).replace('-', '.') + '</text>';
    }
    function pathOf(arr) {
      var d = '';
      for (var i = 0; i < n; i++) { if (!isNum(arr[i])) continue; d += (d ? 'L' : 'M') + xOf(i).toFixed(1) + ',' + yOf(arr[i]).toFixed(1); }
      return d;
    }
    s += '<text class="mr-tick" x="' + MG.l + '" y="' + (gapTop - 5) + '" text-anchor="start">' + T('격차 (저축은행 − 은행, bp)', '格差（貯蓄銀行 − 銀行、bp）') + '</text>';
    s += '<line x1="' + MG.l + '" y1="' + (gapTop + gapH) + '" x2="' + (MG.l + plotW) + '" y2="' + (gapTop + gapH) + '" stroke="#cbd5e1" stroke-width="1"/>';
    var bw = Math.max(2, plotW / n * 0.62);
    for (var j = 0; j < n; j++) {
      var y0 = gapTop + gapH, y1 = yGap(G.gapBp[j]);
      s += '<rect x="' + (xOf(j) - bw / 2).toFixed(1) + '" y="' + Math.min(y0, y1).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0.5, Math.abs(y0 - y1)).toFixed(1) + '" fill="' + (G.gapBp[j] >= 0 ? '#ea580c' : '#64748b') + '" opacity=".55"/>';
    }
    s += '<path d="' + pathOf(G.bank) + '" fill="none" stroke="' + C_BANK + '" stroke-width="2.2" stroke-linejoin="round"/>';
    s += '<path d="' + pathOf(G.sb) + '" fill="none" stroke="' + C_SB + '" stroke-width="2.2" stroke-linejoin="round"/>';
    s += '<circle cx="' + xOf(n - 1).toFixed(1) + '" cy="' + yOf(G.bank[n - 1]).toFixed(1) + '" r="3.4" fill="' + C_BANK + '" stroke="#fff" stroke-width="1.4"/>';
    s += '<circle cx="' + xOf(n - 1).toFixed(1) + '" cy="' + yOf(G.sb[n - 1]).toFixed(1) + '" r="3.4" fill="' + C_SB + '" stroke="#fff" stroke-width="1.4"/>';
    s += '<line id="fd-gap-guide" x1="0" y1="' + MG.t + '" x2="0" y2="' + (MG.t + plotH) + '" stroke="#0b1528" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>';
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = s;
    gapGeo = { W: g.W, H: g.H, MG: MG, n: n, plotW: plotW, plotH: plotH };
    var lg = document.getElementById('fd-gap-legend');
    if (lg) lg.innerHTML = '<span class="lg"><i style="background:' + C_BANK + '"></i>' + T('은행 12개월 정기예금', '銀行12か月定期預金') + '</span><span class="lg"><i style="background:' + C_SB + '"></i>' + T('저축은행 12개월 정기예금', '貯蓄銀行12か月定期預金') + '</span><span class="lg"><i style="background:#ea580c;opacity:.6"></i>' + T('격차(bp, 아래 막대)', '格差（bp、下の棒）') + '</span>';
    var note = document.getElementById('fd-gap-note');
    if (note) {
      var last = n - 1, prevY = n - 13 >= 0 ? n - 13 : 0;
      note.textContent = T(
        '※ 최신 ' + G.dates[last] + ': 은행 ' + fmt(G.bank[last], 2) + '%, 저축은행 ' + fmt(G.sb[last], 2) + '%, 격차 ' + fSigned(G.gapBp[last], 1) + 'bp. 1년 전(' + G.dates[prevY] + ') 격차 ' + fSigned(G.gapBp[prevY], 1) + 'bp에서 ' + fSigned(G.gapBp[last] - G.gapBp[prevY], 1) + 'bp 변했습니다. 이 시리즈는 월별 신규취급액 가중평균이라 상품별 최고 우대금리(위 표)와 수준이 다를 수 있습니다.',
        '※ 最新 ' + G.dates[last] + ': 銀行 ' + fmt(G.bank[last], 2) + '％、貯蓄銀行 ' + fmt(G.sb[last], 2) + '％、格差 ' + fSigned(G.gapBp[last], 1) + 'bp。1年前（' + G.dates[prevY] + '）の格差 ' + fSigned(G.gapBp[prevY], 1) + 'bpから ' + fSigned(G.gapBp[last] - G.gapBp[prevY], 1) + 'bp変動しました。この系列は月別の新規取扱額加重平均のため、商品別の最高優遇金利（上の表）と水準が異なる場合があります。');
    }
  }
  function bindGapPointer(root) {
    var wrap = root.querySelector('#fd-gap-wrap');
    if (!wrap) return;
    function move(e, tap) {
      if (!gapGeo) return;
      var svg = document.getElementById('fd-gap'), tip = document.getElementById('fd-gap-tip');
      if (!svg || !tip) return;
      var rect = svg.getBoundingClientRect();
      var px = (e.clientX - rect.left) / rect.width * gapGeo.W;
      var frac = Math.max(0, Math.min(1, (px - gapGeo.MG.l) / gapGeo.plotW));
      var idx = Math.round(frac * (gapGeo.n - 1));
      /* 같은 지점을 한 번 더 누르면 닫는다(터치·PC 클릭). */
      if (tap && TIP_KEYS['fd-gap-tip'] === idx && tipIsOpen('fd-gap-tip')) { hideTipEl('fd-gap-tip'); return; }
      var G = DATA.gapMonthly;
      var html = '<div class="t-date">' + G.dates[idx] + '</div>'
        + '<div class="t-row"><span class="t-k"><i style="background:' + C_BANK + '"></i>' + T('은행 12M', '銀行 12M') + '</span><span class="t-v">' + fmt(G.bank[idx], 2) + '%</span></div>'
        + '<div class="t-row"><span class="t-k"><i style="background:' + C_SB + '"></i>' + T('저축은행 12M', '貯蓄銀行 12M') + '</span><span class="t-v">' + fmt(G.sb[idx], 2) + '%</span></div>'
        + '<div class="t-row"><span class="t-k">' + T('격차', '格差') + '</span><span class="t-v">' + fSigned(G.gapBp[idx], 1) + 'bp</span></div>';
      TIP_KEYS['fd-gap-tip'] = idx;
      tipShow(tip, wrap, html, e.clientX, e.clientY, rect);
    }
    wrap.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && !e.pressure) return; move(e, false); });
    wrap.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; move(e, true); });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTipEl('fd-gap-tip'); });
  }

  /* ---------- history chart (79사 monthly) ---------- */
  var histGeo = null;
  function drawHistoryChart() {
    var svg = document.getElementById('fd-hist');
    if (!svg) return;
    hideTipEl('fd-hist-tip');
    var H = DATA.history.monthly, n = H.length;
    var small = window.innerWidth <= 640;
    var g = small ? { W: 360, H: 220, MG: { l: 34, r: 8, t: 12, b: 28 } } : { W: 680, H: 270, MG: { l: 44, r: 12, t: 14, b: 30 } };
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var lo = Math.min.apply(null, H.map(function (x) { return x.min; })), hi = Math.max.apply(null, H.map(function (x) { return x.max; }));
    var pad = Math.max(0.05, (hi - lo) * 0.08);
    var ax = axisTicks(Math.floor((lo - pad) * 100) / 100, Math.ceil((hi + pad) * 100) / 100, small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function xOf(i) { return MG.l + plotW * i / (n - 1); }
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    var band = '';
    H.forEach(function (x, i) { band += (i ? 'L' : 'M') + xOf(i).toFixed(1) + ',' + yOf(x.max).toFixed(1); });
    for (var i = n - 1; i >= 0; i--) band += 'L' + xOf(i).toFixed(1) + ',' + yOf(H[i].min).toFixed(1);
    s += '<path d="' + band + 'Z" fill="#cbd5e1" opacity=".28"/>';
    function lp(key) { var d = ''; H.forEach(function (x, i) { d += (i ? 'L' : 'M') + xOf(i).toFixed(1) + ',' + yOf(x[key]).toFixed(1); }); return d; }
    s += '<path d="' + lp('avg') + '" fill="none" stroke="' + C_BANK + '" stroke-width="2.4" stroke-linejoin="round"/>';
    s += '<path d="' + lp('med') + '" fill="none" stroke="' + C_SB + '" stroke-width="1.8" stroke-dasharray="5 3"/>';
    H.forEach(function (x, i) {
      s += '<circle cx="' + xOf(i).toFixed(1) + '" cy="' + yOf(x.avg).toFixed(1) + '" r="2.8" fill="' + C_BANK + '" stroke="#fff" stroke-width="1"/>';
    });
    H.forEach(function (x, i) {
      if (i % (small ? 3 : 2) === 0 || i === n - 1) {
        var xx = xOf(i).toFixed(1);
        var anch = i === n - 1 ? 'end' : (i === 0 || (i === 1 && small) ? 'start' : 'middle');
        s += '<text class="mr-tick" x="' + xx + '" y="' + (g.H - 8) + '" text-anchor="' + anch + '">' + x.d + '</text>';
      }
    });
    s += '<line id="fd-hist-guide" x1="0" y1="' + MG.t + '" x2="0" y2="' + (MG.t + plotH) + '" stroke="#0b1528" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>';
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = s;
    histGeo = { W: g.W, H: g.H, MG: MG, n: n, plotW: plotW };
    var lg = document.getElementById('fd-hist-legend');
    if (lg) lg.innerHTML = '<span class="lg"><i style="background:' + C_BANK + '"></i>' + T('79개사 단순평균 최고금리', '79社単純平均最高金利') + '</span><span class="lg"><i class="dash" style="color:' + C_SB + '"></i>' + T('중앙값', '中央値') + '</span><span class="lg"><i style="background:#cbd5e1"></i>' + T('최소~최대 범위', '最小〜最大範囲') + '</span>';
  }
  function bindHistPointer(root) {
    var wrap = root.querySelector('#fd-hist-wrap');
    if (!wrap) return;
    function move(e, tap) {
      if (!histGeo) return;
      var svg = document.getElementById('fd-hist'), tip = document.getElementById('fd-hist-tip');
      if (!svg || !tip) return;
      var rect = svg.getBoundingClientRect();
      var px = (e.clientX - rect.left) / rect.width * histGeo.W;
      var frac = Math.max(0, Math.min(1, (px - histGeo.MG.l) / histGeo.plotW));
      var idx = Math.round(frac * (histGeo.n - 1));
      /* 같은 지점을 한 번 더 누르면 닫는다(터치·PC 클릭). */
      if (tap && TIP_KEYS['fd-hist-tip'] === idx && tipIsOpen('fd-hist-tip')) { hideTipEl('fd-hist-tip'); return; }
      var H = DATA.history.monthly, x = H[idx], prev = idx > 0 ? H[idx - 1] : null;
      var d = prev ? (x.avg - prev.avg) : null;
      var html = '<div class="t-date">' + x.full + '</div>'
        + '<div class="t-row"><span class="t-k">' + T('평균 최고금리', '平均最高金利') + '</span><span class="t-v">' + fmt(x.avg, 2) + '%</span></div>'
        + '<div class="t-row"><span class="t-k">' + T('중앙값', '中央値') + '</span><span class="t-v">' + fmt(x.med, 2) + '%</span></div>'
        + '<div class="t-row"><span class="t-k">' + T('범위', '範囲') + '</span><span class="t-v">' + fmt(x.min, 2) + '~' + fmt(x.max, 2) + '%</span></div>'
        + (prev ? '<div class="t-row"><span class="t-k">' + T('전월 대비', '前月比') + '</span><span class="t-v">' + fSigned(d, 2) + '%p</span></div><div class="t-row"><span class="t-k">' + T('변동 회사', '変動会社') + '</span><span class="t-v">▲' + x.up + ' ▼' + x.down + ' –' + x.flat + '</span></div>' : '');
      TIP_KEYS['fd-hist-tip'] = idx;
      tipShow(tip, wrap, html, e.clientX, e.clientY, rect);
    }
    wrap.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && !e.pressure) return; move(e, false); });
    wrap.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; move(e, true); });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTipEl('fd-hist-tip'); });
  }
  function renderHistoryTable() {
    var tbl = document.getElementById('fd-hist-table');
    if (!tbl) return;
    var FD = fdD();
    var H = DATA.history.monthly;
    var h = '<thead><tr><th>' + T('시점', '時点') + '</th><th>' + T('79개사 평균', '79社平均') + '</th><th>' + T('중앙값', '中央値') + '</th><th>' + T('최저', '最低') + '</th><th>' + T('최고', '最高') + '</th><th>' + T('전월 대비', '前月比') + '</th><th>' + T('인상 / 인하 / 유지', '引上 / 引下 / 維持') + '</th></tr></thead><tbody>';
    H.forEach(function (x, i) {
      var d = i > 0 ? x.avg - H[i - 1].avg : null;
      h += '<tr><td>' + x.d.replace('.', '.') + ' <small style="display:inline">' + x.full + '</small></td><td><b>' + fmt(x.avg, 2) + '</b></td><td>' + fmt(x.med, 2) + '</td><td>' + fmt(x.min, 2) + '</td><td>' + fmt(x.max, 2) + '</td>'
        + '<td>' + (i > 0 ? chgSpan(d, function (v) { return fSigned(v, 2) + '%p'; }) : '–') + '</td>'
        + '<td>' + (i > 0 ? (x.up + ' / ' + x.down + ' / ' + x.flat) : '–') + '</td></tr>';
    });
    tbl.innerHTML = h + '</tbody>';
    var note = document.getElementById('fd-hist-note');
    if (note) note.textContent = T(
      '※ 2025.12는 저축은행중앙회 과거금리 공시값(기본금리 구분 없음)이라 최고금리만 있습니다. 2026.01~12월은 현재금리 공시를 각 월 마지막 관측일(12월은 ' + FD.histLastFull + ')에 조회한 값이고, 단리·복리 중 최고 우대금리가 높은 상품 기준입니다. 2025.12 이전은 대시보드에 축적된 이력이 없어 표시하지 않습니다.',
      '※ 2025.12は貯蓄銀行中央会の過去金利公示値（基本金利区分なし）のため最高金利のみ。2026.01〜12月は現在金利公示を各月最終観測日（12月は' + FD.histLastFull + '）に照会した値で、単利・複利のうち最高優遇金利が高い商品基準です。2025.12以前はダッシュボードに蓄積された履歴がないため表示しません。');
  }
  function renderMoves() {
    var host = document.getElementById('fd-moves');
    if (!host) return;
    var M = DATA.history.movesByMonth, latest = M[M.length - 1], top = DATA.history.bigMoves;
    var row = function (tag, cls, txt) { return '<div class="mr-event-row"><span class="mr-ev-tag">' + tag + '</span>' + txt + '</div>'; };
    var h = '<div class="mr-ctl-label">' + T('최근 월(' + latest.d + ')', '直近月（' + latest.d + '）') + '</div>';
    var list = latest.up.concat(latest.down).sort(function (a, b) { return Math.abs(b.pp) - Math.abs(a.pp); }).slice(0, 10);
    if (!list.length) h += row('–', '', T('이 달 변동 없음', 'この月の変動なし'));
    list.forEach(function (x) {
      h += row(latest.d + ' ' + (x.pp > 0 ? '▲ +' : '▼ −') + Math.abs(x.pp).toFixed(2), '', '<span class="mybank-label" data-mybank-name="' + escAttr(x.n) + '">' + esc(x.n) + '</span> ' + fmt(x.from, 2) + '% → ' + fmt(x.to, 2) + '%');
    });
    h += '<div class="mr-ctl-label mt10">' + T('최근 1년 최대 단월 변동 (상위 12건)', '直近1年の最大単月変動（上位12件）') + '</div>';
    top.forEach(function (x) {
      h += row(x.d + ' ' + (x.pp > 0 ? '▲ +' : '▼ −') + Math.abs(x.pp).toFixed(2), '', '<span class="mybank-label" data-mybank-name="' + escAttr(x.n) + '">' + esc(x.n) + '</span> ' + fmt(x.from, 2) + '% → ' + fmt(x.to, 2) + '%');
    });
    host.innerHTML = h;
    applyMyBank(host);
  }

  function pickRow(name) {
    var f6 = D.flSB[6][name], f12 = D.flSB[12][name], f24 = D.flSB[24][name], f36 = D.flSB[36][name];
    var sb = null;
    D.sb79.forEach(function (x) { if (x.n === name) sb = x; });
    var d14 = null;
    DATA.disclosure14.forEach(function (x) { if (x.n === name) d14 = x; });
    var cell = function (c) { return c ? '<b>' + fmt(c.max, 2) + '%</b><small>' + T('기본 ', '基本 ') + fmt(c.base, 2) + '%</small>' : '–'; };
    return { name: name, f6: f6, f12: f12, f24: f24, f36: f36, sb: sb, d14: d14, cell: cell };
  }
  function renderPicker() {
    var tbl = document.getElementById('fd-pick-table');
    if (!tbl) return;
    var FD = fdD();
    var hint = document.getElementById('fd-pick-hint');
    if (hint) hint.textContent = cState.pick.length ? T(cState.pick.length + '개사 선택', cState.pick.length + '社選択') : T('선택 없음', '選択なし');
    var h = '<thead><tr><th>' + T('저축은행', '貯蓄銀行') + '</th><th>' + T('6개월 (한눈에)', '6か月（一目）') + '</th><th>' + T('12개월 (한눈에)', '12か月（一目）') + '</th><th>' + T('24개월 (한눈에)', '24か月（一目）') + '</th><th>' + T('36개월 (한눈에)', '36か月（一目）') + '</th><th>' + T('12개월 (중앙회)', '12か月（中央会）') + '</th><th>' + T('공시 평균 수신금리', '開示平均受信金利') + '</th></tr></thead><tbody>';
    if (!cState.pick.length) {
      h += '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:18px 10px">' + T('위에서 저축은행을 눌러 고르면 비교표가 나옵니다.', '上で貯蓄銀行を押して選ぶと比較表が表示されます。') + '</td></tr>';
    } else {
      cState.pick.slice().sort(function (a, b) { return (pickRow(b).sb ? pickRow(b).sb.max : 0) - (pickRow(a).sb ? pickRow(a).sb.max : 0); }).forEach(function (name) {
        var r = pickRow(name);
        h += '<tr data-mybank="' + escAttr(name) + '"><td><b data-mybank-name="' + escAttr(name) + '">' + esc(name) + '</b>' + (r.d14 ? ' <button type="button" class="rm-act" data-bank="' + escAttr(name) + '" style="padding:1px 7px;font-size:11px;margin-left:4px">' + T('상세', '詳細') + '</button>' : '') + '</td>'
          + '<td>' + r.cell(r.f6) + '</td><td>' + r.cell(r.f12) + '</td><td>' + r.cell(r.f24) + '</td><td>' + r.cell(r.f36) + '</td>'
          + '<td>' + (r.sb ? '<b>' + fmt(r.sb.max, 2) + '%</b><small>' + T('기본 ', '基本 ') + fmt(r.sb.base, 2) + '%</small>' : '–') + '</td>'
          + '<td>' + (r.d14 ? fmt(r.d14.rate, 2) + '%' : '–') + '</td></tr>';
      });
    }
    tbl.innerHTML = h + '</tbody>';
    tbl.querySelectorAll('button[data-bank]').forEach(function (b) {
      b.addEventListener('click', function () { openBankByName(b.getAttribute('data-bank')); });
    });
    applyMyBank(tbl);
    var note = document.getElementById('fd-pick-note');
    if (note) note.textContent = T(
      '※ 12개월 ‘한눈에’는 금융상품 한눈에(' + FD.fin + ')에 12개월 상품을 공시한 67개사만 값이 있어 나머지 12개사는 ‘–’입니다. ‘중앙회’는 저축은행중앙회 79개사 공시(' + FD.cur + ')라 79개사 전원 값이 있습니다. 공시 평균 수신금리는 14개 비교대상사만 공개(2026 1~3분기 누적)합니다. 최고 우대금리는 우대조건 충족 시 적용됩니다.',
      '※ 12か月「一目」は金融商品一目（' + FD.fin + '）に12か月商品を公示した67社のみ値があり、残りの12社は「–」です。「中央会」は貯蓄銀行中央会79社公示（' + FD.cur + '）のため79社全員に値があります。開示平均受信金利は14比較対象社のみ公開（2026 1〜3四半期累計）しています。最高優遇金利は優遇条件を満たした場合に適用されます。');
  }

  function openBankByName(name) {
    var b = D.bankByName[name];
    if (!b) return;
    try { if (typeof openModal === 'function') { openModal(b); return; } } catch (e) {}
    try { if (typeof window.openModal === 'function') { window.openModal(b); return; } } catch (e) {}
  }

  /* =====================================================================
     SECTION 7 — 선행·후행 분석
     ===================================================================== */
  var lState = { ind: 'ktb3', ev: 0, win: '1m' };
  var EV_INDS = [
    { id: 'ktb3', label: '국고채 3년', ja: '国債3年', kind: 'mkt', k: 'ktb3', color: '#1d4ed8' },
    { id: 'ktb1', label: '국고채 1년', ja: '国債1年', kind: 'mkt', k: 'ktb1', color: '#0d9488' },
    { id: 'bank_aaa1', label: '은행채 AAA 1년', ja: '銀行債 AAA 1年', kind: 'mkt', k: 'bank_aaa1', color: '#ea580c' },
    { id: 'bank_aaa3', label: '은행채 AAA 3년', ja: '銀行債 AAA 3年', kind: 'mkt', k: 'bank_aaa3', color: '#7c3aed' },
    { id: 'cd91', label: 'CD 91일', ja: 'CD 91日', kind: 'mkt', k: 'cd91', color: '#db2777' },
    { id: 'dep_bank', label: '은행 12M 정기예금', ja: '銀行 12M 定期預金', kind: 'dep', k: 'bank', color: '#1d4ed8' },
    { id: 'dep_sb', label: '저축은행 12M 정기예금', ja: '貯蓄銀行 12M 定期預金', kind: 'dep', k: 'sb', color: '#0d9488' }
  ];
  var EV_BY = {}; EV_INDS.forEach(function (x) { EV_BY[x.id] = x; });
  var PATH_INDS = [
    { k: 'ktb3', label: '국고채 3년', ja: '国債3年', color: '#1d4ed8' },
    { k: 'bank_aaa1', label: '은행채 AAA 1년', ja: '銀行債 AAA 1年', color: '#ea580c' },
    { k: 'bank_aaa3', label: '은행채 AAA 3년', ja: '銀行債 AAA 3年', color: '#7c3aed' },
    { k: 'ktb1', label: '국고채 1년', ja: '国債1年', color: '#0d9488' }
  ];

  function buildLagPanel() {
    var root = document.getElementById('fd-lag');
    if (!root) return;
    var LM = (DATA.lag && DATA.lag.monthly && DATA.lag.monthly.dates) || [];
    var lm0 = LM[0] || '', lm1 = LM.length ? LM[LM.length - 1] : '', lmn = LM.length;
    root.innerHTML =
      '<h2 class="sec">' + T('선행·후행 분석', '先行・後行分析') + ' <span class="tag">' + T('기준금리 → 시장금리 → 수신금리', '基準金利 → 市場金利 → 受信金利') + '</span></h2>'
      + '<p class="sec-desc">' + T('한국은행 기준금리 변경이 시장금리(국고채·은행채)와 은행·저축은행 12개월 정기예금 금리에 얼마나, 얼마나 늦게 반영됐는지 관측 데이터로 살펴봅니다. 개별 저축은행의 과거 일별 상품금리는 보유하지 않아서 추정하지 않았고, 한국은행 ECOS 월별 신규취급액 금리(은행 평균·저축은행 평균)로 시차와 전가율을 계산했습니다.',
        '韓国銀行の基準金利変更が市場金利（国債・銀行債）と銀行・貯蓄銀行の12か月定期預金金利にどれだけ、どれだけ遅れて反映されたかを観測データで見ます。個別貯蓄銀行の過去日別商品金利は保有していないため推計せず、韓国銀行ECOSの月別新規取扱額金利（銀行平均・貯蓄銀行平均）で時差と転嫁率を計算しました。') + '</p>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('기준금리 결정 이벤트와 전후 금리 변화', '基準金利決定イベントと前後の金利変化') + '</h3>'
      +   '<p class="chart-sub">' + T('한국은행 기준금리가 실제로 바뀐 15개 결정일(인상 11·인하 4, 2022-01~2026-11). 시장금리는 결정 전일 종가 대비 +7·+30·+90일 첫 영업일 종가 변화(bp), 예금금리는 변경 전월 대비 +1·+3개월 월 값 변화(bp)입니다. 시장금리는 정책 기대를 미리 반영하므로 변화가 정책금리 폭과 다를 수 있습니다.', '韓国銀行の基準金利が実際に変わった15の決定日（引上11・引下4、2022-01〜2026-11）。市場金利は決定前日終値比+7・+30・+90日目の最初の営業日終値の変化（bp）、預金金利は変更前月比+1・+3か月の月値変化（bp）です。市場金利は政策期待を先に反映するため変化が政策金利幅と異なる場合があります。') + '</p></div></div>'
      + '  <div class="mr-controls"><div class="mr-ctl-row"><span class="mr-ctl-label">' + T('지표', '指標') + '</span><div class="mr-seg" id="fd-ev-ind" role="group" aria-label="' + escAttr(T('이벤트 변화 지표', 'イベント変化指標')) + '"></div></div></div>'
      + '  <div class="mr-table-wrap"><table class="mr-table" id="fd-ev-table"></table></div>'
      + '  <p class="mr-note">' + T('※ 시장금리 지표는 +1주·+1개월·+3개월을 모두 보여 주고, 월별 예금금리 지표는 +1개월·+3개월만 제공합니다(주별 데이터 없음 → ‘–’). 표의 행을 누르면 아래 경로 차트가 그 이벤트로 바뀝니다. ‘3개월 전가율’은 (예금·시장금리 3개월 변화 ÷ 기준금리 변화폭) × 100입니다.', '※ 市場金利指標は+1週・+1か月・+3か月をすべて示し、月別預金金利指標は+1か月・+3か月のみ提供します（週別データなし →「–」）。表の行を押すと下の経路チャートがそのイベントに変わります。「3か月転嫁率」は（預金・市場金利の3か月変化 ÷ 基準金利変化幅）×100です。') + '</p>'
      + '  <div class="mr-subhead mt14"><h4 id="fd-ev-path-title">' + T('선택한 이벤트 전후 경로', '選択したイベント前後の経路') + '</h4><span class="u">' + T('결정 전일 종가 = 0bp', '決定前日終値＝0bp') + '</span></div>'
      + '  <div class="mr-chart-wrap" id="fd-ev-path-wrap"><svg id="fd-ev-path" class="mr-svg" role="img" aria-label="' + escAttr(T('기준금리 결정 이벤트 전후 시장금리 경로', '基準金利決定イベント前後の市場金利経路')) + '"></svg><div class="mr-tip" id="fd-ev-tip" hidden></div></div>'
      + '  <div class="mr-legend" id="fd-ev-legend"></div>'
      + '  <div class="mr-subhead mt14"><h4>' + T('금리 인상기 vs 인하기 — 이벤트 평균', '金利引上期 vs 引下期 — イベント平均') + '</h4><span class="u">' + T('평균 (괄호 = 중앙값), bp', '平均（括弧＝中央値）、bp') + '</span></div>'
      + '  <div class="mr-table-wrap"><table class="mr-table" id="fd-regime-table"></table></div>'
      + '  <p class="mr-note">' + T('※ 인상기는 2022-01~2023-01 긴축기 8회 + 2026년 3회, 인하기는 2024-10~2025-05 4회입니다. 인상기 평균은 서로 겹치는 기간의 시장 선반영·연쇄 인상 영향으로 정책금리 폭을 크게 웃돌 수 있어 평균과 중앙값을 함께 적었습니다.', '※ 引上期は2022-01〜2023-01の引締期8回＋2026年3回、引下期は2024-10〜2025-05の4回です。引上期の平均は重複期間の市場先反映・連鎖引上の影響で政策金利幅を大きく上回ることがあるため、平均と中央値を併記しています。') + '</p>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('월별 수신금리와 기준금리', '月別受信金利と基準金利') + '</h3>'
      +   '<p class="chart-sub">' + T('한국은행 ECOS 121Y002·121Y004 1년 정기예금 신규취급 가중평균금리와 기준금리(월말 기준). ' + lm0 + '~' + lm1 + ', ' + lmn + '개월.', '韓国銀行ECOS 121Y002・121Y004の1年定期預金新規取扱加重平均金利と基準金利（月末基準）。' + lm0 + '〜' + lm1 + '、' + lmn + 'か月。') + '</p></div>'
      +   '<span class="unit">' + T('단위: 연 %', '単位：年 %') + '</span></div>'
      + '  <div class="mr-chart-wrap" id="fd-lag-level-wrap"><svg id="fd-lag-level" class="mr-svg" role="img" aria-label="' + escAttr(T('월별 수신금리와 기준금리 추이', '月別受信金利と基準金利の推移')) + '"></svg><div class="mr-tip" id="fd-lag-level-tip" hidden></div></div>'
      + '  <div class="mr-legend" id="fd-lag-level-legend"></div>'
      + '  <p class="mr-note" id="fd-lag-level-note"></p>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('시차별 상관관계 (월별 변동폭 기준)', '時差別相関（月別変動幅基準）') + '</h3>'
      +   '<p class="chart-sub">' + T('기준금리 변동폭(Δ)과 12개월 정기예금 신규취급액 금리 변동폭(Δ)의 피어슨 상관계수. 시차 0 = 같은 달, 1 = 기준금리 변동이 1개월 앞섬. 변동창은 몇 달 동안의 누적 변동폭으로 비교할지입니다.', '基準金利変動幅（Δ）と12か月定期預金新規取扱額金利変動幅（Δ）のピアソン相関係数。時差0＝同じ月、1＝基準金利変動が1か月先行。変動窓は何か月分の累積変動幅で比較するかです。') + '</p></div></div>'
      + '  <div class="mr-controls"><div class="mr-ctl-row"><span class="mr-ctl-label">' + T('변동창', '変動窓') + '</span><div class="mr-seg" id="fd-cor-win" role="group" aria-label="' + escAttr(T('상관관계 변동창', '相関変動窓')) + '">'
      +     '<button type="button" data-win="1m" aria-pressed="true">' + T('1개월 변동', '1か月変動') + '</button>'
      +     '<button type="button" data-win="3m" aria-pressed="false">' + T('3개월 변동', '3か月変動') + '</button>'
      +     '<button type="button" data-win="6m" aria-pressed="false">' + T('6개월 변동', '6か月変動') + '</button>'
      +     '</div></div></div>'
      + '  <div class="mr-chart-wrap"><svg id="fd-corr" class="mr-svg" role="img" aria-label="' + escAttr(T('시차별 상관계수 막대그래프', '時差別相関係数の棒グラフ')) + '"></svg></div>'
      + '  <div class="mr-legend" id="fd-corr-legend"></div>'
      + '  <div class="mr-table-wrap mt10"><table class="mr-table" id="fd-corr-table"></table></div>'
      + '  <p class="mr-note" id="fd-corr-note"></p>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('금리 전가율 (Rate Pass-Through)', '金利転嫁率（Rate Pass-Through）') + '</h3>'
      +   '<p class="chart-sub">' + T('기준금리 누적 변동 대비 예금금리 누적 변동 비율. 표본 전체, 분산시차 회귀, 이벤트 전후 세 가지 방식으로 계산해 나란히 두었습니다 — 모두 관측 구간의 기술적 통계량입니다.', '基準金利の累積変動に対する預金金利の累積変動の比率。標本全体、分散ラグ回帰、イベント前後の3方式で計算し併記しました — いずれも観測期間の記述的統計量です。') + '</p></div></div>'
      + '  <div class="mr-kpis" id="fd-pt-kpis"></div>'
      + '  <div class="mr-table-wrap mt10"><table class="mr-table" id="fd-pt-table"></table></div>'
      + '  <p class="mr-note">' + T('※ 전가율은 예금금리 누적 변동 ÷ 기준금리 누적 변동 × 100입니다. 2022년 인상기에는 시장금리가 정책금리 변경을 선반영해 이벤트 전후 변화가 정책금리 폭을 크게 웃돌 수 있고, 이벤트가 서로 겹치면 단순 평균이 왜곡될 수 있습니다. 분산시차 회귀는 예금금리 월 변동폭을 기준금리 변동폭의 0~K개월 시차항에 회귀한 누적 계수(Σβ)입니다(앞선 예금 변동은 통제하지 않음). 인과관계나 향후 금리 방향을 단정하지 않습니다.', '※ 転嫁率は預金金利の累積変動 ÷ 基準金利の累積変動 × 100です。2022年の引上期には市場金利が政策金利変更を先に反映し、イベント前後の変化が政策金利幅を大きく上回ることがあり、イベントが重なると単純平均が歪むことがあります。分散ラグ回帰は預金金利の月変動幅を基準金利変動幅の0〜Kか月ラグ項に回帰した累積係数（Σβ）です（先行する預金変動は統制していません）。因果関係や今後の金利方向を断定しません。') + '</p>'
      + '</div>'
      + '<div class="card">'
      + '  <div class="chart-head"><div><h3>' + T('개별 저축은행 일별 상품금리 축적 현황', '個別貯蓄銀行の日別商品金利 蓄積状況') + '</h3><span class="fd-badge" id="fd-snap-badge"></span>'
      +   '<p class="chart-sub">' + T('기준 스냅샷부터 쌓이는 일별 스냅샷 구조입니다. 보유한 일별 스냅샷만 사용하고 보유하지 않은 과거 일별 상품금리는 추정·보간하지 않았으며, 평일 08시·17시 자동 업데이트로 스냅샷이 쌓이면 개별 은행 일별 반응 분석이 자동으로 켜집니다.', '基準スナップショットから蓄積される日別スナップショット構造です。保有する日別スナップショットのみを使用し、保有していない過去の日別商品金利は推計・補間しません。平日8時・17時の自動更新でスナップショットが蓄積されると、個別銀行の日別反応分析が自動的に有効になります。') + '</p></div></div>'
      + '  <div id="fd-snap"></div>'
      + '</div>';

    var seg = root.querySelector('#fd-ev-ind');
    if (seg) {
      seg.innerHTML = EV_INDS.map(function (x) {
        return '<button type="button" data-ind="' + x.id + '" aria-pressed="' + (lState.ind === x.id ? 'true' : 'false') + '">' + esc(T(x.label, x.ja)) + '</button>';
      }).join('');
      seg.querySelectorAll('button').forEach(function (b) {
        b.addEventListener('click', function () {
          lState.ind = b.getAttribute('data-ind');
          seg.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
          renderEventsTable();
        });
      });
    }
    root.querySelectorAll('#fd-cor-win button').forEach(function (b) {
      b.addEventListener('click', function () {
        lState.win = b.getAttribute('data-win');
        root.querySelectorAll('#fd-cor-win button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        drawCorrChart(); renderCorrTable(); renderCorrNote();
      });
    });
    bindEvPathPointer(root);
    bindLagLevelPointer(root);
    builtLang.lag = langKey();
  }

  function renderLagAll() {
    lState.ev = D.events.length - 1;
    renderEventsTable();
    drawEventPath();
    renderRegimeTable();
    drawLagLevelChart();
    drawCorrChart();
    renderCorrTable();
    renderCorrNote();
    renderPassThrough();
    renderSnapshot();
  }

  function renderEventsTable() {
    var tbl = document.getElementById('fd-ev-table');
    if (!tbl) return;
    var ind = EV_BY[lState.ind];
    var evs = D.events.slice().reverse(); /* 최신 먼저 */
    var h = '<thead><tr><th>' + T('결정일', '決定日') + '</th><th>' + T('구분', '区分') + '</th><th>' + T('기준금리 변화', '基準金利の変化') + '</th>';
    if (ind.kind === 'mkt') {
      h += '<th>+1' + T('주', '週') + '</th><th>+1' + T('개월', 'か月') + '</th><th>+3' + T('개월', 'か月') + '</th>';
    } else {
      h += '<th>+1' + T('개월', 'か月') + '</th><th>+3' + T('개월', 'か月') + '</th>';
    }
    h += '<th>' + T('3개월 전가율', '3か月転嫁率') + '</th></tr></thead><tbody>';
    evs.forEach(function (e) {
      var idx = D.events.indexOf(e);
      var sel = idx === lState.ev;
      var cells = '';
      var pt = null;
      if (ind.kind === 'mkt') {
        ['w7', 'w30', 'w90'].forEach(function (w) {
          var v = e.win[w] ? e.win[w][ind.k] : null;
          cells += '<td>' + chgSpan(v, function (x) { return fSigned(x, 1); }) + '</td>';
        });
        pt = (e.win.w90 && isNum(e.win.w90[ind.k])) ? Math.round(e.win.w90[ind.k] / e.bp * 100) : null;
      } else {
        ['m1', 'm3'].forEach(function (m) {
          var v = e.dep[m] ? e.dep[m][ind.k] : null;
          cells += '<td>' + (isNum(v) ? chgSpan(v, function (x) { return fSigned(x, 1); }) : '<span class="mr-flat">' + T('아직 관측 전', 'まだ未観測') + '</span>') + '</td>';
        });
        pt = e.pt ? e.pt[ind.k] : null;
      }
      h += '<tr data-ev="' + idx + '" tabindex="0" role="button" aria-selected="' + (sel ? 'true' : 'false') + '"' + (sel ? ' style="background:#eff6ff"' : '') + '>'
        + '<td><b>' + e.date + '</b></td>'
        + '<td>' + (e.bp > 0 ? '<span class="mr-up">인상</span>' : '<span class="mr-down">인하</span>').replace('인상', T('인상', '引上')).replace('인하', T('인하', '引下')) + '</td>'
        + '<td>' + fSigned(e.bp, 0) + 'bp <small style="display:inline">' + fmt(e.from, 2) + '→' + fmt(e.to, 2) + '%</small></td>'
        + cells
        + '<td>' + (isNum(pt) ? (pt > 0 ? '+' : pt < 0 ? '−' : '') + Math.abs(pt) + '%' : '–') + '</td></tr>';
    });
    tbl.innerHTML = h + '</tbody>';
    tbl.querySelectorAll('tr[data-ev]').forEach(function (tr) {
      var act = function () { lState.ev = +tr.getAttribute('data-ev'); renderEventsTable(); drawEventPath(); };
      tr.addEventListener('click', act);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
    });
  }

  var evPathGeo = null;
  function drawEventPath() {
    var svg = document.getElementById('fd-ev-path');
    if (!svg) return;
    hideTipEl('fd-ev-tip');
    var e = D.events[lState.ev];
    if (!e) return;
    var title = document.getElementById('fd-ev-path-title');
    if (title) title.textContent = T(e.date + ' 기준금리 ' + fmt(e.from, 2) + '% → ' + fmt(e.to, 2) + '% (' + (e.bp > 0 ? '+' : '') + e.bp + 'bp) 경로', e.date + ' 基準金利 ' + fmt(e.from, 2) + '% → ' + fmt(e.to, 2) + '%（' + (e.bp > 0 ? '+' : '') + e.bp + 'bp）経路');
    var p = e.path;
    if (!p || !p.off.length) { svg.innerHTML = ''; return; }
    var small = window.innerWidth <= 640;
    var g = small ? { W: 360, H: 230, MG: { l: 34, r: 8, t: 12, b: 28 } } : { W: 680, H: 290, MG: { l: 44, r: 12, t: 14, b: 30 } };
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var offs = p.off, n = offs.length, o0 = offs[0], o1 = offs[n - 1];
    var lo = 0, hi = 0;
    PATH_INDS.forEach(function (pi) { p[pi.k].forEach(function (v) { if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }); });
    var pad = Math.max(5, (hi - lo) * 0.1);
    var ax = axisTicks(Math.floor((lo - pad) / 5) * 5, Math.ceil((hi + pad) / 5) * 5, small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function xOf(o) { return MG.l + plotW * (o - o0) / Math.max(1, o1 - o0); }
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    s += '<line class="mr-zero" x1="' + MG.l + '" y1="' + yOf(0).toFixed(1) + '" x2="' + (MG.l + plotW) + '" y2="' + yOf(0).toFixed(1) + '"/>';
    /* 결정일 세로선 */
    var x0 = xOf(0).toFixed(1);
    s += '<line x1="' + x0 + '" y1="' + MG.t + '" x2="' + x0 + '" y2="' + (MG.t + plotH) + '" stroke="#0b1528" stroke-width="1.2" stroke-dasharray="4 3" opacity=".55"/>';
    s += '<text class="mr-tick" x="' + x0 + '" y="' + (MG.t + 10) + '" text-anchor="middle" style="font-size:10px">' + e.date.slice(5) + '</text>';
    PATH_INDS.forEach(function (pi) {
      var d = '', started = false;
      p[pi.k].forEach(function (v, i) {
        if (!isNum(v)) { started = false; return; }
        d += (started ? 'L' : 'M') + xOf(offs[i]).toFixed(1) + ',' + yOf(v).toFixed(1);
        started = true;
      });
      if (d) s += '<path d="' + d + '" fill="none" stroke="' + pi.color + '" stroke-width="2" stroke-linejoin="round"/>';
    });
    /* x ticks: offsets */
    var tickOffs = [o0, Math.round((o0 + o1) / 2), o1];
    tickOffs.forEach(function (o, i) {
      var idx = offs.indexOf(o);
      if (idx < 0) return;
      var anchor = i === 0 ? 'start' : i === 2 ? 'end' : 'middle';
      s += '<text class="mr-tick" x="' + xOf(o).toFixed(1) + '" y="' + (g.H - 8) + '" text-anchor="' + anchor + '">' + (o > 0 ? 'D+' : o < 0 ? 'D' : 'D') + o + ' (' + p.dates[idx].slice(5) + ')</text>';
    });
    s += '<line id="fd-ev-guide" x1="0" y1="' + MG.t + '" x2="0" y2="' + (MG.t + plotH) + '" stroke="#0b1528" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>';
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = s;
    evPathGeo = { W: g.W, MG: MG, plotW: plotW, offs: offs, o0: o0, o1: o1, e: e };
    var lg = document.getElementById('fd-ev-legend');
    if (lg) lg.innerHTML = PATH_INDS.map(function (pi) { return '<span class="lg"><i style="background:' + pi.color + '"></i>' + esc(T(pi.label, pi.ja)) + '</span>'; }).join('') + '<span class="lg">' + T('세로 점선 = 결정일', '縦の点線＝決定日') + '</span>';
  }
  function bindEvPathPointer(root) {
    var wrap = root.querySelector('#fd-ev-path-wrap');
    if (!wrap) return;
    function move(e, tap) {
      if (!evPathGeo) return;
      var svg = document.getElementById('fd-ev-path'), tip = document.getElementById('fd-ev-tip');
      if (!svg || !tip) return;
      var rect = svg.getBoundingClientRect();
      var px = (e.clientX - rect.left) / rect.width * evPathGeo.W;
      var frac = Math.max(0, Math.min(1, (px - evPathGeo.MG.l) / evPathGeo.plotW));
      var idx = Math.round(frac * (evPathGeo.offs.length - 1));
      /* 같은 지점을 한 번 더 누르면 닫는다(터치·PC 클릭). */
      if (tap && TIP_KEYS['fd-ev-tip'] === idx && tipIsOpen('fd-ev-tip')) { hideTipEl('fd-ev-tip'); return; }
      var p = evPathGeo.e.path;
      var html = '<div class="t-date">' + p.dates[idx] + ' · D' + (p.off[idx] > 0 ? '+' : '') + p.off[idx] + '</div>';
      PATH_INDS.forEach(function (pi) {
        var v = p[pi.k][idx];
        html += '<div class="t-row"><span class="t-k"><i style="background:' + pi.color + '"></i>' + esc(T(pi.label, pi.ja)) + '</span><span class="t-v">' + fBp(v, 1) + '</span></div>';
      });
      TIP_KEYS['fd-ev-tip'] = idx;
      tipShow(tip, wrap, html, e.clientX, e.clientY, rect);
    }
    wrap.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && !e.pressure) return; move(e, false); });
    wrap.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; move(e, true); });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTipEl('fd-ev-tip'); });
  }

  function renderRegimeTable() {
    var tbl = document.getElementById('fd-regime-table');
    if (!tbl) return;
    var R = DATA.policy.regimes;
    var cell = function (o) { return o ? fmt(o.mean, 1) + ' <small style="display:inline">(' + fmt(o.median, 1) + ')</small>' : '–'; };
    var h = '<thead><tr><th>' + T('구분', '区分') + '</th><th>' + T('회차', '回数') + '</th>'
      + '<th>' + T('국고3년', '国債3年') + '<small>' + T('+1주 / +1개월 / +3개월', '+1週 / +1か月 / +3か月') + '</small></th>'
      + '<th>' + T('은행채 AAA 1년', '銀行債 AAA 1年') + '<small>' + T('+1개월 / +3개월', '+1か月 / +3か月') + '</small></th>'
      + '<th>' + T('은행 12M 예금', '銀行 12M 預金') + '<small>' + T('+1개월 / +3개월', '+1か月 / +3か月') + '</small></th>'
      + '<th>' + T('저축은행 12M 예금', '貯蓄銀行 12M 預金') + '<small>' + T('+1개월 / +3개월', '+1か月 / +3か月') + '</small></th></tr></thead><tbody>';
    [['hike', '인상기', '引上期'], ['cut', '인하기', '引下期']].forEach(function (x) {
      var r = R[x[0]];
      h += '<tr><td><b>' + T(x[1], x[2]) + '</b></td><td>' + r.count + '</td>'
        + '<td>' + cell(r.w7.ktb3) + ' / ' + cell(r.w30.ktb3) + ' / ' + cell(r.w90.ktb3) + '</td>'
        + '<td>' + cell(r.w30.bank_aaa1) + ' / ' + cell(r.w90.bank_aaa1) + '</td>'
        + '<td>' + cell(r.dep.m1.bank) + ' / ' + cell(r.dep.m3.bank) + '</td>'
        + '<td>' + cell(r.dep.m1.sb) + ' / ' + cell(r.dep.m3.sb) + '</td></tr>';
    });
    tbl.innerHTML = h + '</tbody>';
  }

  var lagLevelGeo = null;
  function drawLagLevelChart() {
    var svg = document.getElementById('fd-lag-level');
    if (!svg) return;
    hideTipEl('fd-lag-level-tip');
    var M = DATA.lag.monthly, n = M.dates.length;
    var small = window.innerWidth <= 640;
    var g = small ? { W: 360, H: 240, MG: { l: 34, r: 8, t: 12, b: 28 } } : { W: 680, H: 300, MG: { l: 44, r: 12, t: 14, b: 30 } };
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var vals = M.policy.concat(M.bank, M.sb).filter(isNum);
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = 0.15;
    var ax = axisTicks(Math.floor((lo - pad) * 10) / 10, Math.ceil((hi + pad) * 10) / 10, small ? 4 : 5);
    var yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function xOf(i) { return MG.l + plotW * i / (n - 1); }
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    var every = small ? 12 : 6;
    for (var i = 0; i < n; i += every) {
      var xx = xOf(i).toFixed(1);
      s += '<line class="mr-grid-v" x1="' + xx + '" y1="' + MG.t + '" x2="' + xx + '" y2="' + (MG.t + plotH) + '"/>';
      s += '<text class="mr-tick" x="' + xx + '" y="' + (g.H - 8) + '" text-anchor="middle">' + M.dates[i].slice(2).replace('-', '.') + '</text>';
    }
    /* policy step */
    var dpol = '';
    for (var j = 0; j < n; j++) {
      var yv = yOf(M.policy[j]);
      if (j === 0) dpol += 'M' + xOf(0).toFixed(1) + ',' + yv.toFixed(1);
      else dpol += 'L' + xOf(j - 1).toFixed(1) + ',' + yv.toFixed(1) + 'L' + xOf(j).toFixed(1) + ',' + yv.toFixed(1);
    }
    s += '<path d="' + dpol + '" fill="none" stroke="#111827" stroke-width="2" stroke-dasharray="5 3"/>';
    function lp(key) { var d = ''; M[key].forEach(function (v, i) { if (!isNum(v)) return; d += (d ? 'L' : 'M') + xOf(i).toFixed(1) + ',' + yOf(v).toFixed(1); }); return d; }
    s += '<path d="' + lp('bank') + '" fill="none" stroke="' + C_BANK + '" stroke-width="2.3"/>';
    s += '<path d="' + lp('sb') + '" fill="none" stroke="' + C_SB + '" stroke-width="2.3"/>';
    s += '<line id="fd-lag-level-guide" x1="0" y1="' + MG.t + '" x2="0" y2="' + (MG.t + plotH) + '" stroke="#0b1528" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>';
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = s;
    lagLevelGeo = { W: g.W, MG: MG, plotW: plotW, n: n };
    var lg = document.getElementById('fd-lag-level-legend');
    if (lg) lg.innerHTML = '<span class="lg"><i style="background:#111827"></i>' + T('한국은행 기준금리 (월말)', '韓国銀行基準金利（月末）') + '</span><span class="lg"><i style="background:' + C_BANK + '"></i>' + T('은행 12M 정기예금', '銀行 12M 定期預金') + '</span><span class="lg"><i style="background:' + C_SB + '"></i>' + T('저축은행 12M 정기예금', '貯蓄銀行 12M 定期預金') + '</span>';
    var note = document.getElementById('fd-lag-level-note');
    if (note) {
      var k = n - 1, p12 = Math.min(12, k);
      note.textContent = T(
        '※ 최신 ' + M.dates[k] + ': 기준금리 ' + fmt(M.policy[k], 2) + '%, 은행 ' + fmt(M.bank[k], 2) + '%, 저축은행 ' + fmt(M.sb[k], 2) + '%. 1년 전 대비 변화: 은행 ' + fSigned((M.bank[k] - M.bank[k - p12]) * 100, 1) + 'bp, 저축은행 ' + fSigned((M.sb[k] - M.sb[k - p12]) * 100, 1) + 'bp. 기준금리는 한국은행 ECOS 722Y001 결정일을 월별로 배치했고, 예금금리는 121Y002·121Y004 신규취급액 가중평균입니다.',
        '※ 最新 ' + M.dates[k] + ': 基準金利 ' + fmt(M.policy[k], 2) + '％、銀行 ' + fmt(M.bank[k], 2) + '％、貯蓄銀行 ' + fmt(M.sb[k], 2) + '％。1年前比の変化: 銀行 ' + fSigned((M.bank[k] - M.bank[k - p12]) * 100, 1) + 'bp、貯蓄銀行 ' + fSigned((M.sb[k] - M.sb[k - p12]) * 100, 1) + 'bp。基準金利は韓国銀行ECOS 722Y001の決定日を月別に配置し、預金金利は121Y002・121Y004の新規取扱額加重平均です。');
    }
  }
  function bindLagLevelPointer(root) {
    var wrap = root.querySelector('#fd-lag-level-wrap');
    if (!wrap) return;
    function move(e, tap) {
      if (!lagLevelGeo) return;
      var svg = document.getElementById('fd-lag-level'), tip = document.getElementById('fd-lag-level-tip');
      if (!svg || !tip) return;
      var rect = svg.getBoundingClientRect();
      var px = (e.clientX - rect.left) / rect.width * lagLevelGeo.W;
      var frac = Math.max(0, Math.min(1, (px - lagLevelGeo.MG.l) / lagLevelGeo.plotW));
      var idx = Math.round(frac * (lagLevelGeo.n - 1));
      /* 같은 지점을 한 번 더 누르면 닫는다(터치·PC 클릭). */
      if (tap && TIP_KEYS['fd-lag-level-tip'] === idx && tipIsOpen('fd-lag-level-tip')) { hideTipEl('fd-lag-level-tip'); return; }
      var M = DATA.lag.monthly;
      var html = '<div class="t-date">' + M.dates[idx] + '</div>'
        + '<div class="t-row"><span class="t-k"><i style="background:#111827"></i>' + T('기준금리', '基準金利') + '</span><span class="t-v">' + fmt(M.policy[idx], 2) + '%</span></div>'
        + '<div class="t-row"><span class="t-k"><i style="background:' + C_BANK + '"></i>' + T('은행 12M', '銀行 12M') + '</span><span class="t-v">' + fmt(M.bank[idx], 2) + '%</span></div>'
        + '<div class="t-row"><span class="t-k"><i style="background:' + C_SB + '"></i>' + T('저축은행 12M', '貯蓄銀行 12M') + '</span><span class="t-v">' + fmt(M.sb[idx], 2) + '%</span></div>'
        + '<div class="t-row"><span class="t-k">' + T('저축은행 − 은행', '貯蓄銀行 − 銀行') + '</span><span class="t-v">' + fSigned((M.sb[idx] - M.bank[idx]) * 100, 1) + 'bp</span></div>';
      TIP_KEYS['fd-lag-level-tip'] = idx;
      tipShow(tip, wrap, html, e.clientX, e.clientY, rect);
    }
    wrap.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && !e.pressure) return; move(e, false); });
    wrap.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; move(e, true); });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTipEl('fd-lag-level-tip'); });
  }

  function drawCorrChart() {
    var svg = document.getElementById('fd-corr');
    if (!svg) return;
    var C = D.corr, win = lState.win, n = C.length;
    var small = window.innerWidth <= 640;
    var g = small ? { W: 360, H: 220, MG: { l: 34, r: 8, t: 14, b: 30 } } : { W: 680, H: 270, MG: { l: 44, r: 12, t: 16, b: 32 } };
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var lo = -0.4, hi = 1.0;
    var ax = axisTicks(lo, hi, small ? 4 : 5);
    var yLo = Math.min(lo, ax.ticks[0]), yHi = Math.max(hi, ax.ticks[ax.ticks.length - 1]);
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var step = plotW / n, bw = Math.min(small ? 5 : 9, step * 0.36);
    var s = '';
    ax.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>';
    });
    s += '<line class="mr-zero" x1="' + MG.l + '" y1="' + yOf(0).toFixed(1) + '" x2="' + (MG.l + plotW) + '" y2="' + yOf(0).toFixed(1) + '"/>';
    C.forEach(function (r, i) {
      var cx = MG.l + step * (i + 0.5), y0 = yOf(0);
      var vb = r['bank_' + win], vs = r['sb_' + win];
      [['bank', cx - bw - 1, vb, C_BANK], ['sb', cx + 1, vs, C_SB]].forEach(function (x) {
        if (!isNum(x[2])) return;
        var yy = yOf(x[2]);
        s += '<rect x="' + x[1].toFixed(1) + '" y="' + Math.min(y0, yy).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0.5, Math.abs(yy - y0)).toFixed(1) + '" rx="1.5" fill="' + x[3] + '" opacity="' + (r.lag === 0 ? '.95' : '.72') + '"><title>' + r.lag + T('개월 시차: 은행 ', 'か月時差: 銀行 ') + (isNum(vb) ? vb.toFixed(3) : '–') + ', ' + T('저축은행 ', '貯蓄銀行 ') + (isNum(vs) ? vs.toFixed(3) : '–') + '</title></rect>';
      });
      s += '<text class="mr-tick" x="' + cx.toFixed(1) + '" y="' + (g.H - 8) + '" text-anchor="middle">' + (i % 2 === 0 || !small ? i : '') + '</text>';
    });
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = s;
    var lg = document.getElementById('fd-corr-legend');
    if (lg) lg.innerHTML = '<span class="lg"><i style="background:' + C_BANK + '"></i>' + T('은행 12M 정기예금', '銀行 12M 定期預金') + '</span><span class="lg"><i style="background:' + C_SB + '"></i>' + T('저축은행 12M 정기예금', '貯蓄銀行 12M 定期預金') + '</span><span class="lg">' + T('가로축 = 시차(개월)', '横軸＝時差（か月）') + '</span>';
  }
  function renderCorrTable() {
    var tbl = document.getElementById('fd-corr-table');
    if (!tbl) return;
    var C = D.corr;
    var h = '<thead><tr><th>' + T('시차(개월)', '時差（か月）') + '</th><th>1M ' + T('은행', '銀行') + '</th><th>1M ' + T('저축은행', '貯蓄銀行') + '</th><th>3M ' + T('은행', '銀行') + '</th><th>3M ' + T('저축은행', '貯蓄銀行') + '</th><th>6M ' + T('은행', '銀行') + '</th><th>6M ' + T('저축은행', '貯蓄銀行') + '</th></tr></thead><tbody>';
    C.forEach(function (r) {
      var cl = function (v) { return '<span style="color:' + (v >= 0.5 ? '#b42318' : v >= 0.3 ? '#0b6e7c' : '#64748b') + '">' + (isNum(v) ? (v > 0 ? '+' : '') + v.toFixed(2) : '–') + '</span>'; };
      h += '<tr' + (r.lag === 0 ? ' style="background:#eff6ff"' : '') + '><td><b>' + r.lag + '</b></td><td>' + cl(r.bank_1m) + '</td><td>' + cl(r.sb_1m) + '</td><td>' + cl(r.bank_3m) + '</td><td>' + cl(r.sb_3m) + '</td><td>' + cl(r.bank_6m) + '</td><td>' + cl(r.sb_6m) + '</td></tr>';
    });
    tbl.innerHTML = h + '</tbody>';
  }
  function renderCorrNote() {
    var note = document.getElementById('fd-corr-note');
    if (!note) return;
    var w = lState.win, key = w === '1m' ? '1m' : w === '3m' ? '3m' : '6m';
    var C = D.corr, rw = w === '1m' ? 1 : w === '3m' ? 3 : 6;
    var best = C.reduce(function (a, r) { return Math.max(r['bank_' + key], r['sb_' + key]) > Math.max(a['bank_' + key], a['sb_' + key]) ? r : a; }, C[0]);
    var r0 = C[0], r1 = C[1];
    note.textContent = T(
      '※ ' + rw + '개월 누적 변동폭 기준: 시차 0개월의 상관계수는 은행 ' + r0['bank_' + key].toFixed(2) + '·저축은행 ' + r0['sb_' + key].toFixed(2) + ', 시차 1개월은 은행 ' + (isNum(r1['bank_' + key]) ? r1['bank_' + key].toFixed(2) : '–') + '·저축은행 ' + (isNum(r1['sb_' + key]) ? r1['sb_' + key].toFixed(2) : '–') + '입니다. 최댓값은 시차 ' + best.lag + '개월(은행 ' + best['bank_' + key].toFixed(2) + '·저축은행 ' + best['sb_' + key].toFixed(2) + ', n=' + best['n_' + key] + ')입니다. 상관계수는 동행·선행 관계를 보여 줄 뿐 인과관계를 뜻하지 않습니다.',
      '※ ' + rw + 'か月累積変動幅基準: 時差0か月の相関係数は銀行' + r0['bank_' + key].toFixed(2) + '・貯蓄銀行' + r0['sb_' + key].toFixed(2) + '、時差1か月は銀行' + (isNum(r1['bank_' + key]) ? r1['bank_' + key].toFixed(2) : '–') + '・貯蓄銀行' + (isNum(r1['sb_' + key]) ? r1['sb_' + key].toFixed(2) : '–') + 'です。最大値は時差' + best.lag + 'か月（銀行' + best['bank_' + key].toFixed(2) + '・貯蓄銀行' + best['sb_' + key].toFixed(2) + '、n=' + best['n_' + key] + '）です。相関係数は同時・先行関係を示すだけで因果関係を意味しません。');
  }
  function renderPassThrough() {
    var k = document.getElementById('fd-pt-kpis');
    if (!k) return;
    var cy = DATA.lag.cycle, dl = DATA.lag.dl, R = DATA.policy.regimes;
    var h = '';
    h += '<div class="mr-kpi"><div class="l">' + T('표본 누적 전가율 (' + cy.from + '→' + cy.to + ')', '標本累積転嫁率（' + cy.from + '→' + cy.to + '）') + '</div><div class="v">' + cy.bankPct + '% · ' + cy.sbPct + '%</div><div class="s">' + T('은행 · 저축은행 (전가율)' + ' — 기준금리 ' + fSigned(cy.policyBp, 0) + 'bp, 은행 ' + fSigned(cy.bankBp, 0) + 'bp, 저축은행 ' + fSigned(cy.sbBp, 0) + 'bp', '銀行・貯蓄銀行（転嫁率） — 基準金利' + fSigned(cy.policyBp, 0) + 'bp、銀行' + fSigned(cy.bankBp, 0) + 'bp、貯蓄銀行' + fSigned(cy.sbBp, 0) + 'bp') + '</div></div>';
    h += '<div class="mr-kpi"><div class="l">' + T('분산시차 회귀 누적계수 (6개월)', '分散ラグ回帰 累積係数（6か月）') + '</div><div class="v">' + fmt(dl.bank['6'].cum, 3) + ' · ' + fmt(dl.sb['6'].cum, 3) + '</div><div class="s">' + T('은행 · 저축은행 (Σβ) — R² ' + fmt(dl.bank['6'].r2, 2) + ' · ' + fmt(dl.sb['6'].r2, 2) + ', n=' + dl.bank['6'].n, '銀行・貯蓄銀行（Σβ） — R² ' + fmt(dl.bank['6'].r2, 2) + '・' + fmt(dl.sb['6'].r2, 2) + '、n=' + dl.bank['6'].n) + '</div></div>';
    h += '<div class="mr-kpi"><div class="l">' + T('이벤트 전후 3개월 전가율 — 인상기', 'イベント前後3か月転嫁率 — 引上期') + '</div><div class="v">' + Math.round(R.hike.pt3.bank.mean) + '% · ' + Math.round(R.hike.pt3.sb.mean) + '%</div><div class="s">' + T('은행 · 저축은행 — 중앙값 ' + Math.round(R.hike.pt3.bank.median) + '% · ' + Math.round(R.hike.pt3.sb.median) + '% · n=' + R.hike.pt3.n, '銀行・貯蓄銀行 — 中央値 ' + Math.round(R.hike.pt3.bank.median) + '％・' + Math.round(R.hike.pt3.sb.median) + '％・n=' + R.hike.pt3.n) + '</div></div>';
    h += '<div class="mr-kpi"><div class="l">' + T('이벤트 전후 3개월 전가율 — 인하기', 'イベント前後3か月転嫁率 — 引下期') + '</div><div class="v">' + Math.round(R.cut.pt3.bank.mean) + '% · ' + Math.round(R.cut.pt3.sb.mean) + '%</div><div class="s">' + T('은행 · 저축은행 — 중앙값 ' + Math.round(R.cut.pt3.bank.median) + '% · ' + Math.round(R.cut.pt3.sb.median) + '% · n=' + R.cut.pt3.n, '銀行・貯蓄銀行 — 中央値 ' + Math.round(R.cut.pt3.bank.median) + '％・' + Math.round(R.cut.pt3.sb.median) + '％・n=' + R.cut.pt3.n) + '</div></div>';
    k.innerHTML = h;
    var tbl = document.getElementById('fd-pt-table');
    if (tbl) {
      var h2 = '<thead><tr><th>' + T('구분', '区分') + '</th><th>' + T('DL K=3 누적계수', 'DL K=3 累積係数') + '<small>' + T('3개월', '3か月') + '</small></th><th>R²</th><th>' + T('DL K=6 누적계수', 'DL K=6 累積係数') + '<small>' + T('6개월', '6か月') + '</small></th><th>R²</th><th>n</th></tr></thead><tbody>';
      [['bank', '은행 12M 정기예금', '銀行 12M 定期預金'], ['sb', '저축은행 12M 정기예금', '貯蓄銀行 12M 定期預金']].forEach(function (x) {
        var a = dl[x[0]]['3'], b = dl[x[0]]['6'];
        h2 += '<tr><td><b>' + T(x[1], x[2]) + '</b></td><td>' + fmt(a.cum, 3) + '</td><td>' + fmt(a.r2, 2) + '</td><td>' + fmt(b.cum, 3) + '</td><td>' + fmt(b.r2, 2) + '</td><td>' + b.n + '</td></tr>';
      });
      tbl.innerHTML = h2 + '</tbody>';
    }
  }

  /* v107: 일별 스냅샷 — 고정 기준(first) 사용, 관측일 정렬·중복 제거, 동일 대표 상품일 때만 bp 비교 */
  function snapMD(d) {
    var s = String(d || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(5, 7) + '/' + s.slice(8, 10) : s;
  }
  function snapDaysSorted(S) {
    return ((S && Array.isArray(S.days)) ? S.days : []).filter(function (x) { return x && x.date; })
      .slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  }
  function snapObservations(S) {
    var days = snapDaysSorted(S), out = [], seen = {};
    if (S && S.first && S.first.date) {
      out.push(S.first); seen[String(S.first.date)] = true;
      days.forEach(function (x) {
        var k = String(x.date);
        if (k > String(S.first.date) && !seen[k]) { out.push(x); seen[k] = true; }
      });
      return out;
    }
    days.forEach(function (x) { var k = String(x.date); if (!seen[k]) { out.push(x); seen[k] = true; } });
    return out;
  }
  function snapMean(arr) {
    var v = (arr || []).filter(isNum);
    return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null;
  }
  function snapObsAvg(x, key) {
    if (!x) return null;
    if (isNum(x[key])) return x[key];
    if (key === 'avg') return snapMean(x.t);
    if (key === 'avgBase') return snapMean(x.b);
    return null;
  }
  function snapCompare(S) {
    S = S || (DATA && DATA.snapshots);
    if (!S) return null;
    var obs = snapObservations(S);
    var base = obs.length ? obs[0] : null, last = obs.length ? obs[obs.length - 1] : null;
    if (!base || !last || String(base.date) === String(last.date)) return { obs: obs, base: base, last: last, entries: [] };
    var banks = (D && D.dep79 && D.dep79.banks) ? D.dep79.banks : [];
    var byA = {}; banks.forEach(function (b) { if (b && b.a) byA[b.a] = b; });
    var order = (Array.isArray(S.order) && S.order.length) ? S.order : banks.map(function (b) { return b.a; });
    var entries = [];
    for (var i = 0; i < order.length; i++) {
      var code = order[i], bk = byA[code] || banks[i];
      if (!bk) continue;
      var a = base.t ? base.t[i] : null, b2 = last.t ? last.t[i] : null;
      if (!isNum(a) || !isNum(b2)) continue;
      var p1 = base.p ? base.p[i] : null, p2 = last.p ? last.p[i] : null;
      var hasP = (typeof p1 === 'string' && p1 !== '' && typeof p2 === 'string' && p2 !== '');
      var status = hasP ? (p1 === p2 ? 'ok' : 'product_changed') : 'unavailable';
      entries.push({ idx: i, code: code, n: bk.n || code, a: a, b: b2, bp: Math.round((b2 - a) * 100),
        status: status, p1: p1, p2: p2, rolling: (typeof p2 === 'string' && p2.indexOf('회전') >= 0) });
    }
    return { obs: obs, base: base, last: last, entries: entries };
  }

  function renderSnapshot() {
    var host = document.getElementById('fd-snap');
    if (!host) return;
    var S = DATA.snapshots, days = snapDaysSorted(S), obs = snapObservations(S);
    var total = obs.length, min = S.minDaysForLag;
    var active = total >= min;
    var base = obs.length ? obs[0] : null, latest = obs.length ? obs[obs.length - 1] : null;
    var baseAvg = null, baseBase = null, baseN = 0;
    if (base) {
      baseAvg = snapObsAvg(base, 'avg');
      baseBase = snapObsAvg(base, 'avgBase');
      baseN = isNum(base.n) ? base.n : ((base.t || []).filter(isNum).length);
    }
    var bad = document.getElementById('fd-snap-badge');
    if (bad && base && latest) bad.textContent = T('기준 ' + snapMD(base.date) + ' · 최신 ' + snapMD(latest.date), '基準 ' + snapMD(base.date) + ' · 最新 ' + snapMD(latest.date));
    var pct = Math.min(100, total / min * 100);
    var h = '<div class="mr-kpis">'
      + '<div class="mr-kpi"><div class="l">' + T('기준 스냅샷', '基準スナップショット') + '</div><div class="v">' + (base ? base.date : S.firstDate) + '</div><div class="s">' + T('저축은행 ' + baseN + '개사 12개월 정기예금 · 평균 최고 ', '貯蓄銀行 ' + baseN + '社12か月定期預金・平均最高 ') + fmt(baseAvg, 2) + '%</div></div>'
      + '<div class="mr-kpi"><div class="l">' + T('일별 스냅샷 축적', '日別スナップショット蓄積') + '</div><div class="v">' + total + '<small>/ ' + min + T('수집일', '収集日') + '</small></div><div class="s">' + (active ? T('임계치 도달 — 개별 은행 일별 분석이 표시됩니다', '閾値到達 — 個別銀行の日別分析が表示されます') : T('자동 활성화까지 ' + Math.max(0, min - total) + '일', '自動有効化まで' + Math.max(0, min - total) + '日')) + '</div></div>'
      + '<div class="mr-kpi"><div class="l">' + T('데이터 원천', 'データ源泉') + '</div><div class="v" style="font-size:15px">' + T('저축은행중앙회', '貯蓄銀行中央会') + '</div><div class="s">' + T('79개사 12개월 정기예금 최고·기본금리 · 평일 08시·17시 자동 업데이트', '79社12か月定期預金 最高・基本金利・平日8時・17時自動更新') + '</div></div>'
      + '<div class="mr-kpi"><div class="l">' + T('현재 보유한 이력', '現在保有する履歴') + '</div><div class="v" style="font-size:15px">' + T('월별 13개 시점', '月別13時点') + '</div><div class="s">' + T('2025-12~' + (latest ? latest.date : '') + ' (위 타임라인) · 일별 스냅샷 ' + days.length + '일분 추가(기준 포함 ' + total + '일)', '2025-12〜' + (latest ? latest.date : '') + '（上のタイムライン）・日別スナップショット' + days.length + '日分を追加（基準含め' + total + '日）') + '</div></div>'
      + '</div>'
      + '<div class="mr-pct" aria-hidden="true"><i style="left:' + Math.max(0, Math.min(100, pct)).toFixed(1) + '%"></i></div>'
      + '<p class="mr-note">' + T(
        '※ 기준 스냅샷(' + (base ? base.date : S.firstDate) + ')에 이어 일별 스냅샷이 쌓이고 있습니다(기준 포함 현재 ' + total + '일분). 평일 08시·17시 대시보드 자동 업데이트가 수집일마다 79개사 스냅샷 1건을 funding-data.json에 추가·갱신하고, 수집일 ' + min + '일 이상 쌓이면 이 영역에 ① 79개사 일별 평균 최고·기본금리 추이 ② 축적 기간 중 개별 은행 금리 변동(상승·하락 상위)이 자동으로 표시됩니다. 그 전까지는 과거 일별 상품금리를 추정하지 않습니다.',
        '※ 基準スナップショット（' + (base ? base.date : S.firstDate) + '）に続き日別スナップショットが蓄積されています（基準含め現在' + total + '日分）。平日8時・17時のダッシュボード自動更新が収集日ごとに79社スナップショット1件をfunding-data.jsonへ追加・更新し、収集日' + min + '日以上蓄積されるとこの領域に ①79社の日別平均最高・基本金利推移 ②蓄積期間中の個別銀行金利変動（上昇・下落上位） が自動表示されます。それまでは過去の日別商品金利を推計しません。') + '</p>';
    if (active) {
      var md1 = base ? snapMD(base.date) : '', md2 = latest ? snapMD(latest.date) : '';
      h += '<div class="mr-chart-wrap"><svg id="fd-snap-chart" class="mr-svg" role="img" aria-label="' + escAttr(T('79개사 일별 평균 최고금리 추이', '79社日別平均最高金利推移')) + '"></svg></div>'
        + '<div class="mr-subhead mt14"><h4>' + T('축적 기간 중 개별 은행 금리 변동', '蓄積期間中の個別銀行金利変動') + '</h4><span class="u">' + T('기준 ' + md1 + ' → 최신 ' + md2 + ', 동일 상품 상승·하락 상위', '基準 ' + md1 + ' → 最新 ' + md2 + '、同一商品の上昇・下落上位') + '</span></div>'
        + '<div id="fd-snap-movers" class="mr-event-list"></div>';
    } else {
      h += '<div class="mr-alert-box"><div class="tt">' + T('활성화 대기 중', '有効化待機中') + '</div><ul>'
        + '<li>' + T('필요한 것: 일별 스냅샷 ' + min + '일 (기준 스냅샷 포함 현재 ' + total + '일)', '必要なもの: 日別スナップショット' + min + '日（基準スナップショット含め現在' + total + '日）') + '</li>'
        + '<li>' + T('축적되면 자동으로 표시: 79개사 일별 평균 최고·기본금리 추이, 축적 기간 중 개별 은행 금리 변동(상승·하락 상위)', '蓄積されると自動表示: 79社の日別平均最高・基本金利推移、蓄積期間中の個別銀行金利変動（上昇・下落上位）') + '</li>'
        + '</ul></div>';
    }
    host.innerHTML = h;
    if (active) { drawSnapChart(); renderSnapMovers(); }
  }
  function renderSnapMovers() {
    var host = document.getElementById('fd-snap-movers');
    if (!host) return;
    var C = snapCompare(DATA.snapshots);
    if (!C || !C.entries.length) { host.innerHTML = ''; return; }
    var changed = C.entries.filter(function (x) { return x.bp !== 0; });
    var ranked = changed.filter(function (x) { return x.status === 'ok'; });
    ranked.sort(function (x, y) { return Math.abs(y.bp) - Math.abs(x.bp) || String(x.n).localeCompare(String(y.n), 'ko'); });
    var top = ranked.slice(0, 12);
    var excl = changed.filter(function (x) { return x.status !== 'ok'; });
    excl.sort(function (x, y) { return Math.abs(y.bp) - Math.abs(x.bp); });
    var h = '';
    if (!top.length) h += '<div class="mr-event-row">' + T('기준 스냅샷 이후 변동이 없습니다.', '基準スナップショット以降の変動はありません。') + '</div>';
    h += top.map(function (x) {
      return '<div class="mr-event-row"><span class="mr-ev-tag">' + esc(C.last.date) + ' ' + (x.bp > 0 ? '▲ +' : '▼ −') + Math.abs(x.bp) + 'bp</span><span class="mybank-label" data-mybank-name="' + escAttr(x.n) + '">' + esc(x.n) + '</span> ' + fmt(x.a, 2) + '% → ' + fmt(x.b, 2) + '%</div>';
    }).join('');
    if (excl.length) {
      var nPC = excl.filter(function (x) { return x.status === 'product_changed'; }).length;
      var nNA = excl.length - nPC;
      var bits = [];
      if (nPC) bits.push(T('대표 상품 변경 ', '代表商品変更 ') + nPC);
      if (nNA) bits.push(T('비교 불가 ', '比較不可 ') + nNA);
      h += '<details class="fd-snap-excl" style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:#64748b;padding:4px 0">'
        + T('비교 제외 ' + excl.length + '개사 · ' + bits.join(' · '), '比較除外' + excl.length + '社・' + bits.join('・')) + '</summary>'
        + excl.map(function (x) {
          var rs = x.status === 'product_changed' ? T('대표 상품 변경', '代表商品変更') : T('비교 불가', '比較不可');
          return '<div class="mr-event-row"><span class="mr-ev-tag">' + rs + '</span><span class="mybank-label" data-mybank-name="' + escAttr(x.n) + '">' + esc(x.n) + '</span> ' + fmt(x.a, 2) + '% → ' + fmt(x.b, 2) + '%</div>';
        }).join('') + '</details>';
    }
    host.innerHTML = h;
    applyMyBank(host);
  }
  function dName(n) { return n; }
  function drawSnapChart() {
    var svg = document.getElementById('fd-snap-chart');
    if (!svg) return;
    var S = DATA.snapshots, obs = snapObservations(S), pts = [];
    obs.forEach(function (x) {
      var avg = snapObsAvg(x, 'avg');
      if (!isNum(avg)) return;
      var base = snapObsAvg(x, 'avgBase');
      pts.push({ d: x.date, avg: avg, avgBase: isNum(base) ? base : null });
    });
    if (pts.length < 2) return;
    var W = 680, H = 240, MG = { l: 44, r: 12, t: 14, b: 28 }, plotW = W - MG.l - MG.r, plotH = H - MG.t - MG.b;
    var vals = pts.map(function (p) { return p.avg; }).concat(pts.map(function (p) { return p.avgBase; }).filter(isNum));
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = Math.max(0.03, (hi - lo) * 0.2);
    var ax = axisTicks(lo - pad, hi + pad, 5), yLo = ax.ticks[0], yHi = ax.ticks[ax.ticks.length - 1];
    function xOf(i) { return MG.l + plotW * i / (pts.length - 1); }
    function yOf(v) { return MG.t + plotH * (yHi - v) / Math.max(1e-9, yHi - yLo); }
    var s = '';
    ax.ticks.forEach(function (v) { var yy = yOf(v).toFixed(1); s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/><text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ax.step) + '</text>'; });
    var d = ''; pts.forEach(function (p, i) { d += (i ? 'L' : 'M') + xOf(i).toFixed(1) + ',' + yOf(p.avg).toFixed(1); });
    s += '<path d="' + d + '" fill="none" stroke="' + C_BANK + '" stroke-width="2.2"/>';
    var db = '', anyB = false;
    pts.forEach(function (p, i) { if (!isNum(p.avgBase)) return; anyB = true; db += (db ? 'L' : 'M') + xOf(i).toFixed(1) + ',' + yOf(p.avgBase).toFixed(1); });
    if (anyB) s += '<path d="' + db + '" fill="none" stroke="' + C_BASE + '" stroke-width="1.8" stroke-dasharray="5 3"/>';
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.innerHTML = s;
  }

  /* =====================================================================
     SECTION 8 — 수신 경쟁 포지셔닝 맵
     ===================================================================== */
  var pState = { x: 'rate12base', y: 'depQoQ', size: 'deposits', color: 'group', ref: 'mean', period: null, path: false, focus: '' };
  /* 지표 정의 — exists: 현재 공시 데이터에 존재하는 항목만. hist: 분기 시계열 보유 여부(이동경로 가능) */
  var POS_IND = {
    rate12max: { label: '12M 최고 우대금리', ja: '12M最高優遇金利', unit: '%', dec: 2, hist: true },
    rate12base: { label: '12M 기본금리', ja: '12M基本金利', unit: '%', dec: 2, hist: true },
    discRate: { label: '공시 평균 수신금리', ja: '開示平均受信金利', unit: '%', dec: 2, hist: false },
    depQoQ: { label: '전분기 대비 예수금 증가율', ja: '前四半期比 預貯金増加率', unit: '%', dec: 1, hist: true },
    depYoY: { label: '전년동기 대비 예수금 증가율', ja: '前年同期比 預貯金増加率', unit: '%', dec: 1, hist: true },
    assetQoQ: { label: '전분기 대비 총자산 증가율', ja: '前四半期比 総資産増加率', unit: '%', dec: 1, hist: true },
    loanQoQ: { label: '전분기 대비 총여신 증가율', ja: '前四半期比 総与信増加率', unit: '%', dec: 1, hist: true },
    demandShare: { label: '요구불예금 비중', ja: '要求払預金比率', unit: '%', dec: 1, hist: false },
    timeShare: { label: '거치식예금 비중', ja: '据置式預金比率', unit: '%', dec: 1, hist: false },
    savingsShare: { label: '적립식예금 비중', ja: '積立式預金比率', unit: '%', dec: 1, hist: false },
    indShare: { label: '개인 예금 비중', ja: '個人預金比率', unit: '%', dec: 1, hist: false },
    corpShare: { label: '법인 예금 비중', ja: '法人預金比率', unit: '%', dec: 1, hist: false },
    liq: { label: '유동성비율', ja: '流動性比率', unit: '%', dec: 1, hist: true },
    delinq: { label: '연체율', ja: '延滞率', unit: '%', dec: 2, hist: true },
    npl: { label: '고정이하여신비율', ja: '固定以下与信比率', unit: '%', dec: 2, hist: true },
    bis: { label: 'BIS비율', ja: 'BIS比率', unit: '%', dec: 2, hist: true },
    assets: { label: '총자산', ja: '総資産', unit: '억원', dec: 0, hist: true },
    loans: { label: '총여신', ja: '総与信', unit: '억원', dec: 0, hist: true },
    deposits: { label: '총수신(예수금)', ja: '総受信（預貯金）', unit: '억원', dec: 0, hist: true },
    avgBal: { label: '예수금 평균잔액', ja: '預貯金平均残高', unit: '억원', dec: 0, hist: false },
    intAmt: { label: '예수금 이자금액', ja: '預貯金利息金額', unit: '억원', dec: 0, hist: false }
  };
  function posUnit(id) { var u = POS_IND[id].unit; return u === '억원' ? T('억원', '億ウォン') : u; }
  var POS_X = ['rate12base', 'rate12max', 'discRate', 'depQoQ', 'depYoY', 'assetQoQ', 'loanQoQ', 'demandShare', 'timeShare', 'savingsShare', 'indShare', 'corpShare', 'liq', 'delinq', 'npl', 'bis', 'assets', 'loans', 'deposits', 'avgBal'];
  var POS_Y = POS_X.slice();
  var POS_SIZE = ['deposits', 'assets', 'loans', 'avgBal', 'intAmt'];

  /* v102: 시점 매핑 — TS.periods(YYYY-MM, 9개 분기)와 posHistory.dates(YYYY-MM-DD, 금리 관측일)를
     문자열로 각각 찾아 연결합니다(하드코딩 인덱스 금지).
     · 과거: posHistory 관측일의 연-월이 TS.periods에 있는 분기만 (예: 2026-03 → ts 6, 2026-06 → ts 7, 2026-09 → ts 8)
     · 현재: TS의 공시 기준 분기(meta.disclosureAsOf) + posHistory 마지막 관측일(meta.productAsOf / dates[last]) */
  function buildPosPeriods() {
    var tsP = (typeof TS !== 'undefined' && TS && Array.isArray(TS.periods)) ? TS.periods : [];
    var dates = (DATA && DATA.posHistory && Array.isArray(DATA.posHistory.dates)) ? DATA.posHistory.dates : [];
    var meta = (DATA && DATA.meta) || {};
    var out = [];
    dates.forEach(function (dt, i) {
      var ym = String(dt).slice(0, 7);
      var ti = tsP.indexOf(ym);
      if (ti >= 0) out.push({ label: ym.replace('-', '.'), ja: ym.replace('-', '.'), ts: ti, rate: i, date: dt, rateDate: dt, tsLabel: ym.replace('-', '.'), current: false });
    });
    var lastRate = dates.length ? dates.length - 1 : -1;
    var discYm = String(meta.disclosureAsOf || '').slice(0, 7);
    var curTs = discYm ? tsP.indexOf(discYm) : -1;
    if (curTs < 0 && tsP.length) curTs = tsP.length - 1;
    var rateDate = lastRate >= 0 ? dates[lastRate] : '';
    out.push({
      label: '현재', ja: '現在', ts: curTs >= 0 ? curTs : null, rate: lastRate >= 0 ? lastRate : null,
      date: String(meta.disclosureAsOf || rateDate), rateDate: String(D.curObsDate || meta.productAsOf || rateDate),
      tsLabel: curTs >= 0 ? tsP[curTs].replace('-', '.') : '', current: true
    });
    return out;
  }
  function posPeriods() { return (D && Array.isArray(D.periods)) ? D.periods : []; }
  function posCurPeriod() { return Math.max(0, posPeriods().length - 1); }
  function posCohort() { return (D && Array.isArray(D.cohort)) ? D.cohort : []; }
  function posPct(v, d) { return isNum(v) ? Number(v).toFixed(d == null ? 2 : d) + '%' : '–'; }

  function posValue(short, indId, periodIdx) {
    var b = D.bankByShort[short];
    if (!b) return null;
    var per = posPeriods()[periodIdx];
    if (!per) return null;
    var f = b.fund, tsb = D.tsByShort[short];
    var h = D.histByShort[short];
    var q = per.ts, cur = !!per.current, ri = per.rate;
    var tsAt = function (arr) { return (tsb && q != null && Array.isArray(arr) && isNum(arr[q])) ? arr[q] : null; };
    var sh = function (a, tt) { return (cur && f && isNum(a) && isNum(tt) && tt) ? a / tt * 100 : null; };
    var qoq = function (arr) {
      if (!tsb || q == null || q < 1) return null;
      var a = arr[q], p0 = arr[q - 1];
      return (isNum(a) && isNum(p0) && p0 !== 0) ? (a - p0) / p0 * 100 : null;
    };
    switch (indId) {
      case 'rate12max': { var cm = D.curRateByShort && D.curRateByShort[short]; return (cur && cm && isNum(cm.td)) ? cm.td : ((h && ri != null && isNum(h.td[ri])) ? h.td[ri] : (cur && f ? f.td : null)); }
      case 'rate12base': { var cb = D.curRateByShort && D.curRateByShort[short]; return (cur && cb && isNum(cb.tdBase)) ? cb.tdBase : ((h && ri != null && isNum(h.tdBase[ri])) ? h.tdBase[ri] : (cur && f ? f.tdBase : null)); }
      case 'discRate': return (cur && f) ? f.rate : null;
      case 'depQoQ': return qoq(tsb ? tsb.deposits : []);
      case 'depYoY': return (tsb && q != null && q >= 4 && isNum(tsb.deposits[q]) && isNum(tsb.deposits[q - 4]) && tsb.deposits[q - 4] !== 0) ? (tsb.deposits[q] - tsb.deposits[q - 4]) / tsb.deposits[q - 4] * 100 : null;
      case 'assetQoQ': return qoq(tsb ? tsb.assets : []);
      case 'loanQoQ': return qoq(tsb ? tsb.loans : []);
      case 'demandShare': return cur && f ? sh(f.dep.d, f.dep.tot) : null;
      case 'timeShare': return cur && f ? sh(f.dep.t, f.dep.tot) : null;
      case 'savingsShare': return cur && f ? sh(f.dep.s, f.dep.tot) : null;
      case 'indShare': return cur && f ? sh(f.own.ind, f.dep.tot) : null;
      case 'corpShare': return cur && f ? sh(f.own.corp, f.dep.tot) : null;
      case 'liq': { var lq = tsAt(tsb && tsb.liquidityRatio); return lq != null ? lq : (cur && isNum(b.liq) ? b.liq : null); }
      case 'delinq': { var dq = tsAt(tsb && tsb.delinqRate); return dq != null ? dq : (cur && isNum(b.delinq) ? b.delinq : null); }
      case 'npl': { var nq = tsAt(tsb && tsb.nplRate); return nq != null ? nq : (cur && isNum(b.npl) ? b.npl : null); }
      case 'bis': { var bq = tsAt(tsb && tsb.bis); return bq != null ? bq : (cur && isNum(b.bis) ? b.bis : null); }
      case 'assets': { var aq = tsAt(tsb && tsb.assets); return aq != null ? aq : (cur && isNum(b.assets) ? b.assets : null); }
      case 'loans': { var lv = tsAt(tsb && tsb.loans); return lv != null ? lv : (cur && isNum(b.loans) ? b.loans : null); }
      case 'deposits': { var dv = tsAt(tsb && tsb.deposits); return dv != null ? dv : (cur && isNum(b.deposits) ? b.deposits : null); }
      case 'avgBal': return (cur && f) ? f.avgBal : null;
      case 'intAmt': return (cur && f) ? f.intAmt : null;
    }
    return null;
  }

  function famCat(family) {
    if (!family) return '기타';
    if (family.indexOf('금융지주') >= 0) return '금융지주';
    if (family.indexOf('보험') >= 0) return '보험';
    if (family.indexOf('증권') >= 0) return '증권';
    return '기타';
  }
  function posColor(b) {
    if (pState.color === 'family') return C_FAM[famCat(b.family)];
    return b.group === '대형' ? C_BANK : C_SB;
  }
  function posFmt(v, indId) {
    var ind = POS_IND[indId];
    if (!isNum(v)) return '–';
    return (ind.dec === 0 ? Math.round(v).toLocaleString('ko-KR') : Number(v).toFixed(ind.dec)) + posUnit(indId);
  }
  function posColorLabel(b) {
    if (pState.color === 'family') return famCat(b.family) + ' 계열';
    return b.group + ' (' + (b.group === '대형' ? '자산 5조원 이상' : '자산 1~5조원') + ')';
  }

  function posRows(periodIdx) {
    var list = [];
    posCohort().forEach(function (b) {
      if (!b.fund) return;
      var xv = posValue(b.short, pState.x, periodIdx), yv = posValue(b.short, pState.y, periodIdx), sv = posValue(b.short, pState.size, periodIdx);
      list.push({ b: b, short: b.short, x: xv, y: yv, size: sv });
    });
    return list;
  }
  function posAllHist() {
    return !!(POS_IND[pState.x].hist && POS_IND[pState.y].hist && POS_IND[pState.size].hist);
  }
  function posPeriodAllowed() { return posAllHist(); }

  function buildPosPanel() {
    var root = document.getElementById('fd-pos');
    if (!root) return;
    var FD = fdD();
    var opts = function (list) { return list.map(function (id) { return '<option value="' + id + '">' + esc(T(POS_IND[id].label, POS_IND[id].ja)) + '</option>'; }).join(''); };
    root.innerHTML =
      '<h2 class="sec">' + T('수신 경쟁 포지셔닝', '受信競争ポジショニング') + ' <span class="tag">' + T('14개사 · 공시 ' + FD.discDot + ' × 금리 ' + FD.cur, '14社・開示 ' + FD.discDot + ' × 金利 ' + FD.cur) + '</span></h2>'
      + '<p class="sec-desc">' + T('14개 비교대상 저축은행을 ‘금리(수신 유치 조건)’와 ‘전분기 대비 예수금 증가율(수신 성장)’의 두 축에 올려 경쟁 위치를 봅니다. 버블 크기는 예수금 규모, 색은 자산규모 또는 금융그룹 계열이고, 버블을 누르면 기존 은행 상세 모달이 열립니다. 사분면은 기준선(14개사 평균 또는 중앙값)으로 나눈 표시일 뿐 우열을 뜻하지 않습니다.',
        '14の比較対象貯蓄銀行を「金利（受信誘致条件）」と「前四半期比預貯金増加率（受信成長）」の2軸に置いて競争位置を見ます。バブルの大きさは預貯金規模、色は資産規模または金融グループ系列で、バブルを押すと既存の銀行詳細モーダルが開きます。象限は基準線（14社平均または中央値）で分けた表示にすぎず優劣を意味しません。') + '</p>'
      + '<div class="card">'
      + '  <div class="fd-pos-ctl" id="fd-pos-ctl"><div class="fpc-grid">'
      + '    <label class="fpc-field fpc-col2"><span class="fpc-lb">' + T('X축 지표', 'X軸指標') + '</span><select id="fd-pos-x" class="fd-sel" aria-label="' + escAttr(T('X축 지표', 'X軸指標')) + '">' + opts(POS_X) + '</select></label>'
      + '    <label class="fpc-field fpc-col2"><span class="fpc-lb">' + T('Y축 지표', 'Y軸指標') + '</span><select id="fd-pos-y" class="fd-sel" aria-label="' + escAttr(T('Y축 지표', 'Y軸指標')) + '">' + opts(POS_Y) + '</select></label>'
      + '    <label class="fpc-field"><span class="fpc-lb">' + T('버블 크기', 'バブルサイズ') + '</span><select id="fd-pos-size" class="fd-sel" aria-label="' + escAttr(T('버블 크기 지표', 'バブルサイズ指標')) + '">' + opts(POS_SIZE) + '</select></label>'
      + '    <div class="fpc-field"><span class="fpc-lb">' + T('색 기준', '色基準') + '</span><div class="mr-seg fpc-seg" id="fd-pos-color" role="group" aria-label="' + escAttr(T('색상 기준', '色基準')) + '"><button type="button" data-c="group" aria-pressed="true">' + T('자산규모', '資産規模') + '</button><button type="button" data-c="family" aria-pressed="false">' + T('금융그룹', '金融グループ') + '</button></div></div>'
      + '    <div class="fpc-field"><span class="fpc-lb">' + T('기준선', '基準線') + '</span><div class="mr-seg fpc-seg" id="fd-pos-ref" role="group" aria-label="' + escAttr(T('기준선', '基準線')) + '"><button type="button" data-r="mean" aria-pressed="true">' + T('평균', '平均') + '</button><button type="button" data-r="median" aria-pressed="false">' + T('중앙값', '中央値') + '</button></div></div>'
      + '    <label class="fpc-field"><span class="fpc-lb">' + T('관심 은행', '注目銀行') + '</span><select id="fd-pos-focus" class="fd-sel" aria-label="' + escAttr(T('관심 저축은행', '注目貯蓄銀行')) + '"><option value="">' + T('선택 없음', '選択なし') + '</option>' + posCohort().map(function (b) { return '<option value="' + escAttr(b.name) + '">' + esc(b.short) + '</option>'; }).join('') + '</select></label>'
      + '    <div class="fpc-field fpc-col2"><span class="fpc-lb">' + T('시점', '時点') + '</span><div class="mr-seg fpc-seg" id="fd-pos-period" role="group" aria-label="' + escAttr(T('시점', '時点')) + '">' + posPeriods().map(function (p, i) { return '<button type="button" data-p="' + i + '" aria-pressed="' + (i === pState.period ? 'true' : 'false') + '">' + esc(T(p.label, p.ja)) + '</button>'; }).join('') + '</div></div>'
      + '    <button type="button" id="fd-pos-path" class="fpc-switch" aria-pressed="false"><span>' + T('과거 분기 이동 경로 보기', '過去四半期の移動経路を見る') + '</span><i class="fpc-sw" aria-hidden="true"></i></button>'
      + '  </div></div>'
      + '  <div class="chart-head"><div><h3>' + T('수신 경쟁 포지셔닝 맵', '受信競争ポジショニングマップ') + '</h3><span class="fd-badge" id="fd-pos-range"></span></div></div>'
      + '  <div class="mr-chart-wrap" id="fd-pos-wrap"><svg id="fd-pos-svg" class="mr-svg" role="img" aria-label="' + escAttr(T('수신 경쟁 포지셔닝 맵', '受信競争ポジショニングマップ')) + '"></svg><div class="mr-tip fd-pos-tip" id="fd-pos-tip" hidden></div></div>'
      + '  <div class="mr-legend" id="fd-pos-legend"></div>'
      + '  <p class="mr-note" id="fd-pos-note"></p>'
      + '  <p class="mr-note"><b>' + T('※ 이 맵의 사분면 위치만으로 유동성 위험이나 건전성을 단정하지 않습니다.', '※ このマップの象限位置だけで流動性リスクや健全性を断定しません。') + '</b> ' + T('X축 상품금리는 ' + FD.cur + ' 공시, Y축·버블은 ' + FD.disc + ' 3분기 공시 기준으로 기준일이 다릅니다. 과거 분기 이동 경로는 공시 분기 시계열과 월말 금리 스냅샷이 있는 지표에서만 표시됩니다.',
        'X軸の商品金利は' + FD.cur + '公示、Y軸・バブルは' + FD.disc + '第3四半期公示基準で基準日が異なります。過去四半期の移動経路は公示四半期系列と月末金利スナップショットがある指標でのみ表示されます。') + '</p>'
      + '  <div class="mr-table-wrap mt10"><table class="mr-table" id="fd-pos-table"></table></div>'
      + '  <p class="mr-note">' + T('※ 지표 선택 목록에는 이 대시보드가 수집한 2026년 3분기 공시·금리 데이터에 실제로 있는 항목만 넣었습니다. NIM(순이자마진)과 이자비용 증가율은 공시 데이터에 없어 제외했습니다(임의 추정하지 않음). KB저축은행의 개인·법인 구분은 공시표대로 개인사업자를 포함합니다.',
        '※ 指標選択リストにはこのダッシュボードが収集した2026年第3四半期公示・金利データに実際にある項目のみ載せました。NIM（純利息マージン）と利息費用増加率は公示データにないため除外しました（任意推計しない）。KB貯蓄銀行の個人・法人区分は公示表どおり個人事業主を含みます。') + '</p>'
      + '</div>';
    root.querySelector('#fd-pos-x').value = pState.x;
    root.querySelector('#fd-pos-y').value = pState.y;
    root.querySelector('#fd-pos-size').value = pState.size;
    /* v102: 관심 은행은 14개사 cohort 안에서만 — 예전에 고른 79개사 밖 은행은 비우기 */
    var inCohort = function (n) { return !!n && posCohort().some(function (b) { return b.name === n; }); };
    if (!inCohort(pState.focus)) pState.focus = '';
    try { var fv = localStorage.getItem('sb_fd_pos_focus'); if (fv && !pState.focus && inCohort(fv)) pState.focus = fv; } catch (e) {}
    root.querySelector('#fd-pos-focus').value = pState.focus;
    var rebind = function () { root.querySelectorAll('#fd-pos-x,#fd-pos-y,#fd-pos-size').forEach(function (s) { s.addEventListener('change', function () { pState.x = root.querySelector('#fd-pos-x').value; pState.y = root.querySelector('#fd-pos-y').value; pState.size = root.querySelector('#fd-pos-size').value; onPosIndicatorChange(root); }); }); };
    rebind();
    root.querySelectorAll('#fd-pos-color button').forEach(function (b) { b.addEventListener('click', function () { pState.color = b.getAttribute('data-c'); root.querySelectorAll('#fd-pos-color button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); drawPos(); }); });
    root.querySelectorAll('#fd-pos-ref button').forEach(function (b) { b.addEventListener('click', function () { pState.ref = b.getAttribute('data-r'); root.querySelectorAll('#fd-pos-ref button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); drawPos(); }); });
    root.querySelectorAll('#fd-pos-period button').forEach(function (b) { b.addEventListener('click', function () { if (b.disabled) return; pState.period = +b.getAttribute('data-p'); root.querySelectorAll('#fd-pos-period button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); drawPos(); }); });
    root.querySelector('#fd-pos-focus').addEventListener('change', function () { pState.focus = this.value; try { localStorage.setItem('sb_fd_pos_focus', pState.focus); } catch (e) {} drawPos(); });
    root.querySelector('#fd-pos-path').addEventListener('click', function () {
      if (!posAllHist()) return;
      pState.path = !pState.path;
      this.setAttribute('aria-pressed', pState.path ? 'true' : 'false');
      if (pState.path && pState.period !== posCurPeriod()) {
        pState.period = posCurPeriod();
        root.querySelectorAll('#fd-pos-period button').forEach(function (x) { x.setAttribute('aria-pressed', x.getAttribute('data-p') === String(posCurPeriod()) ? 'true' : 'false'); });
      }
      drawPos();
    });
    bindPosPointer(root);
    applyMyBank(root);
    builtLang.pos = langKey();
  }
  function onPosIndicatorChange(root) {
    var hist = posAllHist();
    root.querySelectorAll('#fd-pos-period button').forEach(function (x) { x.disabled = !hist; x.style.opacity = hist ? '' : '.45'; });
    var pb0 = root.querySelector('#fd-pos-path');
    if (pb0) pb0.disabled = !hist;
    if (!hist) { pState.period = posCurPeriod(); root.querySelectorAll('#fd-pos-period button').forEach(function (x) { x.setAttribute('aria-pressed', x.getAttribute('data-p') === String(posCurPeriod()) ? 'true' : 'false'); }); if (pState.path) { pState.path = false; if (pb0) pb0.setAttribute('aria-pressed', 'false'); } }
    drawPos();
  }

  var posGeo = null;
  function drawPos() {
    var svg = document.getElementById('fd-pos-svg');
    if (!svg) return;
    hideTipEl('fd-pos-tip');
    var small = window.innerWidth <= 640;
    var g = small ? { W: 360, H: 330, MG: { l: 38, r: 10, t: 14, b: 34 } } : { W: 680, H: 440, MG: { l: 52, r: 16, t: 18, b: 40 } };
    var MG = g.MG, plotW = g.W - MG.l - MG.r, plotH = g.H - MG.t - MG.b;
    var all = posRows(pState.period);
    var pts = all.filter(function (p) { return isNum(p.x) && isNum(p.y); });
    var note = document.getElementById('fd-pos-note');
    var root = document.getElementById('fd-pos');
    var perSel = posPeriods()[pState.period] || {};
    var curPer = !!perSel.current;
    /* v102: 시점·대상 범위 배지 (차트 제목 옆 고정) */
    var rangeEl = document.getElementById('fd-pos-range');
    var rangeTxt = T(
      (curPer ? '현재 · ' : '') + perSel.tsLabel + ' 공시 · 14개사 기준 · 유효 ' + pts.length + '/' + all.length + '개사',
      (curPer ? '現在 · ' : '') + perSel.tsLabel + ' 公示 · 14社基準 · 有効 ' + pts.length + '/' + all.length + '社');
    if (rangeEl) {
      rangeEl.textContent = rangeTxt;
      rangeEl.title = T('금리 ' + (perSel.rateDate || '') + ' · 공시 ' + (perSel.date || '') + ' · 14개사(공시 평균 수신금리 비교 대상) 중 유효 ' + pts.length + '개사',
        '金利 ' + (perSel.rateDate || '') + ' · 公示 ' + (perSel.date || '') + ' · 14社（開示平均受信金利の比較対象）のうち有効 ' + pts.length + '社');
    }
    var clearPosTable = function () {
      var t = document.getElementById('fd-pos-table');
      if (!t) return;
      t.innerHTML = '<tbody><tr><td colspan="10" style="text-align:center;padding:18px 8px;color:#64748b;font-weight:700">' + esc(T('해당 시점 데이터 없음', '該当時点のデータなし')) + '</td></tr></tbody>';
    };
    if (!pts.length) {
      posGeo = null;
      svg.innerHTML = '<text x="' + (g.W / 2) + '" y="' + (g.H / 2) + '" text-anchor="middle" class="mr-tick">' + esc(T('해당 시점 데이터 없음', '該当時点のデータなし')) + '</text>';
      var lg0 = document.getElementById('fd-pos-legend');
      if (lg0) lg0.innerHTML = '';
      if (note) note.textContent = T('※ 해당 시점 데이터 없음 — 선택한 시점·지표에 공시·금리 값이 없어 표·차트를 비웠습니다.', '※ 該当時点のデータなし — 選択した時点・指標に公示・金利の値がないため、表・チャートを空にしました。');
      clearPosTable();
      return;
    }
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var perCount = posPeriods().length;
    if (pState.path && posAllHist()) {
      for (var pi = 0; pi < perCount; pi++) {
        posCohort().forEach(function (b) {
          var hx = posValue(b.short, pState.x, pi), hy = posValue(b.short, pState.y, pi);
          if (isNum(hx)) xs.push(hx);
          if (isNum(hy)) ys.push(hy);
        });
      }
    }
    var xlo = Math.min.apply(null, xs), xhi = Math.max.apply(null, xs), ylo = Math.min.apply(null, ys), yhi = Math.max.apply(null, ys);
    var xpad = Math.max(Math.abs(xhi - xlo) * 0.14, (Math.abs(xhi) < 1 && Math.abs(xlo) < 1 ? 0.05 : 0.3));
    var ypad = Math.max(Math.abs(yhi - ylo) * 0.16, 0.3);
    var xa = axisTicks(xlo - xpad, xhi + xpad, small ? 4 : 5), ya = axisTicks(ylo - ypad, yhi + ypad, small ? 4 : 5);
    var X0 = xa.ticks[0], X1 = xa.ticks[xa.ticks.length - 1], Y0 = ya.ticks[0], Y1 = ya.ticks[ya.ticks.length - 1];
    function xOf(v) { return MG.l + plotW * (v - X0) / Math.max(1e-9, X1 - X0); }
    function yOf(v) { return MG.t + plotH * (Y1 - v) / Math.max(1e-9, Y1 - Y0); }
    var avg = function (a) { return a.reduce(function (s, v) { return s + v; }, 0) / a.length; };
    var med = function (a) { var s = a.slice().sort(function (p, q) { return p - q; }); var m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    /* v102: 기준선은 경로 확장 범위가 아니라 '선택한 시점의 유효 14개사 값'(pts)으로만 계산 */
    var qx = pts.map(function (p) { return p.x; }), qy = pts.map(function (p) { return p.y; });
    var refX = pState.ref === 'mean' ? avg(qx) : med(qx), refY = pState.ref === 'mean' ? avg(qy) : med(qy);
    var s = '';
    xa.ticks.forEach(function (v) {
      var xx = xOf(v).toFixed(1);
      s += '<line class="mr-grid-v" x1="' + xx + '" y1="' + MG.t + '" x2="' + xx + '" y2="' + (MG.t + plotH) + '"/>';
      s += '<text class="mr-tick" x="' + xx + '" y="' + (g.H - 20) + '" text-anchor="middle">' + fmtTick(v, xa.step) + '</text>';
    });
    ya.ticks.forEach(function (v) {
      var yy = yOf(v).toFixed(1);
      s += '<line class="mr-grid" x1="' + MG.l + '" y1="' + yy + '" x2="' + (MG.l + plotW) + '" y2="' + yy + '"/>';
      s += '<text class="mr-tick" x="' + (MG.l - 5) + '" y="' + (Number(yy) + 3.5) + '" text-anchor="end">' + fmtTick(v, ya.step) + '</text>';
    });
    /* axis labels */
    var xu = posUnit(pState.x), yu = posUnit(pState.y);
    s += '<text class="mr-tick" x="' + (MG.l + plotW) + '" y="' + (g.H - 5) + '" text-anchor="end" style="font-size:10.5px">' + esc(T(POS_IND[pState.x].label, POS_IND[pState.x].ja)) + ' (' + xu + ')</text>';
    s += '<text class="mr-tick" x="' + (MG.l - 30) + '" y="' + (MG.t - 4) + '" text-anchor="start" style="font-size:10.5px">' + esc(T(POS_IND[pState.y].label, POS_IND[pState.y].ja)) + ' (' + yu + ')</text>';
    /* reference lines */
    var rx = xOf(refX).toFixed(1), ry = yOf(refY).toFixed(1);
    s += '<line x1="' + rx + '" y1="' + MG.t + '" x2="' + rx + '" y2="' + (MG.t + plotH) + '" stroke="#0b1528" stroke-width="1.3" stroke-dasharray="5 4" opacity=".55"/>';
    s += '<line x1="' + MG.l + '" y1="' + ry + '" x2="' + (MG.l + plotW) + '" y2="' + ry + '" stroke="#0b1528" stroke-width="1.3" stroke-dasharray="5 4" opacity=".55"/>';
    var qxL = MG.l + 4, qxR = MG.l + plotW - 4, qyT = MG.t + 12, qyB = MG.t + plotH - 6;
    s += '<text class="mr-tick" x="' + qxR + '" y="' + qyT + '" text-anchor="end" style="font-size:10px" opacity=".62">' + esc(T('고금리 · 증가', '高金利・増加')) + '</text>';
    s += '<text class="mr-tick" x="' + qxL + '" y="' + qyT + '" text-anchor="start" style="font-size:10px" opacity=".62">' + esc(T('저금리 · 증가', '低金利・増加')) + '</text>';
    s += '<text class="mr-tick" x="' + qxR + '" y="' + qyB + '" text-anchor="end" style="font-size:10px" opacity=".62">' + esc(T('고금리 · 감소', '高金利・減少')) + '</text>';
    s += '<text class="mr-tick" x="' + qxL + '" y="' + qyB + '" text-anchor="start" style="font-size:10px" opacity=".62">' + esc(T('저금리 · 감소', '低金利・減少')) + '</text>';
    /* bubbles */
    var sizes = pts.map(function (p) { return isNum(p.size) ? Math.abs(p.size) : 0; });
    var maxS = Math.max.apply(null, sizes);
    var rMin = small ? 5 : 7, rMax = small ? 15 : 26;
    function rad(v) { if (!isNum(v) || maxS <= 0) return rMin; return rMin + (rMax - rMin) * Math.sqrt(Math.max(0, v) / maxS); }
    var ordered = pts.slice().sort(function (a, b) { return (b.size || 0) - (a.size || 0); });
    posGeo = { W: g.W, H: g.H, MG: MG, plotW: plotW, plotH: plotH, X0: X0, X1: X1, Y0: Y0, Y1: Y1, pts: [] };
    var drawList = ordered.map(function (p) {
      return { p: p, cx: xOf(p.x), cy: yOf(p.y), r: rad(p.size), col: posColor(p.b), focus: !!(pState.focus && p.b.name === pState.focus), mine: isMyBank(p.b.name) };
    });
    var bubBoxes = drawList.map(function (d) { return { x1: d.cx - d.r, x2: d.cx + d.r, y1: d.cy - d.r, y2: d.cy + d.r, short: d.p.short }; });
    drawList.forEach(function (d) {
      var p = d.p, cx = d.cx, cy = d.cy, r = d.r, col = d.col, focus = d.focus;
      if (d.mine) s += '<circle class="fd-pos-mine-ring" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (r + 4.5).toFixed(1) + '" fill="none" stroke="#1c3d7a" stroke-width="2.6"/>';
      if (focus && !d.mine) s += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (r + 4).toFixed(1) + '" fill="none" stroke="#0b1528" stroke-width="2.2"/>';
      s += '<circle class="fd-pos-dot" data-short="' + escAttr(p.short) + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + col + '" fill-opacity="' + (pState.focus && !focus ? '.55' : '.82') + '" stroke="#fff" stroke-width="1.4"><title>' + esc(p.b.name + ' · ' + T(POS_IND[pState.x].label, POS_IND[pState.x].ja) + ' ' + fmt(p.x, POS_IND[pState.x].dec) + posUnit(pState.x) + ' · ' + T(POS_IND[pState.y].label, POS_IND[pState.y].ja) + ' ' + fmt(p.y, POS_IND[pState.y].dec) + posUnit(pState.y)) + '</title></circle>';
      posGeo.pts.push({ x: cx, y: cy, r: r, p: p });
    });
    /* 라벨은 버블 위에 따로 그리고, 겹치면 다음 후보 위치로 옮깁니다 */
    var labelPlaced = [];
    function textW(str, fs) { var w = 0; for (var i = 0; i < str.length; i++) w += str.charCodeAt(i) > 255 ? fs : fs * 0.6; return w; }
    drawList.slice().sort(function (a, b) { return (b.focus ? 1 : 0) - (a.focus ? 1 : 0) || (b.p.size || 0) - (a.p.size || 0); }).forEach(function (d) {
      var fs = d.focus ? (small ? 11 : 12) : (small ? 9 : 10);
      var tw = textW(d.p.short, fs) + 4;
      var cands = [
        { anchor: 'middle', x: d.cx, y: d.cy - d.r - 4, box: { x1: d.cx - tw / 2, x2: d.cx + tw / 2, y1: d.cy - d.r - 4 - fs, y2: d.cy - d.r - 2 } },
        { anchor: 'middle', x: d.cx, y: d.cy + d.r + fs + 1, box: { x1: d.cx - tw / 2, x2: d.cx + tw / 2, y1: d.cy + d.r + 2, y2: d.cy + d.r + fs + 4 } },
        { anchor: 'start', x: d.cx + d.r + 4, y: d.cy + fs * 0.35, box: { x1: d.cx + d.r + 4, x2: d.cx + d.r + 4 + tw, y1: d.cy - fs * 0.65, y2: d.cy + fs * 0.35 + 2 } },
        { anchor: 'end', x: d.cx - d.r - 4, y: d.cy + fs * 0.35, box: { x1: d.cx - d.r - 4 - tw, x2: d.cx - d.r - 4, y1: d.cy - fs * 0.65, y2: d.cy + fs * 0.35 + 2 } }
      ];
      var chosen = null;
      for (var ci = 0; ci < cands.length; ci++) {
        var c = cands[ci], b = c.box;
        if (b.x1 < MG.l + 2 || b.x2 > MG.l + plotW - 2 || b.y1 < MG.t + 2 || b.y2 > MG.t + plotH - 2) continue;
        var hit = false;
        for (var j = 0; j < bubBoxes.length && !hit; j++) {
          var bb = bubBoxes[j];
          if (bb.short === d.p.short) continue;
          if (!(b.x2 < bb.x1 || b.x1 > bb.x2 || b.y2 < bb.y1 || b.y1 > bb.y2)) hit = true;
        }
        for (var k = 0; k < labelPlaced.length && !hit; k++) {
          var lb = labelPlaced[k];
          if (!(b.x2 < lb.x1 || b.x1 > lb.x2 || b.y2 < lb.y1 || b.y1 > lb.y2)) hit = true;
        }
        if (!hit) { chosen = c; break; }
      }
      if (!chosen) { if (!d.focus) return; chosen = cands[0]; }
      labelPlaced.push(chosen.box);
      s += '<text class="mr-tick' + (d.mine ? ' is-my-bank' : '') + '" x="' + chosen.x.toFixed(1) + '" y="' + chosen.y.toFixed(1) + '" text-anchor="' + chosen.anchor + '" style="font-size:' + (d.mine ? fs + 1 : fs) + 'px; font-weight:' + (d.focus || d.mine ? 800 : 700) + '; fill:' + (d.mine ? '#1c3d7a' : (d.focus ? '#0b1528' : '#475569')) + '">' + esc(d.p.short) + '</text>';
    });
    /* history paths */
    if (pState.path && posAllHist()) {
      var pathEnd = pState.period;
      posCohort().forEach(function (b) {
        var hx = [], hy = [], hs = [];
        for (var pi = 0; pi < perCount; pi++) {
          var xv = posValue(b.short, pState.x, pi), yv = posValue(b.short, pState.y, pi), sv = posValue(b.short, pState.size, pi);
          if (isNum(xv) && isNum(yv)) { hx.push(pi); hy.push([xv, yv]); hs.push(sv); }
        }
        if (hy.length < 2) return;
        var xss = hy.map(function (q) { return q[0]; }), yss = hy.map(function (q) { return q[1]; });
        if (Math.min.apply(null, xss) < X0 || Math.max.apply(null, xss) > X1 || Math.min.apply(null, yss) < Y0 || Math.max.apply(null, yss) > Y1) return;
        var focus = pState.focus && b.name === pState.focus;
        var d = ''; hy.forEach(function (q, i) { d += (i ? 'L' : 'M') + xOf(q[0]).toFixed(1) + ',' + yOf(q[1]).toFixed(1); });
        s += '<path d="' + d + '" fill="none" stroke="' + (focus ? '#0b1528' : posColor(b)) + '" stroke-width="' + (focus ? 2.2 : 1.2) + '" opacity="' + (pState.focus && !focus ? '.18' : (focus ? '.9' : '.4')) + '" stroke-dasharray="' + (focus ? '' : '3 3') + '"/>';
        hy.forEach(function (q, i) {
          if (i === hy.length - 1 && hx[i] === pState.period) return;
          s += '<circle cx="' + xOf(q[0]).toFixed(1) + '" cy="' + yOf(q[1]).toFixed(1) + '" r="' + (focus ? 3.2 : 2) + '" fill="' + (focus ? '#0b1528' : posColor(b)) + '" opacity="' + (pState.focus && !focus ? '.18' : '.55') + '"/>';
        });
      });
    }
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.innerHTML = s;

    /* legend */
    var lg = document.getElementById('fd-pos-legend');
    if (lg) {
      if (pState.color === 'family') {
        lg.innerHTML = Object.keys(C_FAM).map(function (k) { return '<span class="lg"><i style="background:' + C_FAM[k] + ';width:10px;height:10px;border-radius:50%"></i>' + esc(T(k + ' 계열', (FAM_JA[k] || k) + '系列')) + '</span>'; }).join('');
      } else {
        lg.innerHTML = '<span class="lg"><i style="background:' + C_BANK + ';width:10px;height:10px;border-radius:50%"></i>' + T('대형 (자산 5조원 이상)', '大型（資産5兆ウォン以上）') + '</span><span class="lg"><i style="background:' + C_SB + ';width:10px;height:10px;border-radius:50%"></i>' + T('중형 (자산 1~5조원)', '中型（資産1〜5兆ウォン）') + '</span>';
      }
      lg.innerHTML += '<span class="lg">' + T('버블 크기 = ', 'バブルサイズ＝') + esc(T(POS_IND[pState.size].label, POS_IND[pState.size].ja)) + '</span><span class="lg">' + T('점선 = ', '点線＝') + esc(T('유효 ' + pts.length + '개사 ' + (pState.ref === 'mean' ? '평균' : '중앙값'), '有効' + pts.length + '社' + (pState.ref === 'mean' ? '平均' : '中央値'))) + '</span>';
    }
    if (note) {
      var nHist = posAllHist();
      var seqKo = posPeriods().map(function (p) { return p.label; }).join('→');
      var seqJa = posPeriods().map(function (p) { return p.ja; }).join('→');
      var rateDate = perSel.rateDate || perSel.date || '';
      var discDate = perSel.date || '';
      note.textContent = T(
        '※ ' + (curPer ? '현재: 금리 ' + rateDate + '(저축은행중앙회 공시) · 예수금·건전성 ' + discDate + ' 공시' : perSel.label + ': 금리는 ' + rateDate + ' 월말 저축은행중앙회 스냅샷, 예수금·건전성은 ' + discDate + ' 분기 공시') + '. '
        + '기준선은 X=' + fmt(refX, POS_IND[pState.x].dec) + posUnit(pState.x) + ', Y=' + fmt(refY, POS_IND[pState.y].dec) + posUnit(pState.y) + ' (유효 ' + pts.length + '개사 ' + T(pState.ref === 'mean' ? '평균' : '중앙값', pState.ref === 'mean' ? '平均' : '中央値') + ')입니다. '
        + '대상은 공시 평균 수신금리 비교 14개사(disclosure14) 고정이며, 하단 표도 선택한 시점의 값입니다. '
        + (nHist ? (pState.path ? T('이동 경로는 ' + seqKo + ' 순서로 이어집니다(과거: 해당 월말 금리·분기 공시, 현재: ' + rateDate + ' 금리·' + discDate + ' 공시).', '移動経路は' + seqJa + 'の順につながります（過去：該当月末金利・四半期公示、現在：' + rateDate + '金利・' + discDate + '公示）。') : '') : T('선택한 지표 중 분기 시계열이 없는 지표가 있어 시점 전환·이동 경로는 표시하지 않습니다(현재 시점만).', '選択した指標の中に四半期系列のない指標があるため、時点切替・移動経路は表示しません（現在時点のみ）。')),
        '※ ' + (curPer ? '現在: 金利' + rateDate + '（貯蓄銀行中央会公示）・預貯金・健全性' + discDate + '公示' : perSel.label + ': 金利は' + rateDate + '月末の貯蓄銀行中央会スナップショット、預貯金・健全性は' + discDate + 'の四半期公示') + '。'
        + '基準線はX=' + fmt(refX, POS_IND[pState.x].dec) + posUnit(pState.x) + '、Y=' + fmt(refY, POS_IND[pState.y].dec) + posUnit(pState.y) + '（有効' + pts.length + '社' + T(pState.ref === 'mean' ? '平均' : '中央値', pState.ref === 'mean' ? '平均' : '中央値') + '）です。'
        + '対象は開示平均受信金利の比較14社（disclosure14）で固定し、下の表も選択した時点の値です。'
        + (nHist ? (pState.path ? '移動経路は' + seqJa + 'の順につながります（過去：該当月末金利・四半期公示、現在：' + rateDate + '金利・' + discDate + '公示）。' : '') : '選択した指標の中に四半期系列のない指標があるため、時点切替・移動経路は表示しません（現在時点のみ）。'));
    }
    /* table — v102: 모든 값 열을 선택한 시점의 posValue로 조회 (과거 선택 시 현재값 혼용 제거).
       '공시 평균 수신금리'는 현재(2026-09-30 공시)에만 있는 값이라 과거 시점에서는 열을 뺀다. */
    var tbl = document.getElementById('fd-pos-table');
    if (tbl) {
      var rows = all.slice().sort(function (a, b) { return (isNum(b.x) ? b.x : -1e9) - (isNum(a.x) ? a.x : -1e9); });
      var pTag = curPer ? T('현재', '現在') : perSel.label;
      var h = '<thead><tr><th>' + T('저축은행', '貯蓄銀行') + ' <small style="display:inline">· ' + esc(pTag) + ' ' + T('기준', '基準') + '</small></th><th>' + esc(T(POS_IND[pState.x].label, POS_IND[pState.x].ja)) + '</th><th>' + esc(T(POS_IND[pState.y].label, POS_IND[pState.y].ja)) + '</th><th>' + esc(T(POS_IND[pState.size].label, POS_IND[pState.size].ja)) + '</th>'
        + '<th>' + T('12M 기본 / 최고', '12M 基本 / 最高') + '</th>' + (curPer ? '<th>' + T('공시 평균 수신금리', '開示平均受信金利') + '</th>' : '') + '<th>' + T('총예수금', '総預貯金') + '</th><th>BIS</th><th>' + T('연체율', '延滞率') + '</th><th>' + T('유동성비율', '流動性比率') + '</th></tr></thead><tbody>';
      rows.forEach(function (p) {
        var b = p.b, foc = pState.focus && b.name === pState.focus;
        var depV = posValue(b.short, 'deposits', pState.period);
        h += '<tr data-bank="' + escAttr(b.name) + '" data-mybank="' + escAttr(b.name) + '" tabindex="0" role="button"' + (foc ? ' style="background:#eff6ff"' : '') + '>'
          + '<td><b data-mybank-name="' + escAttr(b.name) + '">' + esc(b.short) + '</b> <small style="display:inline">' + esc(b.group) + ' · ' + esc(b.family) + '</small></td>'
          + '<td>' + posFmt(p.x, pState.x) + '</td>'
          + '<td>' + posFmt(p.y, pState.y) + '</td>'
          + '<td>' + posFmt(p.size, pState.size) + '</td>'
          + '<td>' + fmt(posValue(b.short, 'rate12base', pState.period), 2) + ' / ' + fmt(posValue(b.short, 'rate12max', pState.period), 2) + '</td>'
          + (curPer ? '<td>' + fmt(posValue(b.short, 'discRate', pState.period), 2) + '</td>' : '')
          + '<td>' + (isNum(depV) ? Math.round(depV).toLocaleString('ko-KR') : '–') + '</td>'
          + '<td>' + fmt(posValue(b.short, 'bis', pState.period), 2) + '</td><td>' + fmt(posValue(b.short, 'delinq', pState.period), 2) + '</td><td>' + fmt(posValue(b.short, 'liq', pState.period), 2) + '</td></tr>';
      });
      tbl.innerHTML = h + '</tbody>';
      applyMyBank(tbl);
      tbl.querySelectorAll('tr[data-bank]').forEach(function (tr) { tr.addEventListener('click', function () { openBankByName(tr.getAttribute('data-bank')); }); tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBankByName(tr.getAttribute('data-bank')); } }); });
    }
  }

  function bindPosPointer(root) {
    var wrap = root.querySelector('#fd-pos-wrap');
    if (!wrap) return;
    function nearest(e) {
      if (!posGeo) return null;
      var svg = document.getElementById('fd-pos-svg');
      var rect = svg.getBoundingClientRect();
      var px = (e.clientX - rect.left) / rect.width * posGeo.W;
      var py = (e.clientY - rect.top) / rect.height * posGeo.H;
      var best = null, bd = 1e9;
      posGeo.pts.forEach(function (pt) {
        var d = Math.hypot(pt.x - px, pt.y - py) - pt.r;
        if (d < bd) { bd = d; best = pt; }
      });
      if (best && bd <= 8) return { pt: best, rect: rect, px: px, py: py };
      return null;
    }
    function show(e) {
      if (e.target && e.target.closest && e.target.closest('#fd-pos-tip')) return;
      var n = nearest(e);
      var tip = document.getElementById('fd-pos-tip');
      if (!tip) return;
      if (!n) { hideTipEl('fd-pos-tip'); return; }
      var p = n.pt.p, b = p.b;
      var tp = pState.period, tv = function (id) { return posValue(b.short, id, tp); };
      var depV = tv('deposits');
      var html = '<div class="t-date">' + esc(b.name) + ' · ' + esc(b.group) + ' · ' + esc(b.family) + '</div>'
        + '<div class="t-row"><span class="t-k">' + esc(T(POS_IND[pState.x].label, POS_IND[pState.x].ja)) + '</span><span class="t-v">' + fmt(p.x, POS_IND[pState.x].dec) + posUnit(pState.x) + '</span></div>'
        + '<div class="t-row"><span class="t-k">' + esc(T(POS_IND[pState.y].label, POS_IND[pState.y].ja)) + '</span><span class="t-v">' + fmt(p.y, POS_IND[pState.y].dec) + posUnit(pState.y) + '</span></div>'
        + '<div class="t-row"><span class="t-k">12M ' + T('기본 / 최고', '基本 / 最高') + '</span><span class="t-v">' + fmt(tv('rate12base'), 2) + ' / ' + fmt(tv('rate12max'), 2) + '%</span></div>'
        + '<div class="t-row"><span class="t-k">' + T('공시 평균 수신금리', '開示平均受信金利') + '</span><span class="t-v">' + posPct(tv('discRate'), 2) + '</span></div>'
        + '<div class="t-row"><span class="t-k">' + T('전분기 대비 예수금', '前四半期比預貯金') + '</span><span class="t-v">' + (isNum(tv('depQoQ')) ? fSigned(tv('depQoQ'), 1) + '%' : '–') + '</span></div>'
        + '<div class="t-row"><span class="t-k">' + T('총예수금', '総預貯金') + '</span><span class="t-v">' + (isNum(depV) ? Math.round(depV).toLocaleString('ko-KR') + T('억원', '億ウォン') : '–') + '</span></div>'
        + '<div class="t-row"><span class="t-k">BIS / ' + T('연체율', '延滞率') + ' / NPL</span><span class="t-v">' + fmt(tv('bis'), 2) + ' / ' + fmt(tv('delinq'), 2) + ' / ' + fmt(tv('npl'), 2) + '</span></div>'
        + '<div class="t-row"><span class="t-k">' + T('요구불 비중', '要求払比率') + ' / ' + T('개인 비중', '個人比率') + '</span><span class="t-v">' + posPct(tv('demandShare'), 1) + ' / ' + posPct(tv('indShare'), 1) + '</span></div>'
        + '<div style="margin-top:5px"><button type="button" class="mr-go" data-open="' + escAttr(b.name) + '" style="pointer-events:auto">' + T('은행 상세 보기 →', '銀行詳細を見る →') + '</button></div>';
      TIP_KEYS['fd-pos-tip'] = b.name;
      tipShow(tip, wrap, html, e.clientX, e.clientY, n.rect);
    }
    var lastTouchAt = 0;
    wrap.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch' && e.buttons === 0 && !e.pressure) return; show(e); });
    wrap.addEventListener('pointerdown', function (e) {
      if (e.target && e.target.closest && e.target.closest('#fd-pos-tip')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'touch') lastTouchAt = Date.now();
      var n = nearest(e);
      /* 같은 버블을 한 번 더 누르면 툴팁을 닫는다(터치·PC 클릭). */
      if (n && TIP_KEYS['fd-pos-tip'] === n.pt.p.b.name && tipIsOpen('fd-pos-tip')) { hideTipEl('fd-pos-tip'); return; }
      show(e);
    });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTipEl('fd-pos-tip'); });
    wrap.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-open]') : null;
      if (btn) { hideTipEl('fd-pos-tip'); openBankByName(btn.getAttribute('data-open')); return; }
      /* 마우스로 버블을 한 번 클릭하면 바로 상세 모달 (터치에서는 첫 탭은 툴팁만) */
      if (Date.now() - lastTouchAt > 800 && e.detail === 1 && e.clientX && e.clientY) {
        var n = nearest(e);
        if (n) { hideTipEl('fd-pos-tip'); openBankByName(n.pt.p.b.name); }
      }
    });
  }

  /* =====================================================================
     SHOW / MOUNT / GLOBAL
     ===================================================================== */
  var state = { sub: 'compare' };

  function show(sub) {
    if (!DATA) return;
    if (state.sub !== sub) hideAllTips();
    state.sub = sub;
    if (sub === 'compare') {
      if (builtLang.compare !== langKey() || !document.querySelector('#fd-matbars')) buildComparePanel();
      renderCompareAll();
    } else if (sub === 'lag') {
      if (builtLang.lag !== langKey() || !document.querySelector('#fd-ev-table')) buildLagPanel();
      renderLagAll();
    } else if (sub === 'pos') {
      if (builtLang.pos !== langKey() || !document.querySelector('#fd-pos-svg')) buildPosPanel();
      onPosIndicatorChange(document.getElementById('fd-pos'));
      drawPos();
    }
  }

  function rerenderCurrent() {
    if (!D) return;
    var sub = state.sub;
    if (sub === 'compare') { buildComparePanel(); renderCompareAll(); }
    else if (sub === 'lag') { buildLagPanel(); renderLagAll(); }
    else if (sub === 'pos') { buildPosPanel(); onPosIndicatorChange(document.getElementById('fd-pos')); drawPos(); }
  }

  var globalBound = false;
  function bindGlobal() {
    if (globalBound) return;
    globalBound = true;
    document.addEventListener('click', function (e) {
      var lb = e.target && e.target.closest ? e.target.closest('.lang-btn') : null;
      if (lb) setTimeout(function () { rerenderCurrent(); }, 40);
      ['fd-gap-tip', 'fd-hist-tip', 'fd-ev-tip', 'fd-lag-level-tip', 'fd-pos-tip'].forEach(function (id) {
        var t = document.getElementById(id);
        if (!t || t.hidden) return;
        var wrap = t.parentElement;
        if (wrap && !wrap.contains(e.target)) hideTipEl(id);
      });
    });
    var rt = 0;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () {
        var sec = document.getElementById('view-deposits');
        if (!sec || !sec.classList.contains('active') || !D) return;
        if (state.sub === 'compare') { drawMatBars(); drawMatBox(); drawGapChart(); drawHistoryChart(); }
        else if (state.sub === 'lag') { drawEventPath(); drawLagLevelChart(); drawCorrChart(); }
        else if (state.sub === 'pos') drawPos();
      }, 160);
    });
  }

  /* v54: 기준 저축은행이 바뀌면 수신 탭의 은행 선택(비교 칩·포지셔닝 관심 은행)을 기준 은행으로 맞춘다. */
  function applyMyBankSelection(name) {
    if (!D) return;
    cState.pick = name ? [name] : ['JT저축은행', 'OK저축은행', '애큐온저축은행'];
    var host = document.querySelector('#fd-pick-banks');
    if (host) host.querySelectorAll('.chip').forEach(function (x) { x.setAttribute('aria-pressed', cState.pick.indexOf(x.getAttribute('data-n')) >= 0 ? 'true' : 'false'); });
    pState.focus = name || '';
    try { if (name) localStorage.setItem('sb_fd_pos_focus', name); else localStorage.removeItem('sb_fd_pos_focus'); } catch (e) {}
    var sel = document.getElementById('fd-pos-focus');
    if (sel) sel.value = name || '';
  }
  function onMyBankEvent(e) {
    var nm = (e && e.detail && e.detail.name) || '';
    if (!D) return;
    applyMyBankSelection(nm);
    if (document.getElementById('fd-pick-table')) renderPicker();
    if (document.getElementById('fd-pos-svg')) drawPos();
    applyMyBank(document.getElementById('fd-compare'));
    applyMyBank(document.getElementById('fd-lag'));
    applyMyBank(document.getElementById('fd-pos'));
  }
  document.addEventListener('sb:mybank', onMyBankEvent);

  function mount() {
    if (mounted && D) return Promise.resolve();
    return loadData().then(function () {
      prepare();
      mounted = true;
      bindGlobal();
      if (myBankName()) applyMyBankSelection(myBankName());
      if (state.sub && state.sub !== 'compare') show(state.sub);
      return window.FundingDesk;
    }).catch(function (e) {
      var msg = T('수신 비교·분석 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', '受信比較・分析データを読み込めませんでした。少し後でもう一度お試しください。');
      ['fd-compare', 'fd-lag', 'fd-pos'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.innerHTML = '<p class="sec-desc" style="padding:24px 0;color:#475569;font-weight:600">' + msg + '</p>';
      });
      throw e;
    });
  }

  window.FundingDesk = {
    mount: mount,
    show: show,
    state: state,
    get mounted() { return mounted && !!D; },
    setSub: function (s) { state.sub = s; },
    _debug: function () { return { ready: !!D, sub: state.sub, events: D ? D.events.length : 0, mats: D ? D.mats : [] }; },
    /* v102: 수신 경쟁 포지셔닝 — 읽기/검증용 (배포 동작에는 영향 없음) */
    _pos: function () {
      return {
        state: pState, periods: posPeriods(), cohort: posCohort().map(function (b) { return b.name; }),
        value: posValue, draw: drawPos,
        rows: function (pi) { return posRows(pi).map(function (r) { return { name: r.b.name, x: r.x, y: r.y, size: r.size }; }); }
      };
    },
    /* v107: 일별 스냅샷 — 읽기/검증용 (배포 동작에는 영향 없음) */
    _snap: function () {
      var S = DATA && DATA.snapshots;
      if (!S) return null;
      var obs = snapObservations(S), C = snapCompare(S);
      return {
        obs: obs.map(function (x) { return { date: x.date, avg: x.avg, avgBase: x.avgBase, n: x.n, hasP: !!(x.p && x.p.length) }; }),
        total: obs.length, minDays: S.minDaysForLag, active: obs.length >= S.minDaysForLag,
        compare: C ? { base: C.base ? C.base.date : '', last: C.last ? C.last.date : '',
          entries: C.entries.map(function (x) { return { code: x.code, n: x.n, a: x.a, b: x.b, bp: x.bp, status: x.status, p1: x.p1, p2: x.p2, rolling: x.rolling }; }) } : null
      };
    }
  };
})();
