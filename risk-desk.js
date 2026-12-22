/* 저축은행 업권현황 — 건전성 탭 (Risk Desk 1차: 실무 계산기 + 규정·판단 가이드)
 * -----------------------------------------------------------------------------
 * · index.html 의 switchTab('risk') / ?tab=risk 진입 시에만 지연 로드됩니다.
 * · 모든 계산·시뮬레이션은 브라우저(기기) 안에서만 처리하며 서버로 전송·저장하지 않습니다.
 *   (Zero-Data)
 * · 규정 근거: 「상호저축은행업감독규정」(2026-10-02 시행, 금융위 고시 제2026-40호)
 *   제36조·제38조, <별표 7>·<별표 7-1>·<별표 7-2>, K-IFRS 제1109호.
 * · 가이드 본문은 risk-guide.json 에서 함께 지연 로드합니다.
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.RiskDesk) return;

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
    sub: 'calc',
    calcView: 'balance',
    guideView: 'nav',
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
    guideOpen: {}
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
      subAria: '건전성 화면 전환',
      subCalc: '① 실무 계산기',
      subGuide: '② 규정·판단 가이드',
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
      subAria: '健全性画面の切り替え',
      subCalc: '① 実務計算機',
      subGuide: '② 規程・判断ガイド',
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
     5. 계산 로직
     ========================================================= */
  function baseRates() {
    if (state.assetType === 'corporate') return RATE_TABLE.corporate.slice();
    if (state.assetType === 'pf') return (state.pfAged ? RATE_TABLE.pfAged : RATE_TABLE.pfFresh).slice();
    return RATE_TABLE.general.slice();
  }
  function effRates() {
    var r = baseRates();
    if (state.assetType === 'general' && state.multi !== 'none') {
      var k = state.multi === 'm7' ? 1.5 : 1.3;
      r = r.map(function (x) { return Math.min(100, x * k); });
    }
    return r;
  }
  function computeBase() {
    var b = GRADES.map(function (g) { return num(state.bal[g.key]); });
    var total = b.reduce(function (s, x) { return s + x; }, 0);
    var npe = b[2] + b[3] + b[4];
    var sub = b[1] + npe;
    var ov = num(state.overdue);
    var held = num(state.provision);
    var rates = effRates();
    var prov = b.map(function (x, i) { return x * rates[i] / 100; });
    var minProv = prov.reduce(function (s, x) { return s + x; }, 0);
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
  function calcCleanup(base) {
    if (base.total <= 0) return null;
    var req = num(state.cleanup.amount);
    if (req <= 0) return null;
    var g = state.cleanup.grade;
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
    var saleRate = Math.min(100, Math.max(0, num(state.cleanup.saleRate)));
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
  function calcTarget(base) {
    if (base.total <= 0) return null;
    var cur = base.npl * 100;
    var t = num(state.target.npl);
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
    var saleRate = Math.min(100, Math.max(0, num(state.target.saleRate)));
    var proceeds = need * saleRate / 100;
    return {
      already: false, current: cur, target: t, need: need,
      afterTotal: base.total - need,
      afterNpl: base.total - need > 0 ? (base.npe - need) / (base.total - need) : 0,
      released: released, proceeds: proceeds, pnl: proceeds + released - need
    };
  }

  /* 신규 부실·등급 하향 */
  function calcDowngrade(base) {
    if (base.total <= 0) return null;
    var d = state.downgrade;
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
    padding:24px 26px 22px; box-shadow:0 10px 30px rgba(15,34,70,.22); margin-bottom:16px; position:relative; overflow:hidden}
  .rd-head:after{content:""; position:absolute; right:-70px; top:-70px; width:220px; height:220px; border-radius:50%;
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
  .rd-seg{display:flex; gap:4px; background:#edf1f7; border-radius:14px; padding:5px; max-width:100%}
  .rd-head .rd-seg{background:rgba(255,255,255,.12); margin-top:16px}
  .rd-seg button{appearance:none; border:0; background:transparent; cursor:pointer; color:var(--ink-2);
    font-size:14px; font-weight:800; padding:9px 14px; border-radius:10px; white-space:nowrap; line-height:1.35;
    transition:background .18s, color .18s, box-shadow .18s; -webkit-tap-highlight-color:transparent}
  .rd-seg button:hover{color:var(--navy); background:#e2e8f0}
  .rd-seg button[aria-pressed="true"]{background:var(--navy); color:#fff; box-shadow:0 3px 10px rgba(18,38,78,.22)}
  .rd-head .rd-seg button{flex:1 1 0; color:#e2eaf8; padding:12px 10px; font-size:15.5px}
  .rd-head .rd-seg button:hover{background:rgba(255,255,255,.16); color:#fff}
  .rd-head .rd-seg button[aria-pressed="true"]{background:#fff; color:var(--navy); box-shadow:0 4px 14px rgba(0,0,0,.18)}
  .rd-seg.rd-seg-sm{border-radius:12px; padding:4px; gap:3px}
  .rd-seg.rd-seg-sm button{padding:8px 12px; font-size:13.5px; border-radius:9px; font-weight:700}
  .rd-seg button:focus-visible{outline:3px solid #93c5fd; outline-offset:2px}
  .rd-head .rd-seg button:focus-visible{outline-color:#bfdbfe}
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
    .rd-head .rd-seg button{padding:11px 6px; font-size:14.5px}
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
  }
  @media (max-width:360px){
    .rd-kpi .v{font-size:22px}
    .rd-kpi .l{font-size:12px}
    .rd-grow{grid-template-columns:68px minmax(0,1.1fr) 46px minmax(0,1.1fr); gap:5px}
    .rd-gname{font-size:12.5px}
    .rd-subseg button{font-size:11.5px; padding:8px 3px; letter-spacing:-.03em}
    .rd-pf-aged .rd-seg button{font-size:12px; padding:7px 7px}
  }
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

    return '<div class="rd">' +
      '<div class="rd-head">' +
        '<div class="rd-head-top"><h2 class="rd-title">' + esc(t.title) + ' <span class="rd-badge">' + esc(t.badge) + '</span></h2>' +
        '<span class="rd-ver">' + esc(t.ver) + '</span></div>' +
        '<p class="rd-lead">' + esc(t.lead) + '</p>' +
        '<div class="rd-zero" role="note">🔒 <span><b>' + esc(t.zeroB) + '</b> — ' + esc(t.zeroT) + '</span></div>' +
        '<div class="rd-seg" role="group" aria-label="' + esc(t.subAria) + '">' +
          '<button type="button" data-sub="calc">' + esc(t.subCalc) + '</button>' +
          '<button type="button" data-sub="guide">' + esc(t.subGuide) + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="rd-panel" data-panel="calc">' + calc + '</div>' +
      '<div class="rd-panel" data-panel="guide" hidden>' + guide + '</div>' +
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
      return '<section class="rd-acc' + (open ? ' open' : '') + '" data-acc-id="' + esc(c.id) + '">' +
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
     13. 서브 화면 전환·프리셋
     ========================================================= */
  function applySub() {
    if (!state.root) return;
    state.root.querySelectorAll('[data-sub]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.sub === state.sub ? 'true' : 'false');
    });
    state.root.querySelectorAll('[data-panel]').forEach(function (p) {
      p.hidden = p.dataset.panel !== state.sub;
    });
    applyCalcView();
    applyGuideView();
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

    if (b.dataset.sub) { state.sub = b.dataset.sub; applySub(); return; }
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
    }
  }

  /* =========================================================
     15. 마운트·언어 전환
     ========================================================= */
  function rerenderAll() {
    if (!state.root) return;
    var active = document.activeElement;
    state.root.innerHTML = buildSkeleton();
    // 스켈레톤이 다시 그려졌으므로 입력값·칩 상태를 다시 맞춥니다.
    syncBaseInputs();
    syncBaseControls();
    applySub();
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
    injectCSS();
    root.innerHTML = buildSkeleton();
    if (!root.dataset.rdBound) {
      root.addEventListener('click', onRootClick);
      root.addEventListener('input', onRootInput);
      root.dataset.rdBound = '1';
    }
    state.mounted = true;
    syncBaseInputs();
    syncBaseControls();
    applySub();
    renderSim();
    renderGuide();
    loadGuide();
    observeLang();
  }

  function activate() {
    var r = document.getElementById('risk-root');
    if (!state.mounted) mount(r);
    else if (state.root && !state.root.firstChild) mount(state.root);
  }

  window.RiskDesk = {
    mount: mount,
    activate: activate,
    getState: function () { return state; }
  };
})();
