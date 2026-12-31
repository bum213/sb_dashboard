/* 모두의 저축은행 — 준법감시 (Compliance Intelligence) 2단계
 * -----------------------------------------------------------------------------
 * · 준법감시 탭의 2단계 세그먼트(⑥ 업무별 교차 탐색 · ⑦ 법령해석·비조치의견서 · ⑧ 신·구 조문 비교)를
 *   처음 열 때 compliance-desk.js 가 이 스크립트를 지연 로딩합니다.
 * · 데이터(/compliance-phase2.json)는 2단계 세그먼트를 처음 열 때 1회만 fetch 해 메모리에 캐시합니다.
 * · 조문·제재사례 본문은 /compliance-data.json(articleId·sanctionId)을 참조만 하며 중복 저장하지 않습니다.
 * · 원문 출처: better.fsc.go.kr(금융위 법령해석·비조치의견서), law.go.kr(신구조문대비표·제정·개정이유)
 * · Zero-Data: 내부 문서 업로드·고객정보 수집·외부 AI 호출 없음.
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.ComplianceP2) return;

  var DATA_URL = '/compliance-phase2.json';
  var FAMILY_SHORT = { shbsb: '상호저축은행법', fscpa: '금소법', cia: '신용정보법', fscgov: '지배구조법' };
  var FAMILY_LABEL = { shbsb: '상호저축은행법', fscpa: '금융소비자 보호에 관한 법률', cia: '신용정보의 이용 및 보호에 관한 법률', fscgov: '금융회사의 지배구조에 관한 법률' };
  var TIER_LABEL = { law: '법률', decree: '시행령', rule: '감독규정', regulation: '감독규정', detail: '시행세칙' };
  var KIND_CLASS = { '법령해석': 'law', '비조치의견서': 'purple' };

  var api = null;
  var C = null;          // compliance-data.json 인덱스
  var P2 = null;         // compliance-phase2.json
  var p2Promise = null;
  var idx = null;        // phase2 인덱스
  var state = {
    seg: null,
    panel: null,
    modalOpen: false,
    bodyScrollY: 0,
    cross: { area: 'loan', family: 'all', artMore: 10, snMore: 4, inMore: 3 },
    interp: { q: '', kind: 'all', family: 'all', limit: 12 },
    amend: { id: 'am-shbsb-law-2024', articleNo: null, mobileTier: 'new' }
  };

  /* ---------- 유틸 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function stripTags(s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, ''); }
  function oneLine(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function fmtDate(iso) { return iso ? String(iso).replace(/-/g, '.') : '미확인'; }
  function qs(sel, ctx) { return (ctx || state.panel).querySelector(sel); }
  function qsa(sel, ctx) { return Array.prototype.slice.call((ctx || state.panel).querySelectorAll(sel)); }
  function debounce(fn, ms) {
    var t = 0;
    return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 120); };
  }
  function toast(msg) { if (api && api.toast) api.toast(msg); }

  /* 가로 스크롤 칩 바(.cd-chips)의 scrollLeft를 재렌더링 전후로 보존합니다.
     예) ⑥ 업무별 교차 탐색에서 업무 영역·법령 필터 칩을 오른쪽으로 밀어 놓고 뒤쪽 칩을 눌러도 맨 앞(0)으로 튀지 않게.
     컨테이너는 aria-label 로 구분합니다(업무 영역 선택 · 법령 가족 필터 · 회신 구분 필터 · 관련 법령 필터 · 변경 조문 선택). */
  function captureChipScroll(panel) {
    var map = {};
    if (!panel) return map;
    var nodes = panel.querySelectorAll('.cd-chips');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('aria-label') || ('#' + i);
      map[key] = nodes[i].scrollLeft;
    }
    return map;
  }
  function restoreChipScroll(panel, map) {
    if (!panel || !map) return;
    var nodes = panel.querySelectorAll('.cd-chips');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('aria-label') || ('#' + i);
      if (map[key] > 0) nodes[i].scrollLeft = map[key];
    }
  }
  function keepChipScroll(panel, map) {
    restoreChipScroll(panel, map);
    /* 글꼴·일본어 번역 등으로 폭이 바뀐 뒤에도 한 번 더 맞춥니다. */
    if (window.requestAnimationFrame) window.requestAnimationFrame(function () { restoreChipScroll(panel, map); });
  }

  /* ---------- 코어 데이터(compliance-data.json) 인덱스 ---------- */
  function initCore() {
    if (C) return;
    var d = api.getData();
    C = { data: d, byId: {}, lawById: {}, sById: {} };
    (d.laws || []).forEach(function (l) { C.lawById[l.id] = l; });
    (d.articles || []).forEach(function (a) { C.byId[a.id] = a; });
    (d.sanctions || []).forEach(function (s) { C.sById[s.id] = s; });
  }
  function lawShort(lid) {
    var l = C.lawById[lid];
    return l ? l.shortName : lid;
  }
  function lawFamily(lid) {
    var l = C.lawById[lid];
    return l ? l.family : '';
  }
  function artLabel(a) { return a.articleNo + (a.title ? ' ' + a.title : ''); }

  /* ---------- 2단계 데이터 로드 (1회 fetch + 메모리 캐시) ---------- */
  function loadP2() {
    if (P2) return Promise.resolve(P2);
    if (p2Promise) return p2Promise;
    p2Promise = fetch(DATA_URL, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      P2 = d;
      indexP2(d);
      return d;
    }).catch(function (e) {
      p2Promise = null;
      throw e;
    });
    return p2Promise;
  }
  function indexP2(d) {
    idx = { area: {}, interp: {}, amend: {}, interpList: d.interpretations || [], amendList: d.amendments || [], areaList: d.workAreas || [] };
    idx.areaList.forEach(function (a) { idx.area[a.id] = a; });
    idx.interpList.forEach(function (x) { idx.interp[x.id] = x; });
    idx.amendList.forEach(function (x) { idx.amend[x.id] = x; });
    if (!idx.amend[state.amend.id] && idx.amendList.length) state.amend.id = idx.amendList[0].id;
    if (!idx.area[state.cross.area] && idx.areaList.length) state.cross.area = idx.areaList[0].id;
  }

  /* ---------- 스타일 (지연 주입) ---------- */
  var CSS = `
  .p2-wrap *{box-sizing:border-box}
  .p2-wrap{line-height:1.6}
  .p2-badge{font-size:11.5px; font-weight:800; letter-spacing:.02em; color:#1d4ed8; border:1px solid #bfdbfe; background:#eff6ff; border-radius:999px; padding:2px 9px; line-height:1.4; white-space:nowrap}
  .p2-card{background:#fff; border:1px solid var(--cd-line,#dbe3ef); border-radius:18px; box-shadow:0 6px 20px rgba(18,38,78,.08); padding:20px 22px; margin-bottom:16px; min-width:0; max-width:100%}
  .p2-card h3{margin:0}
  .p2-h3{font-size:17.5px; font-weight:800; letter-spacing:-.015em; color:#0f172a; line-height:1.35; display:flex; align-items:center; gap:8px; flex-wrap:wrap}
  .p2-num{display:inline-flex; align-items:center; justify-content:center; width:25px; height:25px; border-radius:8px; background:#12264e; color:#fff; font-size:13px; font-weight:800; flex:0 0 auto}
  .p2-sub{font-size:13px; color:#475569; font-weight:600; line-height:1.65; margin:5px 0 0; word-break:keep-all}
  .p2-summary{background:#f8fbff; border:1.5px solid #bfdbfe; border-radius:16px; padding:14px 16px; margin-bottom:12px; min-width:0}
  .p2-summary .name{font-size:16.5px; font-weight:800; color:#12264e; line-height:1.4; display:flex; gap:8px; align-items:center; flex-wrap:wrap}
  .p2-summary .desc{font-size:13px; color:#334155; line-height:1.65; margin:5px 0 0; word-break:keep-all}
  .p2-stats{display:flex; gap:6px; flex-wrap:wrap; margin-top:9px; align-items:center}
  .p2-stat{display:inline-flex; align-items:center; gap:4px; font-size:12px; font-weight:800; color:#334155; background:#fff; border:1px solid #dbe3ef; border-radius:999px; padding:4px 9px; line-height:1.3; white-space:nowrap}
  .p2-articles{display:flex; flex-direction:column; gap:10px}
  .p2-art{background:#fff; border:1px solid #dbe3ef; border-radius:14px; padding:13px 14px; min-width:0}
  .p2-art .top{display:flex; gap:5px; align-items:center; flex-wrap:wrap; margin-bottom:4px}
  .p2-art .title{font-size:15px; font-weight:800; color:#12264e; line-height:1.45; margin:0; word-break:keep-all}
  .p2-art .title button{appearance:none; border:0; background:none; padding:0; font:inherit; color:inherit; cursor:pointer; text-align:left}
  .p2-art .title button:hover{text-decoration:underline}
  .p2-snip{font-size:13px; color:#334155; line-height:1.62; margin:5px 0 0; word-break:keep-all}
  .p2-clamp2{display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; word-break:keep-all}
  .p2-clamp3{display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; word-break:keep-all}
  .p2-chiprow{display:flex; gap:5px; flex-wrap:wrap; margin-top:8px; align-items:center; min-width:0}
  .p2-actions{display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; align-items:center; min-width:0; max-width:100%}
  .p2-actions > *{min-width:0; max-width:100%}
  .p2-more{display:flex; justify-content:center; margin-top:12px}
  .p2-sec-h{display:flex; gap:8px; align-items:center; justify-content:space-between; flex-wrap:wrap; margin:0 0 10px}
  .p2-sec-h .t{font-size:15.5px; font-weight:800; color:#12264e; line-height:1.4; margin:0; display:flex; gap:6px; align-items:center; flex-wrap:wrap}
  .p2-sec-h .c{font-size:12px; font-weight:800; color:#64748b; white-space:nowrap}
  .p2-mini-list{display:flex; flex-direction:column; gap:8px}
  .p2-mini{display:block; width:100%; min-width:0; text-align:left; appearance:none; cursor:pointer; font:inherit; background:#f8fafc; border:1px solid #dbe3ef; border-radius:12px; padding:10px 12px; color:#0f172a}
  .p2-mini:hover{border-color:#93c5fd; background:#f0f7ff}
  .p2-mini .mt{display:flex; gap:6px; align-items:center; flex-wrap:wrap; font-size:12px; font-weight:700; color:#64748b}
  .p2-mini .mm{font-size:13.5px; font-weight:800; line-height:1.5; margin-top:2px; word-break:keep-all}
  .p2-mini .md{font-size:12.5px; color:#475569; line-height:1.55; margin-top:3px; word-break:keep-all}
  .p2-filter{display:flex; flex-direction:column; gap:8px; margin-bottom:12px; min-width:0}
  .p2-filter input[type=search]{width:100%; min-width:0; height:46px; border:1.5px solid #cbd5e1; border-radius:12px; padding:0 13px; font:inherit; font-size:15.5px; font-weight:700; color:#0f172a; background:#fff}
  .p2-filter input[type=search]:focus{outline:3px solid #bfdbfe; outline-offset:1px; border-color:#1d4ed8}
  .p2-filter-row{display:flex; gap:8px; align-items:center; flex-wrap:wrap; min-width:0}
  .p2-count{font-size:12.5px; font-weight:700; color:#64748b; white-space:nowrap}
  .p2-vers{display:block; width:100%; min-width:0; font-size:12px; font-weight:700; color:#64748b; line-height:1.55; word-break:keep-all; overflow-wrap:anywhere; white-space:normal; margin-top:2px}
  .p2-res{min-width:0; background:#fff; border:1px solid #dbe3ef; border-radius:16px; padding:14px 16px; box-shadow:0 2px 8px rgba(18,38,78,.05); margin-bottom:10px}
  .p2-res-top{display:flex; gap:6px; align-items:center; flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; margin-bottom:5px; max-width:100%}
  .p2-res-top::-webkit-scrollbar{display:none}
  .p2-res-top .cd-tag{flex:0 0 auto}
  .p2-res-title{font-size:15.5px; font-weight:800; color:#12264e; line-height:1.45; margin:0; word-break:keep-all}
  .p2-res-title button{appearance:none; border:0; background:none; padding:0; font:inherit; color:inherit; cursor:pointer; text-align:left}
  .p2-res-title button:hover{text-decoration:underline}
  .p2-tag-purple{background:#f3e8ff; color:#6b21a8}
  .p2-tag-law{background:#dbeafe; color:#1e40af}
  .p2-select{width:100%; max-width:100%; min-width:0; height:44px; border:1.5px solid #cbd5e1; border-radius:11px; padding:0 10px; font:inherit; font-size:13.5px; font-weight:800; color:#12264e; background:#fff; text-overflow:ellipsis}
  .p2-label{font-size:12.5px; font-weight:800; color:#475569; line-height:1.4; display:block; margin-bottom:4px}
  .p2-meta{display:flex; gap:6px; flex-wrap:wrap; align-items:center; font-size:12.5px; font-weight:700; color:#475569; margin:6px 0 0; line-height:1.55}
  .p2-meter{margin:0 0 12px}
  .p2-meter summary{list-style:none; cursor:pointer; font-size:12.5px; font-weight:800; color:#1d4ed8; padding:2px 0; -webkit-tap-highlight-color:transparent}
  .p2-meter summary::-webkit-details-marker{display:none}
  .p2-reason{font-size:13px; line-height:1.65; color:#334155; white-space:pre-wrap; word-break:keep-all; background:#f8fafc; border:1px solid #dbe3ef; border-radius:12px; padding:11px 13px; margin-top:8px}
  .p2-note{font-size:12.5px; line-height:1.6; color:#475569; background:#f8fafc; border:1px dashed #cbd5e1; border-radius:11px; padding:9px 11px; margin:8px 0 0; word-break:keep-all}
  .p2-diff-tabs{display:none; gap:4px; margin:0 0 10px; background:#edf1f7; border-radius:12px; padding:4px}
  .p2-diff-tabs button{flex:1 1 0; min-width:0; appearance:none; border:0; background:transparent; cursor:pointer; font:inherit; font-size:13px; font-weight:800; color:#475569; border-radius:9px; padding:8px 4px; line-height:1.2}
  .p2-diff-tabs button[aria-pressed="true"]{background:#12264e; color:#fff}
  .p2-diff-grid{display:grid; grid-template-columns:1fr 1fr; gap:12px; align-items:start}
  .p2-diff-col{min-width:0; background:#f8fafc; border:1px solid #dbe3ef; border-radius:14px; padding:11px 12px}
  .p2-diff-col.old{border-top:4px solid #dc2626}
  .p2-diff-col.new{border-top:4px solid #16a34a}
  .p2-diff-col-h{display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:13px; font-weight:800; color:#12264e; margin:0 1px 8px}
  .p2-diff-col-h .lab{font-size:11.5px; font-weight:800; border-radius:999px; padding:2px 8px; line-height:1.35; white-space:nowrap}
  .p2-diff-col.old .lab{background:#fee2e2; color:#991b1b}
  .p2-diff-col.new .lab{background:#dcfce7; color:#166534}
  .p2-row{background:#fff; border:1px solid #dbe3ef; border-radius:11px; padding:9px 10px; margin-bottom:8px; min-width:0}
  .p2-row:last-child{margin-bottom:0}
  .p2-row .rk{display:inline-block; font-size:11px; font-weight:800; border-radius:6px; padding:1px 6px; margin-bottom:4px; line-height:1.4}
  .p2-row .rk.changed{background:#eef2ff; color:#3730a3}
  .p2-row .rk.added{background:#dcfce7; color:#166534}
  .p2-row .rk.deleted{background:#fee2e2; color:#991b1b}
  .p2-diff-text{font-size:13px; line-height:1.65; color:#1e293b; white-space:pre-wrap; word-break:keep-all; margin:0}
  .p2-diff-empty{font-size:12.5px; font-weight:700; color:#94a3b8; padding:4px 2px; margin:0}
  del.p2-del{background:#fee2e2; color:#991b1b; text-decoration:line-through; text-decoration-thickness:1.5px; border-radius:3px; padding:0 1px}
  ins.p2-ins{background:#dcfce7; color:#166534; text-decoration:none; font-weight:800; border-radius:3px; padding:0 1px}
  .p2-legend{display:flex; gap:10px; flex-wrap:wrap; align-items:center; font-size:12px; font-weight:700; color:#475569; margin:0 0 10px}
  .p2-legend del.p2-del, .p2-legend ins.p2-ins{font-size:12px; padding:1px 5px}
  /* 모달 (기존 #cd-modal-host · .cd-modal 스타일 재사용) */
  .p2-mh{display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:4px}
  .p2-qa{margin:0 0 12px}
  .p2-qa .ql{font-size:12.5px; font-weight:800; color:#1d4ed8; letter-spacing:.01em; margin:0 0 4px; display:flex; align-items:center; gap:5px}
  .p2-qa.ans .ql{color:#166534}
  .p2-qa.why .ql{color:#6b21a8}
  .p2-qa .qb{font-size:13.5px; line-height:1.68; color:#1e293b; white-space:pre-wrap; word-break:keep-all; background:#f8fafc; border:1px solid #dbe3ef; border-radius:12px; padding:11px 13px; margin:0}
  .p2-kv{display:grid; grid-template-columns:84px 1fr; gap:5px 10px; font-size:13px; margin:8px 0 12px}
  .p2-kv dt{font-weight:800; color:#64748b; margin:0}
  .p2-kv dd{margin:0; font-weight:600; color:#1e293b; line-height:1.55; word-break:keep-all}
  .p2-linkchips{display:flex; gap:6px; flex-wrap:wrap; margin-top:6px}
  .p2-linkchip{appearance:none; cursor:pointer; font:inherit; font-size:12.5px; font-weight:700; color:#12264e; background:#fff; border:1px solid #cbd5e1; border-radius:9px; padding:6px 10px; line-height:1.3; text-align:left; -webkit-tap-highlight-color:transparent}
  .p2-linkchip:hover{border-color:#1d4ed8; background:#eff6ff}
  .p2-linkchip.static{cursor:default; color:#475569; background:#f8fafc}
  .p2-loading{padding:24px 0; font-size:14px; font-weight:700; color:#475569; margin:0}
  .p2-error{padding:6px 0 2px}
  @media (max-width:720px){
    .p2-card{padding:16px 15px; border-radius:16px; margin-bottom:14px}
    .p2-summary{padding:13px 13px}
    .p2-art{padding:12px 12px}
    .p2-res{padding:13px 13px}
    .p2-diff-tabs{display:flex}
    .p2-diff-grid{display:block}
    .p2-diff-grid[data-active-tier="old"] .p2-diff-col.new{display:none}
    .p2-diff-grid[data-active-tier="new"] .p2-diff-col.old{display:none}
    .p2-kv{grid-template-columns:74px 1fr}
    .p2-h3{font-size:16px}
  }
  html[lang="ja"] .p2-h3, html[lang="ja"] .p2-sub, html[lang="ja"] .p2-art .title, html[lang="ja"] .p2-snip,
  html[lang="ja"] .p2-res-title, html[lang="ja"] .p2-summary .name, html[lang="ja"] .p2-summary .desc,
  html[lang="ja"] .p2-mini .mm, html[lang="ja"] .p2-mini .md, html[lang="ja"] .p2-qa .qb,
  html[lang="ja"] .p2-diff-text, html[lang="ja"] .p2-note, html[lang="ja"] .p2-reason{word-break:normal; overflow-wrap:anywhere}
  html[lang="ja"] .p2-badge{letter-spacing:-.02em}
  `;
  function injectCSS() {
    if (document.getElementById('compliance-p2-css')) return;
    var st = document.createElement('style');
    st.id = 'compliance-p2-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------- 공통 조각 ---------- */
  function chipRow(items, max) {
    max = max || 2;
    var list = (items || []).filter(Boolean);
    if (!list.length) return '';
    var shown = list.slice(0, max).map(function (t) {
      return '<span class="cd-tag gray">' + esc(t) + '</span>';
    }).join('');
    var rest = list.length - Math.min(max, list.length);
    return '<div class="p2-chiprow">' + shown + (rest > 0 ? '<span class="cd-tag gray" title="' + esc(list.slice(max).join(', ')) + '">+' + rest + '</span>' : '') + '</div>';
  }
  function topicLabels(a) {
    return (a.topics || []).map(function (t) { return (C.data.topics && C.data.topics[t]) || t; });
  }

  /* =========================================================
     ⑥ 업무별 교차 탐색 (Cross-Law Explorer)
     ========================================================= */
  function renderCross(panel) {
    var a = idx.area[state.cross.area] || idx.areaList[0];
    if (!a) { panel.innerHTML = '<div class="p2-card"><p class="p2-loading">업무 영역 데이터가 없습니다.</p></div>'; return; }
    var chipScroll = captureChipScroll(panel);
    var fam = state.cross.family;
    var arts = a.articleIds.map(function (id) { return C.byId[id]; }).filter(Boolean);
    var famCounts = a.familyCounts || {};
    var famOrder = ['shbsb', 'fscpa', 'cia'].filter(function (f) { return famCounts[f]; });
    var filtered = fam === 'all' ? arts : arts.filter(function (x) { return lawFamily(x.lawId) === fam; });

    var html = '<div class="p2-wrap">';
    html += '<section class="p2-card">' +
      '<div class="p2-h3"><span class="p2-num">⑥</span>업무별 교차 탐색 <span class="p2-badge">Cross-Law Explorer</span></div>' +
      '<p class="p2-sub">' + esc('저축은행 실무 업무 영역을 고르면 상호저축은행법 ↔ 금소법 ↔ 신용정보법 및 하위법령의 관련 조문과 연결된 제재사례·법령해석을 한 화면에 모아 봅니다. 조문·제재사례는 기존 준법감시 데이터와 articleId로 연결해 중복 저장하지 않습니다.') + '</p>' +
      '<div class="cd-chips" role="group" aria-label="업무 영역 선택" style="margin-top:12px">' +
        idx.areaList.map(function (x) {
          return '<button type="button" class="cd-chip" data-p2="cross-area" data-area="' + esc(x.id) + '" aria-pressed="' + (x.id === a.id ? 'true' : 'false') + '">' +
            esc(x.icon + ' ' + x.short) + '<span class="cnt">' + x.articleIds.length + '</span></button>';
        }).join('') +
      '</div>' +
      '<div class="p2-summary">' +
        '<div class="name"><span>' + esc(a.icon) + '</span>' + esc(a.name) + '</div>' +
        '<p class="desc">' + esc(a.desc) + '</p>' +
        '<div class="p2-stats">' +
          '<span class="p2-stat">📚 조문 ' + arts.length + '</span>' +
          '<span class="p2-stat">⚖️ 제재사례 ' + a.sanctionIds.length + '</span>' +
          '<span class="p2-stat">💬 법령해석·비조치 ' + a.interpIds.length + '</span>' +
        '</div>' +
      '</div>';

    if (famOrder.length > 1) {
      html += '<div class="cd-chips" role="group" aria-label="법령 가족 필터">' +
        '<button type="button" class="cd-chip" data-p2="cross-family" data-family="all" aria-pressed="' + (fam === 'all' ? 'true' : 'false') + '">전체 법령<span class="cnt">' + arts.length + '</span></button>' +
        famOrder.map(function (f) {
          return '<button type="button" class="cd-chip" data-p2="cross-family" data-family="' + f + '" aria-pressed="' + (fam === f ? 'true' : 'false') + '">' +
            esc(FAMILY_SHORT[f] || f) + '<span class="cnt">' + famCounts[f] + '</span></button>';
        }).join('') +
      '</div>';
    }
    html += '</section>';

    /* 조문 */
    var shownArts = filtered.slice(0, state.cross.artMore);
    html += '<section class="p2-card">' +
      '<div class="p2-sec-h"><h3 class="t">📚 관련 조문 <span class="c">' + filtered.length + '개</span></h3>' +
      (filtered.length ? '<span class="p2-count">' + esc(fam === 'all' ? '3법 통합 · 법령별' : (FAMILY_SHORT[fam] || fam)) + '</span>' : '') + '</div>' +
      '<div class="p2-articles">' +
        (shownArts.length ? shownArts.map(articleCardHtml).join('') : '<p class="p2-diff-empty">이 법령 가족에 해당하는 조문이 없습니다.</p>') +
      '</div>' +
      (filtered.length > state.cross.artMore ?
        '<div class="p2-more"><button type="button" class="cd-btn blue" data-p2="cross-more-arts">조문 더 보기 (' + (filtered.length - state.cross.artMore) + '개)</button></div>' : '') +
      '</section>';

    /* 연결 제재사례 */
    var snIds = a.sanctionIds;
    var shownSn = snIds.slice(0, state.cross.snMore);
    html += '<section class="p2-card">' +
      '<div class="p2-sec-h"><h3 class="t">⚖️ 연결된 제재사례 <span class="c">' + snIds.length + '건</span></h3>' +
        (snIds.length ? '<span class="p2-count">최신 제재조치일 순</span>' : '') + '</div>' +
      (shownSn.length ? '<div class="p2-mini-list">' + shownSn.map(function (sid) {
        var s = C.sById[sid]; if (!s) return '';
        return '<button type="button" class="p2-mini" data-p2="open-sanction" data-id="' + esc(sid) + '">' +
          '<div class="mt"><span class="cd-tag orange">' + esc(s.sanctionDate) + '</span><span class="mybank-label" data-mybank-name="' + esc(s.company) + '">' + esc(s.company) + '</span></div>' +
          '<div class="mm p2-clamp2">' + esc(oneLine(s.summary)) + '</div>' +
          '<div class="md p2-clamp2">' + esc((s.types || []).join(' · ')) + '</div>' +
        '</button>';
      }).join('') + '</div>' : '<p class="p2-diff-empty">이 업무 영역에 직접 연결된 제재사례가 없습니다.</p>') +
      (snIds.length > state.cross.snMore ?
        '<div class="p2-more"><button type="button" class="cd-btn ghost" data-p2="cross-more-sn">제재사례 더 보기 (' + (snIds.length - state.cross.snMore) + '건)</button></div>' : '') +
      '</section>';

    /* 관련 법령해석·비조치 */
    var inIds = a.interpIds;
    var shownIn = inIds.slice(0, state.cross.inMore);
    html += '<section class="p2-card">' +
      '<div class="p2-sec-h"><h3 class="t">💬 관련 법령해석·비조치 <span class="c">' + inIds.length + '건</span></h3>' +
        '<button type="button" class="cd-btn ghost sm" data-p2="goto-interp">⑦에서 전체 보기</button></div>' +
      (shownIn.length ? '<div class="p2-mini-list">' + shownIn.map(function (iid) {
        var it = idx.interp[iid]; if (!it) return '';
        return '<button type="button" class="p2-mini" data-p2="open-interp" data-id="' + esc(iid) + '">' +
          '<div class="mt"><span class="cd-tag ' + (KIND_CLASS[it.kind] || 'gray') + '">' + esc(it.kind) + '</span><span>' + esc(fmtDate(it.replyDate)) + '</span><span>일련번호 ' + esc(it.number || '-') + '</span></div>' +
          '<div class="mm p2-clamp2">' + esc(it.title) + '</div>' +
          '<div class="md p2-clamp2" data-i18n-skip>' + esc(it.summary) + '</div>' +
        '</button>';
      }).join('') + '</div>' : '<p class="p2-diff-empty">이 업무 영역에 태그된 법령해석·비조치의견서가 없습니다.</p>') +
      (inIds.length > state.cross.inMore ?
        '<div class="p2-more"><button type="button" class="cd-btn ghost" data-p2="cross-more-in">더 보기 (' + (inIds.length - state.cross.inMore) + '건)</button></div>' : '') +
      '</section>';

    html += '</div>';
    api.setPanelHtml(panel, html);
    keepChipScroll(panel, chipScroll);
  }

  function articleCardHtml(a) {
    var fam = lawFamily(a.lawId);
    var sn = (C.data.sanctions || []).filter(function (s) {
      return (s.violatedArticleIds || []).indexOf(a.id) >= 0;
    }).length;
    var chips = topicLabels(a);
    if (sn > 0) chips = ['제재 ' + sn + '건'].concat(chips);
    var text = stripTags(a.text || '').replace(/\s+/g, ' ').trim();
    return '<article class="p2-art">' +
      '<div class="top">' +
        '<span class="cd-tag ' + (a.tier === 'regulation' ? 'rule' : a.tier) + '">' + esc(TIER_LABEL[a.tier] || a.tier) + '</span>' +
        '<span class="cd-tag gray">' + esc(lawShort(a.lawId)) + '</span>' +
        '<span class="cd-tag gray">' + esc(FAMILY_SHORT[fam] || fam) + '</span>' +
      '</div>' +
      '<h4 class="title"><button type="button" data-p2="jump-article" data-id="' + esc(a.id) + '">' + esc(artLabel(a)) + '</button></h4>' +
      '<p class="p2-snip p2-clamp3" data-i18n-skip>' + esc(text) + '</p>' +
      chipRow(chips, 2) +
      '<div class="p2-actions">' +
        '<button type="button" class="cd-btn blue sm" data-p2="jump-article" data-id="' + esc(a.id) + '">② 검색에서 보기</button>' +
        (sn > 0 ? '<button type="button" class="cd-btn ghost sm" data-p2="jump-sanctions" data-id="' + esc(a.id) + '">⑤ 관련 제재 ' + sn + '건</button>' : '') +
        '<button type="button" class="cd-btn ghost sm" data-p2="jump-compare" data-family="' + esc(fam) + '" data-id="' + esc(a.id) + '" data-tier="' + esc(a.tier) + '">④ 다단 비교</button>' +
      '</div>' +
    '</article>';
  }

  /* =========================================================
     ⑦ 금융위 법령해석 · 비조치의견서
     ========================================================= */
  function interpMatches(it) {
    var st = state.interp;
    if (st.kind !== 'all' && it.kind !== st.kind) return false;
    if (st.family !== 'all' && (it.lawFamilies || []).indexOf(st.family) < 0) return false;
    var q = st.q.trim().toLowerCase();
    if (!q) return true;
    var hay = [it.title, it.number, it.question, it.answer, it.reason, (it.rawRefs || []).join(' '), it.dept].join(' ').toLowerCase();
    return q.split(/\s+/).filter(Boolean).every(function (t) { return hay.indexOf(t) >= 0; });
  }

  function renderInterp(panel) {
    var st = state.interp;
    var chipScroll = captureChipScroll(panel);
    var all = idx.interpList;
    var counts = { all: all.length, law: 0, op: 0 };
    all.forEach(function (it) { if (it.kind === '법령해석') counts.law++; else counts.op++; });
    var list = all.filter(interpMatches);

    var html = '<div class="p2-wrap">';
    html += '<section class="p2-card">' +
      '<div class="p2-h3"><span class="p2-num">⑦</span>금융위 법령해석·비조치의견서 <span class="p2-badge">FSC Interpretations</span></div>' +
      '<p class="p2-sub">' + esc('금융위원회 금융규제·법령해석포털(better.fsc.go.kr)에 공개된 법령해석·비조치의견서 회신사례 중 저축은행·여신·금소법·신용정보법 관련 사례 ' + all.length + '건을 원문 그대로 정리했습니다. 상세에서 회신일·일련번호·질의 요지·회답·이유와 원문 링크를 확인하고, 관련 조문은 ② 검색으로 바로 이동할 수 있습니다.') + '</p>' +
      '<div class="p2-filter" style="margin-top:12px">' +
        '<input id="p2-interp-q" type="search" autocomplete="off" value="' + esc(st.q) + '" placeholder="제목·질의·회답·일련번호 검색 (예: 자산건전성, 영업구역, 대부채권, 신용정보)" aria-label="법령해석·비조치의견서 검색어">' +
        '<div class="cd-chips" role="group" aria-label="회신 구분 필터">' +
          '<button type="button" class="cd-chip" data-p2="interp-kind" data-kind="all" aria-pressed="' + (st.kind === 'all' ? 'true' : 'false') + '">전체<span class="cnt">' + counts.all + '</span></button>' +
          '<button type="button" class="cd-chip" data-p2="interp-kind" data-kind="법령해석" aria-pressed="' + (st.kind === '법령해석' ? 'true' : 'false') + '">법령해석<span class="cnt">' + counts.law + '</span></button>' +
          '<button type="button" class="cd-chip" data-p2="interp-kind" data-kind="비조치의견서" aria-pressed="' + (st.kind === '비조치의견서' ? 'true' : 'false') + '">비조치의견서<span class="cnt">' + counts.op + '</span></button>' +
        '</div>' +
        '<div class="cd-chips" role="group" aria-label="관련 법령 필터">' +
          [['all', '전체 법령'], ['shbsb', '상호저축은행법'], ['fscpa', '금소법'], ['cia', '신용정보법']].map(function (f) {
            return '<button type="button" class="cd-chip" data-p2="interp-family" data-family="' + f[0] + '" aria-pressed="' + (st.family === f[0] ? 'true' : 'false') + '">' + esc(f[1]) + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
    '</section>';

    html += '<section class="p2-card">' +
      '<div class="p2-sec-h"><h3 class="t">회신사례 목록</h3><span class="p2-count" id="p2-interp-count">' + list.length + '건 · 회신일 최신순</span></div>' +
      '<div id="p2-interp-list">' + interpListHtml(list) + '</div>' +
      (list.length > st.limit ? '<div class="p2-more" id="p2-interp-more"><button type="button" class="cd-btn blue" data-p2="interp-more">더 보기 (' + (list.length - st.limit) + '건)</button></div>' : '') +
      '</section></div>';
    api.setPanelHtml(panel, html);
    keepChipScroll(panel, chipScroll);
  }

  function interpListHtml(list) {
    if (!list.length) return '<p class="p2-diff-empty" style="padding:18px 4px;text-align:center">검색 조건에 맞는 회신사례가 없습니다. 검색어나 필터를 바꿔 보세요.</p>';
    var st = state.interp;
    return list.slice(0, st.limit).map(function (it) {
      var famTags = (it.lawFamilies || []).map(function (f) {
        return '<span class="cd-tag gray">' + esc(FAMILY_SHORT[f] || f) + '</span>';
      }).join('');
      var chips = [];
      (it.rawRefs || []).slice(0, 4).forEach(function (r) { chips.push(r); });
      if (!chips.length) (it.lawFamilies || []).forEach(function (f) { chips.push(FAMILY_LABEL[f] || f); });
      var firstArt = (it.articleIds || [])[0];
      return '<article class="p2-res">' +
        '<div class="p2-res-top">' +
          '<span class="cd-tag ' + (KIND_CLASS[it.kind] || 'gray') + '">' + esc(it.kind) + '</span>' +
          '<span class="cd-tag gray">일련번호 ' + esc(it.number || '-') + '</span>' +
          '<span class="cd-tag gray">회신일 ' + esc(fmtDate(it.replyDate)) + '</span>' + famTags +
        '</div>' +
        '<h4 class="p2-res-title"><button type="button" data-p2="open-interp" data-id="' + esc(it.id) + '">' + esc(it.title) + '</button></h4>' +
        '<p class="p2-snip p2-clamp3" data-i18n-skip>' + esc(it.summary) + '</p>' +
        chipRow(chips, 2) +
        '<div class="p2-actions">' +
          '<button type="button" class="cd-btn blue sm" data-p2="open-interp" data-id="' + esc(it.id) + '">상세 보기</button>' +
          (firstArt ? '<button type="button" class="cd-btn ghost sm" data-p2="jump-article" data-id="' + esc(firstArt) + '">관련 조문 ②</button>' : '') +
          '<a class="cd-btn ghost sm" href="' + esc(it.sourceUrl) + '" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center">원문 ↗</a>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function updateInterpList() {
    if (state.seg !== 'interp' || !state.panel) return;
    var list = idx.interpList.filter(interpMatches);
    var host = qs('#p2-interp-list');
    var count = qs('#p2-interp-count');
    var more = qs('#p2-interp-more');
    if (count) count.textContent = list.length + '건 · 회신일 최신순';
    if (host) api.preserveScroll(function () { host.innerHTML = interpListHtml(list); }, state.panel);
    if (more) {
      if (list.length > state.interp.limit) {
        more.style.display = '';
        more.innerHTML = '<button type="button" class="cd-btn blue" data-p2="interp-more">더 보기 (' + (list.length - state.interp.limit) + '건)</button>';
      } else {
        more.style.display = 'none';
      }
    }
  }
  var debouncedInterp = debounce(function () { updateInterpList(); }, 110);

  /* =========================================================
     ⑧ 신·구 조문 비교 (Amendment Diff)
     ========================================================= */
  function renderAmend(panel) {
    var list = idx.amendList;
    var am = idx.amend[state.amend.id] || list[0];
    if (!am) { panel.innerHTML = '<div class="p2-card"><p class="p2-loading">개정 비교 데이터가 없습니다.</p></div>'; return; }
    var chipScroll = captureChipScroll(panel);
    if (!state.amend.articleNo || !am.articles.some(function (x) { return x.no === state.amend.articleNo; })) {
      state.amend.articleNo = am.articles.length ? am.articles[0].no : null;
    }
    var art = am.articles.filter(function (x) { return x.no === state.amend.articleNo; })[0] || am.articles[0];

    var html = '<div class="p2-wrap">';
    html += '<section class="p2-card">' +
      '<div class="p2-h3"><span class="p2-num">⑧</span>신·구 조문 비교 <span class="p2-badge">Amendment Diff</span></div>' +
      '<p class="p2-sub">' + esc('국가법령정보센터(law.go.kr)에 공개된 신구조문대비표와 제정·개정이유를 기준으로 최근 개정 ' + list.length + '건의 종전 규정과 개정 규정을 나란히 비교합니다. 확인되지 않은 조문은 넣지 않았으며, 각 항목에서 원문 링크를 열 수 있습니다.') + '</p>' +
      '<div style="margin-top:12px">' +
        '<label class="p2-label" for="p2-amend-select">개정 이력 선택 (시행일 최신순)</label>' +
        '<select id="p2-amend-select" class="p2-select" aria-label="개정 이력 선택">' +
          ['shbsb', 'fscpa', 'cia'].map(function (fam) {
            var items = list.filter(function (x) { return x.family === fam; });
            if (!items.length) return '';
            return '<optgroup label="' + esc(FAMILY_LABEL[fam] || fam) + '">' + items.map(function (x) {
              var lab = x.shortName + ' · ' + fmtDate(x.effectiveDate) + ' 시행 (' + (x.amendType || '개정') + ', ' + (x.instrument || '') + ')';
              return '<option value="' + esc(x.id) + '"' + (x.id === am.id ? ' selected' : '') + '>' + esc(lab) + '</option>';
            }).join('') + '</optgroup>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="p2-summary" style="margin-top:12px">' +
        '<div class="name">' + esc(am.shortName) + ' <span class="p2-badge">' + esc(am.amendType || '개정') + '</span></div>' +
        '<div class="p2-meta">' +
          '<span class="cd-tag gray">' + esc(am.instrument || '') + '</span>' +
          '<span>공포 ' + esc(fmtDate(am.promulgationDate)) + '</span><span>·</span>' +
          '<span>시행 ' + esc(fmtDate(am.effectiveDate)) + '</span>' +
        '</div>' +
        (am.summary ? '<p class="desc" data-i18n-skip>' + esc(am.summary) + '</p>' : '') +
        (am.reasonNote ? '<p class="p2-note">' + esc(am.reasonNote) + '</p>' : '') +
        (am.reason ? '<details class="p2-meter"><summary>개정이유 전문 보기 ▾</summary><div class="p2-reason" data-i18n-skip>' + esc(am.reason) + '</div></details>' : '') +
        '<div class="p2-actions">' +
          '<a class="cd-btn ghost sm" href="' + esc(am.sourceUrl) + '" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center">law.go.kr 원문 ↗</a>' +
          '<div class="p2-vers">' + esc(am.oldVersion) + ' → ' + esc(am.newVersion) + '</div>' +
        '</div>' +
      '</div>' +
    '</section>';

    /* 개정 조문 선택 */
    html += '<section class="p2-card">' +
      '<div class="p2-sec-h"><h3 class="t">변경 조문 <span class="c">' + am.articles.length + '개</span></h3></div>' +
      '<div class="cd-chips" role="group" aria-label="변경 조문 선택">' +
        am.articles.map(function (x) {
          return '<button type="button" class="cd-chip" data-p2="amend-art" data-no="' + esc(x.no) + '" aria-pressed="' + (x.no === art.no ? 'true' : 'false') + '">' +
            esc(x.no) + (x.title ? ' ' + esc(x.title) : '') + '</button>';
        }).join('') +
      '</div>';
    if (art) {
      html += '<div class="p2-sec-h" style="margin-top:6px"><h4 class="t" style="font-size:15px">' + esc(art.no) + (art.title ? ' (' + esc(art.title) + ')' : '') + '</h4>' +
        '<span class="p2-count">변경 ' + art.rows.length + '개 항목</span></div>' +
        '<div class="p2-legend"><span>표시:</span><del class="p2-del">삭제된 부분</del><ins class="p2-ins">추가·변경된 부분</ins></div>' +
        '<div class="p2-diff-tabs" role="group" aria-label="종전·개정 탭 전환">' +
          '<button type="button" data-p2="amend-tier" data-tier="old" aria-pressed="' + (state.amend.mobileTier === 'old' ? 'true' : 'false') + '">종전 규정</button>' +
          '<button type="button" data-p2="amend-tier" data-tier="new" aria-pressed="' + (state.amend.mobileTier === 'new' ? 'true' : 'false') + '">개정 규정</button>' +
        '</div>' +
        '<div class="p2-diff-grid" data-active-tier="' + esc(state.amend.mobileTier) + '">' +
          '<div class="p2-diff-col old"><div class="p2-diff-col-h"><span>종전 규정</span><span class="lab">' + esc(am.oldVersion.match(/\[시행[^\]]+\]/) ? (am.oldVersion.match(/\[시행[^\]]+\]/)[0] || '').replace(/[\[\]]/g, '') : '종전') + '</span></div>' +
            art.rows.map(function (r) { return diffRowHtml(r, 'old'); }).join('') +
          '</div>' +
          '<div class="p2-diff-col new"><div class="p2-diff-col-h"><span>개정 규정</span><span class="lab">' + esc(am.newVersion.match(/\[시행[^\]]+\]/) ? (am.newVersion.match(/\[시행[^\]]+\]/)[0] || '').replace(/[\[\]]/g, '') : '개정') + '</span></div>' +
            art.rows.map(function (r) { return diffRowHtml(r, 'new'); }).join('') +
          '</div>' +
        '</div>' +
        '<div class="p2-actions" style="margin-top:12px">' +
          (art.articleId ? '<button type="button" class="cd-btn blue sm" data-p2="jump-article" data-id="' + esc(art.articleId) + '">현행 조문 ② 검색에서 보기</button>' : '<span class="p2-count">이 조문은 1단계 수록 253개 조문 범위 밖입니다(원문 참고).</span>') +
          (art.articleId ? '<button type="button" class="cd-btn ghost sm" data-p2="jump-map" data-id="' + esc(art.articleId) + '">③ 관계도에서 보기</button>' : '') +
        '</div>';
    }
    html += '</section></div>';
    api.setPanelHtml(panel, html);
    keepChipScroll(panel, chipScroll);
  }

  function diffRowHtml(r, side) {
    var isOld = side === 'old';
    var body = isOld ? r.oldHtml : r.newHtml;
    var rk = { changed: '변경', added: '신설', deleted: '삭제' }[r.kind] || '변경';
    var empty = isOld ? '(신설 — 종전 규정 없음)' : '(삭제 — 개정 규정 없음)';
    return '<div class="p2-row">' +
      '<span class="rk ' + esc(r.kind) + '">' + esc(rk) + '</span>' +
      (body ? '<div class="p2-diff-text" data-i18n-skip>' + body + '</div>' : '<p class="p2-diff-empty">' + esc(empty) + '</p>') +
    '</div>';
  }

  /* =========================================================
     상세 모달 — 기존 document.body 직계 #cd-modal-host 사용
     ========================================================= */
  function ensureModalHost() {
    var host = document.getElementById('cd-modal-host');
    if (!host) {
      host = document.createElement('div');
      host.className = 'cd-modal-host';
      host.id = 'cd-modal-host';
      document.body.appendChild(host);
    } else if (host.parentNode !== document.body) {
      document.body.appendChild(host);
    }
    if (!host.dataset.p2Bound) {
      host.dataset.p2Bound = '1';
      host.addEventListener('click', onHostClick);
    }
    return host;
  }
  function lockBody() {
    state.bodyScrollY = api.curScrollY();
    try {
      document.documentElement.classList.add('cd-modal-lock');
      document.body.classList.add('cd-modal-lock');
      document.body.style.top = (-state.bodyScrollY) + 'px';
    } catch (e) {}
  }
  function unlockBody() {
    var y = state.bodyScrollY || 0;
    try {
      document.documentElement.classList.remove('cd-modal-lock');
      document.body.classList.remove('cd-modal-lock');
      document.body.style.top = '';
      if (!document.querySelector('.modal-bg.open, .modal-bg.on-top')) document.body.style.overflow = '';
    } catch (e) {}
    try { document.documentElement.style.overflowAnchor = 'none'; document.body.style.overflowAnchor = 'none'; } catch (e) {}
    function restore() { try { api.jumpScrollTo(y); } catch (e) {} }
    restore();
    requestAnimationFrame(function () { restore(); requestAnimationFrame(restore); });
    setTimeout(function () {
      restore();
      try { document.documentElement.style.overflowAnchor = ''; document.body.style.overflowAnchor = ''; } catch (e) {}
    }, 80);
  }
  function closeModal() {
    var host = document.getElementById('cd-modal-host');
    var was = state.modalOpen;
    state.modalOpen = false;
    if (host) { host.classList.remove('open'); host.innerHTML = ''; }
    if (was) unlockBody();
  }
  function paraHtml(text) {
    var t = String(text || '').trim();
    if (!t) return '<p class="p2-diff-empty">원문에 기재된 내용이 없습니다.</p>';
    // □, ◦, ㅇ, ☐ 등 머리기호 앞에 줄바꿈을 보강해 가독성을 높입니다.
    t = t.replace(/\s+(?=[□☐◦ㅇ▶▷\-•※])/g, '\n');
    return esc(t);
  }
  function openInterpModal(id) {
    var it = idx.interp[id];
    if (!it) return;
    var host = ensureModalHost();
    var artChips = (it.articleIds || []).map(function (aid) {
      var a = C.byId[aid]; if (!a) return '';
      return '<button type="button" class="p2-linkchip" data-p2="jump-article" data-id="' + esc(aid) + '"><b>' + esc(lawShort(a.lawId)) + ' ' + esc(a.articleNo) + '</b> ' + esc(a.title || '') + '</button>';
    }).join('');
    var rawChips = (it.rawRefs || []).map(function (r) {
      return '<span class="p2-linkchip static">' + esc(r) + '</span>';
    }).join('');
    var famTags = (it.lawFamilies || []).map(function (f) { return '<span class="cd-tag gray">' + esc(FAMILY_SHORT[f] || f) + '</span>'; }).join('');
    host.innerHTML = '<div class="cd-modal-bg" data-p2="modal-bg">' +
      '<div class="cd-modal" role="dialog" aria-modal="true" aria-labelledby="p2-modal-title">' +
        '<div class="cd-modal-h"><div style="min-width:0">' +
          '<div class="p2-mh"><span class="cd-tag ' + (KIND_CLASS[it.kind] || 'gray') + '">' + esc(it.kind) + '</span>' + famTags + '</div>' +
          '<h3 id="p2-modal-title">' + esc(it.title) + '</h3>' +
          '<div class="sub">회신일 ' + esc(fmtDate(it.replyDate)) + ' · 일련번호 ' + esc(it.number || '-') + (it.dept ? ' · ' + esc(it.dept) : '') + '</div>' +
        '</div><button type="button" class="cd-modal-x" data-p2="modal-close" aria-label="닫기">✕</button></div>' +
        '<div class="cd-modal-body">' +
          '<div class="p2-qa"><div class="ql">📝 질의 요지</div><div class="qb" data-i18n-skip>' + paraHtml(it.question) + '</div></div>' +
          '<div class="p2-qa ans"><div class="ql">✅ 회답</div><div class="qb" data-i18n-skip>' + paraHtml(it.answer) + '</div></div>' +
          (it.reason ? '<div class="p2-qa why"><div class="ql">💡 이유</div><div class="qb" data-i18n-skip>' + paraHtml(it.reason) + '</div></div>' : '') +
          ((artChips || rawChips) ? '<div class="p2-sec-h"><h4 class="t" style="font-size:14.5px">관련 법령·조문</h4></div><div class="p2-linkchips">' + artChips + rawChips + '</div>' : '') +
          '<div class="p2-actions" style="margin-top:14px">' +
            '<a class="cd-btn blue" href="' + esc(it.sourceUrl) + '" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center">금융위 원문 보기 ↗</a>' +
            '<button type="button" class="cd-btn ghost" data-p2="modal-close">닫기</button>' +
          '</div>' +
          '<p class="p2-note" style="margin-top:10px">출처: 금융위원회 금융규제·법령해석포털(better.fsc.go.kr) 공개 회신사례 · 원문 링크의 게시 내용이 우선합니다.</p>' +
        '</div>' +
      '</div>' +
    '</div>';
    host.classList.add('open');
    state.modalOpen = true;
    lockBody();
    var mb = host.querySelector('.cd-modal-body');
    if (mb) mb.scrollTop = 0;
  }

  function onHostClick(e) {
    var t = e.target.closest ? e.target.closest('[data-p2]') : null;
    if (!t) return;
    var act = t.dataset.p2;
    if (act === 'modal-bg') { if (e.target === t) closeModal(); return; }
    if (act === 'modal-close') { e.preventDefault(); closeModal(); return; }
    if (act === 'jump-article') {
      e.preventDefault();
      var aid = t.dataset.id;
      closeModal();
      if (C.byId[aid]) api.openArticle(aid);
      return;
    }
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.modalOpen) closeModal();
  });

  /* =========================================================
     패널 이벤트
     ========================================================= */
  function onPanelClick(e) {
    var t = e.target.closest ? e.target.closest('[data-p2]') : null;
    if (!t) return;
    var act = t.dataset.p2;
    if (act === 'cross-area') {
      state.cross.area = t.dataset.area;
      state.cross.family = 'all'; state.cross.artMore = 10; state.cross.snMore = 4; state.cross.inMore = 3;
      renderCross(state.panel); return;
    }
    if (act === 'cross-family') {
      state.cross.family = t.dataset.family || 'all';
      state.cross.artMore = 10;
      renderCross(state.panel); return;
    }
    if (act === 'cross-more-arts') { state.cross.artMore += 12; preserveRenderCross(); return; }
    if (act === 'cross-more-sn') { state.cross.snMore += 8; preserveRenderCross(); return; }
    if (act === 'cross-more-in') { state.cross.inMore += 5; preserveRenderCross(); return; }
    if (act === 'open-sanction') { api.openSanction(t.dataset.id); return; }
    if (act === 'jump-sanctions') { api.openSanctionsByArticle(t.dataset.id); return; }
    if (act === 'jump-article') { if (C.byId[t.dataset.id]) api.openArticle(t.dataset.id); return; }
    if (act === 'jump-map') { if (C.byId[t.dataset.id]) api.openMap(t.dataset.id); return; }
    if (act === 'jump-compare') {
      var a = C.byId[t.dataset.id];
      if (a) api.openCompare(lawFamily(a.lawId), (a.topics && a.topics[0]) || undefined, a.tier === 'law' ? a.id : undefined);
      return;
    }
    if (act === 'goto-interp') { api.setSeg('interp', { scroll: true }); return; }
    if (act === 'open-interp') { openInterpModal(t.dataset.id); return; }

    if (act === 'interp-kind') { state.interp.kind = t.dataset.kind || 'all'; state.interp.limit = 12; renderInterp(state.panel); return; }
    if (act === 'interp-family') { state.interp.family = t.dataset.family || 'all'; state.interp.limit = 12; renderInterp(state.panel); return; }
    if (act === 'interp-more') { state.interp.limit += 12; updateInterpList(); return; }

    if (act === 'amend-art') {
      state.amend.articleNo = t.dataset.no;
      api.preserveScroll(function () { renderAmend(state.panel); }, state.panel);
      return;
    }
    if (act === 'amend-tier') {
      state.amend.mobileTier = t.dataset.tier === 'old' ? 'old' : 'new';
      qsa('[data-p2="amend-tier"]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.tier === state.amend.mobileTier ? 'true' : 'false'); });
      var grid = qs('.p2-diff-grid'); if (grid) grid.dataset.activeTier = state.amend.mobileTier;
      return;
    }
  }

  function preserveRenderCross() {
    api.preserveScroll(function () { renderCross(state.panel); }, state.panel);
  }

  function onPanelInput(e) {
    var t = e.target;
    if (!t || t.id === 'p2-interp-q') {
      state.interp.q = t.value;
      state.interp.limit = 12;
      debouncedInterp();
    }
  }
  function onPanelChange(e) {
    var t = e.target;
    if (!t || t.id !== 'p2-amend-select') return;
    state.amend.id = t.value;
    state.amend.articleNo = null;
    state.amend.mobileTier = 'new';
    api.preserveScroll(function () { renderAmend(state.panel); }, state.panel);
  }

  function bindPanel(panel) {
    if (panel.dataset.p2Bound) return;
    panel.dataset.p2Bound = '1';
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('input', onPanelInput);
    panel.addEventListener('change', onPanelChange);
  }

  /* =========================================================
     공개 API
     ========================================================= */
  function renderSeg(seg, panel) {
    state.seg = seg; state.panel = panel;
    if (seg === 'cross') renderCross(panel);
    else if (seg === 'interp') renderInterp(panel);
    else if (seg === 'amend') renderAmend(panel);
  }
  function show(seg, panel) {
    if (!api || !panel) return;
    initCore(); injectCSS(); bindPanel(panel);
    state.seg = seg; state.panel = panel;
    if (P2) { renderSeg(seg, panel); return; }
    api.setPanelHtml(panel, '<div class="p2-wrap"><div class="p2-card"><p class="p2-loading">2단계 데이터(업무별 교차 탐색·법령해석·개정 비교)를 불러오는 중…</p></div></div>');
    loadP2().then(function () {
      if (state.seg === seg) renderSeg(seg, panel);
    }).catch(function () {
      if (state.seg !== seg) return;
      api.setPanelHtml(panel, '<div class="p2-wrap"><div class="p2-card p2-error"><p class="p2-loading">2단계 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>' +
        '<div style="margin-top:8px"><button type="button" class="cd-btn blue" data-p2-retry="1">다시 시도</button></div></div></div>');
      var b = panel.querySelector('[data-p2-retry]');
      if (b) b.addEventListener('click', function () { show(seg, panel); });
    });
  }

  window.ComplianceP2 = {
    version: '2.0',
    init: function (hostApi) { api = hostApi; },
    show: show,
    closeModal: closeModal,
    openInterp: openInterpModal,
    getData: function () { return P2; }
  };
})();
