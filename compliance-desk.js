/* 모두의 저축은행 — 준법감시 (Compliance Intelligence) 1단계 MVP
 * -----------------------------------------------------------------------------
 * · index.html 의 준법감시(compliance) 탭에 들어올 때만 지연 로딩됩니다.
 * · 데이터: /compliance-data.json (국가법령정보센터 공개 조문 + 금융감독원 검사제재현황 공개안)
 * · Zero-Data: 내부 문서 업로드·고객정보 수집·외부 AI 호출 없음. 검색·그래프·즐겨찾기는 전부 브라우저 안에서 처리.
 * · 5개 세그먼트: ① 종합 대시보드 ② 법령 통합 검색 ③ 법령 관계도(SVG) ④ 조문 다단 비교 ⑤ 제재사례 분석
 * · 순수 정적 JSON + 규칙 기반 검색·인덱싱·SVG 그래프 (LLM/외부 API 미사용, 폐쇄망 호환)
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.ComplianceDesk) return;

  /* v71: 최근 업데이트(오늘·어제, KST) 판별 — index.html 의 isRecentUpdate 와 같은 규칙 */
  function cdKstYmd(off) {
    var k = new Date(Date.now() + 9 * 3600000 + (off || 0) * 86400000);
    return k.getUTCFullYear() + '-' + String(k.getUTCMonth() + 1).padStart(2, '0') + '-' + String(k.getUTCDate()).padStart(2, '0');
  }
  function cdIsRecent(str) {
    if (str == null) return false;
    var t = String(str);
    var m = t.match(/(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})/);
    if (!m) m = t.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (!m) return false;
    var d = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    return d === cdKstYmd(0) || d === cdKstYmd(-1);
  }
  /* 제재: 제재일·공개일·데이터 반영일(asOfDate — 항목이 추가·갱신된 날) 중 하나라도 오늘·어제면 NEW */
  function cdSanctionIsNew(s) {
    if (!s) return false;
    return cdIsRecent(s.sanctionDate) || cdIsRecent(s.disclosureDate) || cdIsRecent(s.asOfDate);
  }
  function cdRegIsNew(r) {
    if (!r) return false;
    return cdIsRecent(r.shortDate) || cdIsRecent(r.date);
  }
  function cdNewBadge(isNew) { return isNew ? '<span class="cd-new">NEW</span>' : ''; }
  function cdCountNew(d) {
    if (!d) return 0;
    var n = 0;
    (d.sanctions || []).forEach(function (s) { if (cdSanctionIsNew(s)) n++; });
    (d.regs || []).forEach(function (r) { if (cdRegIsNew(r)) n++; });
    return n;
  }

  var LS_FAVS = 'sb_cd_favs';
  var DATA_URL = '/compliance-data.json';
  var SEGS = [
    { id: 'dashboard', label: '① 종합 대시보드' },
    { id: 'search',    label: '② 법령 통합 검색' },
    { id: 'map',       label: '③ 법령 관계도' },
    { id: 'compare',   label: '④ 조문 다단 비교' },
    { id: 'sanctions', label: '⑤ 제재사례 분석' },
    { id: 'cross',     label: '⑥ 업무별 교차 탐색' },
    { id: 'interp',    label: '⑦ 법령해석·비조치' },
    { id: 'amend',     label: '⑧ 신·구 조문 비교' },
    { id: 'selfcheck', label: '⑨ 업무별 자가점검' }
  ];
  var TIER_LABEL = { law: '법률', decree: '시행령', rule: '감독규정', regulation: '감독규정', detail: '시행세칙' };
  var TIER_COLOR = { law: '#1d4ed8', decree: '#0f766e', rule: '#7c3aed', regulation: '#7c3aed', detail: '#b45309' };
  var FAMILY_COLOR = { shbsb: '#1d4ed8', fscpa: '#0f766e', cia: '#7c3aed', fscgov: '#be123c' };
  var FAMILY_LABEL = { shbsb: '상호저축은행법', fscpa: '금융소비자 보호에 관한 법률', cia: '신용정보의 이용 및 보호에 관한 법률', fscgov: '금융회사의 지배구조에 관한 법률' };
  var FAMILY_SHORT = { shbsb: '상호저축은행법', fscpa: '금소법', cia: '신용정보법', fscgov: '지배구조법' };

  var DATA = null;
  var byId = {};            // articleId → article
  var lawById = {};         // lawId → law
  var lawsByFamily = {};    // family → [law]
  var articlesByLaw = {};   // lawId → [article]
  var articlesByFamily = {};// family → [article]
  var sanctionsById = {};   // sanctionId → sanction
  var revCites = {};        // articleId → [articles citing it]
  var revDelegates = {};    // articleId → [articles it delegates to] (articles whose delegatesTo contains id)
  var sanctionsByArticle = {}; // articleId → [sanction]
  var topicArticles = {};   // topic → [article] (articles whose topics includes topic)
  var norm = {};            // articleId → normalized text (공백 제거) for fast contains

  var state = {
    mounted: false,
    bound: false,
    root: null,
    seg: 'dashboard',
    cssInjected: false,
    dataError: false,
    loading: true,
    /* ② 검색 */
    searchQuery: '',
    searchFamily: 'all',
    searchTier: 'all',
    searchFavOnly: false,
    focusArticle: null,
    /* ③ 관계도 */
    mapCenter: null,
    mapSelected: null,
    mapZoom: 1,
    mapPanX: 0,
    mapPanY: 0,
    mapQuery: '',
    /* ④ 다단 비교 */
    compareFamily: 'shbsb',
    compareTopic: 'loan',
    compareRef: null,
    compareMobileTier: 'law',
    /* ⑤ 제재 */
    sanctionQuery: '',
    sanctionCompany: 'all',
    sanctionFamily: 'all',
    sanctionType: 'all',
    sanctionArticle: null,
    /* ⑨ 자가점검 */
    selfcheckArea: 'all',
    selfcheckPicked: {},
    /* 공통 */
    modalSanction: null,
    bodyScrollY: 0,
    favs: []
  };

  /* =========================================================
     유틸
     ========================================================= */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function stripTags(s) { return String(s == null ? '' : s).replace(/<[^>]+>/g, ''); }

  /* v54: 내 기준 저축은행 — index.html 의 window.SBMyBank 와 sb:mybank 이벤트 */
  function myBankName() { return (window.SBMyBank && window.SBMyBank.name) ? window.SBMyBank.name : ''; }
  function isMyBank(n) { try { return !!(window.SBMyBank && window.SBMyBank.is && window.SBMyBank.is(n)); } catch (e) { return false; } }
  function applyMyBank(root) { try { if (window.SBMyBank && window.SBMyBank.apply) window.SBMyBank.apply(root || state.root || document); } catch (e) {} }
  function compact(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase(); }
  function normText(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function isJa() {
    try {
      if (window.SB_I18N && typeof window.SB_I18N.current === 'function') return window.SB_I18N.current() === 'ja';
      return localStorage.getItem('sb-lang') === 'ja';
    } catch (e) { return false; }
  }
  function lawName(lid) { return lawById[lid] ? lawById[lid].shortName : lid; }
  function lawFullName(lid) { return lawById[lid] ? lawById[lid].name : lid; }
  function lawFamily(lid) { return lawById[lid] ? lawById[lid].family : ''; }
  function artLabel(a) { return a.articleNo + (a.title ? ' ' + a.title : ''); }
  function artFamily(a) { return lawFamily(a.lawId); }
  function fmtDate(iso) { return iso ? String(iso).replace(/-/g, '.') : '미확인'; }
  function debounce(fn, ms) {
    var t = 0;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms || 120);
    };
  }
  function lsGet(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function lsSet(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function qs(sel, ctx) { return (ctx || state.root).querySelector(sel); }
  function qsa(sel, ctx) { return Array.prototype.slice.call((ctx || state.root).querySelectorAll(sel)); }
  function toast(msg) {
    var el = document.getElementById('cd-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cd-toast';
      el.className = 'cd-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el.__t);
    el.__t = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  /* =========================================================
     스크롤 위치 보존 — panel.innerHTML 교체로 화면이 위로 튀지 않게
     ========================================================= */
  var scrollIntentUntil = 0;
  function markScrollIntent(ms) { scrollIntentUntil = Date.now() + (ms || 900); }
  /* html{scroll-behavior:smooth} 때문에 window.scrollTo(0,y)가 애니메이션으로 움직인다.
     스크롤 위치 고정/복원은 반드시 instant로 해야 1px도 튀지 않는다. */
  function jumpScrollTo(y) {
    var de = document.documentElement;
    var prev = de.style.scrollBehavior;
    try {
      de.style.scrollBehavior = 'auto';
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    } catch (e) {
      try { window.scrollTo(0, y); } catch (e2) {}
    } finally {
      try { de.style.scrollBehavior = prev; } catch (e) {}
    }
  }
  function curScrollY() {
    return window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
  }
  /* fn 실행 전후로 window.scrollY를 고정(instant). panel을 주면 교체 직전 높이를 min-height로 잠가
     내용이 잠시 짧아져도 브라우저가 스크롤을 위로 클램프하지 않게 한다. */
  function preserveScroll(fn, panel) {
    var y = curScrollY();
    var hadMin = false, prevMin = '';
    if (panel && panel.offsetHeight > 0) {
      prevMin = panel.style.minHeight;
      panel.style.minHeight = panel.offsetHeight + 'px';
      hadMin = true;
    }
    function fix() {
      if (Date.now() < scrollIntentUntil) return;
      var now = curScrollY();
      if (Math.abs(now - y) > 0.5) {
        try { jumpScrollTo(y); } catch (e) {}
      }
    }
    var r;
    try { r = fn(); } finally {
      fix();
      requestAnimationFrame(function () {
        fix();
        requestAnimationFrame(function () {
          if (hadMin) panel.style.minHeight = prevMin || '';
          fix();
        });
      });
      setTimeout(function () {
        if (hadMin) panel.style.minHeight = prevMin || '';
        fix();
      }, 80);
    }
    return r;
  }
  function setPanelHtml(panel, html) {
    if (!panel) return;
    preserveScroll(function () { panel.innerHTML = html; }, panel);
    applyMyBank(panel);
  }

  /* =========================================================
     데이터 인덱싱
     ========================================================= */
  function indexData(d) {
    DATA = d;
    try { if (window.SBNewBadges && typeof window.SBNewBadges.setData === 'function') window.SBNewBadges.setData('compliance', d); } catch (e) {} /* v72: 탭바 준법감시 미니 점 — 읽음 시그니처 */
    byId = {}; lawById = {}; lawsByFamily = {}; articlesByLaw = {}; articlesByFamily = {};
    sanctionsById = {}; revCites = {}; revDelegates = {}; sanctionsByArticle = {}; topicArticles = {}; norm = {};
    (d.laws || []).forEach(function (l) {
      lawById[l.id] = l;
      (lawsByFamily[l.family] = lawsByFamily[l.family] || []).push(l);
      articlesByLaw[l.id] = [];
    });
    (d.articles || []).forEach(function (a) {
      byId[a.id] = a;
      (articlesByLaw[a.lawId] = articlesByLaw[a.lawId] || []).push(a);
      var fam = lawFamily(a.lawId);
      (articlesByFamily[fam] = articlesByFamily[fam] || []).push(a);
      revCites[a.id] = revCites[a.id] || [];
      revDelegates[a.id] = revDelegates[a.id] || [];
      sanctionsByArticle[a.id] = sanctionsByArticle[a.id] || [];
      norm[a.id] = compact(a.articleNo + ' ' + (a.title || '') + ' ' + a.text);
      (a.topics || []).forEach(function (t) { (topicArticles[t] = topicArticles[t] || []).push(a); });
    });
    (d.articles || []).forEach(function (a) {
      (a.cites || []).forEach(function (cid) { if (revCites[cid]) revCites[cid].push(a); });
      (a.delegatesTo || []).forEach(function (did) { if (revDelegates[did]) revDelegates[did].push(a); });
    });
    (d.sanctions || []).forEach(function (s) {
      sanctionsById[s.id] = s;
      (s.violatedArticleIds || []).forEach(function (aid) {
        if (sanctionsByArticle[aid]) sanctionsByArticle[aid].push(s);
      });
    });
    state.favs = lsGet(LS_FAVS, []);
    if (!Array.isArray(state.favs)) state.favs = [];
    state.favs = state.favs.filter(function (id) { return !!byId[id]; });
    _companyGroups = null;
  }

  /* =========================================================
     스타일 (지연 주입) — 건전성 탭과 같은 네이비·화이트·블루
     ========================================================= */
  var CSS = `
  .cd{--cd-navy:#12264e; --cd-blue:#1d4ed8; --cd-ink:#0f172a; --cd-line:#dbe3ef; --cd-panel:#fff; --cd-shadow:0 6px 20px rgba(18,38,78,.08); line-height:1.55}
  .cd *{box-sizing:border-box}
  .cd-head{background:linear-gradient(135deg,#0f2246 0%,#17376e 62%,#1d4ed8 140%); color:#fff; border-radius:20px;
    padding:24px 26px 22px; box-shadow:0 10px 30px rgba(15,34,70,.22); margin-bottom:16px; position:relative; overflow:hidden; isolation:isolate}
  .cd-head:after{content:""; position:absolute; right:-70px; top:-70px; width:220px; height:220px; border-radius:50%; z-index:-1;
    background:radial-gradient(circle,rgba(255,255,255,.14),rgba(255,255,255,0) 70%); pointer-events:none}
  .cd-head-top{display:flex; align-items:center; gap:10px; flex-wrap:wrap}
  .cd-title{margin:0; font-size:clamp(15px,4.4vw,24px); font-weight:800; letter-spacing:-.02em; line-height:1.25; color:#fff; display:flex; align-items:center; gap:8px; flex-wrap:nowrap; white-space:nowrap; min-width:0}
  .cd-badge{font-size:11px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; color:#bfdbfe;
    border:1px solid rgba(191,219,254,.5); background:rgba(255,255,255,.08); border-radius:999px; padding:3px 10px; line-height:1.4; flex:0 0 auto}
  .cd-ver{margin-left:auto; font-size:12px; font-weight:700; color:#c7d7f2; background:rgba(255,255,255,.1); border-radius:8px; padding:3px 9px; white-space:nowrap}
  .cd-lead{margin:8px 0 0; font-size:14.5px; line-height:1.65; color:#dbe6f7; font-weight:500; word-break:keep-all; max-width:860px}
  .cd-zero{display:flex; gap:8px; align-items:flex-start; margin:14px 0 0; padding:10px 13px; border-radius:12px;
    background:rgba(255,255,255,.1); border:1px solid rgba(255,255,255,.22); font-size:13px; line-height:1.55; color:#dbe6f7; font-weight:600; word-break:keep-all}
  .cd-zero b{color:#fff; font-weight:800; white-space:nowrap}
  .cd-topnav{display:flex; align-items:center; gap:6px; margin-top:16px; max-width:100%; position:relative; z-index:2}
  .cd-topseg{flex:1 1 auto; min-width:0; display:flex; background:rgba(255,255,255,.12); border-radius:14px; overflow:hidden}
  .cd-seg{display:flex; gap:4px; padding:5px 6px; flex:1 1 auto; min-width:0; width:100%; flex-wrap:nowrap; overflow-x:auto;
    -webkit-overflow-scrolling:touch; scrollbar-width:none; touch-action:pan-x pan-y; scroll-snap-type:x proximity;
    -webkit-mask-image:linear-gradient(to right, rgba(0,0,0,var(--cd-fl-a,1)) 0, #000 var(--cd-fl-w,0px), #000 calc(100% - var(--cd-fr-w,0px)), rgba(0,0,0,var(--cd-fr-a,1)) 100%);
    mask-image:linear-gradient(to right, rgba(0,0,0,var(--cd-fl-a,1)) 0, #000 var(--cd-fl-w,0px), #000 calc(100% - var(--cd-fr-w,0px)), rgba(0,0,0,var(--cd-fr-a,1)) 100%)}
  .cd-seg::-webkit-scrollbar{display:none}
  .cd-seg.is-more-l{--cd-fl-a:0; --cd-fl-w:28px}
  .cd-seg.is-more-r{--cd-fr-a:0; --cd-fr-w:28px}
  .cd-seg button{appearance:none; border:0; background:transparent; cursor:pointer; color:#e2eaf8; font-size:14.5px; font-weight:800;
    padding:11px 13px; border-radius:10px; white-space:nowrap; line-height:1.35; flex:0 0 auto; scroll-snap-align:start;
    transition:background .18s, color .18s, box-shadow .18s; -webkit-tap-highlight-color:transparent}
  .cd-seg button:hover{background:rgba(255,255,255,.16); color:#fff}
  .cd-seg button[aria-pressed="true"]{background:#fff; color:var(--navy); box-shadow:0 4px 14px rgba(0,0,0,.18)}
  .cd-seg button:focus-visible{outline:3px solid #bfdbfe; outline-offset:2px}
  .cd-arrow{appearance:none; flex:0 0 auto; width:32px; height:36px; border-radius:11px; border:1px solid rgba(255,255,255,.38);
    background:rgba(255,255,255,.18); color:#fff; font-size:22px; font-weight:800; line-height:1; padding:0 0 3px; cursor:pointer;
    display:inline-flex; align-items:center; justify-content:center; -webkit-tap-highlight-color:transparent;
    box-shadow:0 2px 10px rgba(6,18,44,.22); transition:background .16s, border-color .16s, opacity .16s}
  .cd-arrow:hover:not(:disabled){background:rgba(255,255,255,.32); border-color:rgba(255,255,255,.72)}
  .cd-arrow:disabled{opacity:.3; cursor:default; box-shadow:none}
  .cd-arrow:focus-visible{outline:3px solid #bfdbfe; outline-offset:2px}
  .cd-topnav.cd-nav-static .cd-arrow{display:none}
  .cd-dots{display:flex; justify-content:center; align-items:center; gap:2px; margin-top:7px}
  .cd-dots button{appearance:none; border:0; background:transparent; padding:0; width:22px; height:22px; cursor:pointer;
    display:inline-flex; align-items:center; justify-content:center; -webkit-tap-highlight-color:transparent; border-radius:8px}
  .cd-dots button i{display:block; width:8px; height:8px; border-radius:999px; background:rgba(191,219,254,.45); transition:width .2s ease, background .2s ease, box-shadow .2s ease}
  .cd-dots button[aria-pressed="true"] i{width:22px; background:#fff; box-shadow:0 0 9px rgba(56,189,248,.85)}
  .cd-dots button:focus-visible{outline:3px solid #bfdbfe; outline-offset:1px}
  .cd-panel[hidden]{display:none !important}
  .cd-card{background:var(--cd-panel); border:1px solid var(--cd-line); border-radius:18px; box-shadow:var(--cd-shadow); padding:20px 22px; margin-bottom:16px; min-width:0; max-width:100%}
  .cd-grid2 > *, .cd-grid3 > *{min-width:0}
  .cd-grid2 .cd-card, .cd-grid3 .cd-card{margin-bottom:0}
  .cd-search-head, .cd-search-row, .cd-map-ctl, .cd-cmp-top, .cd-sn-filters{min-width:0; max-width:100%}
  .cd-card-h{display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; margin-bottom:12px}
  .cd-h3{font-size:17.5px; font-weight:800; letter-spacing:-.015em; margin:0; color:var(--cd-ink); line-height:1.35; display:flex; align-items:center; gap:8px; flex-wrap:wrap}
  .cd-num{display:inline-flex; align-items:center; justify-content:center; width:25px; height:25px; border-radius:8px; background:var(--cd-navy); color:#fff; font-size:13px; font-weight:800; line-height:1; flex:0 0 auto}
  .cd-sub{font-size:13px; color:#475569; font-weight:600; line-height:1.65; margin:4px 0 0; word-break:keep-all}
  .cd-kpis{display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin:0 0 16px}
  .cd-kpi{background:#fff; border:1px solid var(--cd-line); border-radius:16px; padding:15px 16px 13px; box-shadow:var(--cd-shadow); position:relative; overflow:hidden; min-width:0}
  .cd-kpi:before{content:""; position:absolute; left:0; right:0; top:0; height:4px; background:linear-gradient(90deg,#1d4ed8,#60a5fa)}
  .cd-kpi .l{font-size:12.5px; font-weight:700; color:#475569; line-height:1.4}
  .cd-kpi .v{font-size:25px; font-weight:800; color:var(--cd-navy); line-height:1.25; font-variant-numeric:tabular-nums}
  .cd-kpi .v small{font-size:12.5px; font-weight:700; color:#64748b; margin-left:3px}
  .cd-kpi .f{font-size:12px; font-weight:600; color:#64748b; line-height:1.45; margin-top:2px}
  .cd-searchbar{display:flex; gap:8px; margin:0 0 10px}
  .cd-searchbar input{flex:1 1 auto; min-width:0; height:50px; border:1.5px solid #cbd5e1; border-radius:14px; padding:0 15px; font:inherit; font-size:16px; font-weight:700; color:var(--cd-ink); background:#fff}
  .cd-searchbar input:focus{outline:3px solid #bfdbfe; outline-offset:1px; border-color:#1d4ed8}
  .cd-searchbar button, .cd-btn{appearance:none; cursor:pointer; font:inherit; font-size:14px; font-weight:800; border-radius:12px; padding:0 18px; height:50px; border:0; background:var(--cd-navy); color:#fff; white-space:nowrap; transition:background .15s, transform .1s}
  .cd-searchbar button:hover{background:#1d4ed8}
  .cd-btn{height:auto; padding:9px 14px; font-size:13px; border-radius:10px; line-height:1.3}
  .cd-btn.blue{background:#1d4ed8}
  .cd-btn.ghost{background:#fff; color:var(--cd-navy); border:1.5px solid #cbd5e1}
  .cd-btn.ghost:hover{background:#f1f5f9; border-color:#94a3b8}
  .cd-btn.sm{padding:6px 10px; font-size:12px; border-radius:8px}
  .cd-btn:focus-visible{outline:3px solid #93c5fd; outline-offset:2px}
  .cd-chips{display:flex; gap:6px; flex-wrap:nowrap; overflow-x:auto; -webkit-overflow-scrolling:touch; padding:2px 0 8px; scrollbar-width:none; max-width:100%; align-items:center}
  .cd-chips{width:100%}
  .cd-chips::-webkit-scrollbar{display:none}
  .cd-chip{appearance:none; cursor:pointer; font:inherit; font-size:13px; font-weight:700; color:#334155; background:#fff; border:1.5px solid var(--cd-line); border-radius:999px; padding:8px 14px; line-height:1.35; white-space:nowrap; flex:0 0 auto; -webkit-tap-highlight-color:transparent}
  .cd-chip:hover{border-color:#94a3b8; color:var(--cd-navy)}
  .cd-chip[aria-pressed="true"]{background:var(--cd-navy); color:#fff; border-color:var(--cd-navy)}
  .cd-chip .cnt{opacity:.75; font-weight:700; margin-left:4px}
  .cd-tag{display:inline-flex; align-items:center; gap:4px; font-size:11.5px; font-weight:800; border-radius:999px; padding:3px 8px; line-height:1.3; white-space:nowrap}
  .cd-tag.law{background:#dbeafe; color:#1e40af}
  .cd-tag.decree{background:#ccfbf1; color:#115e59}
  .cd-tag.rule{background:#ede9fe; color:#5b21b6}
  .cd-tag.detail{background:#fef3c7; color:#92400e}
  .cd-tag.gray{background:#eef2f7; color:#475569}
  .cd-tag.orange{background:#ffedd5; color:#9a3412}
  .cd-tag.red{background:#fee2e2; color:#991b1b}
  .cd-tag.purple{background:#f3e8ff; color:#6b21a8}
  /* v71: 최근 업데이트(오늘·어제) 항목 NEW pill */
  .cd-new{display:inline-flex; align-items:center; flex:0 0 auto; padding:1px 6px; border-radius:999px; background:#dc2626; color:#fff; font-size:10px; font-weight:900; letter-spacing:.04em; line-height:1.55; box-shadow:0 1px 3px rgba(220,38,38,.32)}
  .cd-grid2{display:grid; grid-template-columns:1fr 1fr; gap:14px}
  .cd-grid3{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px}
  .cd-mini-list{display:flex; flex-direction:column; gap:8px}
  .cd-mini{display:block; width:100%; min-width:0; text-align:left; appearance:none; cursor:pointer; font:inherit; background:#f8fafc; border:1px solid var(--cd-line); border-radius:12px; padding:10px 12px; color:var(--cd-ink)}
  .cd-mini:hover{border-color:#93c5fd; background:#f0f7ff}
  .cd-mini .top{display:flex; gap:6px; align-items:center; flex-wrap:wrap; font-size:12px; font-weight:700; color:#64748b}
  .cd-mini .tt{font-size:14px; font-weight:800; line-height:1.5; margin-top:3px; word-break:keep-all; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden}
  .cd-mini .ds{font-size:12.5px; color:#475569; line-height:1.5; margin-top:3px; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden}
  .cd-top-articles{display:flex; flex-direction:column; gap:6px}
  .cd-top-row{display:flex; align-items:center; gap:8px; width:100%; min-width:0; appearance:none; text-align:left; cursor:pointer; background:#fff; border:1px solid var(--cd-line); border-radius:11px; padding:8px 10px; font:inherit}
  .cd-top-row:hover{border-color:#93c5fd; background:#f8fbff}
  .cd-top-row .rank{width:22px; height:22px; border-radius:7px; background:#eef2f7; color:#334155; font-size:12px; font-weight:800; display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto}
  .cd-top-row .nm{flex:1 1 auto; min-width:0; font-size:13px; font-weight:700; color:var(--cd-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .cd-top-row .ct{font-size:12px; font-weight:800; color:#b45309; white-space:nowrap}
  .cd-bar-row{display:flex; align-items:center; gap:8px; margin:6px 0}
  .cd-bar-row .bl{flex:0 0 118px; font-size:12.5px; font-weight:700; color:#334155; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .cd-bar-row .bt{flex:1 1 auto; height:14px; background:#eef2f7; border-radius:999px; overflow:hidden}
  .cd-bar-row .bf{height:100%; border-radius:999px; background:linear-gradient(90deg,#1d4ed8,#60a5fa)}
  .cd-bar-row .bv{flex:0 0 auto; font-size:12.5px; font-weight:800; color:var(--cd-navy); font-variant-numeric:tabular-nums}
  .cd-vbars{display:flex; align-items:flex-end; gap:14px; height:150px; padding:10px 4px 0}
  .cd-vbar{flex:1 1 0; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%; min-width:0}
  .cd-vbar .bf{width:max(34px,58%); border-radius:10px 10px 4px 4px; background:linear-gradient(180deg,#3b82f6,#1d4ed8); min-height:4px}
  .cd-vbar .bv{font-size:13px; font-weight:800; color:var(--cd-navy); margin-bottom:4px}
  .cd-vbar .bl{font-size:12px; font-weight:700; color:#475569; margin-top:5px}
  .cd-search-head{display:flex; flex-direction:column; gap:10px; margin-bottom:14px}
  .cd-search-row{display:flex; gap:8px; flex-wrap:wrap; align-items:center}
  .cd-search-row input[type=search]{flex:1 1 240px; min-width:0; height:46px; border:1.5px solid #cbd5e1; border-radius:12px; padding:0 13px; font:inherit; font-size:15.5px; font-weight:700; color:var(--cd-ink); background:#fff}
  .cd-search-row input[type=search]:focus{outline:3px solid #bfdbfe; outline-offset:1px; border-color:#1d4ed8}
  .cd-search-row select, .cd-cmp-select select{height:42px; border:1.5px solid #cbd5e1; border-radius:10px; padding:0 10px; font:inherit; font-size:13.5px; font-weight:700; color:var(--cd-navy); background:#fff; max-width:100%}
  .cd-count{font-size:12.5px; font-weight:700; color:#64748b}
  .cd-results{display:flex; flex-direction:column; gap:12px}
  .cd-res{min-width:0; background:#fff; border:1px solid var(--cd-line); border-radius:16px; padding:14px 16px; box-shadow:0 2px 8px rgba(18,38,78,.05)}
  .cd-res.focus{border-color:#1d4ed8; box-shadow:0 0 0 3px rgba(29,78,216,.14)}
  .cd-res-top{display:flex; gap:6px; align-items:center; flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; -webkit-overflow-scrolling:touch; margin-bottom:5px; max-width:100%}
  .cd-res-top::-webkit-scrollbar{display:none}
  .cd-res-top .cd-tag{flex:0 0 auto}
  .cd-res-title{font-size:16px; font-weight:800; color:var(--cd-navy); line-height:1.45; margin:0; word-break:keep-all}
  .cd-res-title button{appearance:none; border:0; background:none; padding:0; font:inherit; color:inherit; cursor:pointer; text-align:left}
  .cd-res-title button:hover{text-decoration:underline}
  .cd-snip{font-size:13.5px; color:#334155; line-height:1.6; margin:6px 0 0; word-break:keep-all}
  .cd-snip mark, .cd-article-text mark{background:#fde68a; color:#78350f; border-radius:3px; padding:0 2px}
  .cd-res-actions{display:flex; gap:6px; flex-wrap:wrap; margin-top:10px}
  .cd-article-text{font-size:13.5px; line-height:1.75; color:#1e293b; white-space:pre-wrap; word-break:keep-all; background:#f8fafc; border:1px solid var(--cd-line); border-radius:12px; padding:13px 14px; margin:10px 0 0; max-height:420px; overflow:auto}
  .cd-detail{background:#f8fbff; border:1.5px solid #bfdbfe; border-radius:16px; padding:16px 18px; margin-bottom:14px}
  .cd-detail h3{font-size:18px; font-weight:800; margin:0; color:var(--cd-navy); line-height:1.4}
  .cd-meta-line{display:flex; gap:6px; flex-wrap:wrap; align-items:center; margin:4px 0 8px; font-size:12.5px; font-weight:700; color:#475569}
  .cd-linkchips{display:flex; gap:6px; flex-wrap:wrap; margin-top:8px}
  .cd-linkchip{appearance:none; cursor:pointer; font:inherit; font-size:12.5px; font-weight:700; color:var(--cd-navy); background:#fff; border:1px solid #cbd5e1; border-radius:9px; padding:6px 10px; line-height:1.3; text-align:left}
  .cd-linkchip:hover{border-color:#1d4ed8; background:#eff6ff}
  .cd-linkchip.orange{color:#9a3412; border-color:#fdba74; background:#fff7ed}
  .cd-linkchip.orange:hover{background:#ffedd5}
  .cd-subhead{font-size:12.5px; font-weight:800; color:#64748b; margin:12px 0 5px; letter-spacing:.01em}
  /* ③ 관계도 */
  .cd-map-ctl{display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:10px}
  .cd-map-ctl input{flex:1 1 200px; min-width:0; height:42px; border:1.5px solid #cbd5e1; border-radius:10px; padding:0 11px; font:inherit; font-size:14px; font-weight:700}
  .cd-zoom{display:inline-flex; gap:4px}
  .cd-zoom button{width:38px; height:38px; border-radius:10px; border:1.5px solid #cbd5e1; background:#fff; color:var(--cd-navy); font-size:19px; font-weight:800; cursor:pointer}
  .cd-legend{display:flex; gap:10px 14px; flex-wrap:wrap; align-items:center; font-size:12px; font-weight:700; color:#475569; margin:0 0 12px}
  .cd-legend span{display:inline-flex; align-items:center; gap:6px; white-space:nowrap}
  .cd-legend svg{flex:0 0 auto}
  .cd-graph-wrap{width:100%; border:1px solid var(--cd-line); border-radius:16px; background:radial-gradient(circle at 50% 45%, #ffffff 0, #f4f8ff 100%); overflow:hidden; touch-action:none; -webkit-user-select:none; user-select:none}
  .cd-graph-wrap svg{display:block; width:100%; height:auto; aspect-ratio:900/620; min-height:0; max-height:620px; touch-action:none; cursor:grab; -webkit-user-select:none; user-select:none}
  .cd-graph-wrap svg.is-dragging{cursor:grabbing}
  @media (max-width:720px){ .cd-graph-wrap{overflow:hidden} .cd-graph-wrap svg{min-width:0; width:100%; height:auto; aspect-ratio:900/620; min-height:0; max-height:none} }
  .cd-gnode{cursor:pointer}
  .cd-gnode circle, .cd-gnode rect{cursor:pointer}
  .cd-gnode text{pointer-events:none; font-family:inherit}
  .cd-gnode:focus{outline:none}
  .cd-gnode:focus circle, .cd-gnode:focus rect{stroke:#f59e0b; stroke-width:3}
  .cd-gnode:hover circle{filter:brightness(1.08)}
  /* ④ 다단 비교 */
  .cd-cmp-top{display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px}
  .cd-cmp-select{display:flex; flex-direction:column; align-items:stretch; gap:4px; width:100%; max-width:100%; min-width:0; flex:1 1 100%; font-size:12.5px; font-weight:800; color:#475569; line-height:1.4}
  .cd-cmp-select select, #cd-cmp-ref{width:100%; max-width:100%; min-width:0; box-sizing:border-box; text-overflow:ellipsis; overflow:hidden; white-space:nowrap}
  .cd-cmp-select select option{max-width:100%}
  .cd-cmp-mtabs{display:none; gap:4px; margin:0 0 10px; background:#edf1f7; border-radius:12px; padding:4px}
  .cd-cmp-mtabs button{flex:1 1 0; min-width:0; appearance:none; border:0; background:transparent; cursor:pointer; font:inherit; font-size:13px; font-weight:800; color:#475569; border-radius:9px; padding:7px 2px; line-height:1.2; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:3px}
  .cd-cmp-mtabs button .mt-name{font-size:12.5px; font-weight:800; white-space:nowrap}
  .cd-cmp-mtabs button .mt-sub{font-size:10.5px; font-weight:800; color:#475569; background:rgba(100,116,139,.14); border-radius:999px; padding:1px 7px; line-height:1.35; white-space:nowrap}
  .cd-cmp-mtabs button .mt-sub.is-linked{background:#dbeafe; color:#1d4ed8}
  .cd-cmp-mtabs button[aria-pressed="true"]{background:var(--cd-navy); color:#fff}
  .cd-cmp-mtabs button[aria-pressed="true"] .mt-sub{background:rgba(255,255,255,.2); color:#e2eaf8}
  .cd-cmp-mtabs button[aria-pressed="true"] .mt-sub.is-linked{background:#fff; color:#1d4ed8}
  .cd-cmp-grid{display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; align-items:start}
  .cd-cmp-col{min-width:0; background:#f8fafc; border:1px solid var(--cd-line); border-radius:14px; padding:10px}
  .cd-cmp-col-h{display:flex; align-items:center; justify-content:space-between; gap:6px; margin:0 2px 8px; font-size:13.5px; font-weight:800; color:var(--cd-navy)}
  .cd-cmp-col-h .n{font-size:11.5px; font-weight:700; color:#64748b}
  .cd-cmp-card{background:#fff; border:1px solid var(--cd-line); border-radius:11px; padding:10px 11px; margin-bottom:8px}
  .cd-cmp-card.rel{border-color:#93c5fd; box-shadow:0 0 0 2px rgba(59,130,246,.12)}
  .cd-cmp-card .ah{display:flex; gap:5px; align-items:center; flex-wrap:wrap; margin-bottom:3px}
  .cd-cmp-card .at{font-size:13.5px; font-weight:800; color:var(--cd-ink); line-height:1.4; word-break:keep-all}
  .cd-cmp-card .ad{font-size:11.5px; font-weight:700; color:#64748b; margin-top:2px}
  .cd-cmp-text{font-size:12.5px; line-height:1.65; color:#334155; white-space:pre-wrap; word-break:keep-all; margin:7px 0 0; max-height:280px; overflow:auto; border-top:1px dashed var(--cd-line); padding-top:7px}
  .cd-cmp-actions{display:flex; gap:5px; flex-wrap:wrap; margin-top:7px}
  /* ⑤ 제재 */
  .cd-sn-filters{display:flex; flex-direction:column; gap:8px; margin-bottom:14px}
  .cd-sn-filters .row{display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin:0}
  .cd-sn-filters input[type=search]{flex:1 1 200px; min-width:0; height:42px; border:1.5px solid #cbd5e1; border-radius:10px; padding:0 11px; font:inherit; font-size:14px; font-weight:700}
  .cd-sn-filters select{height:40px; border:1.5px solid #cbd5e1; border-radius:10px; padding:0 9px; font:inherit; font-size:13px; font-weight:700; color:var(--cd-navy); background:#fff; max-width:100%}
  .cd-sn-list{display:flex; flex-direction:column; gap:12px}
  .cd-sn{background:#fff; border:1px solid var(--cd-line); border-radius:16px; padding:15px 17px; box-shadow:0 2px 8px rgba(18,38,78,.05)}
  .cd-sn-head{display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:6px}
  .cd-sn-co{font-size:16.5px; font-weight:800; color:var(--cd-navy); margin:0; line-height:1.4}
  .cd-sn-sum{font-size:14px; color:#334155; line-height:1.6; margin:0; word-break:keep-all}
  .cd-sn-tags{display:flex; gap:5px; flex-wrap:wrap; margin-top:9px}
  .cd-sn-arts{display:flex; gap:6px; flex-wrap:wrap; margin-top:8px}
  .cd-sn-actions{display:flex; gap:6px; flex-wrap:wrap; margin-top:11px; align-items:center}
  .cd-clamp3{display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; word-break:keep-all}
  .cd-linkchip.more{color:#475569; background:#f8fafc; border-style:dashed}
  /* 접이식 아코디언 (① 규제 동향 · ⑤ 제재 통계) */
  .cd-acc{margin:0}
  .cd-acc > summary{list-style:none; cursor:pointer; display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:2px 0; -webkit-tap-highlight-color:transparent}
  .cd-acc > summary::-webkit-details-marker{display:none}
  .cd-acc > summary:focus-visible{outline:3px solid #93c5fd; outline-offset:3px; border-radius:10px}
  .cd-acc > summary .cd-h3{margin:0}
  .cd-acc-hint{margin-left:auto; display:inline-flex; align-items:center; font-size:12.5px; font-weight:800; color:var(--cd-blue); background:#eff6ff; border:1px solid #bfdbfe; border-radius:999px; padding:6px 12px; line-height:1.3; white-space:nowrap}
  .cd-acc[open] .cd-acc-when-closed{display:none}
  .cd-acc:not([open]) .cd-acc-when-open{display:none}
  .cd-acc[open] > summary{margin-bottom:6px}
  .cd-acc-body{margin-top:8px}
  .cd-acc-inline{background:#f8fafc; border:1px solid var(--cd-line); border-radius:14px; padding:11px 14px; margin:0 0 14px}
  .cd-acc-inline > summary .cd-h3{font-size:15px}
  .cd-acc-inline .cd-acc-hint{background:#fff}
  .cd-dash-more{display:flex; justify-content:flex-end; margin-top:10px}
  .cd-dash-more .cd-btn{display:inline-flex; align-items:center; gap:4px}
  /* 모달 */
  .cd-modal-host{position:fixed; inset:0; z-index:1200; display:none}
  .cd-modal-host.open{display:block}
  .cd-modal-bg{position:absolute; inset:0; background:rgba(15,23,42,.55); display:flex; align-items:flex-end; justify-content:center; padding:0; overscroll-behavior:contain}
  .cd-modal{width:min(760px,100%); max-height:92vh; background:#fff; border-radius:20px 20px 0 0; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 -8px 40px rgba(0,0,0,.35)}
  .cd-modal-h{display:flex; align-items:flex-start; justify-content:space-between; gap:10px; padding:16px 18px 12px; border-bottom:1px solid var(--cd-line)}
  .cd-modal-h h3{margin:0; font-size:18px; font-weight:800; color:var(--cd-navy); line-height:1.4}
  .cd-modal-h .sub{font-size:12.5px; font-weight:700; color:#64748b; margin-top:3px}
  .cd-modal-x{appearance:none; border:0; background:#f1f5f9; width:36px; height:36px; border-radius:10px; font-size:18px; font-weight:800; color:#334155; cursor:pointer; flex:0 0 auto}
  .cd-modal-body{padding:14px 18px 22px; overflow:auto; -webkit-overflow-scrolling:touch; overscroll-behavior:contain}
  .cd-kv{display:grid; grid-template-columns:96px 1fr; gap:6px 10px; font-size:13px; margin:10px 0}
  .cd-kv dt{font-weight:800; color:#64748b}
  .cd-kv dd{margin:0; font-weight:600; color:#1e293b; line-height:1.55; word-break:keep-all}
  .cd-viol{border:1px solid var(--cd-line); border-radius:12px; padding:10px 12px; margin-bottom:8px; background:#fff}
  .cd-viol .vt{font-size:14px; font-weight:800; color:var(--cd-ink); line-height:1.45; display:flex; gap:6px; align-items:center; flex-wrap:wrap}
  .cd-viol .vd{font-size:13px; line-height:1.65; color:#334155; margin:5px 0 0; word-break:keep-all}
  .cd-reg{background:#fff; border:1px solid var(--cd-line); border-radius:13px; padding:12px 14px; margin-bottom:8px}
  .cd-reg-top{display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:4px}
  .cd-reg h4{margin:0 0 3px; font-size:14.5px; font-weight:800; line-height:1.45; color:var(--cd-ink); word-break:keep-all}
  .cd-reg .lead{margin:0; font-size:13px; color:#475569; line-height:1.55; word-break:keep-all}
  .cd-reg details{margin-top:7px}
  .cd-reg summary{cursor:pointer; font-size:12.5px; font-weight:800; color:var(--cd-navy); list-style:none}
  .cd-reg summary::-webkit-details-marker{display:none}
  .cd-reg .more-body{font-size:12.5px; line-height:1.65; color:#334155; margin-top:6px; word-break:keep-all}
  .cd-reg .more-body ul{padding-left:18px; margin:6px 0}
  .cd-reg .impact{background:#f1f5f9; border-radius:9px; padding:8px 10px; margin-top:6px}
  .cd-empty{padding:20px 8px; text-align:center; font-size:13.5px; font-weight:700; color:#64748b}
  .cd-loading{padding:26px 0; font-size:14px; font-weight:700; color:#475569}
  .cd-toast{position:fixed; left:50%; bottom:26px; transform:translateX(-50%) translateY(12px); background:rgba(15,23,42,.92); color:#fff; font-size:13px; font-weight:700; padding:10px 16px; border-radius:999px; z-index:1400; opacity:0; pointer-events:none; transition:opacity .2s, transform .2s; max-width:88vw; text-align:center}
  .cd-toast.show{opacity:1; transform:translateX(-50%) translateY(0)}
  html.cd-modal-lock, body.cd-modal-lock{overflow:hidden !important; overscroll-behavior:none}
  body.cd-modal-lock{position:fixed; left:0; right:0; width:100%}
  @media (max-width:520px){ .cd-title .cd-badge{display:none} .cd-title{gap:6px} }
  html[lang="ja"] .cd-title{font-size:clamp(12.5px,3.6vw,21px); letter-spacing:-.03em}
  @media (min-width:721px){ .cd-modal-bg{align-items:center; padding:22px} .cd-modal{border-radius:20px} }
  @media (max-width:720px){
    .cd-head{padding:18px 16px 16px; border-radius:16px}
    .cd-kpis{grid-template-columns:1fr 1fr; gap:10px}
    .cd-grid2, .cd-grid3{grid-template-columns:1fr; gap:12px}
    .cd-seg button{padding:10px 11px; font-size:13.5px}
    .cd-arrow{width:28px; height:34px; font-size:19px; border-radius:10px}
    .cd-card{padding:16px 15px; border-radius:16px; margin-bottom:14px}
    .cd-sn{padding:14px 15px}
    .cd-sn-co{font-size:16px}
    .cd-res{padding:13px 14px}
    .cd-acc-hint{padding:5px 10px; font-size:12px}
    .cd-cmp-mtabs{display:flex}
    .cd-cmp-grid{display:block}
    .cd-cmp-grid[data-active-tier="law"] .cd-cmp-col:not([data-tier="law"]),
    .cd-cmp-grid[data-active-tier="decree"] .cd-cmp-col:not([data-tier="decree"]),
    .cd-cmp-grid[data-active-tier="rule"] .cd-cmp-col:not([data-tier="rule"]),
    .cd-cmp-grid[data-active-tier="detail"] .cd-cmp-col:not([data-tier="detail"]){display:none}
    .cd-bar-row .bl{flex-basis:88px; font-size:12px}
    .cd-searchbar input{height:46px; font-size:15px}
    .cd-searchbar button{height:46px; padding:0 14px}
    .cd-kv{grid-template-columns:82px 1fr}
    .cd-graph-wrap svg{min-height:0}
  }
  html[lang="ja"] .cd-seg button{font-size:12px; padding:10px 8px; letter-spacing:-.03em}
  html[lang="ja"] .cd-sub, html[lang="ja"] .cd-h3, html[lang="ja"] .cd-lead, html[lang="ja"] .cd-mini .tt, html[lang="ja"] .cd-mini .ds,
  html[lang="ja"] .cd-sn-sum, html[lang="ja"] .cd-viol .vd, html[lang="ja"] .cd-sn-co, html[lang="ja"] .cd-top-row .nm, html[lang="ja"] .cd-acc-hint,
  html[lang="ja"] .cd-kpi .l, html[lang="ja"] .cd-kpi .f, html[lang="ja"] .cd-reg h4, html[lang="ja"] .cd-reg .lead, html[lang="ja"] .cd-res-title,
  html[lang="ja"] .cd-cmp-card .at, html[lang="ja"] .cd-detail h3, html[lang="ja"] .cd-modal-h h3, html[lang="ja"] .cd-zero span{word-break:normal; overflow-wrap:anywhere}
  .cd-card-h > div{min-width:0}
  /* ===== ⑨ 업무별 자가점검 (v51) ===== */
  .cd-sc-lead{margin:0 0 12px; font-size:13.5px; line-height:1.65; color:var(--cd-ink-2, #334155); word-break:keep-all}
  .cd-sc-areas{display:flex; flex-wrap:wrap; gap:6px; margin:0 0 12px}
  .cd-sc-areas .cd-chip{white-space:nowrap}
  .cd-sc-tools{display:flex; align-items:center; justify-content:space-between; gap:8px 12px; flex-wrap:wrap; margin:0 0 12px}
  .cd-sc-picked{font-size:12.5px; font-weight:800; color:#1c3d7a}
  .cd-sc-groups{display:flex; flex-direction:column; gap:12px}
  .cd-sc-group{border:1px solid var(--cd-line, #d5dee9); border-radius:14px; padding:13px 14px; background:#fff}
  .cd-sc-gh{display:flex; align-items:center; gap:7px; margin:0 0 3px; font-size:15px; font-weight:800; color:#12264e; line-height:1.4}
  .cd-sc-gh .ic{font-size:16px; line-height:1}
  .cd-sc-gd{margin:0 0 9px; font-size:12px; font-weight:600; color:#64748b; line-height:1.5; word-break:keep-all}
  .cd-sc-items{display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:7px}
  @media (max-width:720px){ .cd-sc-items{grid-template-columns:1fr} }
  .cd-sc-item{display:flex; align-items:flex-start; gap:8px; padding:9px 10px; border:1.5px solid var(--cd-line-2, #e8edf4); border-radius:11px; background:#f8fafc; cursor:pointer; font-size:13px; font-weight:700; color:#1e293b; line-height:1.5; word-break:keep-all; transition:border-color .15s, background .15s}
  .cd-sc-item:hover{border-color:#9fb3cf; background:#f1f6ff}
  .cd-sc-item input{flex:0 0 auto; width:17px; height:17px; margin:1px 0 0; accent-color:#1c3d7a}
  .cd-sc-item:has(input:checked){border-color:#1c3d7a; background:#eef4ff; color:#12264e}
  .cd-sc-results{margin-top:14px}
  .cd-sc-res-head{display:flex; align-items:baseline; justify-content:space-between; gap:8px 12px; flex-wrap:wrap; margin:0 0 4px}
  .cd-sc-res-head h3{margin:0; font-size:16px; font-weight:800; color:#12264e; line-height:1.4}
  .cd-sc-res-head .cnt{font-size:12.5px; font-weight:800; color:#b45309}
  .cd-sc-res-sub{margin:0 0 10px; font-size:12.5px; font-weight:600; color:#64748b; line-height:1.55}
  .cd-sc-list{display:flex; flex-direction:column; gap:9px}
  .cd-sc-sanc{display:block; width:100%; text-align:left; background:#fff; border:1px solid var(--cd-line, #d5dee9); border-left:4px solid #d97706; border-radius:12px; padding:11px 13px; cursor:pointer; font:inherit; color:inherit; transition:border-color .15s, box-shadow .15s, background .15s}
  .cd-sc-sanc:hover{border-color:#9fb3cf; box-shadow:0 3px 12px rgba(18,38,78,.08); background:#fcfdff}
  .cd-sc-sanc:focus-visible{outline:3px solid #93c5fd; outline-offset:2px}
  .cd-sc-sanc-top{display:flex; align-items:center; gap:5px 8px; flex-wrap:wrap; margin-bottom:5px}
  .cd-sc-co{font-size:14px; font-weight:800; color:#12264e}
  .cd-sc-date{font-size:12px; font-weight:700; color:#475569; font-variant-numeric:tabular-nums}
  .cd-sc-sum{margin:0 0 7px; font-size:13px; font-weight:600; color:#1e293b; line-height:1.6; word-break:keep-all; overflow-wrap:anywhere}
  .cd-sc-meta{display:flex; flex-wrap:wrap; gap:4px 12px; font-size:11.8px; font-weight:600; color:#475569; line-height:1.55; word-break:keep-all; overflow-wrap:anywhere}
  .cd-sc-meta b{color:#12264e; font-weight:800; margin-right:3px}
  .cd-sc-tags{display:flex; align-items:center; gap:5px; flex-wrap:wrap; margin-top:7px; font-size:11.5px; font-weight:700; color:#64748b}
  .cd-sc-more{display:inline-block; margin-top:7px; font-size:12px; font-weight:800; color:#1d4ed8}
  .cd-sc-empty{margin:0; padding:14px 6px; text-align:center; font-size:13px; font-weight:600; color:#64748b; line-height:1.6}
  .cd-sc-hint{margin:8px 0 0; font-size:12px; font-weight:600; color:#94a3b8; line-height:1.55; text-align:center}
  html[lang="ja"] .cd-sc-lead, html[lang="ja"] .cd-sc-item, html[lang="ja"] .cd-sc-sum, html[lang="ja"] .cd-sc-meta,
  html[lang="ja"] .cd-sc-gh, html[lang="ja"] .cd-sc-gd{word-break:normal; overflow-wrap:anywhere}
  /* v123: 책무구조도(지배구조법) 요약·저축은행 시행 일정 카드 */
  .cd-duty-grid{display:grid; grid-template-columns:1fr 1fr; gap:10px; margin:0 0 4px}
  .cd-duty{background:#f8fafc; border:1px solid var(--cd-line); border-radius:14px; padding:12px 14px; min-width:0; overflow-wrap:anywhere}
  .cd-duty.is-done{background:#fff7f7; border-color:#fecaca}
  .cd-duty .dh{display:flex; gap:6px; flex-wrap:wrap; align-items:center; margin:0 0 7px}
  .cd-duty .dstep{display:inline-flex; align-items:center; font-size:11.5px; font-weight:800; color:#fff; background:#be123c; border-radius:8px; padding:3px 8px; line-height:1.35; white-space:normal}
  .cd-duty.is-planned .dstep{background:#475569}
  .cd-duty .dstatus{font-size:12px; font-weight:800; line-height:1.45}
  .cd-duty.is-done .dstatus{color:#b91c1c}
  .cd-duty.is-planned .dstatus{color:#475569}
  .cd-duty .dt{font-size:15px; font-weight:800; color:var(--cd-navy); line-height:1.45; word-break:keep-all}
  .cd-duty .ddl{display:inline-flex; align-items:center; margin:7px 0 0; font-size:13px; font-weight:800; color:#0f172a; background:#fff; border:1px solid var(--cd-line); border-radius:9px; padding:4px 9px; line-height:1.35}
  .cd-duty .dn{font-size:12.3px; font-weight:600; color:#475569; line-height:1.55; margin:6px 0 0; word-break:keep-all; overflow-wrap:anywhere}
  .cd-duty-pts{margin:10px 0 0; padding:0; list-style:none; display:flex; flex-direction:column; gap:5px}
  .cd-duty-pts li{position:relative; padding-left:13px; font-size:13px; font-weight:600; color:#1e293b; line-height:1.6; word-break:keep-all; overflow-wrap:anywhere}
  .cd-duty-pts li:before{content:'·'; position:absolute; left:2px; top:0; font-weight:900; color:#be123c}
  .cd-duty-chips{margin-top:10px}
  .cd-duty-src{display:flex; flex-direction:column; gap:3px; margin:8px 0 0; font-size:11.5px; font-weight:600; color:#64748b; line-height:1.5; overflow-wrap:anywhere}
  .cd-duty-src a{color:#1d4ed8; text-decoration:none}
  .cd-duty-src a:hover{text-decoration:underline}
  html[lang="ja"] .cd-duty .dt, html[lang="ja"] .cd-duty .dn, html[lang="ja"] .cd-duty-pts li{word-break:normal}
  @media (max-width:720px){ .cd-duty-grid{grid-template-columns:1fr} }
  `;
  function injectCSS() {
    if (state.cssInjected) return;
    var st = document.createElement('style');
    st.id = 'compliance-desk-css';
    st.textContent = CSS;
    document.head.appendChild(st);
    state.cssInjected = true;
  }

  /* =========================================================
     스켈레톤 · 상단 세그먼트 내비게이션
     ========================================================= */
  function skeletonHtml() {
    var segBtns = SEGS.map(function (s) {
      return '<button type="button" data-action="seg" data-seg="' + s.id + '">' + esc(s.label) + '</button>';
    }).join('');
    var dots = SEGS.map(function (s) {
      return '<button type="button" data-action="seg" data-seg="' + s.id + '" aria-label="' + esc(s.label) + '" aria-pressed="false"><i></i></button>';
    }).join('');
    var panels = SEGS.map(function (s) {
      return '<div class="cd-panel" data-panel="' + s.id + '"' + (s.id === state.seg ? '' : ' hidden') + '></div>';
    }).join('');
    return '<div class="cd">' +
      '<div class="cd-head">' +
        '<div class="cd-head-top">' +
          '<h2 class="cd-title">⚖️ 준법감시 Compliance Intelligence <span class="cd-badge">1·2단계</span></h2>' +
          '<span class="cd-ver">기준일 ' + esc(DATA.meta.asOfDate) + '</span>' +
        '</div>' +
        '<p class="cd-lead">상호저축은행법·금융소비자 보호에 관한 법률·신용정보법·지배구조법의 현행 조문을 검색·비교하고, 금융감독원 공개 제재사례와 양방향으로 연결해 보는 준법감시 데스크입니다. 업무별 교차 탐색·금융위 법령해석·신·구 조문 비교는 2단계 메뉴를 열 때만 지연 로딩합니다.</p>' +
        '<div class="cd-zero" role="note">🔒 <span><b>Zero-Data</b> — 내부 문서 업로드·고객정보 수집·외부 AI 호출 없음</span></div>' +
        '<div class="cd-topnav">' +
          '<button type="button" class="cd-arrow cd-arrow-prev" data-action="seg-nav" data-dir="-1" aria-label="이전 화면">‹</button>' +
          '<div class="cd-topseg"><div class="cd-seg" role="group" aria-label="준법감시 화면 전환">' + segBtns + '</div></div>' +
          '<button type="button" class="cd-arrow cd-arrow-next" data-action="seg-nav" data-dir="1" aria-label="다음 화면">›</button>' +
        '</div>' +
        '<div class="cd-dots" role="tablist" aria-label="준법감시 화면 전환">' + dots + '</div>' +
      '</div>' +
      panels +
    '</div>';
  }

  var navRaf = 0;
  function updateNav() {
    if (!state.root) return;
    var nav = qs('.cd-topnav');
    var seg = qs('.cd-seg');
    if (!nav || !seg) return;
    var prev = qs('[data-action="seg-nav"][data-dir="-1"]');
    var next = qs('[data-action="seg-nav"][data-dir="1"]');
    nav.classList.remove('cd-nav-static');
    var max = seg.scrollWidth - seg.clientWidth;
    if (max <= 2) {
      nav.classList.add('cd-nav-static');
      seg.classList.remove('is-more-l', 'is-more-r');
      if (prev) prev.disabled = true;
      if (next) next.disabled = true;
      return;
    }
    var btns = seg.querySelectorAll('button');
    var sr = seg.getBoundingClientRect();
    var startEdge = 0, endEdge = max;
    if (btns.length) {
      var fb = btns[0].getBoundingClientRect(), lb = btns[btns.length - 1].getBoundingClientRect();
      startEdge = Math.max(0, fb.left - sr.left + seg.scrollLeft);
      endEdge = Math.min(max, lb.right - sr.left + seg.scrollLeft - seg.clientWidth);
    }
    var canL = seg.scrollLeft > startEdge + 2;
    var canR = seg.scrollLeft < endEdge - 2;
    seg.classList.toggle('is-more-l', canL);
    seg.classList.toggle('is-more-r', canR);
    if (prev) prev.disabled = !canL;
    if (next) next.disabled = !canR;
  }
  function scheduleNav() {
    if (navRaf) return;
    navRaf = requestAnimationFrame(function () { navRaf = 0; updateNav(); });
  }
  function centerSegButton(segId) {
    var seg = qs('.cd-seg');
    if (!seg) return;
    var btn = seg.querySelector('[data-action="seg"][data-seg="' + segId + '"]');
    if (!btn || seg.scrollWidth <= seg.clientWidth + 2) return;
    try {
      var br = btn.getBoundingClientRect(), sr = seg.getBoundingClientRect();
      var max = seg.scrollWidth - seg.clientWidth;
      var target = seg.scrollLeft + (br.left - sr.left) - (seg.clientWidth - br.width) / 2;
      target = Math.max(0, Math.min(max, target));
      if (typeof seg.scrollTo === 'function') seg.scrollTo({ left: target, behavior: 'smooth' });
      else seg.scrollLeft = target;
    } catch (e) {}
  }

  function applySeg(opts) {
    opts = opts || {};
    if (!state.root) return;
    var seg = state.seg;
    qsa('.cd-seg button[data-seg]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.seg === seg ? 'true' : 'false');
    });
    qsa('.cd-dots button[data-seg]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.seg === seg ? 'true' : 'false');
    });
    qsa('.cd-panel').forEach(function (p) { p.hidden = p.dataset.panel !== seg; });
    if (seg === 'dashboard') renderDashboard();
    else if (seg === 'search') renderSearch();
    else if (seg === 'map') renderMap();
    else if (seg === 'compare') renderCompare();
    else if (seg === 'sanctions') renderSanctions();
    else if (seg === 'cross' || seg === 'interp' || seg === 'amend') renderP2(seg);
    else if (seg === 'selfcheck') renderSelfCheck();
    centerSegButton(seg);
    scheduleNav();
    if (opts.scroll) {
      try {
        var top = state.root.getBoundingClientRect().top + window.scrollY - 12;
        markScrollIntent(1000);
        window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      } catch (e) {}
    }
  }
  function setSeg(seg, opts) {
    if (!SEGS.some(function (s) { return s.id === seg; })) return;
    state.seg = seg;
    applySeg(opts);
  }

  /* =========================================================
     ① 종합 대시보드
     ========================================================= */
  function vbarChart(items, unit) {
    var max = 1;
    items.forEach(function (it) { if (it.count > max) max = it.count; });
    return '<div class="cd-vbars">' + items.map(function (it) {
      var h = Math.max(6, Math.round(it.count / max * 100));
      return '<div class="cd-vbar"><div class="bv">' + it.count + (unit || '') + '</div>' +
        '<div class="bf" style="height:' + h + '%"></div><div class="bl">' + esc(it.label) + '</div></div>';
    }).join('') + '</div>';
  }
  function hbarChart(items, cls) {
    var max = 1;
    items.forEach(function (it) { if (it.count > max) max = it.count; });
    return items.map(function (it) {
      var w = Math.max(3, Math.round(it.count / max * 100));
      return '<div class="cd-bar-row"><div class="bl" title="' + esc(it.label) + '">' + esc(it.label) + '</div>' +
        '<div class="bt"><div class="bf" style="width:' + w + '%' + (cls && it.color ? ';background:' + it.color : '') + '"></div></div>' +
        '<div class="bv">' + it.count + '</div></div>';
    }).join('');
  }
  function regStatusClass(st) {
    if (st === '입법예고') return 'orange';
    if (st === '시행예정') return 'purple';
    if (st === '추진중') return 'gray';
    return 'law';
  }
  function regCardHtml(r, i) {
    return '<article class="cd-reg' + (r.hot ? ' hot' : '') + '">' +
      '<div class="cd-reg-top"><span class="cd-tag ' + regStatusClass(r.status) + '">' + esc(r.status) + '</span>' +
      cdNewBadge(cdRegIsNew(r)) +
      '<span class="cd-tag gray">' + esc(r.shortDate) + '</span></div>' +
      '<h4>' + esc(r.title) + '</h4>' +
      '<p class="lead">' + esc(r.lead) + '</p>' +
      '<details><summary>세부 내용·업권 영향 보기 ▾</summary>' +
        '<div class="more-body">' +
          '<div><b>' + esc(r.date) + '</b> · 주관 ' + esc(r.org) + '</div>' +
          '<div>' + esc(r.meta) + '</div>' +
          '<ul>' + (r.points || []).map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ul>' +
          '<div class="impact"><b>업권 영향</b> — ' + esc(r.impact) + '</div>' +
          ((r.id === 'reg-5' && DATA.pfBenchmark && DATA.pfBenchmark.line) ? '<div class="pf-bench" style="margin-top:6px;color:#64748b">업권 벤치마크: ' + esc(DATA.pfBenchmark.line) + '</div>' : '') +
          '<div style="margin-top:6px;color:#64748b">출처: ' + esc(r.src) + '</div>' +
        '</div>' +
      '</details>' +
    '</article>';
  }
  /* v123: 책무구조도(지배구조법) 요약 · 저축은행 자산규모별 시행 일정 카드 */
  function dutyCardHtml() {
    var ds = DATA && DATA.dutyStructure;
    if (!ds || !ds.rows) return '';
    var n = (articlesByFamily.fscgov || []).length;
    var rowsHtml = ds.rows.map(function (r) {
      var done = r.tone === 'done';
      return '<div class="cd-duty ' + (done ? 'is-done' : 'is-planned') + '">' +
        '<div class="dh"><span class="dstep">' + esc(r.label) + '</span><span class="dstatus">' + esc(r.status) + '</span></div>' +
        '<div class="dt">' + esc(r.target) + '</div>' +
        '<div><span class="ddl">' + esc(r.deadline) + '</span></div>' +
        '<div class="dn">' + esc(r.note) + '</div>' +
      '</div>';
    }).join('');
    var ptsHtml = (ds.points || []).map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('');
    var srcHtml = (ds.sources || []).map(function (s) {
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label) + '</a>';
    }).join('');
    return '<section class="cd-card cd-duty-card" id="cd-duty-card">' +
      '<div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">📋</span>' + esc(ds.title) + ' <span class="cd-tag gray">기준일 ' + esc(ds.asOf) + '</span></h3>' +
      '<p class="cd-sub">' + esc(ds.lead) + '</p></div></div>' +
      '<div class="cd-duty-grid">' + rowsHtml + '</div>' +
      '<ul class="cd-duty-pts">' + ptsHtml + '</ul>' +
      '<div class="cd-chips cd-duty-chips" role="group" aria-label="지배구조법 바로가기">' +
        '<button type="button" class="cd-chip" data-action="duty-search">지배구조법 조문 보기 <span class="cnt">' + n + '조문</span></button>' +
        '<button type="button" class="cd-chip" data-action="open-map-by-law" data-family="fscgov">지배구조법 관계도</button>' +
        '<button type="button" class="cd-chip" data-action="open-compare" data-family="fscgov" data-topic="all">지배구조법 다단 비교</button>' +
      '</div>' +
      '<div class="cd-duty-src"><span>공식 출처</span>' + srcHtml + '</div>' +
    '</section>';
  }
  function renderDashboard() {
    var panel = qs('.cd-panel[data-panel="dashboard"]');
    if (!panel || !DATA) return;
    var st = DATA.stats;
    var sanctions = DATA.sanctions.slice().sort(function (a, b) { return b.sanctionDate.localeCompare(a.sanctionDate); });
    var recent = sanctions.slice(0, 3);
    var upcoming = DATA.regs.filter(function (r) { return r.status === '입법예고' || r.status === '추진중' || r.status === '시행예정'; }).slice(0, 3);
    var topArt = (st.topArticles || [])[0];
    var topArtLabel = '-';
    if (topArt && byId[topArt.articleId]) {
      var ta = byId[topArt.articleId];
      topArtLabel = lawName(ta.lawId) + ' ' + artLabel(ta);
    }
    var famDefaultTopic = { shbsb: 'loan', fscpa: 'consumer', cia: 'ci_collect', fscgov: 'ic' };

    var html = '';
    /* 1) 통합 검색 + 4법 칩 (간결하게) */
    html += '<section class="cd-card">' +
      '<div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">🔍</span>통합 검색 · 4법 바로가기</h3>' +
      '<p class="cd-sub">약칭(금소법·저축은행법·신정법·지배구조법)과 조문번호(제19조)를 함께 인식합니다. 검색어를 입력하고 Enter를 누르면 ② 법령 통합 검색으로 이동합니다.</p></div></div>' +
      '<form class="cd-searchbar" data-search-form>' +
        '<input id="cd-dash-q" type="search" autocomplete="off" placeholder="법령·조문번호·키워드 검색 (예: 금소법 설명의무, 제19조, 대손충당금)" aria-label="준법감시 통합 검색">' +
        '<button type="submit">검색</button>' +
      '</form>' +
      '<div class="cd-chips" role="group" aria-label="법령 바로가기">' +
        ['shbsb', 'fscpa', 'cia', 'fscgov'].map(function (fam) {
          var n = (articlesByFamily[fam] || []).length;
          return '<button type="button" class="cd-chip" data-action="open-compare" data-family="' + fam + '" data-topic="' + famDefaultTopic[fam] + '">' +
            esc(FAMILY_SHORT[fam]) + ' <span class="cnt">' + n + '조문</span></button>' +
            '<button type="button" class="cd-chip" data-action="open-map-by-law" data-family="' + fam + '">' + esc(FAMILY_SHORT[fam]) + ' 관계도</button>';
        }).join('') +
      '</div>' +
    '</section>';

    /* 2) 핵심 KPI 4개 */
    html += '<div class="cd-kpis">' +
      '<div class="cd-kpi"><div class="l">수록 법령 조문</div><div class="v">' + st.articleCount + '<small>개</small></div><div class="f">법령 ' + st.lawCount + '개 · 4법 + 시행령·감독규정·시행세칙</div></div>' +
      '<div class="cd-kpi"><div class="l">공개 제재사례</div><div class="v">' + st.sanctionCount + '<small>건</small></div><div class="f">금감원 검사제재현황 · 2020~2026년 저축은행</div></div>' +
      '<div class="cd-kpi"><div class="l">최다 위반 조문</div><div class="v">' + (topArt ? topArt.count : 0) + '<small>건</small></div><div class="f">' + esc(topArtLabel) + '</div></div>' +
      '<div class="cd-kpi"><div class="l">규제·정책 동향</div><div class="v">' + st.regCount + '<small>건</small></div><div class="f">입법예고·추진·시행예정 포함</div></div>' +
    '</div>';

    /* 3) 책무구조도 · 저축은행 시행 일정 (v123) */
    html += dutyCardHtml();

    /* 4) 최근 제재 공개 + 5) 시행 예정 · 추진 규제 */
    html += '<div class="cd-grid2">' +
      '<section class="cd-card"><div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">①</span>최근 제재 공개</h3><p class="cd-sub">금융감독원 검사제재현황 최신 3건 · 카드를 누르면 상세 제재내용이 열립니다.</p></div></div>' +
        '<div class="cd-mini-list">' + (recent.length ? recent.map(function (s) {
          return '<button type="button" class="cd-mini" data-action="open-sanction" data-id="' + esc(s.id) + '">' +
            '<div class="top"><span class="cd-tag red">' + esc(fmtDate(s.sanctionDate)) + '</span>' + cdNewBadge(cdSanctionIsNew(s)) + '<span class="mybank-label" data-mybank-name="' + esc(s.company) + '">' + esc(s.company) + '</span>' +
            (s.sanctions.fine && s.sanctions.fine !== '미확인' ? '<span class="cd-tag orange">과태료 ' + esc(s.sanctions.fine) + '</span>' : '') + '</div>' +
            '<div class="tt">' + esc(s.summary) + '</div>' +
            '<div class="ds">' + esc((s.violations || []).map(function (v) { return v.title; }).join(' · ')) + '</div></button>';
        }).join('') : '<p class="cd-empty">공개된 제재사례가 없습니다.</p>') + '</div>' +
        '<div class="cd-dash-more"><button type="button" class="cd-btn ghost" data-action="seg" data-seg="sanctions">전체 ' + st.sanctionCount + '건 보기 →</button></div>' +
      '</section>' +
      '<section class="cd-card"><div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">②</span>시행 예정 · 추진 규제</h3><p class="cd-sub">입법예고·추진중·시행예정 항목입니다. 자세한 내용은 아래 규제 동향 카드에 있습니다.</p></div></div>' +
        '<div class="cd-mini-list">' + (upcoming.length ? upcoming.map(function (r) {
          return '<button type="button" class="cd-mini" data-action="jump-regs">' +
            '<div class="top"><span class="cd-tag ' + regStatusClass(r.status) + '">' + esc(r.status) + '</span>' + cdNewBadge(cdRegIsNew(r)) + '<span>' + esc(r.shortDate) + '</span></div>' +
            '<div class="tt">' + esc(r.title) + '</div><div class="ds">' + esc(r.lead) + '</div></button>';
        }).join('') : '<p class="cd-empty">예정된 규제 항목이 없습니다.</p>') + '</div>' +
      '</section>' +
    '</div>';

    /* 5) 규제·정책 동향 · 캘린더 — 기본 접힘 아코디언 */
    html += '<section class="cd-card" id="cd-regs-card">' +
      '<details class="cd-acc" id="cd-regs">' +
        '<summary class="cd-acc-sum">' +
          '<h3 class="cd-h3"><span class="cd-num">③</span>금융 규제·정책 동향 · 캘린더</h3>' +
          '<span class="cd-tag gray">' + DATA.regs.length + '건</span>' +
          '<span class="cd-acc-hint"><span class="cd-acc-when-closed">▾ ' + DATA.regs.length + '건 펼쳐보기</span><span class="cd-acc-when-open">▴ 접기</span></span>' +
        '</summary>' +
        '<p class="cd-sub">기존 이슈·규제 탭에 있던 규제·정책 동향을 준법감시 탭으로 옮겨 정리했습니다. 발표 시점·주관 기관·업권 영향을 함께 봅니다.</p>' +
        '<div class="cd-acc-body">' + DATA.regs.map(regCardHtml).join('') + '</div>' +
      '</details>' +
    '</section>';

    setPanelHtml(panel, html);
  }

  /* =========================================================
     ② 법령 통합 검색 (Legal Search)
     ========================================================= */
  var RE_ART_Q = /^\s*제?\s*(\d+)\s*조(?:\s*의\s*(\d+))?\s*$/;

  function parseSearch(raw) {
    var q = String(raw == null ? '' : raw).trim();
    var compactQ = compact(q);
    var tokens = q.split(/\s+/).filter(Boolean);
    var terms = [];
    function addTerm(t) {
      t = String(t || '').trim();
      if (!t) return;
      var c = compact(t);
      if (!c) return;
      for (var i = 0; i < terms.length; i++) if (compact(terms[i]) === c) return;
      terms.push(t);
    }
    tokens.forEach(addTerm);
    if (compactQ && tokens.length > 1) addTerm(q);
    /* 약칭·동의어 확장 */
    var syn = DATA.synonyms || {};
    Object.keys(syn).forEach(function (k) {
      var ck = compact(k);
      if (ck && compactQ.indexOf(ck) >= 0) {
        addTerm(syn[k]);
        String(syn[k]).split(/\s+/).forEach(addTerm);
      }
    });
    /* 법령 약칭 직접 확장 */
    if (compactQ.indexOf('금소법') >= 0) { addTerm('금융소비자 보호에 관한 법률'); }
    if (compactQ.indexOf('저축은행법') >= 0) addTerm('상호저축은행법');
    if (compactQ.indexOf('신정법') >= 0 || compactQ.indexOf('신용정보법') >= 0) addTerm('신용정보의 이용 및 보호에 관한 법률');
    var artNo = null;
    var m = RE_ART_Q.exec(q);
    if (m) artNo = '제' + m[1] + '조' + (m[2] ? '의' + m[2] : '');
    else {
      var am = /(제?\s*\d+\s*조(?:\s*의\s*\d+)?)/.exec(q);
      if (am && compactQ.length <= compact(am[1]).length + 6) artNo = compact(am[1]).replace(/\s+/g, '');
    }
    var famHint = null;
    if (/금소법|금융소비자법|금융소비자보호|금융소비자\s*보호/.test(q)) famHint = 'fscpa';
    else if (/저축은행법|상호저축은행|상저법/.test(q)) famHint = 'shbsb';
    else if (/신정법|신용정보법|신용정보의\s*이용/.test(q)) famHint = 'cia';
    return { raw: q, compact: compactQ, tokens: tokens, terms: terms, artNo: artNo, famHint: famHint };
  }

  function countOcc(hay, needle) {
    if (!needle || !hay) return 0;
    var c = 0, i = 0;
    while ((i = hay.indexOf(needle, i)) >= 0) { c++; i += needle.length; if (c >= 20) break; }
    return c;
  }

  function scoreArticle(a, pq) {
    var s = 0;
    var cArt = compact(a.articleNo);
    var cTitle = compact(a.title || '');
    var cLaw = compact(lawFullName(a.lawId) + ' ' + lawName(a.lawId));
    var cTopicText = compact((a.topics || []).map(function (t) { return (DATA.topics && DATA.topics[t]) || t; }).join(' '));
    if (pq.artNo) {
      if (cArt === compact(pq.artNo)) s += 260;
      else if (cArt.indexOf(compact(pq.artNo)) >= 0) s += 90;
    }
    if (pq.famHint && lawFamily(a.lawId) === pq.famHint) s += 100;
    var body = norm[a.id] || compact(a.articleNo + ' ' + (a.title || '') + ' ' + a.text);
    pq.terms.forEach(function (t) {
      var ct = compact(t);
      if (!ct) return;
      if (cArt === ct) s += 220;
      else if (cArt.indexOf(ct) >= 0) s += 40;
      if (cTitle && cTitle === ct) s += 120;
      else if (cTitle && cTitle.indexOf(ct) >= 0) s += 55;
      if (cLaw.indexOf(ct) >= 0) s += 30;
      if (cTopicText.indexOf(ct) >= 0) s += 34;
      var occ = countOcc(body, ct);
      if (occ) s += Math.min(36, 4 + occ * 3);
    });
    return s;
  }

  function hlHtml(text, terms) {
    var out = esc(text == null ? '' : text);
    var list = (terms || []).filter(function (t) { return compact(t).length >= 1; })
      .sort(function (a, b) { return b.length - a.length; });
    if (!list.length) return out;
    var seen = {};
    list.forEach(function (t) {
      var key = compact(t);
      if (seen[key]) return; seen[key] = 1;
      var re = new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      out = out.replace(re, function (m) { return '<mark>' + m + '</mark>'; });
    });
    return out;
  }

  function isFav(id) { return state.favs.indexOf(id) >= 0; }
  function toggleFav(id) {
    var i = state.favs.indexOf(id);
    if (i >= 0) state.favs.splice(i, 1); else state.favs.push(id);
    lsSet(LS_FAVS, state.favs);
    toast(i >= 0 ? '즐겨찾기에서 뺐습니다.' : '즐겨찾기에 추가했습니다.');
  }

  function topicsHtml(a, max) {
    var ts = a.topics || [];
    var shown = max ? ts.slice(0, max) : ts;
    var html = shown.map(function (t) {
      return '<span class="cd-tag purple">' + esc((DATA.topics && DATA.topics[t]) || t) + '</span>';
    }).join('');
    if (max && ts.length > shown.length) {
      html += '<span class="cd-tag gray">+' + (ts.length - shown.length) + '</span>';
    }
    return html;
  }
  function linkageChips(ids, opts) {
    opts = opts || {};
    if (!ids || !ids.length) return '<span class="cd-count">없음</span>';
    return ids.map(function (id) {
      var a = byId[id];
      if (!a) return '';
      return '<button type="button" class="cd-linkchip" data-action="' + (opts.action || 'focus-article') + '" data-id="' + esc(id) + '">' +
        '<b>' + esc(a.articleNo) + '</b> ' + esc((a.title || '').slice(0, 22)) + ' · ' + esc((TIER_LABEL[a.tier] || a.tier)) + '</button>';
    }).join('');
  }
  function sanctionLinkChips(a) {
    var list = sanctionsByArticle[a.id] || [];
    if (!list.length) return '<span class="cd-count">연결된 공개 제재사례가 없습니다.</span>';
    return list.map(function (s) {
      return '<button type="button" class="cd-linkchip orange" data-action="open-sanction" data-id="' + esc(s.id) + '">' +
        '<b>' + esc(s.sanctionDate) + '</b> <span class="mybank-label" data-mybank-name="' + esc(s.company) + '">' + esc(s.company) + '</span> · ' + esc((s.violations && s.violations[0] ? s.violations[0].title : '').slice(0, 24)) + '</button>';
    }).join('');
  }

  function articleDetailHtml(a) {
    return '<div class="cd-detail" id="cd-article-detail" data-article-id="' + esc(a.id) + '">' +
      '<div class="cd-meta-line">' +
        '<span class="cd-tag ' + esc(a.tier) + '">' + esc(TIER_LABEL[a.tier] || a.tier) + '</span>' +
        '<span class="cd-tag gray">' + esc(lawFullName(a.lawId)) + '</span>' +
        '<span>시행 ' + esc(fmtDate(a.effectiveDate)) + '</span><span>· 기준일 ' + esc(fmtDate(a.asOfDate)) + '</span>' +
      '</div>' +
      '<h3>' + esc(a.articleNo) + (a.title ? ' ' + esc(a.title) : '') + '</h3>' +
      '<div class="cd-meta-line">' + topicsHtml(a) + '</div>' +
      '<div class="cd-article-text" data-i18n-skip>' + esc(a.text) + '</div>' +
      '<div class="cd-subhead">위임 조문 (아래 위계로 위임) · ' + (a.delegatesTo || []).length + '</div>' +
      '<div class="cd-linkchips">' + linkageChips(a.delegatesTo) + '</div>' +
      '<div class="cd-subhead">인용 조문 (본문에서 인용) · ' + (a.cites || []).length + '</div>' +
      '<div class="cd-linkchips">' + linkageChips(a.cites) + '</div>' +
      '<div class="cd-subhead">연결 제재사례 · ' + ((sanctionsByArticle[a.id] || []).length) + '건</div>' +
      '<div class="cd-linkchips">' + sanctionLinkChips(a) + '</div>' +
      '<div class="cd-res-actions">' +
        '<button type="button" class="cd-btn blue" data-action="open-map" data-id="' + esc(a.id) + '">③ 관계도에서 보기</button>' +
        '<button type="button" class="cd-btn ghost" data-action="open-compare" data-family="' + esc(lawFamily(a.lawId)) + '" data-topic="' + esc((a.topics && a.topics[0]) || '') + '" data-article="' + esc(a.id) + '">④ 다단 비교</button>' +
        '<button type="button" class="cd-btn ghost" data-action="sanc-by-article" data-id="' + esc(a.id) + '">⑤ 제재사례에서 보기</button>' +
        '<button type="button" class="cd-btn ghost" data-action="copy" data-id="' + esc(a.id) + '">원문 복사</button>' +
        '<button type="button" class="cd-btn ghost" data-action="close-detail">닫기</button>' +
      '</div>' +
    '</div>';
  }

  function filteredSearchArticles() {
    var pq = parseSearch(state.searchQuery);
    var list = DATA.articles.filter(function (a) {
      if (state.searchFamily !== 'all' && lawFamily(a.lawId) !== state.searchFamily) return false;
      if (state.searchTier !== 'all' && a.tier !== state.searchTier) return false;
      if (state.searchFavOnly && !isFav(a.id)) return false;
      return true;
    });
    var hasQuery = !!pq.compact;
    if (hasQuery) {
      var scored = list.map(function (a) { return { a: a, s: scoreArticle(a, pq) }; })
        .filter(function (x) { return x.s > 0 || (state.searchFavOnly); });
      scored.sort(function (x, y) { return y.s - x.s || (x.a.lawId < y.a.lawId ? -1 : 1); });
      return { pq: pq, list: scored.map(function (x) { return x.a; }) };
    }
    return { pq: pq, list: list };
  }

  function updateSearchResults() {
    var host = qs('#cd-search-results');
    var countEl = qs('#cd-search-count');
    if (!host) return;
    var res = filteredSearchArticles();
    var pq = res.pq;
    var list = res.list;
    var total = list.length;
    var LIMIT = 60;
    var shown = list.slice(0, LIMIT);
    if (countEl) {
      countEl.textContent = pq.raw ? ('검색어 "' + pq.raw + '" · 가중치 순 ' + total + '건' + (total > LIMIT ? ' (상위 ' + LIMIT + '건 표시)' : '')) :
        ('전체 ' + DATA.articles.length + '개 조문 중 ' + total + '개' + (total > LIMIT ? ' (상위 ' + LIMIT + '건 표시)' : '') + ' · 검색어를 입력하면 가중치 순으로 정렬합니다');
    }
    var html = '';
    if (state.focusArticle && byId[state.focusArticle]) html += articleDetailHtml(byId[state.focusArticle]);
    if (!shown.length) {
      html += '<div class="cd-card"><p class="cd-empty">조건에 맞는 조문이 없습니다. 약칭(금소법·저축은행법·신정법)이나 조문번호(예: 제19조)로 다시 검색해 보세요.</p></div>';
      preserveScroll(function () { host.innerHTML = html; });
      return;
    }
    html += '<div class="cd-results">' + shown.map(function (a) {
      var sn = (sanctionsByArticle[a.id] || []).length;
      var focus = state.focusArticle === a.id ? ' focus' : '';
      var snip = a.text.length > 190 ? a.text.slice(0, 190) + '…' : a.text;
      return '<article class="cd-res' + focus + '" data-article-id="' + esc(a.id) + '">' +
        '<div class="cd-res-top">' +
          '<span class="cd-tag ' + esc(a.tier) + '">' + esc(TIER_LABEL[a.tier] || a.tier) + '</span>' +
          '<span class="cd-tag gray">' + esc(lawName(a.lawId)) + '</span>' +
          topicsHtml(a, 1) +
          (sn ? '<span class="cd-tag orange">제재 ' + sn + '건</span>' : '') +
        '</div>' +
        '<h4 class="cd-res-title"><button type="button" data-action="focus-article" data-id="' + esc(a.id) + '">' +
          esc(a.articleNo) + (a.title ? ' ' + esc(a.title) : '') + '</button></h4>' +
        '<p class="cd-snip cd-clamp3" data-i18n-skip>' + hlHtml(snip, pq.tokens) + '</p>' +
        '<div class="cd-res-actions">' +
          '<button type="button" class="cd-btn sm ghost" data-action="focus-article" data-id="' + esc(a.id) + '">원문 펼치기</button>' +
          '<button type="button" class="cd-btn sm ghost" data-action="open-map" data-id="' + esc(a.id) + '">③ 관계도</button>' +
          '<button type="button" class="cd-btn sm ghost" data-action="open-compare" data-family="' + esc(lawFamily(a.lawId)) + '" data-topic="' + esc((a.topics && a.topics[0]) || '') + '" data-article="' + esc(a.id) + '">④ 비교</button>' +
          '<button type="button" class="cd-btn sm ghost" data-action="sanc-by-article" data-id="' + esc(a.id) + '">⑤ 제재 ' + sn + '건</button>' +
          '<button type="button" class="cd-btn sm ' + (isFav(a.id) ? 'blue' : 'ghost') + '" data-action="fav" data-id="' + esc(a.id) + '" aria-pressed="' + (isFav(a.id) ? 'true' : 'false') + '">' + (isFav(a.id) ? '★ 즐겨찾기' : '☆ 즐겨찾기') + '</button>' +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
    preserveScroll(function () { host.innerHTML = html; });
  }

  function renderSearch() {
    var panel = qs('.cd-panel[data-panel="search"]');
    if (!panel || !DATA) return;
    var famChips = [['all', '전체 법령']].concat(['shbsb', 'fscpa', 'cia', 'fscgov'].map(function (f) {
      return [f, FAMILY_SHORT[f] + ' ' + (articlesByFamily[f] || []).length + '조문'];
    }));
    var tiers = [['all', '전체 위계'], ['law', '법률'], ['decree', '시행령'], ['rule', '감독규정'], ['detail', '시행세칙']];
    var synList = Object.keys(DATA.synonyms || {}).slice(0, 26);
    var panelHtml =
      '<section class="cd-card">' +
        '<div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">②</span>법령 통합 검색 <span class="cd-badge" style="color:#1d4ed8;border-color:#93c5fd;background:#eff6ff">Legal Search</span></h3>' +
        '<p class="cd-sub">약칭·동의어 사전과 조문번호를 함께 인식하는 규칙 기반 가중치 검색입니다. 4법(상호저축은행법·금소법·신용정보법·지배구조법)과 하위법령 ' + DATA.articles.length + '개 조문에서 찾습니다.</p></div></div>' +
        '<div class="cd-search-head">' +
          '<div class="cd-search-row">' +
            '<input id="cd-search-q" type="search" autocomplete="off" value="' + esc(state.searchQuery) + '" placeholder="약칭·조문번호·키워드 (예: 금소법 설명의무, 제19조, 대손충당금, 신정법 유출)" aria-label="법령 통합 검색어">' +
            '<select id="cd-search-tier" aria-label="법령 위계 필터">' + tiers.map(function (t) {
              return '<option value="' + t[0] + '"' + (state.searchTier === t[0] ? ' selected' : '') + '>' + t[1] + '</option>';
            }).join('') + '</select>' +
            '<button type="button" class="cd-chip" data-action="search-favonly" aria-pressed="' + (state.searchFavOnly ? 'true' : 'false') + '">★ 즐겨찾기만</button>' +
          '</div>' +
          '<div class="cd-chips" role="group" aria-label="법령 가족 필터">' + famChips.map(function (f) {
            return '<button type="button" class="cd-chip" data-action="search-family" data-family="' + f[0] + '" aria-pressed="' + (state.searchFamily === f[0] ? 'true' : 'false') + '">' + esc(f[1]) + '</button>';
          }).join('') + '</div>' +
          '<div class="cd-count" id="cd-search-count"></div>' +
        '</div>' +
        '<div id="cd-search-results"></div>' +
      '</section>' +
      '<section class="cd-card">' +
        '<div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">📖</span>동의어 · 약칭 사전</h3>' +
        '<p class="cd-sub">아래 약칭을 누르면 바로 검색됩니다. 예: 금소법 = 금융소비자 보호에 관한 법률, 저축은행법 = 상호저축은행법, 신정법 = 신용정보법.</p></div></div>' +
        '<div class="cd-chips" role="group" aria-label="동의어·약칭 사전">' + synList.map(function (k) {
          return '<button type="button" class="cd-chip" data-action="synonym" data-q="' + esc(k) + '">' + esc(k) + ' <span class="cnt">→ ' + esc(String(DATA.synonyms[k]).slice(0, 18)) + '</span></button>';
        }).join('') + '</div>' +
      '</section>';
    setPanelHtml(panel, panelHtml);
    updateSearchResults();
    scheduleNav();
  }

  /* =========================================================
     ③ 법령 관계도 (Legal Map — SVG 네트워크)
     ========================================================= */
  var EDGE_STYLE = {
    delegate: { color: '#1d4ed8', width: 2.2, dash: '', label: '위임' },
    cite:     { color: '#059669', width: 2.0, dash: '6 4', label: '인용' },
    topic:    { color: '#7c3aed', width: 1.7, dash: '2 4', label: '업무주제' },
    sanction: { color: '#d97706', width: 2.2, dash: '', label: '제재 위반근거' },
    ref:      { color: '#94a3b8', width: 1.6, dash: '4 4', label: '참고/해석' }
  };
  var MAP_W = 900, MAP_H = 620, MAP_CX = 450, MAP_CY = 310;

  function mapDefaultCenter(family) {
    return { shbsb: 'shbsb-law-22-2', fscpa: 'fscpa-law-19', cia: 'cia-law-19', fscgov: 'fscgov-law-30-3' }[family] || 'shbsb-law-22-2';
  }

  function buildGraph(centerId) {
    var center = byId[centerId];
    if (!center) return { nodes: [], edges: [] };
    var nodes = {}, edges = [], edgeSeen = {};
    var MAX = 30;
    function addNode(id, kind, ring) {
      if (!nodes[id]) nodes[id] = { id: id, kind: kind, ring: ring };
      else if (ring < nodes[id].ring) nodes[id].ring = ring;
    }
    function addEdge(a, b, type) {
      if (!a || !b || a === b) return;
      var k = (a < b ? a + '|' + b : b + '|' + a) + '|' + type;
      if (edgeSeen[k]) return;
      var inv = (a < b ? a + '|' + b : b + '|' + a) + '|' + (type === 'delegate' ? 'cite' : type === 'cite' ? 'delegate' : type);
      if (edgeSeen[inv] && (type === 'delegate' || type === 'cite' || type === 'topic')) {
        /* 위임·인용·주제는 양방향 중 한 종류만 남깁니다(위임 > 인용 > 주제). */
      }
      edgeSeen[k] = 1;
      edges.push({ a: a, b: b, type: type });
    }
    function hasEdge(a, b, types) {
      return edges.some(function (e) {
        if (!(types || []).some(function (t) { return t === e.type; })) return false;
        return (e.a === a && e.b === b) || (e.a === b && e.b === a);
      });
    }
    function countNodes() { return Object.keys(nodes).length; }
    function addRel(a, ring, maxPerNode) {
      var added = 0;
      function take(list) {
        for (var i = 0; i < list.length && added < maxPerNode; i++) {
          var id = list[i];
          if (!byId[id] || id === a.id) continue;
          if (countNodes() >= MAX && !nodes[id]) continue;
          addNode(id, 'article', ring);
          added++;
        }
      }
      function link(list, type, dir) {
        var n = 0;
        for (var i = 0; i < list.length && n < maxPerNode; i++) {
          var id = list[i];
          if (!byId[id] || id === a.id) continue;
          if (countNodes() >= MAX && !nodes[id]) continue;
          addNode(id, 'article', ring);
          if (dir === 'out') addEdge(a.id, id, type); else addEdge(id, a.id, type);
          n++;
        }
      }
      link(a.delegatesTo || [], 'delegate', 'out');
      link(a.cites || [], 'cite', 'out');
      link((revDelegates[a.id] || []).map(function (x) { return x.id; }), 'delegate', 'in');
      link((revCites[a.id] || []).map(function (x) { return x.id; }), 'cite', 'in');
    }

    addNode(centerId, 'article', 0);
    /* 1) 제재 위반근거 */
    (center.sanctionIds || []).slice(0, 6).forEach(function (sid) {
      if (!sanctionsById[sid]) return;
      addNode('S:' + sid, 'sanction', 1);
      addEdge(centerId, 'S:' + sid, 'sanction');
    });
    /* 2) 위임·인용 (중심의 직접 관계) */
    addRel(center, 1, 12);
    /* 3) 업무주제 — 같은 주제를 공유하는 조문 상위 7개 */
    var topicCounts = {};
    (center.topics || []).forEach(function (t) {
      (topicArticles[t] || []).forEach(function (a) {
        if (a.id !== centerId) topicCounts[a.id] = (topicCounts[a.id] || 0) + 1;
      });
    });
    var topicIds = Object.keys(topicCounts).sort(function (a, b) {
      return topicCounts[b] - topicCounts[a] || (byId[a].tier < byId[b].tier ? -1 : 1);
    });
    topicIds.slice(0, 7).forEach(function (id) {
      if (nodes[id] || countNodes() >= MAX) return;
      addNode(id, 'article', 1);
      addEdge(centerId, id, 'topic');
    });
    /* 4) 참고/해석 — 다른 법 가족이지만 같은 주제를 공유하는 조문 (최대 2) */
    var refIds = topicIds.filter(function (id) { return lawFamily(byId[id].lawId) !== lawFamily(center.lawId); }).slice(0, 2);
    refIds.forEach(function (id) {
      if (!nodes[id]) addNode(id, 'article', 1);
      if (!hasEdge(centerId, id, ['delegate', 'cite', 'topic'])) addEdge(centerId, id, 'ref');
    });
    /* 5) 2차 이웃 — 1차 조문의 위임·인용을 1~2개씩만 확장 */
    var ring1 = Object.keys(nodes).filter(function (id) { return nodes[id].kind === 'article' && nodes[id].ring === 1; });
    ring1.sort(function (a, b) { return (byId[a].tier < byId[b].tier ? 1 : -1); });
    ring1.forEach(function (id) {
      if (countNodes() >= MAX) return;
      var a = byId[id];
      if (!a) return;
      var cand = [];
      (a.delegatesTo || []).forEach(function (x) { if (byId[x] && !nodes[x]) cand.push([x, 'delegate', 'out']); });
      (a.cites || []).forEach(function (x) { if (byId[x] && !nodes[x]) cand.push([x, 'cite', 'out']); });
      (revDelegates[a.id] || []).forEach(function (b) { if (!nodes[b.id]) cand.push([b.id, 'delegate', 'in']); });
      (revCites[a.id] || []).forEach(function (b) { if (!nodes[b.id]) cand.push([b.id, 'cite', 'in']); });
      cand.slice(0, 2).forEach(function (c) {
        if (countNodes() >= MAX) return;
        addNode(c[0], 'article', 2);
        if (c[2] === 'out') addEdge(a.id, c[0], c[1]); else addEdge(c[0], a.id, c[1]);
      });
    });
    /* 6) 제재 노드가 2차 이웃으로도 연결되면 표시는 생략(가독성) */
    var nodeList = Object.keys(nodes).map(function (id) { return nodes[id]; });
    return { nodes: nodeList, edges: edges };
  }

  function escapeSvg(s) { return esc(s); }
  function shorten(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  function mapSvg(graph, centerId) {
    var ring0 = graph.nodes.filter(function (n) { return n.ring === 0; });
    var ring1 = graph.nodes.filter(function (n) { return n.ring === 1; });
    var ring2 = graph.nodes.filter(function (n) { return n.ring === 2; });
    var pos = {};
    function place(list, radius, startDeg) {
      var k = list.length;
      list.forEach(function (n, i) {
        /* 노드가 적을 때 원 전체를 고르게 쓰고, 제재 노드는 중심 가까이에서 분산 */
        var ang = (startDeg + (360 / Math.max(1, k)) * i) * Math.PI / 180;
        pos[n.id] = { x: MAP_CX + Math.cos(ang) * radius, y: MAP_CY + Math.sin(ang) * radius };
      });
    }
    pos[centerId] = { x: MAP_CX, y: MAP_CY };
    var r1a = ring1.filter(function (n) { return n.kind !== 'sanction'; });
    var r1s = ring1.filter(function (n) { return n.kind === 'sanction'; });
    place(r1a, Math.min(190, 150 + r1a.length * 2), -90);
    place(r1s, 255, -90 + (360 / Math.max(1, r1s.length)) * 0.5);
    place(ring2, 292, -68 + (ring2.length ? 360 / (ring2.length * 2) : 0));

    var out = '';
    graph.edges.forEach(function (e) {
      var p1 = pos[e.a], p2 = pos[e.b];
      if (!p1 || !p2) return;
      var st = EDGE_STYLE[e.type] || EDGE_STYLE.ref;
      var d = '';
      if (e.type === 'topic') {
        var mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
        var dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.sqrt(dx * dx + dy * dy) || 1;
        var cx = mx + (-dy / len) * 36, cy = my + (dx / len) * 36;
        d = ' d="M' + p1.x.toFixed(1) + ',' + p1.y.toFixed(1) + ' Q' + cx.toFixed(1) + ',' + cy.toFixed(1) + ' ' + p2.x.toFixed(1) + ',' + p2.y.toFixed(1) + '" fill="none"';
        out += '<path' + d + ' stroke="' + st.color + '" stroke-width="' + st.width + '" stroke-dasharray="' + st.dash + '" opacity=".62"/>';
      } else {
        out += '<line x1="' + p1.x.toFixed(1) + '" y1="' + p1.y.toFixed(1) + '" x2="' + p2.x.toFixed(1) + '" y2="' + p2.y.toFixed(1) + '" stroke="' + st.color + '" stroke-width="' + st.width + '"' + (st.dash ? ' stroke-dasharray="' + st.dash + '"' : '') + ' opacity=".72"/>';
      }
    });

    graph.nodes.forEach(function (n) {
      var p = pos[n.id];
      if (!p) return;
      var selected = state.mapSelected === n.id || (state.mapSelected === null && n.id === centerId);
      if (n.kind === 'sanction') {
        var s = sanctionsById[n.id.slice(2)];
        var label = '제재·' + shorten(s ? s.company : '', 6);
        var mbHit = isMyBank(s ? s.company : '');
        out += '<g class="cd-gnode' + (mbHit ? ' is-my-bank' : '') + '" tabindex="0" role="button" data-action="map-node" data-id="' + esc(n.id) + '" aria-label="제재사례 ' + esc(s ? s.company : '') + '">' +
          (mbHit ? '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="19" fill="none" stroke="#1c3d7a" stroke-width="3"/>' : '') +
          '<rect x="' + (p.x - 12).toFixed(1) + '" y="' + (p.y - 12).toFixed(1) + '" width="24" height="24" rx="7" fill="#d97706" stroke="#fff" stroke-width="2"/>' +
          '<text x="' + p.x.toFixed(1) + '" y="' + (p.y + 4).toFixed(1) + '" text-anchor="middle" style="font-size:12px;fill:#fff;font-weight:800">§</text>' +
          '<text class="cd-glabel' + (mbHit ? ' is-my-bank' : '') + '" x="' + p.x.toFixed(1) + '" y="' + (p.y + 27).toFixed(1) + '" text-anchor="middle" style="font-size:' + (mbHit ? '13px' : '12px') + ';fill:' + (mbHit ? '#1c3d7a' : '#92400e') + ';font-weight:800">' + escapeSvg(label) + '</text>' +
        '</g>';
        return;
      }
      var a = byId[n.id];
      if (!a) return;
      var fam = artFamily(a);
      var fill = FAMILY_COLOR[fam] || '#1d4ed8';
      var r = n.ring === 0 ? 30 : n.ring === 1 ? 21 : 16;
      var tierLbl = TIER_LABEL[a.tier] ? TIER_LABEL[a.tier].slice(0, 1) : '';
      var t1 = a.articleNo.replace(/\s+/g, '');
      var t2 = shorten(a.title || '', n.ring === 0 ? 14 : 9);
      var lblY = p.y + r + (n.ring === 0 ? 17 : 14);
      var fontSize = n.ring === 0 ? 14 : n.ring === 1 ? 13 : 11.5;
      out += '<g class="cd-gnode" tabindex="0" role="button" data-action="map-node" data-id="' + esc(n.id) + '" aria-label="' + esc(lawName(a.lawId) + ' ' + artLabel(a)) + '">' +
        (selected ? '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (r + 5) + '" fill="none" stroke="#f59e0b" stroke-width="2.5"/>' : '') +
        '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + r + '" fill="' + fill + '" stroke="#fff" stroke-width="2.5"/>' +
        '<text x="' + p.x.toFixed(1) + '" y="' + (p.y + (n.ring === 0 ? 5 : 4)).toFixed(1) + '" text-anchor="middle" style="font-size:' + (n.ring === 0 ? 16 : n.ring === 1 ? 13 : 11.5) + 'px;fill:#fff;font-weight:800">' + escapeSvg(tierLbl) + '</text>' +
        '<text x="' + p.x.toFixed(1) + '" y="' + lblY.toFixed(1) + '" text-anchor="middle" style="font-size:' + fontSize + 'px;fill:#0f172a;font-weight:800">' + escapeSvg(shorten(t1, 8)) + '</text>' +
        (t2 ? '<text x="' + p.x.toFixed(1) + '" y="' + (lblY + fontSize + 1).toFixed(1) + '" text-anchor="middle" style="font-size:' + (fontSize - 1.3) + 'px;fill:#475569;font-weight:700">' + escapeSvg(t2) + '</text>' : '') +
      '</g>';
    });
    return out;
  }

  function renderMapDetail() {
    var host = qs('#cd-map-detail');
    if (!host) return;
    var sid = state.mapSelected;
    if (!sid || sid.indexOf('S:') === 0) {
      host.innerHTML = '<p class="cd-count" style="margin-top:10px">노드를 누르면 해당 조문·제재사례의 상세가 여기에 표시됩니다. 가운데 원을 누른 뒤 ‘중심으로 재구성’을 누르면 그 조항을 중심으로 그래프를 다시 그립니다.</p>';
      return;
    }
    var a = byId[sid];
    if (!a) { host.innerHTML = ''; return; }
    var isCenter = state.mapCenter === a.id;
    host.innerHTML = '<div class="cd-detail" style="margin-top:14px">' +
      '<div class="cd-meta-line">' +
        '<span class="cd-tag ' + esc(a.tier) + '">' + esc(TIER_LABEL[a.tier] || a.tier) + '</span>' +
        '<span class="cd-tag gray">' + esc(lawFullName(a.lawId)) + '</span>' +
        '<span>시행 ' + esc(fmtDate(a.effectiveDate)) + '</span>' +
      '</div>' +
      '<h3>' + esc(a.articleNo) + (a.title ? ' ' + esc(a.title) : '') + '</h3>' +
      '<div class="cd-meta-line">' + topicsHtml(a) + '</div>' +
      '<div class="cd-article-text" data-i18n-skip style="max-height:260px">' + esc(a.text) + '</div>' +
      '<div class="cd-subhead">위임 조문 · ' + (a.delegatesTo || []).length + ' / 인용 조문 · ' + (a.cites || []).length + ' / 연결 제재 · ' + ((sanctionsByArticle[a.id] || []).length) + '건</div>' +
      '<div class="cd-linkchips">' + linkageChips((a.delegatesTo || []).slice(0, 6)) + (a.cites || []).slice(0, 4).map(function (id) {
        var x = byId[id]; if (!x) return '';
        return '<button type="button" class="cd-linkchip" data-action="focus-article" data-id="' + esc(id) + '"><b>' + esc(x.articleNo) + '</b> ' + esc((x.title || '').slice(0, 18)) + '</button>';
      }).join('') + '</div>' +
      '<div class="cd-res-actions">' +
        (isCenter ? '' : '<button type="button" class="cd-btn blue" data-action="map-recenter" data-id="' + esc(a.id) + '">이 조항 중심으로 재구성</button>') +
        '<button type="button" class="cd-btn ghost" data-action="focus-article" data-id="' + esc(a.id) + '">② 검색에서 열기</button>' +
        '<button type="button" class="cd-btn ghost" data-action="open-compare" data-family="' + esc(lawFamily(a.lawId)) + '" data-topic="' + esc((a.topics && a.topics[0]) || '') + '" data-article="' + esc(a.id) + '">④ 다단 비교</button>' +
        '<button type="button" class="cd-btn ghost" data-action="sanc-by-article" data-id="' + esc(a.id) + '">⑤ 제재사례 보기</button>' +
      '</div>' +
      ((sanctionsByArticle[a.id] && sanctionsByArticle[a.id].length) ? '<div class="cd-subhead">연결 제재사례</div><div class="cd-linkchips">' + sanctionLinkChips(a) + '</div>' : '') +
    '</div>';
  }

  var MAP_MIN_ZOOM = 0.6, MAP_MAX_ZOOM = 3.0;
  function mapViewBoxStr() {
    var zoom = Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, state.mapZoom || 1));
    var vw = MAP_W / zoom, vh = MAP_H / zoom;
    var cx = MAP_CX + (state.mapPanX || 0), cy = MAP_CY + (state.mapPanY || 0);
    return [(cx - vw / 2).toFixed(1), (cy - vh / 2).toFixed(1), vw.toFixed(1), vh.toFixed(1)].join(' ');
  }
  function clampMapPan() {
    var lx = MAP_W * 0.9, ly = MAP_H * 0.9;
    state.mapPanX = Math.max(-lx, Math.min(lx, state.mapPanX || 0));
    state.mapPanY = Math.max(-ly, Math.min(ly, state.mapPanY || 0));
  }
  function mapApplyViewBox(svg) {
    if (!svg) svg = qs('#cd-graph-wrap svg');
    if (!svg) return;
    clampMapPan();
    svg.setAttribute('viewBox', mapViewBoxStr());
  }
  function mapSvgPoint(svg, clientX, clientY) {
    try {
      var ctm = svg.getScreenCTM();
      if (ctm) {
        var pt = svg.createSVGPoint(); pt.x = clientX; pt.y = clientY;
        var p = pt.matrixTransform(ctm.inverse());
        return { x: p.x, y: p.y };
      }
    } catch (e) {}
    var r = svg.getBoundingClientRect();
    var v = (svg.getAttribute('viewBox') || '0 0 900 620').split(/\s+/).map(Number);
    return { x: v[0] + (clientX - r.left) / Math.max(1, r.width) * v[2], y: v[1] + (clientY - r.top) / Math.max(1, r.height) * v[3] };
  }
  function mapZoomAt(z, clientX, clientY, svg) {
    if (!svg) svg = qs('#cd-graph-wrap svg');
    if (!svg) return;
    var anchor = mapSvgPoint(svg, clientX, clientY);
    state.mapZoom = Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, z));
    mapApplyViewBox(svg);
    var cur = mapSvgPoint(svg, clientX, clientY);
    state.mapPanX += anchor.x - cur.x;
    state.mapPanY += anchor.y - cur.y;
    mapApplyViewBox(svg);
  }
  function bindMapGestures(svg) {
    if (!svg || svg.dataset.gestureBound) return;
    svg.dataset.gestureBound = '1';
    var pointers = {};
    var mode = 'none';
    var startX = 0, startY = 0, lastX = 0, lastY = 0;
    var startDist = 0, startZoom = 1, pinchAnchor = null;
    var moved = 0, suppressClick = false, suppressTimer = 0;
    function ids() { return Object.keys(pointers); }
    function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy) || 1; }
    function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
    function armClickSuppress() {
      suppressClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(function () { suppressClick = false; moved = 0; }, 400);
    }
    function onDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      /* 탭(클릭)은 캡처하지 않는다 — 캡처하면 click 대상이 svg로 바뀌어 노드 클릭이 먹힌다. */
      var n = ids().length;
      if (n === 1) {
        mode = 'pan'; startX = lastX = e.clientX; startY = lastY = e.clientY; moved = 0; suppressClick = false;
      } else if (n === 2) {
        ids().forEach(function (id) { try { svg.setPointerCapture(Number(id)); } catch (err) {} });
        var ks = ids(); var a = pointers[ks[0]], b = pointers[ks[1]];
        mode = 'pinch'; startDist = dist(a, b); startZoom = state.mapZoom || 1;
        var m = mid(a, b);
        pinchAnchor = mapSvgPoint(svg, m.x, m.y);
        moved = 999; armClickSuppress();
      }
    }
    function onMove(e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var n = ids().length;
      if (mode === 'pinch' && n >= 2) {
        e.preventDefault();
        var ks = ids(); var a = pointers[ks[0]], b = pointers[ks[1]];
        var m = mid(a, b);
        state.mapZoom = Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, startZoom * (dist(a, b) / startDist)));
        mapApplyViewBox(svg);
        var cur = mapSvgPoint(svg, m.x, m.y);
        state.mapPanX += pinchAnchor.x - cur.x;
        state.mapPanY += pinchAnchor.y - cur.y;
        mapApplyViewBox(svg);
        return;
      }
      if (mode === 'pan') {
        var dx = e.clientX - lastX, dy = e.clientY - lastY;
        var px = lastX, py = lastY;
        lastX = e.clientX; lastY = e.clientY;
        moved = Math.max(moved, Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY));
        if (moved > 6) {
          e.preventDefault();
          if (!svg.hasPointerCapture || !svg.hasPointerCapture(e.pointerId)) { try { svg.setPointerCapture(e.pointerId); } catch (err) {} }
          var p0 = mapSvgPoint(svg, px, py);
          var p1 = mapSvgPoint(svg, e.clientX, e.clientY);
          state.mapPanX -= (p1.x - p0.x);
          state.mapPanY -= (p1.y - p0.y);
          mapApplyViewBox(svg);
          svg.classList.add('is-dragging');
        }
      }
    }
    function onUp(e) {
      if (pointers[e.pointerId]) delete pointers[e.pointerId];
      try { svg.releasePointerCapture(e.pointerId); } catch (err) {}
      svg.classList.remove('is-dragging');
      var n = ids().length;
      if (n === 1) {
        var ks = ids(); var p = pointers[ks[0]];
        mode = 'pan'; startX = lastX = p.x; startY = lastY = p.y; moved = 999; armClickSuppress();
      } else if (n === 0) {
        if (moved > 6 || suppressClick) armClickSuppress();
        mode = 'none';
      }
    }
    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
    svg.addEventListener('pointerleave', function (e) { if (pointers[e.pointerId]) onUp(e); });
    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var factor = Math.exp(-e.deltaY * 0.0012);
      mapZoomAt((state.mapZoom || 1) * factor, e.clientX, e.clientY, svg);
    }, { passive: false });
    svg.addEventListener('dblclick', function (e) {
      e.preventDefault();
      mapZoomAt(Math.min(MAP_MAX_ZOOM, (state.mapZoom || 1) * 1.5), e.clientX, e.clientY, svg);
    });
    svg.addEventListener('click', function (e) {
      if (suppressClick || moved > 6) {
        suppressClick = false; moved = 0;
        e.preventDefault(); e.stopPropagation();
        return;
      }
      suppressClick = false; moved = 0;
    }, true);
  }

  function renderMap() {
    var panel = qs('.cd-panel[data-panel="map"]');
    if (!panel || !DATA) return;
    if (!state.mapCenter || !byId[state.mapCenter]) state.mapCenter = mapDefaultCenter('shbsb');
    if (!state.mapSelected) state.mapSelected = state.mapCenter;
    var c = byId[state.mapCenter];
    var graph = buildGraph(state.mapCenter);
    var vb = mapViewBoxStr();
    var legend = Object.keys(EDGE_STYLE).map(function (k) {
      var st = EDGE_STYLE[k];
      return '<span><svg width="30" height="10" viewBox="0 0 30 10" aria-hidden="true"><line x1="1" y1="5" x2="29" y2="5" stroke="' + st.color + '" stroke-width="' + st.width + '"' + (st.dash ? ' stroke-dasharray="' + st.dash + '"' : '') + '/></svg>' + st.label + '</span>';
    }).join('');
    var quick = (DATA.stats.topArticles || []).slice(0, 5).map(function (t) {
      var a = byId[t.articleId]; if (!a) return '';
      return '<button type="button" class="cd-chip" data-action="open-map" data-id="' + esc(a.id) + '" aria-pressed="' + (state.mapCenter === a.id ? 'true' : 'false') + '">' + esc(shorten(lawName(a.lawId) + ' ' + a.articleNo, 18)) + '</button>';
    }).join('');
    var panelHtml = '<section class="cd-card">' +
      '<div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">③</span>법령 관계도 <span class="cd-badge" style="color:#1d4ed8;border-color:#93c5fd;background:#eff6ff">Legal Map</span></h3>' +
      '<p class="cd-sub">중심 조항: <b>' + esc(lawName(c.lawId) + ' ' + artLabel(c)) + '</b> · 노드 ' + graph.nodes.length + '개 · 연결 ' + graph.edges.length + '개. 노드를 누르면 상세가 열리고, ‘중심으로 재구성’으로 그 조항을 중심으로 다시 그립니다.</p></div></div>' +
      '<div class="cd-map-ctl">' +
        '<input id="cd-map-q" type="search" autocomplete="off" value="' + esc(state.mapQuery) + '" placeholder="중심으로 삼을 조항 검색 (예: 제22조의2, 신용정보법 제19조)" aria-label="중심 조항 검색">' +
        '<button type="button" class="cd-btn blue" data-action="map-search">중심 조항으로</button>' +
        '<span class="cd-zoom" role="group" aria-label="관계도 확대·축소">' +
          '<button type="button" data-action="map-zoom" data-delta="1" aria-label="확대">＋</button>' +
          '<button type="button" data-action="map-zoom" data-delta="-1" aria-label="축소">－</button>' +
          '<button type="button" data-action="map-zoom" data-delta="0" aria-label="원래 크기">⟲</button>' +
        '</span>' +
      '</div>' +
      '<div class="cd-chips" role="group" aria-label="자주 쓰는 중심 조항">' + quick + '</div>' +
      '<div class="cd-legend" aria-label="연결선 범례">' + legend + '</div>' +
      '<div class="cd-graph-wrap" id="cd-graph-wrap">' +
        '<svg viewBox="' + vb + '" role="img" aria-label="' + esc(lawName(c.lawId) + ' ' + artLabel(c)) + ' 중심 법령 관계도">' +
          mapSvg(graph, state.mapCenter) +
        '</svg>' +
      '</div>' +
      '<div id="cd-map-detail"></div>' +
    '</section>';
    setPanelHtml(panel, panelHtml);
    renderMapDetail();
    scheduleNav();
    bindMapGestures(qs('#cd-graph-wrap svg'));
  }

  /* =========================================================
     ④ 조문 다단 비교 (Legal Comparison)
     ========================================================= */
  var COMPARE_TIERS = {
    shbsb: ['law', 'decree', 'rule', 'detail'],
    fscpa: ['law', 'decree', 'rule', 'detail'],
    cia: ['law', 'decree', 'rule'],
    fscgov: ['law', 'decree', 'rule']
  };
  var FAMILY_FIRST_ARTICLE = { shbsb: 'shbsb-law-22-2', fscpa: 'fscpa-law-19', cia: 'cia-law-32', fscgov: 'fscgov-law-30-3' };

  function familyTopics(fam) {
    var count = {};
    (articlesByFamily[fam] || []).forEach(function (a) {
      (a.topics || []).forEach(function (t) { count[t] = (count[t] || 0) + 1; });
    });
    return Object.keys(count).sort(function (a, b) { return count[b] - count[a]; });
  }
  function cmpRelation(a, ref) {
    if (!ref) return '';
    if (a.id === ref.id) return '기준';
    if ((ref.delegatesTo || []).indexOf(a.id) >= 0) return '위임';
    if ((ref.cites || []).indexOf(a.id) >= 0 || (a.cites || []).indexOf(ref.id) >= 0) return '인용';
    if ((a.delegatesTo || []).indexOf(ref.id) >= 0) return '위임(역)';
    return '';
  }
  function cmpCardHtml(a, ref) {
    var rel = cmpRelation(a, ref);
    var sn = (sanctionsByArticle[a.id] || []).length;
    return '<article class="cd-cmp-card' + (rel ? ' rel' : '') + '" data-cmp-article="' + esc(a.id) + '">' +
      '<div class="ah">' +
        (rel ? '<span class="cd-tag ' + (rel === '기준' ? 'orange' : rel === '인용' ? 'law' : 'purple') + '">' + esc(rel) + '</span>' : '') +
        (sn ? '<span class="cd-tag orange">제재 ' + sn + '건</span>' : '') +
      '</div>' +
      '<div class="at">' + esc(a.articleNo) + (a.title ? ' ' + esc(a.title) : '') + '</div>' +
      '<div class="ad">시행 ' + esc(fmtDate(a.effectiveDate)) + '</div>' +
      '<div class="cd-cmp-text" data-i18n-skip>' + esc(a.text) + '</div>' +
      '<div class="cd-cmp-actions">' +
        '<button type="button" class="cd-btn sm ghost" data-action="copy" data-id="' + esc(a.id) + '">원문 복사</button>' +
        '<button type="button" class="cd-btn sm ghost" data-action="open-map" data-id="' + esc(a.id) + '">관계도</button>' +
        (sn ? '<button type="button" class="cd-btn sm ghost" data-action="sanc-by-article" data-id="' + esc(a.id) + '">제재 보기</button>' : '') +
      '</div>' +
    '</article>';
  }

  function renderCompare() {
    var panel = qs('.cd-panel[data-panel="compare"]');
    if (!panel || !DATA) return;
    var fam = state.compareFamily;
    if (!COMPARE_TIERS[fam]) { fam = state.compareFamily = 'shbsb'; }
    var famArticles = articlesByFamily[fam] || [];
    var lawTier = famArticles.filter(function (a) { return a.tier === 'law'; });
    var ref = byId[state.compareRef];
    if (!ref || lawFamily(ref.lawId) !== fam) {
      ref = byId[FAMILY_FIRST_ARTICLE[fam]] || lawTier[0];
      state.compareRef = ref ? ref.id : null;
    }
    var topics = familyTopics(fam);
    if (state.compareTopic === 'all') { /* 전체 주제 허용 */ }
    else if (topics.indexOf(state.compareTopic) < 0) state.compareTopic = (ref && ref.topics && ref.topics[0]) || topics[0] || 'all';
    var topic = state.compareTopic;
    var tiers = COMPARE_TIERS[fam];

    var famChips = ['shbsb', 'fscpa', 'cia', 'fscgov'].map(function (f) {
      return '<button type="button" class="cd-chip" data-action="cmp-family" data-family="' + f + '" aria-pressed="' + (f === fam ? 'true' : 'false') + '">' +
        esc(FAMILY_SHORT[f]) + ' <span class="cnt">' + (COMPARE_TIERS[f] || []).length + '단계</span></button>';
    }).join('');
    var topicChips = '<button type="button" class="cd-chip" data-action="cmp-topic" data-topic="all" aria-pressed="' + (topic === 'all' ? 'true' : 'false') + '">전체 주제</button>' +
      topics.slice(0, 9).map(function (t) {
        return '<button type="button" class="cd-chip" data-action="cmp-topic" data-topic="' + esc(t) + '" aria-pressed="' + (t === topic ? 'true' : 'false') + '">' +
          esc((DATA.topics && DATA.topics[t]) || t) + '</button>';
      }).join('');
    var refOptions = lawTier.map(function (a) {
      return '<option value="' + esc(a.id) + '"' + (a.id === state.compareRef ? ' selected' : '') + '>' + esc(a.articleNo + (a.title ? ' ' + a.title : '')) + '</option>';
    }).join('');
    var cmpListByTier = {}, cmpStats = {};
    tiers.forEach(function (tier) {
      var list = famArticles.filter(function (a) {
        if (a.tier !== tier) return false;
        if (topic !== 'all' && !(a.topics || []).some(function (x) { return x === topic; })) return false;
        return true;
      });
      cmpListByTier[tier] = list;
      var linked = list.filter(function (a) { var r = cmpRelation(a, ref); return !!r && r !== '기준'; }).length;
      cmpStats[tier] = { total: list.length, linked: linked };
    });
    var mtabs = tiers.map(function (t) {
      var cst = cmpStats[t] || { total: 0, linked: 0 };
      var sub = cst.linked > 0 ? (cst.linked + '연결') : ('(' + cst.total + ')');
      return '<button type="button" data-action="cmp-mtab" data-tier="' + t + '" aria-pressed="' + (state.compareMobileTier === t ? 'true' : 'false') + '">' +
        '<span class="mt-name">' + esc(TIER_LABEL[t]) + '</span>' +
        '<span class="mt-sub' + (cst.linked > 0 ? ' is-linked' : '') + '">' + esc(sub) + '</span></button>';
    }).join('');

    var colsHtml = tiers.map(function (tier) {
      var list = cmpListByTier[tier] || [];
      var LIMIT = 8;
      var shown = list.slice(0, LIMIT);
      var colLabel = TIER_LABEL[tier] || tier;
      var body = shown.length ? shown.map(function (a) { return cmpCardHtml(a, ref); }).join('') :
        '<p class="cd-empty" style="padding:14px 4px">이 위계에 해당 주제의 수록 조문이 없습니다.</p>';
      if (list.length > LIMIT) body += '<p class="cd-count" style="text-align:center;padding:4px 0">외 ' + (list.length - LIMIT) + '개 조문 — ② 검색에서 더 볼 수 있습니다</p>';
      return '<div class="cd-cmp-col" data-tier="' + tier + '">' +
        '<div class="cd-cmp-col-h"><span class="cd-tag ' + esc(tier) + '">' + esc(colLabel) + '</span>' +
        '<span class="n">' + list.length + '조문</span></div>' + body + '</div>';
    }).join('');

    var relSummary = '';
    if (ref) {
      relSummary = '<div class="cd-detail" style="margin-bottom:12px">' +
        '<div class="cd-meta-line"><span class="cd-tag ' + esc(ref.tier) + '">' + esc(TIER_LABEL[ref.tier] || ref.tier) + '</span>' +
        '<span class="cd-tag gray">' + esc(lawFullName(ref.lawId)) + '</span><span>시행 ' + esc(fmtDate(ref.effectiveDate)) + '</span></div>' +
        '<h3>' + esc(ref.articleNo) + (ref.title ? ' ' + esc(ref.title) : '') + '</h3>' +
        '<div class="cd-meta-line">' + topicsHtml(ref) + '</div>' +
        '<div class="cd-subhead">이 조문이 위임하는 하위 조문 · ' + (ref.delegatesTo || []).length + '</div>' +
        '<div class="cd-linkchips">' + linkageChips((ref.delegatesTo || []).slice(0, 10)) + '</div>' +
        '<div class="cd-subhead">이 조문이 인용하는 조문 · ' + (ref.cites || []).length + '</div>' +
        '<div class="cd-linkchips">' + linkageChips((ref.cites || []).slice(0, 10)) + '</div>' +
      '</div>';
    }

    var panelHtml = '<section class="cd-card">' +
      '<div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">④</span>조문 다단 비교 <span class="cd-badge" style="color:#1d4ed8;border-color:#93c5fd;background:#eff6ff">Legal Comparison</span></h3>' +
      '<p class="cd-sub">법·주제를 고르면 위임·인용으로 연결된 하위 조문이 파란 테두리로 표시됩니다.</p></div></div>' +
      '<div class="cd-cmp-top">' +
        '<label class="cd-cmp-select"><span>기준 조문</span><select id="cd-cmp-ref" data-cmp-ref="1">' + refOptions + '</select></label>' +
      '</div>' +
      '<div class="cd-chips" role="group" aria-label="법령 가족 선택">' + famChips + '</div>' +
      '<div class="cd-chips" role="group" aria-label="업무주제 선택">' + topicChips + '</div>' +
      relSummary +
      '<div class="cd-cmp-mtabs" role="group" aria-label="위계 탭 선택(모바일)">' + mtabs + '</div>' +
      '<div class="cd-cmp-grid" data-active-tier="' + esc(state.compareMobileTier) + '">' + colsHtml + '</div>' +
    '</section>';
    setPanelHtml(panel, panelHtml);
    scheduleNav();
  }

  /* =========================================================
     ⑤ 제재사례 분석 (Sanction Monitor)
     ========================================================= */
  var _companyGroups = null;
  function companyGroups() {
    if (_companyGroups) return _companyGroups;
    var majors = DATA.allBanks || [];
    var groups = [], covered = {};
    majors.forEach(function (b) {
      var names = [b.name].concat(b.aliases || []);
      names.forEach(function (n) { covered[n] = 1; });
      var cnt = DATA.sanctions.filter(function (s) { return names.indexOf(s.company) >= 0; }).length;
      groups.push({ value: b.name, name: b.name, names: names, count: cnt, major: true });
    });
    var others = [];
    DATA.sanctions.forEach(function (s) { if (!covered[s.company] && others.indexOf(s.company) < 0) others.push(s.company); });
    others.sort();
    others.forEach(function (c) {
      var cnt = DATA.sanctions.filter(function (s) { return s.company === c; }).length;
      groups.push({ value: c, name: c, names: [c], count: cnt, major: false });
    });
    _companyGroups = groups;
    return groups;
  }
  function sanctionCompanyGroup(val) {
    var gs = companyGroups();
    for (var i = 0; i < gs.length; i++) if (gs[i].value === val) return gs[i];
    return null;
  }
  function sanctionMatches(s) {
    if (state.sanctionCompany !== 'all') {
      var grp = sanctionCompanyGroup(state.sanctionCompany);
      var names = grp ? grp.names : [state.sanctionCompany];
      if (names.indexOf(s.company) < 0) return false;
    }
    if (state.sanctionFamily !== 'all') {
      var fams = (s.lawFamilies || []).map(function (f) { return f.family; });
      if (fams.indexOf(state.sanctionFamily) < 0) return false;
    }
    if (state.sanctionType !== 'all' && (s.types || []).indexOf(state.sanctionType) < 0) return false;
    if (state.sanctionArticle && (s.violatedArticleIds || []).indexOf(state.sanctionArticle) < 0) return false;
    var q = normText(state.sanctionQuery);
    if (q) {
      var hay = normText([s.company, s.companyRaw, s.summary, (s.violations || []).map(function (v) { return v.title + ' ' + v.detail; }).join(' '),
        (s.types || []).join(' '), (s.provisionRefs || []).map(function (p) { return p.raw; }).join(' ')].join(' '));
      var toks = q.split(/\s+/).filter(Boolean);
      if (!toks.every(function (t) { return hay.indexOf(t) >= 0; })) return false;
    }
    return true;
  }
  function sanctionCardHtml(s) {
    var artIds = (s.violatedArticleIds || []).filter(function (id) { return !!byId[id]; });
    var shownArtIds = artIds.slice(0, 2);
    var moreArts = artIds.length - shownArtIds.length;
    var arts = shownArtIds.map(function (id) {
      var a = byId[id];
      return '<button type="button" class="cd-linkchip" data-action="focus-article" data-id="' + esc(id) + '"><b>' + esc(a.articleNo) + '</b> ' + esc(lawName(a.lawId)) + '</button>';
    }).join('') +
      (moreArts > 0 ? '<button type="button" class="cd-linkchip more" data-action="open-sanction" data-id="' + esc(s.id) + '" title="상세에서 전체 ' + artIds.length + '개 조항 보기">+' + moreArts + '개</button>' : '');
    var types = s.types || [];
    var shownTypes = types.slice(0, 2);
    var moreTypes = types.length - shownTypes.length;
    var tags = shownTypes.map(function (t) { return '<span class="cd-tag gray">' + esc(t) + '</span>'; }).join('') +
      (moreTypes > 0 ? '<span class="cd-tag gray" title="' + esc(types.slice(2).join(', ')) + '">+' + moreTypes + '</span>' : '');
    return '<article class="cd-sn" data-sanction-id="' + esc(s.id) + '" data-mybank="' + esc(s.company) + '">' +
      '<div class="cd-sn-head"><span class="cd-tag red">' + esc(fmtDate(s.sanctionDate)) + '</span>' + cdNewBadge(cdSanctionIsNew(s)) + '<span class="cd-sn-co" data-mybank-name="' + esc(s.company) + '">' + esc(s.company) + '</span></div>' +
      '<p class="cd-sn-sum cd-clamp3" data-i18n-skip>' + esc(s.summary) + '</p>' +
      (tags ? '<div class="cd-sn-tags">' + tags + '</div>' : '') +
      (arts ? '<div class="cd-linkchips cd-sn-arts">' + arts + '</div>' : '') +
      '<div class="cd-sn-actions">' +
        '<button type="button" class="cd-btn blue" data-action="open-sanction" data-id="' + esc(s.id) + '">상세 제재내용 보기</button>' +
        '<a class="cd-btn ghost" href="' + esc(s.sourceUrl) + '" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center">금감원 원문 ↗</a>' +
      '</div>' +
    '</article>';
  }
  function updateSanctionList() {
    var host = qs('#cd-sn-list');
    var countEl = qs('#cd-sn-count');
    if (!host) return;
    var list = DATA.sanctions.filter(sanctionMatches).slice().sort(function (a, b) {
      return b.sanctionDate.localeCompare(a.sanctionDate);
    });
    var grp = state.sanctionCompany !== 'all' ? sanctionCompanyGroup(state.sanctionCompany) : null;
    var zeroBank = !!(grp && grp.count === 0 && !state.sanctionQuery && state.sanctionFamily === 'all' && state.sanctionType === 'all' && !state.sanctionArticle);
    if (countEl) countEl.textContent = '조건에 맞는 공개 제재사례 ' + list.length + '건 / 전체 ' + DATA.sanctions.length + '건';
    var html = list.length ? list.map(sanctionCardHtml).join('') :
      '<div class="cd-card"><p class="cd-empty" id="cd-sn-zero">' + (zeroBank ? '선택한 은행은 2020~2026년 금감원 검사제재현황 공개 제재가 0건입니다.' : '조건에 맞는 제재사례가 없습니다. 필터를 넓혀 보세요.') + '</p></div>';
    preserveScroll(function () { host.innerHTML = html; });
    applyMyBank(host);
  }
  function renderSanctions() {
    var panel = qs('.cd-panel[data-panel="sanctions"]');
    if (!panel || !DATA) return;
    var st = DATA.stats;
    var groups = companyGroups();
    var years = Object.keys(st.yearCounts).sort().map(function (y) { return { label: y + '년', count: st.yearCounts[y] }; });
    var types = Object.keys(st.typeCounts).map(function (k) { return { label: k, count: st.typeCounts[k] }; });
    var fams = Object.keys(st.lawFamilyCounts).map(function (k) { return { label: k, count: st.lawFamilyCounts[k] }; }).sort(function (a, b) { return b.count - a.count; });
    var topArts = (st.topArticles || []).slice(0, 8).map(function (t) {
      var a = byId[t.articleId];
      return { id: t.articleId, label: a ? (a.articleNo + (a.title ? ' ' + a.title : '') + ' · ' + lawName(a.lawId)) : t.articleId, count: t.count };
    });
    var activeArt = state.sanctionArticle && byId[state.sanctionArticle] ? byId[state.sanctionArticle] : null;
    var typeOpts = '<option value="all">전체 유형</option>' + types.map(function (t) {
      return '<option value="' + esc(t.label) + '"' + (state.sanctionType === t.label ? ' selected' : '') + '>' + esc(t.label) + ' (' + t.count + ')</option>';
    }).join('');
    var coOpts = '<option value="all">전체 회사 (주요 14개사 포함)</option>' + groups.map(function (g) {
      return '<option value="' + esc(g.value) + '"' + (state.sanctionCompany === g.value ? ' selected' : '') + '>' + esc(g.name + ' (' + g.count + '건)') + '</option>';
    }).join('');
    var famOpts = '<option value="all">전체 법령</option>' +
      '<option value="shbsb"' + (state.sanctionFamily === 'shbsb' ? ' selected' : '') + '>상호저축은행법</option>' +
      '<option value="fscpa"' + (state.sanctionFamily === 'fscpa' ? ' selected' : '') + '>금융소비자 보호에 관한 법률</option>' +
      '<option value="cia"' + (state.sanctionFamily === 'cia' ? ' selected' : '') + '>신용정보의 이용 및 보호에 관한 법률</option>' +
      '<option value="etc"' + (state.sanctionFamily === 'etc' ? ' selected' : '') + '>기타 법령</option>';

    var statsHtml =
      '<details class="cd-acc cd-acc-inline" id="cd-sn-stats">' +
        '<summary class="cd-acc-sum">' +
          '<h3 class="cd-h3"><span class="cd-num">📊</span>제재 통계 요약 보기</h3>' +
          '<span class="cd-acc-hint"><span class="cd-acc-when-closed">펼쳐보기 ▾</span><span class="cd-acc-when-open">접기 ▴</span></span>' +
        '</summary>' +
        '<p class="cd-sub">연도별 제재 추이·유형별 분포·위반 법령 분포·빈발 위반 조항 TOP ' + topArts.length + ' 통계입니다.</p>' +
        '<div class="cd-acc-body">' +
          '<div class="cd-grid2">' +
            '<div><div class="cd-subhead" style="margin-top:0">연도별 제재 추이</div>' + vbarChart(years, '건') + '</div>' +
            '<div><div class="cd-subhead" style="margin-top:0">유형별 분포</div>' + hbarChart(types.slice(0, 7)) + '</div>' +
          '</div>' +
          '<div class="cd-grid2" style="margin-top:14px">' +
            '<div><div class="cd-subhead" style="margin-top:0">위반 법령 분포</div>' + hbarChart(fams) + '</div>' +
            '<div><div class="cd-subhead" style="margin-top:0">위반 조항 TOP ' + topArts.length + '</div>' +
              '<div class="cd-top-articles">' + topArts.map(function (t, i) {
                return '<button type="button" class="cd-top-row" data-action="sanc-by-article" data-id="' + esc(t.id) + '">' +
                  '<span class="rank">' + (i + 1) + '</span><span class="nm">' + esc(t.label) + '</span><span class="ct">' + t.count + '건</span></button>';
              }).join('') + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</details>';

    var panelHtml =
      '<section class="cd-card" id="cd-sn-main">' +
        '<div class="cd-card-h"><div><h3 class="cd-h3"><span class="cd-num">⑤</span>제재사례 분석 <span class="cd-badge" style="color:#1d4ed8;border-color:#93c5fd;background:#eff6ff">Sanction Monitor</span></h3>' +
        '<p class="cd-sub">금융감독원 검사제재현황에 공개된 저축은행 제재사례 ' + DATA.sanctions.length + '건(2020~2026년 제재조치일 기준)을 규칙 기반으로 분류했습니다. 위반 조항을 누르면 ② 검색으로 해당 조문이 열리고, 상세 화면에서도 ②/③/④로 바로 갈 수 있습니다.</p></div>' +
        '<span class="cd-count" id="cd-sn-count"></span></div>' +
        '<div class="cd-sn-filters">' +
          '<div class="row">' +
            '<input id="cd-sn-q" type="search" autocomplete="off" value="' + esc(state.sanctionQuery) + '" placeholder="회사명·위반행위·법령 키워드 (예: 여신심사, 신용정보, 오케이)" aria-label="제재사례 검색어">' +
          '</div>' +
          '<div class="row">' +
            '<select id="cd-sn-company" aria-label="회사 필터">' + coOpts + '</select>' +
            '<select id="cd-sn-family" aria-label="위반 법령 필터">' + famOpts + '</select>' +
            '<select id="cd-sn-type" aria-label="유형 필터">' + typeOpts + '</select>' +
            (activeArt ? '<button type="button" class="cd-chip" data-action="clear-sanc-article" aria-pressed="true">조항 필터: ' + esc(lawName(activeArt.lawId) + ' ' + activeArt.articleNo) + ' ✕</button>' : '') +
          '</div>' +
        '</div>' +
        statsHtml +
        '<div id="cd-sn-list" class="cd-sn-list"></div>' +
      '</section>';
    setPanelHtml(panel, panelHtml);
    updateSanctionList();
    scheduleNav();
  }

  /* =========================================================
     제재 상세 모달 · 복사 · 화면 간 점프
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
    if (!host.dataset.cdBound) {
      host.dataset.cdBound = '1';
      host.addEventListener('click', onRootClick);
    }
    return host;
  }
  function lockBodyForModal() {
    state.bodyScrollY = curScrollY();
    try {
      document.documentElement.classList.add('cd-modal-lock');
      document.body.classList.add('cd-modal-lock');
      document.body.style.top = (-state.bodyScrollY) + 'px';
    } catch (e) {}
  }
  function unlockBodyForModal() {
    var y = state.bodyScrollY || 0;
    try {
      document.documentElement.classList.remove('cd-modal-lock');
      document.body.classList.remove('cd-modal-lock');
      document.body.style.top = '';
      if (!document.querySelector('.modal-bg.open, .modal-bg.on-top')) document.body.style.overflow = '';
    } catch (e) {}
    /* 스크롤바 복귀·리플로우 중 chrome 스크롤 앵커링이 위치를 밀지 않도록 잠시 끄고 복원 */
    try { document.documentElement.style.overflowAnchor = 'none'; document.body.style.overflowAnchor = 'none'; } catch (e) {}
    function restore() { try { jumpScrollTo(y); } catch (e) {} }
    restore();
    requestAnimationFrame(function () { restore(); requestAnimationFrame(restore); });
    setTimeout(function () {
      restore();
      try { document.documentElement.style.overflowAnchor = ''; document.body.style.overflowAnchor = ''; } catch (e) {}
    }, 80);
  }
  function closeSanctionModal() {
    var host = document.getElementById('cd-modal-host');
    var wasOpen = !!(state.modalSanction || (host && host.classList.contains('open')));
    state.modalSanction = null;
    if (host) { host.classList.remove('open'); host.innerHTML = ''; }
    if (wasOpen) unlockBodyForModal();
  }
  function openSanctionModal(id) {
    var s = sanctionsById[id];
    if (!s) return;
    state.modalSanction = id;
    var host = ensureModalHost();
    if (!host) return;
    var viol = (s.violations || []).map(function (v) {
      var chips = (v.provisionRefs || []).map(function (p) {
        if (p.articleId) {
          return '<button type="button" class="cd-linkchip" data-action="focus-article" data-id="' + esc(p.articleId) + '"><b>' + esc(p.law) + ' ' + esc(p.article) + '</b></button>';
        }
        return '<span class="cd-tag gray" style="white-space:normal;line-height:1.45">' + esc(p.raw) + '</span>';
      }).join('');
      return '<div class="cd-viol">' +
        '<div class="vt">' + (v.grade ? '<span class="cd-tag ' + (v.grade === '주의' ? 'gray' : 'orange') + '">' + esc(v.grade) + '</span>' : '') + esc(v.title) + '</div>' +
        '<p class="vd" data-i18n-skip>' + esc(v.detail) + '</p>' +
        (chips ? '<div class="cd-subhead">관련 법령·조항</div><div class="cd-linkchips">' + chips + '</div>' : '') +
      '</div>';
    }).join('');
    var artButtons = (s.violatedArticleIds || []).map(function (aid) {
      var a = byId[aid]; if (!a) return '';
      return '<button type="button" class="cd-linkchip" data-action="focus-article" data-id="' + esc(aid) + '"><b>' + esc(a.articleNo) + '</b> ' + esc(a.title || '') + ' · ' + esc(lawName(a.lawId)) + '</button>';
    }).join('');
    host.innerHTML = '<div class="cd-modal-bg" data-action="modal-bg">' +
      '<div class="cd-modal" role="dialog" aria-modal="true" aria-labelledby="cd-modal-title">' +
        '<div class="cd-modal-h"><div><h3 id="cd-modal-title" data-mybank-name="' + esc(s.company) + '" data-mybank-badge="1">' + esc(s.company) + ' <span style="font-size:13px;font-weight:700;color:#64748b">' + esc(s.companyRaw !== s.company ? s.companyRaw : '') + '</span></h3>' +
          '<div class="sub">제재조치일 ' + esc(s.sanctionDate) + ' · 업권 ' + esc(s.sector) + ' · 공개일 ' + esc(s.disclosureDate) + '</div></div>' +
          '<button type="button" class="cd-modal-x" data-action="modal-close" aria-label="닫기">✕</button></div>' +
        '<div class="cd-modal-body">' +
          '<p class="cd-sn-sum" data-i18n-skip style="font-size:14px">' + esc(s.summary) + '</p>' +
          '<div class="cd-subhead">제재조치내용</div>' +
          '<dl class="cd-kv">' +
            '<dt>기관</dt><dd>' + esc(s.sanctions.institution || '미확인') + '</dd>' +
            '<dt>임원</dt><dd>' + esc(s.sanctions.executives || '미확인') + '</dd>' +
            '<dt>직원 등</dt><dd>' + esc(s.sanctions.employees || '미확인') + '</dd>' +
            '<dt>과태료</dt><dd>' + esc(s.sanctions.fine || '미확인') + '</dd>' +
            '<dt>과징금</dt><dd>' + esc(s.sanctions.penalty || '미확인') + '</dd>' +
            '<dt>공개일자</dt><dd>' + esc(s.disclosureDate) + '</dd>' +
          '</dl>' +
          '<div class="cd-subhead">제재대상사실 · 위반행위</div>' + viol +
          (artButtons ? '<div class="cd-subhead">위반 조항으로 이동 (② 검색에서 열림)</div><div class="cd-linkchips">' + artButtons + '</div>' : '') +
          '<div class="cd-res-actions" style="margin-top:14px">' +
            '<a class="cd-btn blue" href="' + esc(s.sourceUrl) + '" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center">금감원 원문 보기 ↗</a>' +
            (s.violatedArticleIds && s.violatedArticleIds.length ? '<button type="button" class="cd-btn ghost" data-action="open-map" data-id="' + esc(s.violatedArticleIds[0]) + '">③ 관계도에서 보기</button>' : '') +
            '<button type="button" class="cd-btn ghost" data-action="open-compare" data-family="' + esc((s.lawFamilies && s.lawFamilies[0] && s.lawFamilies[0].family) || 'shbsb') + '">④ 다단 비교</button>' +
            '<button type="button" class="cd-btn ghost" data-action="modal-close">닫기</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
    host.classList.add('open');
    lockBodyForModal();
    applyMyBank(host);
    var mb = host.querySelector('.cd-modal-body');
    if (mb) mb.scrollTop = 0;
  }

  function copyArticle(id) {
    var a = byId[id];
    if (!a) return;
    var text = a.heading || (a.articleNo + (a.title ? ' ' + a.title : ''));
    text = a.articleNo + (a.title ? '(' + a.title + ')' : '') + '\n' + a.text;
    function done() { toast('원문을 복사했습니다.'); }
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) done(); else toast('복사하지 못했습니다.');
      } catch (e) { toast('복사하지 못했습니다.'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else fallback();
  }

  function focusArticle(id) {
    if (!byId[id]) return;
    state.focusArticle = id;
    if (state.seg !== 'search') { openArticle(id); return; }
    updateSearchResults();
    var el = qs('#cd-article-detail');
    if (el && el.scrollIntoView) { try { markScrollIntent(900); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} }
  }
  function openArticle(id) {
    var a = byId[id];
    if (!a) return;
    closeSanctionModal();
    state.focusArticle = id;
    state.searchQuery = a.articleNo;
    state.searchFamily = 'all';
    state.searchTier = 'all';
    state.searchFavOnly = false;
    state.seg = 'search';
    applySeg();
  }
  function openMap(id) {
    if (!byId[id]) return;
    closeSanctionModal();
    state.mapCenter = id;
    state.mapSelected = id;
    state.mapZoom = 1;
    state.mapPanX = 0;
    state.mapPanY = 0;
    state.seg = 'map';
    applySeg();
  }
  function openMapByFamily(fam) { openMap(mapDefaultCenter(fam)); }
  function openCompare(family, topic, article) {
    family = COMPARE_TIERS[family] ? family : 'shbsb';
    closeSanctionModal();
    state.compareFamily = family;
    var refId = FAMILY_FIRST_ARTICLE[family];
    if (article && byId[article] && lawFamily(byId[article].lawId) === family && byId[article].tier === 'law') refId = article;
    var ref = byId[refId];
    if (!ref) {
      var lawTier = (articlesByFamily[family] || []).filter(function (a) { return a.tier === 'law'; });
      ref = lawTier[0] || null;
    }
    state.compareRef = ref ? ref.id : null;
    var topics = familyTopics(family);
    if (topic && (topic === 'all' || topics.indexOf(topic) >= 0)) state.compareTopic = topic;
    else state.compareTopic = (ref && ref.topics && ref.topics[0]) || topics[0] || 'all';
    state.compareMobileTier = 'law';
    state.seg = 'compare';
    applySeg();
  }
  function sancByArticle(id) {
    closeSanctionModal();
    state.sanctionArticle = id || null;
    state.sanctionQuery = '';
    state.sanctionCompany = 'all';
    state.sanctionFamily = 'all';
    state.sanctionType = 'all';
    state.seg = 'sanctions';
    applySeg();
  }

  function doMapSearch() {
    var inp = qs('#cd-map-q');
    var q = inp ? inp.value : state.mapQuery;
    state.mapQuery = q;
    var pq = parseSearch(q);
    if (!pq.compact) { toast('중심으로 삼을 조항을 입력해 주세요.'); return; }
    var best = null, bestScore = 0;
    DATA.articles.forEach(function (a) {
      var sc = scoreArticle(a, pq);
      if (sc > bestScore) { bestScore = sc; best = a; }
    });
    if (!best) { toast('검색어에 맞는 조항을 찾지 못했습니다.'); return; }
    state.mapCenter = best.id;
    state.mapSelected = best.id;
    state.mapZoom = 1;
    state.mapPanX = 0;
    state.mapPanY = 0;
    renderMap();
    toast(lawName(best.lawId) + ' ' + artLabel(best) + ' 중심으로 재구성했습니다.');
  }

  /* =========================================================
     이벤트 위임
     ========================================================= */
  var debouncedSanctionUpdate = debounce(function () { updateSanctionList(); }, 120);
  var debouncedSearchUpdate = debounce(function () { updateSearchResults(); }, 90);

  function onRootClick(e) {
    var t = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!t) return;
    var act = t.dataset.action;
    if (act === 'modal-bg') { if (e.target === t) closeSanctionModal(); return; }
    if (act === 'modal-close') { e.preventDefault(); closeSanctionModal(); return; }
    if (act === 'seg') { e.preventDefault(); setSeg(t.dataset.seg, { scroll: true }); return; }
    if (act === 'seg-nav') {
      e.preventDefault();
      var idx = -1;
      SEGS.forEach(function (s, i) { if (s.id === state.seg) idx = i; });
      var nextIdx = idx + Number(t.dataset.dir || 0);
      if (nextIdx >= 0 && nextIdx < SEGS.length) setSeg(SEGS[nextIdx].id, { scroll: false });
      return;
    }
    if (act === 'open-map') { e.preventDefault(); openMap(t.dataset.id); return; }
    if (act === 'open-map-by-law') { e.preventDefault(); openMapByFamily(t.dataset.family); return; }
    if (act === 'duty-search') {
      e.preventDefault();
      closeSanctionModal();
      state.searchQuery = '';
      state.focusArticle = null;
      state.searchFamily = 'fscgov';
      state.searchTier = 'all';
      state.searchFavOnly = false;
      state.seg = 'search';
      applySeg({ scroll: true });
      return;
    }
    if (act === 'open-compare') { e.preventDefault(); openCompare(t.dataset.family, t.dataset.topic, t.dataset.article); return; }
    if (act === 'open-sanction') { e.preventDefault(); openSanctionModal(t.dataset.id); return; }
    if (act === 'sanc-by-article') { e.preventDefault(); sancByArticle(t.dataset.id); return; }
    if (act === 'focus-article' || act === 'open-article') {
      e.preventDefault();
      var aid = t.dataset.id;
      if (state.seg === 'search') focusArticle(aid); else openArticle(aid);
      return;
    }
    if (act === 'fav') {
      e.preventDefault();
      toggleFav(t.dataset.id);
      if (state.seg === 'search') updateSearchResults();
      return;
    }
    if (act === 'copy') { e.preventDefault(); copyArticle(t.dataset.id); return; }
    if (act === 'close-detail') { e.preventDefault(); state.focusArticle = null; updateSearchResults(); return; }
    if (act === 'synonym') {
      e.preventDefault();
      state.searchQuery = t.dataset.q || '';
      state.focusArticle = null;
      var inp = qs('#cd-search-q');
      if (inp) inp.value = state.searchQuery;
      updateSearchResults();
      return;
    }
    if (act === 'search-family') {
      e.preventDefault();
      state.searchFamily = t.dataset.family || 'all';
      qsa('[data-action="search-family"]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.family === state.searchFamily ? 'true' : 'false'); });
      updateSearchResults();
      return;
    }
    if (act === 'search-favonly') {
      e.preventDefault();
      state.searchFavOnly = !state.searchFavOnly;
      t.setAttribute('aria-pressed', state.searchFavOnly ? 'true' : 'false');
      updateSearchResults();
      return;
    }
    if (act === 'map-node') {
      e.preventDefault();
      var nid = t.dataset.id || '';
      if (nid.indexOf('S:') === 0) { openSanctionModal(nid.slice(2)); }
      else { state.mapSelected = nid; renderMap(); }
      return;
    }
    if (act === 'map-recenter') {
      e.preventDefault();
      var cid = t.dataset.id;
      if (byId[cid]) { state.mapCenter = cid; state.mapSelected = cid; state.mapZoom = 1; state.mapPanX = 0; state.mapPanY = 0; renderMap(); toast(lawName(byId[cid].lawId) + ' ' + artLabel(byId[cid]) + ' 중심으로 재구성했습니다.'); }
      return;
    }
    if (act === 'map-zoom') {
      e.preventDefault();
      var d = Number(t.dataset.delta);
      if (d === 0) { state.mapZoom = 1; state.mapPanX = 0; state.mapPanY = 0; }
      else state.mapZoom = Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, (state.mapZoom || 1) * (d > 0 ? 1.25 : 0.8)));
      mapApplyViewBox(qs('#cd-graph-wrap svg'));
      return;
    }
    if (act === 'map-search') { e.preventDefault(); doMapSearch(); return; }
    if (act === 'cmp-family') {
      e.preventDefault();
      var fam = t.dataset.family || 'shbsb';
      state.compareFamily = fam;
      var ref = byId[FAMILY_FIRST_ARTICLE[fam]] || (articlesByFamily[fam] || []).filter(function (a) { return a.tier === 'law'; })[0];
      state.compareRef = ref ? ref.id : null;
      var topics = familyTopics(fam);
      state.compareTopic = (ref && ref.topics && ref.topics[0]) || topics[0] || 'all';
      state.compareMobileTier = 'law';
      renderCompare();
      return;
    }
    if (act === 'cmp-topic') { e.preventDefault(); state.compareTopic = t.dataset.topic || 'all'; renderCompare(); return; }
    if (act === 'cmp-mtab') { e.preventDefault(); state.compareMobileTier = t.dataset.tier || 'law'; renderCompare(); return; }
    if (act === 'clear-sanc-article') { e.preventDefault(); state.sanctionArticle = null; renderSanctions(); return; }
    if (act === 'sc-area') { e.preventDefault(); state.selfcheckArea = t.dataset.area || 'all'; renderSelfCheck(); return; }
    if (act === 'sc-reset') { e.preventDefault(); state.selfcheckPicked = {}; renderSelfCheck(); return; }
    if (act === 'jump-regs') {
      e.preventDefault();
      var acc = qs('#cd-regs');
      if (acc && acc.tagName === 'DETAILS' && !acc.open) acc.open = true;
      var el = qs('#cd-regs-card') || acc;
      if (el && el.scrollIntoView) {
        requestAnimationFrame(function () {
          try { markScrollIntent(900); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (err) {}
        });
      }
      return;
    }
  }

  function onRootInput(e) {
    var t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'cd-search-q') {
      state.searchQuery = t.value;
      state.focusArticle = null;
      debouncedSearchUpdate();
    } else if (t.id === 'cd-sn-q') {
      state.sanctionQuery = t.value;
      debouncedSanctionUpdate();
    } else if (t.id === 'cd-map-q') {
      state.mapQuery = t.value;
    }
  }
  function onRootChange(e) {
    var t = e.target;
    /* ④ 조문 다단 비교 — 기준 조문 선택(select 에 id 가 있어도 동작하도록 id 검사보다 먼저 처리) */
    if (t && t.matches && t.matches('[data-cmp-ref]')) {
      state.compareRef = t.value;
      var ref = byId[t.value];
      if (ref) { state.compareTopic = (ref.topics && ref.topics[0]) || 'all'; renderCompare(); }
      return;
    }
    if (t && t.matches && t.matches('[data-sc-item]')) {
      var sid = t.getAttribute('data-sc-item');
      if (sid) state.selfcheckPicked[sid] = !!t.checked;
      renderSelfCheckResults();
      return;
    }
    if (!t || !t.id) return;
    if (t.id === 'cd-search-tier') { state.searchTier = t.value; updateSearchResults(); }
    else if (t.id === 'cd-sn-company') { state.sanctionCompany = t.value; updateSanctionList(); }
    else if (t.id === 'cd-sn-family') { state.sanctionFamily = t.value; updateSanctionList(); }
    else if (t.id === 'cd-sn-type') { state.sanctionType = t.value; updateSanctionList(); }
  }
  function onRootSubmit(e) {
    var form = e.target;
    if (!form || !form.matches || !form.matches('[data-search-form]')) return;
    e.preventDefault();
    var inp = form.querySelector('input');
    state.searchQuery = inp ? inp.value : '';
    state.focusArticle = null;
    state.searchFamily = 'all';
    state.searchTier = 'all';
    state.searchFavOnly = false;
    setSeg('search', { scroll: true });
  }
  function onRootKeydown(e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'cd-map-q') {
      e.preventDefault();
      doMapSearch();
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.closest) {
      var g = e.target.closest('.cd-gnode, .cd-sc-sanc');
      if (g) { e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    }
  }
  function bindEvents() {
    state.root.addEventListener('click', onRootClick);
    state.root.addEventListener('input', onRootInput);
    state.root.addEventListener('change', onRootChange);
    state.root.addEventListener('submit', onRootSubmit);
    state.root.addEventListener('keydown', onRootKeydown);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.modalSanction) closeSanctionModal();
    });
  }

  /* =========================================================
     마운트 · 공개 API
     ========================================================= */
  /* v54: 기준 저축은행 → 제재사례 분석의 회사 필터(cd-sn-company)를 기준 은행으로 맞춘다. */
  document.addEventListener('sb:mybank', function (e) {
    var nm = (e && e.detail && e.detail.name) || '';
    state.sanctionCompany = nm || 'all';
    if (!DATA || !state.root || !state.mounted) return;
    var sel = document.getElementById('cd-sn-company');
    if (sel) {
      var ok = false;
      for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === state.sanctionCompany) { ok = true; break; }
      if (!ok) state.sanctionCompany = 'all';
      sel.value = state.sanctionCompany;
      updateSanctionList();
    }
    applyMyBank(state.root);
    var mh = document.getElementById('cd-modal-host');
    if (mh) applyMyBank(mh);
  });

  function mount(root) {
    if (!root) root = document.getElementById('compliance-root');
    if (!root) return;
    state.root = root;
    injectCSS();
    if (DATA) { if (!state.mounted) buildSkeleton(); return; }
    root.innerHTML = '<div class="cd"><div class="cd-card"><p class="cd-loading">준법감시 데이터(법령 조문·공개 제재사례)를 불러오는 중…</p></div></div>';
    state.loading = true;
    fetch(DATA_URL, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      state.loading = false;
      indexData(d);
      if (myBankName()) state.sanctionCompany = myBankName();
      buildSkeleton();
    }).catch(function (err) {
      state.loading = false;
      state.dataError = true;
      try { console.warn('compliance desk data:', err); } catch (e) {}
      root.innerHTML = '<div class="cd"><div class="cd-card"><p class="cd-empty">준법감시 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>' +
        '<div style="text-align:center"><button type="button" class="cd-btn blue" id="cd-retry">다시 시도</button></div></div></div>';
      var b = root.querySelector('#cd-retry');
      if (b) b.addEventListener('click', function () { state.dataError = false; mount(root); });
    });
  }

  function buildSkeleton() {
    if (!state.root) return;
    state.root.innerHTML = skeletonHtml();
    state.mounted = true;
    if (!state.bound) { bindEvents(); state.bound = true; }
    var seg = qs('.cd-seg');
    if (seg && !seg.dataset.cdBound) {
      seg.addEventListener('scroll', scheduleNav, { passive: true });
      seg.dataset.cdBound = '1';
    }
    if (!state._resizeBound) {
      window.addEventListener('resize', scheduleNav);
      window.addEventListener('orientationchange', scheduleNav);
      state._resizeBound = true;
    }
    applySeg();
    if (document.fonts && document.fonts.ready) {
      try { document.fonts.ready.then(function () { scheduleNav(); }); } catch (e) {}
    }
  }

  function activate() {
    if (!state.root) { mount(document.getElementById('compliance-root')); return; }
    if (DATA && state.mounted) { applySeg(); scheduleNav(); }
    else if (!state.loading && !state.dataError) mount(state.root);
  }

  /* =========================================================
     2단계 (교차 탐색 · 법령해석·비조치 · 신·구 조문 비교) — 지연 로딩
     · compliance-p2.js 는 ⑥⑦⑧ 메뉴를 처음 열 때만 <script> 로 내려받습니다.
     · compliance-phase2.json 은 compliance-p2.js 가 해당 메뉴에서 1회 fetch 후 메모리 캐시합니다.
     ========================================================= */
  var p2ScriptPromise = null;
  function p2HostApi() {
    return {
      getData: function () { return DATA; },
      openArticle: openArticle,
      openMap: openMap,
      openCompare: openCompare,
      openSanction: openSanctionModal,
      openSanctionsByArticle: sancByArticle,
      setSeg: setSeg,
      toast: toast,
      preserveScroll: preserveScroll,
      setPanelHtml: setPanelHtml,
      curScrollY: curScrollY,
      jumpScrollTo: jumpScrollTo
    };
  }
  function ensureP2Script() {
    if (window.ComplianceP2) {
      if (window.ComplianceP2 && window.ComplianceP2.init && !window.ComplianceP2.__inited) {
        window.ComplianceP2.init(p2HostApi());
        try { window.ComplianceP2.__inited = true; } catch (e) {}
      }
      return Promise.resolve(window.ComplianceP2);
    }
    if (p2ScriptPromise) return p2ScriptPromise;
    p2ScriptPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = '/compliance-p2.js';
      s.async = true;
      s.onload = function () {
        if (window.ComplianceP2) {
          try { window.ComplianceP2.init(p2HostApi()); window.ComplianceP2.__inited = true; } catch (e) {}
          resolve(window.ComplianceP2);
        } else {
          p2ScriptPromise = null;
          reject(new Error('compliance-p2-no-api'));
        }
      };
      s.onerror = function () { p2ScriptPromise = null; reject(new Error('compliance-p2-load-failed')); };
      document.head.appendChild(s);
    });
    return p2ScriptPromise;
  }
  function renderP2(seg) {
    var panel = qs('.cd-panel[data-panel="' + seg + '"]');
    if (!panel || !DATA) return;
    if (window.ComplianceP2) {
      try { window.ComplianceP2.show(seg, panel); } catch (e) { try { console.warn('compliance p2:', e); } catch (e2) {} }
      return;
    }
    if (panel.dataset.p2State !== 'loading') {
      panel.dataset.p2State = 'loading';
      setPanelHtml(panel, '<div class="cd-card"><p class="cd-loading">2단계 기능(업무별 교차 탐색·법령해석·개정 비교)을 불러오는 중…</p></div>');
    }
    ensureP2Script().then(function () {
      if (state.seg === seg) {
        try { window.ComplianceP2.show(seg, panel); } catch (e) { try { console.warn('compliance p2:', e); } catch (e2) {} }
      }
    }).catch(function () {
      panel.dataset.p2State = 'error';
      panel.innerHTML = '<div class="cd-card"><p class="cd-empty">2단계 기능을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>' +
        '<div style="text-align:center"><button type="button" class="cd-btn blue" id="cd-p2-retry">다시 시도</button></div></div>';
      var b = panel.querySelector('#cd-p2-retry');
      if (b) b.addEventListener('click', function () { panel.dataset.p2State = ''; renderP2(seg); });
    });
  }


  /* =========================================================
     ⑨ 업무별 자가점검 — 체크한 실무 항목과 공개 제재 86건을 즉시 연결
     ========================================================= */
  var SELFCHECK_AREAS = [
    { id: 'loan',    icon: '🏦', name: '여신취급·심사', desc: '여신심사위원회, 담보·사후관리, PF대출, 사업자 주택담보대출, 대출모집인 관리' },
    { id: 'limit',   icon: '📏', name: '신용공여한도', desc: '개별·동일차주 한도, 대주주 거래제한, 영업구역·업종별 한도, 명의대여' },
    { id: 'ad',      icon: '📣', name: '광고심의·표시', desc: '광고 자율심의, 약관·수수료 설명, 광고성 정보 전송, 구속행위 금지' },
    { id: 'info',    icon: '🔐', name: '정보보호·신용정보', desc: '접근권한 관리, 유출·해킹 대비, 제공 동의, 연체정보 정확성, 보유기간' },
    { id: 'control', icon: '🛡️', name: '내부통제·임직원', desc: '금융사고 예방, 금품수수·사적금전대차, 준법감시인 겸직, 건전성 분류, AML' }
  ];
  var SELFCHECK_ITEMS = [
    /* 여신취급·심사 */
    { id: 'loan-1', area: 'loan', label: '여신심사위원회 승인·심사기준을 준수했는가', keywords: ['여신심사위원회', '여신심사', '심사기준', '승인조건'], articles: ['shbsb-law-13', 'shbsb-decree-10', 'shbsb-rule-23-4', 'shbsb-detail-24-4', 'shbsb-rule-40-2'], types: ['여신심사·사후관리'] },
    { id: 'loan-2', area: 'loan', label: '담보의 실재성·가치 확인과 사후관리를 했는가', keywords: ['담보', '실재성', '가치', '사후관리', '채권'], articles: ['shbsb-rule-40-2', 'shbsb-law-22-2'], types: [] },
    { id: 'loan-3', area: 'loan', label: 'PF대출 투입자기자본·사업성을 확인했는가', keywords: ['PF대출', 'PF', '투입자기자본', '용도 외', '브릿지'], articles: ['shbsb-rule-40-2'], types: [] },
    { id: 'loan-4', area: 'loan', label: '사업자 주택담보대출의 차입목적·용도 외 사용을 점검했는가', keywords: ['사업자 주택담보대출', '주택담보대출', '용도 외', '차입목적'], articles: ['shbsb-rule-39-2'], types: [] },
    { id: 'loan-5', area: 'loan', label: '대출모집인·중개 수수료와 금품수수를 관리했는가', keywords: ['금품', '모집인', '컨설팅', '사적금전대차'], articles: ['shbsb-law-37-5'], types: [] },
    { id: 'loan-6', area: 'loan', label: '고객 청약철회·중도상환수수료를 적정하게 처리했는가', keywords: ['청약철회', '중도상환수수료', '구속행위', '약정서'], articles: ['fscpa-law-17'], types: [] },
    /* 신용공여한도 */
    { id: 'lim-1', area: 'limit', label: '개별차주 신용공여 한도를 준수했는가', keywords: ['개별차주', '신용공여 한도', '한도 초과'], articles: ['shbsb-law-12', 'shbsb-decree-9'], types: [] },
    { id: 'lim-2', area: 'limit', label: '동일차주·신용위험 공유자 한도를 준수했는가', keywords: ['동일차주', '신용위험을 공유', '신용위험 공유'], articles: ['shbsb-decree-3-3'], types: [] },
    { id: 'lim-3', area: 'limit', label: '대주주·특수관계인 신용공여 금지와 거래제한을 지켰는가', keywords: ['대주주', '특수관계', '계열사'], articles: ['shbsb-law-37', 'shbsb-decree-29', 'shbsb-rule-23-7'], types: [] },
    { id: 'lim-4', area: 'limit', label: '영업구역 내·업종별 신용공여 한도를 준수했는가', keywords: ['영업구역', '업종별'], articles: ['shbsb-rule-22-2', 'shbsb-rule-22-3'], types: [] },
    { id: 'lim-5', area: 'limit', label: '타인 명의를 이용한 신용공여가 없는가', keywords: ['타인의 명의', '타인 명의', '명의를 이용', '명의 신용공여'], articles: ['shbsb-law-12'], types: [] },
    /* 광고심의·표시 */
    { id: 'ad-1', area: 'ad', label: '광고 자율심의와 광고 내용 기준을 지켰는가', keywords: ['광고'], articles: ['shbsb-law-18-6', 'fscpa-law-22', 'fscpa-decree-18', 'fscpa-rule-17'], types: ['금융소비자보호'] },
    { id: 'ad-2', area: 'ad', label: '금리·수수료·약관을 정확히 표시·설명했는가', keywords: ['금리', '수수료', '약정서', '계약서류', '설명'], articles: ['fscpa-law-17'], types: [] },
    { id: 'ad-3', area: 'ad', label: '동의 없는 광고성 정보를 전송하지 않았는가', keywords: ['광고성 정보'], articles: ['cia-law-33', 'cia-decree-28'], types: [] },
    { id: 'ad-4', area: 'ad', label: '구속행위·끼워팔기 등 금지행위가 없는가', keywords: ['구속행위', '끼워팔기', '신용부금', '예금 가입'], articles: ['fscpa-law-17'], types: [] },
    /* 정보보호·신용정보 */
    { id: 'ci-1', area: 'info', label: '신용정보 처리시스템 접근권한을 적정하게 관리했는가', keywords: ['접근권한', '권한 말소', '접근 권한'], articles: ['cia-law-19', 'cia-law-20', 'cia-decree-17-2', 'cia-rule-22-2'], types: [] },
    { id: 'ci-2', area: 'info', label: '개인신용정보 유출·해킹에 대비한 보안 조치를 했는가', keywords: ['유출', '해킹', '웹서버', '보안성 심의', '해외IP'], articles: ['cia-law-19'], types: [] },
    { id: 'ci-3', area: 'info', label: '개인신용정보 제공 시 동의와 이용 목적을 확인했는가', keywords: ['무동의 제공', '동의 없이', '제공사실'], articles: ['cia-law-32', 'cia-decree-28', 'cia-rule-34', 'cia-law-35'], types: [] },
    { id: 'ci-4', area: 'info', label: '연체정보 등 신용정보의 정확성·최신성을 유지했는가', keywords: ['연체정보', '오류 등록', '조기 등록', '신용정보 등록'], articles: ['cia-law-18', 'cia-decree-15', 'cia-rule-17'], types: [] },
    { id: 'ci-5', area: 'info', label: '거래 종료 고객 정보의 분리보관·보유기간을 지켰는가', keywords: ['거래 종료', '분리보관', '보유기간', '보유 기간'], articles: ['cia-law-20-2', 'cia-rule-22-3', 'cia-rule-22-4'], types: [] },
    { id: 'ci-6', area: 'info', label: '신용정보 유출 시 통지·신고 절차를 지켰는가', keywords: ['유출', '누설', '통지'], articles: ['cia-law-39-4', 'cia-rule-43-6', 'cia-decree-34-4'], types: [] },
    /* 내부통제·임직원 */
    { id: 'ic-1', area: 'control', label: '횡령·배임·위조 등 금융사고 예방대책을 운영했는가', keywords: ['횡령', '배임', '위조', '사기', '자금을'], articles: ['shbsb-rule-40-3'], types: [] },
    { id: 'ic-2', area: 'control', label: '임직원 금품수수·사적금전대차를 금지·점검했는가', keywords: ['금품', '사적금전대차', '뇌물', '수뢰'], articles: ['shbsb-law-37-5'], types: [] },
    { id: 'ic-3', area: 'control', label: '준법감시인·위험관리책임자의 겸직·보수 적정성을 지켰는가', keywords: ['준법감시인', '위험관리책임자', '겸직', '보수'], articles: [], types: [] },
    { id: 'ic-4', area: 'control', label: '대주주 등에 대한 부당한 재산상 이익 제공이 없는가', keywords: ['재산상 이익', '법인카드', '대주주'], articles: ['shbsb-law-12-3'], types: [] },
    { id: 'ic-5', area: 'control', label: '자산건전성 분류와 대손충당금 적립이 적정한가', keywords: ['자산건전성', '대손충당금', '과소 적립', 'BIS'], articles: ['shbsb-rule-38', 'shbsb-detail-20', 'shbsb-law-22-2'], types: [] },
    { id: 'ic-6', area: 'control', label: '내부통제기준과 금융사고 보고 절차를 지켰는가', keywords: ['내부통제', '금융사고', '보고', '지연 보고'], articles: ['fscpa-decree-10', 'shbsb-rule-40-3'], types: [] },
    { id: 'ic-7', area: 'control', label: '자금세탁방지(AML)·고객확인(CDD) 의무를 이행했는가', keywords: ['자금세탁', '고객확인', '고액현금거래', '의심스러운 거래'], articles: [], types: ['자금세탁방지(AML)', '금융실명·고객확인'] },
    { id: 'ic-8', area: 'control', label: '지점 설치·임원 선임 등 인가·공시 의무를 지켰는가', keywords: ['지점', '공시하지', '업무공간', '이사회 의장'], articles: ['shbsb-law-7', 'shbsb-law-23-2', 'shbsb-decree-13'], types: [] }
  ];

  function sanctionMatchesItem(s, item) {
    var arts = s.violatedArticleIds || [];
    var i;
    for (i = 0; i < (item.articles || []).length; i++) {
      if (arts.indexOf(item.articles[i]) >= 0) return true;
    }
    var text = (s.summary || '') + ' ';
    var vs = s.violations || [];
    for (i = 0; i < vs.length; i++) text += (vs[i].title || '') + ' ' + (vs[i].detail || '') + ' ';
    var kws = item.keywords || [];
    for (i = 0; i < kws.length; i++) {
      if (kws[i] && text.indexOf(kws[i]) >= 0) return true;
    }
    var tys = item.types || [];
    var sts = s.types || [];
    for (i = 0; i < tys.length; i++) {
      if (sts.indexOf(tys[i]) >= 0) return true;
    }
    return false;
  }

  function renderSelfCheckResults() {
    var host = qs('#cd-sc-results');
    if (!host || !DATA) return;
    var picked = state.selfcheckPicked || {};
    var pickedItems = SELFCHECK_ITEMS.filter(function (it) { return !!picked[it.id]; });
    var pc = qs('#cd-sc-picked-count');
    if (pc) pc.textContent = pickedItems.length + '개 항목 선택';
    if (!pickedItems.length) {
      preserveScroll(function () {
        host.innerHTML = '<div class="cd-card"><p class="cd-sc-empty">점검 항목을 선택하면 연결된 과거 제재 사례가 여기에 표시됩니다.</p>' +
          '<p class="cd-sc-hint">금융감독원 검사제재현황 공개 86건(2020~2026년 저축은행) 중 관련 조문·키워드로 바로 연결합니다.</p></div>';
      });
      return;
    }
    var map = {};
    var order = [];
    DATA.sanctions.forEach(function (s) {
      var hit = null;
      pickedItems.forEach(function (it) {
        if (sanctionMatchesItem(s, it)) {
          if (!hit) hit = { s: s, items: [] };
          hit.items.push(it.label);
        }
      });
      if (hit) { map[s.id] = hit; order.push(hit); }
    });
    order.sort(function (a, b) { return String(b.s.sanctionDate || '').localeCompare(String(a.s.sanctionDate || '')); });
    var cards = order.map(function (x) {
      var s = x.s;
      var sn = s.sanctions || {};
      var actParts = [];
      if (sn.institution && sn.institution !== '해당사항 없음') actParts.push('기관 ' + sn.institution);
      if (sn.executives && sn.executives !== '해당사항 없음') actParts.push('임원 ' + sn.executives);
      if (sn.employees && sn.employees !== '해당사항 없음') actParts.push('직원 ' + sn.employees);
      var actTxt = actParts.length ? actParts.join(' · ') : '해당사항 없음';
      var tags = x.items.slice(0, 4).map(function (lb) { return '<span class="cd-tag blue">' + esc(lb) + '</span>'; }).join('');
      var more = x.items.length > 4 ? ' +' + (x.items.length - 4) : '';
      return '<article class="cd-sc-sanc" role="button" tabindex="0" data-action="open-sanction" data-id="' + esc(s.id) + '" data-mybank="' + esc(s.company) + '" aria-label="' + esc(s.company + ' 제재 사례 상세 보기') + '">' +
        '<div class="cd-sc-sanc-top"><span class="cd-sc-co" data-mybank-name="' + esc(s.company) + '">' + esc(s.company) + '</span>' +
          '<span class="cd-sc-date">' + esc(fmtDate(s.sanctionDate)) + '</span>' + cdNewBadge(cdSanctionIsNew(s)) +
          (s.types || []).slice(0, 2).map(function (t) { return '<span class="cd-tag gray">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<p class="cd-sc-sum">' + esc(s.summary || '') + '</p>' +
        '<div class="cd-sc-meta"><span><b>제재일</b>' + esc(fmtDate(s.sanctionDate)) + '</span>' +
          '<span><b>조치</b>' + esc(actTxt) + '</span>' +
          '<span><b>과태료</b>' + esc(sn.fine || '미확인') + '</span>' +
          '<span><b>과징금</b>' + esc(sn.penalty || '미확인') + '</span></div>' +
        '<div class="cd-sc-tags">연결 항목 ' + tags + more + '</div>' +
        '<span class="cd-sc-more">상세 제재내용 보기 ›</span>' +
      '</article>';
    }).join('');
    preserveScroll(function () {
      host.innerHTML = '<div class="cd-card">' +
        '<div class="cd-sc-res-head"><h3>연결된 과거 제재 사례</h3><span class="cnt">공개 제재 86건 중 <b>' + order.length + '건</b> 매칭</span></div>' +
        '<p class="cd-sc-res-sub">선택한 점검 항목의 조문·키워드와 연결된 사례입니다. 카드를 누르면 상세 제재내용이 열립니다.</p>' +
        (order.length ? '<div class="cd-sc-list">' + cards + '</div>' : '<p class="cd-sc-empty">선택한 항목에 연결된 제재 사례가 없습니다.</p>') +
      '</div>';
    });
    applyMyBank(host);
  }

  function renderSelfCheck() {
    var panel = qs('.cd-panel[data-panel="selfcheck"]');
    if (!panel || !DATA) return;
    var picked = state.selfcheckPicked || {};
    var area = state.selfcheckArea || 'all';
    var areaChips = '<button type="button" class="cd-chip" data-action="sc-area" data-area="all" aria-pressed="' + (area === 'all' ? 'true' : 'false') + '">전체 영역</button>' +
      SELFCHECK_AREAS.map(function (a) {
        return '<button type="button" class="cd-chip" data-action="sc-area" data-area="' + a.id + '" aria-pressed="' + (area === a.id ? 'true' : 'false') + '">' + a.icon + ' ' + esc(a.name) + '</button>';
      }).join('');
    var groups = SELFCHECK_AREAS.filter(function (a) { return area === 'all' || a.id === area; }).map(function (a) {
      var items = SELFCHECK_ITEMS.filter(function (it) { return it.area === a.id; });
      return '<section class="cd-sc-group">' +
        '<h3 class="cd-sc-gh"><span class="ic" aria-hidden="true">' + a.icon + '</span>' + esc(a.name) + '</h3>' +
        '<p class="cd-sc-gd">' + esc(a.desc) + '</p>' +
        '<div class="cd-sc-items">' + items.map(function (it) {
          return '<label class="cd-sc-item"><input type="checkbox" data-sc-item="' + esc(it.id) + '"' + (picked[it.id] ? ' checked' : '') + '><span>' + esc(it.label) + '</span></label>';
        }).join('') + '</div>' +
      '</section>';
    }).join('');
    var pickedCount = SELFCHECK_ITEMS.filter(function (it) { return !!picked[it.id]; }).length;
    var html = '<div class="cd-card">' +
      '<div class="cd-card-h"><div><h3 class="cd-h3">✅ 업무별 자가점검</h3>' +
      '<p class="cd-sc-lead">저축은행 핵심 실무 영역별 점검 항목을 체크하면, 금융감독원 공개 제재 86건 중 해당 조문·키워드와 연결된 과거 제재 사례를 바로 보여 줍니다. 사례를 누르면 상세 제재내용이 열립니다.</p></div></div>' +
      '<div class="cd-sc-areas" role="group" aria-label="업무 영역 선택">' + areaChips + '</div>' +
      '<div class="cd-sc-tools"><span class="cd-sc-picked" id="cd-sc-picked-count">' + pickedCount + '개 항목 선택</span>' +
        '<button type="button" class="cd-btn sm ghost" data-action="sc-reset">선택 모두 해제</button></div>' +
      '<div class="cd-sc-groups">' + groups + '</div>' +
    '</div><div id="cd-sc-results" class="cd-sc-results"></div>';
    setPanelHtml(panel, html);
    renderSelfCheckResults();
  }

  window.ComplianceDesk = {
    version: '2.0',
    mount: mount,
    activate: activate,
    openArticle: openArticle,
    openMap: openMap,
    openCompare: openCompare,
    openSanction: openSanctionModal,
    getData: function () { return DATA; },
    /* v69: 통합 검색 인덱스가 ⑨ 업무별 자가점검 항목을 읽어 갈 수 있게 공개합니다. */
    getSelfCheck: function () { return { areas: SELFCHECK_AREAS, items: SELFCHECK_ITEMS }; }
  };
})();
