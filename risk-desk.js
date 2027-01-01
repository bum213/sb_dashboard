/* 모두의 저축은행 — 건전성 탭 (Risk Desk)
 * -----------------------------------------------------------------------------
 * 1차: 실무 계산기 + 규정·판단 가이드
 * 2차: 업무 캘린더(Risk Calendar) · 실무 아카데미(Risk Academy) — 경쟁사 비교(Peer Monitor)는 2026-12-22 7탭 통합 때 상단 세그먼트에서 제거
 * 3차: ① 리스크 레이더(Risk Radar) — 일간 건전성 브리핑·시장 지표·금융위/금감원 보도자료·PF/경공매/취약업종 동향
 *      (공개 자료를 정리한 risk-radar.json 을 리스크 레이더를 열 때만 지연 로드, 평일 17:00 자동 업데이트가 갱신)
 *
 * · index.html 의 switchTab('risk') / ?tab=risk 진입 시에만 지연 로드됩니다.
 * · 모든 계산·시뮬레이션·체크리스트·퀴즈 점수는 브라우저(기기) 안에서만 처리하며 서버로 전송·저장하지 않습니다.
 *   (Zero-Data / localStorage 전용)
 * · 규정 근거: 「상호저축은행업감독규정」(2026-10-02 시행, 금융위 고시 제2026-40호)
 *   제36조·제38조, <별표 7>·<별표 7-1>·<별표 7-2>, K-IFRS 제1109호.
 * · 가이드 본문은 risk-guide.json, 2차 콘텐츠(체크리스트·일정·용어·사례·퀴즈)는 risk-phase2.json 에서
 *   함께 지연 로드합니다.
 * · 계산 엔진은 체계(Regime) 플러그인 레지스트리(CALC_REGIMES)로 분리되어 있어, 향후 K-IFRS 제1109호
 *   계산기를 registerRegime('ifrs9', {...}) 로 추가할 수 있습니다.
 * · 경쟁사 비교는 index.html 이 노출하는 읽기 전용 브리지(window.SB_BANKS / window.SB_TS)만 사용합니다.
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.RiskDesk) return;

  /* v71: 최근 업데이트(오늘·어제, KST) 판별 — index.html 의 isRecentUpdate 와 같은 규칙 */
  function rdKstYmd(off) {
    var k = new Date(Date.now() + 9 * 3600000 + (off || 0) * 86400000);
    return k.getUTCFullYear() + '-' + String(k.getUTCMonth() + 1).padStart(2, '0') + '-' + String(k.getUTCDate()).padStart(2, '0');
  }
  function rdIsRecent(str) {
    if (str == null) return false;
    var m = String(str).match(/(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})/);
    if (!m) return false;
    var d = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    return d === rdKstYmd(0) || d === rdKstYmd(-1);
  }
  function rdNewBadge(str) { return rdIsRecent(str) ? '<span class="rd-new">NEW</span>' : ''; }

  /* =========================================================
     1. 기본 상수
     ========================================================= */
  var GRADES = [
    { key: 'normal',   ko: '정상',     ja: '正常',     rateIdx: 0, color: '#0e8c8c' },
    { key: 'watch',    ko: '요주의',   ja: '要注意',   rateIdx: 1, color: '#d97706' },
    { key: 'fixed',    ko: '고정',     ja: '固定',     rateIdx: 2, color: '#ea580c' },
    { key: 'doubtful', ko: '회수의문', ja: '回収疑義', rateIdx: 3, color: '#dc2626' },
    { key: 'loss',     ko: '추정손실', ja: '推定損失', rateIdx: 4, color: '#7f1d1d' }
  ];
  var RATE_TABLE = {
    general:   [1, 10, 20, 55, 100],
    corporate: [0.85, 7, 20, 50, 100],
    pfFresh:   [2, 10, 30, 75, 100],
    pfAged:    [3, 10, 30, 75, 100]
  };
  var CATS = [
    { id: 'all',       ko: '전체',                  ja: '全体' },
    { id: 'classify',  ko: '5단계 분류',            ja: '5段階分類' },
    { id: 'provision', ko: '충당금 적립률',         ja: '引当金積立率' },
    { id: 'pf',        ko: '부동산 PF 4단계',       ja: '不動産PF 4段階' },
    { id: 'rehab',     ko: '회생·만기연장·채무조정', ja: '再生・満期延長・債務調整' },
    { id: 'ifrs',      ko: '회수예상가액·K-IFRS 9호', ja: '回収見込額・K-IFRS 第9号' }
  ];
  var TAG_JA = {
    '차주 단위 총채권': '債務者単位の総債権',
    '연체의 정의': '延滞の定義',
    '예외·단서 조항': '例外・ただし書き',
    '제38조 제1항': '第38条 第1項',
    '제1호의3': '第1号の3',
    '제4~9호': '第4〜9号',
    '제38조 제2항': '第38条 第2項',
    '<별표 7-1>': '<別表 7-1>',
    '지연·공정률·분양률': '遅延・工程率・分譲率',
    '고정 30% · 회수의문 75%': '固定 30% · 回収疑義 75%',
    '고정이하 기본선': '固定以下が基本線',
    '요주의 전환 사유': '要注意転換事由',
    '제36조 제9~10항': '第36条 第9〜10項',
    '기대신용손실': '期待信用損失',
    'PD × LGD × EAD': 'PD × LGD × EAD',
    '확인 필요 항목': '確認必要項目'
  };

  /* =========================================================
     2. 상태
     ========================================================= */
  var state = {
    mounted: false,
    root: null,
    lang: 'ko',
    regime: 'fss',
    mode: 'fss',   /* 상단 기준 체계 전환: 'fss' | 'ifrs9' (IFRS는 지연 로딩) */
    sub: 'radar',
    /* 3차 리스크 레이더 */
    radarView: 'brief',
    radar: null,
    radarLoading: false,
    radarError: false,
    calcView: 'balance',
    guideView: 'nav',
    standardFilter: 'all',
    bal: { normal: 5000, watch: 600, fixed: 300, doubtful: 150, loss: 50 },
    overdue: 250,
    provision: 380,
    assetType: 'general',
    pfAged: false,
    multi: 'none',
    scenario: 'cleanup',
    cleanup: { grade: 'prorata', amount: 200, saleRate: 50 },
    target: { npl: 6.0, saleRate: 50 },
    downgrade: { nAmt: 300, nTo: 'fixed', wAmt: 100, wTo: 'doubtful' },
    nav: { type: 'corp', situation: 'normal', pfStage: 'bridge', pfFlag: 'good', collateral: 'yes' },
    guide: null,
    guideError: false,
    guideCat: 'all',
    guideQuery: '',
    guideOpen: {},
    /* 2차 */
    peerView: 'rank',
    peerMetric: 'delinq',
    trendMetric: 'delinq',
    trendPeriod: 'qoq',
    calView: 'sched',
    checkGroup: 'daily',
    schedKind: 'all',
    showPast: false,
    acadView: 'terms',
    caseView: 'cases',
    termCat: 'all',
    termQuery: '',
    caseCat: 'all',
    caseOpen: {},
    inspectOpen: {},
    checks: {},
    inspectChecks: {},
    quiz: { idx: 0, selected: null, answers: [], score: 0, finished: false, plays: 0, best: null, last: null },
    phase2: null,
    phase2Loading: false,
    phase2Error: false
  };
  var langObserver = null;

  /* =========================================================
     3. 화면 문구 (한/일)
     ========================================================= */
  var S = {
    ko: {
      title: '건전성',
      badge: 'Risk Desk',
      ver: '감독규정 2026-10-02 시행',
      lead: '자산건전성 5단계 분류와 대손충당금 적립률을 직접 계산하고, 연체·회생·부동산 PF 상황별 판정 기준을 빠르게 확인하세요.',
      zeroB: 'Zero-Data',
      zeroT: '모든 계산과 시뮬레이션은 이 기기(브라우저) 안에서만 처리됩니다. 입력한 수치는 서버로 전송하거나 저장하지 않습니다.',
      regimeAria: '기준 체계 선택',
      regimeFss: '🏛️ 감독규정 (FSS)',
      regimeIfrs: '📘 K-IFRS 9호·7호',
      ifrsVer: 'K-IFRS 제1109호 · 제1107호',
      ifrsLead: 'Stage 분류·SICR 판단부터 12개월/전체기간 ECL, 충당금 변동 브리지, 개별평가 DCF, 미래전망정보(FLI), 경영진 추가조정(Overlay), 결산·감사 체크리스트, 공시 비교까지 — IFRS 9·7호 실무 도구를 한 화면에서 다룹니다.',
      ifrsZeroT: '모든 계산은 기기 안에서만 처리합니다. 파일 업로드·고객정보·실제 여신/내부 모형 파라미터 수집은 하지 않으며, 공개정보와 가상 데이터만 활용합니다. 실제 회계처리는 확정되지 않았고 기관 내부 정책에 따른 판단이 필요합니다.',
      ifrsLoading: 'K-IFRS 9호·7호 모듈을 불러오는 중…',
      ifrsLoadError: 'K-IFRS 9호·7호 모듈을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
      ifrsRetry: '다시 불러오기',
      subAria: '건전성 화면 전환',
      subRadar: '① 리스크 레이더',
      subCalc: '② 실무 계산기',
      subGuide: '③ 규정·판단 가이드',
      segPrevAria: '이전 세그먼트로 스크롤',
      segNextAria: '다음 세그먼트로 스크롤',
      calcSubAria: '실무 계산기 화면 전환',
      calcSub1: '1. 등급별 잔액 · KPI',
      calcSub2: '2. 시나리오 · 역산',
      sumPrefix: '현재 기준',
      sumMin: '최저충당금',
      sumUnit: '억',
      guideSubAria: '규정·판단 가이드 화면 전환',
      guideSubA: 'A. 선택형 판단 내비게이터',
      guideSubB: 'B. 감독규정 · 가이드 검색',
      inTitle: '등급별 잔액 및 조건',
      inSub: '억원 단위로 입력하세요. 숫자를 바꾸면 아래 결과와 시뮬레이터가 바로 다시 계산됩니다.',
      presets: '프리셋',
      presetStandard: '표준 샘플',
      presetPF: 'PF 집중형',
      presetReset: '초기화',
      overdue: '연체여신',
      provision: '현재 보유 충당금',
      unit: '억원',
      assetLabel: '자산 유형',
      assetGeneral: '일반 자산',
      assetCorp: '기업여신',
      assetPF: '부동산 PF',
      pfAgedLabel: 'PF 정상 적립률',
      pfFresh: '2% (최초 취급 1년 미만)',
      pfAged: '3% (최초 취급 1년 경과)',
      ratePreview: '등급별 최저적립률(정상 → 추정손실)',
      assetNotePF: '부동산 PF: 정상 2%(최초 취급 1년 경과 3%) · 요주의 10% · 고정 30% · 회수의문 75% · 추정손실 100%',
      assetNoteCorp: '기업에 대한 채권: 정상 0.85% · 요주의 7% · 고정 20% · 회수의문 50% · 추정손실 100%',
      assetNoteGeneral: '일반 자산: 정상 1% · 요주의 10% · 고정 20% · 회수의문 55% · 추정손실 100%',
      multiLabel: '다중채무자 가산 (개인대출)',
      multiNone: '없음',
      multi56: '5~6개 기관 +30%',
      multi7: '7개+ +50%',
      multiHint: '제38조 제1항 제1호의3 — 5~6개 기관은 요적립률의 30%(×1.3), 7개 이상은 50%(×1.5)를 추가 적립합니다.',
      multiNoteNotGeneral: '다중채무자 가산은 일반 자산(개인대출잔액 보유 차주) 적립률에만 적용됩니다. 현재 자산 유형에는 반영하지 않았습니다.',
      multiNoteOn: '일반 자산 적립률에 가산 적용 중 — 자산 금액 100% 한도.',
      kpiTotal: '총여신',
      kpiTotalF: '등급별 잔액 합계',
      kpiNpl: '고정이하여신비율 (NPL)',
      kpiNplF: '고정이하여신 {v}',
      kpiSub: '요주의이하여신비율',
      kpiSubF: '요주의이하 {v}',
      kpiDelinq: '연체율',
      kpiDelinqF: '연체여신 {v}',
      kpiMin: '감독규정 최저충당금',
      kpiMinF: '보유 충당금 대비 {gap}',
      kpiCov: '충당금 커버리지 비율',
      kpiCovF: '보유 충당금 ÷ 고정이하여신 · 최저충당금의 {v}',
      surplus: '여유 {v}',
      shortfall: '부족 {v}',
      emptyHint: '등급별 잔액을 입력하면 결과가 계산됩니다.',
      chartTitle: '등급별 여신·충당금 구성',
      chartSub: '여신 잔액과 감독규정 최저충당금이 등급별로 어떻게 나뉘는지 보여 줍니다.',
      chartLoans: '여신 잔액',
      chartProv: '최저충당금',
      colGrade: '등급',
      colBal: '여신 잔액',
      colRate: '적립률',
      colProv: '최저충당금',
      simTitle: '시나리오 & 역산 시뮬레이터',
      simSub: '정리·매각, 목표 NPL 역산, 등급 하향 시나리오를 같은 잔액 기준으로 바로 계산합니다.',
      simCleanup: '매각·상각 효과',
      simTarget: '목표 NPL 역산',
      simDown: '신규 부실·등급 하향',
      cleanTarget: '정리 대상 등급',
      cleanProrata: '고정이하 비례',
      cleanAmt: '정리 금액',
      cleanRate: '매각가율',
      cleanHint: '매각가율 0% = 매각대금 없이 상각, 100% = 장부가 그대로 매각.',
      cleanBeforeNpl: '정리 전 NPL',
      cleanAfterNpl: '정리 후 NPL',
      cleanMin: '최저충당금',
      cleanHeld: '보유 충당금',
      cleanAfterGap: '정리 후 최저충당금 대비 {gap}',
      beforeVal: '이전 {v}',
      tblHint: '← 표는 좌우로 넘겨 보세요 →',
      cleanPnl: '매각손익',
      cleanPnlDetail: '매각대금 {p} + 충당금 환입 {r} − 장부가 {a}',
      loss: '{v} 손실',
      gain: '{v} 이익',
      cleanNote: '정리 여신에 배분된 보유충당금은 해당 등급 최저충당금 비중만큼이라고 가정했습니다. 실제 매각손익은 매각가격·회수비용·충당금 배분에 따라 달라집니다.',
      cleanCapped: '정리 금액이 대상 잔액({v})을 넘어 최대 잔액으로 계산했습니다.',
      targetNpl: '목표 고정이하여신비율 (NPL)',
      targetRate: '매각가율 (손익 추정용)',
      targetNeed: '필요 최소 정리금액',
      targetAfterTotal: '정리 후 총여신',
      targetAfterNpl: '정리 후 NPL',
      targetPnl: '예상 매각손익',
      targetAlready: '현재 NPL({v})이 이미 목표 이하입니다. 추가 정리금액은 0억원입니다.',
      targetFormula: '정리금액 = (고정이하여신 − 목표비율 × 총여신) ÷ (1 − 목표비율). 정리 금액은 고정이하여신에서 비례 정리한다고 가정했습니다.',
      targetNote: '목표 NPL이 100%에 가까울수록 분모가 작아져 필요 정리금액이 줄어듭니다. 0~99.9% 범위에서 입력하세요.',
      downN: '정상 중 하향 금액',
      downW: '요주의 중 하향 금액',
      downTo: '하향 목적 등급',
      downFixed: '고정',
      downDoubt: '회수의문',
      downAdd: '추가 충당금 부담',
      downNpl: 'NPL 상승폭',
      downAfterNpl: '하향 후 NPL',
      downAfterMin: '최저충당금',
      downAfterSub: '하향 후 요주의이하여신비율',
      downNote: '정상·요주의에서 고정·회수의문으로 일괄 하향한다고 가정한 단순 계산입니다. 실제로는 회수예상가액 초과분이 회수의문으로 분류되는 등 담보·회수예상가액에 따라 나뉩니다.',
      downCapped: '하향 금액을 해당 등급 잔액 이내로 조정했습니다.',
      pivot: 'p',
      unitWon: '원',
      foot: '※ 본 계산기는 「상호저축은행업감독규정」 제38조 제1항의 최저 적립률을 기준으로 한 참고용 도구입니다. 실제 충당금은 자산 유형·회수예상가액·기관 내부 기준에 따라 달라지며, 최종 판단은 담당자가 수행합니다.',
      navTitle: '선택형 건전성 판단 내비게이터',
      navSub: '차주 유형과 상황을 클릭하면 예상 건전성 등급·최저 충당금 적립률·근거 조항이 바로 나옵니다.',
      navStepType: '차주 유형',
      navStepSit: '상황',
      navStepStage: 'PF 단계',
      navStepFlag: '진행 상태 · 지연 · 분양률',
      navStepCollat: '담보 · 보증 (회수예상가액)',
      navCollatYes: '있음 (담보·보증으로 회수예상가액 산정)',
      navCollatNo: '없음 (무담보 · 회수예상가액 0)',
      navKicker: '예상 건전성 등급',
      navRateTitle: '최저 충당금 적립률',
      navBasisTitle: '근거 조항',
      navNotesTitle: '실무 유의사항',
      navDisc: '참고용입니다. 최종 분류와 충당금은 기관 내부 기준·검사 관행과 담당자 판단으로 확정합니다.',
      navRateMore: '이상',
      guideBasisTitle: '근거 규정',
      guideBasisLoading: '가이드 데이터를 불러오는 중…',
      guideBasisError: '가이드 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
      guideSearchTitle: '규정 검색 & 카테고리 카드',
      guideSearchSub: '키워드로 찾거나 카테고리로 좁혀서, 카드를 누르면 상세 내용이 펼쳐집니다.',
      guideSearchPh: '키워드 검색 (예: 다중채무자, 부실우려, 대손준비금)',
      guideSearchAria: '규정 가이드 키워드 검색',
      guideCatsAria: '규정 카테고리',
      guideCount: '{n}개 항목',
      guideOpenAll: '모두 펼치기',
      guideCloseAll: '모두 접기',
      guideEmptyTitle: '검색 결과가 없습니다',
      guideEmpty: '다른 키워드로 검색하거나 카테고리를 바꿔 보세요.',
      guideBodyNote: '※ 상세 본문은 한국어 원문 표기입니다.',
      basisLabel: '근거',
      subPeer: '④ 경쟁사 비교',
      subCalendar: '④ 업무 캘린더',
      subAcademy: '⑤ 실무 아카데미',
      /* ① 리스크 레이더 (Risk Radar) */
      radarSubAria: '리스크 레이더 화면 전환',
      radarViewBrief: '일간 브리핑·지표',
      radarViewPress: '보도자료·PF/업종',
      radarBriefTitle: '오늘의 건전성 리스크 브리핑',
      radarBriefSub: '자산건전성 담당자 관점에서 오늘의 감독·시장 동향을 요약했습니다.',
      radarUpdated: '업데이트',
      radarPointsTitle: '핵심 판단 포인트',
      radarIndTitle: '건전성·리스크 지표',
      radarIndSub: '각 지표의 기준일·출처와 전기 대비 방향을 함께 표시합니다.',
      radarRegTitle: '금융위·금감원 최신 보도자료·감독 동향',
      radarRegSub: 'PF·가계부채·연체율·보안/검사 등 건전성과 관련된 최근 발표를 모았습니다.',
      radarSectorTitle: '부동산 PF·경공매·취약업종 동향',
      radarSectorSub: '요약과 자산건전성에 미치는 영향을 카드로 정리했습니다.',
      radarLoading: '리스크 레이더 데이터를 불러오는 중…',
      radarError: '리스크 레이더 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
      radarRetry: '다시 시도',
      radarAsOf: '기준일',
      radarImpactLabel: '건전성 영향',
      radarImpactHigh: '높음',
      radarImpactMedium: '중간',
      radarImpactLow: '낮음',
      radarDirUp: '상승',
      radarDirDown: '하락',
      radarDirFlat: '보합',
      radarOpen: '원문 보기',
      radarJaNote: '※ 상세 본문은 한국어 원문 표기입니다.',
      /* ③ 경쟁사 비교 */
      peerSubAria: '경쟁사 비교 화면 전환',
      peerMetricAria: '비교 지표 선택',
      peerPeriodAria: '비교 시점 선택',
      peerViewRank: '지표별 랭킹·평균',
      peerViewTrend: '분기별 개선·악화',
      peerTitle: '14개사 경쟁사 비교 (Peer Monitor)',
      peerSub: '2026.09.30 통일경영공시 14개사. 지표 칩을 누르면 순위와 평균 비교가 바로 바뀝니다.',
      peerRankSub: '지표별 랭킹과 14개사 단순평균을 비교합니다.',
      peerAvg: '14개사 평균',
      peerMedian: '중앙값',
      peerBest: '가장 양호',
      peerWorst: '가장 취약',
      peerMin: '최소',
      peerMax: '최대',
      peerHigherBetter: '높을수록 양호',
      peerLowerBetter: '낮을수록 양호',
      peerVsAvg: '평균 대비',
      peerSummary: '14개사 평균 {m} {avg} · 가장 양호 {best}({bv}) · 가장 취약 {worst}({wv}) · 평균보다 양호한 은행 {n}곳',
      peerSummaryAmt: '14개사 평균 {m} {avg} · 최소 {best}({bv}) · 최대 {worst}({wv}) · 평균보다 적은 은행 {n}곳',
      peerNoData: '공시 데이터를 불러오지 못했습니다. 페이지를 새로고침해 주세요.',
      peerNote: '14개사 공시 수치(2026.09.30)를 단순 비교한 참고값입니다. 고정이하여신 추정액 = 총여신 × 고정이하여신비율, 대손 흡수 여력 = 자기자본 ÷ 고정이하여신 추정액으로 공시에 직접 없는 충당금 관련 여력을 대용했습니다. 막대 세로선은 14개사 평균 위치입니다.',
      peerTrendTitle: '분기별 개선·악화 추이',
      peerTrendSub: '선택한 지표가 전분기·전년동기 대비 얼마나 좋아졌거나 나빠졌는지 봅니다.',
      peerQoq: '전분기 대비',
      peerYoy: '전년동기 대비',
      peerImproved: '개선 상위',
      peerWorsened: '악화 주의',
      peerImprovedCount: '{n}곳 개선',
      peerWorsenedCount: '{n}곳 악화',
      peerFlatCount: '{n}곳 변동 없음',
      peerTrendSummary: '{period} {m}: {imp}곳 개선 · {wor}곳 악화 · {flat}곳 변동 없음. 가장 크게 개선 {best}({bd}), 가장 크게 악화 {worst}({wd}).',
      peerTrendNoChange: '이 구간에서 변동이 없습니다.',
      peerTrendNote: '자동 요약은 14개사 공시 시계열의 단순 차이(%p 또는 배·억원)입니다. 비율 지표는 분모(총여신) 변동의 영향을 받으며, 2026.09 연체율은 공시 기반 보도값입니다.',
      metricDelinq: '연체율',
      metricNpl: '고정이하여신비율',
      metricBis: 'BIS비율',
      metricNplAmt: '고정이하여신 추정액',
      metricAbsorb: '대손 흡수 여력',
      metricLiq: '유동성비율',
      /* ④ 업무 캘린더 */
      calSubAria: '업무 캘린더 화면 전환',
      calViewCheck: '업무 체크리스트',
      calViewSched: '주요 금융·공시 일정',
      checkTitle: '건전성 업무 체크리스트',
      checkSub: '일별·월말·분기말·연간 점검 항목을 하나씩 보여 줍니다. 체크 상태는 이 기기(localStorage)에만 저장됩니다.',
      checkOverall: '전체 진행률',
      checkDone: '{d}/{t} 완료',
      checkGroupDone: '{d}/{t}',
      checkReset: '초기화',
      checkLoading: '캘린더 데이터를 불러오는 중…',
      checkError: '캘린더 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
      checkJaNote: '※ 項目本文は韓国語原文表記です。',
      checkGroupAria: '체크리스트 구분',
      schedTitle: '주요 금융·공시 일정',
      schedSub: '오늘부터 다가오는 일정을 D-day와 함께 보여 줍니다. ‘예정’ 표시는 통상 일정·계획으로 확정된 날짜가 아닙니다.',
      schedKindAria: '일정 구분',
      schedToday: '오늘',
      schedDday: 'D-{n}',
      schedDplus: 'D+{n}',
      schedTentative: '예정',
      schedUpcoming: '다가오는 일정',
      schedPastShow: '지난 일정 보기 ({n})',
      schedPastHide: '지난 일정 숨기기',
      schedEmpty: '이 구분의 일정이 없습니다.',
      schedSource: '출처',
      schedNote: '기준일 2027-01-01. ‘예정’ 표시는 통상 일정·발표 계획으로 확정된 날짜가 아닙니다. 공시 일정은 저축은행중앙회 공지, 금통위·FOMC 일정은 한국은행·연준 공표를 확인하세요.',
      /* ⑤ 실무 아카데미 */
      acadSubAria: '실무 아카데미 화면 전환',
      acadViewTerms: '용어 사전',
      acadViewCases: '실무 사례·검사 대비',
      acadViewQuiz: '판단 퀴즈',
      acadJaNote: '※ 詳細本文は韓国語原文表記です。',
      acadLoading: '아카데미 데이터를 불러오는 중…',
      acadError: '아카데미 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
      termTitle: '자산건전성·리스크 용어 사전',
      termSub: '용어를 검색하거나 카테고리로 좁혀 볼 수 있습니다.',
      termPh: '용어 검색 (예: 회수예상가액, 다중채무자, ECL)',
      termAria: '용어 검색',
      termCatsAria: '용어 카테고리',
      termCount: '{n}개 용어',
      termEmptyTitle: '검색 결과가 없습니다',
      termEmpty: '다른 키워드로 검색하거나 카테고리를 바꿔 보세요.',
      termBasis: '근거',
      caseViewAria: '실무 사례·검사 대비 구분',
      caseViewCases: '실무 사례',
      caseViewInspect: '검사·감사 대응',
      caseTitle: '실무 사례',
      caseSub: '사례 카드를 누르면 상황·판단·근거 조항이 펼쳐집니다.',
      caseCatAria: '사례 카테고리',
      caseCount: '{n}개 사례',
      caseSituation: '상황',
      caseJudgment: '판단·계산',
      caseBasis: '근거 조항',
      inspectTitle: '금감원 검사·감사 대응 체크리스트',
      inspectSub: '사전 준비부터 현장 대응·사후 관리까지 아코디언으로 확인합니다. 체크 상태는 이 기기(localStorage)에만 저장됩니다.',
      inspectDone: '{d}/{t} 완료',
      inspectReset: '초기화',
      quizTitle: '가상 사례 건전성 판단 퀴즈',
      quizSub: '한 문제씩 풀고 즉시 정답·해설·근거 조항을 확인합니다.',
      quizProgress: '문제 {i} / {n}',
      quizScore: '정답 {s}',
      quizBest: '최고 {s}/{n}',
      quizResultTitle: '퀴즈 결과',
      quizResultScore: '{s} / {n}점',
      quizResultMsg1: '실무 판단 기준을 충분히 이해하고 있습니다.',
      quizResultMsg2: '핵심 기준은 잡았습니다. 틀린 문제의 근거 조항을 다시 확인하세요.',
      quizResultMsg3: '기본 기준부터 다시 정리해 보세요. 용어 사전과 규정 가이드를 참고하세요.',
      quizNext: '다음 문제',
      quizSeeResult: '결과 보기',
      quizRetry: '다시 풀기',
      quizCorrect: '정답입니다',
      quizWrong: '오답입니다',
      quizAnswer: '정답',
      quizExplanation: '해설',
      quizReview: '틀린 문제 복습',
      quizPlays: '푼 횟수 {n}회',
      quizWrongListNone: '틀린 문제가 없습니다!',
      quizStored: '퀴즈 점수는 이 브라우저(localStorage)에만 저장됩니다.',
      loading: '건전성 탭을 불러오는 중…',
      loadFail: '건전성 모듈을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
    },
    ja: {
      title: '健全性',
      badge: 'Risk Desk',
      ver: '監督規程 2026-10-02 施行',
      lead: '資産健全性5段階分類と貸倒引当金積立率を計算し、延滞・再生・不動産PFの状況別判断基準をすぐに確認できます。',
      zeroB: 'Zero-Data',
      zeroT: 'すべての計算とシミュレーションはこの端末（ブラウザ）内でのみ処理されます。入力した数値はサーバーへ送信・保存しません。',
      regimeAria: '基準体系の選択',
      regimeFss: '🏛️ 監督規程 (FSS)',
      regimeIfrs: '📘 K-IFRS 第9号・第7号',
      ifrsVer: 'K-IFRS 第1109号・第1107号',
      ifrsLead: 'Stage分類・SICR判断から12か月／全期間ECL、引当金変動ブリッジ、個別評価DCF、将来予測情報(FLI)、経営陣による追加調整(Overlay)、決算・監査チェックリスト、開示比較まで — IFRS 第9号・第7号の実務ツールを一画面で扱います。',
      ifrsZeroT: 'すべての計算は端末内でのみ処理されます。ファイルアップロード・顧客情報・実際の与信／内部モデルパラメータの収集は行わず、公開情報と仮想データのみを使用します。実際の会計処理は確定しておらず、機関内部の政策に基づく判断が必要です。',
      ifrsLoading: 'K-IFRS 第9号・第7号モジュールを読み込み中…',
      ifrsLoadError: 'K-IFRS 第9号・第7号モジュールを読み込めませんでした。しばらくしてから再度お試しください。',
      ifrsRetry: '再読み込み',
      subAria: '健全性画面の切り替え',
      subRadar: '① リスクレーダー',
      subCalc: '② 実務計算機',
      subGuide: '③ 規程・判断ガイド',
      segPrevAria: '前のセグメントへスクロール',
      segNextAria: '次のセグメントへスクロール',
      calcSubAria: '実務計算機の画面切り替え',
      calcSub1: '1. 段階別残高・KPI',
      calcSub2: '2. シナリオ・逆算',
      sumPrefix: '現在基準',
      sumMin: '最低引当金',
      sumUnit: '億',
      guideSubAria: '規程・判断ガイドの画面切り替え',
      guideSubA: 'A. 選択式 判断ナビゲーター',
      guideSubB: 'B. 監督規程・ガイド検索',
      inTitle: '段階別残高と条件',
      inSub: '億ウォン単位で入力してください。数字を変えると、下の結果とシミュレーターがすぐ再計算されます。',
      presets: 'プリセット',
      presetStandard: '標準サンプル',
      presetPF: 'PF集中型',
      presetReset: '初期化',
      overdue: '延滞与信',
      provision: '現在保有の引当金',
      unit: '億ウォン',
      assetLabel: '資産タイプ',
      assetGeneral: '一般資産',
      assetCorp: '企業与信',
      assetPF: '不動産PF',
      pfAgedLabel: 'PF正常積立率',
      pfFresh: '2%（初回取扱1年未満）',
      pfAged: '3%（初回取扱1年経過）',
      ratePreview: '段階別の最低積立率（正常 → 推定損失）',
      assetNotePF: '不動産PF：正常 2%（初回取扱1年経過3%）・要注意 10%・固定 30%・回収疑義 75%・推定損失 100%',
      assetNoteCorp: '企業に対する債権：正常 0.85%・要注意 7%・固定 20%・回収疑義 50%・推定損失 100%',
      assetNoteGeneral: '一般資産：正常 1%・要注意 10%・固定 20%・回収疑義 55%・推定損失 100%',
      multiLabel: '多重債務者加算（個人貸出）',
      multiNone: 'なし',
      multi56: '5〜6機関 +30%',
      multi7: '7機関+ +50%',
      multiHint: '第38条 第1項 第1号の3 — 5〜6機関は所要積立率の30%（×1.3）、7機関以上は50%（×1.5）を追加積立します。',
      multiNoteNotGeneral: '多重債務者加算は一般資産（個人貸出残高保有の債務者）の積立率にのみ適用されます。現在の資産タイプには反映していません。',
      multiNoteOn: '一般資産の積立率に加算適用中 — 資産金額の100%が上限。',
      kpiTotal: '総与信',
      kpiTotalF: '段階別残高の合計',
      kpiNpl: '固定以下与信比率（NPL）',
      kpiNplF: '固定以下与信 {v}',
      kpiSub: '要注意以下与信比率',
      kpiSubF: '要注意以下 {v}',
      kpiDelinq: '延滞率',
      kpiDelinqF: '延滞与信 {v}',
      kpiMin: '監督規程の最低引当金',
      kpiMinF: '保有引当金との差 {gap}',
      kpiCov: '引当金カバレッジ比率',
      kpiCovF: '保有引当金 ÷ 固定以下与信 · 最低引当金の{v}',
      surplus: '余裕 {v}',
      shortfall: '不足 {v}',
      emptyHint: '段階別残高を入力すると結果が計算されます。',
      chartTitle: '段階別の与信・引当金構成',
      chartSub: '与信残高と監督規程の最低引当金が段階別にどう分かれるかを示します。',
      chartLoans: '与信残高',
      chartProv: '最低引当金',
      colGrade: '段階',
      colBal: '与信残高',
      colRate: '積立率',
      colProv: '最低引当金',
      simTitle: 'シナリオ & 逆算シミュレーター',
      simSub: '整理・売却、目標NPLの逆算、格下げシナリオを同じ残高基準ですぐ計算します。',
      simCleanup: '売却・償却の効果',
      simTarget: '目標NPLの逆算',
      simDown: '新規不良・格下げ',
      cleanTarget: '整理対象の段階',
      cleanProrata: '固定以下に比例',
      cleanAmt: '整理金額',
      cleanRate: '売却率',
      cleanHint: '売却率 0% = 売却代金なしで償却、100% = 帳簿価額どおりに売却。',
      cleanBeforeNpl: '整理前NPL',
      cleanAfterNpl: '整理後NPL',
      cleanMin: '最低引当金',
      cleanHeld: '保有引当金',
      cleanAfterGap: '整理後の最低引当金との差 {gap}',
      beforeVal: '以前 {v}',
      tblHint: '← 表は左右にスクロールできます →',
      cleanPnl: '売却損益',
      cleanPnlDetail: '売却代金 {p} + 引当金戻入 {r} − 帳簿価額 {a}',
      loss: '{v} 損失',
      gain: '{v} 利益',
      cleanNote: '整理与信に配分された保有引当金は、当該段階の最低引当金の割合分と仮定しました。実際の売却損益は売却価格・回収費用・引当金配分によって変わります。',
      cleanCapped: '整理金額が対象残高（{v}）を超えたため、最大残高で計算しました。',
      targetNpl: '目標固定以下与信比率（NPL）',
      targetRate: '売却率（損益の推定用）',
      targetNeed: '必要な最低整理金額',
      targetAfterTotal: '整理後の総与信',
      targetAfterNpl: '整理後NPL',
      targetPnl: '予想売却損益',
      targetAlready: '現在のNPL（{v}）はすでに目標以下です。追加の整理金額は0億ウォンです。',
      targetFormula: '整理金額 = (固定以下与信 − 目標比率 × 総与信) ÷ (1 − 目標比率)。整理金額は固定以下与信から比例的に整理すると仮定しました。',
      targetNote: '目標NPLが100%に近いほど分母が小さくなり必要整理金額が減ります。0〜99.9%の範囲で入力してください。',
      downN: '正常のうち格下げ金額',
      downW: '要注意のうち格下げ金額',
      downTo: '格下げ先の段階',
      downFixed: '固定',
      downDoubt: '回収疑義',
      downAdd: '追加引当金負担',
      downNpl: 'NPL上昇幅',
      downAfterNpl: '格下げ後NPL',
      downAfterMin: '最低引当金',
      downAfterSub: '格下げ後の要注意以下与信比率',
      downNote: '正常・要注意から固定・回収疑義へ一括で格下げすると仮定した単純計算です。実際には回収見込額超過分が回収疑義に分かれるなど、担保・回収見込額によって異なります。',
      downCapped: '格下げ金額を当該段階の残高以内に調整しました。',
      foot: '※ 本計算機は「相互貯蓄銀行業監督規程」第38条 第1項の最低積立率に基づく参考用ツールです。実際の引当金は資産タイプ・回収見込額・機関内部基準によって異なり、最終判断は担当者が行います。',
      navTitle: '選択式 健全性判断ナビゲーター',
      navSub: '債務者タイプと状況を押すと、予想健全性段階・最低引当金積立率・根拠条文がすぐに表示されます。',
      navStepType: '債務者タイプ',
      navStepSit: '状況',
      navStepStage: 'PF段階',
      navStepFlag: '進行状況・遅延・分譲率',
      navStepCollat: '担保・保証（回収見込額）',
      navCollatYes: 'あり（担保・保証で回収見込額を算定）',
      navCollatNo: 'なし（無担保・回収見込額0）',
      navKicker: '予想健全性段階',
      navRateTitle: '最低引当金積立率',
      navBasisTitle: '根拠条文',
      navNotesTitle: '実務上の留意点',
      navDisc: '参考用です。最終分類と引当金は機関内部基準・検査慣行および担当者の判断で確定します。',
      navRateMore: '以上',
      guideBasisTitle: '根拠規程',
      guideBasisLoading: 'ガイドデータを読み込み中…',
      guideBasisError: 'ガイドデータを読み込めませんでした。しばらくしてから再度お試しください。',
      guideSearchTitle: '規程検索 & カテゴリカード',
      guideSearchSub: 'キーワードで探すかカテゴリで絞り込み、カードを押すと詳細が開きます。',
      guideSearchPh: 'キーワード検索（例：多重債務者、不良懸念、貸倒準備金）',
      guideSearchAria: '規程ガイドのキーワード検索',
      guideCatsAria: '規程カテゴリ',
      guideCount: '{n}件',
      guideOpenAll: 'すべて開く',
      guideCloseAll: 'すべて閉じる',
      guideEmptyTitle: '検索結果がありません',
      guideEmpty: '別のキーワードで検索するか、カテゴリを変えてみてください。',
      guideBodyNote: '※ 詳細本文は韓国語原文表記です。',
      basisLabel: '根拠',
      subPeer: '④ 競合比較',
      subCalendar: '④ 業務カレンダー',
      subAcademy: '⑤ 実務アカデミー',
      /* ① リスクレーダー (Risk Radar) */
      radarSubAria: 'リスクレーダー画面の切り替え',
      radarViewBrief: '日次ブリーフィング・指標',
      radarViewPress: '報道資料・PF/業種',
      radarBriefTitle: '本日の健全性リスクブリーフィング',
      radarBriefSub: '資産健全性担当者の視点から、本日の監督・市場動向を要約しました。',
      radarUpdated: '更新',
      radarPointsTitle: '重要な判断ポイント',
      radarIndTitle: '健全性・リスク指標',
      radarIndSub: '各指標の基準日・出所と前期比の方向を併記しています。',
      radarRegTitle: '金融委・金監院の最新報道資料・監督動向',
      radarRegSub: 'PF・家計債務・延滞率・セキュリティ/検査など健全性に関連する最近の発表を集めました。',
      radarSectorTitle: '不動産PF・競売公売・脆弱業種の動向',
      radarSectorSub: '要約と資産健全性への影響をカードで整理しました。',
      radarLoading: 'リスクレーダーデータを読み込み中…',
      radarError: 'リスクレーダーデータを読み込めませんでした。しばらくしてから再度お試しください。',
      radarRetry: '再試行',
      radarAsOf: '基準日',
      radarImpactLabel: '健全性への影響',
      radarImpactHigh: '高い',
      radarImpactMedium: '中程度',
      radarImpactLow: '低い',
      radarDirUp: '上昇',
      radarDirDown: '低下',
      radarDirFlat: '横ばい',
      radarOpen: '原文を見る',
      radarJaNote: '※ 詳細本文は韓国語原文表記です。',
      peerSubAria: '競合比較画面の切り替え',
      peerMetricAria: '比較指標の選択',
      peerPeriodAria: '比較時点の選択',
      peerViewRank: '指標別ランキング・平均',
      peerViewTrend: '四半期別 改善・悪化',
      peerTitle: '14社 競合比較（Peer Monitor）',
      peerSub: '2026.09.30 統一経営開示 14社。指標チップを押すと順位と平均比較がすぐ切り替わります。',
      peerRankSub: '指標別のランキングと14社単純平均を比較します。',
      peerAvg: '14社平均',
      peerMedian: '中央値',
      peerBest: '最も良好',
      peerWorst: '最も脆弱',
      peerMin: '最小',
      peerMax: '最大',
      peerHigherBetter: '高いほど良好',
      peerLowerBetter: '低いほど良好',
      peerVsAvg: '平均比',
      peerSummary: '14社平均 {m} {avg} · 最も良好 {best}（{bv}）· 最も脆弱 {worst}（{wv}）· 平均より良好な銀行 {n}社',
      peerSummaryAmt: '14社平均 {m} {avg} · 最小 {best}（{bv}）· 最大 {worst}（{wv}）· 平均より少ない銀行 {n}社',
      peerNoData: '開示データを読み込めませんでした。ページを再読み込みしてください。',
      peerNote: '14社の開示数値（2026.09.30）を単純比較した参考値です。固定以下与信推定額 = 総与信 × 固定以下与信比率、貸倒吸収余力 = 自己資本 ÷ 固定以下与信推定額で、開示に直接ない引当金関連の余力を代替しました。棒の縦線は14社平均の位置です。',
      peerTrendTitle: '四半期別 改善・悪化の推移',
      peerTrendSub: '選択した指標が前四半期・前年同期比でどれだけ良化・悪化したかを見ます。',
      peerQoq: '前四半期比',
      peerYoy: '前年同期比',
      peerImproved: '改善上位',
      peerWorsened: '悪化注意',
      peerImprovedCount: '{n}社 改善',
      peerWorsenedCount: '{n}社 悪化',
      peerFlatCount: '{n}社 変動なし',
      peerTrendSummary: '{period} {m}：{imp}社 改善・{wor}社 悪化・{flat}社 変動なし。最も改善 {best}（{bd}）、最も悪化 {worst}（{wd}）。',
      peerTrendNoChange: 'この区間の変動はありません。',
      peerTrendNote: '自動要約は14社の開示時系列の単純差（%p・倍・億ウォン）です。比率指標は分母（総与信）の変動の影響を受け、2026.09の延滞率は開示に基づく報道値です。',
      metricDelinq: '延滞率',
      metricNpl: '固定以下与信比率',
      metricBis: 'BIS比率',
      metricNplAmt: '固定以下与信 推定額',
      metricAbsorb: '貸倒吸収余力',
      metricLiq: '流動性比率',
      calSubAria: '業務カレンダー画面の切り替え',
      calViewCheck: '業務チェックリスト',
      calViewSched: '主要金融・開示日程',
      checkTitle: '健全性 業務チェックリスト',
      checkSub: '日次・月末・四半期末・年間の点検項目を1つずつ表示します。チェック状態はこの端末（localStorage）にのみ保存されます。',
      checkOverall: '全体の進捗率',
      checkDone: '{d}/{t} 完了',
      checkGroupDone: '{d}/{t}',
      checkReset: '初期化',
      checkLoading: 'カレンダーデータを読み込み中…',
      checkError: 'カレンダーデータを読み込めませんでした。しばらくしてから再度お試しください。',
      checkJaNote: '※ 項目本文は韓国語原文表記です。',
      checkGroupAria: 'チェックリスト区分',
      schedTitle: '主要金融・開示日程',
      schedSub: '今日から近い日程をD-dayとともに表示します。「予定」表示は通常の日程・計画で確定日ではありません。',
      schedKindAria: '日程区分',
      schedToday: '本日',
      schedDday: 'D-{n}',
      schedDplus: 'D+{n}',
      schedTentative: '予定',
      schedUpcoming: '今後の日程',
      schedPastShow: '過去の日程を見る（{n}）',
      schedPastHide: '過去の日程を隠す',
      schedEmpty: 'この区分の日程はありません。',
      schedSource: '出典',
      schedNote: '基準日 2027-01-01。「予定」表示は通常の日程・発表計画で確定日ではありません。開示日程は貯蓄銀行中央会のお知らせ、金融通貨委・FOMC日程は韓国銀行・連邦準備制度の公表を確認してください。',
      acadSubAria: '実務アカデミー画面の切り替え',
      acadViewTerms: '用語辞典',
      acadViewCases: '実務事例・検査対策',
      acadViewQuiz: '判断クイズ',
      acadJaNote: '※ 詳細本文は韓国語原文表記です。',
      acadLoading: 'アカデミーデータを読み込み中…',
      acadError: 'アカデミーデータを読み込めませんでした。しばらくしてから再度お試しください。',
      termTitle: '資産健全性・リスク用語辞典',
      termSub: '用語を検索するかカテゴリで絞り込めます。',
      termPh: '用語検索（例：回収見込額、多重債務者、ECL）',
      termAria: '用語検索',
      termCatsAria: '用語カテゴリ',
      termCount: '{n}件の用語',
      termEmptyTitle: '検索結果がありません',
      termEmpty: '別のキーワードで検索するか、カテゴリを変えてみてください。',
      termBasis: '根拠',
      caseViewAria: '実務事例・検査対策の区分',
      caseViewCases: '実務事例',
      caseViewInspect: '検査・監査対応',
      caseTitle: '実務事例',
      caseSub: '事例カードを押すと状況・判断・根拠条文が開きます。',
      caseCatAria: '事例カテゴリ',
      caseCount: '{n}件の事例',
      caseSituation: '状況',
      caseJudgment: '判断・計算',
      caseBasis: '根拠条文',
      inspectTitle: '金融監督院 検査・監査対応チェックリスト',
      inspectSub: '事前準備から現場対応・事後管理までアコーディオンで確認します。チェック状態はこの端末（localStorage）にのみ保存されます。',
      inspectDone: '{d}/{t} 完了',
      inspectReset: '初期化',
      quizTitle: '仮想事例 健全性判断クイズ',
      quizSub: '1問ずつ解いて、正解・解説・根拠条文をすぐに確認します。',
      quizProgress: '問題 {i} / {n}',
      quizScore: '正解 {s}',
      quizBest: '最高 {s}/{n}',
      quizResultTitle: 'クイズ結果',
      quizResultScore: '{s} / {n}点',
      quizResultMsg1: '実務判断の基準を十分に理解しています。',
      quizResultMsg2: '核心基準は押さえました。間違えた問題の根拠条文を再確認してください。',
      quizResultMsg3: '基本基準から整理しましょう。用語辞典と規程ガイドを参考にしてください。',
      quizNext: '次の問題',
      quizSeeResult: '結果を見る',
      quizRetry: 'もう一度解く',
      quizCorrect: '正解です',
      quizWrong: '不正解です',
      quizAnswer: '正解',
      quizExplanation: '解説',
      quizReview: '間違えた問題の復習',
      quizPlays: '解答回数 {n}回',
      quizWrongListNone: '間違えた問題はありません！',
      quizStored: 'クイズ点数はこのブラウザ（localStorage）にのみ保存されます。',
      loading: '健全性タブを読み込み中…',
      loadFail: '健全性モジュールを読み込めませんでした。しばらくしてから再度お試しください。'
    }
  };

  /* =========================================================
     4. 도우미
     ========================================================= */
  function T() { return S[state.lang === 'ja' ? 'ja' : 'ko']; }
  function isJa() {
    try {
      if (window.SB_I18N && typeof window.SB_I18N.current === 'function') return window.SB_I18N.current() === 'ja';
      return localStorage.getItem('sb-lang') === 'ja';
    } catch (e) { return false; }
  }
  function gName(g) { return state.lang === 'ja' ? g.ja : g.ko; }
  function pick(o) { return o ? (state.lang === 'ja' ? o.ja : o.ko) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function tp(s, vars) {
    return String(s).replace(/\{(\w+)\}/g, function (_, k) { return vars && vars[k] !== undefined ? vars[k] : ''; });
  }
  function num(v) {
    if (typeof v === 'number') return isFinite(v) && v > 0 ? v : 0;
    var n = parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
    return isFinite(n) && n > 0 ? n : 0;
  }
  function round(n, d) {
    var p = Math.pow(10, d == null ? 1 : d);
    return Math.round((n + (n >= 0 ? 1 : -1) * 1e-12) * p) / p;
  }
  function fmt(n, d) {
    if (!isFinite(n)) return '–';
    var dd = d == null ? 1 : d;
    try { return n.toLocaleString('ko-KR', { minimumFractionDigits: dd, maximumFractionDigits: dd }); }
    catch (e) { return n.toFixed(dd); }
  }
  function fmtAmt(n) {
    var r = round(n == null ? 0 : n, 1);
    var isInt = Math.abs(r - Math.round(r)) < 0.05;
    return fmt(r, isInt ? 0 : 1);
  }
  function pctStr(ratio) { return fmt((ratio || 0) * 100, 1) + '%'; }
  function rateStr(r) {
    var v = round(r, 2);
    if (Math.abs(v - Math.round(v)) < 0.005) return Math.round(v) + '%';
    return String(v).replace(/0$/, '') + '%';
  }
  function wonAmt(n) { return fmtAmt(n) + T().unit; }
  function signDelta(pp) {
    var v = round(pp, 1);
    if (v > 0) return '+' + fmt(v, 1) + '%p';
    if (v < 0) return '−' + fmt(Math.abs(v), 1) + '%p';
    return '0.0%p';
  }

  /* =========================================================
     5. 계산 로직 — 체계(Regime) 플러그인 레지스트리
     ---------------------------------------------------------
     · 체계는 { standard, label, rates(state), computeBase(state),
       cleanup(state, base), target(state, base), downgrade(state, base) } 를 구현해
       registerRegime(id, def) 로 꽂습니다.
     · 현재는 감독규정 체계 'fss'만 등록되어 있습니다. K-IFRS 제1109호 체계는
       registerRegime('ifrs9', { standard: 'ifrs9', ... }) 로 추가하면
       입력·시나리오·요약 배지가 같은 인터페이스로 그대로 동작합니다.
     · computeBase 반환 모양(계약):
       { b:[5], rates:[5], prov:[5], total, npe, sub, overdue, held, minProv,
         npl, subRatio, delinqRatio, coverage, holdVsMin, gap }
     ========================================================= */
  var CALC_REGIMES = {};
  function registerRegime(id, def) {
    if (!id || !def) return false;
    def.id = id;
    CALC_REGIMES[id] = def;
    return true;
  }
  function currentRegime() {
    return CALC_REGIMES[state.regime] || CALC_REGIMES.fss;
  }

  /* --- 감독규정 체계 (fss): 제38조 제1항 최저 적립률 --- */
  function fssBaseRates(s) {
    if (s.assetType === 'corporate') return RATE_TABLE.corporate.slice();
    if (s.assetType === 'pf') return (s.pfAged ? RATE_TABLE.pfAged : RATE_TABLE.pfFresh).slice();
    return RATE_TABLE.general.slice();
  }
  function fssRates(s) {
    var r = fssBaseRates(s);
    if (s.assetType === 'general' && s.multi !== 'none') {
      var k = s.multi === 'm7' ? 1.5 : 1.3;
      r = r.map(function (x) { return Math.min(100, x * k); });
    }
    return r;
  }
  function fssComputeBase(s) {
    var b = GRADES.map(function (g) { return num(s.bal[g.key]); });
    var total = b.reduce(function (sum, x) { return sum + x; }, 0);
    var npe = b[2] + b[3] + b[4];
    var sub = b[1] + npe;
    var ov = num(s.overdue);
    var held = num(s.provision);
    var rates = fssRates(s);
    var prov = b.map(function (x, i) { return x * rates[i] / 100; });
    var minProv = prov.reduce(function (sum, x) { return sum + x; }, 0);
    return {
      b: b, rates: rates, prov: prov, total: total, npe: npe, sub: sub,
      overdue: ov, held: held, minProv: minProv,
      npl: total > 0 ? npe / total : 0,
      subRatio: total > 0 ? sub / total : 0,
      delinqRatio: total > 0 ? ov / total : 0,
      coverage: npe > 0 ? held / npe : 0,
      holdVsMin: minProv > 0 ? held / minProv : 0,
      gap: held - minProv
    };
  }

  /* 매각·상각 효과: 정리 대상 등급에서 amount 만큼 정리 */
  function fssCleanup(s, base) {
    if (base.total <= 0) return null;
    var req = num(s.cleanup.amount);
    if (req <= 0) return null;
    var g = s.cleanup.grade;
    var alloc = [0, 0, 0, 0, 0];
    var capped = false;
    var amt = Math.min(req, base.npe);
    if (amt < req) capped = true;
    if (g === 'prorata') {
      if (base.npe > 0) {
        alloc[2] = amt * base.b[2] / base.npe;
        alloc[3] = amt * base.b[3] / base.npe;
        alloc[4] = amt * base.b[4] / base.npe;
      }
    } else {
      var idx = g === 'fixed' ? 2 : g === 'doubtful' ? 3 : 4;
      var a = Math.min(amt, base.b[idx]);
      if (a < amt) { amt = a; capped = true; }
      alloc[idx] = a;
    }
    if (amt <= 0) return null;
    var removedMin = 0;
    for (var i = 2; i < 5; i++) removedMin += alloc[i] * base.rates[i] / 100;
    var released = Math.min(base.held, removedMin);
    var saleRate = Math.min(100, Math.max(0, num(s.cleanup.saleRate)));
    var proceeds = amt * saleRate / 100;
    var pnl = proceeds + released - amt;
    var total2 = base.total - amt;
    var npe2 = base.npe - amt;
    return {
      amt: amt, alloc: alloc, removedMin: removedMin, released: released, proceeds: proceeds, pnl: pnl,
      capped: capped, cappedTo: g === 'prorata' ? base.npe : base.b[g === 'fixed' ? 2 : g === 'doubtful' ? 3 : 4],
      after: {
        total: total2, npe: npe2,
        npl: total2 > 0 ? npe2 / total2 : 0,
        minProv: base.minProv - removedMin,
        held: base.held - released
      }
    };
  }

  /* 목표 NPL 역산 */
  function fssTarget(s, base) {
    if (base.total <= 0) return null;
    var cur = base.npl * 100;
    var t = num(s.target.npl);
    if (t > 99.9) t = 99.9;
    if (t <= 0) t = 0;
    if (t >= cur) return { already: true, current: cur, need: 0 };
    var ratio = t / 100;
    var need = (base.npe - ratio * base.total) / (1 - ratio);
    need = Math.max(0, need);
    // 비례 정리 가정으로 매각손익 추정
    var removedMin = 0;
    if (base.npe > 0) {
      for (var i = 2; i < 5; i++) removedMin += need * (base.b[i] / base.npe) * base.rates[i] / 100;
    }
    var released = Math.min(base.held, removedMin);
    var saleRate = Math.min(100, Math.max(0, num(s.target.saleRate)));
    var proceeds = need * saleRate / 100;
    return {
      already: false, current: cur, target: t, need: need,
      afterTotal: base.total - need,
      afterNpl: base.total - need > 0 ? (base.npe - need) / (base.total - need) : 0,
      released: released, proceeds: proceeds, pnl: proceeds + released - need
    };
  }

  /* 신규 부실·등급 하향 */
  function fssDowngrade(s, base) {
    if (base.total <= 0) return null;
    var d = s.downgrade;
    var nAmt = Math.min(num(d.nAmt), base.b[0]);
    var wAmt = Math.min(num(d.wAmt), base.b[1]);
    var nCapped = num(d.nAmt) > base.b[0];
    var wCapped = num(d.wAmt) > base.b[1];
    var toN = d.nTo === 'doubtful' ? 3 : 2;
    var toW = d.wTo === 'doubtful' ? 3 : 2;
    var addProv = nAmt * (base.rates[toN] - base.rates[0]) / 100 + wAmt * (base.rates[toW] - base.rates[1]) / 100;
    var addNpe = nAmt + wAmt;
    var subBefore = base.subRatio;
    var newNpe = base.npe + addNpe;
    var newSub = base.sub + addNpe;
    return {
      nAmt: nAmt, wAmt: wAmt, toN: toN, toW: toW, addProv: addProv,
      nCapped: nCapped, wCapped: wCapped,
      newNpl: newNpe / base.total,
      nplDelta: (newNpe / base.total - base.npe / base.total) * 100,
      newMin: base.minProv + addProv,
      subBefore: subBefore,
      subAfter: newSub / base.total
    };
  }

  registerRegime('fss', {
    standard: 'fss',
    label: { ko: '감독규정 최저 적립률', ja: '監督規程 最低積立率' },
    rates: fssRates,
    computeBase: fssComputeBase,
    cleanup: fssCleanup,
    target: fssTarget,
    downgrade: fssDowngrade
  });

  /* 현재 체계로 위임하는 공통 래퍼 — 화면 코드는 regime을 직접 알지 못합니다. */
  function effRates() { return currentRegime().rates(state); }
  function computeBase() { return currentRegime().computeBase(state); }
  function calcCleanup(base) { return currentRegime().cleanup(state, base); }
  function calcTarget(base) { return currentRegime().target(state, base); }
  function calcDowngrade(base) { return currentRegime().downgrade(state, base); }

  /* =========================================================
     6. 내비게이터 데이터 (근거·유의 문구 사전)
     ========================================================= */
  var BASIS = {
    b7_normal: { ko: '<별표 7> Ⅰ.2.가. 정상 — 1개월 미만 연체여신을 보유하나 채무상환능력이 양호한 거래처', ja: '<別表 7> Ⅰ.2.가. 正常 — 1か月未満の延滞与信を保有するが債務返済能力が良好な取引先' },
    b7_under1m: { ko: '<별표 7> Ⅰ.2.가.(1) — 1개월 미만 연체여신은 정상', ja: '<別表 7> Ⅰ.2.가.(1) — 1か月未満の延滞与信は正常' },
    b7_watch1to3: { ko: '<별표 7> Ⅰ.2.나. 예시 ① — 1개월 이상 3개월 미만 연체(회수 확실) → 요주의', ja: '<別表 7> Ⅰ.2.나. 例① — 1か月以上3か月未満の延滞（回収確実）→ 要注意' },
    b7_weak: { ko: '<별표 7> Ⅰ.2.나. 예시 ⑩ — 부실징후가 있는 거래처 → 요주의', ja: '<別表 7> Ⅰ.2.나. 例⑩ — 不良兆候のある取引先 → 要注意' },
    b7_fixed_delinq: { ko: '<별표 7> Ⅰ.2.다. 예시 ① — 3개월 이상 연체여신 중 회수예상가액 해당여신 → 고정', ja: '<別表 7> Ⅰ.2.다. 例① — 3か月以上の延滞与信のうち回収見込額相当分 → 固定' },
    b7_doubt_delinq: { ko: '<별표 7> Ⅰ.2.라. 예시 — 3개월 이상 12개월 미만 연체 중 회수예상가액 초과여신 → 회수의문', ja: '<別表 7> Ⅰ.2.라. 例 — 3か月以上12か月未満の延滞のうち回収見込額超過分 → 回収疑義' },
    b7_loss_delinq: { ko: '<별표 7> Ⅰ.2.바. 예시 ④ — 12개월 이상 연체 중 회수예상가액 초과여신 → 추정손실', ja: '<別表 7> Ⅰ.2.바. 例④ — 12か月以上の延滞のうち回収見込額超過分 → 推定損失' },
    b7_rehab_apply: { ko: '<별표 7> Ⅰ.2.다.⑥ 적용 해석 — 회생절차 진행 중 기업의 회수예상가액 해당여신 → 고정, 초과분 → 회수의문', ja: '<別表 7> Ⅰ.2.다.⑥ の適用解釈 — 再生手続き進行中企業の回収見込額相当分 → 固定、超過分 → 回収疑義' },
    b7_fixed_rehab: { ko: '<별표 7> Ⅰ.2.다. 예시 ⑥ — 회생절차가 진행 중인 기업의 총여신 중 회수예상가액 해당여신 → 고정', ja: '<別表 7> Ⅰ.2.다. 例⑥ — 再生手続き進行中企業の総与信のうち回収見込額相当分 → 固定' },
    b7_watch_rehab: { ko: '제36조 제4항 제6호 — 회생절차 진행 기업의 공익채권·요건 충족 회생채권(연체 없음) → 요주의 별도 분류 가능', ja: '第36条 第4項 第6号 — 再生手続き進行企業の共益債権・要件を満たす再生債権（延滞なし）→ 要注意で別途分類可能' },
    b7_maturity: { ko: '<별표 7> Ⅰ.2.가. — 연체 없는 만기연장은 원칙적으로 정상. 반복 연장은 Ⅰ.2.나. 예시 ⑩ 부실징후 검토', ja: '<別表 7> Ⅰ.2.가. — 延滞のない満期延長は原則正常。反復延長は Ⅰ.2.나. 例⑩ の不良兆候を検討' },
    b7_interest: { ko: '<별표 7> Ⅰ.2.가.(2)③ — 이자미납 1개월 이상 지속 시 연체여신 → 요주의(1~3개월)', ja: '<別表 7> Ⅰ.2.가.(2)③ — 利息未納1か月以上で延滞与信 → 要注意（1〜3か月）' },
    b7_2_pre: { ko: '<별표 7-2> ① 프리워크아웃 — 개시 시점 요주의, 6개월 이상 정상상환 시 정상 가능', ja: '<別表 7-2> ① プリーワークアウト — 開始時点要注意、6か月以上正常返済で正常が可能' },
    b7_2_wo_q: { ko: '<별표 7-2> ② 개인워크아웃 — 전체 상환기간의 1/4 이상 또는 2년 이상 이행 시 고정으로 분류변경 가능', ja: '<別表 7-2> ② 個人ワークアウト — 全返済期間の1/4以上または2年以上の履行で固定への分類変更が可能' },
    b7_2_wo_t: { ko: '<별표 7-2> ② 개인워크아웃 — 전체 상환기간의 1/3 이상 또는 4년 이상 이행 시 요주의로 분류변경 가능', ja: '<別表 7-2> ② 個人ワークアウト — 全返済期間の1/3以上または4年以上の履行で要注意への分類変更が可能' },
    pf_good: { ko: '<별표 7-1> 2.가 — 사업성 평가 양호 → 정상', ja: '<別表 7-1> 2.가 — 事業性評価「良好」→ 正常' },
    pf_fair: { ko: '<별표 7-1> 2.가 — 사업성 평가 보통(일시적·경미한 애로) → 요주의', ja: '<別表 7-1> 2.가 — 事業性評価「普通」（一時的・軽微な支障）→ 要注意' },
    pf_caution: { ko: '<별표 7-1> 2.가 — 사업성 평가 유의 → 고정이하(회수예상가액 해당분 고정·초과분 회수의문)', ja: '<別表 7-1> 2.가 — 事業性評価「注意」→ 固定以下（回収見込額相当分は固定・超過分は回収疑義）' },
    pf_bad: { ko: '<별표 7-1> 2.가 — 사업성 평가 부실우려 → 회수예상가액 해당분 고정·초과분 회수의문', ja: '<別表 7-1> 2.가 — 事業性評価「不良懸念」→ 回収見込額相当分は固定・超過分は回収疑義' },
    pf_overdue: { ko: '<별표 7> Ⅰ.1.다 — 연체·부도 기준 분류와 사업성 평가 분류 중 보수적인 것 적용', ja: '<別表 7> Ⅰ.1.다 — 延滞・不渡り基準の分類と事業性評価の分類のうち、より保守的なものを適用' },
    c38_general: { ko: '제38조 제1항 제1호 — 일반 자산 최저적립률(1%·10%·20%·55%·100%)', ja: '第38条 第1項 第1号 — 一般資産の最低積立率（1%・10%・20%・55%・100%）' },
    c38_corp: { ko: '제38조 제1항 제2호 — 기업에 대한 채권 최저적립률(0.85%·7%·20%·50%·100%)', ja: '第38条 第1項 第2号 — 企業に対する債権の最低積立率（0.85%・7%・20%・50%・100%）' },
    c38_pf: { ko: '제38조 제1항 제3호 — 부동산 PF 최저적립률(정상 2%·1년 경과 3%, 요주의 10%, 고정 30%, 회수의문 75%, 추정손실 100%)', ja: '第38条 第1項 第3号 — 不動産PFの最低積立率（正常2%・1年経過3%、要注意10%、固定30%、回収疑義75%、推定損失100%）' }
  };
  var NOTES = {
    n_total: { ko: '대출채권은 차주 단위의 총채권을 기준으로 분류합니다(제36조 제4항). PF 대출채권은 사업장 단위 분류가 가능합니다(제5항).', ja: '貸出債権は債務者単位の総債権を基準に分類します（第36条 第4項）。PF貸出債権は事業場単位の分類が可能です（第5項）。' },
    n_collateral: { ko: '회수예상가액은 자산건전성 분류기준일 이전 최근 담보평가액(최종 법정 평가액) 기준입니다(제36조 제9·10항).', ja: '回収見込額は資産健全性分類基準日以前の直近の担保評価額（最終法定評価額）基準です（第36条 第9・10項）。' },
    n_under1m: { ko: '1개월 미만 연체는 채무상환능력이 양호하면 정상으로 분류합니다. 이자미납은 1개월 이상 지속될 때 연체여신이 됩니다.', ja: '1か月未満の延滞は債務返済能力が良好であれば正常に分類します。利息未納は1か月以上続くと延滞与信になります。' },
    n_watch_cond: { ko: '1개월 이상 3개월 미만 연체는 회수가 확실시되는 거래처에 한해 요주의입니다.', ja: '1か月以上3か月未満の延滞は、回収が確実視される取引先に限り要注意です。' },
    n_weak_exc: { ko: '1년 이상(개인사업자 2년) 연체 없이 정상 거래한 영업구역 내 여신 또는 정상 납부 중인 6억원 이하 여신은 정상으로 분류할 수 있습니다.', ja: '1年以上（個人事業者は2年）延滞なく正常取引した営業区域内の与信、または正常返済中の6億ウォン以下の与信は正常に分類できます。' },
    n_rehab_apply: { ko: '회생절차 개시 신청·보전처분·포괄금지명령 단계도 개별 회수가 막혀 고정이하로 보는 것이 원칙적 해석입니다(내 해석). 다만 개시 결정 전에는 요주의로 두는 실무도 있어 기관 기준·검사 관행 확인이 필요합니다.', ja: '再生手続き開始の申立て・保全処分・包括禁止命令の段階も個別回収が妨げられ、固定以下と見るのが原則的な解釈です（私見）。ただし開始決定前は要注意とする実務もあるため、機関基準・検査慣行の確認が必要です。' },
    n_rehab_open: { ko: '공익채권과 회생계획안에 따라 기준금리 이상 이자를 수취하는 회생채권(연체 없음)은 요주의로 별도 분류할 수 있습니다(제36조 제4항 제6호).', ja: '共益債権と再生計画案に従い基準金利以上の利息を受領する再生債権（延滞なし）は、要注意で別途分類できます（第36条 第4項 第6号）。' },
    n_rehab_exc: { ko: '담보·보증이 있어도 회수예상가액을 초과하는 부분은 추정손실로 분류합니다. 회수불능이 확실하면 초과분은 추정손실(100%)입니다.', ja: '担保・保証があっても回収見込額を超える部分は推定損失に分類します。回収不能が確実な場合は超過分が推定損失（100%）です。' },
    n_delinq_12: { ko: '12개월 이상 연체의 회수예상가액 초과분은 추정손실 예시에 해당합니다(<별표 7> Ⅰ.2.바.④).', ja: '12か月以上の延滞の回収見込額超過分は、推定損失の例に該当します（<別表 7> Ⅰ.2.바.④）。' },
    n_fixed_split: { ko: '담보·보증이 있어도 회수예상가액을 초과하는 부분은 회수의문으로 나뉩니다. 회수불능이 확실하면 추정손실입니다.', ja: '担保・保証があっても回収見込額を超える部分は回収疑義に分かれます。回収不能が確実な場合は推定損失です。' },
    n_no_collat: { ko: '담보·보증이 없거나 회수예상가액이 0이면 전액 회수예상가액 초과분으로 보아 회수의문으로 분류합니다.', ja: '担保・保証がない、または回収見込額が0なら、全額が回収見込額超過分となり回収疑義に分類します。' },
    n_maturity: { ko: '만기연장 자체는 연체가 아니므로 정상이 원칙입니다. 반복적인 만기연장·상환능력 저하는 부실징후(요주의 예시 ⑩) 검토 대상입니다.', ja: '満期延長自体は延滞ではないため正常が原則です。反復的な満期延長・返済能力の低下は不良兆候（要注意 例⑩）の検討対象です。' },
    n_interest: { ko: '이자미납이 1개월 이상 지속되면 연체여신이고, 3개월 이상 지속되면 고정이하로 분류합니다. 약정에 따른 정상적 유예는 별도 검토가 필요합니다.', ja: '利息未納が1か月以上続くと延滞与信で、3か月以上続くと固定以下に分類します。契約に基づく正常な猶予は別途検討が必要です。' },
    n_adjust_general: { ko: '채권재조정된 가계여신은 <별표 7-2>에 따라 변제계획 이행 기간·금액을 기준으로 상향 분류할 수 있습니다. 재연체 시 기존 연체기간을 가산합니다.', ja: '債権再調整された家計与信は<別表 7-2>により返済計画の履行期間・金額を基準に上方分類できます。再延滞時は既存の延滞期間を加算します。' },
    n_pf_normal_rate: { ko: 'PF 정상 분류의 최저적립률은 2%이며, 최초 취급 후 1년 이상 경과 시 3%입니다(제38조 제1항 제3호).', ja: 'PF正常分類の最低積立率は2%で、初回取扱から1年以上経過すると3%です（第38条 第1項 第3号）。' },
    n_pf_more: { ko: '부동산 PF는 연체·부도 기준 분류와 사업성 평가 분류 중 보수적인 쪽을 적용합니다(<별표 7> Ⅰ.1.다). 지표는 모범규준·해설 예시이며 최종 판단은 담당자 몫입니다.', ja: '不動産PFは延滞・不渡り基準の分類と事業性評価の分類のうち、より保守的な方を適用します（<別表 7> Ⅰ.1.다）。指標は模範基準・解説の例であり、最終判断は担当者の役割です。' },
    n_pf_split: { ko: "'유의'·'부실우려'는 회수예상가액 평가 후 해당분은 고정(30%), 초과분은 회수의문(75%)으로 분류합니다. 회수불능이 확정되면 추정손실(100%)입니다.", ja: '「注意」・「不良懸念」は回収見込額を評価した後、相当分は固定（30%）、超過分は回収疑義（75%）に分類します。回収不能が確定すると推定損失（100%）です。' },
    n_pf_convert: { ko: '준공 후 개별 호실 담보대출이나 일반 기업여신으로 전환된 여신은 PF율 대신 기업여신율(20%·50%)이 적용될 수 있습니다.', ja: '竣工後に個別号室の担保貸出や一般企業与信へ転換された与信は、PF率ではなく企業与信率（20%・50%）が適用される場合があります。' },
    n_sep: { ko: '예·적금 담보, 금융기관 보증부(신보·기보·보증보험 등) 등은 차주 단위와 구분해 별도 분류(정상 가능)할 수 있습니다(제36조 제4항).', ja: '預金担保、金融機関保証付き（信保・技保・保証保険など）は債務者単位と分けて別途分類（正常可能）できます（第36条 第4項）。' },
    n_disclaimer: { ko: '참고용입니다. 최종 분류·충당금은 기관 내부 기준과 담당자 판단으로 확정합니다.', ja: '参考用です。最終分類・引当金は機関内部基準と担当者の判断で確定します。' }
  };

  var NAV_TYPES = [
    { key: 'corp', ko: '기업', ja: '企業' },
    { key: 'personal', ko: '개인', ja: '個人' },
    { key: 'pf', ko: '부동산 PF', ja: '不動産PF' }
  ];
  var CORP_SITS = [
    { key: 'normal', ko: '정상 (연체 없음)', ja: '正常（延滞なし）' },
    { key: 'under1m', ko: '1개월 미만 연체', ja: '1か月未満の延滞' },
    { key: '1to3m', ko: '1~3개월 미만 연체', ja: '1〜3か月未満の延滞' },
    { key: '3to12m', ko: '3개월 이상 연체', ja: '3か月以上の延滞' },
    { key: '12mplus', ko: '12개월 이상 연체', ja: '12か月以上の延滞' },
    { key: 'rehab_apply', ko: '회생절차 개시 신청', ja: '再生手続き開始の申立て' },
    { key: 'rehab_open', ko: '회생절차 진행 중', ja: '再生手続き進行中' },
    { key: 'maturity_ext', ko: '만기연장 (연체 없음)', ja: '満期延長（延滞なし）' },
    { key: 'interest_defer', ko: '이자유예 (이자미납 1개월↑)', ja: '利息猶予（利息未納1か月以上）' },
    { key: 'weak_sign', ko: '부실징후 (적자·자본잠식 등)', ja: '不良兆候（赤字・資本蚕食など）' }
  ];
  var PERS_SITS = [
    { key: 'normal', ko: '정상 (연체 없음)', ja: '正常（延滞なし）' },
    { key: 'under1m', ko: '1개월 미만 연체', ja: '1か月未満の延滞' },
    { key: '1to3m', ko: '1~3개월 미만 연체', ja: '1〜3か月未満の延滞' },
    { key: '3to12m', ko: '3개월 이상 연체', ja: '3か月以上の延滞' },
    { key: '12mplus', ko: '12개월 이상 연체', ja: '12か月以上の延滞' },
    { key: 'rehab', ko: '회생절차 신청·진행', ja: '再生手続きの申立て・進行中' },
    { key: 'adjust_pre', ko: '프리워크아웃 6개월↑ 정상상환', ja: 'プリーワークアウト 6か月以上正常返済' },
    { key: 'adjust_wo_q', ko: '개인워크아웃 1/4·2년↑ 상환', ja: '個人ワークアウト 1/4・2年以上返済' },
    { key: 'adjust_wo_t', ko: '개인워크아웃 1/3·4년↑ 상환', ja: '個人ワークアウト 1/3・4年以上返済' },
    { key: 'maturity_ext', ko: '만기연장 (연체 없음)', ja: '満期延長（延滞なし）' },
    { key: 'interest_defer', ko: '이자유예 (이자미납 1개월↑)', ja: '利息猶予（利息未納1か月以上）' }
  ];
  var PF_STAGES = [
    { key: 'bridge', ko: '브릿지론 (착공 전)', ja: 'ブリッジローン（着工前）' },
    { key: 'main', ko: '본PF (공사 중)', ja: '本PF（工事中）' },
    { key: 'post', ko: '준공 후', ja: '竣工後' }
  ];
  var PF_FLAGS = {
    bridge: [
      { key: 'good', ko: '특이사항 없음 (양호)', ja: '特異事項なし（良好）', sev: 'good' },
      { key: 'fair', ko: '일시적·경미한 애로 (보통)', ja: '一時的・軽微な支障（普通）', sev: 'fair' },
      { key: 'delay12', ko: '인허가 후 12개월 본PF 미전환 (유의)', ja: '許認可後12か月本PF未転換（注意）', sev: 'caution' },
      { key: 'delay18', ko: '18개월 이상 미전환 (부실우려)', ja: '18か月以上未転換（不良懸念）', sev: 'bad' },
      { key: 'ext3', ko: '만기 3회 연장 (유의)', ja: '満期3回延長（注意）', sev: 'caution' },
      { key: 'ext4', ko: '만기 4회 이상 연장 (부실우려)', ja: '満期4回以上延長（不良懸念）', sev: 'bad' },
      { key: 'overdue', ko: '3개월 이상 연체·연체이자 유예 (고정이하)', ja: '3か月以上の延滞・延滞利息猶予（固定以下）', sev: 'overdue' }
    ],
    main: [
      { key: 'good', ko: '정상 진행 (양호)', ja: '正常進行（良好）', sev: 'good' },
      { key: 'fair', ko: '일시적·경미한 애로 (보통)', ja: '一時的・軽微な支障（普通）', sev: 'fair' },
      { key: 'progress20', ko: '공정률 20%p↓ 또는 3개월 공사중단 (유의)', ja: '工程率20%p低下・3か月工事中断（注意）', sev: 'caution' },
      { key: 'progress25', ko: '공정률 25%p↓ (부실우려)', ja: '工程率25%p低下（不良懸念）', sev: 'bad' },
      { key: 'presale60', ko: '분양률 60% 미만 (유의)', ja: '分譲率60%未満（注意）', sev: 'caution' },
      { key: 'presale50', ko: '분양률 50% 미만 (부실우려)', ja: '分譲率50%未満（不良懸念）', sev: 'bad' },
      { key: 'auction2', ko: '경·공매 2회 유찰 (유의)', ja: '競売・公売2回不成立（注意）', sev: 'caution' },
      { key: 'auction3', ko: '경·공매 3회 이상 유찰 (부실우려)', ja: '競売・公売3回以上不成立（不良懸念）', sev: 'bad' },
      { key: 'overdue', ko: '3개월 이상 연체·연체이자 유예 (고정이하)', ja: '3か月以上の延滞・延滞利息猶予（固定以下）', sev: 'overdue' }
    ],
    post: [
      { key: 'good', ko: '회수 정상 (양호)', ja: '回収正常（良好）', sev: 'good' },
      { key: 'fair', ko: '일시적·경미한 애로 (보통)', ja: '一時的・軽微な支障（普通）', sev: 'fair' },
      { key: 'unsold12', ko: '매도·임대·분양 12개월 이상 미완료 (유의)', ja: '売却・賃貸・分譲12か月以上未完了（注意）', sev: 'caution' },
      { key: 'unsold18', ko: '매도·임대·분양 18개월 이상 미완료 (부실우려)', ja: '売却・賃貸・分譲18か月以上未完了（不良懸念）', sev: 'bad' },
      { key: 'overdue', ko: '3개월 이상 연체·연체이자 유예 (고정이하)', ja: '3か月以上の延滞・延滞利息猶予（固定以下）', sev: 'overdue' }
    ]
  };
  var PART_LABEL = {
    collateral: { ko: '회수예상가액 해당분', ja: '回収見込額相当分' },
    excess: { ko: '회수예상가액 초과분', ja: '回収見込額超過分' }
  };

  function navResult() {
    var n = state.nav;
    var ja = state.lang === 'ja';
    var isPF = n.type === 'pf';
    var asset = isPF ? 'pf' : (n.type === 'corp' ? 'corporate' : 'general');
    var rates = isPF ? RATE_TABLE.pfFresh.slice() : (asset === 'corporate' ? RATE_TABLE.corporate.slice() : RATE_TABLE.general.slice());
    var collat = n.collateral === 'yes';
    var parts = [];
    var basis = [];
    var notes = [];
    var head = null;
    var dedupe = function (arr) { return arr.filter(function (x, i) { return arr.indexOf(x) === i; }); };

    function H(ko, ja) { head = { ko: ko, ja: ja }; }
    function single(key) { parts = [{ key: key }]; }
    function split(high) {
      if (collat) {
        parts = [{ key: 'fixed', part: 'collateral' }, { key: high, part: 'excess' }];
      } else {
        parts = [{ key: high, part: 'excess' }];
      }
    }

    if (!isPF) {
      var sit = n.situation;
      if (sit === 'normal') {
        single('normal'); basis.push('b7_normal'); notes.push('n_total');
        H('채무상환능력이 양호한 거래처로 분류됩니다.', '債務返済能力が良好な取引先に分類されます。');
      } else if (sit === 'under1m') {
        single('normal'); basis.push('b7_under1m'); notes.push('n_under1m');
        H('1개월 미만 연체 — 채무상환능력이 양호하면 정상입니다.', '1か月未満の延滞 — 債務返済能力が良好なら正常です。');
      } else if (sit === '1to3m') {
        single('watch'); basis.push('b7_watch1to3'); notes.push('n_watch_cond');
        H('1개월 이상 3개월 미만 연체 — 회수가 확실시되면 요주의입니다.', '1か月以上3か月未満の延滞 — 回収が確実視される場合は要注意です。');
      } else if (sit === '3to12m') {
        split('doubtful'); basis.push('b7_fixed_delinq', 'b7_doubt_delinq'); notes.push('n_collateral', collat ? 'n_fixed_split' : 'n_no_collat');
        H(collat ? '회수예상가액 해당분은 고정, 초과분은 회수의문으로 나뉩니다.' : '담보가 없어 전액 회수예상가액 초과분 — 회수의문입니다.',
          collat ? '回収見込額相当分は固定、超過分は回収疑義に分かれます。' : '担保がないため全額が回収見込額超過分 — 回収疑義です。');
      } else if (sit === '12mplus') {
        split('loss'); basis.push('b7_fixed_delinq', 'b7_loss_delinq'); notes.push('n_collateral', 'n_delinq_12');
        H(collat ? '회수예상가액 해당분은 고정, 초과분은 추정손실로 나뉩니다.' : '담보가 없어 전액 회수예상가액 초과분 — 추정손실입니다.',
          collat ? '回収見込額相当分は固定、超過分は推定損失に分かれます。' : '担保がないため全額が回収見込額超過分 — 推定損失です。');
      } else if (sit === 'weak_sign') {
        single('watch'); basis.push('b7_weak'); notes.push('n_weak_exc');
        H('부실징후 거래처 — 원칙적으로 요주의입니다.', '不良兆候のある取引先 — 原則として要注意です。');
      } else if (sit === 'maturity_ext') {
        single('normal'); basis.push('b7_maturity'); notes.push('n_maturity');
        H('연체 없는 만기연장 — 원칙적으로 정상입니다.', '延滞のない満期延長 — 原則として正常です。');
      } else if (sit === 'interest_defer') {
        single('watch'); basis.push('b7_interest'); notes.push('n_interest');
        H('이자미납 1개월 이상 — 연체여신으로 보아 요주의입니다.', '利息未納1か月以上 — 延滞与信とみなし要注意です。');
      } else if (sit === 'rehab_apply' || sit === 'rehab') {
        split('doubtful'); basis.push('b7_rehab_apply'); notes.push('n_rehab_apply', collat ? 'n_fixed_split' : 'n_no_collat');
        H(collat ? '회생절차 개시 신청 — 회수예상가액 해당분은 고정, 초과분은 회수의문이 기본선입니다.' : '회생절차 개시 신청 — 무담보 기준 회수의문이 기본선입니다.',
          collat ? '再生手続き開始の申立て — 回収見込額相当分は固定、超過分は回収疑義が基本線です。' : '再生手続き開始の申立て — 無担保基準では回収疑義が基本線です。');
      } else if (sit === 'rehab_open') {
        split('doubtful'); basis.push('b7_fixed_rehab', 'b7_watch_rehab'); notes.push('n_rehab_open', collat ? 'n_fixed_split' : 'n_no_collat');
        H(collat ? '회생절차 진행 중 — 회수예상가액 해당분은 고정, 초과분은 회수의문입니다.' : '회생절차 진행 중 — 무담보 기준 회수의문입니다.',
          collat ? '再生手続き進行中 — 回収見込額相当分は固定、超過分は回収疑義です。' : '再生手続き進行中 — 無担保基準では回収疑義です。');
      } else if (sit === 'adjust_pre') {
        single('normal'); basis.push('b7_2_pre'); notes.push('n_adjust_general');
        H('프리워크아웃 6개월 이상 정상상환 — 정상 분류가 가능합니다.', 'プリーワークアウト6か月以上正常返済 — 正常分類が可能です。');
      } else if (sit === 'adjust_wo_q') {
        single('fixed'); basis.push('b7_2_wo_q'); notes.push('n_adjust_general');
        H('개인워크아웃 개시 시점은 고정이하 — 1/4·2년 이상 이행 시 고정으로 분류변경이 가능합니다.', '個人ワークアウト開始時点は固定以下 — 1/4・2年以上の履行で固定への分類変更が可能です。');
      } else if (sit === 'adjust_wo_t') {
        single('watch'); basis.push('b7_2_wo_t'); notes.push('n_adjust_general');
        H('개인워크아웃 1/3·4년 이상 이행 — 요주의로 분류변경이 가능합니다.', '個人ワークアウト 1/3・4年以上の履行 — 要注意への分類変更が可能です。');
      } else {
        single('normal'); basis.push('b7_normal');
        H('채무상환능력이 양호한 거래처로 분류됩니다.', '債務返済能力が良好な取引先に分類されます。');
      }
      basis.push(asset === 'corporate' ? 'c38_corp' : 'c38_general');
      if (parts.length === 1 && (parts[0].key === 'normal' || parts[0].key === 'watch')) notes.push('n_sep');
    } else {
      var list = PF_FLAGS[n.pfStage] || PF_FLAGS.bridge;
      var flag = list.filter(function (f) { return f.key === n.pfFlag; })[0] || list[0];
      var sev = flag.sev;
      if (sev === 'good') {
        single('normal'); basis.push('pf_good'); notes.push('n_pf_normal_rate');
        H('사업성 양호 — 정상이며 PF 최저적립률 2%(1년 경과 3%)가 적용됩니다.', '事業性「良好」— 正常で、PF最低積立率2%（1年経過3%）が適用されます。');
      } else if (sev === 'fair') {
        single('watch'); basis.push('pf_fair');
        H('사업성 보통 — 요주의, PF 최저적립률 10%가 적용됩니다.', '事業性「普通」— 要注意、PF最低積立率10%が適用されます。');
      } else if (sev === 'caution') {
        split('doubtful'); basis.push('pf_caution'); notes.push('n_pf_split', collat ? 'n_fixed_split' : 'n_no_collat');
        H(collat ? "사업성 유의 — 회수예상가액 해당분은 고정, 초과분은 회수의문입니다." : "사업성 유의 — 무담보 기준 회수의문입니다.",
          collat ? '事業性「注意」— 回収見込額相当分は固定、超過分は回収疑義です。' : '事業性「注意」— 無担保基準では回収疑義です。');
      } else if (sev === 'bad') {
        split('doubtful'); basis.push('pf_bad'); notes.push('n_pf_split', collat ? 'n_fixed_split' : 'n_no_collat');
        H(collat ? "사업성 부실우려 — 회수예상가액 해당분은 고정, 초과분은 회수의문입니다." : "사업성 부실우려 — 무담보 기준 회수의문입니다.",
          collat ? '事業性「不良懸念」— 回収見込額相当分は固定、超過分は回収疑義です。' : '事業性「不良懸念」— 無担保基準では回収疑義です。');
      } else {
        split('doubtful'); basis.push('pf_overdue'); notes.push(collat ? 'n_fixed_split' : 'n_no_collat');
        H(collat ? '3개월 이상 연체 — 회수예상가액 해당분은 고정, 초과분은 회수의문입니다.' : '3개월 이상 연체 — 무담보 기준 회수의문입니다.',
          collat ? '3か月以上の延滞 — 回収見込額相当分は固定、超過分は回収疑義です。' : '3か月以上の延滞 — 無担保基準では回収疑義です。');
      }
      basis.push('c38_pf');
      notes.push('n_pf_more');
      notes.push('n_pf_convert');
    }
    if (!collat && parts.length === 1 && (parts[0].key === 'watch' || parts[0].key === 'normal')) notes.push('n_sep');

    basis = dedupe(basis);
    notes = dedupe(notes);

    var rows = parts.map(function (p) {
      var g = GRADES.filter(function (x) { return x.key === p.key; })[0];
      var r = rates[g.rateIdx];
      var rtxt = p.key === 'loss' ? '100%' : rateStr(r) + ' ' + T().navRateMore;
      if (isPF && p.key === 'normal') rtxt = state.lang === 'ja' ? '2% 以上（1年経過 3% 以上）' : '2% 이상 (1년 경과 시 3% 이상)';
      return {
        key: p.key, name: gName(g), color: g.color, rate: rtxt,
        part: p.part ? pick(PART_LABEL[p.part]) : ''
      };
    });

    if (isPF && parts.length === 1 && parts[0].key === 'watch') {
      rows[0].rate = '10% ' + T().navRateMore;
    }

    return {
      rows: rows,
      headline: head ? pick(head) : '',
      basis: basis.map(function (k) { return pick(BASIS[k]); }),
      notes: notes.map(function (k) { return pick(NOTES[k]); })
    };
  }

  /* =========================================================
     7. CSS (지연 주입)
     ========================================================= */
  var CSS = `
  .rd-head{background:linear-gradient(135deg,#0f2246 0%,#17376e 62%,#1d4ed8 140%); color:#fff; border-radius:20px;
    padding:24px 26px 22px; box-shadow:0 10px 30px rgba(15,34,70,.22); margin-bottom:16px; position:relative; overflow:hidden; isolation:isolate}
  .rd-head:after{content:""; position:absolute; right:-70px; top:-70px; width:220px; height:220px; border-radius:50%; z-index:-1;
    background:radial-gradient(circle,rgba(255,255,255,.14),rgba(255,255,255,0) 70%); pointer-events:none}
  .rd-head-top{display:flex; align-items:center; gap:10px; flex-wrap:wrap}
  .rd-title{margin:0; font-size:clamp(23px,5vw,29px); font-weight:800; letter-spacing:-.02em; line-height:1.25; color:#fff; display:flex; align-items:center; gap:10px; flex-wrap:wrap}
  .rd-badge{font-size:11.5px; font-weight:800; letter-spacing:.08em; text-transform:uppercase; color:#bfdbfe;
    border:1px solid rgba(191,219,254,.5); background:rgba(255,255,255,.08); border-radius:999px; padding:3px 10px; line-height:1.4}
  .rd-ver{margin-left:auto; font-size:12px; font-weight:700; color:#c7d7f2; background:rgba(255,255,255,.1); border-radius:8px; padding:3px 9px; white-space:nowrap}
  .rd-lead{margin:8px 0 0; font-size:15px; line-height:1.65; color:#dbe6f7; font-weight:500; word-break:keep-all; max-width:820px}
  .rd-zero{display:flex; gap:8px; align-items:flex-start; margin:14px 0 0; padding:10px 13px; border-radius:12px;
    background:rgba(255,255,255,.1); border:1px solid rgba(255,255,255,.22); font-size:13px; line-height:1.55; color:#dbe6f7; font-weight:600; word-break:keep-all}
  .rd-zero b{color:#fff; font-weight:800; white-space:nowrap}
  /* 기준 체계 전환 필 (🏛️ 감독규정 (FSS) / 📘 K-IFRS 9호·7호) */
  .rd-regime{display:inline-flex; gap:4px; margin-top:14px; padding:4px; border-radius:999px; background:rgba(255,255,255,.12); border:1px solid rgba(255,255,255,.28); max-width:100%; position:relative; z-index:2}
  .rd-regime button{appearance:none; border:0; background:transparent; color:#e2eaf8; font-size:13.5px; font-weight:800; padding:8px 14px; border-radius:999px; cursor:pointer; white-space:nowrap; line-height:1.3; transition:background .18s, color .18s, box-shadow .18s; -webkit-tap-highlight-color:transparent}
  .rd-regime button:hover{background:rgba(255,255,255,.16); color:#fff}
  .rd-regime button[aria-pressed="true"]{background:#fff; color:var(--navy); box-shadow:0 4px 14px rgba(0,0,0,.18)}
  .rd-regime button:focus-visible{outline:3px solid #bfdbfe; outline-offset:2px}
  .rd-ifrs-nav[hidden], .rd-fss-nav[hidden]{display:none !important}
  .rd-seg{display:flex; gap:4px; background:#edf1f7; border-radius:14px; padding:5px; max-width:100%}
  .rd-head .rd-seg{background:rgba(255,255,255,.12); margin-top:16px; flex-wrap:nowrap; overflow-x:auto; -webkit-overflow-scrolling:touch;
    scrollbar-width:none; touch-action:pan-x pan-y; scroll-snap-type:x proximity}
  .rd-head .rd-seg::-webkit-scrollbar{display:none}
  .rd-seg button{appearance:none; border:0; background:transparent; cursor:pointer; color:var(--ink-2);
    font-size:14px; font-weight:800; padding:9px 14px; border-radius:10px; white-space:nowrap; line-height:1.35;
    transition:background .18s, color .18s, box-shadow .18s; -webkit-tap-highlight-color:transparent}
  .rd-seg button:hover{color:var(--navy); background:#e2e8f0}
  .rd-seg button[aria-pressed="true"]{background:var(--navy); color:#fff; box-shadow:0 3px 10px rgba(18,38,78,.22)}
  .rd-head .rd-seg button{flex:0 0 auto; color:#e2eaf8; padding:11px 13px; font-size:14.5px; scroll-snap-align:start}
  .rd-head .rd-seg button:hover{background:rgba(255,255,255,.16); color:#fff}
  .rd-head .rd-seg button[aria-pressed="true"]{background:#fff; color:var(--navy); box-shadow:0 4px 14px rgba(0,0,0,.18)}
  .rd-seg.rd-seg-sm{border-radius:12px; padding:4px; gap:3px}
  .rd-seg.rd-seg-sm button{padding:8px 12px; font-size:13.5px; border-radius:9px; font-weight:700}
  .rd-seg button:focus-visible{outline:3px solid #93c5fd; outline-offset:2px}
  .rd-head .rd-seg button:focus-visible{outline-color:#bfdbfe}
  /* 상단 6세그먼트 내비: 좌우 화살표 + 페이드 마스크 + 6점 인디케이터 */
  .rd-topnav{display:flex; align-items:center; gap:6px; margin-top:16px; max-width:100%}
  .rd-topnav .rd-topseg{flex:1 1 auto; min-width:0; display:flex; background:rgba(255,255,255,.12); border-radius:14px; overflow:hidden}
  .rd-head .rd-topnav .rd-seg{flex:1 1 auto; min-width:0; width:100%; margin-top:0; padding:5px 6px; background:transparent; border-radius:0;
    -webkit-mask-image:linear-gradient(to right, rgba(0,0,0,var(--rd-fl-a,1)) 0, #000 var(--rd-fl-w,0px), #000 calc(100% - var(--rd-fr-w,0px)), rgba(0,0,0,var(--rd-fr-a,1)) 100%);
    mask-image:linear-gradient(to right, rgba(0,0,0,var(--rd-fl-a,1)) 0, #000 var(--rd-fl-w,0px), #000 calc(100% - var(--rd-fr-w,0px)), rgba(0,0,0,var(--rd-fr-a,1)) 100%)}
  .rd-head .rd-topnav .rd-seg.is-more-l{--rd-fl-a:0; --rd-fl-w:28px}
  .rd-head .rd-topnav .rd-seg.is-more-r{--rd-fr-a:0; --rd-fr-w:28px}
  .rd-arrow{appearance:none; flex:0 0 auto; width:32px; height:36px; border-radius:11px; border:1px solid rgba(255,255,255,.38);
    background:rgba(255,255,255,.18); color:#fff; font-size:22px; font-weight:800; line-height:1; padding:0 0 3px; cursor:pointer;
    display:inline-flex; align-items:center; justify-content:center; -webkit-tap-highlight-color:transparent;
    box-shadow:0 2px 10px rgba(6,18,44,.22); transition:background .16s, border-color .16s, opacity .16s}
  .rd-arrow:hover:not(:disabled){background:rgba(255,255,255,.32); border-color:rgba(255,255,255,.72)}
  .rd-arrow:active:not(:disabled){background:rgba(255,255,255,.44); border-color:#fff}
  .rd-arrow:disabled{opacity:.3; cursor:default; box-shadow:none}
  .rd-arrow:focus-visible{outline:3px solid #bfdbfe; outline-offset:2px}
  .rd-topnav.rd-nav-static .rd-arrow{display:none}
  .rd-dots{display:flex; justify-content:center; align-items:center; gap:2px; margin-top:7px}
  .rd-dots button{appearance:none; border:0; background:transparent; padding:0; width:22px; height:22px; cursor:pointer;
    display:inline-flex; align-items:center; justify-content:center; -webkit-tap-highlight-color:transparent; border-radius:8px}
  .rd-dots button i{display:block; width:8px; height:8px; border-radius:999px; background:rgba(191,219,254,.45); transition:width .2s ease, background .2s ease, box-shadow .2s ease}
  .rd-dots button:hover:not([aria-pressed="true"]) i{background:rgba(219,234,254,.85)}
  .rd-dots button[aria-pressed="true"] i{width:22px; background:#fff; box-shadow:0 0 9px rgba(56,189,248,.85)}
  .rd-dots button:focus-visible{outline:3px solid #bfdbfe; outline-offset:1px}
  .rd-panel[hidden], .rd-subpanel[hidden]{display:none !important}
  .rd-subseg{display:flex; width:100%; margin:0 0 14px}
  .rd-subseg button{flex:1 1 0; padding:10px 10px; font-size:14px; min-width:0}
  .rd-subseg button:hover{background:#dde5f0}
  .rd-subseg button[aria-pressed="true"]:hover{background:var(--navy)}
  .rd-base-badge{display:block; margin:0 0 12px; padding:9px 12px; border-radius:12px; background:#eef4ff; border:1px solid #d5e2ff;
    color:var(--navy); font-size:12.5px; font-weight:700; line-height:1.55; font-variant-numeric:tabular-nums; word-break:keep-all}
  .rd-base-badge b{font-weight:800; margin-right:4px}
  .rd-card{background:var(--panel); border:1px solid var(--line); border-radius:18px; box-shadow:var(--shadow); padding:22px 24px; margin-bottom:16px}
  .rd-card-head{display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; margin-bottom:14px}
  .rd-h3{font-size:18px; font-weight:800; letter-spacing:-.015em; margin:0; color:var(--ink); line-height:1.35; display:flex; align-items:center; gap:8px; flex-wrap:wrap}
  .rd-num{display:inline-flex; align-items:center; justify-content:center; width:25px; height:25px; border-radius:8px;
    background:var(--navy); color:#fff; font-size:13px; font-weight:800; line-height:1; flex:0 0 auto}
  .rd-sub{font-size:13.5px; color:var(--ink-3); font-weight:600; line-height:1.6; margin:4px 0 0; word-break:keep-all}
  .rd-presets{display:flex; gap:6px; flex-wrap:wrap; align-items:center}
  .rd-presets .lbl{font-size:12.5px; font-weight:800; color:var(--ink-3); margin-right:1px}
  .rd-presets button{appearance:none; cursor:pointer; font:inherit; font-size:13px; font-weight:700; color:var(--ink-2);
    background:#fff; border:1.5px solid var(--line); border-radius:999px; padding:7px 13px; line-height:1.3; white-space:nowrap;
    transition:border-color .15s, color .15s, background .15s; -webkit-tap-highlight-color:transparent}
  .rd-presets button:hover{border-color:#9fb3cf; color:var(--navy); background:#f8fafc}
  .rd-presets button[data-preset="reset"]{color:var(--ink-3)}
  .rd-presets button:focus-visible{outline:3px solid #93c5fd; outline-offset:2px}
  .rd-in-grid{display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; margin-bottom:12px}
  .rd-in-grid2{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; margin-bottom:14px}
  .rd-field{display:flex; flex-direction:column; gap:5px; min-width:0; margin:0}
  .rd-flabel{font-size:13px; font-weight:800; color:var(--ink-2); display:flex; align-items:center; gap:6px; line-height:1.35; white-space:nowrap}
  .rd-gdot{display:inline-block; width:9px; height:9px; border-radius:50%; flex:0 0 auto}
  .rd-inwrap{position:relative; display:flex; align-items:center}
  .rd-inwrap input{width:100%; height:46px; border:1.5px solid var(--line); border-radius:12px; padding:0 37px 0 11px;
    font-size:16px; font-weight:800; color:var(--ink); background:#fff; text-align:right; font-variant-numeric:tabular-nums;
    -webkit-appearance:none; appearance:none; margin:0; min-width:0}
  .rd-inwrap input::-webkit-outer-spin-button, .rd-inwrap input::-webkit-inner-spin-button{-webkit-appearance:none; margin:0}
  .rd-inwrap input[type=number]{-moz-appearance:textfield}
  .rd-inwrap input:focus{outline:3px solid #bfdbfe; outline-offset:1px; border-color:var(--navy-2)}
  .rd-unit{position:absolute; right:11px; font-size:12px; font-weight:700; color:var(--ink-3); pointer-events:none; line-height:1}
  .rd-opt-row{display:grid; grid-template-columns:1fr 1fr; gap:16px; border-top:1px dashed var(--line); padding-top:14px}
  .rd-opt{min-width:0}
  .rd-opt-label{font-size:13px; font-weight:800; color:var(--ink-3); margin-bottom:7px; letter-spacing:.005em; line-height:1.4}
  .rd-hint{font-size:12.5px; color:var(--ink-3); font-weight:600; line-height:1.55; margin:6px 0 0; word-break:keep-all}
  .rd-hint.rd-warn{color:#92400e; background:#fdf0d2; border-radius:8px; padding:6px 9px; margin-top:7px}
  .rd-pf-aged{margin-top:10px}
  .rd-pf-aged[hidden]{display:none}
  .rd-kpis{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; margin:0 0 16px}
  .rd-kpi{background:var(--panel); border:1px solid var(--line); border-radius:16px; padding:17px 18px 15px;
    box-shadow:var(--shadow); position:relative; overflow:hidden; min-width:0}
  .rd-kpi:before{content:""; position:absolute; left:0; right:0; top:0; height:5px; background:linear-gradient(90deg,var(--navy-2),#4f7ac7)}
  .rd-kpi.ok:before{background:linear-gradient(90deg,#0b6e7c,#2bb3a3)}
  .rd-kpi.warn:before{background:linear-gradient(90deg,#b45309,#f59e0b)}
  .rd-kpi.bad:before{background:linear-gradient(90deg,#b42318,#ef4444)}
  .rd-kpi .l{font-size:13.5px; font-weight:700; color:var(--ink-2); line-height:1.45; word-break:keep-all}
  .rd-kpi .v{font-size:clamp(25px,4.2vw,34px); font-weight:800; letter-spacing:-.03em; line-height:1.16; margin:5px 0 3px; color:var(--ink); font-variant-numeric:tabular-nums; white-space:nowrap}
  .rd-kpi .v small{font-size:.44em; font-weight:700; color:var(--ink-2); margin-left:3px; letter-spacing:0}
  .rd-kpi .f{font-size:12.5px; font-weight:600; color:var(--ink-3); line-height:1.5; word-break:keep-all}
  .rd-kpi .f b{color:var(--ink); font-weight:800}
  .rd-empty{padding:26px 14px; text-align:center; border:1px dashed var(--line); border-radius:14px; background:#f8fafc; color:var(--ink-3); font-size:14px; line-height:1.7; margin:0}
  .rd-bars{display:grid; gap:13px; margin-bottom:16px}
  .rd-bar-head{display:flex; justify-content:space-between; align-items:baseline; gap:10px; font-size:13.5px; font-weight:700; color:var(--ink-2); margin-bottom:6px}
  .rd-bar-head b{color:var(--ink); font-weight:800; font-variant-numeric:tabular-nums}
  .rd-stack{display:flex; height:22px; border-radius:8px; overflow:hidden; background:#edf1f7; gap:2px}
  .rd-stack i{display:flex; align-items:center; justify-content:center; height:100%; font-style:normal; font-size:11.5px; font-weight:800; color:#fff; min-width:2px; overflow:hidden; white-space:nowrap; transition:width .25s ease}
  .rd-glist{display:flex; flex-direction:column; gap:6px}
  .rd-grow{display:grid; grid-template-columns:86px minmax(0,1.2fr) 64px minmax(0,1.2fr); gap:8px; align-items:center;
    padding:8px 10px; border-radius:10px; background:#f8fafc; border:1px solid var(--line-2); font-size:13.5px; min-width:0}
  .rd-grow.rd-ghead{background:transparent; border:0; padding:0 10px; font-size:12px; font-weight:800; color:var(--ink-3)}
  .rd-gname{display:flex; align-items:center; gap:6px; font-weight:800; color:var(--ink); font-size:14px; white-space:nowrap}
  .rd-gval{text-align:right; font-weight:800; font-variant-numeric:tabular-nums; color:var(--ink); line-height:1.35; min-width:0; white-space:nowrap}
  .rd-gval small{display:block; font-size:11.5px; font-weight:700; color:var(--ink-3); line-height:1.3}
  .rd-grate{text-align:center; font-weight:800; color:var(--navy); font-variant-numeric:tabular-nums; white-space:nowrap}
  .rd-sim-seg{margin-bottom:14px}
  .rd-sim-grid{display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.05fr); gap:18px; align-items:start}
  .rd-sim-in{min-width:0}
  .rd-sim-out{background:#f5f8fc; border:1px solid var(--line); border-radius:14px; padding:16px; min-width:0}
  .rd-sim-out .rd-empty{background:#fff}
  .rd-cmp{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; margin-bottom:10px}
  .rd-cmp-cell{background:#fff; border:1px solid var(--line-2); border-radius:12px; padding:10px 12px; min-width:0}
  .rd-cmp-cell.hl{background:#eef4ff; border-color:#d5e2ff}
  .rd-cmp-cell .k{display:block; font-size:12px; font-weight:700; color:var(--ink-3); line-height:1.4; word-break:keep-all}
  .rd-cmp-cell .rd-cmpv{display:block; font-size:clamp(18px,3.1vw,23px); font-weight:800; color:var(--ink); font-variant-numeric:tabular-nums; line-height:1.25; margin-top:2px; word-break:keep-all}
  .rd-cmp-cell .rd-cmpv small{font-size:.52em; font-weight:700; color:var(--ink-2); margin-left:2px}
  .rd-cmp-cell .d{display:block; font-style:normal; font-size:12px; font-weight:800; color:var(--blue); margin-top:1px; line-height:1.4}
  .rd-cmp-cell .d.sub{color:var(--ink-3); font-weight:700}
  .rd-tbl-hint{display:none; font-size:11.5px; color:var(--ink-3); font-weight:700; text-align:right; margin:-4px 2px 4px; line-height:1.5}
  @media (max-width:640px){ .rd-tbl-hint{display:block} }
  .rd-big-box{background:#fff; border:1px solid #d5e2ff; border-radius:12px; padding:12px 14px; margin-bottom:10px}
  .rd-big-box span{display:block; font-size:12px; font-weight:800; color:var(--ink-3); line-height:1.4}
  .rd-big-box b{display:block; font-size:clamp(25px,4.8vw,33px); font-weight:800; letter-spacing:-.02em; color:var(--navy); font-variant-numeric:tabular-nums; line-height:1.2; margin-top:2px; white-space:nowrap}
  .rd-big-box b small{font-size:.42em; font-weight:700; color:var(--ink-2); margin-left:3px; letter-spacing:0}
  .rd-pnl{margin-top:10px; padding:10px 12px; border-radius:12px; background:#fff; border:1px solid var(--line-2); font-size:13.5px; font-weight:700; color:var(--ink-2); line-height:1.55}
  .rd-pnl b{font-size:16px; font-weight:800; font-variant-numeric:tabular-nums; margin-left:4px}
  .rd-pnl b.neg{color:var(--red)}
  .rd-pnl b.pos{color:#0b6e7c}
  .rd-pnl span{display:block; font-size:12px; font-weight:600; color:var(--ink-3); line-height:1.55; margin-top:2px}
  .rd-note{font-size:12.5px; color:var(--ink-3); font-weight:600; line-height:1.65; margin:8px 0 0; word-break:keep-all}
  .rd-warnline{font-size:12.5px; color:#92400e; background:#fdf0d2; border-radius:8px; padding:6px 9px; margin:0 0 8px; font-weight:600; line-height:1.55}
  .rd-foot{font-size:12.5px; color:var(--ink-3); line-height:1.7; margin:14px 4px 0; word-break:keep-all}
  .rd-foot b{color:var(--ink-2); font-weight:800}
  /* navigator */
  .rd-nav-grid{display:grid; grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr); gap:18px; align-items:start}
  .rd-steps{display:flex; flex-direction:column; gap:14px; min-width:0}
  .rd-step-head{display:flex; align-items:center; gap:8px; font-size:14px; font-weight:800; color:var(--ink); margin-bottom:7px; line-height:1.4}
  .rd-step-head .rd-num{width:22px; height:22px; font-size:12px; border-radius:7px}
  .rd-chips{display:flex; flex-wrap:wrap; gap:6px}
  .rd-chip{appearance:none; cursor:pointer; border:1.5px solid var(--line); background:#fff; color:var(--ink-2);
    border-radius:999px; padding:8px 13px; font-size:13.5px; font-weight:700; line-height:1.35; text-align:left;
    transition:background .15s, color .15s, border-color .15s, box-shadow .15s; -webkit-tap-highlight-color:transparent}
  .rd-chip:hover{border-color:#9fb3cf; color:var(--navy)}
  .rd-chip[aria-pressed="true"]{background:var(--navy); border-color:var(--navy); color:#fff; box-shadow:0 2px 8px rgba(18,38,78,.22)}
  .rd-chip:focus-visible{outline:3px solid #93c5fd; outline-offset:2px}
  .rd-nav-out{background:linear-gradient(180deg,#f3f7fd,#fff 70%); border:1.5px solid #cfdcf1; border-radius:16px; padding:18px 18px 16px; min-width:0; position:sticky; top:58px}
  .rd-res-kicker{font-size:11.5px; font-weight:800; letter-spacing:.06em; color:var(--ink-3)}
  .rd-res-grades{display:flex; flex-direction:column; gap:7px; margin:8px 0 10px}
  .rd-res-grade{display:flex; align-items:center; gap:9px; flex-wrap:wrap; background:#fff; border:1px solid var(--line); border-radius:12px; padding:10px 12px}
  .rd-res-grade b{font-size:20px; font-weight:800; color:var(--ink); letter-spacing:-.01em; line-height:1.25}
  .rd-res-grade em{font-style:normal; margin-left:auto; font-size:12px; font-weight:700; color:var(--ink-3); background:#f1f5f9; border-radius:7px; padding:2px 8px; line-height:1.5; white-space:nowrap}
  .rd-res-sum{font-size:14.5px; font-weight:700; color:var(--ink); line-height:1.65; margin:0 0 4px; word-break:keep-all}
  .rd-res-block{border-top:1px dashed var(--line); padding-top:11px; margin-top:11px}
  .rd-res-block h4{font-size:13px; font-weight:800; color:var(--ink-2); margin:0 0 6px; line-height:1.4}
  .rd-res-block ul{list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:5px}
  .rd-res-block li{font-size:13px; font-weight:600; color:var(--ink-2); line-height:1.65; padding-left:13px; position:relative; word-break:keep-all}
  .rd-res-block li:before{content:"•"; position:absolute; left:0; top:0; color:var(--blue); font-weight:800}
  .rd-rate-row{display:flex; justify-content:space-between; align-items:baseline; gap:10px; padding:7px 10px; border-radius:9px; background:#fff; border:1px solid var(--line-2); margin-bottom:5px}
  .rd-rate-row .rn{font-size:13.5px; font-weight:800; color:var(--ink); display:flex; align-items:center; gap:6px; min-width:0}
  .rd-rate-row .rv{font-size:14.5px; font-weight:800; color:var(--navy); font-variant-numeric:tabular-nums; white-space:nowrap}
  .rd-res-disc{font-size:12px; color:var(--ink-3); font-weight:600; line-height:1.6; margin:12px 0 0; padding-top:9px; border-top:1px solid var(--line-2); word-break:keep-all}
  /* guide */
  .rd-basis-card{background:linear-gradient(135deg,#f4f8ff,#fff); border:1px solid #d5e2ff; border-radius:16px; padding:16px 18px; margin-bottom:16px; box-shadow:var(--shadow)}
  .rd-basis-card h3{margin:0 0 5px; font-size:14.5px; font-weight:800; color:var(--navy); display:flex; align-items:center; gap:7px; flex-wrap:wrap}
  .rd-basis-card .eff{font-size:11.5px; font-weight:700; color:var(--teal); background:var(--teal-soft); border-radius:7px; padding:2px 8px; line-height:1.5}
  .rd-basis-card p{margin:0; font-size:13.5px; font-weight:600; color:var(--ink-2); line-height:1.65; word-break:keep-all}
  .rd-basis-card .disc{font-size:12.5px; color:var(--ink-3); margin-top:6px}
  .rd-search{display:flex; align-items:center; gap:8px; border:1.5px solid var(--line); border-radius:12px; padding:0 12px; background:#fff; height:48px; margin-bottom:10px}
  .rd-search:focus-within{border-color:var(--navy-2); outline:3px solid #bfdbfe; outline-offset:1px}
  .rd-search svg{flex:0 0 auto}
  .rd-search input{flex:1 1 auto; min-width:0; height:100%; border:0; outline:none; background:transparent; font-size:16px; font-weight:600; color:var(--ink)}
  .rd-search input::placeholder{color:#94a3b8; font-weight:500}
  .rd-cat-chips{display:flex; flex-wrap:wrap; gap:6px; margin-bottom:4px}
  @media (max-width:640px){
    .rd-cat-chips{flex-wrap:nowrap; overflow-x:auto; -webkit-overflow-scrolling:touch; scrollbar-width:none;
      padding:2px 1px 6px; touch-action:pan-x pan-y}
    .rd-cat-chips::-webkit-scrollbar{display:none}
    .rd-cat-chips .rd-chip{flex:0 0 auto; white-space:nowrap; padding:7px 11px; font-size:13px}
  }
  .rd-guide-meta{display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px}
  .rd-count{font-size:13px; font-weight:700; color:var(--ink-3)}
  .rd-mini-tools{display:flex; gap:6px}
  .rd-mini{appearance:none; cursor:pointer; font:inherit; font-size:12px; font-weight:800; color:var(--ink-3);
    background:#fff; border:1.5px solid var(--line); border-radius:999px; padding:5px 11px; line-height:1.35}
  .rd-mini:hover{color:var(--navy); border-color:#9fb3cf; background:#f8fafc}
  .rd-acc-list{display:flex; flex-direction:column; gap:10px}
  .rd-acc{background:#fff; border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); overflow:clip}
  .rd-acc.open{border-color:#c3d2e6; box-shadow:var(--shadow-hover)}
  .rd-acc-head{display:flex; align-items:center; gap:10px; width:100%; margin:0; padding:15px 18px; appearance:none;
    background:none; border:0; cursor:pointer; text-align:left; color:inherit; font:inherit; -webkit-tap-highlight-color:transparent; transition:background .16s}
  .rd-acc-head:hover{background:#f8fafc}
  .rd-acc-head:focus-visible{outline:3px solid #93c5fd; outline-offset:-3px}
  .rd-acc-main{flex:1 1 auto; min-width:0}
  .rd-acc-t{display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:16.5px; font-weight:800; letter-spacing:-.015em; line-height:1.4; color:var(--ink)}
  .rd-acc-tag{flex:0 0 auto; font-size:11.5px; font-weight:700; color:var(--teal); background:var(--teal-soft); border-radius:7px; padding:2px 8px; line-height:1.5}
  .rd-acc-sum{display:block; margin-top:3px; font-size:13px; font-weight:600; color:var(--ink-3); line-height:1.55; word-break:keep-all}
  .rd-acc-chev{flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; width:25px; height:25px; border-radius:50%;
    background:#eef2f8; color:#334155; font-size:0; line-height:1; transition:transform .22s ease, background .18s, color .18s}
  .rd-acc-chev:before{content:""; display:block; width:7px; height:7px; margin-top:-4px; border-right:2.2px solid currentColor; border-bottom:2.2px solid currentColor; transform:rotate(45deg)}
  .rd-acc.open .rd-acc-chev{transform:rotate(180deg); background:var(--navy); color:#fff}
  .rd-acc-body{display:none; padding:6px 18px 16px; border-top:1px solid var(--line-2)}
  .rd-acc.open .rd-acc-body{display:block}
  .rd-acc-body p{font-size:14px; line-height:1.75; color:var(--ink-2); font-weight:500; margin:10px 0; word-break:keep-all}
  .rd-acc-body ul{margin:8px 0; padding-left:19px}
  .rd-acc-body li{font-size:14px; line-height:1.7; color:var(--ink-2); font-weight:500; margin:4px 0; word-break:keep-all}
  .rd-tbl-wrap{overflow-x:auto; -webkit-overflow-scrolling:touch; margin:10px 0; border:1px solid var(--line-2); border-radius:12px}
  .rd-tbl-wrap table{border-collapse:collapse; width:100%; min-width:540px}
  .rd-tbl-wrap th{background:#f1f5f9; font-size:12.5px; font-weight:800; color:var(--ink-2); text-align:left; padding:9px 11px; border-bottom:1.5px solid var(--line); white-space:nowrap}
  .rd-tbl-wrap td{font-size:13px; font-weight:600; color:var(--ink-2); padding:9px 11px; border-bottom:1px solid var(--line-2); vertical-align:top; line-height:1.55; word-break:keep-all}
  .rd-tbl-wrap tr:last-child td{border-bottom:0}
  .rd-tbl-wrap td:first-child{font-weight:800; color:var(--ink); white-space:nowrap}
  .rd-note-box{font-size:13px; color:var(--ink-2); font-weight:600; background:#f6f8fc; border-left:3px solid var(--blue); border-radius:8px; padding:8px 11px; margin:8px 0; line-height:1.65; word-break:keep-all}
  .rd-basis-line{display:inline-block; font-size:12.5px; font-weight:700; color:var(--teal); background:var(--teal-soft); border-radius:8px; padding:6px 10px; margin-top:10px; line-height:1.5}
  .rd-guide-empty{padding:26px 14px; text-align:center; border:1px dashed var(--line); border-radius:14px; background:#f8fafc; color:var(--ink-3); font-size:13.5px; line-height:1.7}
  .rd-guide-empty b{display:block; font-size:15px; color:var(--ink-2); margin-bottom:2px}
  /* ===== 2차: 경쟁사 비교 ===== */
  .rd-stat-strip{display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; margin:0 0 12px}
  .rd-stat{background:#f5f8fc; border:1px solid var(--line); border-radius:12px; padding:10px 12px; min-width:0}
  .rd-stat span{display:block; font-size:11.5px; font-weight:700; color:var(--ink-3); line-height:1.4}
  .rd-stat b{display:block; font-size:clamp(17px,3vw,21px); font-weight:800; color:var(--ink); font-variant-numeric:tabular-nums; line-height:1.25; margin-top:2px; word-break:keep-all}
  .rd-stat small{display:block; font-size:11.5px; font-weight:600; color:var(--ink-3); line-height:1.4; margin-top:1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .rd-summary{font-size:14px; font-weight:600; color:var(--ink-2); line-height:1.7; background:#f5f8fc; border-left:3px solid var(--blue); border-radius:10px; padding:10px 13px; margin:0 0 12px; word-break:keep-all}
  .rd-summary b{font-weight:800; color:var(--ink)}
  .rd-peer-list{display:flex; flex-direction:column; gap:6px}
  .rd-peer-row{display:grid; grid-template-columns:26px minmax(78px,110px) minmax(0,1fr) 92px; gap:8px; align-items:center;
    padding:8px 10px; border:1px solid var(--line-2); border-radius:11px; background:#fff; font-size:13px; min-width:0}
  .rd-peer-row.top{background:#f0fdf9; border-color:#a7e5d8}
  .rd-peer-row.bottom{background:#fef2f2; border-color:#fecaca}
  .rd-peer-rank{font-weight:800; color:var(--ink-3); text-align:center; font-variant-numeric:tabular-nums}
  .rd-peer-name{font-weight:800; color:var(--ink); font-size:13.5px; line-height:1.3; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .rd-peer-name small{display:block; font-size:10.5px; font-weight:600; color:var(--ink-3)}
  .rd-peer-bar{position:relative; height:14px; background:#edf1f7; border-radius:7px; overflow:hidden; min-width:0}
  .rd-peer-bar i{display:block; height:100%; border-radius:7px; background:linear-gradient(90deg,var(--navy-2),#4f7ac7)}
  .rd-peer-row.top .rd-peer-bar i{background:linear-gradient(90deg,#0b6e7c,#2bb3a3)}
  .rd-peer-row.bottom .rd-peer-bar i{background:linear-gradient(90deg,#b42318,#ef4444)}
  .rd-peer-bar u{position:absolute; top:0; bottom:0; width:2px; background:#0f2246; opacity:.55}
  .rd-peer-val{text-align:right; font-weight:800; color:var(--ink); font-variant-numeric:tabular-nums; white-space:nowrap; line-height:1.3}
  .rd-peer-val small{display:block; font-size:11px; font-weight:700; color:var(--ink-3)}
  .rd-trend-grid{display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-top:4px}
  .rd-trend-col{background:#f8fafc; border:1px solid var(--line-2); border-radius:13px; padding:11px 12px; min-width:0}
  .rd-trend-col.good{background:#f0fdf9; border-color:#a7e5d8}
  .rd-trend-col.bad{background:#fef6f6; border-color:#fecaca}
  .rd-trend-col h4{margin:0 0 7px; font-size:13px; font-weight:800; color:var(--ink-2); display:flex; justify-content:space-between; align-items:baseline; gap:6px; line-height:1.4}
  .rd-trend-col h4 b{font-size:12px; color:var(--ink-3); font-weight:700}
  .rd-trend-item{display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px 8px; align-items:center; padding:6px 0; border-top:1px dashed rgba(148,163,184,.35)}
  .rd-trend-item:first-of-type{border-top:0}
  .rd-trend-name{font-size:13px; font-weight:800; color:var(--ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0}
  .rd-trend-val{grid-column:1; font-size:11.5px; font-weight:600; color:var(--ink-3); font-variant-numeric:tabular-nums; white-space:nowrap}
  .rd-trend-item > b{grid-column:2; grid-row:1 / span 2; font-size:13px; font-weight:800; font-variant-numeric:tabular-nums; white-space:nowrap; align-self:center}
  .rd-trend-item > b.up{color:#0b6e7c}
  .rd-trend-item > b.dn{color:#b42318}
  /* ===== 2차: 업무 캘린더 ===== */
  .rd-prog{background:#fff; border:1px solid var(--line); border-radius:14px; padding:14px 16px; margin-bottom:14px; box-shadow:var(--shadow)}
  .rd-prog-head{display:flex; justify-content:space-between; align-items:baseline; gap:10px; font-size:13.5px; font-weight:800; color:var(--ink-2); margin-bottom:8px}
  .rd-prog-head b{font-size:17px; color:var(--navy); font-variant-numeric:tabular-nums}
  .rd-prog-track{height:12px; border-radius:6px; background:#e8eef7; overflow:hidden}
  .rd-prog-track i{display:block; height:100%; background:linear-gradient(90deg,#0b6e7c,#2bb3a3); border-radius:6px; transition:width .25s ease}
  .rd-check-head{margin:2px 2px 8px}
  .rd-check-head h4{margin:0; font-size:15px; font-weight:800; color:var(--ink); line-height:1.45}
  .rd-check-head h4 span{font-size:12px; font-weight:700; color:var(--teal); background:var(--teal-soft); border-radius:6px; padding:1px 7px; margin-left:4px; white-space:nowrap}
  .rd-check-head p{margin:2px 0 0; font-size:12.5px; font-weight:600; color:var(--ink-3)}
  .rd-chk-list{display:flex; flex-direction:column; gap:6px}
  .rd-chk{display:flex; gap:10px; align-items:flex-start; padding:10px 12px; border:1px solid var(--line-2); border-radius:11px; background:#fff; cursor:pointer;
    font-size:13.5px; font-weight:600; color:var(--ink-2); line-height:1.55; word-break:keep-all; -webkit-tap-highlight-color:transparent}
  .rd-chk input{flex:0 0 auto; width:20px; height:20px; margin:1px 0 0; accent-color:#0f766e; cursor:pointer}
  .rd-chk.done{background:#f0fdf9; border-color:#a7e5d8; color:var(--ink-3); text-decoration:line-through}
  .rd-list-title{margin:4px 2px 8px; font-size:14px; font-weight:800; color:var(--ink); line-height:1.4}
  .rd-list-title b{font-size:12px; color:var(--ink-3); font-weight:700; margin-left:4px}
  .rd-sched-list{display:flex; flex-direction:column; gap:8px}
  .rd-sched{display:grid; grid-template-columns:62px minmax(0,1fr); gap:10px; padding:12px 13px; border:1px solid var(--line-2); border-radius:13px; background:#fff; min-width:0}
  .rd-sched.soon{border-color:#bfdbfe; background:#f8fbff; box-shadow:var(--shadow)}
  .rd-sched.past{opacity:.68; background:#f8fafc}
  .rd-sched-date{text-align:center; background:#eef4ff; border-radius:10px; padding:6px 4px; height:fit-content; align-self:start}
  .rd-sched-date b{display:block; font-size:17px; font-weight:800; color:var(--navy); line-height:1.2; font-variant-numeric:tabular-nums}
  .rd-sched-date.month-only{padding:6px 6px; max-width:92px}
  .rd-sched-date b.rd-sched-month{font-size:12px; line-height:1.3; white-space:normal; word-break:keep-all}
  .rd-sched-date span{display:block; font-size:11px; font-weight:700; color:var(--ink-3)}
  .rd-sched-date em{display:inline-block; margin-top:4px; font-style:normal; font-size:11px; font-weight:800; color:#fff; background:var(--navy); border-radius:6px; padding:1px 6px; white-space:nowrap}
  .rd-sched.soon .rd-sched-date em{background:#b45309}
  .rd-sched.past .rd-sched-date em{background:#64748b}
  .rd-sched-body{min-width:0}
  .rd-sched-kind{display:inline-block; font-size:11px; font-weight:800; color:var(--teal); background:var(--teal-soft); border-radius:6px; padding:1px 7px; margin:0 5px 3px 0; line-height:1.5}
  .rd-sched-kind.tent{color:#92400e; background:#fdf0d2}
  .rd-sched-t{font-size:14px; font-weight:800; color:var(--ink); line-height:1.45; word-break:keep-all}
  .rd-sched-d{font-size:12.5px; font-weight:600; color:var(--ink-2); line-height:1.6; margin:3px 0 0; word-break:keep-all; overflow-wrap:anywhere}
  .rd-sched-s{font-size:11.5px; font-weight:600; color:var(--ink-3); margin-top:4px; line-height:1.5; word-break:keep-all; overflow-wrap:anywhere}
  .rd-past-toggle{margin-top:10px; text-align:center}
  /* ===== 2차: 실무 아카데미 ===== */
  .rd-term-list{display:flex; flex-direction:column; gap:8px}
  .rd-term{background:#fff; border:1px solid var(--line-2); border-radius:13px; padding:12px 14px; min-width:0}
  .rd-term-h{display:flex; align-items:center; gap:7px; flex-wrap:wrap}
  .rd-term-h b{font-size:15px; font-weight:800; color:var(--ink); line-height:1.4; word-break:keep-all}
  .rd-term-h .ja{font-size:12px; font-weight:600; color:var(--ink-3)}
  .rd-term-tag{font-size:11px; font-weight:700; color:var(--teal); background:var(--teal-soft); border-radius:6px; padding:1px 7px; line-height:1.5; white-space:nowrap}
  .rd-term p{margin:5px 0 0; font-size:13px; font-weight:500; color:var(--ink-2); line-height:1.65; word-break:keep-all}
  .rd-term .rd-basis-line{margin-top:6px; font-size:11.5px; padding:3px 8px}
  .rd-case-sec{margin:10px 0 0}
  .rd-case-sec h5{font-size:12.5px; font-weight:800; color:var(--ink-3); margin:0 0 4px; letter-spacing:.01em}
  .rd-case-sec p, .rd-case-sec li{font-size:13.5px; line-height:1.7; color:var(--ink-2); font-weight:500; margin:0 0 4px; word-break:keep-all}
  .rd-case-sec ol{margin:0; padding-left:19px}
  .rd-quiz-top{display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:10px; font-size:13px; font-weight:800; color:var(--ink-2)}
  .rd-quiz-top b{color:var(--navy); font-size:14.5px; font-variant-numeric:tabular-nums}
  .rd-quiz-scen{font-size:13.5px; font-weight:600; color:var(--ink-2); background:#f5f8fc; border-left:3px solid var(--blue); border-radius:10px; padding:10px 13px; line-height:1.65; margin:0 0 12px; word-break:keep-all}
  .rd-quiz-q{font-size:16px; font-weight:800; color:var(--ink); line-height:1.55; margin:0 0 12px; word-break:keep-all}
  .rd-quiz-opts{display:flex; flex-direction:column; gap:8px}
  .rd-quiz-opt{appearance:none; display:flex; align-items:center; gap:10px; width:100%; text-align:left; cursor:pointer; background:#fff; border:1.5px solid var(--line); border-radius:12px;
    padding:12px 13px; font:inherit; font-size:14px; font-weight:700; color:var(--ink); line-height:1.5; word-break:keep-all; -webkit-tap-highlight-color:transparent}
  .rd-quiz-opt:hover:not([disabled]){border-color:#9fb3cf; background:#f8fafc}
  .rd-quiz-opt .k{flex:0 0 auto; width:24px; height:24px; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; background:#eef2f8; color:var(--ink-2); font-size:12.5px; font-weight:800}
  .rd-quiz-opt[disabled]{cursor:default}
  .rd-quiz-opt.correct{border-color:#0b6e7c; background:#f0fdf9}
  .rd-quiz-opt.correct .k{background:#0b6e7c; color:#fff}
  .rd-quiz-opt.wrong{border-color:#dc2626; background:#fef2f2}
  .rd-quiz-opt.wrong .k{background:#dc2626; color:#fff}
  .rd-quiz-opt.muted{opacity:.55}
  .rd-quiz-fb{margin-top:12px; border-radius:12px; padding:12px 14px; font-size:13.5px; line-height:1.7; font-weight:600; word-break:keep-all}
  .rd-quiz-fb.ok{background:#f0fdf9; border:1px solid #a7e5d8; color:#0f5132}
  .rd-quiz-fb.ng{background:#fef2f2; border:1px solid #fecaca; color:#7f1d1d}
  .rd-quiz-fb b{font-weight:800}
  .rd-quiz-fb .basis{display:inline-block; margin-top:8px; font-size:12px; font-weight:700; color:var(--teal); background:#fff; border-radius:7px; padding:4px 9px; border:1px solid #cfe9e4}
  .rd-quiz-fb .ans{display:block; margin-top:4px; font-weight:800}
  .rd-quiz-actions{display:flex; justify-content:flex-end; gap:8px; margin-top:12px}
  .rd-btn{appearance:none; cursor:pointer; border:0; border-radius:12px; background:var(--navy); color:#fff; font:inherit; font-size:14px; font-weight:800; padding:11px 18px; line-height:1.3; box-shadow:0 3px 10px rgba(18,38,78,.22); -webkit-tap-highlight-color:transparent}
  .rd-btn:hover{background:#17376e}
  .rd-btn:focus-visible{outline:3px solid #93c5fd; outline-offset:2px}
  .rd-btn.ghost{background:#fff; color:var(--navy); border:1.5px solid var(--line); box-shadow:none}
  .rd-quiz-result{text-align:center; padding:10px 4px 4px}
  .rd-quiz-result .score{font-size:clamp(34px,7vw,46px); font-weight:800; color:var(--navy); letter-spacing:-.03em; line-height:1.2; font-variant-numeric:tabular-nums}
  .rd-quiz-result .msg{font-size:14px; font-weight:600; color:var(--ink-2); line-height:1.7; margin:6px 0 12px; word-break:keep-all}
  .rd-quiz-review{text-align:left; background:#f8fafc; border:1px solid var(--line-2); border-radius:12px; padding:11px 13px; margin:0 0 12px}
  .rd-quiz-review h4{margin:0 0 6px; font-size:13px; font-weight:800; color:var(--ink-2)}
  .rd-quiz-review li{font-size:12.5px; font-weight:600; color:var(--ink-2); line-height:1.6; margin-bottom:6px; word-break:keep-all}
  .rd-quiz-review li b{color:var(--ink); font-weight:800}
  /* ① 리스크 레이더 (Risk Radar) */
  .rd-radar-updated{font-size:12px; font-weight:700; color:var(--ink-3); background:#eef2f8; border:1px solid var(--line-2); border-radius:999px; padding:4px 11px; white-space:nowrap; line-height:1.4}
  .rd-radar-state{margin:0; padding:18px 4px; font-size:14px; font-weight:600; color:var(--ink-3); text-align:center; line-height:1.6}
  .rd-radar-headline{margin:2px 0 12px; font-size:17px; font-weight:800; color:var(--ink); line-height:1.5; letter-spacing:-.015em; word-break:keep-all}
  .rd-radar-lines{list-style:none; margin:0 0 14px; padding:0; display:flex; flex-direction:column; gap:8px}
  .rd-radar-lines li{position:relative; padding:11px 13px 11px 30px; border-radius:12px; background:#f8fafc; border:1px solid var(--line-2); font-size:13.5px; font-weight:600; color:var(--ink-2); line-height:1.7; word-break:keep-all}
  .rd-radar-lines li:before{content:""; position:absolute; left:13px; top:19px; width:7px; height:7px; border-radius:50%; background:var(--teal)}
  .rd-radar-points{border-top:1px dashed var(--line); padding-top:13px; display:flex; flex-direction:column; gap:9px}
  .rd-radar-pt-h{font-size:13px; font-weight:800; color:var(--ink-3); letter-spacing:.01em}
  .rd-radar-pt{padding:11px 13px; border-radius:12px; background:linear-gradient(135deg,#f4f8ff,#fff); border:1px solid #d5e2ff}
  .rd-radar-pt .lbl{display:inline-block; font-size:11.5px; font-weight:800; color:var(--teal); background:var(--teal-soft); border-radius:7px; padding:2px 8px; line-height:1.5; margin-bottom:5px}
  .rd-radar-pt p{margin:0; font-size:13.5px; font-weight:600; color:var(--ink-2); line-height:1.7; word-break:keep-all}
  .rd-radar-pt .src{display:block; margin-top:5px; font-size:11.5px; font-weight:600; color:var(--ink-3); line-height:1.5; word-break:keep-all}
  .rd-radar-ind{display:grid; grid-template-columns:repeat(auto-fill,minmax(215px,1fr)); gap:10px}
  .rd-ind{background:#fff; border:1px solid var(--line); border-radius:14px; padding:12px 13px 11px; min-width:0; box-shadow:var(--shadow)}
  .rd-ind-top{display:flex; align-items:flex-start; justify-content:space-between; gap:6px}
  .rd-ind-l{font-size:12.5px; font-weight:800; color:var(--ink-2); line-height:1.4; word-break:keep-all; min-width:0}
  .rd-ind-dir{flex:0 0 auto; font-size:11px; font-weight:800; border-radius:999px; padding:2px 7px; line-height:1.5; white-space:nowrap; font-variant-numeric:tabular-nums}
  .rd-ind-dir.up{color:#b42318; background:#fee4e2}
  .rd-ind-dir.down{color:#0b6e7c; background:#dff5ef}
  .rd-ind-dir.flat{color:#475569; background:#eef2f8}
  .rd-ind-v{margin:6px 0 3px; font-size:clamp(22px,4.4vw,26px); font-weight:800; letter-spacing:-.03em; color:var(--navy); line-height:1.2; font-variant-numeric:tabular-nums; overflow-wrap:anywhere}
  .rd-ind-v small{font-size:12.5px; font-weight:700; color:var(--ink-3); margin-left:3px; letter-spacing:0}
  .rd-ind-note{font-size:12px; font-weight:600; color:var(--ink-2); line-height:1.55; word-break:keep-all}
  .rd-ind-meta{margin-top:6px; font-size:11px; font-weight:600; color:var(--ink-3); line-height:1.5; word-break:keep-all}
  .rd-reg-list, .rd-sector-list{display:flex; flex-direction:column; gap:10px}
  .rd-reg, .rd-sector{background:#fff; border:1px solid var(--line); border-radius:16px; padding:14px 16px; box-shadow:var(--shadow); min-width:0}
  .rd-reg-top{display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:5px}
  .rd-reg-org{font-size:12px; font-weight:800; color:var(--navy); background:#eef4ff; border:1px solid #d5e2ff; border-radius:7px; padding:1px 8px; line-height:1.6}
  .rd-reg-date{font-size:12px; font-weight:700; color:var(--ink-3); font-variant-numeric:tabular-nums}
  .rd-imp{display:inline-block; font-size:11px; font-weight:800; border-radius:999px; padding:2px 8px; line-height:1.5; white-space:nowrap}
  .rd-imp.high{color:#b42318; background:#fee4e2}
  .rd-imp.medium{color:#92400e; background:#fdf0d2}
  .rd-imp.low{color:#475569; background:#eef2f8}
  .rd-new{display:inline-flex; align-items:center; flex:0 0 auto; padding:1px 6px; border-radius:999px; background:#dc2626; color:#fff; font-size:10px; font-weight:900; letter-spacing:.04em; line-height:1.55; box-shadow:0 1px 3px rgba(220,38,38,.32)}
  .rd-reg-t, .rd-sector-t{margin:0 0 5px; font-size:15.5px; font-weight:800; color:var(--ink); line-height:1.45; letter-spacing:-.01em; word-break:keep-all}
  .rd-reg-s, .rd-sector-s{margin:0; font-size:13.5px; font-weight:500; color:var(--ink-2); line-height:1.72; word-break:keep-all}
  .rd-tag{display:inline-block; font-size:11.5px; font-weight:700; color:var(--teal); background:var(--teal-soft); border-radius:7px; padding:2px 8px; line-height:1.5}
  .rd-reg-foot, .rd-sector-foot{display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; margin-top:9px}
  .rd-reg-foot .src, .rd-sector-foot .src{font-size:11.5px; font-weight:600; color:var(--ink-3); line-height:1.5; word-break:keep-all; min-width:0}
  .rd-reg-foot a, .rd-sector-foot a{font-size:12px; font-weight:800; color:var(--navy-2); text-decoration:none; white-space:nowrap}
  .rd-reg-foot a:hover, .rd-sector-foot a:hover{text-decoration:underline}
  .rd-reg-foot a:focus-visible, .rd-sector-foot a:focus-visible{outline:3px solid #93c5fd; outline-offset:2px; border-radius:6px}
  .rd-sector-imp{margin-top:9px; padding:9px 11px; border-radius:11px; background:#f8fafc; border:1px solid var(--line-2); font-size:12.5px; font-weight:600; color:var(--ink-2); line-height:1.65; word-break:keep-all}
  .rd-sector-imp b{display:inline-block; margin-right:5px; color:var(--navy); font-weight:800}
  .rd-radar-note{margin:2px 0 0; font-size:12px; color:var(--ink-3); font-weight:600; line-height:1.6}
  /* responsive */
  @media (max-width:900px){
    .rd-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
    .rd-nav-grid, .rd-sim-grid{grid-template-columns:1fr}
    .rd-nav-out{position:static}
  }
  @media (max-width:860px){ .rd-in-grid{grid-template-columns:repeat(3,minmax(0,1fr))} }
  @media (max-width:760px){ .rd-opt-row{grid-template-columns:1fr; gap:14px} }
  @media (max-width:640px){
    .rd-head{padding:20px 17px 18px; border-radius:18px}
    .rd-lead{font-size:14px}
    .rd-zero{font-size:12.5px; padding:9px 11px}
    .rd-ver{font-size:11.5px}
    .rd-head .rd-seg button{padding:10px 11px; font-size:13.5px}
    .rd-topnav{gap:5px; margin-top:14px}
    .rd-arrow{width:28px; height:34px; font-size:19px; border-radius:10px}
    .rd-card{padding:17px 15px; border-radius:16px}
    .rd-h3{font-size:16.5px}
    .rd-sub{font-size:13px}
    .rd-in-grid{grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px}
    .rd-in-grid .rd-field:last-child{grid-column:1 / -1}
    .rd-in-grid2{gap:9px}
    .rd-flabel{font-size:12.5px}
    .rd-inwrap input{height:46px; font-size:16px; padding-left:9px; padding-right:35px}
    .rd-seg.rd-seg-sm button{padding:8px 10px; font-size:13px}
    .rd-subseg button{padding:9px 5px; font-size:12.5px; letter-spacing:-.02em; white-space:nowrap}
    .rd-base-badge{font-size:12px; padding:8px 10px; margin-bottom:10px}
    .rd-kpi{padding:15px 13px 13px; border-radius:15px}
    .rd-kpi .l{font-size:12.5px}
    .rd-kpi .v{font-size:clamp(23px,6.6vw,30px)}
    .rd-kpi .f{font-size:11.5px}
    .rd-grow{grid-template-columns:74px minmax(0,1.15fr) 52px minmax(0,1.15fr); gap:6px; padding:7px 7px; font-size:12.5px}
    .rd-grow.rd-ghead{padding:0 7px; font-size:11px}
    .rd-gname{font-size:13px; gap:5px}
    .rd-gval small{font-size:11px}
    .rd-grate{font-size:12.5px}
    .rd-sim-out{padding:13px 12px}
    .rd-cmp{gap:7px}
    .rd-cmp-cell{padding:9px 10px}
    .rd-cmp-cell .k{font-size:11.5px}
    .rd-cmp-cell .rd-cmpv{font-size:19px}
    .rd-chip{padding:8px 11px; font-size:13px}
    .rd-nav-out{padding:15px 13px 14px}
    .rd-res-grade b{font-size:18px}
    .rd-acc-head{padding:14px 14px}
    .rd-acc-t{font-size:15.5px}
    .rd-acc-sum{font-size:12.5px}
    .rd-acc-body{padding:4px 13px 14px}
    .rd-acc-body p, .rd-acc-body li{font-size:13.5px}
    .rd-basis-card{padding:14px 15px}
    .rd-search{height:48px; padding:0 10px}
    .rd-search input{font-size:16px}
    .rd-stat-strip{grid-template-columns:repeat(2,minmax(0,1fr))}
    .rd-peer-row{grid-template-columns:22px minmax(66px,86px) minmax(0,1fr) 74px; gap:6px; padding:7px 7px; font-size:12px}
    .rd-peer-name{font-size:12.5px}
    .rd-peer-name small{display:none}
    .rd-peer-val small{font-size:10.5px}
    .rd-trend-grid{grid-template-columns:1fr}
    .rd-sched{grid-template-columns:54px minmax(0,1fr); gap:8px; padding:10px 10px}
    .rd-sched-date b{font-size:15px}
    .rd-sched-t{font-size:13.5px}
    .rd-quiz-q{font-size:15px}
    .rd-quiz-opt{font-size:13.5px; padding:11px 11px}
    .rd-term{padding:11px 12px}
    .rd-radar-headline{font-size:15.5px}
    .rd-radar-lines li{font-size:13px; padding:10px 11px 10px 26px}
    .rd-radar-lines li:before{left:11px; top:17px; width:6px; height:6px}
    .rd-radar-pt p{font-size:13px}
    .rd-radar-ind{grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:8px}
    .rd-ind{padding:10px 10px 9px; border-radius:12px}
    .rd-ind-l{font-size:12px}
    .rd-ind-v{font-size:20px}
    .rd-ind-v small{font-size:11.5px}
    .rd-ind-note{font-size:11.5px}
    .rd-ind-meta{font-size:10.5px}
    .rd-reg, .rd-sector{padding:12px 12px; border-radius:14px}
    .rd-reg-t, .rd-sector-t{font-size:14.5px}
    .rd-reg-s, .rd-sector-s{font-size:13px}
    .rd-radar-updated{font-size:11.5px; padding:3px 9px}
  }
  @media (max-width:360px){
    .rd-kpi .v{font-size:22px}
    .rd-kpi .l{font-size:12px}
    .rd-grow{grid-template-columns:68px minmax(0,1.1fr) 46px minmax(0,1.1fr); gap:5px}
    .rd-gname{font-size:12.5px}
    .rd-subseg button{font-size:11.5px; padding:8px 3px; letter-spacing:-.03em}
    .rd-pf-aged .rd-seg button{font-size:12px; padding:7px 7px}
  }
  /* 日本語: keep-all 規則で長い日本語文が改行されずはみ出すのを防ぐ */
  html[lang="ja"] .rd, html[lang="ja"] .rd *{word-break:normal; overflow-wrap:anywhere}
  `;

  function injectCSS() {
    if (document.getElementById('risk-desk-css')) return;
    var st = document.createElement('style');
    st.id = 'risk-desk-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* =========================================================
     8. 스켈레톤
     ========================================================= */
  function gradeField(g) {
    var t = T();
    return '<label class="rd-field" for="rd-bal-' + g.key + '">' +
      '<span class="rd-flabel"><i class="rd-gdot" style="background:' + g.color + '" aria-hidden="true"></i>' + esc(gName(g)) + '</span>' +
      '<span class="rd-inwrap"><input id="rd-bal-' + g.key + '" type="number" inputmode="decimal" min="0" step="any" data-bal="' + g.key + '" value="' + esc(String(state.bal[g.key])) + '" aria-label="' + esc(gName(g)) + ' ' + esc(t.unit) + '"><span class="rd-unit">' + esc(t.unit) + '</span></span>' +
      '</label>';
  }

  function buildSkeleton() {
    var t = T();
    var radar =
      '<div class="rd-seg rd-seg-sm rd-subseg" role="group" aria-label="' + esc(t.radarSubAria) + '">' +
        '<button type="button" data-radar-view="brief">' + esc(t.radarViewBrief) + '</button>' +
        '<button type="button" data-radar-view="press">' + esc(t.radarViewPress) + '</button>' +
      '</div>' +
      '<div class="rd-subpanel" data-radar-panel="brief"><div data-radar-brief><section class="rd-card"><p class="rd-radar-state">' + esc(t.radarLoading) + '</p></section></div></div>' +
      '<div class="rd-subpanel" data-radar-panel="press" hidden><div data-radar-press><section class="rd-card"><p class="rd-radar-state">' + esc(t.radarLoading) + '</p></section></div></div>';

    var calc =
      '<div class="rd-seg rd-seg-sm rd-subseg" role="group" aria-label="' + esc(t.calcSubAria) + '">' +
        '<button type="button" data-calc-view="balance">' + esc(t.calcSub1) + '</button>' +
        '<button type="button" data-calc-view="sim">' + esc(t.calcSub2) + '</button>' +
      '</div>' +
      '<div class="rd-subpanel" data-calc-panel="balance">' +
      '<section class="rd-card" aria-labelledby="rd-in-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-in-title"><span class="rd-num">1</span>' + esc(t.inTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.inSub) + '</p></div>' +
        '<div class="rd-presets" role="group" aria-label="' + esc(t.presets) + '"><span class="lbl">' + esc(t.presets) + '</span>' +
        '<button type="button" data-preset="standard">' + esc(t.presetStandard) + '</button>' +
        '<button type="button" data-preset="pf">' + esc(t.presetPF) + '</button>' +
        '<button type="button" data-preset="reset">' + esc(t.presetReset) + '</button></div></div>' +
        '<div class="rd-in-grid">' + GRADES.map(gradeField).join('') + '</div>' +
        '<div class="rd-in-grid2">' +
          '<label class="rd-field" for="rd-overdue"><span class="rd-flabel">' + esc(t.overdue) + '</span>' +
          '<span class="rd-inwrap"><input id="rd-overdue" type="number" inputmode="decimal" min="0" step="any" data-field="overdue" value="' + esc(String(state.overdue)) + '" aria-label="' + esc(t.overdue) + ' ' + esc(t.unit) + '"><span class="rd-unit">' + esc(t.unit) + '</span></span></label>' +
          '<label class="rd-field" for="rd-provision"><span class="rd-flabel">' + esc(t.provision) + '</span>' +
          '<span class="rd-inwrap"><input id="rd-provision" type="number" inputmode="decimal" min="0" step="any" data-field="provision" value="' + esc(String(state.provision)) + '" aria-label="' + esc(t.provision) + ' ' + esc(t.unit) + '"><span class="rd-unit">' + esc(t.unit) + '</span></span></label>' +
        '</div>' +
        '<div class="rd-opt-row">' +
          '<div class="rd-opt"><div class="rd-opt-label">' + esc(t.assetLabel) + '</div>' +
            '<div class="rd-seg rd-seg-sm" role="group" aria-label="' + esc(t.assetLabel) + '">' +
              '<button type="button" data-asset="general">' + esc(t.assetGeneral) + '</button>' +
              '<button type="button" data-asset="corporate">' + esc(t.assetCorp) + '</button>' +
              '<button type="button" data-asset="pf">' + esc(t.assetPF) + '</button>' +
            '</div>' +
            '<div class="rd-pf-aged" data-pf-aged-wrap><div class="rd-opt-label">' + esc(t.pfAgedLabel) + '</div>' +
              '<div class="rd-seg rd-seg-sm" role="group" aria-label="' + esc(t.pfAgedLabel) + '">' +
                '<button type="button" data-pfaged="0">' + esc(t.pfFresh) + '</button>' +
                '<button type="button" data-pfaged="1">' + esc(t.pfAged) + '</button>' +
              '</div></div>' +
            '<p class="rd-hint" data-rate-preview></p>' +
            '<p class="rd-hint rd-warn" data-asset-note hidden></p>' +
          '</div>' +
          '<div class="rd-opt"><div class="rd-opt-label">' + esc(t.multiLabel) + '</div>' +
            '<div class="rd-seg rd-seg-sm" role="group" aria-label="' + esc(t.multiLabel) + '">' +
              '<button type="button" data-multi="none">' + esc(t.multiNone) + '</button>' +
              '<button type="button" data-multi="m56">' + esc(t.multi56) + '</button>' +
              '<button type="button" data-multi="m7">' + esc(t.multi7) + '</button>' +
            '</div>' +
            '<p class="rd-hint">' + esc(t.multiHint) + '</p>' +
            '<p class="rd-hint rd-warn" data-multi-note hidden></p>' +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="rd-kpis" data-kpis aria-label="' + esc(t.inTitle) + '"></section>' +
      '<section class="rd-card" aria-labelledby="rd-chart-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-chart-title">' + esc(t.chartTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.chartSub) + '</p></div></div>' +
        '<div data-chart></div>' +
      '</section>' +
      '</div>' +
      '<div class="rd-subpanel" data-calc-panel="sim" hidden>' +
      '<div class="rd-base-badge" data-base-summary role="note"></div>' +
      '<section class="rd-card" aria-labelledby="rd-sim-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-sim-title"><span class="rd-num">2</span>' + esc(t.simTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.simSub) + '</p></div></div>' +
        '<div class="rd-seg rd-seg-sm rd-sim-seg" role="group" aria-label="' + esc(t.simTitle) + '">' +
          '<button type="button" data-scenario="cleanup">' + esc(t.simCleanup) + '</button>' +
          '<button type="button" data-scenario="target">' + esc(t.simTarget) + '</button>' +
          '<button type="button" data-scenario="downgrade">' + esc(t.simDown) + '</button>' +
        '</div>' +
        '<div data-sim-body></div>' +
      '</section>' +
      '</div>' +
      '<p class="rd-foot">' + esc(t.foot) + '</p>';

    var guide =
      '<div class="rd-seg rd-seg-sm rd-subseg" role="group" aria-label="' + esc(t.guideSubAria) + '">' +
        '<button type="button" data-guide-view="nav">' + esc(t.guideSubA) + '</button>' +
        '<button type="button" data-guide-view="search">' + esc(t.guideSubB) + '</button>' +
      '</div>' +
      '<section class="rd-basis-card" data-guide-basis></section>' +
      '<div class="rd-subpanel" data-guide-panel="nav"><div data-nav></div></div>' +
      '<div class="rd-subpanel" data-guide-panel="search" hidden>' +
      '<section class="rd-card" aria-labelledby="rd-guide-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-guide-title"><span class="rd-num">B</span>' + esc(t.guideSearchTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.guideSearchSub) + '</p></div></div>' +
        '<div class="rd-search">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#475569" stroke-width="2.4" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
          '<input id="rd-guide-search" type="search" placeholder="' + esc(t.guideSearchPh) + '" aria-label="' + esc(t.guideSearchAria) + '" value="' + esc(state.guideQuery) + '" autocomplete="off">' +
        '</div>' +
        '<div class="rd-cat-chips" role="group" aria-label="' + esc(t.guideCatsAria) + '" data-guide-cats></div>' +
        '<div class="rd-guide-meta"><span class="rd-count" data-guide-count></span>' +
          '<div class="rd-mini-tools"><button type="button" class="rd-mini" data-guide-all="open">' + esc(t.guideOpenAll) + '</button>' +
          '<button type="button" class="rd-mini" data-guide-all="close">' + esc(t.guideCloseAll) + '</button></div></div>' +
        '<div class="rd-acc-list" data-guide-list></div>' +
      '</section>' +
      '</div>';

    var calendar =
      '<div class="rd-seg rd-seg-sm rd-subseg" role="group" aria-label="' + esc(t.calSubAria) + '">' +
        '<button type="button" data-cal-view="sched">' + esc(t.calViewSched) + '</button>' +
        '<button type="button" data-cal-view="check">' + esc(t.calViewCheck) + '</button>' +
      '</div>' +
      '<div class="rd-subpanel" data-cal-panel="check">' +
        '<section class="rd-card" aria-labelledby="rd-check-title">' +
          '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-check-title">' + esc(t.checkTitle) + '</h3>' +
          '<p class="rd-sub">' + esc(t.checkSub) + '</p></div>' +
          '<button type="button" class="rd-mini" data-check-reset>' + esc(t.checkReset) + '</button></div>' +
          '<div data-check-body></div>' +
        '</section>' +
      '</div>' +
      '<div class="rd-subpanel" data-cal-panel="sched" hidden>' +
        '<section class="rd-card" aria-labelledby="rd-sched-title">' +
          '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-sched-title">' + esc(t.schedTitle) + '</h3>' +
          '<p class="rd-sub">' + esc(t.schedSub) + '</p></div></div>' +
          '<div class="rd-cat-chips" role="group" aria-label="' + esc(t.schedKindAria) + '" data-sched-kinds></div>' +
          '<div data-sched-body></div>' +
        '</section>' +
      '</div>';

    var academy =
      '<div class="rd-seg rd-seg-sm rd-subseg" role="group" aria-label="' + esc(t.acadSubAria) + '">' +
        '<button type="button" data-acad-view="terms">' + esc(t.acadViewTerms) + '</button>' +
        '<button type="button" data-acad-view="cases">' + esc(t.acadViewCases) + '</button>' +
        '<button type="button" data-acad-view="quiz">' + esc(t.acadViewQuiz) + '</button>' +
      '</div>' +
      '<div class="rd-subpanel" data-acad-panel="terms">' +
        '<section class="rd-card" aria-labelledby="rd-term-title">' +
          '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-term-title">' + esc(t.termTitle) + '</h3>' +
          '<p class="rd-sub">' + esc(t.termSub) + '</p></div></div>' +
          '<div class="rd-search">' +
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#475569" stroke-width="2.4" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
            '<input id="rd-term-search" type="search" placeholder="' + esc(t.termPh) + '" aria-label="' + esc(t.termAria) + '" value="' + esc(state.termQuery) + '" autocomplete="off" data-term-search>' +
          '</div>' +
          '<div class="rd-cat-chips" role="group" aria-label="' + esc(t.termCatsAria) + '" data-term-cats></div>' +
          '<div class="rd-guide-meta"><span class="rd-count" data-term-count></span></div>' +
          '<div class="rd-term-list" data-term-list></div>' +
        '</section>' +
      '</div>' +
      '<div class="rd-subpanel" data-acad-panel="cases" hidden>' +
        '<div class="rd-seg rd-seg-sm rd-subseg" role="group" aria-label="' + esc(t.caseViewAria) + '">' +
          '<button type="button" data-case-view="cases">' + esc(t.caseViewCases) + '</button>' +
          '<button type="button" data-case-view="inspect">' + esc(t.caseViewInspect) + '</button>' +
        '</div>' +
        '<div class="rd-subpanel" data-case-panel="cases">' +
          '<section class="rd-card" aria-labelledby="rd-case-title">' +
            '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-case-title">' + esc(t.caseTitle) + '</h3>' +
            '<p class="rd-sub">' + esc(t.caseSub) + '</p></div></div>' +
            '<div class="rd-cat-chips" role="group" aria-label="' + esc(t.caseCatAria) + '" data-case-cats></div>' +
            '<div class="rd-guide-meta"><span class="rd-count" data-case-count></span></div>' +
            '<div class="rd-acc-list" data-case-list></div>' +
          '</section>' +
        '</div>' +
        '<div class="rd-subpanel" data-case-panel="inspect" hidden>' +
          '<section class="rd-card" aria-labelledby="rd-inspect-title">' +
            '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-inspect-title">' + esc(t.inspectTitle) + '</h3>' +
            '<p class="rd-sub">' + esc(t.inspectSub) + '</p></div>' +
            '<button type="button" class="rd-mini" data-inspect-reset>' + esc(t.inspectReset) + '</button></div>' +
            '<div data-inspect-body></div>' +
          '</section>' +
        '</div>' +
      '</div>' +
      '<div class="rd-subpanel" data-acad-panel="quiz" hidden>' +
        '<section class="rd-card" aria-labelledby="rd-quiz-title">' +
          '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-quiz-title">' + esc(t.quizTitle) + '</h3>' +
          '<p class="rd-sub">' + esc(t.quizSub) + '</p></div></div>' +
          '<div data-quiz-body></div>' +
        '</section>' +
      '</div>';

    return '<div class="rd">' +
      '<div class="rd-head">' +
        '<div class="rd-head-top"><h2 class="rd-title">' + esc(t.title) + ' <span class="rd-badge">' + esc(t.badge) + '</span></h2>' +
        '<span class="rd-ver">' + esc(t.ver) + '</span></div>' +
        '<p class="rd-lead">' + esc(t.lead) + '</p>' +
        '<div class="rd-zero" role="note">🔒 <span><b>' + esc(t.zeroB) + '</b> — <span data-zero-t>' + esc(t.zeroT) + '</span></span></div>' +
        '<div class="rd-regime" role="group" aria-label="' + esc(t.regimeAria) + '">' +
          '<button type="button" data-regime="fss" aria-pressed="true">' + esc(t.regimeFss) + '</button>' +
          '<button type="button" data-regime="ifrs9" aria-pressed="false">' + esc(t.regimeIfrs) + '</button>' +
        '</div>' +
        '<div class="rd-fss-nav" data-fss-nav>' +
        '<div class="rd-topnav">' +
          '<button type="button" class="rd-arrow rd-arrow-prev" data-sub-nav="prev" aria-label="' + esc(t.segPrevAria) + '" disabled>‹</button>' +
          '<div class="rd-topseg">' +
            '<div class="rd-seg" role="group" aria-label="' + esc(t.subAria) + '">' +
              '<button type="button" data-sub="radar">' + esc(t.subRadar) + '</button>' +
              '<button type="button" data-sub="calc">' + esc(t.subCalc) + '</button>' +
              '<button type="button" data-sub="guide">' + esc(t.subGuide) + '</button>' +
              '<button type="button" data-sub="calendar">' + esc(t.subCalendar) + '</button>' +
              '<button type="button" data-sub="academy">' + esc(t.subAcademy) + '</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="rd-arrow rd-arrow-next" data-sub-nav="next" aria-label="' + esc(t.segNextAria) + '" disabled>›</button>' +
        '</div>' +
        '<div class="rd-dots" role="group" aria-label="' + esc(t.subAria) + '">' +
          '<button type="button" data-sub-dot="radar" aria-label="' + esc(t.subRadar) + '" aria-pressed="false"><i></i></button>' +
          '<button type="button" data-sub-dot="calc" aria-label="' + esc(t.subCalc) + '" aria-pressed="false"><i></i></button>' +
          '<button type="button" data-sub-dot="guide" aria-label="' + esc(t.subGuide) + '" aria-pressed="false"><i></i></button>' +
          '<button type="button" data-sub-dot="calendar" aria-label="' + esc(t.subCalendar) + '" aria-pressed="false"><i></i></button>' +
          '<button type="button" data-sub-dot="academy" aria-label="' + esc(t.subAcademy) + '" aria-pressed="false"><i></i></button>' +
        '</div>' +
        '</div>' +
        '<div class="rd-ifrs-nav" id="rd-ifrs-nav" hidden></div>' +
      '</div>' +
      '<div class="rd-ifrs-host" id="rd-ifrs-host" hidden></div>' +
      '<div class="rd-panel" data-panel="radar">' + radar + '</div>' +
      '<div class="rd-panel" data-panel="calc">' + calc + '</div>' +
      '<div class="rd-panel" data-panel="guide" hidden>' + guide + '</div>' +
      '<div class="rd-panel" data-panel="calendar" hidden>' + calendar + '</div>' +
      '<div class="rd-panel" data-panel="academy" hidden>' + academy + '</div>' +
    '</div>';
  }

  /* =========================================================
     9. 계산기 렌더
     ========================================================= */
  function syncBaseInputs() {
    var r = state.root;
    if (!r) return;
    r.querySelectorAll('[data-bal]').forEach(function (inp) { inp.value = String(state.bal[inp.dataset.bal]); });
    r.querySelectorAll('[data-field]').forEach(function (inp) { inp.value = String(state[inp.dataset.field]); });
  }

  function syncBaseControls() {
    var r = state.root;
    if (!r) return;
    var t = T();
    r.querySelectorAll('[data-asset]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.asset === state.assetType ? 'true' : 'false'); });
    r.querySelectorAll('[data-multi]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.multi === state.multi ? 'true' : 'false'); });
    r.querySelectorAll('[data-pfaged]').forEach(function (b) { b.setAttribute('aria-pressed', (b.dataset.pfaged === '1') === !!state.pfAged ? 'true' : 'false'); });
    var wrap = r.querySelector('[data-pf-aged-wrap]');
    if (wrap) wrap.hidden = state.assetType !== 'pf';
    var rp = r.querySelector('[data-rate-preview]');
    if (rp) rp.textContent = t.ratePreview + ': ' + effRates().map(rateStr).join(' · ');
    var an = r.querySelector('[data-asset-note]');
    if (an) {
      if (state.assetType === 'pf') { an.hidden = false; an.textContent = t.assetNotePF; }
      else if (state.assetType === 'corporate') { an.hidden = false; an.textContent = t.assetNoteCorp; }
      else { an.hidden = true; an.textContent = ''; }
    }
    var mn = r.querySelector('[data-multi-note]');
    if (mn) {
      if (state.multi !== 'none' && state.assetType !== 'general') { mn.hidden = false; mn.textContent = t.multiNoteNotGeneral; }
      else if (state.multi !== 'none') { mn.hidden = false; mn.textContent = t.multiNoteOn; }
      else { mn.hidden = true; mn.textContent = ''; }
    }
  }

  function kpiCard(cls, label, value, small, foot) {
    return '<div class="rd-kpi ' + cls + '"><div class="l">' + esc(label) + '</div>' +
      '<div class="v">' + value + (small ? '<small>' + esc(small) + '</small>' : '') + '</div>' +
      '<div class="f">' + foot + '</div></div>';
  }
  function footWithB(tpl, v) {
    var parts = String(tpl).split('{v}');
    return esc(parts[0] || '') + '<b>' + esc(v) + '</b>' + esc(parts[1] || '');
  }

  function renderKpis(base) {
    var box = state.root.querySelector('[data-kpis]');
    if (!box) return;
    var t = T();
    if (base.total <= 0) {
      box.innerHTML = ['kpiTotal', 'kpiNpl', 'kpiSub', 'kpiDelinq', 'kpiMin', 'kpiCov'].map(function (k) {
        var label = t[k];
        return '<div class="rd-kpi"><div class="l">' + esc(label) + '</div><div class="v">–</div><div class="f">' + esc(t.emptyHint) + '</div></div>';
      }).join('');
      return;
    }
    var gapTxt = base.gap >= 0 ? tp(t.surplus, { v: wonAmt(base.gap) }) : tp(t.shortfall, { v: wonAmt(Math.abs(base.gap)) });
    var covCls = base.gap < 0 ? 'bad' : (base.coverage >= 1 ? 'ok' : 'warn');
    var nplCls = base.npl >= 0.10 ? 'bad' : (base.npl >= 0.05 ? 'warn' : 'ok');
    var html = '';
    html += kpiCard('', t.kpiTotal, esc(fmtAmt(base.total)), t.unit, esc(t.kpiTotalF));
    html += kpiCard(nplCls, t.kpiNpl, esc(fmt(base.npl * 100, 1)), '%', footWithB(t.kpiNplF, wonAmt(base.npe)));
    html += kpiCard('warn', t.kpiSub, esc(fmt(base.subRatio * 100, 1)), '%', footWithB(t.kpiSubF, wonAmt(base.sub)));
    html += kpiCard('warn', t.kpiDelinq, esc(fmt(base.delinqRatio * 100, 1)), '%', esc(tp(t.kpiDelinqF, { v: wonAmt(base.overdue) })));
    html += kpiCard(base.gap < 0 ? 'bad' : 'ok', t.kpiMin, esc(fmtAmt(base.minProv)), t.unit, esc(tp(t.kpiMinF, { gap: gapTxt })));
    html += kpiCard(covCls, t.kpiCov, esc(fmt(base.coverage * 100, 1)), '%', esc(tp(t.kpiCovF, { v: pctStr(base.holdVsMin) })));
    box.innerHTML = html;
  }

  function stackBar(total, items, label) {
    var t = T();
    if (total <= 0) return '';
    var segs = items.map(function (it) {
      var ratio = it.value / total;
      if (ratio <= 0) return '';
      var w = (ratio * 100).toFixed(2);
      var txt = ratio >= 0.07 ? esc(fmt(ratio * 100, 0) + '%') : '';
      return '<i style="width:' + w + '%;background:' + it.color + '" aria-label="' + esc(it.name + ' ' + fmt(ratio * 100, 1) + '%') + '" title="' + esc(it.name + ' ' + fmtAmt(it.value) + t.unit + ' (' + fmt(ratio * 100, 1) + '%)') + '">' + txt + '</i>';
    }).join('');
    return '<div class="rd-stack" role="img" aria-label="' + esc(label) + '">' + segs + '</div>';
  }

  function renderChart(base) {
    var box = state.root.querySelector('[data-chart]');
    if (!box) return;
    var t = T();
    if (base.total <= 0) {
      box.innerHTML = '<p class="rd-empty">' + esc(t.emptyHint) + '</p>';
      return;
    }
    var loanItems = GRADES.map(function (g, i) { return { name: gName(g), value: base.b[i], color: g.color }; });
    var provItems = GRADES.map(function (g, i) { return { name: gName(g), value: base.prov[i], color: g.color }; });
    var rows = GRADES.map(function (g, i) {
      var bShare = base.total > 0 ? base.b[i] / base.total : 0;
      var pShare = base.minProv > 0 ? base.prov[i] / base.minProv : 0;
      return '<div class="rd-grow">' +
        '<span class="rd-gname"><i class="rd-gdot" style="background:' + g.color + '" aria-hidden="true"></i>' + esc(gName(g)) + '</span>' +
        '<span class="rd-gval">' + esc(wonAmt(base.b[i])) + '<small>' + esc(fmt(bShare * 100, 1)) + '%</small></span>' +
        '<span class="rd-grate">' + esc(rateStr(base.rates[i])) + '</span>' +
        '<span class="rd-gval">' + esc(wonAmt(base.prov[i])) + '<small>' + esc(fmt(pShare * 100, 1)) + '%</small></span>' +
      '</div>';
    }).join('');
    box.innerHTML =
      '<div class="rd-bars">' +
        '<div><div class="rd-bar-head"><span>' + esc(t.chartLoans) + '</span><b>' + esc(wonAmt(base.total)) + '</b></div>' +
        stackBar(base.total, loanItems, t.chartLoans) + '</div>' +
        '<div><div class="rd-bar-head"><span>' + esc(t.chartProv) + '</span><b>' + esc(wonAmt(base.minProv)) + '</b></div>' +
        stackBar(base.minProv, provItems, t.chartProv) + '</div>' +
      '</div>' +
      '<div class="rd-glist" role="table" aria-label="' + esc(t.chartTitle) + '">' +
        '<div class="rd-grow rd-ghead" role="row"><span>' + esc(t.colGrade) + '</span><span style="text-align:right">' + esc(t.colBal) + '</span><span style="text-align:center">' + esc(t.colRate) + '</span><span style="text-align:right">' + esc(t.colProv) + '</span></div>' +
        rows +
      '</div>';
  }

  function updateCalc() {
    if (!state.root) return;
    var base = computeBase();
    syncBaseControls();
    renderKpis(base);
    renderChart(base);
    renderBaseSummary(base);
    updateSimOut();
  }

  /* 시나리오·역산 화면 상단의 한 줄 기준 요약 배지 */
  function renderBaseSummary(base) {
    var host = state.root && state.root.querySelector('[data-base-summary]');
    if (!host) return;
    var t = T();
    var npl = base.total > 0 ? fmt(base.npl * 100, 1) + '%' : '–';
    host.innerHTML = '<b>' + esc(t.sumPrefix) + '</b> ' +
      esc(t.kpiTotal + ' ' + fmtAmt(base.total) + t.sumUnit) + ' · ' +
      esc('NPL ' + npl) + ' · ' +
      esc(t.sumMin + ' ' + fmtAmt(base.minProv) + t.sumUnit);
  }

  /* =========================================================
     10. 시뮬레이터
     ========================================================= */
  var SIM_INPUTS = {
    cleanupAmount: ['cleanup', 'amount'],
    cleanupSaleRate: ['cleanup', 'saleRate'],
    targetNpl: ['target', 'npl'],
    targetSaleRate: ['target', 'saleRate'],
    downNAmt: ['downgrade', 'nAmt'],
    downWAmt: ['downgrade', 'wAmt']
  };

  function simNumField(label, key, value, unit, aria) {
    return '<label class="rd-field" for="rd-sim-' + key + '"><span class="rd-flabel">' + esc(label) + '</span>' +
      '<span class="rd-inwrap"><input id="rd-sim-' + key + '" type="number" inputmode="decimal" min="0" step="any" data-sim="' + key + '" value="' + esc(String(value)) + '" aria-label="' + esc(aria || label) + '"><span class="rd-unit">' + esc(unit) + '</span></span></label>';
  }

  function renderSim() {
    var box = state.root && state.root.querySelector('[data-sim-body]');
    if (!box) return;
    var t = T();
    state.root.querySelectorAll('[data-scenario]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.scenario === state.scenario ? 'true' : 'false');
    });
    var inp = '', outNote = '';
    if (state.scenario === 'cleanup') {
      var g = state.cleanup.grade;
      var opts = [
        ['prorata', t.cleanProrata], ['fixed', t.downFixed], ['doubtful', t.downDoubt], ['loss', gName(GRADES[4])]
      ];
      inp =
        '<div class="rd-opt-label">' + esc(t.cleanTarget) + '</div>' +
        '<div class="rd-chips" style="margin-bottom:12px">' + opts.map(function (o) {
          return '<button type="button" class="rd-chip" data-clean-grade="' + o[0] + '" aria-pressed="' + (g === o[0] ? 'true' : 'false') + '">' + esc(o[1]) + '</button>';
        }).join('') + '</div>' +
        '<div class="rd-in-grid2">' +
          simNumField(t.cleanAmt, 'cleanupAmount', state.cleanup.amount, t.unit, t.cleanAmt) +
          simNumField(t.cleanRate, 'cleanupSaleRate', state.cleanup.saleRate, '%', t.cleanRate) +
        '</div>' +
        '<p class="rd-hint">' + esc(t.cleanHint) + '</p>';
      outNote = t.cleanNote;
    } else if (state.scenario === 'target') {
      inp =
        '<div class="rd-in-grid2">' +
          simNumField(t.targetNpl, 'targetNpl', state.target.npl, '%', t.targetNpl) +
          simNumField(t.targetRate, 'targetSaleRate', state.target.saleRate, '%', t.targetRate) +
        '</div>' +
        '<p class="rd-hint">' + esc(t.targetNote) + '</p>';
      outNote = t.targetFormula;
    } else {
      inp =
        '<div class="rd-in-grid2">' +
          simNumField(t.downN, 'downNAmt', state.downgrade.nAmt, t.unit, t.downN) +
          simNumField(t.downW, 'downWAmt', state.downgrade.wAmt, t.unit, t.downW) +
        '</div>' +
        '<div class="rd-opt-row" style="padding-top:0; border-top:0; margin-top:10px">' +
          '<div class="rd-opt"><div class="rd-opt-label">' + esc(t.downN) + ' → ' + esc(t.downTo) + '</div>' +
            '<div class="rd-seg rd-seg-sm" role="group"><button type="button" data-down-to="n" data-val="fixed" aria-pressed="' + (state.downgrade.nTo === 'fixed' ? 'true' : 'false') + '">' + esc(t.downFixed) + '</button>' +
            '<button type="button" data-down-to="n" data-val="doubtful" aria-pressed="' + (state.downgrade.nTo === 'doubtful' ? 'true' : 'false') + '">' + esc(t.downDoubt) + '</button></div></div>' +
          '<div class="rd-opt"><div class="rd-opt-label">' + esc(t.downW) + ' → ' + esc(t.downTo) + '</div>' +
            '<div class="rd-seg rd-seg-sm" role="group"><button type="button" data-down-to="w" data-val="fixed" aria-pressed="' + (state.downgrade.wTo === 'fixed' ? 'true' : 'false') + '">' + esc(t.downFixed) + '</button>' +
            '<button type="button" data-down-to="w" data-val="doubtful" aria-pressed="' + (state.downgrade.wTo === 'doubtful' ? 'true' : 'false') + '">' + esc(t.downDoubt) + '</button></div></div>' +
        '</div>';
      outNote = t.downNote;
    }
    box.innerHTML = '<div class="rd-sim-grid"><div class="rd-sim-in">' + inp + '</div>' +
      '<div class="rd-sim-out"><div data-sim-out></div><p class="rd-note">' + esc(outNote) + '</p></div></div>';
    updateSimOut();
  }

  function cmpCell(k, valueHTML, delta, deltaSub) {
    return '<div class="rd-cmp-cell' + (delta ? ' hl' : '') + '"><span class="k">' + esc(k) + '</span><span class="rd-cmpv">' + valueHTML + '</span>' + (delta ? '<em class="d' + (deltaSub ? ' sub' : '') + '">' + esc(delta) + '</em>' : '') + '</div>';
  }

  function updateSimOut() {
    var box = state.root && state.root.querySelector('[data-sim-out]');
    if (!box) return;
    var t = T();
    var base = computeBase();
    if (base.total <= 0) {
      box.innerHTML = '<p class="rd-empty">' + esc(t.emptyHint) + '</p>';
      return;
    }
    if (state.scenario === 'cleanup') {
      var c = calcCleanup(base);
      if (!c) { box.innerHTML = '<p class="rd-empty">' + esc(t.emptyHint) + '</p>'; return; }
      var pnlCls = c.pnl < 0 ? 'neg' : 'pos';
      var pnlTxt = (c.pnl < 0 ? tp(t.loss, { v: wonAmt(Math.abs(c.pnl)) }) : tp(t.gain, { v: wonAmt(c.pnl) }));
      var afterGap = c.after.held - c.after.minProv;
      var gapTxt = afterGap >= 0 ? tp(t.surplus, { v: wonAmt(afterGap) }) : tp(t.shortfall, { v: wonAmt(Math.abs(afterGap)) });
      box.innerHTML =
        (c.capped ? '<p class="rd-warnline">' + esc(tp(t.cleanCapped, { v: wonAmt(c.cappedTo) })) + '</p>' : '') +
        '<div class="rd-cmp">' +
          cmpCell(t.cleanBeforeNpl, esc(fmt(base.npl * 100, 1)) + '<small>%</small>') +
          cmpCell(t.cleanAfterNpl, esc(fmt(c.after.npl * 100, 1)) + '<small>%</small>', signDelta((c.after.npl - base.npl) * 100)) +
          cmpCell(t.cleanMin, esc(fmtAmt(c.after.minProv)) + '<small>' + esc(t.unit) + '</small>', tp(t.beforeVal, { v: wonAmt(base.minProv) }), true) +
          cmpCell(t.cleanHeld, esc(fmtAmt(c.after.held)) + '<small>' + esc(t.unit) + '</small>', tp(t.beforeVal, { v: wonAmt(base.held) }), true) +
        '</div>' +
        '<div class="rd-pnl">' + esc(t.cleanPnl) + '<b class="' + pnlCls + '">' + esc(pnlTxt) + '</b>' +
          '<span>' + esc(tp(t.cleanPnlDetail, { p: wonAmt(c.proceeds), r: wonAmt(c.released), a: wonAmt(c.amt) })) + '</span>' +
          '<span>' + esc(tp(t.cleanAfterGap, { gap: gapTxt })) + '</span></div>';
    } else if (state.scenario === 'target') {
      var r = calcTarget(base);
      if (!r) { box.innerHTML = '<p class="rd-empty">' + esc(t.emptyHint) + '</p>'; return; }
      if (r.already) {
        box.innerHTML = '<div class="rd-big-box"><span>' + esc(t.targetNeed) + '</span><b>0<small>' + esc(t.unit) + '</small></b></div>' +
          '<p class="rd-note">' + esc(tp(t.targetAlready, { v: fmt(r.current, 1) + '%' })) + '</p>';
        return;
      }
      var cpnl = r.pnl < 0 ? tp(t.loss, { v: wonAmt(Math.abs(r.pnl)) }) : tp(t.gain, { v: wonAmt(r.pnl) });
      box.innerHTML =
        '<div class="rd-big-box"><span>' + esc(t.targetNeed) + '</span><b>' + esc(fmtAmt(r.need)) + '<small>' + esc(t.unit) + '</small></b></div>' +
        '<div class="rd-cmp">' +
          cmpCell(t.targetAfterNpl, esc(fmt(r.afterNpl * 100, 2)) + '<small>%</small>', signDelta((r.afterNpl * 100) - r.current)) +
          cmpCell(t.targetAfterTotal, esc(fmtAmt(r.afterTotal)) + '<small>' + esc(t.unit) + '</small>') +
          cmpCell(t.targetPnl, '<span style="color:' + (r.pnl < 0 ? 'var(--red)' : '#0b6e7c') + '">' + esc(cpnl) + '</span>') +
        '</div>';
    } else {
      var d = calcDowngrade(base);
      if (!d) { box.innerHTML = '<p class="rd-empty">' + esc(t.emptyHint) + '</p>'; return; }
      box.innerHTML =
        ((d.nCapped || d.wCapped) ? '<p class="rd-warnline">' + esc(t.downCapped) + '</p>' : '') +
        '<div class="rd-big-box"><span>' + esc(t.downAdd) + '</span><b>+' + esc(fmtAmt(d.addProv)) + '<small>' + esc(t.unit) + '</small></b></div>' +
        '<div class="rd-cmp">' +
          cmpCell(t.downAfterNpl, esc(fmt(d.newNpl * 100, 1)) + '<small>%</small>', signDelta(d.nplDelta)) +
          cmpCell(t.downAfterMin, esc(fmtAmt(d.newMin)) + '<small>' + esc(t.unit) + '</small>', tp(t.beforeVal, { v: wonAmt(base.minProv) }), true) +
          cmpCell(t.downAfterSub, esc(fmt(d.subAfter * 100, 1)) + '<small>%</small>', signDelta((d.subAfter - d.subBefore) * 100)) +
          cmpCell(t.kpiTotal, esc(fmtAmt(base.total)) + '<small>' + esc(t.unit) + '</small>') +
        '</div>';
    }
  }

  /* =========================================================
     11. 내비게이터 렌더
     ========================================================= */
  function navChips(attr, list, current) {
    return list.map(function (o) {
      return '<button type="button" class="rd-chip" ' + attr + '="' + o.key + '" aria-pressed="' + (o.key === current ? 'true' : 'false') + '">' + esc(pick(o)) + '</button>';
    }).join('');
  }

  function renderNav() {
    var host = state.root && state.root.querySelector('[data-nav]');
    if (!host) return;
    var t = T();
    var n = state.nav;
    var isPF = n.type === 'pf';
    var sitList = n.type === 'corp' ? CORP_SITS : PERS_SITS;
    var flagList = PF_FLAGS[n.pfStage] || PF_FLAGS.bridge;
    var steps = '';
    var num = 1;
    steps += '<div class="rd-step-block"><div class="rd-step-head"><span class="rd-num">' + (num++) + '</span>' + esc(t.navStepType) + '</div>' +
      '<div class="rd-chips">' + navChips('data-nav-type', NAV_TYPES, n.type) + '</div></div>';
    if (!isPF) {
      steps += '<div class="rd-step-block"><div class="rd-step-head"><span class="rd-num">' + (num++) + '</span>' + esc(t.navStepSit) + '</div>' +
        '<div class="rd-chips">' + navChips('data-nav-sit', sitList, n.situation) + '</div></div>';
    } else {
      steps += '<div class="rd-step-block"><div class="rd-step-head"><span class="rd-num">' + (num++) + '</span>' + esc(t.navStepStage) + '</div>' +
        '<div class="rd-chips">' + navChips('data-nav-stage', PF_STAGES, n.pfStage) + '</div></div>';
      steps += '<div class="rd-step-block"><div class="rd-step-head"><span class="rd-num">' + (num++) + '</span>' + esc(t.navStepFlag) + '</div>' +
        '<div class="rd-chips">' + flagList.map(function (o) {
          return '<button type="button" class="rd-chip" data-nav-flag="' + o.key + '" aria-pressed="' + (o.key === n.pfFlag ? 'true' : 'false') + '">' + esc(pick(o)) + '</button>';
        }).join('') + '</div></div>';
    }
    steps += '<div class="rd-step-block"><div class="rd-step-head"><span class="rd-num">' + (num++) + '</span>' + esc(t.navStepCollat) + '</div>' +
      '<div class="rd-chips">' +
        '<button type="button" class="rd-chip" data-nav-collat="yes" aria-pressed="' + (n.collateral === 'yes' ? 'true' : 'false') + '">' + esc(t.navCollatYes) + '</button>' +
        '<button type="button" class="rd-chip" data-nav-collat="no" aria-pressed="' + (n.collateral === 'no' ? 'true' : 'false') + '">' + esc(t.navCollatNo) + '</button>' +
      '</div></div>';

    var res = navResult();
    var gradesHTML = res.rows.map(function (r) {
      return '<div class="rd-res-grade"><i class="rd-gdot" style="background:' + r.color + '" aria-hidden="true"></i><b>' + esc(r.name) + '</b>' +
        (r.part ? '<em>' + esc(r.part) + '</em>' : '') + '</div>';
    }).join('');
    var ratesHTML = res.rows.map(function (r) {
      return '<div class="rd-rate-row"><span class="rn"><i class="rd-gdot" style="background:' + r.color + '" aria-hidden="true"></i>' + esc(r.name) + (r.part ? ' · ' + esc(r.part) : '') + '</span><span class="rv">' + esc(r.rate) + '</span></div>';
    }).join('');
    var basisHTML = res.basis.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('');
    var notesHTML = res.notes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');

    host.innerHTML =
      '<section class="rd-card" aria-labelledby="rd-nav-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-nav-title"><span class="rd-num">A</span>' + esc(t.navTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.navSub) + '</p></div></div>' +
        '<div class="rd-nav-grid">' +
          '<div class="rd-steps">' + steps + '</div>' +
          '<div class="rd-nav-out" data-nav-out aria-live="polite">' +
            '<div class="rd-res-kicker">' + esc(t.navKicker) + '</div>' +
            '<div class="rd-res-grades">' + gradesHTML + '</div>' +
            '<p class="rd-res-sum">' + esc(res.headline) + '</p>' +
            '<div class="rd-res-block"><h4>' + esc(t.navRateTitle) + '</h4>' + ratesHTML + '</div>' +
            '<div class="rd-res-block"><h4>' + esc(t.navBasisTitle) + '</h4><ul>' + basisHTML + '</ul></div>' +
            '<div class="rd-res-block"><h4>' + esc(t.navNotesTitle) + '</h4><ul>' + notesHTML + '</ul></div>' +
            '<p class="rd-res-disc">' + esc(t.navDisc) + '</p>' +
          '</div>' +
        '</div>' +
      '</section>';
  }

  /* =========================================================
     12. 가이드 렌더
     ========================================================= */
  function guideTag(card) {
    var tag = card.tag || '';
    if (state.lang === 'ja') tag = TAG_JA[tag] || tag.replace(/별표/g, '別表');
    return tag;
  }
  function guideTitle(card) { return state.lang === 'ja' && card.title_ja ? card.title_ja : card.title; }
  function guideSummary(card) { return state.lang === 'ja' && card.summary_ja ? card.summary_ja : card.summary; }

  function guideBodyHTML(card) {
    var t = T();
    var html = '';
    (card.body || []).forEach(function (b) {
      if (b.type === 'p') html += '<p>' + esc(b.text) + '</p>';
      else if (b.type === 'ul') html += '<ul>' + (b.items || []).map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') + '</ul>';
      else if (b.type === 'note') html += '<div class="rd-note-box">' + esc(b.text) + '</div>';
      else if (b.type === 'basis') html += '<div class="rd-basis-line">' + esc(t.basisLabel) + ' · ' + esc(b.text) + '</div>';
      else if (b.type === 'table') {
        html += '<div class="rd-tbl-wrap"><table><thead><tr>' +
          (b.head || []).map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
          '</tr></thead><tbody>' +
          (b.rows || []).map(function (row) {
            return '<tr>' + row.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
          }).join('') +
          '</tbody></table></div><div class="rd-tbl-hint">' + esc(t.tblHint) + '</div>';
      }
    });
    return html;
  }

  function renderGuideBasis() {
    var host = state.root && state.root.querySelector('[data-guide-basis]');
    if (!host) return;
    var t = T();
    var ja = state.lang === 'ja';
    if (state.guideError) {
      host.innerHTML = '<h3>' + esc(t.guideBasisTitle) + '</h3><p>' + esc(t.guideBasisError) + '</p>';
      return;
    }
    if (!state.guide) {
      host.innerHTML = '<h3>' + esc(t.guideBasisTitle) + '</h3><p>' + esc(t.guideBasisLoading) + '</p>';
      return;
    }
    var m = state.guide.meta || {};
    host.innerHTML = '<h3>' + esc(t.guideBasisTitle) + ' <span class="eff">' + esc(ja ? (m.effective_ja || m.effective || '') : (m.effective || '')) + '</span></h3>' +
      '<p>' + esc(ja ? (m.basis_ja || m.basis || '') : (m.basis || '')) + '</p>' +
      '<p class="disc">' + esc(ja ? (m.disclaimer_ja || m.disclaimer || '') : (m.disclaimer || '')) + '</p>';
  }

  function renderGuideCats() {
    var host = state.root && state.root.querySelector('[data-guide-cats]');
    if (!host) return;
    host.innerHTML = CATS.map(function (c) {
      return '<button type="button" class="rd-chip" data-guide-cat="' + c.id + '" aria-pressed="' + (state.guideCat === c.id ? 'true' : 'false') + '">' + esc(pick(c)) + '</button>';
    }).join('');
  }

  function guideMatches(card, q) {
    if (!q) return true;
    var hay = [card.title, card.title_ja || '', card.summary || '', card.summary_ja || '', card.keywords || '', card.tag || ''].join(' ');
    (card.body || []).forEach(function (b) {
      hay += ' ' + (b.text || '') + ' ' + (b.head ? b.head.join(' ') : '') + ' ' + (b.items ? b.items.join(' ') : '') + ' ' + (b.rows ? b.rows.map(function (r) { return r.join(' '); }).join(' ') : '');
    });
    hay = hay.toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(function (tok) { return hay.indexOf(tok) >= 0; });
  }

  function filteredGuideCards() {
    if (!state.guide || !Array.isArray(state.guide.cards)) return [];
    return state.guide.cards.filter(function (c) {
      if (state.guideCat !== 'all' && c.cat !== state.guideCat) return false;
      if (!matchesStandard(c)) return false;
      return guideMatches(c, state.guideQuery);
    });
  }

  function renderGuideList() {
    var listHost = state.root && state.root.querySelector('[data-guide-list]');
    var countHost = state.root && state.root.querySelector('[data-guide-count]');
    if (!listHost) return;
    var t = T();
    if (state.guideError) {
      listHost.innerHTML = '<div class="rd-guide-empty"><b>' + esc(t.guideBasisError) + '</b></div>';
      if (countHost) countHost.textContent = '';
      return;
    }
    if (!state.guide) {
      listHost.innerHTML = '<div class="rd-guide-empty">' + esc(t.guideBasisLoading) + '</div>';
      if (countHost) countHost.textContent = '';
      return;
    }
    var cards = filteredGuideCards();
    if (countHost) countHost.textContent = tp(t.guideCount, { n: cards.length }) + (state.lang === 'ja' ? ' · ' + t.guideBodyNote : '');
    if (!cards.length) {
      listHost.innerHTML = '<div class="rd-guide-empty"><b>' + esc(t.guideEmptyTitle) + '</b>' + esc(t.guideEmpty) + '</div>';
      return;
    }
    listHost.innerHTML = cards.map(function (c) {
      var open = !!state.guideOpen[c.id];
      var tag = guideTag(c);
      return '<section class="rd-acc' + (open ? ' open' : '') + '" data-standard="' + esc(standardOf(c)) + '" data-acc-id="' + esc(c.id) + '">' +
        '<button type="button" class="rd-acc-head" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="rd-gb-' + esc(c.id) + '" data-guide-toggle="' + esc(c.id) + '">' +
          '<span class="rd-acc-main"><span class="rd-acc-t"><span>' + esc(guideTitle(c)) + '</span>' + (tag ? '<span class="rd-acc-tag">' + esc(tag) + '</span>' : '') + '</span>' +
          '<span class="rd-acc-sum">' + esc(guideSummary(c)) + '</span></span>' +
          '<span class="rd-acc-chev" aria-hidden="true"></span>' +
        '</button>' +
        '<div class="rd-acc-body" id="rd-gb-' + esc(c.id) + '">' + guideBodyHTML(c) + '</div>' +
      '</section>';
    }).join('');
  }

  function renderGuide() {
    renderGuideBasis();
    renderGuideCats();
    renderGuideList();
  }

  function loadGuide() {
    if (state.guide) return;
    state.guideError = false;
    var done = function (data) {
      state.guide = data;
      state.guideError = false;
      renderGuide();
    };
    var fail = function () {
      state.guideError = true;
      renderGuide();
    };
    try {
      if (typeof window.fetch !== 'function') { fail(); return; }
      window.fetch('/risk-guide.json', { cache: 'no-cache' })
        .then(function (res) { if (!res.ok) throw new Error('http ' + res.status); return res.json(); })
        .then(done).catch(fail);
    } catch (e) { fail(); }
  }

  /* =========================================================
     12-A2. 3차: ① 리스크 레이더 (Risk Radar)
     · risk-radar.json 은 리스크 레이더 세그먼트를 열 때만 fetch 해 메모리에 캐시합니다.
     · 데이터 구조: updatedAt · dailyBriefing · regulators · marketIndicators(건전성 특화 5개) · sectorWatch
     · 평일 17:00 자동 업데이트가 같은 파일을 최신 기준일로 갱신합니다.
     ========================================================= */
  function rfield(o, key) {
    if (!o) return '';
    if (state.lang === 'ja') { var j = o[key + '_ja']; if (j !== undefined && j !== null && j !== '') return j; }
    var v = o[key];
    return (v === undefined || v === null) ? '' : v;
  }
  function rlist(o, key) {
    if (!o) return [];
    if (state.lang === 'ja') { var j = o[key + '_ja']; if (Array.isArray(j) && j.length) return j; }
    return Array.isArray(o[key]) ? o[key] : [];
  }
  function radarLevel(lv) { return lv === 'high' ? 'high' : (lv === 'medium' ? 'medium' : 'low'); }
  function radarImpactWord(lv) {
    var t = T();
    return lv === 'high' ? t.radarImpactHigh : (lv === 'medium' ? t.radarImpactMedium : t.radarImpactLow);
  }
  function radarDirWord(dir) {
    var t = T();
    return dir === 'up' ? t.radarDirUp : (dir === 'down' ? t.radarDirDown : t.radarDirFlat);
  }
  function radarArrow(dir) { return dir === 'up' ? '▲' : (dir === 'down' ? '▼' : '■'); }
  function radarSafeUrl(u) { return (typeof u === 'string' && /^https:\/\//.test(u)) ? u : ''; }

  function radarStateHTML() {
    var t = T();
    if (state.radarError) {
      return '<p class="rd-radar-state">' + esc(t.radarError) + '</p>' +
        '<div class="rd-quiz-actions" style="justify-content:center"><button type="button" class="rd-btn ghost" data-radar-retry>' + esc(t.radarRetry) + '</button></div>';
    }
    return '<p class="rd-radar-state">' + esc(t.radarLoading) + '</p>';
  }

  function renderRadar() {
    if (!state.root) return;
    var briefHost = state.root.querySelector('[data-radar-brief]');
    var pressHost = state.root.querySelector('[data-radar-press]');
    if (!briefHost || !pressHost) return;
    var t = T();
    if (!state.radar) {
      var msg = radarStateHTML();
      briefHost.innerHTML = '<section class="rd-card">' + msg + '</section>';
      pressHost.innerHTML = '<section class="rd-card">' + msg + '</section>';
      return;
    }
    var d = state.radar || {};
    var b = d.dailyBriefing || {};
    var meta = d.meta || {};
    var ja = state.lang === 'ja';

    var lines = rlist(b, 'summary').map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var points = (b.points || []).map(function (p) {
      return '<div class="rd-radar-pt">' +
        '<span class="lbl">' + esc(rfield(p, 'label')) + '</span>' +
        '<p>' + esc(rfield(p, 'text')) + '</p>' +
        (p.source ? '<span class="src">' + esc(p.source) + '</span>' : '') +
      '</div>';
    }).join('');

    var inds = (d.marketIndicators || []).map(function (m) {
      var dir = m.dir === 'up' ? 'up' : (m.dir === 'down' ? 'down' : 'flat');
      var chg = rfield(m, 'change');
      var badge = radarArrow(dir) + ' ' + (chg || radarDirWord(dir));
      return '<article class="rd-ind">' +
        '<div class="rd-ind-top"><span class="rd-ind-l">' + esc(rfield(m, 'label')) + '</span>' +
          '<span class="rd-ind-dir ' + dir + '">' + esc(badge) + '</span></div>' +
        '<div class="rd-ind-v">' + esc(String(m.value === undefined || m.value === null ? '' : m.value)) +
          (m.unit ? '<small>' + esc(m.unit) + '</small>' : '') + '</div>' +
        (rfield(m, 'note') ? '<div class="rd-ind-note">' + esc(rfield(m, 'note')) + '</div>' : '') +
        '<div class="rd-ind-meta">' + esc(t.radarAsOf) + ' ' + esc(m.asOf || '-') + ' · ' + esc(rfield(m, 'source')) + '</div>' +
      '</article>';
    }).join('');

    var regs = (d.regulators || []).map(function (r) {
      var lv = radarLevel(r.impact);
      var url = radarSafeUrl(r.url);
      var tag = rfield(r, 'tag');
      var src = rfield(r, 'source');
      return '<article class="rd-reg">' +
        '<div class="rd-reg-top"><span class="rd-reg-org">' + esc(rfield(r, 'org')) + '</span>' +
          '<span class="rd-reg-date">' + esc(r.date || '') + '</span>' + rdNewBadge(r.date) +
          '<span class="rd-imp ' + lv + '">' + esc(t.radarImpactLabel) + ' ' + esc(radarImpactWord(lv)) + '</span></div>' +
        '<h4 class="rd-reg-t">' + esc(rfield(r, 'title')) + '</h4>' +
        '<p class="rd-reg-s">' + esc(rfield(r, 'summary')) + '</p>' +
        '<div class="rd-reg-foot">' +
          (tag ? '<span class="rd-tag">' + esc(tag) + '</span>' : '') +
          (src ? '<span class="src">' + esc(src) + '</span>' : '') +
          (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(t.radarOpen) + ' ↗</a>' : '') +
        '</div>' +
      '</article>';
    }).join('');

    var sectors = (d.sectorWatch || []).map(function (s) {
      var lv = radarLevel(s.risk);
      var url = radarSafeUrl(s.url);
      var tag = rfield(s, 'tag');
      var src = rfield(s, 'source');
      var imp = rfield(s, 'impact');
      return '<article class="rd-sector">' +
        '<div class="rd-reg-top">' +
          (tag ? '<span class="rd-tag">' + esc(tag) + '</span>' : '') +
          '<span class="rd-imp ' + lv + '">' + esc(t.radarImpactLabel) + ' ' + esc(radarImpactWord(lv)) + '</span>' +
          (s.asOf ? '<span class="rd-reg-date">' + esc(t.radarAsOf) + ' ' + esc(s.asOf) + '</span>' : '') + rdNewBadge(s.asOf) +
        '</div>' +
        '<h4 class="rd-sector-t">' + esc(rfield(s, 'title')) + '</h4>' +
        '<p class="rd-sector-s">' + esc(rfield(s, 'summary')) + '</p>' +
        (imp ? '<div class="rd-sector-imp"><b>' + esc(t.radarImpactLabel) + '</b>' + esc(imp) + '</div>' : '') +
        '<div class="rd-sector-foot">' +
          (src ? '<span class="src">' + esc(src) + '</span>' : '') +
          (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(t.radarOpen) + ' ↗</a>' : '') +
        '</div>' +
      '</article>';
    }).join('');

    briefHost.innerHTML =
      '<section class="rd-card" aria-labelledby="rd-radar-brief-h">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-radar-brief-h"><span class="rd-num">1</span>' + esc(t.radarBriefTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.radarBriefSub) + '</p></div>' +
        '<span class="rd-radar-updated">' + esc(t.radarUpdated) + ' ' + esc(d.updatedAt || '') + '</span></div>' +
        (rfield(b, 'headline') ? '<p class="rd-radar-headline">' + esc(rfield(b, 'headline')) + '</p>' : '') +
        (lines ? '<ul class="rd-radar-lines">' + lines + '</ul>' : '') +
        (points ? '<div class="rd-radar-points"><div class="rd-radar-pt-h">' + esc(t.radarPointsTitle) + '</div>' + points + '</div>' : '') +
      '</section>' +
      '<section class="rd-card" aria-labelledby="rd-radar-ind-h">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-radar-ind-h"><span class="rd-num">2</span>' + esc(t.radarIndTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.radarIndSub) + '</p></div></div>' +
        '<div class="rd-radar-ind">' + inds + '</div>' +
      '</section>' +
      '<p class="rd-foot">' + esc(rfield(meta, 'disclaimer')) + '</p>';

    pressHost.innerHTML =
      '<section class="rd-card" aria-labelledby="rd-radar-reg-h">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-radar-reg-h"><span class="rd-num">3</span>' + esc(t.radarRegTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.radarRegSub) + '</p></div></div>' +
        '<div class="rd-reg-list">' + regs + '</div>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="rd-radar-sec-h">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="rd-radar-sec-h"><span class="rd-num">4</span>' + esc(t.radarSectorTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.radarSectorSub) + '</p></div></div>' +
        '<div class="rd-sector-list">' + sectors + '</div>' +
      '</section>' +
      '<p class="rd-foot">' + esc(rfield(meta, 'disclaimer')) + '</p>' +
      (ja ? '<p class="rd-radar-note">' + esc(t.radarJaNote) + '</p>' : '');
    /* v72: 탭바 건전성 미니 점 — 최근(오늘·어제) regulators·sectorWatch 개수 + 고유 시그니처(읽음 시 해제) */
    try {
      if (window.SBNewBadges && typeof window.SBNewBadges.setData === 'function') {
        window.SBNewBadges.setData('risk', d);
      }
    } catch (e) {}
  }

  function loadRadar() {
    if (state.radar) { renderRadar(); return; }
    if (state.radarLoading) return;
    state.radarLoading = true;
    state.radarError = false;
    renderRadar();
    var done = function (data) {
      state.radar = data;
      state.radarLoading = false;
      state.radarError = false;
      renderRadar();
    };
    var fail = function () {
      state.radarLoading = false;
      state.radarError = true;
      renderRadar();
    };
    try {
      if (typeof window.fetch !== 'function') { fail(); return; }
      window.fetch('/risk-radar.json', { cache: 'no-cache' })
        .then(function (res) { if (!res.ok) throw new Error('http ' + res.status); return res.json(); })
        .then(done).catch(fail);
    } catch (e) { fail(); }
  }

  function applyRadarView() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-radar-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.radarView === state.radarView ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-radar-panel]').forEach(function (p) {
      p.hidden = p.dataset.radarPanel !== state.radarView;
    });
    renderRadar();
  }

  /* =========================================================
     12-B. 2차: ③ 경쟁사 비교 · ④ 업무 캘린더 · ⑤ 실무 아카데미
     ========================================================= */
  var LS_CHECK = 'sb_risk_checklist_v1';
  var LS_INSPECT = 'sb_risk_inspect_v1';
  var LS_QUIZ = 'sb_risk_quiz_v1';

  function lsGet(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function lsSet(key, val) {
    try { window.localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }
  function loadProgress() {
    var c = lsGet(LS_CHECK, {});
    state.checks = (c && typeof c === 'object' && !Array.isArray(c)) ? c : {};
    var i = lsGet(LS_INSPECT, {});
    state.inspectChecks = (i && typeof i === 'object' && !Array.isArray(i)) ? i : {};
    var q = lsGet(LS_QUIZ, null);
    if (q && typeof q === 'object') {
      state.quiz.best = typeof q.best === 'number' ? q.best : null;
      state.quiz.last = typeof q.last === 'number' ? q.last : null;
      state.quiz.plays = typeof q.plays === 'number' ? q.plays : 0;
    }
  }
  function initQuiz() {
    state.quiz.idx = 0;
    state.quiz.selected = null;
    state.quiz.answers = [];
    state.quiz.score = 0;
    state.quiz.finished = false;
  }

  /* 기준 태그(fss | ifrs9 | common) 필터 훅 — 향후 K-IFRS 9호 기준 전환·비교 필터를 바로 얹을 수 있습니다. */
  function standardOf(item) { return (item && item.standard) || 'common'; }
  function matchesStandard(item) {
    if (!state.standardFilter || state.standardFilter === 'all') return true;
    return standardOf(item) === state.standardFilter;
  }

  /* ---------- ③ 경쟁사 비교 (Peer Monitor) ---------- */
  function getBridge() {
    var banks = window.SB_BANKS;
    var ts = window.SB_TS;
    if (!banks || !ts || !banks.length || !ts.banks || !ts.banks.length) return null;
    return { banks: banks, ts: ts };
  }
  var PEER_METRICS = [
    { id: 'delinq', labelKey: 'metricDelinq', unit: '%', dec: 2, higherBetter: false },
    { id: 'npl', labelKey: 'metricNpl', unit: '%', dec: 2, higherBetter: false },
    { id: 'bis', labelKey: 'metricBis', unit: '%', dec: 2, higherBetter: true },
    { id: 'nplAmt', labelKey: 'metricNplAmt', unit: '억원', dec: 0, higherBetter: false },
    { id: 'absorb', labelKey: 'metricAbsorb', unit: '배', dec: 2, higherBetter: true },
    { id: 'liq', labelKey: 'metricLiq', unit: '%', dec: 2, higherBetter: true }
  ];
  function peerMetricDef(id) {
    for (var i = 0; i < PEER_METRICS.length; i++) if (PEER_METRICS[i].id === id) return PEER_METRICS[i];
    return PEER_METRICS[0];
  }
  function peerMetricLabel(m) { return T()[m.labelKey] || m.id; }
  function seriesVal(bank, metricId, idx) {
    var v = bank.v || {};
    var loans = v.loans ? v.loans[idx] : null;
    var npl = v.nplRate ? v.nplRate[idx] : null;
    var eq = v.equity ? v.equity[idx] : null;
    var val = null;
    if (metricId === 'delinq') val = v.delinqRate ? v.delinqRate[idx] : null;
    else if (metricId === 'npl') val = npl;
    else if (metricId === 'bis') val = v.bis ? v.bis[idx] : null;
    else if (metricId === 'liq') val = v.liquidityRatio ? v.liquidityRatio[idx] : null;
    else if (metricId === 'nplAmt') val = (loans != null && npl != null) ? loans * npl / 100 : null;
    else if (metricId === 'absorb') {
      var amt = (loans != null && npl != null) ? loans * npl / 100 : null;
      val = (eq != null && amt != null && amt > 0) ? eq / amt : null;
    }
    return (typeof val === 'number' && isFinite(val)) ? val : null;
  }
  function fmtMetric(m, v) {
    if (v == null || !isFinite(v)) return '–';
    if (m.id === 'nplAmt') return fmt(v, 0) + m.unit;
    return fmt(v, m.dec) + m.unit;
  }
  function peerDiffStr(m, diff) {
    if (m.unit === '%') return signDelta(diff);
    var v = round(diff, m.dec);
    if (v > 0) return '+' + fmt(v, m.dec) + m.unit;
    if (v < 0) return '−' + fmt(Math.abs(v), m.dec) + m.unit;
    return '0' + m.unit;
  }
  function shortNameOf(name, banks) {
    for (var i = 0; i < banks.length; i++) if (banks[i].name === name) return banks[i].short || name;
    return String(name || '').replace(/저축은행$/, '') || name;
  }
  function peerRows(metricId) {
    var br = getBridge();
    if (!br) return null;
    var last = br.ts.periods.length - 1;
    var byName = {};
    br.ts.banks.forEach(function (b) { byName[b.name] = b; });
    return br.banks.map(function (b) {
      var sb = byName[b.name];
      return { name: b.name, short: b.short || shortNameOf(b.name, br.banks), group: b.group || '', val: sb ? seriesVal(sb, metricId, last) : null };
    }).filter(function (r) { return r.val != null; });
  }
  function renderPeerChips() {
    if (!state.root) return;
    var t = T();
    function chips(hostSel, btnAttr, cur) {
      var host = state.root.querySelector(hostSel);
      if (!host) return;
      host.innerHTML = PEER_METRICS.map(function (m) {
        return '<button type="button" class="rd-chip" ' + btnAttr + '="' + m.id + '" aria-pressed="' + (cur === m.id ? 'true' : 'false') + '">' + esc(peerMetricLabel(m)) + '</button>';
      }).join('');
    }
    chips('[data-peer-metrics]', 'data-peer-metric', state.peerMetric);
    chips('[data-trend-metrics]', 'data-trend-metric', state.trendMetric);
  }
  function renderPeerRank() {
    var host = state.root && state.root.querySelector('[data-peer-rank]');
    if (!host) return;
    var t = T();
    if (!getBridge()) { host.innerHTML = '<p class="rd-empty">' + esc(t.peerNoData) + '</p>'; return; }
    var m = peerMetricDef(state.peerMetric);
    var rows = peerRows(m.id) || [];
    if (!rows.length) { host.innerHTML = '<p class="rd-empty">' + esc(t.peerNoData) + '</p>'; return; }
    var sorted = rows.slice().sort(function (a, b) { return m.higherBetter ? b.val - a.val : a.val - b.val; });
    var vals = rows.map(function (r) { return r.val; }).sort(function (a, b) { return a - b; });
    var sum = vals.reduce(function (s, x) { return s + x; }, 0);
    var avg = sum / vals.length;
    var mid = vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2;
    var best = sorted[0];
    var worst = sorted[sorted.length - 1];
    var maxVal = vals[vals.length - 1];
    if (!(maxVal > 0)) maxVal = 1;
    var avgPos = Math.max(0, Math.min(99, avg / maxVal * 100));
    var goodCount = rows.filter(function (r) { return m.higherBetter ? r.val >= avg : r.val <= avg; }).length;
    var label = peerMetricLabel(m);
    /* v113: 고정이하여신 추정액은 금액이라 '가장 양호/취약' 대신 '최소/최대'로 표기합니다. */
    var isAmtRank = m.id === 'nplAmt';
    var bestLbl = isAmtRank ? t.peerMin : t.peerBest;
    var worstLbl = isAmtRank ? t.peerMax : t.peerWorst;
    var summary = tp(isAmtRank ? t.peerSummaryAmt : t.peerSummary, {
      m: label, avg: fmtMetric(m, avg), best: best.short, bv: fmtMetric(m, best.val),
      worst: worst.short, wv: fmtMetric(m, worst.val), n: goodCount
    });
    var stats =
      '<div class="rd-stat-strip">' +
        '<div class="rd-stat"><span>' + esc(t.peerAvg) + '</span><b>' + esc(fmtMetric(m, avg)) + '</b><small>' + esc(m.higherBetter ? t.peerHigherBetter : t.peerLowerBetter) + '</small></div>' +
        '<div class="rd-stat"><span>' + esc(t.peerMedian) + '</span><b>' + esc(fmtMetric(m, mid)) + '</b></div>' +
        '<div class="rd-stat"><span>' + esc(bestLbl) + '</span><b>' + esc(fmtMetric(m, best.val)) + '</b><small>' + esc(best.short) + '</small></div>' +
        '<div class="rd-stat"><span>' + esc(worstLbl) + '</span><b>' + esc(fmtMetric(m, worst.val)) + '</b><small>' + esc(worst.short) + '</small></div>' +
      '</div>';
    var list = sorted.map(function (r, i) {
      var w = Math.max(3, Math.round(r.val / maxVal * 1000) / 10);
      var diff = r.val - avg;
      var cls = i === 0 ? ' top' : (i === sorted.length - 1 ? ' bottom' : '');
      return '<div class="rd-peer-row' + cls + '" role="listitem">' +
        '<span class="rd-peer-rank">' + (i + 1) + '</span>' +
        '<span class="rd-peer-name">' + esc(r.short) + '<small>' + esc(r.group) + '</small></span>' +
        '<span class="rd-peer-bar"><i style="width:' + w.toFixed(1) + '%"></i><u style="left:' + avgPos.toFixed(1) + '%"></u></span>' +
        '<span class="rd-peer-val">' + esc(fmtMetric(m, r.val)) + '<small>' + esc(t.peerVsAvg + ' ' + peerDiffStr(m, diff)) + '</small></span>' +
      '</div>';
    }).join('');
    host.innerHTML = '<p class="rd-summary">' + esc(summary) + '</p>' + stats +
      '<div class="rd-peer-list" role="list" aria-label="' + esc(t.peerViewRank) + '">' + list + '</div>' +
      '<p class="rd-note">' + esc(t.peerNote) + '</p>';
  }
  function renderPeerTrend() {
    var host = state.root && state.root.querySelector('[data-peer-trend]');
    if (!host) return;
    var t = T();
    var br = getBridge();
    if (!br) { host.innerHTML = '<p class="rd-empty">' + esc(t.peerNoData) + '</p>'; return; }
    var m = peerMetricDef(state.trendMetric);
    var labels = br.ts.labels || br.ts.periods;
    var curIdx = br.ts.periods.length - 1;
    var prevIdx = state.trendPeriod === 'yoy' ? curIdx - 4 : curIdx - 1;
    if (prevIdx < 0) prevIdx = 0;
    var eps = m.dec === 0 ? 0.5 : 0.005;
    var rows = br.ts.banks.map(function (sb) {
      var a = seriesVal(sb, m.id, prevIdx), b = seriesVal(sb, m.id, curIdx);
      if (a == null || b == null) return null;
      var d = b - a;
      return { short: shortNameOf(sb.name, br.banks), a: a, b: b, d: d, flat: Math.abs(d) < eps, improved: m.higherBetter ? d > 0 : d < 0 };
    }).filter(Boolean);
    var improved = rows.filter(function (r) { return !r.flat && r.improved; }).sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); });
    var worsened = rows.filter(function (r) { return !r.flat && !r.improved; }).sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); });
    var flats = rows.filter(function (r) { return r.flat; }).length;
    var label = peerMetricLabel(m);
    var period = labels[prevIdx] + '→' + labels[curIdx];
    var topI = improved[0], topW = worsened[0];
    var summary = tp(t.peerTrendSummary, {
      period: period, m: label, imp: improved.length, wor: worsened.length, flat: flats,
      best: topI ? topI.short : '–', bd: topI ? peerDiffStr(m, topI.d) : '–',
      worst: topW ? topW.short : '–', wd: topW ? peerDiffStr(m, topW.d) : '–'
    });
    function col(title, countTpl, cls, arr) {
      var body = arr.length ? arr.map(function (r) {
        return '<div class="rd-trend-item">' +
          '<span class="rd-trend-name">' + esc(r.short) + '</span>' +
          '<span class="rd-trend-val">' + esc(fmtMetric(m, r.a)) + ' → ' + esc(fmtMetric(m, r.b)) + '</span>' +
          '<b class="' + (r.improved ? 'up' : 'dn') + '">' + esc(peerDiffStr(m, r.d)) + '</b>' +
        '</div>';
      }).join('') : '<p class="rd-note" style="margin:4px 0 0">' + esc(t.peerTrendNoChange) + '</p>';
      return '<div class="rd-trend-col ' + cls + '">' +
        '<h4><span>' + esc(title) + '</span><b>' + esc(tp(countTpl, { n: arr.length })) + '</b></h4>' + body + '</div>';
    }
    host.innerHTML =
      '<p class="rd-summary">' + esc(summary) + '</p>' +
      '<div class="rd-trend-grid">' +
        col(t.peerImproved, t.peerImprovedCount, 'good', improved) +
        col(t.peerWorsened, t.peerWorsenedCount, 'bad', worsened) +
      '</div>' +
      '<p class="rd-note">' + esc(t.peerTrendNote) + '</p>';
  }
  function applyPeerView() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-peer-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.peerView === state.peerView ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-peer-panel]').forEach(function (p) {
      p.hidden = p.dataset.peerPanel !== state.peerView;
    });
    state.root.querySelectorAll('[data-trend-period]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.trendPeriod === state.trendPeriod ? 'true' : 'false');
    });
    renderPeerChips();
    if (state.peerView === 'trend') renderPeerTrend(); else renderPeerRank();
  }

  /* ---------- 2차 콘텐츠 JSON (risk-phase2.json) 지연 로드 ---------- */
  function loadPhase2() {
    if (state.phase2) { renderCalendar(); renderAcademy(); return; }
    if (state.phase2Loading) return;
    state.phase2Loading = true;
    state.phase2Error = false;
    renderCalendar();
    renderAcademy();
    var done = function (data) {
      state.phase2 = data;
      state.phase2Loading = false;
      state.phase2Error = false;
      renderCalendar();
      renderAcademy();
    };
    var fail = function () {
      state.phase2Loading = false;
      state.phase2Error = true;
      renderCalendar();
      renderAcademy();
    };
    try {
      if (typeof window.fetch !== 'function') { fail(); return; }
      window.fetch('/risk-phase2.json', { cache: 'no-cache' })
        .then(function (res) { if (!res.ok) throw new Error('http ' + res.status); return res.json(); })
        .then(done).catch(fail);
    } catch (e) { fail(); }
  }
  function calendarData() { return state.phase2 && state.phase2.calendar ? state.phase2.calendar : null; }
  function academyData() { return state.phase2 && state.phase2.academy ? state.phase2.academy : null; }

  /* ---------- ④ 업무 캘린더 — 체크리스트 ---------- */
  function renderChecklist() {
    var host = state.root && state.root.querySelector('[data-check-body]');
    if (!host) return;
    var t = T();
    var cal = calendarData();
    if (state.phase2Error) { host.innerHTML = '<p class="rd-empty"><b>' + esc(t.checkError) + '</b></p>'; return; }
    if (!cal) { host.innerHTML = '<p class="rd-empty">' + esc(t.checkLoading) + '</p>'; return; }
    var groups = cal.checklist || [];
    var total = 0, done = 0;
    groups.forEach(function (g) { (g.items || []).forEach(function (it) { total++; if (state.checks[it.id]) done++; }); });
    var pct = total ? Math.round(done / total * 100) : 0;
    var active = groups.filter(function (g) { return g.id === state.checkGroup; })[0] || groups[0];
    if (!active) { host.innerHTML = '<p class="rd-empty">' + esc(t.checkLoading) + '</p>'; return; }
    var gDone = 0;
    (active.items || []).forEach(function (it) { if (state.checks[it.id]) gDone++; });
    var chips = '<div class="rd-cat-chips" role="group" aria-label="' + esc(t.checkGroupAria) + '">' + groups.map(function (g) {
      var gd = 0;
      (g.items || []).forEach(function (it) { if (state.checks[it.id]) gd++; });
      var title = state.lang === 'ja' && g.title_ja ? g.title_ja : g.title;
      return '<button type="button" class="rd-chip" data-check-group="' + esc(g.id) + '" aria-pressed="' + (g.id === active.id ? 'true' : 'false') + '">' + esc(title) + ' ' + gd + '/' + (g.items || []).length + '</button>';
    }).join('') + '</div>';
    var items = (active.items || []).map(function (it) {
      var checked = !!state.checks[it.id];
      return '<label class="rd-chk' + (checked ? ' done' : '') + '"><input type="checkbox" data-check-id="' + esc(it.id) + '"' + (checked ? ' checked' : '') + '><span>' + esc(it.text) + '</span></label>';
    }).join('');
    host.innerHTML =
      '<div class="rd-prog"><div class="rd-prog-head"><span>' + esc(t.checkOverall) + '</span><b>' + esc(tp(t.checkDone, { d: done, t: total })) + '</b></div>' +
      '<div class="rd-prog-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div></div>' +
      chips +
      '<div class="rd-check-head"><h4>' + esc(state.lang === 'ja' && active.title_ja ? active.title_ja : active.title) +
        ' <span>' + esc(tp(t.checkGroupDone, { d: gDone, t: (active.items || []).length })) + '</span></h4>' +
        '<p>' + esc(state.lang === 'ja' && active.freq_ja ? active.freq_ja : (active.freq || '')) + '</p></div>' +
      '<div class="rd-chk-list">' + items + '</div>' +
      (state.lang === 'ja' ? '<p class="rd-note">' + esc(t.checkJaNote) + '</p>' : '');
  }

  /* ---------- ④ 업무 캘린더 — 주요 금융·공시 일정 ---------- */
  function dayNumber(str) {
    var p = String(str || '').split('-');
    if (p.length < 3) return NaN;
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getTime();
  }
  function todayStart() {
    var n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  }
  function ddayOf(dateStr) {
    return Math.round((dayNumber(dateStr) - todayStart()) / 86400000);
  }
  function ddayLabel(d, t) {
    if (d === 0) return t.schedToday;
    if (d > 0) return tp(t.schedDday, { n: d });
    return tp(t.schedDplus, { n: -d });
  }
  function renderSchedKinds(cal) {
    var host = state.root && state.root.querySelector('[data-sched-kinds]');
    if (!host) return;
    var kinds = cal.scheduleKinds || [{ id: 'all', ko: '전체', ja: '全体' }];
    host.innerHTML = kinds.map(function (k) {
      return '<button type="button" class="rd-chip" data-sched-kind="' + esc(k.id) + '" aria-pressed="' + (state.schedKind === k.id ? 'true' : 'false') + '">' + esc(state.lang === 'ja' ? k.ja : k.ko) + '</button>';
    }).join('');
  }
  function renderSchedule() {
    var host = state.root && state.root.querySelector('[data-sched-body]');
    if (!host) return;
    var t = T();
    var cal = calendarData();
    if (state.phase2Error) { host.innerHTML = '<p class="rd-empty"><b>' + esc(t.checkError) + '</b></p>'; return; }
    if (!cal) { host.innerHTML = '<p class="rd-empty">' + esc(t.checkLoading) + '</p>'; return; }
    renderSchedKinds(cal);
    var kinds = cal.scheduleKinds || [];
    var kindName = {};
    kinds.forEach(function (k) { kindName[k.id] = state.lang === 'ja' ? k.ja : k.ko; });
    var items = (cal.schedule || []).filter(function (it) { return state.schedKind === 'all' || it.kind === state.schedKind; });
    items.sort(function (a, b) { return dayNumber(a.date) - dayNumber(b.date); });
    var upcoming = items.filter(function (it) { return ddayOf(it.date) >= 0; });
    var past = items.filter(function (it) { return ddayOf(it.date) < 0; }).reverse();
    function card(it, isPast) {
      var d = ddayOf(it.date);
      var p = String(it.date).split('-');
      var monthOnly = it.datePrecision === 'month';
      var soon = !monthOnly && !isPast && d <= 30;
      var title = state.lang === 'ja' && it.title_ja ? it.title_ja : it.title;
      var desc = (state.lang === 'ja' && it.desc_ja) ? it.desc_ja : (it.desc || '');
      var dateHtml = monthOnly
        ? '<b class="rd-sched-month">' + esc((state.lang === 'ja' ? (it.dateLabel_ja || it.dateLabel) : it.dateLabel) || ('1월 중(일자 미정)')) + '</b>'
        : '<b>' + esc(p[1] + '.' + p[2]) + '</b><span>' + esc(p[0]) + '</span><em>' + esc(ddayLabel(d, t)) + '</em>';
      return '<article class="rd-sched' + (soon ? ' soon' : '') + (isPast ? ' past' : '') + '">' +
        '<div class="rd-sched-date' + (monthOnly ? ' month-only' : '') + '">' + dateHtml + '</div>' +
        '<div class="rd-sched-body"><div><span class="rd-sched-kind">' + esc(kindName[it.kind] || it.kind || '') + '</span>' +
          (it.tentative ? '<span class="rd-sched-kind tent">' + esc(t.schedTentative) + '</span>' : '') + '</div>' +
          '<div class="rd-sched-t">' + esc(title) + '</div>' +
          (desc ? '<p class="rd-sched-d">' + esc(desc) + '</p>' : '') +
          (it.source ? '<div class="rd-sched-s">' + esc(t.schedSource + ' · ' + it.source) + '</div>' : '') +
        '</div></article>';
    }
    var html = '';
    if (!items.length) {
      html = '<p class="rd-empty">' + esc(t.schedEmpty) + '</p>';
    } else {
      if (upcoming.length) {
        html += '<h4 class="rd-list-title">' + esc(t.schedUpcoming) + '<b>' + upcoming.length + '</b></h4>' +
          '<div class="rd-sched-list">' + upcoming.map(function (it) { return card(it, false); }).join('') + '</div>';
      } else {
        html += '<p class="rd-empty">' + esc(t.schedEmpty) + '</p>';
      }
      if (past.length) {
        html += '<div class="rd-past-toggle"><button type="button" class="rd-mini" data-sched-past="' + (state.showPast ? '0' : '1') + '">' +
          esc(state.showPast ? t.schedPastHide : tp(t.schedPastShow, { n: past.length })) + '</button></div>';
        if (state.showPast) html += '<div class="rd-sched-list" style="margin-top:10px">' + past.map(function (it) { return card(it, true); }).join('') + '</div>';
      }
      if (state.lang === 'ja') html += '<p class="rd-note">' + esc(t.acadJaNote) + '</p>';
      html += '<p class="rd-note">' + esc(t.schedNote) + '</p>';
    }
    host.innerHTML = html;
  }
  function renderCalendar() {
    if (!state.root) return;
    renderChecklist();
    renderSchedule();
  }
  function applyCalView() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-cal-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.calView === state.calView ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-cal-panel]').forEach(function (p) {
      p.hidden = p.dataset.calPanel !== state.calView;
    });
    renderCalendar();
  }

  /* ---------- ⑤ 실무 아카데미 — 용어 사전 ---------- */
  function termMatches(item, q) {
    if (!q) return true;
    var hay = [item.term, item.term_ja || '', item.def || '', item.basis || ''].join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(function (tok) { return hay.indexOf(tok) >= 0; });
  }
  function renderTerms() {
    var listHost = state.root && state.root.querySelector('[data-term-list]');
    var countHost = state.root && state.root.querySelector('[data-term-count]');
    var catsHost = state.root && state.root.querySelector('[data-term-cats]');
    if (!listHost) return;
    var t = T();
    var acad = academyData();
    if (state.phase2Error) { listHost.innerHTML = '<p class="rd-empty"><b>' + esc(t.acadError) + '</b></p>'; if (countHost) countHost.textContent = ''; if (catsHost) catsHost.innerHTML = ''; return; }
    if (!acad) { listHost.innerHTML = '<p class="rd-empty">' + esc(t.acadLoading) + '</p>'; if (countHost) countHost.textContent = ''; if (catsHost) catsHost.innerHTML = ''; return; }
    var cats = acad.termCats || [{ id: 'all', ko: '전체', ja: '全体' }];
    var catName = {};
    cats.forEach(function (c) { catName[c.id] = state.lang === 'ja' ? c.ja : c.ko; });
    if (catsHost) {
      catsHost.innerHTML = cats.map(function (c) {
        return '<button type="button" class="rd-chip" data-term-cat="' + esc(c.id) + '" aria-pressed="' + (state.termCat === c.id ? 'true' : 'false') + '">' + esc(catName[c.id]) + '</button>';
      }).join('');
    }
    var list = (acad.terms || []).filter(function (it) {
      if (state.termCat !== 'all' && it.cat !== state.termCat) return false;
      if (!matchesStandard(it)) return false;
      return termMatches(it, state.termQuery);
    });
    if (countHost) countHost.textContent = tp(t.termCount, { n: list.length }) + (state.lang === 'ja' ? ' · ' + t.acadJaNote : '');
    if (!list.length) {
      listHost.innerHTML = '<div class="rd-guide-empty"><b>' + esc(t.termEmptyTitle) + '</b>' + esc(t.termEmpty) + '</div>';
      return;
    }
    listHost.innerHTML = list.map(function (it) {
      return '<div class="rd-term" data-standard="' + esc(standardOf(it)) + '">' +
        '<div class="rd-term-h"><b>' + esc(it.term) + '</b>' + (it.term_ja ? '<span class="ja">' + esc(it.term_ja) + '</span>' : '') +
        '<span class="rd-term-tag">' + esc(catName[it.cat] || it.cat || '') + '</span></div>' +
        '<p>' + esc(it.def || '') + '</p>' +
        (it.basis ? '<div class="rd-basis-line">' + esc(t.termBasis + ' · ' + it.basis) + '</div>' : '') +
      '</div>';
    }).join('');
  }

  /* ---------- ⑤ 실무 아카데미 — 실무 사례 ---------- */
  function renderCases() {
    var listHost = state.root && state.root.querySelector('[data-case-list]');
    var countHost = state.root && state.root.querySelector('[data-case-count]');
    var catsHost = state.root && state.root.querySelector('[data-case-cats]');
    if (!listHost) return;
    var t = T();
    var acad = academyData();
    if (state.phase2Error) { listHost.innerHTML = '<p class="rd-empty"><b>' + esc(t.acadError) + '</b></p>'; if (countHost) countHost.textContent = ''; if (catsHost) catsHost.innerHTML = ''; return; }
    if (!acad) { listHost.innerHTML = '<p class="rd-empty">' + esc(t.acadLoading) + '</p>'; if (countHost) countHost.textContent = ''; if (catsHost) catsHost.innerHTML = ''; return; }
    var cats = acad.caseCats || [{ id: 'all', ko: '전체', ja: '全体' }];
    var catName = {};
    cats.forEach(function (c) { catName[c.id] = state.lang === 'ja' ? c.ja : c.ko; });
    if (catsHost) {
      catsHost.innerHTML = cats.map(function (c) {
        return '<button type="button" class="rd-chip" data-case-cat="' + esc(c.id) + '" aria-pressed="' + (state.caseCat === c.id ? 'true' : 'false') + '">' + esc(catName[c.id]) + '</button>';
      }).join('');
    }
    var list = (acad.cases || []).filter(function (it) {
      if (state.caseCat !== 'all' && it.cat !== state.caseCat) return false;
      return matchesStandard(it);
    });
    if (countHost) countHost.textContent = tp(t.caseCount, { n: list.length }) + (state.lang === 'ja' ? ' · ' + t.acadJaNote : '');
    if (!list.length) {
      listHost.innerHTML = '<div class="rd-guide-empty"><b>' + esc(t.termEmptyTitle) + '</b>' + esc(t.termEmpty) + '</div>';
      return;
    }
    listHost.innerHTML = list.map(function (it) {
      var open = !!state.caseOpen[it.id];
      var judg = (it.judgment || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
      return '<section class="rd-acc' + (open ? ' open' : '') + '" data-standard="' + esc(standardOf(it)) + '">' +
        '<button type="button" class="rd-acc-head" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="rd-case-b-' + esc(it.id) + '" data-case-toggle="' + esc(it.id) + '">' +
          '<span class="rd-acc-main"><span class="rd-acc-t"><span>' + esc(it.title) + '</span>' + (it.tag ? '<span class="rd-acc-tag">' + esc(it.tag) + '</span>' : '') + '</span>' +
          '<span class="rd-acc-sum">' + esc(it.summary || '') + '</span></span>' +
          '<span class="rd-acc-chev" aria-hidden="true"></span>' +
        '</button>' +
        '<div class="rd-acc-body" id="rd-case-b-' + esc(it.id) + '">' +
          (it.situation ? '<div class="rd-case-sec"><h5>' + esc(t.caseSituation) + '</h5><p>' + esc(it.situation) + '</p></div>' : '') +
          (judg ? '<div class="rd-case-sec"><h5>' + esc(t.caseJudgment) + '</h5><ol>' + judg + '</ol></div>' : '') +
          (it.basis ? '<div class="rd-case-sec"><h5>' + esc(t.caseBasis) + '</h5><div class="rd-basis-line">' + esc(it.basis) + '</div></div>' : '') +
        '</div>' +
      '</section>';
    }).join('');
  }

  /* ---------- ⑤ 실무 아카데미 — 검사·감사 대응 체크리스트 ---------- */
  function renderInspect() {
    var host = state.root && state.root.querySelector('[data-inspect-body]');
    if (!host) return;
    var t = T();
    var acad = academyData();
    if (state.phase2Error) { host.innerHTML = '<p class="rd-empty"><b>' + esc(t.acadError) + '</b></p>'; return; }
    if (!acad) { host.innerHTML = '<p class="rd-empty">' + esc(t.acadLoading) + '</p>'; return; }
    var groups = acad.inspect || [];
    var total = 0, done = 0;
    groups.forEach(function (g) { (g.items || []).forEach(function (it) { total++; if (state.inspectChecks[it.id]) done++; }); });
    var pct = total ? Math.round(done / total * 100) : 0;
    var html = '<div class="rd-prog"><div class="rd-prog-head"><span>' + esc(t.checkOverall) + '</span><b>' + esc(tp(t.inspectDone, { d: done, t: total })) + '</b></div>' +
      '<div class="rd-prog-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div></div>';
    html += '<div class="rd-acc-list">' + groups.map(function (g) {
      var open = state.inspectOpen[g.id] !== undefined ? !!state.inspectOpen[g.id] : (g.id === 'prep');
      var gd = 0;
      (g.items || []).forEach(function (it) { if (state.inspectChecks[it.id]) gd++; });
      var title = state.lang === 'ja' && g.title_ja ? g.title_ja : g.title;
      var items = (g.items || []).map(function (it) {
        var checked = !!state.inspectChecks[it.id];
        return '<label class="rd-chk' + (checked ? ' done' : '') + '"><input type="checkbox" data-inspect-id="' + esc(it.id) + '"' + (checked ? ' checked' : '') + '><span>' + esc(it.text) + '</span></label>';
      }).join('');
      return '<section class="rd-acc' + (open ? ' open' : '') + '">' +
        '<button type="button" class="rd-acc-head" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="rd-insp-b-' + esc(g.id) + '" data-inspect-toggle="' + esc(g.id) + '">' +
          '<span class="rd-acc-main"><span class="rd-acc-t"><span>' + esc(title) + '</span></span>' +
          '<span class="rd-acc-sum">' + esc(tp(t.inspectDone, { d: gd, t: (g.items || []).length })) + '</span></span>' +
          '<span class="rd-acc-chev" aria-hidden="true"></span>' +
        '</button>' +
        '<div class="rd-acc-body" id="rd-insp-b-' + esc(g.id) + '"><div class="rd-chk-list">' + items + '</div></div>' +
      '</section>';
    }).join('') + '</div>';
    if (state.lang === 'ja') html += '<p class="rd-note">' + esc(t.acadJaNote) + '</p>';
    host.innerHTML = html;
  }

  /* ---------- ⑤ 실무 아카데미 — 판단 퀴즈 ---------- */
  function quizQuestions() {
    var acad = academyData();
    if (!acad) return [];
    return (acad.quiz || []).filter(matchesStandard);
  }
  function renderQuiz() {
    var host = state.root && state.root.querySelector('[data-quiz-body]');
    if (!host) return;
    var t = T();
    if (state.phase2Error) { host.innerHTML = '<p class="rd-empty"><b>' + esc(t.acadError) + '</b></p>'; return; }
    if (!academyData()) { host.innerHTML = '<p class="rd-empty">' + esc(t.acadLoading) + '</p>'; return; }
    var qs = quizQuestions();
    if (!qs.length) { host.innerHTML = '<div class="rd-guide-empty"><b>' + esc(t.termEmptyTitle) + '</b>' + esc(t.termEmpty) + '</div>'; return; }
    var qz = state.quiz;
    if (qz.idx >= qs.length) qz.idx = 0;
    if (qz.finished) {
      var pct = Math.round(qz.score / qs.length * 100);
      var msg = pct >= 90 ? t.quizResultMsg1 : (pct >= 70 ? t.quizResultMsg2 : t.quizResultMsg3);
      var wrong = [];
      qs.forEach(function (q, i) { if (qz.answers[i] !== q.answer) wrong.push({ q: q, i: i, picked: qz.answers[i] }); });
      var review = wrong.length
        ? '<div class="rd-quiz-review"><h4>' + esc(t.quizReview) + '</h4><ol>' + wrong.map(function (w) {
            return '<li><b>Q' + (w.i + 1) + '. ' + esc(w.q.question) + '</b><br>' + esc(t.quizAnswer + ': ' + String.fromCharCode(65 + w.q.answer) + '. ' + w.q.options[w.q.answer]) + '<br>' + esc(w.q.explanation) + '</li>';
          }).join('') + '</ol></div>'
        : '<p class="rd-note"><b>' + esc(t.quizWrongListNone) + '</b></p>';
      host.innerHTML =
        '<div class="rd-quiz-result"><div class="rd-quiz-top" style="justify-content:center"><b>' + esc(t.quizResultTitle) + '</b></div>' +
        '<div class="score">' + esc(tp(t.quizResultScore, { s: qz.score, n: qs.length })) + '</div>' +
        '<p class="msg">' + esc(msg) + '</p>' +
        '<p class="rd-note" style="margin:0 0 10px">' +
          (qz.best != null ? esc(tp(t.quizBest, { s: qz.best, n: qs.length })) + ' · ' : '') +
          esc(tp(t.quizPlays, { n: qz.plays || 0 })) + '</p>' +
        review +
        '<div class="rd-quiz-actions" style="justify-content:center"><button type="button" class="rd-btn" data-quiz-retry>' + esc(t.quizRetry) + '</button></div>' +
        '<p class="rd-note">' + esc(t.quizStored) + '</p></div>';
      return;
    }
    var q = qs[qz.idx];
    var answered = qz.selected !== null;
    var pctDone = Math.round((qz.idx) / qs.length * 100);
    var opts = q.options.map(function (op, i) {
      var cls = '';
      if (answered) {
        if (i === q.answer) cls = ' correct';
        else if (i === qz.selected) cls = ' wrong';
        else cls = ' muted';
      }
      return '<button type="button" class="rd-quiz-opt' + cls + '" data-quiz-opt="' + i + '"' + (answered ? ' disabled' : '') + '>' +
        '<span class="k">' + String.fromCharCode(65 + i) + '</span><span>' + esc(op) + '</span></button>';
    }).join('');
    var fb = '';
    if (answered) {
      var ok = qz.selected === q.answer;
      fb = '<div class="rd-quiz-fb ' + (ok ? 'ok' : 'ng') + '" role="status"><b>' + esc(ok ? t.quizCorrect : t.quizWrong) + '</b>' +
        (ok ? '' : '<span class="ans">' + esc(t.quizAnswer + ': ' + String.fromCharCode(65 + q.answer) + '. ' + q.options[q.answer]) + '</span>') +
        '<div style="margin-top:4px">' + esc(t.quizExplanation) + ': ' + esc(q.explanation) + '</div>' +
        '<span class="basis">' + esc(t.termBasis + ' · ' + (q.basis || '')) + '</span></div>';
    }
    var isLast = qz.idx === qs.length - 1;
    host.innerHTML =
      '<div class="rd-quiz-top"><span>' + esc(tp(t.quizProgress, { i: qz.idx + 1, n: qs.length })) + '</span>' +
        '<span><b>' + esc(tp(t.quizScore, { s: qz.score })) + '</b>' +
        (qz.best != null ? ' · ' + esc(tp(t.quizBest, { s: qz.best, n: qs.length })) : '') + '</span></div>' +
      '<div class="rd-prog-track" style="margin-bottom:12px"><i style="width:' + pctDone + '%"></i></div>' +
      '<div class="rd-quiz-scen">' + esc(q.scenario || '') + '</div>' +
      '<div class="rd-quiz-q">' + esc(q.question || '') + '</div>' +
      '<div class="rd-quiz-opts">' + opts + '</div>' + fb +
      (answered ? '<div class="rd-quiz-actions"><button type="button" class="rd-btn" data-quiz-next>' + esc(isLast ? t.quizSeeResult : t.quizNext) + '</button></div>' : '') +
      (state.lang === 'ja' ? '<p class="rd-note">' + esc(t.acadJaNote) + '</p>' : '');
  }
  function answerQuiz(opt) {
    var qs = quizQuestions();
    var qz = state.quiz;
    if (!qs.length || qz.finished || qz.selected !== null) return;
    var q = qs[qz.idx];
    qz.selected = opt;
    qz.answers[qz.idx] = opt;
    if (opt === q.answer) qz.score++;
    renderQuiz();
  }
  function nextQuiz() {
    var qs = quizQuestions();
    var qz = state.quiz;
    if (qz.selected === null) return;
    if (qz.idx < qs.length - 1) {
      qz.idx++;
      qz.selected = null;
    } else {
      qz.finished = true;
      qz.plays = (qz.plays || 0) + 1;
      qz.last = qz.score;
      if (qz.best == null || qz.score > qz.best) qz.best = qz.score;
      lsSet(LS_QUIZ, { best: qz.best, last: qz.last, plays: qz.plays });
    }
    renderQuiz();
  }
  function renderAcademy() {
    if (!state.root) return;
    renderTerms();
    renderCases();
    renderInspect();
    renderQuiz();
  }
  function applyCaseView() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-case-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.caseView === state.caseView ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-case-panel]').forEach(function (p) {
      p.hidden = p.dataset.casePanel !== state.caseView;
    });
  }
  function applyAcadView() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-acad-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.acadView === state.acadView ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-acad-panel]').forEach(function (p) {
      p.hidden = p.dataset.acadPanel !== state.acadView;
    });
    applyCaseView();
    renderAcademy();
  }

  /* =========================================================
     13. 서브 화면 전환·프리셋
     ========================================================= */
  /* 상단 세그먼트 내비: 화살표·페이드·도트 상태 (감독규정 5개 / IFRS 7개 중 보이는 내비 하나) */
  function activeTopNav() {
    if (!state.root) return null;
    var navs = state.root.querySelectorAll('.rd-topnav');
    for (var i = 0; i < navs.length; i++) {
      var n = navs[i];
      if (n.hidden) continue;
      var p = n.parentElement;
      if (p && p.closest && p.closest('[hidden]')) continue;
      return n;
    }
    return null;
  }
  function topSegEl() {
    var nav = activeTopNav();
    return nav ? nav.querySelector('.rd-seg') : null;
  }
  function centerSubButton(val, smooth) {
    var seg = topSegEl();
    if (!seg) return;
    var btn = seg.querySelector('[data-sub="' + val + '"], [data-ifrs-sub="' + val + '"]');
    if (!btn || seg.scrollWidth <= seg.clientWidth + 2) return;
    try {
      var br = btn.getBoundingClientRect(), sr = seg.getBoundingClientRect();
      var max = seg.scrollWidth - seg.clientWidth;
      var target = seg.scrollLeft + (br.left - sr.left) - (seg.clientWidth - br.width) / 2;
      target = Math.max(0, Math.min(max, target));
      if (typeof seg.scrollTo === 'function') seg.scrollTo({ left: target, behavior: smooth === false ? 'auto' : 'smooth' });
      else seg.scrollLeft = target;
    } catch (e) {}
  }
  var topNavRaf = 0;
  function updateTopNav() {
    if (!state.root) return;
    var nav = activeTopNav();
    if (!nav) return;
    var seg = nav.querySelector('.rd-seg');
    var prev = nav.querySelector('[data-sub-nav="prev"]');
    var next = nav.querySelector('[data-sub-nav="next"]');
    if (!seg || !prev || !next) return;
    nav.classList.remove('rd-nav-static');
    var max = seg.scrollWidth - seg.clientWidth;
    if (max <= 2) {
      nav.classList.add('rd-nav-static');
      seg.classList.remove('is-more-l', 'is-more-r');
      prev.disabled = true; next.disabled = true;
      return;
    }
    /* scroll-snap(align start) 때문에 맨 처음에도 scrollLeft 가 패딩(약 6px)만큼 잡히므로
       첫/마지막 버튼의 실제 가장자리를 기준으로 더 스크롤할 내용이 있는지 판단합니다. */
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
    prev.disabled = !canL; next.disabled = !canR;
  }
  function scheduleTopNav() {
    if (topNavRaf) return;
    topNavRaf = requestAnimationFrame(function () { topNavRaf = 0; updateTopNav(); });
  }
  var topNavRO = null;
  function bindTopNav() {
    if (!state.root) return;
    var nav = activeTopNav();
    if (!nav) return;
    var seg = nav.querySelector('.rd-seg');
    if (seg && !seg.dataset.rdScrollBound) {
      seg.addEventListener('scroll', scheduleTopNav, { passive: true });
      seg.dataset.rdScrollBound = '1';
    }
    if (topNavRO) { try { topNavRO.disconnect(); } catch (e) {} }
    if (typeof ResizeObserver !== 'undefined') {
      topNavRO = new ResizeObserver(function () { scheduleTopNav(); });
      topNavRO.observe(nav);
      if (seg) topNavRO.observe(seg);
    }
    scheduleTopNav();
    if (document.fonts && document.fonts.ready) {
      try { document.fonts.ready.then(function () { scheduleTopNav(); }); } catch (e) {}
    }
  }

  function applySub() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-sub]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.sub === state.sub ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-sub-dot]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.subDot === state.sub ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-panel]').forEach(function (p) {
      p.hidden = state.mode === 'ifrs9' || p.dataset.panel !== state.sub;
    });
    applyRadarView();
    applyCalcView();
    applyGuideView();
    applyPeerView();
    applyCalView();
    applyAcadView();
    scheduleTopNav();
    if (state.sub === 'radar' && !state.radar && !state.radarLoading) loadRadar();
    if ((state.sub === 'calendar' || state.sub === 'academy') && !state.phase2 && !state.phase2Loading) loadPhase2();
  }

  /* ① 실무 계산기 내부: 1. 등급별 잔액 · KPI / 2. 시나리오 · 역산 */
  function applyCalcView() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-calc-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.calcView === state.calcView ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-calc-panel]').forEach(function (p) {
      p.hidden = p.dataset.calcPanel !== state.calcView;
    });
    renderBaseSummary(computeBase());
    if (state.calcView === 'sim') updateSimOut();
    else updateCalc();
  }

  /* ② 규정·판단 가이드 내부: A. 선택형 판단 내비게이터 / B. 감독규정 · 가이드 검색 */
  function applyGuideView() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-guide-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.guideView === state.guideView ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-guide-panel]').forEach(function (p) {
      p.hidden = p.dataset.guidePanel !== state.guideView;
    });
    if (state.guideView === 'nav') renderNav(); else renderGuide();
  }

  function applyPreset(name) {
    if (name === 'standard') {
      state.bal = { normal: 5000, watch: 600, fixed: 300, doubtful: 150, loss: 50 };
      state.overdue = 250; state.provision = 380;
      state.assetType = 'general'; state.pfAged = false; state.multi = 'none';
      state.cleanup = { grade: 'prorata', amount: 200, saleRate: 50 };
      state.target = { npl: 6.0, saleRate: 50 };
      state.downgrade = { nAmt: 300, nTo: 'fixed', wAmt: 100, wTo: 'doubtful' };
    } else if (name === 'pf') {
      state.bal = { normal: 3200, watch: 800, fixed: 700, doubtful: 400, loss: 200 };
      state.overdue = 420; state.provision = 900;
      state.assetType = 'pf'; state.pfAged = true; state.multi = 'none';
      state.cleanup = { grade: 'fixed', amount: 300, saleRate: 40 };
      state.target = { npl: 15.0, saleRate: 40 };
      state.downgrade = { nAmt: 200, nTo: 'fixed', wAmt: 100, wTo: 'doubtful' };
    } else {
      state.bal = { normal: 0, watch: 0, fixed: 0, doubtful: 0, loss: 0 };
      state.overdue = 0; state.provision = 0;
      state.assetType = 'general'; state.pfAged = false; state.multi = 'none';
      state.cleanup = { grade: 'prorata', amount: 0, saleRate: 50 };
      state.target = { npl: 0, saleRate: 50 };
      state.downgrade = { nAmt: 0, nTo: 'fixed', wAmt: 0, wTo: 'doubtful' };
    }
    syncBaseInputs();
    syncBaseControls();
    updateCalc();
    renderSim();
  }

  /* =========================================================
     14. 이벤트
     ========================================================= */
  function onRootClick(e) {
    var b = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!b || !state.root.contains(b)) return;

    if (b.dataset.regime) {
      setRegime(b.dataset.regime === 'ifrs9' ? 'ifrs9' : 'fss');
      return;
    }
    if (b.dataset.ifrsRetry !== undefined) {
      ifrsFail = false; ifrsPromise = null;
      state.root.querySelector('#rd-ifrs-host').innerHTML = '';
      mountIfrs();
      return;
    }

    if (b.dataset.subNav) {
      // 상단 5세그먼트 내비 좌우 화살표: 한 칸(약 160px)씩 부드럽게 스크롤
      var navBox = b.closest('.rd-topnav');
      var navSeg = navBox ? navBox.querySelector('.rd-seg') : null;
      if (navSeg) {
        var dir = b.dataset.subNav === 'prev' ? -1 : 1;
        var step = Math.max(120, Math.min(200, Math.round(navSeg.clientWidth * 0.6)));
        if (typeof navSeg.scrollBy === 'function') navSeg.scrollBy({ left: dir * step, behavior: 'smooth' });
        else navSeg.scrollLeft += dir * step;
        scheduleTopNav();
      }
      return;
    }
    if (b.dataset.sub || b.dataset.subDot) {
      state.sub = b.dataset.sub || b.dataset.subDot;
      applySub();
      // 상단 가로 스크롤 필만 부드럽게 가운데로 맞춥니다(.rd-head 의 overflow:hidden 은 건드리지 않음)
      centerSubButton(state.sub, true);
      scheduleTopNav();
      return;
    }
    if (b.dataset.radarView !== undefined) { state.radarView = b.dataset.radarView; applyRadarView(); return; }
    if (b.dataset.radarRetry !== undefined) { state.radar = null; state.radarError = false; state.radarLoading = false; loadRadar(); return; }
    if (b.dataset.calcView) { state.calcView = b.dataset.calcView; applyCalcView(); return; }
    if (b.dataset.guideView) { state.guideView = b.dataset.guideView; applyGuideView(); return; }
    if (b.dataset.preset) { applyPreset(b.dataset.preset); return; }
    if (b.dataset.asset) { state.assetType = b.dataset.asset; updateCalc(); renderSim(); return; }
    if (b.dataset.pfaged !== undefined) { state.pfAged = b.dataset.pfaged === '1'; updateCalc(); renderSim(); return; }
    if (b.dataset.multi) { state.multi = b.dataset.multi; updateCalc(); renderSim(); return; }
    if (b.dataset.scenario) { state.scenario = b.dataset.scenario; renderSim(); return; }
    if (b.dataset.cleanGrade) { state.cleanup.grade = b.dataset.cleanGrade; renderSim(); return; }
    if (b.dataset.downTo) {
      if (b.dataset.downTo === 'n') state.downgrade.nTo = b.dataset.val;
      else state.downgrade.wTo = b.dataset.val;
      renderSim(); return;
    }
    if (b.dataset.navType) {
      state.nav.type = b.dataset.navType;
      state.nav.situation = 'normal';
      if (state.nav.type === 'pf') { state.nav.pfStage = 'bridge'; state.nav.pfFlag = 'good'; }
      renderNav(); return;
    }
    if (b.dataset.navSit) { state.nav.situation = b.dataset.navSit; renderNav(); return; }
    if (b.dataset.navStage) {
      state.nav.pfStage = b.dataset.navStage;
      state.nav.pfFlag = 'good';
      renderNav(); return;
    }
    if (b.dataset.navFlag) { state.nav.pfFlag = b.dataset.navFlag; renderNav(); return; }
    if (b.dataset.navCollat) { state.nav.collateral = b.dataset.navCollat; renderNav(); return; }
    if (b.dataset.guideCat) { state.guideCat = b.dataset.guideCat; renderGuideCats(); renderGuideList(); return; }
    if (b.dataset.guideToggle) {
      var id = b.dataset.guideToggle;
      state.guideOpen[id] = !state.guideOpen[id];
      renderGuideList(); return;
    }
    if (b.dataset.guideAll) {
      var open = b.dataset.guideAll === 'open';
      filteredGuideCards().forEach(function (c) { state.guideOpen[c.id] = open; });
      renderGuideList(); return;
    }
    /* ③ 경쟁사 비교 */
    if (b.dataset.peerView !== undefined) { state.peerView = b.dataset.peerView; applyPeerView(); return; }
    if (b.dataset.peerMetric !== undefined) { state.peerMetric = b.dataset.peerMetric; renderPeerChips(); renderPeerRank(); return; }
    if (b.dataset.trendMetric !== undefined) { state.trendMetric = b.dataset.trendMetric; renderPeerChips(); renderPeerTrend(); return; }
    if (b.dataset.trendPeriod !== undefined) {
      state.trendPeriod = b.dataset.trendPeriod;
      state.root.querySelectorAll('[data-trend-period]').forEach(function (x) {
        x.setAttribute('aria-pressed', x.dataset.trendPeriod === state.trendPeriod ? 'true' : 'false');
      });
      renderPeerTrend(); return;
    }
    /* ④ 업무 캘린더 */
    if (b.dataset.calView !== undefined) { state.calView = b.dataset.calView; applyCalView(); return; }
    if (b.dataset.checkGroup !== undefined) { state.checkGroup = b.dataset.checkGroup; renderChecklist(); return; }
    if (b.dataset.checkReset !== undefined) { state.checks = {}; lsSet(LS_CHECK, {}); renderChecklist(); return; }
    if (b.dataset.schedKind !== undefined) { state.schedKind = b.dataset.schedKind; renderSchedule(); return; }
    if (b.dataset.schedPast !== undefined) { state.showPast = b.dataset.schedPast === '1'; renderSchedule(); return; }
    /* ⑤ 실무 아카데미 */
    if (b.dataset.acadView !== undefined) { state.acadView = b.dataset.acadView; applyAcadView(); return; }
    if (b.dataset.caseView !== undefined) { state.caseView = b.dataset.caseView; applyCaseView(); return; }
    if (b.dataset.termCat !== undefined) { state.termCat = b.dataset.termCat; renderTerms(); return; }
    if (b.dataset.caseCat !== undefined) { state.caseCat = b.dataset.caseCat; renderCases(); return; }
    if (b.dataset.caseToggle !== undefined) {
      var caseId = b.dataset.caseToggle;
      state.caseOpen[caseId] = !state.caseOpen[caseId];
      renderCases(); return;
    }
    if (b.dataset.inspectToggle !== undefined) {
      var inspId = b.dataset.inspectToggle;
      state.inspectOpen[inspId] = !(state.inspectOpen[inspId] !== undefined ? !!state.inspectOpen[inspId] : (inspId === 'prep'));
      renderInspect(); return;
    }
    if (b.dataset.inspectReset !== undefined) { state.inspectChecks = {}; lsSet(LS_INSPECT, {}); renderInspect(); return; }
    if (b.dataset.quizOpt !== undefined) { answerQuiz(Number(b.dataset.quizOpt)); return; }
    if (b.dataset.quizNext !== undefined) { nextQuiz(); return; }
    if (b.dataset.quizRetry !== undefined) { initQuiz(); renderQuiz(); return; }
  }

  function onRootInput(e) {
    var t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.bal) {
      state.bal[t.dataset.bal] = t.value;
      updateCalc();
    } else if (t.dataset.field) {
      state[t.dataset.field] = t.value;
      updateCalc();
    } else if (t.dataset.sim) {
      var map = SIM_INPUTS[t.dataset.sim];
      if (map) { state[map[0]][map[1]] = t.value; updateSimOut(); }
    } else if (t.id === 'rd-guide-search') {
      state.guideQuery = t.value;
      renderGuideList();
    } else if (t.dataset.termSearch !== undefined) {
      state.termQuery = t.value;
      renderTerms();
    }
  }

  function onRootChange(e) {
    var t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.checkId) {
      if (t.checked) state.checks[t.dataset.checkId] = true; else delete state.checks[t.dataset.checkId];
      lsSet(LS_CHECK, state.checks);
      renderChecklist();
    } else if (t.dataset.inspectId) {
      if (t.checked) state.inspectChecks[t.dataset.inspectId] = true; else delete state.inspectChecks[t.dataset.inspectId];
      lsSet(LS_INSPECT, state.inspectChecks);
      renderInspect();
    }
  }

  /* =========================================================
     15. 마운트·언어 전환
     ========================================================= */
  function rerenderAll() {
    if (!state.root) return;
    var active = document.activeElement;
    state.root.innerHTML = buildSkeleton();
    bindTopNav();
    // 스켈레톤이 다시 그려졌으므로 입력값·칩 상태를 다시 맞춥니다.
    syncBaseInputs();
    syncBaseControls();
    applyRegime();
    renderSim();
    renderGuide();
    void active;
  }

  function observeLang() {
    if (langObserver) return;
    if (typeof MutationObserver === 'undefined') return;
    langObserver = new MutationObserver(function () {
      var j = isJa();
      if (j !== (state.lang === 'ja')) {
        state.lang = j ? 'ja' : 'ko';
        rerenderAll();
      }
    });
    langObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  function mount(root) {
    if (!root) root = document.getElementById('risk-root');
    if (!root) return;
    if (state.mounted && state.root === root) return;
    state.root = root;
    state.lang = isJa() ? 'ja' : 'ko';
    loadProgress();
    injectCSS();
    root.innerHTML = buildSkeleton();
    bindTopNav();
    if (!root.dataset.rdBound) {
      root.addEventListener('click', onRootClick);
      root.addEventListener('input', onRootInput);
      root.addEventListener('change', onRootChange);
      root.dataset.rdBound = '1';
    }
    if (!state._rdResizeBound) {
      window.addEventListener('resize', scheduleTopNav);
      window.addEventListener('orientationchange', scheduleTopNav);
      state._rdResizeBound = true;
    }
    state.mounted = true;
    syncBaseInputs();
    syncBaseControls();
    applyRegime();
    renderSim();
    renderGuide();
    loadGuide();
    observeLang();
  }

  function activate() {
    var r = document.getElementById('risk-root');
    if (!state.mounted) mount(r);
    else if (state.root && !state.root.firstChild) mount(state.root);
    else if (state.mode === 'ifrs9' && window.RiskIFRS) { try { window.RiskIFRS.activate(); } catch (e) {} }
    else scheduleTopNav();
  }

  /* =========================================================
     16. 기준 체계 전환 (🏛️ 감독규정 FSS ↔ 📘 K-IFRS 9호·7호)
     ---------------------------------------------------------
     · 감독규정 체계(fss)가 기본값 — 기존 5개 도구는 그대로 유지
     · K-IFRS 9호·7호를 선택할 때만 /risk-ifrs.js 와 /risk-ifrs.json 을
       지연 로딩(lazy-load)하고 메모리 캐시(ifrsPromise · window.RiskIFRS · state.data)합니다.
     · IFRS 진입점인 CALC_REGIMES 'ifrs9' 체계도 이때 등록됩니다.
     ========================================================= */
  var ifrsPromise = null;
  var ifrsFail = false;

  function loadIfrs() {
    if (window.RiskIFRS) return Promise.resolve(window.RiskIFRS);
    if (ifrsPromise) return ifrsPromise;
    ifrsPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = '/risk-ifrs.js';
      s.async = true;
      s.onload = function () {
        if (window.RiskIFRS) {
          try { registerRegime('ifrs9', window.RiskIFRS.regime); } catch (e) {}
          resolve(window.RiskIFRS);
        } else { ifrsPromise = null; reject(new Error('risk-ifrs-no-api')); }
      };
      s.onerror = function () { ifrsPromise = null; reject(new Error('risk-ifrs-load-failed')); };
      document.head.appendChild(s);
    });
    return ifrsPromise;
  }

  function mountIfrs() {
    if (!state.root) return;
    var host = state.root.querySelector('#rd-ifrs-host');
    var navHost = state.root.querySelector('#rd-ifrs-nav');
    if (!host) return;
    var t = T();
    if (ifrsFail) {
      host.innerHTML = '<section class="rd-card"><p class="rd-empty">' + esc(t.ifrsLoadError) + '</p>' +
        '<div class="rd-quiz-actions" style="justify-content:center"><button type="button" class="rd-btn ghost" data-ifrs-retry>' + esc(t.ifrsRetry) + '</button></div></section>';
      return;
    }
    if (window.RiskIFRS) {
      try { window.RiskIFRS.mount(host, navHost); } catch (e) { console.warn('risk ifrs:', e); }
      bindTopNav();
      scheduleTopNav();
      return;
    }
    host.innerHTML = '<section class="rd-card"><p class="rd-empty">' + esc(t.ifrsLoading) + '</p></section>';
    loadIfrs().then(function () {
      if (state.mode !== 'ifrs9') return;
      mountIfrs();
    }).catch(function () {
      ifrsFail = true;
      if (state.mode === 'ifrs9') mountIfrs();
    });
  }

  function applyRegime() {
    if (!state.root) return;
    var t = T();
    var isIfrs = state.mode === 'ifrs9';
    state.root.querySelectorAll('[data-regime]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.regime === state.mode ? 'true' : 'false');
    });
    var fssNav = state.root.querySelector('[data-fss-nav]');
    if (fssNav) fssNav.hidden = isIfrs;
    var ifrsNav = state.root.querySelector('#rd-ifrs-nav');
    if (ifrsNav) ifrsNav.hidden = !isIfrs;
    var host = state.root.querySelector('#rd-ifrs-host');
    if (host) host.hidden = !isIfrs;
    var lead = state.root.querySelector('.rd-lead');
    if (lead) lead.textContent = isIfrs ? t.ifrsLead : t.lead;
    var ver = state.root.querySelector('.rd-ver');
    if (ver) ver.textContent = isIfrs ? t.ifrsVer : t.ver;
    var zt = state.root.querySelector('[data-zero-t]');
    if (zt) zt.textContent = isIfrs ? t.ifrsZeroT : t.zeroT;
    state.root.querySelectorAll('.rd-panel[data-panel]').forEach(function (p) {
      p.hidden = isIfrs || p.dataset.panel !== state.sub;
    });
    if (isIfrs) {
      mountIfrs();
    } else {
      applySub();
      bindTopNav();
      scheduleTopNav();
    }
  }

  function setRegime(r) {
    var next = r === 'ifrs9' ? 'ifrs9' : 'fss';
    if (next === state.mode) return;
    state.mode = next;
    applyRegime();
  }

  window.RiskDesk = {
    mount: mount,
    activate: activate,
    getState: function () { return state; },
    /* 체계(Regime) 플러그인 확장 포인트 — K-IFRS 제1109호 계산기 등록용(ifrs9) */
    registerRegime: registerRegime,
    regimes: function () { return Object.keys(CALC_REGIMES); },
    getRegime: function () { return currentRegime(); },
    setRegime: setRegime,
    getMode: function () { return state.mode; }
  };
})();
