/* 모두의 저축은행 — 수신 탭: 예수금·대출금 잔존만기 구조 (v122)
 * -----------------------------------------------------------------------------
 * · 저축은행 79개사 2026년 3분기 통일경영공시(2026.09.30) 「7. 자금의 조달 및 운용현황 ⑵ 만기구조」.
 * · maturity-data.json 만 읽습니다(외부 API·LLM 없음). 없는 값은 null → '확인 불가'로 표시합니다.
 * · 수신 탭에 들어와 #maturity-desk 가 보일 때 index.html 이 이 파일을 1회 지연 로딩합니다.
 * · v122: 상단 '내 기준 저축은행'(window.SBMyBank · sb:mybank) 연동 —
 *   표 행·비교 차트 라벨·상세 헤더·툴팁에 data-mybank / data-mybank-name / data-mybank-badge="1" 로
 *   기준 은행 배지·강조를 표시하고, 기준 은행을 기본 선택 은행으로 자동 반영합니다.
 *   사용자가 직접 고르거나 선택 해제한 뒤에는 기준 은행을 새로 바꾸기 전까지 덮어쓰지 않습니다.
 * · v122: `자산 상위순` 정렬 칩 — 기존 79개사 데이터(window.SB79)의 총자산(2026.09.30 공시)을 그대로 써서 내림차순 정렬합니다.
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.MaturityDesk) return;

  var DATA_URL = '/maturity-data.json';
  var BCOL = ['#1d4ed8', '#0d9488', '#d97706', '#7c3aed'];
  var CCOL = '#94a3b8'; /* v124: 고정이하(만기 미분류 C) 회색 구간 */
  var D = null, META = null, AGG = null, AGG_S = null, BANKS = [], BY = {};
  var mounted = false, loadP = null, builtLang = '';
  var ROOT = null, tipEl = null, tipOn = false, chartSig = '', barsRO = null;
  var S = { target: 'dep', basis: 'bucket', unit: 'pct', bucket: 0, sortKey: null, sortDir: -1, filter: 'all', q: '', a: '', b: '' };
  var userPicked = false; /* v122: 만기구조에서 은행을 직접 고르거나 해제했는지 — 기준 은행 자동 반영 방지 */
  var ASSETS = {}; /* v122: 총자산(억원, 2026.09.30 공시) — window.SB79(기존 79개사 데이터)에서 그대로 가져와 재사용 */

  /* ---------- 언어·숫자 헬퍼 ---------- */
  function isJa() {
    try {
      if (window.SB_I18N && typeof window.SB_I18N.current === 'function') return window.SB_I18N.current() === 'ja';
      return localStorage.getItem('sb-lang') === 'ja';
    } catch (e) { return false; }
  }
  function langKey() { return isJa() ? 'ja' : 'ko'; }
  function T(ko, ja) { return isJa() ? ja : ko; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function fnum(v, d) {
    if (!isNum(v)) return '–';
    var neg = v < 0; var a = Math.abs(v);
    var s = d == null ? String(Math.round(a)) : a.toFixed(d);
    if (d == null && Math.abs(a - Math.round(a)) > 1e-9) s = a.toFixed(1);
    var p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '−' : '') + p.join('.');
  }
  function ppTxt(v, d) {
    if (!isNum(v)) return '–';
    var r = Math.round(v * 10) / 10; if (Object.is(r, -0)) r = 0;
    return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(d == null ? 1 : d) + '%p';
  }
  function wonUnit() { return isJa() ? '億ウォン' : '억원'; }
  function joTxt(v) {
    if (!isNum(v)) return '–';
    return fnum(v / 10000, 1) + (isJa() ? '兆ウォン' : '조원');
  }
  function amtFull(v) { return isNum(v) ? fnum(Math.round(v), 0) + wonUnit() : '–'; }

  /* ---------- 라벨 ---------- */
  function bLabels(basis) {
    if (basis === 'cum') return [T('3개월 이하', '3か月以下'), T('6개월 이하', '6か月以下'), T('1년 이하', '1年以下'), T('3년 이하', '3年以下')];
    var last = (S.target !== 'dep') ? T('1년 초과(정상·요주의)', '1年超（正常・要注意）') : T('1년 초과', '1年超');
    return [T('3개월 이하', '3か月以下'), T('3~6개월', '3〜6か月'), T('6~12개월', '6〜12か月'), last];
  }
  function cumLabels() { return [T('3개월 이하', '3か月以下'), T('6개월 이하', '6か月以下'), T('1년 이하', '1年以下'), T('3년 이하', '3年以下'), T('3년 초과', '3年超')]; }
  function targetLabel() {
    return S.target === 'dep' ? T('예수금', '預金') : S.target === 'loan' ? T('대출금', '貸出金') : T('GAP(대출−예수)', 'GAP（貸出−預金）');
  }

  /* ---------- 데이터 계산 ---------- */
  function seriesOf(sk) {
    var b = BY[sk]; if (!b) return null;
    var dep = b.dep || null, loan = b.loan || null, gap = null;
    if (dep && loan) {
      gap = [];
      for (var i = 0; i < 7; i++) gap.push(loan[i] - dep[i]);
    }
    return { dep: dep, loan: loan, gap: gap, gapDep: dep };
  }
  function targetArr(series, target) {
    if (!series) return null;
    if (target === 'dep') return series.dep;
    if (target === 'loan') return series.loan;
    return series.gap;
  }
  /* v124: 대출금·GAP의 '1년 초과'는 정상·요주의 장기 만기((3년 이하−1년 이하)+3년 초과)만 쓰고, 원공시 고정이하 분류자산(C)은
     colsC()로 분리합니다. 합계·비중 분모는 원공시 총액(arr[6])을 그대로 유지합니다. */
  function cols(arr, basis, target) {
    if (!arr) return null;
    if (basis === 'bucket') {
      var t = target || (typeof S !== 'undefined' ? S.target : 'dep');
      if (t !== 'dep') return [arr[0], arr[1] - arr[0], arr[2] - arr[1], (arr[3] - arr[2]) + arr[4]];
      return [arr[0], arr[1] - arr[0], arr[2] - arr[1], arr[6] - arr[2]];
    }
    return [arr[0], arr[1], arr[2], arr[3]];
  }
  function colsC(arr) { return arr && isNum(arr[5]) ? arr[5] : null; }
  function cumShare(arr, basis, b) {
    if (!arr || !arr[6]) return null;
    if (basis === 'cum') { var c = [arr[0], arr[1], arr[2], arr[3]]; return c[b] / arr[6] * 100; }
    var bs = [arr[0], arr[1] - arr[0], arr[2] - arr[1], arr[6] - arr[2]];
    var s = 0; for (var i = 0; i <= b; i++) s += bs[i];
    return s / arr[6] * 100;
  }
  function shareOf(series, target, basis, b) {
    var arr = targetArr(series, target);
    if (!arr) return null;
    var c = cols(arr, basis);
    if (target === 'gap') {
      var d = cols(series.gapDep, basis, 'dep');
      if (!d || !d[b]) return null;
      return c[b] / d[b] * 100;
    }
    if (!arr[6]) return null;
    return c[b] / arr[6] * 100;
  }
  function valFor(series, target, basis, unit, b) {
    var arr = targetArr(series, target);
    if (!arr) return null;
    var c = cols(arr, basis);
    if (!c) return null;
    if (unit === 'pct') return shareOf(series, target, basis, b);
    return c[b];
  }
  function totalOf(series, target) {
    var arr = targetArr(series, target);
    return arr ? arr[6] : null;
  }

  /* ---------- v122: 자산 상위순 정렬 — 기존 대시보드 총자산(SB79.banks[].snapshot.assets, 2026.09.30 공시) 재사용 ---------- */
  function loadAssetsFromSB79() {
    var list = null;
    try { if (window.SB79 && Array.isArray(window.SB79.banks)) list = window.SB79.banks; } catch (e) {}
    if (!list || !list.length) return false;
    var m = {};
    list.forEach(function (x) {
      var a = (x && x.snapshot) ? x.snapshot.assets : null;
      if (isNum(a)) m[x.name] = a;
    });
    ASSETS = m;
    return true;
  }
  function assetOf(b) {
    var a = b ? ASSETS[b.n] : null;
    return isNum(a) ? a : null;
  }
  function toggleAssetSort() {
    if (S.sortKey === 'assets') { S.sortKey = null; S.sortDir = -1; }
    else { S.sortKey = 'assets'; S.sortDir = -1; }
    renderTable();
  }

  /* ---------- v122: 내 기준 저축은행 연동 ---------- */
  function myBankName() {
    try { if (window.SBMyBank) return window.SBMyBank.name || ''; } catch (e) {}
    try { return localStorage.getItem('sb_ref_bank') || ''; } catch (e) { return ''; }
  }
  function myBankApply(root) {
    try { if (window.SBMyBank && window.SBMyBank.apply) window.SBMyBank.apply(root || ROOT || document); } catch (e) {}
  }
  function codeForBankName(name) {
    if (!name) return '';
    var i, b, norm = null;
    try { norm = (window.SBMyBank && window.SBMyBank.normName) ? window.SBMyBank.normName : null; } catch (e) {}
    var nrm = norm ? norm(name) : '';
    for (i = 0; i < BANKS.length; i++) {
      b = BANKS[i];
      if (b.n === name) return b.s;
      if (norm && nrm && norm(b.n) === nrm) return b.s;
    }
    return '';
  }
  /* 기준 저축은행을 기본 선택 은행(S.a)으로 반영한다.
     force=false 이고 사용자가 이미 직접 고르거나 해제했으면(userPicked) 건드리지 않는다. */
  function syncRefSelection(name, force) {
    if (userPicked && !force) return false;
    var nm = name || '';
    var code = nm ? codeForBankName(nm) : '';
    if (nm && !code) return false;
    var next = code || '';
    if (S.a === next) return false;
    S.a = next;
    if (S.b && S.b === S.a) S.b = '';
    return true;
  }
  /* 상단 '내 기준 저축은행'을 바꾸거나 해제하면 마운트된 만기구조에 즉시 반영한다. */
  function onMyBankEvent(e) {
    var nm = (e && e.detail && e.detail.name) || '';
    if (!mounted || !D) return;
    userPicked = false;
    hideTip();
    syncRefSelection(nm, true);
    renderSelects(); renderChart(true); renderDetail(); renderTable(); updateClearTop();
    myBankApply(ROOT);
  }

  /* ---------- 상태 ---------- */
  function setTarget(t) {
    if (S.target === t) return;
    S.target = t;
    S.unit = (t === 'gap') ? 'amt' : 'pct';
    hideTip();
    renderControls(); renderCards(); renderChart(false); renderDetail(); renderTable();
  }
  function setBasis(b) {
    if (S.basis === b) return;
    S.basis = b; hideTip();
    renderControls(); renderCards(); renderChart(false); renderTable();
  }
  function setUnit(u) {
    if (S.unit === u) return;
    S.unit = u; hideTip();
    renderControls(); renderCards(); renderChart(false); renderTable();
  }
  function setBucket(i) {
    if (!(i >= 0 && i <= 3)) return;
    S.bucket = i; S.sortKey = null;
    renderCards(); highlightBars(); renderTable();
  }
  function selectBank(sk) {
    if (!sk) return;
    userPicked = true;
    if (S.a === sk) S.a = ''; else { S.a = sk; if (S.b === sk) S.b = ''; }
    hideTip();
    renderSelects(); renderChart(true); renderDetail(); renderTable(); updateClearTop();
  }
  function clearBanks() {
    if (!S.a && !S.b) return;
    userPicked = true;
    S.a = ''; S.b = ''; hideTip();
    renderSelects(); renderChart(true); renderDetail(); renderTable(); updateClearTop();
  }
  function updateClearTop() {
    var btn = document.getElementById('mat-clear-top');
    if (btn) btn.hidden = !(S.a || S.b);
  }

  /* ---------- 렌더: 컨트롤 ---------- */
  function qsa(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function renderControls() {
    qsa('[data-mat-target]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-mat-target') === S.target ? 'true' : 'false'); });
    qsa('[data-mat-basis]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-mat-basis') === S.basis ? 'true' : 'false'); });
    qsa('[data-mat-unit]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-mat-unit') === S.unit ? 'true' : 'false'); });
    var up = document.getElementById('mat-u-pct');
    if (up) up.textContent = S.target === 'gap' ? T('예수금 대비 %', '預金比（％）') : T('비중(%)', '比重（％）');
    var sub = document.getElementById('mat-ch-sub');
    if (sub) sub.textContent = S.target === 'gap'
      ? T('GAP(대출−예수)은 왼쪽이 예수금 초과, 오른쪽이 대출 초과입니다. 막대 구간을 누르면 아래 표가 그 구간 기준으로 정렬됩니다.',
        'GAP（貸出−預金）は左が預金超過、右が貸出超過です。棒の区分を押すと、下の表がその区分基準で並び替わります。')
      : T('막대 구간이나 위 카드를 누르면 아래 표가 그 구간 기준으로 정렬됩니다. 막대에 마우스를 올리거나 탭하면 상세 수치가 나옵니다.',
        '棒の区分や上のカードを押すと、下の表がその区分基準で並び替わります。棒にカーソルを合わせるかタップすると詳細値が表示されます。');
    var un = document.getElementById('mat-ch-unit');
    if (un) un.textContent = S.unit === 'pct'
      ? (S.target === 'gap' ? T('단위: 예수금 대비 %', '単位：預金比 %') : T('단위: 비중 %', '単位：比重 %'))
      : T('단위: 억원', '単位：億ウォン');
    /* v126: 억원 모드에서만 막대 폭이 행별 구성비(절대금액 공통 스케일 아님)임을 한 줄 안내합니다.
       비중(%) 모드에서는 문구를 늘리지 않고 숨깁니다. GAP 화면에서만 행별 양·음 큰 쪽 기준임을 덧붙입니다. */
    var sn = document.getElementById('mat-scale-note');
    if (sn) {
      if (S.unit === 'amt') {
        var note = T('막대 폭은 행별 구성비 · 금액은 라벨 참조', '棒の幅は行別構成比・金額はラベル参照');
        if (S.target === 'gap') note += ' · ' + T('GAP은 행별 큰 쪽 기준', 'GAPは行別の大きい側基準');
        sn.textContent = note;
        sn.hidden = false;
      } else {
        sn.textContent = '';
        sn.hidden = true;
      }
    }
  }

  /* ---------- 렌더: 요약 카드 ---------- */
  function renderCards() {
    var host = document.getElementById('mat-cards');
    if (!host) return;
    var labels = bLabels(S.basis);
    var html = '';
    for (var i = 0; i < 4; i++) {
      var v = valFor(AGG_S, S.target, S.basis, S.unit, i);
      var main, sub;
      var rawAmt = cols(targetArr(AGG_S, S.target), S.basis)[i];
      if (S.target === 'gap') {
        if (S.unit === 'amt') {
          main = fnum(Math.round(v), 0) + '<small>' + wonUnit() + '</small>';
          var sh = shareOf(AGG_S, 'gap', S.basis, i);
          sub = (v < 0 ? T('예수금 초과', '預金超過') : v > 0 ? T('대출 초과', '貸出超過') : T('균형', '均衡')) + (isNum(sh) ? ' · ' + T('예수금 대비 ', '預金比 ') + fnum(sh, 1) + '%' : '');
        } else {
          main = fnum(v, 1) + '%';
          sub = fnum(Math.round(rawAmt), 0) + wonUnit();
        }
      } else if (S.unit === 'pct') {
        main = fnum(v, 1) + '%';
        sub = amtFull(rawAmt);
      } else {
        main = fnum(Math.round(v), 0) + '<small>' + wonUnit() + '</small>';
        sub = T('전체의 ', '全体の ') + fnum(shareOf(AGG_S, S.target, S.basis, i), 1) + '%';
      }
      html += '<button type="button" class="mat-bcard' + (S.bucket === i ? ' is-on' : '') + '" data-mat-bucket="' + i + '" aria-pressed="' + (S.bucket === i ? 'true' : 'false') + '">' +
        '<span class="mat-bc-lb"><i class="mat-dot" style="background:' + BCOL[i] + '"></i>' + esc(labels[i]) + '</span>' +
        '<span class="mat-bc-val">' + main + '</span>' +
        '<span class="mat-bc-sub">' + esc(sub) + '</span></button>';
    }
    if (S.target !== 'dep') {
      var cArr = targetArr(AGG_S, S.target);
      var cv = colsC(cArr);
      var cTot = (S.target === 'gap') ? ((AGG_S.gapDep && AGG_S.gapDep[6]) || null) : (cArr ? cArr[6] : null);
      var cpct = (isNum(cv) && cTot) ? cv / cTot * 100 : null;
      html += '<div class="mat-bcard mat-bcard-c" role="group" aria-label="' + T('고정이하(만기 미분류) 비중과 금액', '固定以下（満期未分類）の比重と金額') + '">' +
        '<span class="mat-bc-lb"><i class="mat-dot" style="background:' + CCOL + '"></i>' + esc(T('고정이하(만기 미분류)', '固定以下（満期未分類）')) + '</span>' +
        '<span class="mat-bc-val">' + (isNum(cpct) ? fnum(cpct, 2) + '%' : '–') + '</span>' +
        '<span class="mat-bc-sub">' + amtFull(cv) + '</span></div>';
    }
    host.innerHTML = html;
  }

  /* ---------- 렌더: 핵심 한 줄 ---------- */
  function renderKpi() {
    var host = document.getElementById('mat-kpi');
    if (!host) return;
    var d = AGG.dep.v, g = AGG.gap.v;
    var dShare3 = d[0] / d[6] * 100, dShare6 = d[1] / d[6] * 100;
    var t = [];
    t.push(T('3개월 이하 예수금 ', '3か月以下 預金 ') + '<b>' + fnum(dShare3, 1) + '%</b>(' + joTxt(d[0]) + ')');
    t.push(T('6개월 이하 누적 ', '6か月以下 累積 ') + '<b>' + fnum(dShare6, 1) + '%</b>(' + joTxt(d[1]) + ')');
    t.push(T('3개월 GAP ', '3か月 GAP ') + '<b>' + joTxt(g[0]) + '</b>');
    t.push(T('6개월 GAP ', '6か月 GAP ') + '<b>' + joTxt(g[1]) + '</b>');
    host.innerHTML = t.join('<span class="mat-sep">·</span>');
  }

  /* ---------- 렌더: 차트 ---------- */
  function rowDefs() {
    var rows = [{ k: 'agg', label: T('업권 전체', '業界全体'), sub: '(' + (S.target === 'dep' ? META.nDep : S.target === 'loan' ? META.nLoan : META.nGap) + T('개사', '社') + ')' }];
    if (S.a && BY[S.a]) rows.push({ k: S.a, label: BY[S.a].n, sub: T('선택', '選択'), role: 'a' });
    if (S.b && BY[S.b] && S.b !== S.a) rows.push({ k: S.b, label: BY[S.b].n, sub: T('비교', '比較'), role: 'b' });
    return rows;
  }
  function seriesByKey(k) { return k === 'agg' ? AGG_S : seriesOf(k); }

  function renderLegend() {
    var host = document.getElementById('mat-legend');
    if (!host) return;
    var labels = bLabels(S.basis);
    var html = '';
    for (var i = 0; i < 4; i++) html += '<span class="lg"><i class="mat-sw" style="background:' + BCOL[i] + '"></i>' + esc(labels[i]) + '</span>';
    if (S.target !== 'dep') html += '<span class="lg"><i class="mat-sw" style="background:' + CCOL + '"></i>' + esc(T('고정이하(만기 미분류)', '固定以下（満期未分類）')) + '</span>';
    if (S.target === 'gap') html += '<span class="lg mat-lg-note">← ' + T('예수금 초과', '預金超過') + ' · ' + T('대출 초과', '貸出超過') + ' →</span>';
    host.innerHTML = html;
  }

  function segHtml(rk, b) {
    return '<span class="mat-seg" data-rk="' + esc(rk) + '" data-b="' + b + '" style="background:' + BCOL[b] + ';width:0%"></span>';
  }
  function cSegHtml(rk) {
    return '<span class="mat-seg mat-seg-c" data-rk="' + esc(rk) + '" data-b="4" style="background:' + CCOL + ';width:0%"></span>';
  }
  function renderChart(force) {
    var host = document.getElementById('mat-bars');
    if (!host) return;
    renderLegend();
    var rows = rowDefs();
    var sig = rows.map(function (r) { return r.k; }).join('|') + '|' + S.target + '|' + S.basis;
    if (force || sig !== chartSig) {
      chartSig = sig;
      var html = '';
      rows.forEach(function (r) {
        var isBankRow = r.k !== 'agg';
        html += '<div class="mat-brow"' + (r.role ? ' data-role="' + r.role + '"' : '') + (isBankRow ? ' data-mybank="' + esc(r.label) + '"' : '') + '>' +
          '<div class="mat-blb"><b' + (isBankRow ? ' data-mybank-name="' + esc(r.label) + '" data-mybank-badge="1"' : '') + '>' + esc(r.label) + '</b><span>' + esc(r.sub) + '</span></div>';
        var addC = (S.target !== 'dep' && S.basis === 'bucket');
        if (S.target === 'gap') {
          html += '<div class="mat-track mat-track-gap" data-rk="' + esc(r.k) + '">' +
            '<div class="mat-half mat-hl">' + [0, 1, 2, 3].map(function (b) { return segHtml(r.k, b); }).join('') + '</div>' +
            '<span class="mat-zero"></span>' +
            '<div class="mat-half mat-hr">' + [0, 1, 2, 3].map(function (b) { return segHtml(r.k, b); }).join('') + (addC ? cSegHtml(r.k) : '') + '</div>' +
            '</div>';
        } else {
          html += '<div class="mat-track" data-rk="' + esc(r.k) + '">' + [0, 1, 2, 3].map(function (b) { return segHtml(r.k, b); }).join('') + (addC ? cSegHtml(r.k) : '') + '</div>';
        }
        if (S.target !== 'dep') {
          var cArrR = targetArr(seriesByKey(r.k), S.target);
          var cTxt = '';
          var cBaseR = (S.target === 'gap') ? (((seriesByKey(r.k) || {}).gapDep || {})[6] || null) : (cArrR ? cArrR[6] : null);
          if (cArrR && isNum(cArrR[5]) && cBaseR) {
            var cRow = '<span class="mat-cnote" data-ck="' + esc(r.k) + '"><i class="mat-sw" style="background:' + CCOL + '"></i>' +
              T('고정이하(만기 미분류) ', '固定以下（満期未分類） ') + fnum(cArrR[5] / cBaseR * 100, 2) + '% · ' + amtFull(cArrR[5]) + '</span>';
            cTxt = cRow;
          }
          html += cTxt;
        }
        html += '</div>';
      });
      host.innerHTML = html;
    }
    updateBars();
    myBankApply(host);
  }

  /* v125: 막대 스케일은 행(업권/선택 은행)별 합계 기준입니다.
     업권·은행을 같은 분모(maxTot)로 두면 은행 막대가 1~2%로 줄어 보이지 않고, 억원 모드에서 라벨도 %로 남는 문제가 있었습니다.
     · 비중(%) 모드: 각 행 합계 = 100%, 구간 라벨은 %.
     · 잔액(억원) 모드: 각 행 합계 = 100%, 구간 라벨은 금액(1만억 이상 '조', 미만 '억' 숫자, 단위는 헤더 표기).
     GAP 반원 트랙은 각 행의 큰 쪽 합계(음수 합 vs 양수 합+C)를 그 반쪽(트랙의 50%)의 100%로 맞춥니다. */
  function segAmtTxt(v) {
    if (!isNum(v)) return '';
    var a = Math.abs(v), sign = v < 0 ? '−' : '';
    if (a >= 10000) return sign + fnum(a / 10000, 1) + (isJa() ? '兆' : '조');
    return sign + fnum(Math.round(a), 0);
  }
  function updateBars() {
    var segs = qsa('#mat-bars .mat-seg');
    segs.forEach(function (seg) {
      var rk = seg.getAttribute('data-rk'), b = parseInt(seg.getAttribute('data-b'), 10);
      var s = seriesByKey(rk);
      var arr = targetArr(s, S.target);
      var w = 0, inner = '';
      if (arr) {
        var c = cols(arr, S.basis);
        /* v125: 누적 기준의 c[b]는 누적값(서로 겹침)이라 막대 폭은 직전 값과의 차이(증분)로 계산합니다.
           (그대로 더하면 폭 합이 100%를 넘어 flex 로 줄어들며 막대가 잘못 보였습니다.) */
        var segOf = function (i) { return (S.basis === 'cum' && i > 0) ? (c[i] - c[i - 1]) : c[i]; };
        var rowMax = 0;
        if (S.target === 'gap') {
          var neg = 0, pos = 0;
          for (var i = 0; i < 4; i++) { var sv = segOf(i); if (sv < 0) neg += -sv; else pos += sv; }
          rowMax = Math.max(neg, pos + (S.basis === 'bucket' ? (colsC(arr) || 0) : 0));
        } else {
          rowMax = arr[6] || 0;
        }
        if (b === 4) {
          var cv2 = colsC(arr);
          if (isNum(cv2)) {
            if (S.target === 'gap') w = (cv2 > 0 && rowMax) ? Math.min(100, 100 * cv2 / rowMax) : 0;
            else w = rowMax ? cv2 / rowMax * 100 : 0;
          }
        } else if (S.target === 'gap') {
          var v = segOf(b);
          var half = seg.parentNode.classList.contains('mat-hl') ? 'l' : 'r';
          if ((half === 'l' && v < 0) || (half === 'r' && v > 0)) w = rowMax ? Math.min(100, 100 * Math.abs(v) / rowMax) : 0;
        } else {
          w = rowMax ? (segOf(b) / rowMax * 100) : 0;
        }
      }
      /* v125: 라벨 표시 기준은 트랙 실제 픽셀 폭 — 모바일(206px)과 데스크톱(866px) 모두 같은 가독 기준을 씁니다. */
      var parW = seg.parentNode && seg.parentNode.clientWidth ? seg.parentNode.clientWidth : 0;
      var pxW = parW * Math.max(0, w) / 100;
      if (arr && b !== 4 && S.target !== 'gap') {
        if (S.unit === 'pct') { if (pxW >= 29) inner = fnum(rowMax ? c[b] / rowMax * 100 : null, 1) + '%'; }
        else if (pxW >= 32) inner = segAmtTxt(c[b]);
      }
      seg.style.width = Math.max(0, w).toFixed(2) + '%';
      seg.textContent = inner;
    });
    highlightBars();
  }

  function highlightBars() {
    qsa('#mat-bars .mat-seg').forEach(function (seg) {
      var b = parseInt(seg.getAttribute('data-b'), 10);
      if (b === 4) { seg.classList.remove('is-sel'); seg.classList.remove('is-dim'); return; }
      seg.classList.toggle('is-sel', b === S.bucket);
      seg.classList.toggle('is-dim', b !== S.bucket);
    });
  }

  /* ---------- 렌더: 은행 상세 ---------- */
  function flagNote(rec) {
    if (!rec) return '';
    if (rec.flag === 'disclosure-invalid') return T('공시 원문 만기구조가 누적 단조성을 위반해(예수금 합계 4억 등) 확인 불가로 처리했습니다 · 업권 합계에서 제외.', '開示原文の満期構造が累積の単調性に反するため（預金合計4億など）確認不可とし、業界合計から除外しました。');
    if (rec.flag === 'loan-blank') return T('공시 원문에서 대출금(1) 행이 공란이라 대출금·GAP은 확인 불가입니다.', '開示原文で貸出金(1)の行が空欄のため、貸出金・GAPは確認不可です。');
    return '';
  }
  function detailTableHtml(sk) {
    var b = BY[sk]; if (!b) return '';
    var s = seriesOf(sk);
    var labels = cumLabels();
    var totDep = s.dep ? s.dep[6] : null, totLoan = s.loan ? s.loan[6] : null;
    var html = '<div class="mat-dwrap"><table class="mat-dtable"><thead><tr>' +
      '<th class="l">' + T('구분', '区分') + '</th>' +
      '<th>' + T('예수금', '預金') + '</th><th>' + T('대출금', '貸出金') + '</th><th>' + T('GAP(대출−예수)', 'GAP（貸出−預金）') + '</th>' +
      '</tr></thead><tbody>';
    for (var i = 0; i < 5; i++) {
      var d = s.dep ? s.dep[i] : null, l = s.loan ? s.loan[i] : null;
      var g = (s.dep && s.loan) ? s.loan[i] - s.dep[i] : null;
      var cd = d != null ? '<b>' + fnum(Math.round(d), 0) + '</b><span class="mat-cell-sub">' + (totDep ? fnum(d / totDep * 100, 1) + '%' : '') + '</span>' : '<span class="mat-na">' + T('확인 불가', '確認不可') + '</span>';
      var cl = l != null ? '<b>' + fnum(Math.round(l), 0) + '</b><span class="mat-cell-sub">' + (totLoan ? fnum(l / totLoan * 100, 1) + '%' : '') + '</span>' : '<span class="mat-na">' + T('확인 불가', '確認不可') + '</span>';
      var cg = g != null ? '<b>' + fnum(Math.round(g), 0) + '</b>' + '<span class="mat-cell-sub">' + (d ? fnum(g / d * 100, 1) + '%' : '') + '</span>' : '<span class="mat-na">' + T('확인 불가', '確認不可') + '</span>';
      html += '<tr><td class="l">' + esc(labels[i]) + '</td><td>' + cd + '</td><td>' + cl + '</td><td>' + cg + '</td></tr>';
    }
    if (s.loan && isNum(s.loan[5])) {
      var dc = s.dep && isNum(s.dep[5]) ? s.dep[5] : 0, lc = s.loan[5], gc = lc - dc;
      html += '<tr class="mat-crow"><td class="l">' + T('고정이하(만기 미분류 C)', '固定以下（満期未分類 C）') + '</td>' +
        '<td><b>' + fnum(Math.round(dc), 0) + '</b><span class="mat-cell-sub">' + (totDep ? fnum(dc / totDep * 100, 1) + '%' : '') + '</span></td>' +
        '<td><b>' + fnum(Math.round(lc), 0) + '</b><span class="mat-cell-sub">' + (totLoan ? fnum(lc / totLoan * 100, 1) + '%' : '') + '</span></td>' +
        '<td><b>' + fnum(Math.round(gc), 0) + '</b><span class="mat-cell-sub">' + (dc ? fnum(gc / dc * 100, 1) + '%' : '') + '</span></td></tr>';
    }
    html += '</tbody></table></div>';
    return html;
  }
  function renderDetail() {
    var host = document.getElementById('mat-detail');
    if (!host) return;
    if (!S.a || !BY[S.a]) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    var a = BY[S.a];
    var html = '<div class="mat-det-head"><div><b data-mybank-name="' + esc(a.n) + '" data-mybank-badge="1">' + esc(a.n) + '</b> <span class="tag">' + T('선택 은행', '選択銀行') + '</span></div>' +
      '<button type="button" class="mat-clear-btn" id="mat-clear-det">' + T('선택 해제 ✕', '選択解除 ✕') + '</button></div>';
    var fn = flagNote(a);
    if (fn) html += '<p class="mat-flag">' + esc(fn) + '</p>';
    html += '<div class="mat-det-cap">' + T('예수금 · 대출금 · GAP (억원, 괄호 안은 비중)', '預金・貸出金・GAP（億ウォン、括弧内は比重）') + '</div>';
    html += detailTableHtml(S.a);
    if (S.b && BY[S.b] && S.b !== S.a) {
      var b = BY[S.b];
      var fnb = flagNote(b);
      html += '<div class="mat-det-head mat-det-b"><div><b data-mybank-name="' + esc(b.n) + '" data-mybank-badge="1">' + esc(b.n) + '</b> <span class="tag">' + T('비교 은행', '比較銀行') + '</span></div></div>';
      if (fnb) html += '<p class="mat-flag">' + esc(fnb) + '</p>';
      html += detailTableHtml(S.b);
    }
    /* 업권 평균 대비 — 누적 예수금 비중 차이 */
    var s = seriesOf(S.a);
    if (s && s.dep && AGG.dep.v[6]) {
      var parts = [];
      for (var i = 0; i < 3; i++) {
        var mine = s.dep[i] / s.dep[6] * 100;
        var avg = AGG.dep.v[i] / AGG.dep.v[6] * 100;
        parts.push(cumLabels()[i] + ' <b>' + ppTxt(mine - avg) + '</b>');
      }
      html += '<div class="mat-det-cmp">' + T('업권 평균 대비 예수금 누적 비중 ', '業界平均比 預金累積比重 ') + parts.join(' · ') + '</div>';
    }
    host.innerHTML = html;
    myBankApply(host);
  }

  /* ---------- 렌더: 79개사 표 ---------- */
  function sortedRows() {
    var q = String(S.q || '').replace(/\s+/g, '').toLowerCase();
    var list = BANKS.map(function (b) { return { b: b, s: seriesOf(b.s) }; });
    if (q) list = list.filter(function (r) {
      return (r.b.n || '').toLowerCase().indexOf(q) >= 0 || (r.b.s || '').toLowerCase().indexOf(q) >= 0;
    });
    if (S.filter === 'm3-40') list = list.filter(function (r) {
      return r.s.dep && r.s.dep[6] > 0 && (r.s.dep[0] / r.s.dep[6] * 100) >= 40;
    });
    var key = (S.sortKey == null) ? S.bucket : S.sortKey;
    var dir = S.sortDir;
    if (key === 'assets') {
      list.sort(function (x, y) {
        var ax = assetOf(x.b), ay = assetOf(y.b);
        if (!isNum(ax) && !isNum(ay)) return String(x.b.n).localeCompare(String(y.b.n), 'ko');
        if (!isNum(ax)) return 1;
        if (!isNum(ay)) return -1;
        if (ax === ay) return String(x.b.n).localeCompare(String(y.b.n), 'ko');
        return dir * (ax - ay);
      });
    } else if (key === -1) {
      list.sort(function (x, y) { return dir * String(x.b.n).localeCompare(String(y.b.n), 'ko'); });
    } else {
      list.sort(function (x, y) {
        var vx = key === 4 ? totalOf(x.s, S.target) : valFor(x.s, S.target, S.basis, S.unit, key);
        var vy = key === 4 ? totalOf(y.s, S.target) : valFor(y.s, S.target, S.basis, S.unit, key);
        var nx = isNum(vx) ? vx : null, ny = isNum(vy) ? vy : null;
        if (nx === null && ny === null) return String(x.b.n).localeCompare(String(y.b.n), 'ko');
        if (nx === null) return 1;
        if (ny === null) return -1;
        if (nx === ny) return String(x.b.n).localeCompare(String(y.b.n), 'ko');
        return dir * (nx - ny);
      });
    }
    if (S.filter === 'top10') list = list.slice(0, 10);
    return list;
  }

  function cellHtml(r, col) {
    var v = col === 4 ? totalOf(r.s, S.target) : valFor(r.s, S.target, S.basis, S.unit, col);
    if (!isNum(v)) return '<span class="mat-na">' + T('확인 불가', '確認不可') + '</span>';
    if (col === 4) return fnum(Math.round(v), 0);
    if (S.unit === 'pct') return fnum(v, 1) + '%';
    return fnum(Math.round(v), 0);
  }

  function renderTable() {
    var thead = document.getElementById('mat-thead');
    var tbody = document.getElementById('mat-tbody');
    if (!thead || !tbody) return;
    var labels = bLabels(S.basis);
    var key = (S.sortKey == null) ? S.bucket : S.sortKey;
    var uTxt = S.unit === 'pct' ? (S.target === 'gap' ? T('예수금 대비 %', '預金比 %') : '%') : T('억원', '億ウォン');
    var h = '<tr><th class="l"><button type="button" data-mat-sort="-1">' + T('저축은행', '貯蓄銀行') + arrow(-1, key) + '</button></th>';
    for (var i = 0; i < 4; i++) {
      h += '<th' + (S.bucket === i ? ' class="is-col-hl"' : '') + '><button type="button" data-mat-sort="' + i + '">' + esc(labels[i]) + ' <span class="mat-th-u">' + esc(uTxt) + '</span>' + arrow(i, key) + '</button></th>';
    }
    h += '<th><button type="button" data-mat-sort="4">' + T('합계', '合計') + ' <span class="mat-th-u">' + T('억원', '億ウォン') + '</span>' + arrow(4, key) + '</button></th></tr>';
    thead.innerHTML = h;

    var list = sortedRows();
    var html = '';
    for (var r = 0; r < list.length; r++) {
      var b = list[r].b;
      var cls = 'mat-tr' + (S.a === b.s ? ' is-a' : '') + (S.b === b.s ? ' is-b' : '');
      html += '<tr class="' + cls + '" data-s="' + esc(b.s) + '" data-mybank="' + esc(b.n) + '" tabindex="0">' +
        '<td class="l mat-name"><span class="mat-nm" data-mybank-name="' + esc(b.n) + '" data-mybank-badge="1">' + esc(b.n) + '</span>' + (b.flag ? ' <span class="mat-warn" title="' + T('공시 원문 확인 불가 항목 있음', '開示原文に確認不可項目あり') + '">!</span>' : '') + '</td>';
      for (var c = 0; c < 5; c++) {
        html += '<td' + (S.bucket === c && c < 4 ? ' class="is-col-hl"' : '') + '>' + cellHtml(list[r], c) + '</td>';
      }
      html += '</tr>';
    }
    if (!list.length) html = '<tr><td colspan="6" class="mat-empty">' + T('조건에 맞는 저축은행이 없습니다.', '条件に合う貯蓄銀行がありません。') + '</td></tr>';
    tbody.innerHTML = html;
    myBankApply(tbody);
    var assetSort = (S.sortKey === 'assets');
    qsa('#mat-sortchips [data-mat-assetsort]').forEach(function (bs) { bs.setAttribute('aria-pressed', assetSort ? 'true' : 'false'); });
    var hint = document.getElementById('mat-sort-hint');
    if (hint) { hint.hidden = !assetSort; hint.textContent = assetSort ? T('정렬: 총자산 내림차순', '並び：総資産の降順') : ''; }
    var cnt = document.getElementById('mat-count');
    if (cnt) cnt.textContent = (S.filter === 'top10' ? T('상위 10개사', '上位10社') + ' · ' : '') + list.length + T('개사', '社');
    qsa('#mat-filters [data-mat-filter]').forEach(function (b2) { b2.setAttribute('aria-pressed', b2.getAttribute('data-mat-filter') === S.filter ? 'true' : 'false'); });
  }
  function arrow(col, key) {
    if (col !== key) return '';
    return ' <span class="arrow">' + (S.sortDir < 0 ? '▼' : '▲') + '</span>';
  }

  /* ---------- 렌더: 은행 선택 ---------- */
  function renderSelects() {
    var sa = document.getElementById('mat-sel-a'), sb = document.getElementById('mat-sel-b');
    if (sa) sa.value = S.a || '';
    if (sb) sb.value = S.b || '';
  }

  /* ---------- 툴팁 ---------- */
  function tipHtml(rk, b) {
    var isAgg = rk === 'agg';
    var s = seriesByKey(rk);
    var name = isAgg ? T('업권 전체', '業界全体') : (BY[rk] ? BY[rk].n : rk);
    var isC = (b === 4);
    var lab = isC ? T('고정이하(만기 미분류)', '固定以下（満期未分類）') : bLabels(S.basis)[b];
    if (!s) return '<b' + (isAgg ? '' : ' class="mat-tip-name" data-mybank-name="' + esc(name) + '"') + '>' + esc(name) + '</b>';
    var arr = targetArr(s, S.target);
    var head = '<div class="mat-tip-h"><b' + (isAgg ? '' : ' class="mat-tip-name" data-mybank-name="' + esc(name) + '"') + '>' + esc(name) + '</b><span>' + esc(lab) + '</span></div>';
    if (!arr) return head + '<div class="mat-tip-row">' + T('확인 불가', '確認不可') + '</div>';
    var c = cols(arr, S.basis);
    var amt = isC ? colsC(arr) : c[b];
    var rows = '';
    if (isC) {
      var cshare = (isNum(amt) && arr[6]) ? amt / arr[6] * 100 : null;
      rows += '<div class="mat-tip-row"><span>' + T('금액', '金額') + '</span><b>' + fnum(Math.round(amt), 0) + wonUnit() + '</b></div>';
      rows += '<div class="mat-tip-row"><span>' + T('합계 대비 비중', '合計比 比重') + '</span><b>' + (isNum(cshare) ? fnum(cshare, 2) + '%' : '–') + '</b></div>';
      rows += '<div class="mat-tip-row"><span>' + T('성격', '性格') + '</span><b>' + T('고정이하 분류자산 · 만기 미분류(회수시점 추정 안 함)', '固定以下分類資産・満期未分類（回収時点は推定しない）') + '</b></div>';
      return head + rows;
    }
    if (S.target === 'gap') {
      var sh = shareOf(s, 'gap', S.basis, b);
      rows += '<div class="mat-tip-row"><span>' + T('GAP', 'GAP') + '</span><b>' + fnum(Math.round(amt), 0) + wonUnit() + '</b></div>';
      rows += '<div class="mat-tip-row"><span>' + T('방향', '方向') + '</span><b>' + (amt < 0 ? T('예수금 초과', '預金超過') : amt > 0 ? T('대출 초과', '貸出超過') : T('균형', '均衡')) + '</b></div>';
      rows += '<div class="mat-tip-row"><span>' + T('예수금 대비', '預金比') + '</span><b>' + (isNum(sh) ? fnum(sh, 1) + '%' : '–') + '</b></div>';
    } else {
      var tots = arr[6];
      var share = tots ? amt / tots * 100 : null;
      rows += '<div class="mat-tip-row"><span>' + T('금액', '金額') + '</span><b>' + fnum(Math.round(amt), 0) + wonUnit() + '</b></div>';
      rows += '<div class="mat-tip-row"><span>' + T('비중', '比重') + '</span><b>' + (isNum(share) ? fnum(share, 1) + '%' : '–') + '</b></div>';
    }
    var cs = b < 4 ? cumShare(arr, S.basis, b) : null;
    if (b < 4) rows += '<div class="mat-tip-row"><span>' + T('누적', '累積') + ' (' + esc(bLabels('cum')[b]) + ')</span><b>' + (isNum(cs) ? fnum(cs, 1) + '%' : '–') + '</b></div>';
    if (!isAgg) {
      var mine = shareOf(s, S.target, S.basis, b), other = shareOf(AGG_S, S.target, S.basis, b);
      if (isNum(mine) && isNum(other)) rows += '<div class="mat-tip-row"><span>' + T('업권 평균 대비', '業界平均比') + '</span><b class="' + (mine - other > 0.05 ? 'up' : mine - other < -0.05 ? 'down' : '') + '">' + ppTxt(mine - other) + '</b></div>';
    } else {
      rows += '<div class="mat-tip-sub">' + T('합계 ', '合計 ') + fnum(Math.round(totalOf(s, S.target) || 0), 0) + wonUnit() + '</div>';
    }
    return head + rows;
  }
  function showTipAt(seg) {
    if (!tipEl || !ROOT) return;
    var html = tipHtml(seg.getAttribute('data-rk'), parseInt(seg.getAttribute('data-b'), 10));
    tipEl.innerHTML = html;
    tipEl.hidden = false;
    tipOn = true;
    myBankApply(tipEl);
    var rr = ROOT.getBoundingClientRect(), sr = seg.getBoundingClientRect();
    positionTip(sr.left - rr.left + sr.width / 2, sr.top - rr.top, sr);
  }
  function positionTip(px, py, segRect) {
    if (!tipEl) return;
    var rr = ROOT.getBoundingClientRect();
    var tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    var left = px - tw / 2;
    if (left < 4) left = 4;
    if (left + tw > rr.width - 4) left = Math.max(4, rr.width - tw - 4);
    var top = py - th - 8;
    if (top < 4) top = py + (segRect ? segRect.height : 24) + 8;
    tipEl.style.left = Math.round(left) + 'px';
    tipEl.style.top = Math.round(top) + 'px';
  }
  function hideTip() { if (tipEl) tipEl.hidden = true; tipOn = false; }

  /* ---------- 스켈레톤·바인딩 ---------- */
  function skeleton() {
    var bankOpts = '<option value="">' + T('은행 선택', '銀行選択') + '</option>' + BANKS.slice().sort(function (a, b) { return String(a.n).localeCompare(String(b.n), 'ko'); }).map(function (b) { return '<option value="' + esc(b.s) + '">' + esc(b.n) + '</option>'; }).join('');
    var bankOptsB = bankOpts.replace(T('은행 선택', '銀行選択'), T('비교 은행 (선택)', '比較銀行（選択）'));
    return '' +
      '<p class="sec-desc">' + T('2026년 3분기 통일경영공시(9월말) 기준 잔존만기 구조입니다. 카드나 막대 구간을 누르면 아래 79개사 표가 그 구간 기준으로 정렬되고, 행을 누르면 선택 은행 비교 차트와 상세 수치가 열립니다.',
        '2026年第3四半期の統一経営開示（9月末）基準の残存満期構造です。カードや棒の区分を押すと下の79社表がその区分基準で並び替わり、行を押すと選択銀行の比較チャートと詳細値が開きます。') + '</p>' +
      '<div class="mat-ctl" role="group" aria-label="' + T('만기구조 보기 설정', '満期構造の表示設定') + '">' +
        '<div class="mat-cgrp"><span class="mat-clb">' + T('대상', '対象') + '</span><div class="mat-tgl">' +
          '<button type="button" data-mat-target="dep">' + T('예수금', '預金') + '</button>' +
          '<button type="button" data-mat-target="loan">' + T('대출금', '貸出金') + '</button>' +
          '<button type="button" data-mat-target="gap">' + T('GAP(대출−예수)', 'GAP（貸出−預金）') + '</button></div></div>' +
        '<div class="mat-cgrp"><span class="mat-clb">' + T('기준', '基準') + '</span><div class="mat-tgl">' +
          '<button type="button" data-mat-basis="bucket">' + T('구간(비누적)', '区分（非累積）') + '</button>' +
          '<button type="button" data-mat-basis="cum">' + T('누적', '累積') + '</button></div></div>' +
        '<div class="mat-cgrp"><span class="mat-clb">' + T('단위', '単位') + '</span><div class="mat-tgl">' +
          '<button type="button" data-mat-unit="pct" id="mat-u-pct">' + T('비중(%)', '比重（％）') + '</button>' +
          '<button type="button" data-mat-unit="amt">' + T('잔액(억원)', '残高（億ウォン）') + '</button></div></div>' +
      '</div>' +
      '<div class="mat-cards" id="mat-cards" role="group" aria-label="' + T('만기 구간 선택', '満期区分の選択') + '"></div>' +
      '<div class="mat-kpi" id="mat-kpi"></div>' +
      '<div class="card mat-chart-card">' +
        '<div class="chart-head"><div><h3 id="mat-ch-title">' + T('업권 · 선택 은행 만기구조', '業界・選択銀行の満期構造') + '</h3><p class="chart-sub" id="mat-ch-sub"></p><p class="chart-sub mat-scale-note" id="mat-scale-note" hidden></p></div>' +
        '<span class="unit" id="mat-ch-unit"></span></div>' +
        '<div class="mat-pick">' +
          '<label class="mat-pk"><span>' + T('은행 선택', '銀行選択') + '</span><select id="mat-sel-a" aria-label="' + T('만기구조를 볼 은행 선택', '満期構造を見る銀行の選択') + '">' + bankOpts + '</select></label>' +
          '<label class="mat-pk"><span>' + T('비교 은행', '比較銀行') + '</span><select id="mat-sel-b" aria-label="' + T('비교할 은행 선택', '比較する銀行の選択') + '">' + bankOptsB + '</select></label>' +
          '<button type="button" class="mat-clear-btn" id="mat-clear-top" hidden>' + T('선택 해제 ✕', '選択解除 ✕') + '</button>' +
        '</div>' +
        '<div class="legend mat-legend" id="mat-legend"></div>' +
        '<div class="mat-bars" id="mat-bars"></div>' +
        '<div class="mat-detail" id="mat-detail" hidden></div>' +
      '</div>' +
      '<div class="mat-tbl-head">' +
        '<div class="mat-tbl-title"><h3>' + T('79개사 잔존만기 구조', '79社の残存満期構造') + '</h3><span class="result-count" id="mat-count"></span><span class="mat-sort-hint" id="mat-sort-hint" aria-live="polite" hidden></span></div>' +
        '<div class="mat-tbl-tools">' +
          '<div class="mat-search"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="2.4" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
          '<input id="mat-q" type="search" placeholder="' + T('은행명 검색', '銀行名検索') + '" aria-label="' + T('만기구조 은행명 검색', '満期構造の銀行名検索') + '"></div>' +
          '<div class="chips mat-filters" id="mat-filters" role="group" aria-label="' + T('표 필터', '表のフィルター') + '">' +
            '<button type="button" class="chip" data-mat-filter="all" aria-pressed="true">' + T('전체 79', '全体79') + '</button>' +
            '<button type="button" class="chip" data-mat-filter="top10" aria-pressed="false">' + T('상위 10', '上位10') + '</button>' +
            '<button type="button" class="chip" data-mat-filter="m3-40" aria-pressed="false" title="' + T('예수금 중 3개월 이하 비중 40% 이상', '預金のうち3か月以下比重40％以上') + '">' + T('3개월 40%↑', '3か月40％↑') + '</button>' +
          '</div>' +
          '<div class="chips mat-filters mat-sortchips" id="mat-sortchips" role="group" aria-label="' + T('표 정렬', '表の並び替え') + '">' +
            '<button type="button" class="chip" data-mat-assetsort="1" aria-pressed="false" title="' + T('총자산(2026.09.30 공시) 내림차순으로 정렬합니다', '総資産（2026.09.30開示）の降順で並び替えます') + '">' + T('자산 상위순', '総資産上位順') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="mat-twrap"><table id="mat-table"><thead id="mat-thead"></thead><tbody id="mat-tbody"></tbody></table></div>' +
      '<p class="tbl-note">' + T('※ 저축은행중앙회 소비자포털 통일경영공시(2026.09.30) 「자금의 조달 및 운용현황 ⑵ 만기구조」 원문 · 단위 억원. 공시표는 누적 기준이며 구간(3~6개월 등)은 누적값 차감, 1년 초과 = 합계 − 1년 이하로 계산했습니다. 대출금·GAP의 1년 초과는 정상·요주의 장기 만기((3년 이하−1년 이하)+3년 초과)와 원공시 고정이하 분류자산(만기 미분류 C)을 나눠 표시하며, 합계·비중 분모는 원공시 총액입니다. 이 표는 계약 만기 기준 잔존만기 구조이며 계약 만기 현금흐름·유동성비율이 아닙니다. 비중은 합계 대비 비율입니다. 한성은 공시 원문 누적 불일치로 확인 불가·업권 합계 제외, 대원은 대출금 행 공란으로 대출금·GAP 확인 불가. 부림은 원공시 백만원을 억원으로 환산. 정정 반영: 금화·라인(만기구조 변동 없음), 상상인플러스(1차 수정공시 운용·조달).',
        '※ 貯蓄銀行中央会の消費者ポータル統一経営開示（2026.09.30）「資金の調達及び運用状況 ⑵ 満期構造」原文・単位は億ウォン。開示表は累積基準で、区分（3〜6か月など）は累積値の差引き、1年超＝合計−1年以下で計算しました。比重は合計に対する比率です。ハンソンは開示原文の累積不整合により確認不可・業界合計から除外、デウォンは貸出金の行が空欄のため貸出金・GAPは確認不可。プリムは原文の百万ウォンを億ウォンに換算。訂正反映：クムファ・ライン（満期構造の変動なし）、サンサンインプラス（第1次修正開示の運用・調達）。') + '</p>' +
      '<div class="mat-tip" id="mat-tip" hidden></div>';
  }

  function paint() {
    ROOT = document.getElementById('maturity-desk');
    if (!ROOT) return false;
    ROOT.innerHTML = skeleton();
    tipEl = document.getElementById('mat-tip');
    chartSig = '';
    builtLang = langKey();
    /* v122: 기준 저축은행이 설정돼 있고 사용자가 아직 직접 고르지 않았다면 기본 선택 은행으로 반영 */
    if (!userPicked) syncRefSelection(myBankName(), false);
    var selA = document.getElementById('mat-sel-a'), selB = document.getElementById('mat-sel-b');
    if (selA) selA.addEventListener('change', function () { userPicked = true; S.a = this.value || ''; if (S.a === S.b) S.b = ''; hideTip(); renderSelects(); renderChart(true); renderDetail(); renderTable(); updateClearTop(); });
    if (selB) selB.addEventListener('change', function () { userPicked = true; S.b = this.value || ''; if (S.b === S.a) S.a = ''; hideTip(); renderSelects(); renderChart(true); renderDetail(); renderTable(); updateClearTop(); });
    var q = document.getElementById('mat-q');
    if (q) q.addEventListener('input', function () { S.q = this.value || ''; renderTable(); });
    renderControls(); renderCards(); renderKpi(); renderChart(true); renderDetail(); renderTable(); renderSelects(); updateClearTop();
    myBankApply(ROOT);
    /* v125: 아코디언을 펼치거나 창 폭이 바뀌면 픽셀 기준 라벨을 다시 계산합니다. */
    if (barsRO) { try { barsRO.disconnect(); } catch (e) {} barsRO = null; }
    if (window.ResizeObserver) {
      var bEl = document.getElementById('mat-bars');
      if (bEl) {
        barsRO = new ResizeObserver(function () { if (mounted && D && bEl.clientWidth > 0) updateBars(); });
        barsRO.observe(bEl);
      }
    }
    return true;
  }

  function onClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var b;
    if ((b = t.closest('[data-mat-target]'))) { setTarget(b.getAttribute('data-mat-target')); return; }
    if ((b = t.closest('[data-mat-basis]'))) { setBasis(b.getAttribute('data-mat-basis')); return; }
    if ((b = t.closest('[data-mat-unit]'))) { setUnit(b.getAttribute('data-mat-unit')); return; }
    if ((b = t.closest('[data-mat-bucket]'))) { setBucket(parseInt(b.getAttribute('data-mat-bucket'), 10)); return; }
    if ((b = t.closest('.mat-seg'))) { var bi = parseInt(b.getAttribute('data-b'), 10); if (bi !== 4) setBucket(bi); showTipAt(b); return; }
    if ((b = t.closest('[data-mat-filter]'))) { S.filter = b.getAttribute('data-mat-filter'); renderTable(); return; }
    if ((b = t.closest('[data-mat-assetsort]'))) { toggleAssetSort(); return; }
    if ((b = t.closest('[data-mat-sort]'))) {
      var col = parseInt(b.getAttribute('data-mat-sort'), 10);
      var cur = (S.sortKey == null) ? S.bucket : S.sortKey;
      if (cur === col) S.sortDir = -S.sortDir; else { S.sortDir = -1; S.sortKey = col; }
      if (col === -1 && cur !== -1) S.sortDir = 1;
      renderTable(); return;
    }
    if ((b = t.closest('#mat-clear-top')) || (b = t.closest('#mat-clear-det'))) { clearBanks(); return; }
    if ((b = t.closest('#mat-tbody tr[data-s]'))) { selectBank(b.getAttribute('data-s')); return; }
  }

  function onOver(e) {
    var seg = e.target && e.target.closest ? e.target.closest('.mat-seg') : null;
    if (seg) { showTipAt(seg); }
  }
  function onOut(e) {
    var seg = e.target && e.target.closest ? e.target.closest('.mat-seg') : null;
    if (seg && (!e.relatedTarget || !(e.relatedTarget.closest && e.relatedTarget.closest('.mat-seg')))) hideTip();
  }

  /* ---------- 로드·마운트 ---------- */
  function mount() {
    if (mounted) return Promise.resolve(window.MaturityDesk);
    if (loadP) return loadP;
    loadP = fetch(DATA_URL, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (d) {
      D = d; META = d.meta; AGG = d.agg; BANKS = d.banks || [];
      BY = {}; BANKS.forEach(function (b) { BY[b.s] = b; });
      AGG_S = { dep: AGG.dep.v, loan: AGG.loan.v, gap: AGG.gap.v, gapDep: AGG.gap.dep };
      ROOT = document.getElementById('maturity-desk');
      if (!ROOT) throw new Error('no-root');
      if (!ROOT.getAttribute('data-mat-bound')) {
        ROOT.setAttribute('data-mat-bound', '1');
        ROOT.addEventListener('click', onClick);
        ROOT.addEventListener('mouseover', onOver);
        ROOT.addEventListener('mouseout', onOut);
        ROOT.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          var tr = e.target && e.target.closest ? e.target.closest('#mat-tbody tr[data-s]') : null;
          if (tr) { e.preventDefault(); selectBank(tr.getAttribute('data-s')); }
        });
        document.addEventListener('click', function (e) {
          if (!(e.target && e.target.closest && e.target.closest('.mat-seg'))) hideTip();
        });
        document.addEventListener('click', function (e) {
          var lb = e.target && e.target.closest ? e.target.closest('.lang-btn') : null;
          if (lb) setTimeout(function () { if (mounted && builtLang !== langKey()) paint(); }, 40);
        });
        /* v122: 상단 '내 기준 저축은행' 변경·해제 → 만기구조에 즉시 반영 */
        document.addEventListener('sb:mybank', onMyBankEvent);
        /* v122: 79개사 데이터(SB79)가 늦게 들어오면 총자산 정렬용 값을 채우고 표를 다시 그린다 */
        document.addEventListener('sb-banks79', function () {
          if (!loadAssetsFromSB79()) return;
          if (mounted && D) renderTable();
        });
      }
      if (typeof window.__sbRegisterTipCleanup === 'function') window.__sbRegisterTipCleanup(hideTip);
      mounted = true;
      loadAssetsFromSB79();
      paint();
      return window.MaturityDesk;
    }).catch(function (err) {
      loadP = null;
      ROOT = document.getElementById('maturity-desk');
      if (ROOT) ROOT.innerHTML = '<p class="sec-desc" style="padding:24px 0;color:#475569;font-weight:600">만기구조 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>';
      throw err;
    });
    return loadP;
  }

  function show() {
    if (!mounted) return mount();
    if (builtLang !== langKey()) paint();
    else { renderChart(false); }
    return Promise.resolve(window.MaturityDesk);
  }

  window.MaturityDesk = { mount: mount, show: show, _state: S, _data: function () { return D; },
    _debug: function () { return { a: S.a, b: S.b, picked: userPicked, ref: myBankName() }; } };
})();
