/* 저축은행 업권현황 — 건전성 탭 · IFRS Risk Desk (K-IFRS 제1109호 · 제1107호)
 * -----------------------------------------------------------------------------
 * · 건전성 히어로의 기준 체계 전환에서 `📘 K-IFRS 9호·7호`를 선택할 때만
 *   risk-desk.js 가 이 파일(risk-ifrs.js)과 risk-ifrs.json 을 지연 로딩합니다.
 * · 7개 세그먼트: ① Stage Navigator · ② ECL Simulator · ③ ECL Bridge ·
 *   ④ DCF Calculator · ⑤ FLI Monitor · ⑥ Overlay & 감사·결산 · ⑦ IFRS Peer Monitor
 * · 모든 계산·체크리스트는 브라우저(기기) 안에서만 처리합니다(Zero-Data / localStorage 전용).
 *   파일 업로드·고객정보·실제 여신/내부 모형 파라미터는 받지 않으며, 공개정보와 가상 데이터만 사용합니다.
 * · 공시 수치(⑦ Peer Monitor)는 2025년 사업보고서·20-F 공개 주석(XBRL)에서 직접 확인한 값만 기재하고,
 *   확인하지 못한 항목은 빈값(—)으로 둡니다(추정 금지).
 * · 지도 없이 등록되는 CALC_REGIMES 확장 포인트: window.RiskIFRS.regime → RiskDesk.registerRegime('ifrs9', …)
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.RiskIFRS) return;

  var LS_CHK = 'sb_ifrs_checks_v1';
  var SEGS = ['stage', 'ecl', 'bridge', 'dcf', 'fli', 'overlay', 'peer'];
  var CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪'];

  /* =========================================================
     1. 상태
     ========================================================= */
  var state = {
    mounted: false, host: null, navHost: null, data: null, dataPromise: null, dataError: false,
    lang: 'ko', sub: 'stage',
    stageView: 'nav', eclView: 'basic', overlayView: 'guide',
    open: {},                       // 아코디언 열림 상태
    stageSel: { overdue: 'none', rating: 'none', qual: [], impair: [], poci: false },
    ecl: {
      s1: 3000, s2: 800, s3: 200, pd: 1.2, lgd: 35, lgd3: 55, eir: 6.0, mat: 3, lag: 1.5,
      tr12: 0, tr23: 0,
      scen: [
        { id: 'base', pdMul: 1.0, lgdMul: 1.0, w: 50 },
        { id: 'up', pdMul: 0.8, lgdMul: 0.95, w: 20 },
        { id: 'down', pdMul: 1.5, lgdMul: 1.1, w: 30 }
      ]
    },
    br: null,                        // bridge 입력 (프리셋에서 초기화)
    dcf: {
      book: 120, eir: 8.0, collAmt: 40, collT: 2.5,
      cfT: [1, 2, 3, 4], cfA: [20, 20, 15, 10]
    },
    fli: { pd: 1.2, lgd: 35, ead: 5000, mat: 3, eir: 6.0 },
    ov: { exposure: 1500, rate: 0.8, ecl: 120 },
    peerMetric: 'stage2',
    chkGroup: 'monthly', checks: {}
  };

  /* =========================================================
     2. 문구 (한/일)
     ========================================================= */
  var S = {
    ko: {
      unit: '억원', jo: '조원',
      loadFail: 'IFRS Risk Desk 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
      retry: '다시 불러오기',
      loading: 'IFRS Risk Desk를 불러오는 중…',
      segAria: 'IFRS Risk Desk 모듈', segPrevAria: '이전 모듈로 스크롤', segNextAria: '다음 모듈로 스크롤',
      segStage: '① Stage Navigator', segEcl: '② ECL Simulator', segBridge: '③ ECL Bridge',
      segDcf: '④ DCF Calculator', segFli: '⑤ FLI Monitor', segOverlay: '⑥ Overlay·감사결산', segPeer: '⑦ IFRS Peer',
      metaLine: 'K-IFRS 제1109호·제1107호 · 기준일 2026-12-22 · 공개 기준서·공개 공시 기반(Zero-Data)',
      foot: '🔒 Zero-Data — 모든 계산·시뮬레이션·체크리스트는 이 기기(브라우저) 안에서만 처리되며 서버로 전송·저장되지 않습니다. 공개정보와 가상 데이터만 사용하며, 실제 회계처리·충당금 산정 결과를 확정하지 않습니다. 기관 내부 정책·외부감사 판단이 우선합니다.',
      stageSubNav: '선택형 Stage 판단기', stageSubGuide: '규정·기준 비교 가이드',
      stageTag: 'Stage Navigator',
      stageNavTitle: '선택형 Stage 판단기', stageNavSub: '연체일수·신용등급 변화·정성 지표를 고르면 Stage와 근거 문단을 함께 보여 줍니다. (가상 입력 · 참고용)',
      gOverdue: '연체일수', ovNone: '연체 없음', ov29: '1~29일', ov89: '30~89일', ov90: '90일 이상',
      gRating: '신용등급 변동 (최초 인식 대비)', rtNone: '변동 없음', rtDn12: '1~2등급 하락', rtDn3: '3등급 이상 하락', rtJunk: '투자등급 → 투기등급',
      gQual: '정성 SICR 지표 (복수 선택 가능)', quCf: '현금흐름 악화·영업손실 지속', quForb: '만기연장·원리금 유예 요청', quLimit: '거래한도 감액·신규 여신 거절',
      gImpair: '신용손상 징후 (복수 선택 가능)', imLegal: '법정관리·회생 신청', imStop: '폐업·부도·지급불능', imMod: '채무조정 합의(원금 감면)', imColl: '담보 처분 후에도 회수 부족',
      gPoci: 'POCI 여부', pociNo: '해당 없음(일반 취득)', pociYes: 'POCI (취득 시 신용손상)', pociNote: 'POCI는 Stage 1·2·3 분류 밖의 별도 측정 범주입니다.',
      resKicker: '판단 결과 (참고)', stName1: 'Stage 1', stName2: 'Stage 2', stName3: 'Stage 3', stNameP: 'POCI',
      stBasis1: '12개월 ECL', stBasis2: '전체기간 ECL', stBasis3: '전체기간 ECL', stBasisP: '누적변동분 ECL',
      resMeasure: '측정·이자수익', resReasons: '판단 근거', resCite: '근거 문단', resExtra: '추가 검토 포인트',
      headline1: '최초 인식 이후 신용위험이 유의적으로 증가하지 않아 12개월 기대신용손실로 측정합니다.',
      headline2: '신용위험이 유의적으로 증가(SICR)해 전체기간 기대신용손실로 측정합니다.',
      headline3: '신용이 손상된 자산(Stage 3)으로 전체기간 기대신용손실을 측정합니다. 이자수익은 순액 기준입니다.',
      headlineP: '취득 시점에 신용이 손상된 POCI 자산 — 전체기간 ECL의 최초 인식 이후 누적변동분만 손실충당금으로 인식합니다.',
      measure1: '12개월 기대신용손실 · 이자수익 = 유효이자율 × 총장부금액(gross)',
      measure2: '전체기간 기대신용손실 · 이자수익 = 유효이자율 × 총장부금액(gross)',
      measure3: '전체기간 기대신용손실(개별평가 등) · 이자수익 = 유효이자율 × 상각후원가(순액)',
      measureP: '전체기간 ECL의 최초 인식 이후 누적변동분 · 이자수익 = 신용조정 유효이자율 × 상각후원가',
      whyNone: '현재 SICR·신용손상 지표가 선택되지 않았습니다 — Stage 1로 판단합니다(보고기간마다 재평가).',
      whyD90: '90일 이상 연체 — 부도·신용손상의 반증 가능한 추정(부록 A, B5.5.37)',
      whyLegal: '법정관리·회생 신청 — 신용손상 징후(부록 A)',
      whyStop: '폐업·부도·지급불능 — 신용손상 징후',
      whyMod: '원금 감면 등 채무조정 합의 — 불가피한 조건 완화(부록 A)',
      whyColl: '담보 처분 후에도 회수 부족 — 추정현금흐름 악화',
      whyD89: '30일 초과 연체 — SICR의 반증 가능한 추정(5.5.11, B5.5.19)',
      whyDn3: '신용등급 3등급 이상 하락 — 정량 SICR 지표',
      whyJunk: '투자등급 → 투기등급 하락 — 저신용위험 간주(5.5.10) 배제, SICR 가능성 높음',
      whyCf: '현금흐름 악화·영업손실 지속 — 정성 SICR 지표',
      whyForb: '만기연장·원리금 유예 요청 — 정성 SICR 지표·조건변경 검토',
      whyLimit: '거래한도 감액·신규 여신 거절 — 정성 SICR 지표',
      whyPoci: '취득 시점에 이미 신용손상 — POCI(5.5.13)',
      whyDn12: '1~2등급 하락 — 단독으로 SICR을 충족하지 않을 수 있어 내부 임계치(PD 상승배수 등) 확인 필요',
      whyD29: '1~29일 연체 — 단독으로는 SICR 사유가 아니지만 연체 추이·전망을 함께 점검',
      extra1a: '보고기간마다 최초 인식 대비 PD·신용등급 변화를 재평가합니다(5.5.9).',
      extra1b: '30일 초과 연체가 되면 SICR 추정 — 반증 근거가 없으면 Stage 2로 전이합니다.',
      extra2a: '30일 추정을 반증하려면 연체가 행정적 착오 등 신용위험 증가와 무관하다는 합리적 근거를 문서화해야 합니다(B5.5.20).',
      extra2b: '상향(2→1) 전이 기준(최소 관찰기간·정상 상환 기간)을 기관 회계정책으로 확인합니다.',
      extra2c: 'Stage 2는 전체기간 ECL — 잔존만기·PD 커브가 길수록 부담이 커집니다.',
      extra3a: '상향(3→2) 전이는 기관 회계정책·정상화 기준(예: 12개월 연속 정상 상환)에 따릅니다.',
      extra3b: '이자수익은 순액 기준으로 줄어듭니다(5.4.1(b)).',
      extra3c: '개별적으로 유의적인 자산은 개별평가 대상 → ④ DCF Calculator에서 현재가치를 계산합니다.',
      extraPa: 'POCI는 Stage 1·2·3 분류 밖의 별도 측정 범주입니다.',
      extraPb: '최초 인식 시 손실충당금을 설정하지 않고, 신용조정 유효이자율로 이자수익을 인식합니다(5.4.1(a)).',
      extraPc: '신용이 개선되면 전체기간 ECL 변동을 손상이익으로 인식할 수 있습니다(5.5.14).',
      fssMap1: '참고: 감독규정상 정상(1개월 미만 연체)에 대응하는 경우가 많지만, 기준·목적이 다릅니다.',
      fssMap2: '참고: 감독규정 요주의(1개월 이상 3개월 미만)·고정(3개월 이상)과 겹칠 수 있으나 1:1 대응은 아닙니다.',
      fssMap3: '참고: 감독규정 고정·회수의문·추정손실 중 신용이 손상된 차주가 대체로 해당 — 다만 고정이 곧 Stage 3은 아닙니다.',
      fssMapP: '참고: 감독규정 등급과 무관한 회계상 별도 범주(POCI).',
      cite1: ['제1109호 5.5.5 (12개월 ECL)', '5.5.9~5.5.11 (SICR 평가)', '5.4.1 (이자수익: 총장부금액 기준)'],
      cite2: ['제1109호 5.5.3 (전체기간 ECL)', '5.5.11·B5.5.19 (30일 초과 연체 추정)', '5.4.1 (이자수익: 총장부금액 기준)'],
      cite3: ['제1109호 5.5.3 (전체기간 ECL)', '부록 A (신용손상의 정의)', 'B5.5.37 (90일 초과 연체 부도 추정)', '5.4.1(b) (이자수익: 상각후원가 기준)'],
      citeP: ['제1109호 5.5.13 (누적 변동분 손실충당금)', '5.5.14 (손상손익)', '5.4.1(a) (신용조정 유효이자율)'],
      /* ECL */
      eclSubBasic: '기본·시나리오 ECL', eclSubStress: '민감도·스트레스',
      eclTitle: '기대신용손실(ECL) 시뮬레이터', eclSub: 'Stage별 익스포저와 PD·LGD·EIR을 입력하면 12개월·전체기간·시나리오 확률가중 ECL을 계산합니다. (가상 수치 · 기기 내 계산)',
      inEad1: 'Stage 1 EAD', inEad2: 'Stage 2 EAD', inEad3: 'Stage 3 EAD',
      inPd: '12개월 PD', inLgd: 'LGD', inLgd3: 'Stage 3 LGD', inEir: '유효이자율(EIR)', inMat: '잔존만기', inLag: 'Stage 3 회수지연',
      unitYear: '년', unitPct: '%',
      scenTitle: '시나리오별 가중치·배수', scenHead: '시나리오', scenW: '확률가중치(%)', scenPd: 'PD 배수', scenLgd: 'LGD 배수',
      scenBase: 'Base(기준)', scenUp: 'Upside(낙관)', scenDown: 'Downside(악화)',
      kpi12: '12개월 ECL (Stage 1)', kpiLife: '전체기간 ECL (Stage 2+3)', kpiWeighted: '확률가중 ECL',
      kpiDisc: '할인효과 (가중 ECL 기준)', kpiCov: '충당금률 (ECL/EAD)', kpiS3: 'Stage 3 커버리지',
      footS1: 'Stage 1 EAD × PD × LGD × 할인(1년)', footLife: 'Stage 2 전체기간 + Stage 3',
      footWeighted: 'Base·Upside·Downside 확률가중 평균', footDisc: '할인 미적용 대비 감소액',
      footCov: '가중 ECL ÷ 총 EAD', footS3: 'Stage 3 ECL ÷ Stage 3 EAD',
      periodTitle: '기간별 한계부도확률·생존확률 (Stage 2 전체기간)',
      colPeriod: '기간', colSurv: '기초 생존확률', colMarg: '한계부도확률', colDf: '할인계수', colYearEcl: '연도별 ECL', colCum: '누적 ECL',
      yearN: '{n}년차',
      scenTableTitle: '시나리오별 ECL', colScen: '시나리오', colEcl: 'ECL', colVsBase: '기준(Base) 대비',
      weightedRow: '확률가중', baseRow: 'Base(기준)',
      transTitle: 'Stage 전이(1→2→3) 시 충당금 변동', tr12: 'Stage 1→2 전이율', tr23: 'Stage 2→3 전이율',
      trBefore: '전이 전', trAfter: '전이 후', trDelta: '증감', trNote: 'Stage 1 EAD의 {a}%를 Stage 2로, Stage 2 EAD의 {b}%를 Stage 3로 이동했다고 가정한 단순 시뮬레이션입니다(Base 시나리오).',
      cmpTitle: '개별평가 vs 집합평가',
      cmpHead: ['구분', '개별평가', '집합평가'], cmpRows: [
        ['대상', '개별적으로 유의적인 자산(신용손상·SICR 자산 중)', '유사한 신용위험 특성으로 묶은 포트폴리오'],
        ['방법', '미래 예상 회수현금흐름을 유효이자율로 할인(DCF)', '세그먼트별 PD·LGD·EAD × 한계부도확률 × 시나리오 확률가중'],
        ['산출', '장부금액 − 기대현금흐름의 현재가치', 'Σ EAD × 한계PD × LGD × 할인계수 (+ Overlay)'],
        ['연계', '④ DCF Calculator에서 계산', '이 화면의 ECL Simulator']
      ],
      cmpNow: '현재 입력 기준 — 개별평가 대상 가정(Stage 3): EAD {e3}억원 · ECL {c3}억원 / 집합평가 대상(Stage 1·2): ECL {c12}억원',
      notesTitle: '산식·가정', notes: '산식·가정',
      /* stress */
      sensTitle: 'PD × LGD 민감도 행렬 (Base 시나리오 ECL, 억원)',
      sensHead: 'PD \\ LGD', sensNote: '행 = PD 배수, 열 = LGD 변화(%p). 짙은 칸이 현재 입력(Base) 값입니다.',
      stressTitle: '스트레스 테스트', stressCol: ['시나리오', '가정', 'ECL', '기준 대비', '충당금률'],
      elastTitle: '민감도 요약 (1%p 변동 시)',
      elPd: 'PD +1%p', elLgd: 'LGD +1%p', elEir: 'EIR +1%p(할인효과)', elDelta: 'ECL 증감',
      /* Bridge */
      brTitle: 'ECL Bridge — 충당금 변동 분석', brSub: '가상 포트폴리오의 기초→기말 손실충당금 변동을 11개 요인으로 순차 분해합니다. 각 단계는 해당 요인 하나만 바꿔 산출합니다.',
      brPreset: '프리셋', brPBase: '기본', brPPf: 'PF 충격', brPRec: '회복',
      brOpen: '기초 파라미터', brFlow: '기간 중 변동', brClose: '기말 파라미터',
      brEad: '기초 EAD', brNew: '신규 여신 발생', brRepay: '기존 여신 상환', brEadVar: 'EAD 변동(기타)',
      brPd0: '기초 PD', brPd1: '기말 PD', brLgd0: '기초 LGD', brLgd1: '기말 LGD',
      brS20: '기초 Stage 2 비중', brS21: '기말 Stage 2 비중', brS30: '기초 Stage 3 비중', brS31: '기말 Stage 3 비중',
      brFli0: '기초 FLI 배수', brFli1: '기말 FLI 배수', brW0: '기초 Downside 가중', brW1: '기말 Downside 가중',
      brOv0: '기초 Overlay', brOv1: '기말 Overlay', brSale: '매각·상각', brEir0: '기초 EIR', brEir1: '기말 EIR',
      wfTitle: '충당금 변동 워터폴 (억원)', wfOpen: '기초', wfClose: '기말',
      brTableHead: ['순서', '요인', '증감(억원)', '누적 ECL', '구분'],
      brKindUp: '증가', brKindDown: '감소', brKindMix: '±',
      brOpenRow: '기초 손실충당금', brCloseRow: '기말 손실충당금',
      brOrderTitle: '11개 요인 분석 순서', brAssumeTitle: '산정 가정·중복 방지',
      brStepDesc: '각 단계는 직전 상태에서 해당 요인 하나만 바꿔 ECL 차이를 귀속합니다.',
      brCloseCheck: '기초 충당금 {o}억원 + 요인별 증감 합계 = 기말 충당금 {c}억원',
      /* DCF */
      dcfTitle: 'DCF Calculator — 개별평가 계산기', dcfSub: '미래 예상 회수현금흐름과 담보 회수 예상액을 유효이자율로 할인해 개별평가 손실충당금을 계산합니다. (가상 수치 · 기기 내 계산)',
      dBook: '장부금액', dEir: '유효이자율(EIR)', dCollAmt: '담보 회수 예상액', dCollT: '담보 회수 시점',
      dCfHead: '미래 예상 회수현금흐름', dCfT: '시점(년)', dCfA: '회수금액',
      dKPV: '회수현금흐름 PV', dKColl: '담보 회수 PV', dKSum: '회수가치 합계', dKEcl: '개별평가 손실충당금', dKRate: '손실률',
      dCfTableTitle: '현재가치 계산 내역', dColKind: '구분', dColT: '시점(년)', dColAmt: '회수금액', dColDf: '할인계수', dColPv: '현재가치',
      dKindCf: '회수현금흐름', dKindColl: '담보 회수',
      dDelayTitle: '회수 기간 지연 민감도', dColDelay: '지연(년)', dColEcl: '손실충당금', dColDelta: '기준 대비 증감', dColLoss: '손실률',
      dScenTitle: '복수 회수 시나리오 비교', dColScen: '시나리오', dColMul: '회수 배수', dColShift: '시점 이동(년)', dScenUp: '낙관', dScenBase: '기준', dScenDown: '보수',
      dNotes: '산식·가정',
      /* FLI */
      fliTitle: 'FLI Monitor — 미래전망정보', fliSub: '거시변수·시나리오 가정과 PD·LGD 탄성치로 시나리오별 ECL 영향을 분석합니다. (시나리오 수치는 가상 가정 · 시장현황 탭의 단순 시세와 별개)',
      fliVarTitle: '거시변수 시나리오 (가상 가정 · 실측 참고)', fliVarHead: ['변수', '단위', 'Base', 'Upside', 'Downside', '신용위험 방향', '비고'],
      fliDirUp: '상승 시 PD↑', fliDirDown: '상승 시 PD↓', fliDirMix: '업종별 혼재',
      fliEclTitle: '시나리오별 가상 ECL 영향',
      fliPd: '기본 PD(%)', fliLgd: 'LGD(%)', fliEad: 'EAD(억원)', fliMat: '잔존만기(년)', fliEir: 'EIR(%)',
      fliScenW: '확률가중치(%)', fliScenPd: 'PD 배수', fliScenLgd: 'LGD 배수',
      fliScenTable: '시나리오 ECL 결과', fliWeighted: '확률가중 ECL', fliWeightedDelta: '가중 − Base',
      fliElastTitle: '거시변수 충격 → PD 탄성치 → ECL 영향 (가상 탄성치)', fliElastHead: ['충격', 'PD 배수', 'ECL 변화(억원)', '비고'],
      fliNote: '⚠ 시나리오 수준·탄성치는 공개 기준서와 공시 사례를 참고한 가상 예시입니다. 실제 ECL 모형·거시전망과 연동되지 않습니다.',
      /* Overlay */
      ovSubGuide: 'Management Overlay 가이드', ovSubCheck: 'IFRS 결산·감사 체크리스트',
      ovTitle: 'Management Overlay 가이드', ovSubT: '모형이 충분히 반영하지 못한 위험요인을 합리적 근거로 보완하는 추가조정(Overlay)의 개념·사례·문서화·외부감사 대응.',
      ovCalcTitle: 'Overlay 규모 산정 (간이)', ovExp: '대상 익스포저(억원)', ovRate: '추가 조정률(%)', ovBaseEcl: '기존 총 ECL(억원)',
      ovAmt: '추가 충당금', ovShare: '기존 ECL 대비', ovTotal: 'Overlay 반영 후 ECL',
      ovCalcNote: '대상 익스포저 × 조정률로 계산한 단순 예시입니다. 실제 산정은 요인 지도·중복 방지 검토와 승인 절차를 따릅니다.',
      chkTitle: 'IFRS 결산·감사 체크리스트', chkSub: '월말·분기 결산, 모형 검증, FLI·Overlay, IFRS 7 공시, 외부감사 대응 항목입니다. 체크 상태는 이 기기(localStorage)에만 저장됩니다.',
      chkOverall: '전체 진행률', chkDone: '{d}/{t} 완료', chkGroupDone: '({d}/{t})', chkReset: '초기화', chkGroupAria: '체크리스트 구분',
      chkJaNote: 'チェック状態はこの端末（localStorage）にのみ保存されます。',
      qaTitle: '외부감사 예상 질의·대응', qaQ: '예상 질의', qaA: '대응·준비 증빙',
      /* Peer */
      peerTitle: 'IFRS Peer Monitor — 공시 비교', peerSub: 'KB금융·신한금융·하나금융·우리금융의 2025년 연결 사업보고서·20-F 공개 주석 기준입니다. 확인 가능한 공시 수치만 기재하고 미확인 항목은 빈값(—)입니다.',
      peerMetricAria: '비교 지표 선택',
      peerM2: 'Stage 2 비중', peerM3: 'Stage 3 비중', peerMCov: '총 적립률', peerMAllow: '손실충당금', peerMGross: '총장부금액',
      peerRankTitle: '지표별 비교 — {m}', peerRankNote: '빈값(—)은 해당 공시에서 확인하지 못한 값입니다. 공시 범위가 달라 단순 순위 비교는 주의하세요.',
      peerGrossTitle: 'Stage별 총장부금액 (조원)', peerAllowTitle: 'Stage별 손실충당금 (조원)',
      peerRatioTitle: 'Stage 비중·적립률·대손비용', peerScenTitle: 'FLI 시나리오·Overlay 공시 비교',
      pColCo: '회사', pColScope: '기준일·공시 범위', pColS1: 'Stage 1', pColS2: 'Stage 2', pColS3: 'Stage 3', pColPoci: 'POCI', pColTot: '합계',
      pColR2: 'Stage 2 비중', pColR3: 'Stage 3 비중', pColC1: '적립률 S1', pColC2: '적립률 S2', pColC3: '적립률 S3', pColCT: '적립률 전체', pColCC: '대손비용(조원)', pColCcr: 'CCR',
      pColScen: '시나리오·FLI', pColOv: 'Overlay', pColSrc: '출처',
      pNotesTitle: '공시 범위·기준 차이 유의사항', pNone: '—',
      more: '자세히'
    },
    ja: {
      unit: '億ウォン', jo: '兆ウォン',
      loadFail: 'IFRS Risk Desk のデータを読み込めませんでした。しばらくしてから再度お試しください。',
      retry: '再読み込み',
      loading: 'IFRS Risk Desk を読み込み中…',
      segAria: 'IFRS Risk Desk モジュール', segPrevAria: '前のモジュールへスクロール', segNextAria: '次のモジュールへスクロール',
      segStage: '① Stage Navigator', segEcl: '② ECL Simulator', segBridge: '③ ECL Bridge',
      segDcf: '④ DCF Calculator', segFli: '⑤ FLI Monitor', segOverlay: '⑥ Overlay・監査決算', segPeer: '⑦ IFRS Peer',
      metaLine: 'K-IFRS 第1109号・第1107号 · 基準日 2026-12-22 · 公開基準書・公開開示ベース（Zero-Data）',
      foot: '🔒 Zero-Data — すべての計算・シミュレーション・チェックリストはこの端末（ブラウザ）内でのみ処理され、サーバーへ送信・保存されません。公開情報と仮想データのみを使用し、実際の会計処理・引当金算定結果を確定しません。機関内部の政策・外部監査の判断が優先します。',
      stageSubNav: '選択式 Stage 判定機', stageSubGuide: '規程・基準 比較ガイド',
      stageTag: 'Stage Navigator',
      stageNavTitle: '選択式 Stage 判定機', stageNavSub: '延滞日数・信用格付の変化・定性的指標を選ぶと、Stage と根拠段落をあわせて表示します。（仮想入力・参考用）',
      gOverdue: '延滞日数', ovNone: '延滞なし', ov29: '1〜29日', ov89: '30〜89日', ov90: '90日以上',
      gRating: '信用格付の変化（当初認識比）', rtNone: '変化なし', rtDn12: '1〜2段階下落', rtDn3: '3段階以上下落', rtJunk: '投資適格 → 投機適格',
      gQual: '定性的SICR指標（複数選択可）', quCf: 'キャッシュフロー悪化・営業損失の継続', quForb: '期間延長・元利金猶予の要請', quLimit: '取引限度の減額・新規与信の拒否',
      gImpair: '信用減損の兆候（複数選択可）', imLegal: '法定管理・再生申立て', imStop: '廃業・デフォルト・支払不能', imMod: '債務調整の合意（元金減免）', imColl: '担保処分後も回収不足',
      gPoci: 'POCI の該当', pociNo: '該当なし（通常取得）', pociYes: 'POCI（取得時に信用減損）', pociNote: 'POCI は Stage 1・2・3 分類の外にある別個の測定区分です。',
      resKicker: '判定結果（参考）', stName1: 'Stage 1', stName2: 'Stage 2', stName3: 'Stage 3', stNameP: 'POCI',
      stBasis1: '12か月 ECL', stBasis2: '全期間 ECL', stBasis3: '全期間 ECL', stBasisP: '累積変動分 ECL',
      resMeasure: '測定・利息収益', resReasons: '判定根拠', resCite: '根拠段落', resExtra: '追加検討ポイント',
      headline1: '当初認識後、信用リスクの著しい増加がないため12か月期待信用損失で測定します。',
      headline2: '信用リスクが著しく増加（SICR）したため全期間期待信用損失で測定します。',
      headline3: '信用減損資産（Stage 3）として全期間期待信用損失を測定します。利息収益は純額基準です。',
      headlineP: '取得時に信用減損のPOCI資産 — 全期間ECLの当初認識後の累積変動分のみを貸倒引当金として認識します。',
      measure1: '12か月期待信用損失 · 利息収益 = 実効金利 × 総帳簿価額（gross）',
      measure2: '全期間期待信用損失 · 利息収益 = 実効金利 × 総帳簿価額（gross）',
      measure3: '全期間期待信用損失（個別評価等） · 利息収益 = 実効金利 × 償却原価（純額）',
      measureP: '全期間ECLの当初認識後の累積変動分 · 利息収益 = 信用調整実効金利 × 償却原価',
      whyNone: '現在 SICR・信用減損の指標が選択されていません — Stage 1 と判定します（報告日ごとに再評価）。',
      whyD90: '90日以上の延滞 — デフォルト・信用減損の反証可能な推定（付録A、B5.5.37）',
      whyLegal: '法定管理・再生申立て — 信用減損の兆候（付録A）',
      whyStop: '廃業・デフォルト・支払不能 — 信用減損の兆候',
      whyMod: '元金減免などの債務調整の合意 — 不可避な条件緩和（付録A）',
      whyColl: '担保処分後も回収不足 — 推定キャッシュフローの悪化',
      whyD89: '30日超の延滞 — SICRの反証可能な推定（5.5.11、B5.5.19）',
      whyDn3: '信用格付3段階以上の下落 — 定量的SICR指標',
      whyJunk: '投資適格→投機適格への下落 — 低信用リスクみなし（5.5.10）の除外、SICRの可能性大',
      whyCf: 'キャッシュフロー悪化・営業損失の継続 — 定性的SICR指標',
      whyForb: '期間延長・元利金猶予の要請 — 定性的SICR指標・条件変更の検討',
      whyLimit: '取引限度の減額・新規与信の拒否 — 定性的SICR指標',
      whyPoci: '取得時点で既に信用減損 — POCI（5.5.13）',
      whyDn12: '1〜2段階下落 — 単独ではSICRを満たさない場合あり。内部しきい値（PD上昇倍率等）の確認が必要',
      whyD29: '1〜29日の延滞 — 単独ではSICR事由ではないが延滞推移・見通しをあわせて点検',
      extra1a: '報告日ごとに当初認識比のPD・信用格付の変化を再評価します（5.5.9）。',
      extra1b: '30日超の延滞となった場合はSICRの推定 — 反証根拠がなければStage 2へ遷移します。',
      extra2a: '30日の推定を反証するには、延滞が事務的過誤など信用リスク増加と無関係である合理的根拠を文書化する必要があります（B5.5.20）。',
      extra2b: '上方（2→1）遷移の基準（最低観察期間・正常返済期間）を機関の会計政策で確認します。',
      extra2c: 'Stage 2は全期間ECL — 残存期間・PDカーブが長いほど負担が大きくなります。',
      extra3a: '上方（3→2）遷移は機関の会計政策・正常化基準（例：12か月連続正常返済）によります。',
      extra3b: '利息収益は純額基準で減少します（5.4.1(b)）。',
      extra3c: '個別的に重要な資産は個別評価対象 → ④ DCF Calculator で現在価値を計算します。',
      extraPa: 'POCI は Stage 1・2・3 分類の外にある別個の測定区分です。',
      extraPb: '当初認識時に貸倒引当金を設定せず、信用調整実効金利で利息収益を認識します（5.4.1(a)）。',
      extraPc: '信用が改善すれば全期間ECLの変動を減損利得として認識できます（5.5.14）。',
      fssMap1: '参考：監督規程上の正常（1か月未満の延滞）に相当する場合が多いが、基準・目的は異なります。',
      fssMap2: '参考：監督規程の要注意（1か月以上3か月未満）・固定（3か月以上）と重なる場合があるが、1対1の対応ではありません。',
      fssMap3: '参考：監督規程の固定・回収疑義・推定損失のうち信用減損した債務者が概ね該当 — ただし固定＝Stage 3ではありません。',
      fssMapP: '参考：監督規程の等級とは無関係な会計上の別個の区分（POCI）。',
      cite1: ['第1109号 5.5.5（12か月ECL）', '5.5.9〜5.5.11（SICR評価）', '5.4.1（利息収益：総帳簿価額基準）'],
      cite2: ['第1109号 5.5.3（全期間ECL）', '5.5.11・B5.5.19（30日超延滞の推定）', '5.4.1（利息収益：総帳簿価額基準）'],
      cite3: ['第1109号 5.5.3（全期間ECL）', '付録A（信用減損の定義）', 'B5.5.37（90日超延滞のデフォルト推定）', '5.4.1(b)（利息収益：償却原価基準）'],
      citeP: ['第1109号 5.5.13（累積変動分の貸倒引当金）', '5.5.14（減損損益）', '5.4.1(a)（信用調整実効金利）'],
      eclSubBasic: '基本・シナリオ ECL', eclSubStress: '感度・ストレス',
      eclTitle: '期待信用損失（ECL）シミュレーター', eclSub: 'Stage別エクスポージャーとPD・LGD・EIRを入力すると、12か月・全期間・シナリオ確率加重ECLを計算します。（仮想数値・端末内計算）',
      inEad1: 'Stage 1 EAD', inEad2: 'Stage 2 EAD', inEad3: 'Stage 3 EAD',
      inPd: '12か月 PD', inLgd: 'LGD', inLgd3: 'Stage 3 LGD', inEir: '実効金利(EIR)', inMat: '残存期間', inLag: 'Stage 3 回収遅延',
      unitYear: '年', unitPct: '%',
      scenTitle: 'シナリオ別 加重値・倍率', scenHead: 'シナリオ', scenW: '確率加重値(%)', scenPd: 'PD 倍率', scenLgd: 'LGD 倍率',
      scenBase: 'Base（基準）', scenUp: 'Upside（楽観）', scenDown: 'Downside（悪化）',
      kpi12: '12か月 ECL (Stage 1)', kpiLife: '全期間 ECL (Stage 2+3)', kpiWeighted: '確率加重 ECL',
      kpiDisc: '割引効果（加重ECL基準）', kpiCov: '引当率（ECL/EAD）', kpiS3: 'Stage 3 カバレッジ',
      footS1: 'Stage 1 EAD × PD × LGD × 割引(1年)', footLife: 'Stage 2 全期間 + Stage 3',
      footWeighted: 'Base・Upside・Downside 確率加重平均', footDisc: '割引なしとの差額（減少額）',
      footCov: '加重ECL ÷ 総EAD', footS3: 'Stage 3 ECL ÷ Stage 3 EAD',
      periodTitle: '期間別 限界デフォルト率・生存確率（Stage 2 全期間）',
      colPeriod: '期間', colSurv: '期首生存確率', colMarg: '限界デフォルト率', colDf: '割引係数', colYearEcl: '年度別 ECL', colCum: '累積 ECL',
      yearN: '{n}年目',
      scenTableTitle: 'シナリオ別 ECL', colScen: 'シナリオ', colEcl: 'ECL', colVsBase: 'Base比',
      weightedRow: '確率加重', baseRow: 'Base（基準）',
      transTitle: 'Stage 遷移（1→2→3）時の引当金変動', tr12: 'Stage 1→2 遷移率', tr23: 'Stage 2→3 遷移率',
      trBefore: '遷移前', trAfter: '遷移後', trDelta: '増減', trNote: 'Stage 1 EADの{a}%をStage 2へ、Stage 2 EADの{b}%をStage 3へ移動したと仮定した単純シミュレーションです（Baseシナリオ）。',
      cmpTitle: '個別評価 vs 集合評価',
      cmpHead: ['区分', '個別評価', '集合評価'], cmpRows: [
        ['対象', '個別的に重要な資産（信用減損・SICR資産のうち）', '同質の信用リスク特性でまとめたポートフォリオ'],
        ['方法', '将来の回収キャッシュフローを実効金利で割引（DCF）', 'セグメント別 PD・LGD・EAD × 限界デフォルト率 × シナリオ確率加重'],
        ['算出', '帳簿価額 − 期待キャッシュフローの現在価値', 'Σ EAD × 限界PD × LGD × 割引係数（＋ Overlay）'],
        ['連携', '④ DCF Calculator で計算', 'この画面の ECL Simulator']
      ],
      cmpNow: '現在の入力基準 — 個別評価対象と仮定（Stage 3）：EAD {e3}億ウォン・ECL {c3}億ウォン / 集合評価対象（Stage 1・2）：ECL {c12}億ウォン',
      notesTitle: '算式・仮定', notes: '算式・仮定',
      sensTitle: 'PD × LGD 感度マトリクス（Baseシナリオ ECL、億ウォン）',
      sensHead: 'PD \\ LGD', sensNote: '行 = PD倍率、列 = LGDの変化（%p）。濃いセルが現在の入力（Base）値です。',
      stressTitle: 'ストレステスト', stressCol: ['シナリオ', '仮定', 'ECL', 'Base比', '引当率'],
      elastTitle: '感度サマリー（1%p変動時）',
      elPd: 'PD +1%p', elLgd: 'LGD +1%p', elEir: 'EIR +1%p（割引効果）', elDelta: 'ECL増減',
      brTitle: 'ECL Bridge — 引当金変動分析', brSub: '仮想ポートフォリオの期首→期末の貸倒引当金変動を11要因に順次分解します。各段階は当該要因のみを変えて算出します。',
      brPreset: 'プリセット', brPBase: '基本', brPPf: 'PF ショック', brPRec: '回復',
      brOpen: '期首パラメータ', brFlow: '期中変動', brClose: '期末パラメータ',
      brEad: '期首 EAD', brNew: '新規与信の発生', brRepay: '既存与信の返済', brEadVar: 'EAD変動（その他）',
      brPd0: '期首 PD', brPd1: '期末 PD', brLgd0: '期首 LGD', brLgd1: '期末 LGD',
      brS20: '期首 Stage 2 比重', brS21: '期末 Stage 2 比重', brS30: '期首 Stage 3 比重', brS31: '期末 Stage 3 比重',
      brFli0: '期首 FLI 倍率', brFli1: '期末 FLI 倍率', brW0: '期首 Downside 加重', brW1: '期末 Downside 加重',
      brOv0: '期首 Overlay', brOv1: '期末 Overlay', brSale: '売却・償却', brEir0: '期首 EIR', brEir1: '期末 EIR',
      wfTitle: '引当金変動ウォーターフォール（億ウォン）', wfOpen: '期首', wfClose: '期末',
      brTableHead: ['順序', '要因', '増減（億ウォン）', '累積 ECL', '区分'],
      brKindUp: '増加', brKindDown: '減少', brKindMix: '±',
      brOpenRow: '期首 貸倒引当金', brCloseRow: '期末 貸倒引当金',
      brOrderTitle: '11要因の分析順序', brAssumeTitle: '算定仮定・重複防止',
      brStepDesc: '各段階は直前の状態から当該要因のみを変え、ECLの差額を帰属させます。',
      brCloseCheck: '期首引当金 {o}億ウォン + 要因別増減合計 = 期末引当金 {c}億ウォン',
      dcfTitle: 'DCF Calculator — 個別評価計算機', dcfSub: '将来の回収キャッシュフローと担保回収見込額を実効金利で割引し、個別評価の貸倒引当金を計算します。（仮想数値・端末内計算）',
      dBook: '帳簿価額', dEir: '実効金利(EIR)', dCollAmt: '担保回収見込額', dCollT: '担保回収時点',
      dCfHead: '将来の回収キャッシュフロー', dCfT: '時点（年）', dCfA: '回収金額',
      dKPV: '回収CF PV', dKColl: '担保回収 PV', dKSum: '回収価値合計', dKEcl: '個別評価 貸倒引当金', dKRate: '損失率',
      dCfTableTitle: '現在価値の計算内訳', dColKind: '区分', dColT: '時点（年）', dColAmt: '回収金額', dColDf: '割引係数', dColPv: '現在価値',
      dKindCf: '回収キャッシュフロー', dKindColl: '担保回収',
      dDelayTitle: '回収期間の遅延感度', dColDelay: '遅延（年）', dColEcl: '貸倒引当金', dColDelta: '基準比 増減', dColLoss: '損失率',
      dScenTitle: '複数回収シナリオの比較', dColScen: 'シナリオ', dColMul: '回収倍率', dColShift: '時点移動（年）', dScenUp: '楽観', dScenBase: '基準', dScenDown: '保守',
      dNotes: '算式・仮定',
      fliTitle: 'FLI Monitor — 将来予測情報', fliSub: 'マクロ変数・シナリオ仮定とPD・LGDの弾力性でシナリオ別ECLへの影響を分析します。（シナリオ数値は仮想仮定・市場状況タブの単純相場とは別）',
      fliVarTitle: 'マクロ変数シナリオ（仮想仮定・実測参考）', fliVarHead: ['変数', '単位', 'Base', 'Upside', 'Downside', '信用リスク方向', '備考'],
      fliDirUp: '上昇時 PD↑', fliDirDown: '上昇時 PD↓', fliDirMix: '業種別混在',
      fliEclTitle: 'シナリオ別 仮想ECL影響',
      fliPd: '基本 PD(%)', fliLgd: 'LGD(%)', fliEad: 'EAD(億ウォン)', fliMat: '残存期間(年)', fliEir: 'EIR(%)',
      fliScenW: '確率加重値(%)', fliScenPd: 'PD 倍率', fliScenLgd: 'LGD 倍率',
      fliScenTable: 'シナリオ ECL 結果', fliWeighted: '確率加重 ECL', fliWeightedDelta: '加重 − Base',
      fliElastTitle: 'マクロ変数ショック → PD弾力性 → ECL影響（仮想弾力性）', fliElastHead: ['ショック', 'PD 倍率', 'ECL変化（億ウォン）', '備考'],
      fliNote: '⚠ シナリオ水準・弾力性は公開基準書と開示事例を参考にした仮想例です。実際のECLモデル・マクロ見通しとは連動しません。',
      ovSubGuide: 'Management Overlay ガイド', ovSubCheck: 'IFRS 決算・監査チェックリスト',
      ovTitle: 'Management Overlay ガイド', ovSubT: 'モデルが十分に反映できていないリスク要因を合理的な根拠で補完する追加調整（Overlay）の概念・事例・文書化・外部監査対応。',
      ovCalcTitle: 'Overlay 規模算定（簡易）', ovExp: '対象エクスポージャー(億ウォン)', ovRate: '追加調整率(%)', ovBaseEcl: '既存 総ECL(億ウォン)',
      ovAmt: '追加引当金', ovShare: '既存ECL比', ovTotal: 'Overlay反映後 ECL',
      ovCalcNote: '対象エクスポージャー × 調整率で計算した単純例です。実際の算定は要因マップ・重複防止検討と承認手続によります。',
      chkTitle: 'IFRS 決算・監査チェックリスト', chkSub: '月末・四半期決算、モデル検証、FLI・Overlay、IFRS 第7号開示、外部監査対応の項目です。チェック状態はこの端末（localStorage）にのみ保存されます。',
      chkOverall: '全体進行率', chkDone: '{d}/{t} 完了', chkGroupDone: '({d}/{t})', chkReset: '初期化', chkGroupAria: 'チェックリスト区分',
      chkJaNote: 'チェック状態はこの端末（localStorage）にのみ保存されます。',
      qaTitle: '外部監査想定質問・対応', qaQ: '想定質問', qaA: '対応・準備証憑',
      peerTitle: 'IFRS Peer Monitor — 開示比較', peerSub: 'KB金融・新韓金融・ハナ金融・ウリ金融の2025年連結事業報告書・20-F公開注記基準です。確認可能な開示数値のみ記載し、未確認項目は空欄（—）です。',
      peerMetricAria: '比較指標の選択',
      peerM2: 'Stage 2 比重', peerM3: 'Stage 3 比重', peerMCov: '総引当率', peerMAllow: '貸倒引当金', peerMGross: '総帳簿価額',
      peerRankTitle: '指標別比較 — {m}', peerRankNote: '空欄（—）は当該開示で確認できなかった値です。開示範囲が異なるため単純な順位比較は要注意です。',
      peerGrossTitle: 'Stage別 総帳簿価額（兆ウォン）', peerAllowTitle: 'Stage別 貸倒引当金（兆ウォン）',
      peerRatioTitle: 'Stage比重・引当率・貸倒費用', peerScenTitle: 'FLIシナリオ・Overlay 開示比較',
      pColCo: '会社', pColScope: '基準日・開示範囲', pColS1: 'Stage 1', pColS2: 'Stage 2', pColS3: 'Stage 3', pColPoci: 'POCI', pColTot: '合計',
      pColR2: 'Stage 2 比重', pColR3: 'Stage 3 比重', pColC1: '引当率 S1', pColC2: '引当率 S2', pColC3: '引当率 S3', pColCT: '引当率 全体', pColCC: '貸倒費用(兆ウォン)', pColCcr: 'CCR',
      pColScen: 'シナリオ・FLI', pColOv: 'Overlay', pColSrc: '出典',
      pNotesTitle: '開示範囲・基準差の留意事項', pNone: '—',
      more: '詳細'
    }
  };

  function T() { return S[state.lang === 'ja' ? 'ja' : 'ko']; }
  function isJa() {
    try {
      if (window.SB_I18N && typeof window.SB_I18N.current === 'function') return window.SB_I18N.current() === 'ja';
      return localStorage.getItem('sb-lang') === 'ja';
    } catch (e) { return false; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function tp(s, vars) { return String(s).replace(/\{(\w+)\}/g, function (_, k) { return vars && vars[k] !== undefined ? vars[k] : ''; }); }
  function nval(v) { if (typeof v === 'number') return isFinite(v) ? v : 0; var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function round(v, d) { var p = Math.pow(10, d == null ? 2 : d); return Math.round((v + (v >= 0 ? 1 : -1) * 1e-12) * p) / p; }
  function fmt(v, d) {
    if (!isFinite(v)) return '–';
    var dd = d == null ? 1 : d;
    try { return v.toLocaleString('ko-KR', { minimumFractionDigits: dd, maximumFractionDigits: dd }); }
    catch (e) { return v.toFixed(dd); }
  }
  function fmtAmt(v) { var r = round(v || 0, 1); return Math.abs(r - Math.round(r)) < 0.05 ? fmt(r, 0) : fmt(r, 1); }
  function amtUnit(v) { return fmtAmt(v) + T().unit; }
  function pct(v, d) { return fmt(v, d == null ? 1 : d) + '%'; }
  function signed(v, d, unit) {
    var r = round(v, d == null ? 1 : d);
    if (r > 0) return '+' + fmt(r, d == null ? 1 : d) + (unit || '');
    if (r < 0) return '−' + fmt(Math.abs(r), d == null ? 1 : d) + (unit || '');
    return '0' + (unit || '');
  }
  function cardOf(o, key) {
    if (!o) return '';
    if (state.lang === 'ja') { var j = o[key + '_ja']; if (j !== undefined && j !== null && j !== '') return j; }
    return o[key] === undefined || o[key] === null ? '' : o[key];
  }

  /* =========================================================
     3. CSS
     ========================================================= */
  var CSS = `
  .rd-ifrs-host[hidden]{display:none !important}
  .if-meta{margin:0 0 10px; font-size:12.5px; font-weight:700; color:var(--ink-3); line-height:1.55; word-break:keep-all}
  .if-loading{padding:22px 4px; text-align:center; color:var(--ink-3); font-weight:700; font-size:14px}
  .if-group{margin-bottom:12px}
  .if-group .rd-opt-label{margin-bottom:6px}
  .if-in-grid{display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:12px}
  .if-in-grid3{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; margin-bottom:12px}
  .if-in-grid2{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; margin-bottom:12px}
  .if-subhead{font-size:13px; font-weight:800; color:var(--ink-3); margin:14px 0 8px; letter-spacing:.005em}
  .if-scen-row{display:grid; grid-template-columns:98px repeat(3,minmax(0,1fr)); gap:8px; align-items:end; margin-bottom:8px}
  .if-scen-name{font-size:13px; font-weight:800; color:var(--ink); padding-bottom:11px; line-height:1.3}
  .if-scen-row .rd-flabel{font-size:11.5px}
  .if-chip-row{display:flex; flex-wrap:wrap; gap:6px; align-items:center}
  .if-mini-note{font-size:12px; color:var(--ink-3); font-weight:600; line-height:1.55; margin:6px 0 0; word-break:keep-all}
  .if-stage-dot{display:inline-block; width:12px; height:12px; border-radius:50%; flex:0 0 auto}
  .if-wf-wrap{overflow-x:auto; -webkit-overflow-scrolling:touch; margin:6px 0 10px; border:1px solid var(--line-2); border-radius:12px; background:#fff}
  .if-wf{display:block; width:100%; min-width:660px; height:auto}
  .if-tbl-num{text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap}
  .if-tbl-wrap{overflow-x:auto; -webkit-overflow-scrolling:touch; margin:8px 0 4px; border:1px solid var(--line-2); border-radius:12px}
  .if-tbl-wrap table{border-collapse:collapse; width:100%; min-width:560px}
  .if-tbl-wrap th{background:#f1f5f9; font-size:12px; font-weight:800; color:var(--ink-2); text-align:left; padding:8px 10px; border-bottom:1.5px solid var(--line); white-space:nowrap}
  .if-tbl-wrap td{font-size:12.5px; font-weight:600; color:var(--ink-2); padding:8px 10px; border-bottom:1px solid var(--line-2); vertical-align:top; line-height:1.5; word-break:keep-all}
  .if-tbl-wrap tr:last-child td{border-bottom:0}
  .if-tbl-wrap td:first-child{font-weight:800; color:var(--ink); white-space:nowrap}
  .if-tbl-wrap td.num, .if-tbl-wrap th.num{text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap}
  .if-tbl-wrap tr.if-hl td{background:#f0f7ff}
  .if-tbl-wrap tr.if-total td{background:#f8fafc; font-weight:800; color:var(--ink)}
  .if-sens td{text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap}
  .if-sens td.if-cur{background:#17376e; color:#fff; font-weight:800}
  .if-sens th{text-align:right}
  .if-sens th:first-child{text-align:left}
  .if-two{display:grid; grid-template-columns:1fr 1fr; gap:12px}
  .if-kpi-grid{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; margin:0 0 16px}
  .if-kpi-note{font-size:11.5px; font-weight:600; color:var(--ink-3); line-height:1.45}
  .if-pill{display:inline-flex; align-items:center; gap:5px; font-size:12px; font-weight:800; padding:3px 9px; border-radius:999px; background:#eef4ff; color:var(--navy); border:1px solid #d5e2ff}
  .if-pill.up{background:#fef2f2; color:#b42318; border-color:#fecaca}
  .if-pill.down{background:#ecfdf5; color:#0b6e7c; border-color:#a7f3d0}
  .if-rank-note{font-size:12px; color:var(--ink-3); font-weight:600; margin:8px 0 0; line-height:1.55}
  .if-src-list{list-style:none; padding:0; margin:6px 0 0; display:flex; flex-direction:column; gap:5px}
  .if-src-list li{font-size:12px; font-weight:600; color:var(--ink-2); line-height:1.55; word-break:break-all}
  .if-src-list a{color:var(--navy-2); text-decoration:underline; text-underline-offset:2px}
  .if-src-list a:hover{color:var(--navy)}
  .if-qa{margin:0}
  .if-qa dt{font-size:13.5px; font-weight:800; color:var(--ink); line-height:1.55; margin-top:11px}
  .if-qa dd{margin:4px 0 0; font-size:13px; font-weight:600; color:var(--ink-2); line-height:1.65; word-break:keep-all}
  .if-foot{font-size:12.5px; color:var(--ink-3); font-weight:600; line-height:1.65; background:#f8fafc; border:1px solid var(--line-2); border-radius:12px; padding:10px 13px; margin:4px 0 8px; word-break:keep-all}
  .if-kv{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin:8px 0 2px}
  .if-kv div{background:#f5f8fc; border:1px solid var(--line); border-radius:11px; padding:9px 11px; min-width:0}
  .if-kv span{display:block; font-size:11.5px; font-weight:700; color:var(--ink-3)}
  .if-kv b{display:block; font-size:16px; font-weight:800; color:var(--ink); font-variant-numeric:tabular-nums; margin-top:1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .if-peer-name small{display:block}
  .rd-ifrs-host .rd-subseg button{white-space:normal; line-height:1.3; word-break:keep-all; text-align:center}
  @media (max-width:640px){
    .rd-ifrs-host .rd-subseg button{font-size:12.5px; padding:9px 6px}
  }
  @media (max-width:760px){
    .if-in-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
    .if-in-grid3{grid-template-columns:repeat(2,minmax(0,1fr))}
    .if-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
    .if-two{grid-template-columns:1fr}
    .if-kv{grid-template-columns:repeat(2,minmax(0,1fr))}
    .if-scen-row{grid-template-columns:84px repeat(3,minmax(0,1fr)); gap:6px}
    .if-scen-row .rd-inwrap input{height:42px; font-size:14px; padding:0 28px 0 8px}
    .if-scen-row .rd-unit{right:8px; font-size:11px}
    .if-scen-name{font-size:12px}
  }
  @media (max-width:480px){
    .if-in-grid, .if-in-grid3, .if-in-grid2{grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px}
    .if-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px}
  }
  `;

  function injectCSS() {
    if (document.getElementById('risk-ifrs-css')) return;
    var st = document.createElement('style');
    st.id = 'risk-ifrs-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* =========================================================
     4. 계산 엔진
     ========================================================= */
  function disc(eirPct, t, noDisc) { return noDisc ? 1 : 1 / Math.pow(1 + eirPct / 100, Math.max(0, t)); }

  function ecl12(ead, pdPct, lgdPct, eirPct, mat, noDisc) {
    var pd = clamp(pdPct, 0, 100) / 100, lgd = clamp(lgdPct, 0, 100) / 100;
    var m = Math.min(1, Math.max(0.25, mat));
    var p = 1 - Math.pow(1 - pd, m);
    return ead * p * lgd * disc(eirPct, m, noDisc);
  }

  /* 전체기간 ECL: 연 단위 기간별 생존확률·한계부도확률 (마지막 연도는 일할) */
  function eclLifetimeFull(ead, pdPct, lgdPct, eirPct, mat, noDisc) {
    var pd = clamp(pdPct, 0, 100) / 100, lgd = clamp(lgdPct, 0, 100) / 100;
    var m = Math.max(0.25, mat);
    var full = Math.floor(m), frac = m - full;
    var n = full + (frac > 1e-9 ? 1 : 0);
    var surv = 1, total = 0, rows = [];
    for (var i = 1; i <= n; i++) {
      var len = i <= full ? 1 : frac;
      var p = 1 - Math.pow(1 - pd, len);
      var marg = surv * p;
      var tEnd = Math.min(i, m);
      var df = disc(eirPct, tEnd, noDisc);
      var e = ead * marg * lgd * df;
      total += e;
      rows.push({ i: i, len: len, survStart: surv, marg: marg, df: df, ecl: e, cum: total });
      surv *= (1 - p);
    }
    return { total: total, rows: rows };
  }

  function eclS3(ead, lgdPct, eirPct, lag, noDisc) {
    return ead * clamp(lgdPct, 0, 100) / 100 * disc(eirPct, Math.max(0.1, lag), noDisc);
  }

  function portfolioECL(p, mul, noDisc) {
    var mp = mul && mul.pd != null ? mul.pd : 1, ml = mul && mul.lgd != null ? mul.lgd : 1;
    var pd = clamp(p.pd * mp, 0, 100), lgd = clamp(p.lgd * ml, 0, 100), lgd3 = clamp(p.lgd3 * ml, 0, 100);
    var e1 = ecl12(p.s1, pd, lgd, p.eir, p.mat, noDisc);
    var life = eclLifetimeFull(p.s2, pd, lgd, p.eir, p.mat, noDisc);
    var e3 = eclS3(p.s3, lgd3, p.eir, p.lag, noDisc);
    return { s1: e1, s2: life.total, s3: e3, total: e1 + life.total + e3, life: life, pd: pd, lgd: lgd, lgd3: lgd3 };
  }

  function getEclInputs() {
    var s = state.ecl;
    return {
      s1: Math.max(0, nval(s.s1)), s2: Math.max(0, nval(s.s2)), s3: Math.max(0, nval(s.s3)),
      pd: clamp(nval(s.pd), 0, 100), lgd: clamp(nval(s.lgd), 0, 100), lgd3: clamp(nval(s.lgd3), 0, 100),
      eir: clamp(nval(s.eir), 0, 100), mat: clamp(nval(s.mat), 0.25, 30), lag: clamp(nval(s.lag), 0.1, 20),
      tr12: clamp(nval(s.tr12), 0, 100), tr23: clamp(nval(s.tr23), 0, 100),
      scen: state.ecl.scen
    };
  }

  /* --- Bridge ECL 함수 --- */
  function bridgeECL(c) {
    var share2 = clamp(c.s2, 0, 60) / 100, share3 = clamp(c.s3, 0, 60) / 100;
    var share1 = Math.max(0, 1 - share2 - share3);
    var ead1 = c.ead * share1, ead2 = c.ead * share2, ead3 = c.ead * share3;
    var effPd = clamp(c.pd * c.fli * (1 + 0.8 * c.w / 100), 0, 100);
    var lgd = clamp(c.lgd, 0, 100);
    return ecl12(ead1, effPd, lgd, c.eir, c.mat) + eclLifetimeFull(ead2, effPd, lgd, c.eir, c.mat).total + eclS3(ead3, clamp(lgd + 15, 0, 100), c.eir, 1.5) + nval(c.ov);
  }

  function computeBridge() {
    var b = state.br;
    var cur = { ead: nval(b.oEad), s2: nval(b.oS2), s3: nval(b.oS3), pd: nval(b.oPd), lgd: nval(b.oLgd), fli: nval(b.oFli), w: nval(b.oW), ov: nval(b.oOv), eir: nval(b.oEir), mat: 3 };
    var open = bridgeECL(cur);
    var steps = [];
    function step(key, mutate) {
      var before = bridgeECL(cur);
      mutate(cur);
      var after = bridgeECL(cur);
      steps.push({ key: key, delta: after - before, end: after });
    }
    step('orig', function (c) { c.ead = Math.max(0, c.ead + nval(b.newOrig)); });
    step('repay', function (c) { c.ead = Math.max(0, c.ead - nval(b.repay)); });
    step('mig', function (c) { c.s2 = clamp(nval(b.cS2), 0, 60); c.s3 = clamp(nval(b.cS3), 0, 60); });
    step('pd', function (c) { c.pd = nval(b.cPd); });
    step('lgd', function (c) { c.lgd = nval(b.cLgd); });
    step('ead', function (c) { c.ead = Math.max(0, c.ead + nval(b.eadVar)); });
    step('fli', function (c) { c.fli = nval(b.cFli); });
    step('scen', function (c) { c.w = nval(b.cW); });
    step('overlay', function (c) { c.ov = nval(b.cOv); });
    step('sale', function (c) {
      var rem = Math.max(0, nval(b.sale));
      var ead3 = c.ead * c.s3 / 100, ead2 = c.ead * c.s2 / 100;
      var take3 = Math.min(rem, ead3); rem -= take3;
      var take2 = Math.min(rem, ead2); rem -= take2;
      c.ead = Math.max(0, c.ead - take3 - take2);
      if (c.ead > 1e-9) {
        c.s3 = Math.max(0, (ead3 - take3) / c.ead * 100);
        c.s2 = Math.max(0, (ead2 - take2) / c.ead * 100);
      } else { c.s2 = 0; c.s3 = 0; }
    });
    step('other', function (c) { c.eir = nval(b.cEir); });
    return { open: open, steps: steps, close: bridgeECL(cur) };
  }

  /* --- DCF --- */
  function dcfCalc(d, ratePct, shiftY, delayY) {
    var eir = Math.max(0, nval(d.eir));
    var rate = (ratePct == null ? 100 : ratePct) / 100;
    var shift = shiftY || 0, delay = delayY || 0;
    var pv = 0, pvCf = 0, pvColl = 0, rows = [];
    for (var i = 0; i < 4; i++) {
      var amt = nval(d.cfA[i]);
      if (amt <= 0) continue;
      var t = Math.max(0.25, nval(d.cfT[i]) + shift + delay);
      var a = amt * rate;
      var df = disc(eir, t);
      var p = a * df;
      pv += p; pvCf += p;
      rows.push({ kind: 'cf', idx: i, t: t, amt: a, df: df, pv: p });
    }
    if (nval(d.collAmt) > 0) {
      var ct = Math.max(0.25, nval(d.collT) + shift + delay);
      var ca = nval(d.collAmt) * rate;
      var cdf = disc(eir, ct);
      var cp = ca * cdf;
      pv += cp; pvColl += cp;
      rows.push({ kind: 'coll', t: ct, amt: ca, df: cdf, pv: cp });
    }
    rows.sort(function (a, b) { return a.t - b.t; });
    var book = Math.max(0, nval(d.book));
    var ecl = Math.max(0, book - pv);
    return { pv: pv, pvCf: pvCf, pvColl: pvColl, ecl: ecl, lossRate: book > 0 ? ecl / book : 0, rows: rows, book: book };
  }

  /* --- FLI: 단일 트랜치 전체기간 ECL --- */
  function fliEcl(pdPct, lgdPct, ead, eirPct, mat) {
    return eclLifetimeFull(Math.max(0, ead), pdPct, lgdPct, eirPct, Math.max(0.25, mat)).total;
  }

  /* =========================================================
     5. 공통 HTML 조각
     ========================================================= */
  function tableHTML(head, rows, cls) {
    return '<div class="if-tbl-wrap"><table' + (cls ? ' class="' + cls + '"' : '') + '><thead><tr>' +
      head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        var cells = r.cells || r;
        var trCls = r.trCls ? ' class="' + r.trCls + '"' : '';
        return '<tr' + trCls + '>' + cells.map(function (c) {
          if (c && typeof c === 'object') return '<td' + (c.cls ? ' class="' + c.cls + '"' : '') + '>' + c.html + '</td>';
          return '<td>' + esc(c) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function bodyHTML(body) {
    return (body || []).map(function (b) {
      if (b.type === 'p') return '<p>' + esc(b.text) + '</p>';
      if (b.type === 'ul') return '<ul>' + (b.items || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
      if (b.type === 'table') return tableHTML(b.head || [], b.rows || []);
      if (b.type === 'note') return '<div class="rd-note-box">' + esc(b.text) + '</div>';
      if (b.type === 'basis') return '<div class="rd-basis-line">' + esc(b.text) + '</div>';
      return '';
    }).join('');
  }

  function accListHTML(cards) {
    return '<div class="rd-acc-list">' + cards.map(function (c) {
      var open = !!state.open[c.id];
      var title = state.lang === 'ja' && c.title_ja ? c.title_ja : c.title;
      var sum = state.lang === 'ja' && c.summary_ja ? c.summary_ja : c.summary;
      return '<div class="rd-acc' + (open ? ' open' : '') + '" data-acc-box="' + esc(c.id) + '">' +
        '<button type="button" class="rd-acc-head" data-acc="' + esc(c.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
          '<span class="rd-acc-main"><span class="rd-acc-t">' + (c.tag ? '<span class="rd-acc-tag">' + esc(c.tag) + '</span>' : '') + esc(title) + '</span>' +
          '<span class="rd-acc-sum">' + esc(sum) + '</span></span>' +
          '<span class="rd-acc-chev" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="rd-acc-body">' + bodyHTML(c.body) + '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function inpField(label, attrs, value, unit, aria) {
    return '<label class="rd-field"><span class="rd-flabel">' + esc(label) + '</span>' +
      '<span class="rd-inwrap"><input type="number" inputmode="decimal" step="any" ' + attrs + ' value="' + esc(String(value)) + '" aria-label="' + esc(aria || label) + '">' +
      (unit ? '<span class="rd-unit">' + esc(unit) + '</span>' : '') + '</span></label>';
  }

  function kpiBox(cls, label, value, small, foot) {
    return '<div class="rd-kpi ' + cls + '"><div class="l">' + esc(label) + '</div>' +
      '<div class="v">' + value + (small ? '<small>' + esc(small) + '</small>' : '') + '</div>' +
      '<div class="f">' + foot + '</div></div>';
  }

  function subSeg(attr, current, opts) {
    return '<div class="rd-seg rd-seg-sm rd-subseg" role="group" aria-label="' + esc(opts.aria) + '">' +
      opts.items.map(function (o) {
        return '<button type="button" ' + attr + '="' + o.id + '" aria-pressed="' + (o.id === current ? 'true' : 'false') + '">' + esc(o.label) + '</button>';
      }).join('') + '</div>';
  }

  /* =========================================================
     6. ① Stage Navigator
     ========================================================= */
  var STAGE_COLORS = { 1: '#0e8c8c', 2: '#d97706', 3: '#dc2626', POCI: '#6d28d9' };

  function evalStage(sel) {
    var t = T();
    var reasons = [], extra = [];
    var overdue = sel.overdue, rating = sel.rating;
    var qual = sel.qual || [], imp = sel.impair || [];
    var stage;
    if (sel.poci) stage = 'POCI';
    else if (overdue === 'd90' || imp.length) stage = 3;
    else if (overdue === 'd89' || rating === 'dn3' || rating === 'junk' || qual.length) stage = 2;
    else stage = 1;

    if (stage === 'POCI') {
      reasons.push(t.whyPoci);
      extra = [t.extraPa, t.extraPb, t.extraPc];
    } else if (stage === 3) {
      if (overdue === 'd90') reasons.push(t.whyD90);
      if (imp.indexOf('legal') >= 0) reasons.push(t.whyLegal);
      if (imp.indexOf('stop') >= 0) reasons.push(t.whyStop);
      if (imp.indexOf('mod') >= 0) reasons.push(t.whyMod);
      if (imp.indexOf('coll') >= 0) reasons.push(t.whyColl);
      extra = [t.extra3a, t.extra3b, t.extra3c];
    } else if (stage === 2) {
      if (overdue === 'd89') reasons.push(t.whyD89);
      if (rating === 'dn3' || rating === 'junk') reasons.push(rating === 'junk' ? t.whyJunk : t.whyDn3);
      if (qual.indexOf('cf') >= 0) reasons.push(t.whyCf);
      if (qual.indexOf('forb') >= 0) reasons.push(t.whyForb);
      if (qual.indexOf('limit') >= 0) reasons.push(t.whyLimit);
      if (overdue === 'd90') reasons.push(t.whyD90);
      extra = [t.extra2a, t.extra2b, t.extra2c];
    } else {
      reasons.push(t.whyNone);
      if (rating === 'dn12') reasons.push(t.whyDn12);
      if (overdue === 'd29') reasons.push(t.whyD29);
      extra = [t.extra1a, t.extra1b];
    }
    var map = {
      '1': { name: t.stName1, basis: t.stBasis1, head: t.headline1, measure: t.measure1, cites: t.cite1, fss: t.fssMap1 },
      '2': { name: t.stName2, basis: t.stBasis2, head: t.headline2, measure: t.measure2, cites: t.cite2, fss: t.fssMap2 },
      '3': { name: t.stName3, basis: t.stBasis3, head: t.headline3, measure: t.measure3, cites: t.cite3, fss: t.fssMap3 },
      'POCI': { name: t.stNameP, basis: t.stBasisP, head: t.headlineP, measure: t.measureP, cites: t.citeP, fss: t.fssMapP }
    };
    return { stage: stage, color: STAGE_COLORS[stage], name: map[stage].name, basis: map[stage].basis, headline: map[stage].head, measure: map[stage].measure, cites: map[stage].cites, fss: map[stage].fss, reasons: reasons, extra: extra };
  }

  function stageResultHTML() {
    var t = T();
    var r = evalStage(state.stageSel);
    function lis(arr) { return '<ul>' + arr.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'; }
    return '<div class="rd-res-kicker">' + esc(t.resKicker) + '</div>' +
      '<div class="rd-res-grades"><div class="rd-res-grade">' +
        '<i class="if-stage-dot" style="background:' + r.color + '" aria-hidden="true"></i>' +
        '<b>' + esc(r.name) + '</b><em>' + esc(r.basis) + '</em></div></div>' +
      '<p class="rd-res-sum">' + esc(r.headline) + '</p>' +
      '<div class="rd-res-block"><h4>' + esc(t.resMeasure) + '</h4><ul><li>' + esc(r.measure) + '</li></ul></div>' +
      '<div class="rd-res-block"><h4>' + esc(t.resReasons) + '</h4>' + lis(r.reasons) + '</div>' +
      '<div class="rd-res-block"><h4>' + esc(t.resCite) + '</h4>' + lis(r.cites) + '</div>' +
      '<div class="rd-res-block"><h4>' + esc(t.resExtra) + '</h4>' + lis(r.extra) + '</div>' +
      '<p class="rd-res-disc">' + esc(r.fss) + '</p>';
  }

  function chipBtn(attr, value, label, pressed) {
    return '<button type="button" class="rd-chip" ' + attr + '="' + esc(value) + '" aria-pressed="' + (pressed ? 'true' : 'false') + '">' + esc(label) + '</button>';
  }

  function renderStage() {
    var t = T(), sel = state.stageSel, d = state.data.stage;
    var navPanel =
      '<section class="rd-card" aria-labelledby="if-st-nav">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-st-nav"><span class="rd-num">1</span>' + esc(t.stageNavTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.stageNavSub) + '</p></div></div>' +
        '<div class="if-group"><div class="rd-opt-label">' + esc(t.gOverdue) + '</div><div class="rd-chips" role="group" aria-label="' + esc(t.gOverdue) + '">' +
          chipBtn('data-st-overdue', 'none', t.ovNone, sel.overdue === 'none') + chipBtn('data-st-overdue', 'd29', t.ov29, sel.overdue === 'd29') +
          chipBtn('data-st-overdue', 'd89', t.ov89, sel.overdue === 'd89') + chipBtn('data-st-overdue', 'd90', t.ov90, sel.overdue === 'd90') + '</div></div>' +
        '<div class="if-group"><div class="rd-opt-label">' + esc(t.gRating) + '</div><div class="rd-chips" role="group" aria-label="' + esc(t.gRating) + '">' +
          chipBtn('data-st-rating', 'none', t.rtNone, sel.rating === 'none') + chipBtn('data-st-rating', 'dn12', t.rtDn12, sel.rating === 'dn12') +
          chipBtn('data-st-rating', 'dn3', t.rtDn3, sel.rating === 'dn3') + chipBtn('data-st-rating', 'junk', t.rtJunk, sel.rating === 'junk') + '</div></div>' +
        '<div class="if-group"><div class="rd-opt-label">' + esc(t.gQual) + '</div><div class="rd-chips" role="group" aria-label="' + esc(t.gQual) + '">' +
          chipBtn('data-st-qual', 'cf', t.quCf, sel.qual.indexOf('cf') >= 0) + chipBtn('data-st-qual', 'forb', t.quForb, sel.qual.indexOf('forb') >= 0) +
          chipBtn('data-st-qual', 'limit', t.quLimit, sel.qual.indexOf('limit') >= 0) + '</div></div>' +
        '<div class="if-group"><div class="rd-opt-label">' + esc(t.gImpair) + '</div><div class="rd-chips" role="group" aria-label="' + esc(t.gImpair) + '">' +
          chipBtn('data-st-imp', 'legal', t.imLegal, sel.impair.indexOf('legal') >= 0) + chipBtn('data-st-imp', 'stop', t.imStop, sel.impair.indexOf('stop') >= 0) +
          chipBtn('data-st-imp', 'mod', t.imMod, sel.impair.indexOf('mod') >= 0) + chipBtn('data-st-imp', 'coll', t.imColl, sel.impair.indexOf('coll') >= 0) + '</div></div>' +
        '<div class="if-group"><div class="rd-opt-label">' + esc(t.gPoci) + '</div><div class="rd-chips" role="group" aria-label="' + esc(t.gPoci) + '">' +
          chipBtn('data-st-poci', '0', t.pociNo, !sel.poci) + chipBtn('data-st-poci', '1', t.pociYes, !!sel.poci) + '</div>' +
          '<p class="if-mini-note">' + esc(t.pociNote) + '</p></div>' +
        '<div class="rd-nav-out" style="position:static" data-stage-out role="status" aria-live="polite">' + stageResultHTML() + '</div>' +
      '</section>';

    var cmpTable = tableHTML(d.compareHead, d.compareRows);
    var cmpNotes = (d.compareNotes || []).map(function (n) { return '<p class="if-mini-note">· ' + esc(n) + '</p>'; }).join('');
    var guidePanel =
      '<section class="rd-card" aria-labelledby="if-st-cmp">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-st-cmp">' + esc(t.stageSubGuide) + '</h3>' +
        '<p class="rd-sub">' + esc(t.metaLine) + '</p></div></div>' +
        cmpTable + cmpNotes +
      '</section>' +
      accListHTML(d.cards);

    return subSeg('data-ifrs-view', state.stageView, { aria: t.segStage, items: [{ id: 'nav', label: t.stageSubNav }, { id: 'guide', label: t.stageSubGuide }] }) +
      '<div class="rd-subpanel" data-ifrs-subpanel="stage:nav"' + (state.stageView === 'nav' ? '' : ' hidden') + '>' + navPanel + '</div>' +
      '<div class="rd-subpanel" data-ifrs-subpanel="stage:guide"' + (state.stageView === 'guide' ? '' : ' hidden') + '>' + guidePanel + '</div>';
  }

  function syncStageChips() {
    var r = state.host; if (!r) return;
    var sel = state.stageSel;
    r.querySelectorAll('[data-st-overdue]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.stOverdue === sel.overdue ? 'true' : 'false'); });
    r.querySelectorAll('[data-st-rating]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.stRating === sel.rating ? 'true' : 'false'); });
    r.querySelectorAll('[data-st-qual]').forEach(function (b) { b.setAttribute('aria-pressed', sel.qual.indexOf(b.dataset.stQual) >= 0 ? 'true' : 'false'); });
    r.querySelectorAll('[data-st-imp]').forEach(function (b) { b.setAttribute('aria-pressed', sel.impair.indexOf(b.dataset.stImp) >= 0 ? 'true' : 'false'); });
    r.querySelectorAll('[data-st-poci]').forEach(function (b) { b.setAttribute('aria-pressed', (b.dataset.stPoci === '1') === !!sel.poci ? 'true' : 'false'); });
    var out = r.querySelector('[data-stage-out]');
    if (out) out.innerHTML = stageResultHTML();
  }

  /* =========================================================
     7. ② ECL Simulator
     ========================================================= */
  function scenTableHTML(e) {
    var t = T();
    var rows = state.ecl.scen.map(function (sc) { return '<tr><td>' + esc(t['scen' + (sc.id === 'up' ? 'Up' : sc.id === 'down' ? 'Down' : 'Base')]) + '</td>' +
      '<td class="num">' + esc(fmt(nval(sc.w), 1)) + '</td><td class="num">' + esc(fmt(nval(sc.pdMul), 2)) + '</td><td class="num">' + esc(fmt(nval(sc.lgdMul), 2)) + '</td>' +
      '<td class="num">' + esc(fmtAmt(portfolioECL(e, { pd: nval(sc.pdMul), lgd: nval(sc.lgdMul) }).total)) + '</td>' +
      '<td class="num">' + esc(signed(portfolioECL(e, { pd: nval(sc.pdMul), lgd: nval(sc.lgdMul) }).total - portfolioECL(e, { pd: 1, lgd: 1 }).total, 1)) + '</td></tr>'; }).join('');
    return '<div class="if-tbl-wrap"><table><thead><tr><th>' + esc(t.colScen) + '</th><th class="num">' + esc(t.scenW) + '</th><th class="num">' + esc(t.scenPd) + '</th><th class="num">' + esc(t.scenLgd) + '</th><th class="num">' + esc(t.colEcl) + ' (' + esc(t.unit) + ')</th><th class="num">' + esc(t.colVsBase) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function updateEcl() {
    if (!state.host || !state.data) return;
    var t = T(), e = getEclInputs();
    var base = portfolioECL(e, { pd: 1, lgd: 1 });
    var undisc = portfolioECL(e, { pd: 1, lgd: 1 }, true);
    var wsum = 0; state.ecl.scen.forEach(function (sc) { wsum += Math.max(0, nval(sc.w)); });
    var weightedTotal = 0, weightedList = [];
    state.ecl.scen.forEach(function (sc) {
      var tot = portfolioECL(e, { pd: nval(sc.pdMul), lgd: nval(sc.lgdMul) }).total;
      var w = wsum > 0 ? Math.max(0, nval(sc.w)) / wsum : 0;
      weightedList.push({ id: sc.id, total: tot, w: w });
      weightedTotal += tot * w;
    });
    var ead = e.s1 + e.s2 + e.s3;
    var discSave = Math.max(0, undisc.total - base.total);

    /* KPI */
    var kpi = document.querySelector('#rd-ifrs-host [data-ecl-kpi]');
    if (kpi) {
      kpi.innerHTML =
        kpiBox('', t.kpi12, esc(fmtAmt(base.s1)), t.unit, esc(t.footS1)) +
        kpiBox('', t.kpiLife, esc(fmtAmt(base.s2 + base.s3)), t.unit, esc(t.footLife)) +
        kpiBox('ok', t.kpiWeighted, esc(fmtAmt(weightedTotal)), t.unit, esc(t.footWeighted)) +
        kpiBox('warn', t.kpiDisc, '−' + esc(fmtAmt(discSave)), t.unit, esc(t.footDisc)) +
        kpiBox('', t.kpiCov, esc(fmt(ead > 0 ? weightedTotal / ead * 100 : 0, 2)), '%', esc(t.footCov)) +
        kpiBox('', t.kpiS3, esc(fmt(e.s3 > 0 ? base.s3 / e.s3 * 100 : 0, 1)), '%', esc(t.footS3));
    }
    /* 기간별 표 */
    var per = document.querySelector('#rd-ifrs-host [data-ecl-period]');
    if (per) {
      var rows = base.life.rows.map(function (r) {
        return '<tr><td>' + esc(tp(t.yearN, { n: r.len === 1 ? r.i : (r.i - 1 + r.len) })) + '</td>' +
          '<td class="num">' + esc(fmt(r.survStart * 100, 2)) + '%</td>' +
          '<td class="num">' + esc(fmt(r.marg * 100, 3)) + '%</td>' +
          '<td class="num">' + esc(fmt(r.df, 4)) + '</td>' +
          '<td class="num">' + esc(fmtAmt(r.ecl)) + '</td>' +
          '<td class="num">' + esc(fmtAmt(r.cum)) + '</td></tr>';
      }).join('');
      per.innerHTML = '<div class="if-tbl-wrap"><table><thead><tr><th>' + esc(t.colPeriod) + '</th><th class="num">' + esc(t.colSurv) + '</th><th class="num">' + esc(t.colMarg) + '</th><th class="num">' + esc(t.colDf) + '</th><th class="num">' + esc(t.colYearEcl) + ' (' + esc(t.unit) + ')</th><th class="num">' + esc(t.colCum) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    }
    /* 시나리오 표 */
    var scBox = document.querySelector('#rd-ifrs-host [data-ecl-scen]');
    if (scBox) scBox.innerHTML = '<div class="if-subhead">' + esc(t.scenTableTitle) + '</div>' + scenTableHTML(e);
    /* Stage 전이 */
    var tr = document.querySelector('#rd-ifrs-host [data-ecl-trans]');
    if (tr) {
      var move1 = e.s1 * e.tr12 / 100, move3 = e.s2 * e.tr23 / 100;
      var moved = { s1: e.s1 - move1, s2: e.s2 + move1 - move3, s3: e.s3 + move3, pd: e.pd, lgd: e.lgd, lgd3: e.lgd3, eir: e.eir, mat: e.mat, lag: e.lag };
      var after = portfolioECL(moved, { pd: 1, lgd: 1 });
      tr.innerHTML = '<div class="rd-base-badge"><b>' + esc(t.trBefore) + '</b> ' + esc(fmtAmt(base.total)) + esc(t.unit) +
        ' → <b>' + esc(t.trAfter) + '</b> ' + esc(fmtAmt(after.total)) + esc(t.unit) +
        ' (<b>' + esc(signed(after.total - base.total, 1)) + esc(t.unit) + '</b>)</div>' +
        '<p class="if-mini-note">' + esc(tp(t.trNote, { a: fmt(e.tr12, 0), b: fmt(e.tr23, 0) })) + '</p>';
    }
    /* 개별 vs 집합 */
    var cmp = document.querySelector('#rd-ifrs-host [data-ecl-compare]');
    if (cmp) {
      var c12 = base.s1 + base.s2;
      cmp.innerHTML = tableHTML(t.cmpHead, t.cmpRows) + '<p class="rd-summary" style="margin-top:8px">' + esc(tp(t.cmpNow, { e3: fmtAmt(e.s3), c3: fmtAmt(base.s3), c12: fmtAmt(c12) })) + '</p>';
    }
    /* 민감도·스트레스 */
    updateEclStress(e, base);
  }

  function updateEclStress(e, base) {
    var t = T(), host = document.querySelector('#rd-ifrs-host');
    if (!host) return;
    var sens = host.querySelector('[data-ecl-sens]');
    if (sens) {
      var pdMuls = [0.75, 0.9, 1.0, 1.1, 1.25];
      var lgdDeltas = [-10, -5, 0, 5, 10];
      var html = '<div class="if-tbl-wrap"><table class="if-sens"><thead><tr><th>' + esc(t.sensHead) + '</th>' +
        lgdDeltas.map(function (d) { return '<th class="num">' + (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d) + '%p</th>'; }).join('') + '</tr></thead><tbody>';
      pdMuls.forEach(function (pm) {
        html += '<tr><td>×' + fmt(pm, 2) + '</td>';
        lgdDeltas.forEach(function (dl) {
          var lgd = clamp(e.lgd + dl, 0, 100);
          var p = { s1: e.s1, s2: e.s2, s3: e.s3, pd: clamp(e.pd * pm, 0, 100), lgd: lgd, lgd3: clamp(e.lgd3 + dl, 0, 100), eir: e.eir, mat: e.mat, lag: e.lag };
          var v = portfolioECL(p, { pd: 1, lgd: 1 }).total;
          html += '<td' + (pm === 1 && dl === 0 ? ' class="if-cur"' : '') + '>' + esc(fmtAmt(v)) + '</td>';
        });
        html += '</tr>';
      });
      html += '</tbody></table></div><p class="if-mini-note">' + esc(t.sensNote) + '</p>';
      sens.innerHTML = '<div class="if-subhead">' + esc(t.sensTitle) + '</div>' + html;
    }
    var stress = host.querySelector('[data-ecl-stress]');
    if (stress) {
      var defs = [
        { id: 'base', ko: '기준(Base)', ja: '基準(Base)', desc: '입력값 그대로', pdMul: 1, lgdAdd: 0, eirAdd: 0, s2to3: 0 },
        { id: 'rate', ko: '금리 상승 (+100bp)', ja: '金利上昇（+100bp）', desc: 'EIR +1.0%p, PD ×1.10', pdMul: 1.1, lgdAdd: 0, eirAdd: 1.0, s2to3: 0 },
        { id: 'slow', ko: '경기 둔화', ja: '景気鈍化', desc: 'PD ×1.30, LGD +5%p', pdMul: 1.3, lgdAdd: 5, eirAdd: 0, s2to3: 0 },
        { id: 'recession', ko: '경기 침체', ja: '景気後退', desc: 'PD ×1.60, LGD +10%p, EIR +0.5%p, S2 15% → S3', pdMul: 1.6, lgdAdd: 10, eirAdd: 0.5, s2to3: 0.15 },
        { id: 'pf', ko: 'PF 부실 확대', ja: 'PF不良拡大', desc: 'PD ×1.25, LGD +8%p, S2 25% → S3', pdMul: 1.25, lgdAdd: 8, eirAdd: 0, s2to3: 0.25 },
        { id: 'recover', ko: '경기 회복', ja: '景気回復', desc: 'PD ×0.85, LGD −3%p', pdMul: 0.85, lgdAdd: -3, eirAdd: 0, s2to3: 0 }
      ];
      var baseTot = base.total;
      var rows = defs.map(function (d) {
        var mv = e.s2 * d.s2to3;
        var p = { s1: e.s1, s2: e.s2 - mv, s3: e.s3 + mv, pd: clamp(e.pd * d.pdMul, 0, 100), lgd: clamp(e.lgd + d.lgdAdd, 0, 100), lgd3: clamp(e.lgd3 + d.lgdAdd, 0, 100), eir: clamp(e.eir + d.eirAdd, 0, 100), mat: e.mat, lag: e.lag };
        var tot = portfolioECL(p, { pd: 1, lgd: 1 }).total;
        var ead = e.s1 + e.s2 + e.s3;
        return '<tr' + (d.id === 'base' ? ' class="if-total"' : '') + '><td>' + esc(state.lang === 'ja' ? d.ja : d.ko) + '</td><td>' + esc(d.desc) + '</td>' +
          '<td class="num">' + esc(fmtAmt(tot)) + '</td><td class="num">' + (d.id === 'base' ? '—' : esc(signed(tot - baseTot, 1))) + '</td>' +
          '<td class="num">' + esc(fmt(ead > 0 ? tot / ead * 100 : 0, 2)) + '%</td></tr>';
      }).join('');
      stress.innerHTML = '<div class="if-subhead">' + esc(t.stressTitle) + '</div><div class="if-tbl-wrap"><table><thead><tr>' +
        t.stressCol.map(function (h, i) { return '<th' + (i >= 2 ? ' class="num"' : '') + '>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    }
    var el = host.querySelector('[data-ecl-elast]');
    if (el) {
      var up = function (p2) { return portfolioECL(p2, { pd: 1, lgd: 1 }).total - base.total; };
      var dPd = up({ s1: e.s1, s2: e.s2, s3: e.s3, pd: clamp(e.pd + 1, 0, 100), lgd: e.lgd, lgd3: e.lgd3, eir: e.eir, mat: e.mat, lag: e.lag });
      var dLgd = up({ s1: e.s1, s2: e.s2, s3: e.s3, pd: e.pd, lgd: clamp(e.lgd + 1, 0, 100), lgd3: clamp(e.lgd3 + 1, 0, 100), eir: e.eir, mat: e.mat, lag: e.lag });
      var dEir = up({ s1: e.s1, s2: e.s2, s3: e.s3, pd: e.pd, lgd: e.lgd, lgd3: e.lgd3, eir: clamp(e.eir + 1, 0, 100), mat: e.mat, lag: e.lag });
      el.innerHTML = '<div class="if-kv">' +
        '<div><span>' + esc(t.elPd) + '</span><b>' + esc(signed(dPd, 1)) + esc(t.unit) + '</b></div>' +
        '<div><span>' + esc(t.elLgd) + '</span><b>' + esc(signed(dLgd, 1)) + esc(t.unit) + '</b></div>' +
        '<div><span>' + esc(t.elEir) + '</span><b>' + esc(signed(dEir, 1)) + esc(t.unit) + '</b></div></div>';
    }
  }

  function renderEcl() {
    var t = T(), s = state.ecl, d = state.data.ecl;
    var sc = s.scen;
    function scenRow(scn) {
      var key = scn.id === 'up' ? 'Up' : scn.id === 'down' ? 'Down' : 'Base';
      return '<div class="if-scen-row"><div class="if-scen-name">' + esc(t['scen' + key]) + '</div>' +
        inpField(t.scenW, 'data-ecl-scen="' + scn.id + ':w"', scn.w, '%', t['scen' + key] + ' ' + t.scenW) +
        inpField(t.scenPd, 'data-ecl-scen="' + scn.id + ':pdMul"', scn.pdMul, '×', t['scen' + key] + ' ' + t.scenPd) +
        inpField(t.scenLgd, 'data-ecl-scen="' + scn.id + ':lgdMul"', scn.lgdMul, '×', t['scen' + key] + ' ' + t.scenLgd) + '</div>';
    }
    function trChips(attr, cur) {
      return [0, 5, 10, 20].map(function (v) { return '<button type="button" class="rd-chip" ' + attr + '="' + v + '" aria-pressed="' + (cur === v ? 'true' : 'false') + '">' + v + '%</button>'; }).join('');
    }
    var basicPanel =
      '<section class="rd-card" aria-labelledby="if-ecl-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-ecl-title"><span class="rd-num">2</span>' + esc(t.eclTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.eclSub) + '</p></div></div>' +
        '<div class="if-in-grid">' +
          inpField(t.inEad1, 'data-ecl="s1"', s.s1, t.unit) + inpField(t.inEad2, 'data-ecl="s2"', s.s2, t.unit) + inpField(t.inEad3, 'data-ecl="s3"', s.s3, t.unit) +
          inpField(t.inPd, 'data-ecl="pd"', s.pd, '%') +
        '</div>' +
        '<div class="if-in-grid">' +
          inpField(t.inLgd, 'data-ecl="lgd"', s.lgd, '%') + inpField(t.inLgd3, 'data-ecl="lgd3"', s.lgd3, '%') +
          inpField(t.inEir, 'data-ecl="eir"', s.eir, '%') + inpField(t.inMat, 'data-ecl="mat"', s.mat, t.unitYear) +
        '</div>' +
        '<div class="if-in-grid2">' +
          inpField(t.inLag, 'data-ecl="lag"', s.lag, t.unitYear) +
          '<div></div>' +
        '</div>' +
        '<div class="if-subhead">' + esc(t.scenTitle) + '</div>' +
        scenRow(sc[0]) + scenRow(sc[1]) + scenRow(sc[2]) +
      '</section>' +
      '<section class="if-kpi-grid" data-ecl-kpi aria-label="' + esc(t.eclTitle) + '"></section>' +
      '<section class="rd-card" aria-labelledby="if-ecl-period-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-ecl-period-t">' + esc(t.periodTitle) + '</h3></div></div>' +
        '<div data-ecl-period></div>' +
        '<div data-ecl-scen></div>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-ecl-tr-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-ecl-tr-t">' + esc(t.transTitle) + '</h3></div></div>' +
        '<div class="if-group"><div class="rd-opt-label">' + esc(t.tr12) + '</div><div class="rd-chips" role="group" aria-label="' + esc(t.tr12) + '">' + trChips('data-ecl-tr12', s.tr12) + '</div></div>' +
        '<div class="if-group"><div class="rd-opt-label">' + esc(t.tr23) + '</div><div class="rd-chips" role="group" aria-label="' + esc(t.tr23) + '">' + trChips('data-ecl-tr23', s.tr23) + '</div></div>' +
        '<div data-ecl-trans></div>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-ecl-cmp-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-ecl-cmp-t">' + esc(t.cmpTitle) + '</h3></div></div>' +
        '<div data-ecl-compare></div>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-ecl-notes-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-ecl-notes-t">' + esc(t.notesTitle) + '</h3></div></div>' +
        accListHTML((d.notes || []).map(function (n, i) { return { id: 'ecln-' + i, tag: '산식', title: n.t, title_ja: n.t, summary: n.d, summary_ja: n.d, body: [{ type: 'p', text: n.d }] }; })) +
      '</section>';

    var stressPanel =
      '<section class="rd-card" aria-labelledby="if-ecl-elast-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-ecl-elast-t"><span class="rd-num">2</span>' + esc(t.elastTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.eclSub) + '</p></div></div>' +
        '<div data-ecl-elast></div>' +
      '</section>' +
      '<section class="rd-card"><div data-ecl-sens></div></section>' +
      '<section class="rd-card"><div data-ecl-stress></div></section>';

    return subSeg('data-ifrs-view', state.eclView, { aria: t.segEcl, items: [{ id: 'basic', label: t.eclSubBasic }, { id: 'stress', label: t.eclSubStress }] }) +
      '<div class="rd-subpanel" data-ifrs-subpanel="ecl:basic"' + (state.eclView === 'basic' ? '' : ' hidden') + '>' + basicPanel + '</div>' +
      '<div class="rd-subpanel" data-ifrs-subpanel="ecl:stress"' + (state.eclView === 'stress' ? '' : ' hidden') + '>' + stressPanel + '</div>';
  }

  /* =========================================================
     8. ③ ECL Bridge
     ========================================================= */
  var BR_FIELDS = [
    ['oEad', 'brEad', '억원'], ['oPd', 'brPd0', '%'], ['oLgd', 'brLgd0', '%'], ['oS2', 'brS20', '%'], ['oS3', 'brS30', '%'],
    ['oFli', 'brFli0', '×'], ['oW', 'brW0', '%'], ['oOv', 'brOv0', '억원'], ['oEir', 'brEir0', '%'],
    ['newOrig', 'brNew', '억원'], ['repay', 'brRepay', '억원'], ['eadVar', 'brEadVar', '억원'], ['cPd', 'brPd1', '%'], ['cLgd', 'brLgd1', '%'],
    ['cS2', 'brS21', '%'], ['cS3', 'brS31', '%'], ['cFli', 'brFli1', '×'], ['cW', 'brW1', '%'], ['cOv', 'brOv1', '억원'],
    ['sale', 'brSale', '억원'], ['cEir', 'brEir1', '%']
  ];

  function waterfallSVG(res, open, close) {
    var t = T();
    var items = [{ label: t.wfOpen, from: 0, to: open, kind: 'total', delta: open }];
    res.steps.forEach(function (s, i) {
      items.push({ label: CIRCLED[i], from: s.end - s.delta, to: s.end, kind: s.delta >= 0 ? 'up' : 'down', delta: s.delta });
    });
    items.push({ label: t.wfClose, from: 0, to: close, kind: 'total', delta: close });
    var W = 780, H = 292, L = 46, R = 10, TOP = 22, B = 44;
    var maxV = 0;
    items.forEach(function (it) { maxV = Math.max(maxV, it.from, it.to); });
    maxV = maxV * 1.14 || 1;
    var plotW = W - L - R, plotH = H - TOP - B;
    var n = items.length, slot = plotW / n, bw = Math.min(40, slot * 0.62);
    function y(v) { return TOP + plotH * (1 - v / maxV); }
    var parts = [];
    for (var g = 0; g <= 4; g++) {
      var gv = maxV * g / 4, gy = y(gv);
      parts.push('<line x1="' + L + '" y1="' + gy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(1) + '" stroke="#e2e8f0" stroke-width="1"/>');
      parts.push('<text x="' + (L - 6) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="10" fill="#64748b">' + esc(fmt(gv, 0)) + '</text>');
    }
    var prev = null;
    items.forEach(function (it, i) {
      var cx = L + slot * i + slot / 2, x0 = cx - bw / 2;
      var yTop = y(Math.max(it.from, it.to)), yBot = y(Math.min(it.from, it.to));
      var h = Math.max(2, yBot - yTop);
      var fill = it.kind === 'total' ? '#17376e' : (it.kind === 'up' ? '#dc2626' : '#0e8c8c');
      if (prev !== null) parts.push('<line x1="' + prev.x2.toFixed(1) + '" y1="' + y(prev.v).toFixed(1) + '" x2="' + x0.toFixed(1) + '" y2="' + y(it.from).toFixed(1) + '" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3"/>');
      parts.push('<rect x="' + x0.toFixed(1) + '" y="' + yTop.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3.5" fill="' + fill + '"/>');
      var lbl = it.kind === 'total' ? fmt(it.to, 0) : (it.delta >= 0 ? '+' : '−') + fmt(Math.abs(it.delta), 1);
      parts.push('<text x="' + cx.toFixed(1) + '" y="' + (yTop - 5).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + (it.kind === 'total' ? '#0f2246' : it.kind === 'up' ? '#b42318' : '#0b6e7c') + '">' + esc(lbl) + '</text>');
      parts.push('<text x="' + cx.toFixed(1) + '" y="' + (H - 16) + '" text-anchor="middle" font-size="11.5" font-weight="800" fill="#334155">' + esc(it.label) + '</text>');
      prev = { x2: x0 + bw, v: it.to };
    });
    return '<svg class="if-wf" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(t.wfTitle) + '">' + parts.join('') + '</svg>';
  }

  function updateBridge() {
    if (!state.host || !state.data) return;
    var t = T(), d = state.data.bridge;
    var res = computeBridge();
    var wf = document.querySelector('#rd-ifrs-host [data-br-wf]');
    if (wf) wf.innerHTML = waterfallSVG(res, res.open, res.close);
    var tbl = document.querySelector('#rd-ifrs-host [data-br-table]');
    if (tbl) {
      var rows = '';
      d.steps.forEach(function (st, i) {
        var step = res.steps[i];
        var kindWord = step.delta >= 0 ? t.brKindUp : t.brKindDown;
        rows += '<tr><td>' + CIRCLED[i] + '</td><td>' + esc(state.lang === 'ja' ? st.name_ja : st.name) + '</td>' +
          '<td class="num">' + esc(signed(step.delta, 1)) + '</td><td class="num">' + esc(fmtAmt(step.end)) + '</td><td>' + esc(kindWord) + '</td></tr>';
      });
      tbl.innerHTML = '<div class="if-tbl-wrap"><table><thead><tr>' + t.brTableHead.map(function (h, i) { return '<th' + (i === 2 || i === 3 ? ' class="num"' : '') + '>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        '<tr class="if-total"><td>—</td><td>' + esc(t.brOpenRow) + '</td><td class="num">—</td><td class="num">' + esc(fmtAmt(res.open)) + '</td><td>—</td></tr>' +
        rows +
        '<tr class="if-total"><td>—</td><td>' + esc(t.brCloseRow) + '</td><td class="num">' + esc(signed(res.close - res.open, 1)) + '</td><td class="num">' + esc(fmtAmt(res.close)) + '</td><td>—</td></tr>' +
        '</tbody></table></div>';
    }
    var chk = document.querySelector('#rd-ifrs-host [data-br-check]');
    if (chk) chk.innerHTML = esc(tp(t.brCloseCheck, { o: fmtAmt(res.open), c: fmtAmt(res.close) }));
  }

  function renderBridge() {
    var t = T(), d = state.data.bridge, b = state.br;
    function field(key) {
      var def = BR_FIELDS.filter(function (x) { return x[0] === key; })[0];
      return inpField(t[def[1]], 'data-br="' + key + '"', b[key], def[2] === '억원' ? t.unit : def[2]);
    }
    var inputs =
      '<section class="rd-card" aria-labelledby="if-br-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-br-title"><span class="rd-num">3</span>' + esc(t.brTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.brSub) + '</p></div>' +
        '<div class="rd-presets" role="group" aria-label="' + esc(t.brPreset) + '"><span class="lbl">' + esc(t.brPreset) + '</span>' +
          '<button type="button" data-br-preset="base">' + esc(t.brPBase) + '</button>' +
          '<button type="button" data-br-preset="pf">' + esc(t.brPPf) + '</button>' +
          '<button type="button" data-br-preset="recovery">' + esc(t.brPRec) + '</button></div></div>' +
        '<div class="if-subhead">' + esc(t.brOpen) + '</div><div class="if-in-grid">' + field('oEad') + field('oPd') + field('oLgd') + field('oS2') + '</div>' +
        '<div class="if-in-grid">' + field('oS3') + field('oFli') + field('oW') + field('oOv') + field('oEir') + '</div>' +
        '<div class="if-subhead">' + esc(t.brFlow) + '</div><div class="if-in-grid">' + field('newOrig') + field('repay') + field('eadVar') + field('sale') + '</div>' +
        '<div class="if-subhead">' + esc(t.brClose) + '</div><div class="if-in-grid">' + field('cPd') + field('cLgd') + field('cS2') + field('cS3') + '</div>' +
        '<div class="if-in-grid">' + field('cFli') + field('cW') + field('cOv') + field('cEir') + '</div>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-br-wf-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-br-wf-t">' + esc(t.wfTitle) + '</h3></div></div>' +
        '<div class="if-wf-wrap" style="border:0; padding:0" data-br-wf></div>' +
        '<p class="if-mini-note" data-br-check style="margin-top:4px"></p>' +
        '<div data-br-table></div>' +
        '<p class="if-mini-note" style="margin-top:8px">' + esc(t.brStepDesc) + '</p>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-br-order-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-br-order-t">' + esc(t.brOrderTitle) + '</h3></div></div>' +
        '<div class="rd-acc-list" style="gap:6px">' + d.steps.map(function (st) {
          return '<div class="rd-acc" style="border-radius:12px"><div class="rd-acc-head" style="cursor:default; padding:11px 14px"><span class="rd-acc-main"><span class="rd-acc-t" style="font-size:14px"><span class="rd-acc-tag">' + CIRCLED[st.no - 1] + '</span>' + esc(state.lang === 'ja' ? st.name_ja : st.name) + '</span><span class="rd-acc-sum">' + esc(st.desc) + '</span></span></div></div>';
        }).join('') + '</div>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-br-as-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-br-as-t">' + esc(t.brAssumeTitle) + '</h3></div></div>' +
        '<ul class="rd-res-block" style="border:0; padding:0; margin:0; list-style:none">' + (d.assumptions || []).map(function (a) { return '<li style="margin-bottom:6px">' + esc(a) + '</li>'; }).join('') + '</ul>' +
      '</section>' +
      '<input type="hidden" data-br-live aria-hidden="true" value="1">';
    return inputs;
  }

  /* =========================================================
     9. ④ DCF Calculator
     ========================================================= */
  function updateDcf() {
    if (!state.host || !state.data) return;
    var t = T(), d = state.dcf;
    var base = dcfCalc(d, 100, 0, 0);
    var kpi = document.querySelector('#rd-ifrs-host [data-dcf-kpi]');
    if (kpi) {
      kpi.innerHTML =
        kpiBox('', t.dKPV, esc(fmtAmt(base.pvCf)), t.unit, '') +
        kpiBox('', t.dKColl, esc(fmtAmt(base.pvColl)), t.unit, '') +
        kpiBox('ok', t.dKSum, esc(fmtAmt(base.pv)), t.unit, '') +
        kpiBox(base.ecl > 0 ? 'bad' : '', t.dKEcl, esc(fmtAmt(base.ecl)), t.unit, '') +
        kpiBox('', t.dKRate, esc(fmt(base.lossRate * 100, 1)), '%', '');
    }
    var tbl = document.querySelector('#rd-ifrs-host [data-dcf-table]');
    if (tbl) {
      var rows = base.rows.map(function (r) {
        return '<tr><td>' + esc(r.kind === 'coll' ? t.dKindColl : t.dKindCf) + '</td><td class="num">' + esc(fmt(r.t, 2)) + '</td><td class="num">' + esc(fmtAmt(r.amt)) + '</td><td class="num">' + esc(fmt(r.df, 4)) + '</td><td class="num">' + esc(fmtAmt(r.pv)) + '</td></tr>';
      }).join('');
      tbl.innerHTML = '<div class="if-subhead">' + esc(t.dCfTableTitle) + '</div><div class="if-tbl-wrap"><table><thead><tr><th>' + esc(t.dColKind) + '</th><th class="num">' + esc(t.dColT) + '</th><th class="num">' + esc(t.dColAmt) + ' (' + esc(t.unit) + ')</th><th class="num">' + esc(t.dColDf) + '</th><th class="num">' + esc(t.dColPv) + ' (' + esc(t.unit) + ')</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    }
    var delay = document.querySelector('#rd-ifrs-host [data-dcf-delay]');
    if (delay) {
      var dls = [0, 0.5, 1, 1.5, 2];
      var drows = dls.map(function (dl) {
        var r = dcfCalc(d, 100, 0, dl);
        return '<tr' + (dl === 0 ? ' class="if-total"' : '') + '><td>' + (dl === 0 ? '0' : '+' + fmt(dl, 1)) + '</td><td class="num">' + esc(fmtAmt(r.pv)) + '</td><td class="num">' + esc(fmtAmt(r.ecl)) + '</td><td class="num">' + (dl === 0 ? '—' : esc(signed(r.ecl - base.ecl, 1))) + '</td><td class="num">' + esc(fmt(r.lossRate * 100, 1)) + '%</td></tr>';
      }).join('');
      delay.innerHTML = '<div class="if-subhead">' + esc(t.dDelayTitle) + '</div><div class="if-tbl-wrap"><table><thead><tr><th>' + esc(t.dColDelay) + '</th><th class="num">' + esc(t.dColPv) + '</th><th class="num">' + esc(t.dColEcl) + ' (' + esc(t.unit) + ')</th><th class="num">' + esc(t.dColDelta) + '</th><th class="num">' + esc(t.dColLoss) + '</th></tr></thead><tbody>' + drows + '</tbody></table></div>';
    }
    var scen = document.querySelector('#rd-ifrs-host [data-dcf-scen]');
    if (scen) {
      var defs = [{ k: 'dScenUp', rate: 110, shift: -0.5 }, { k: 'dScenBase', rate: 100, shift: 0 }, { k: 'dScenDown', rate: 75, shift: 1 }];
      var srows = defs.map(function (x) {
        var r = dcfCalc(d, x.rate, x.shift, 0);
        return '<tr' + (x.k === 'dScenBase' ? ' class="if-total"' : '') + '><td>' + esc(t[x.k]) + '</td><td class="num">' + fmt(x.rate, 0) + '%</td><td class="num">' + (x.shift > 0 ? '+' : '') + fmt(x.shift, 1) + '</td><td class="num">' + esc(fmtAmt(r.pv)) + '</td><td class="num">' + esc(fmtAmt(r.ecl)) + '</td><td class="num">' + esc(fmt(r.lossRate * 100, 1)) + '%</td></tr>';
      }).join('');
      scen.innerHTML = '<div class="if-subhead">' + esc(t.dScenTitle) + '</div><div class="if-tbl-wrap"><table><thead><tr><th>' + esc(t.dColScen) + '</th><th class="num">' + esc(t.dColMul) + '</th><th class="num">' + esc(t.dColShift) + '</th><th class="num">' + esc(t.dColPv) + '</th><th class="num">' + esc(t.dColEcl) + ' (' + esc(t.unit) + ')</th><th class="num">' + esc(t.dColLoss) + '</th></tr></thead><tbody>' + srows + '</tbody></table></div>';
    }
  }

  function renderDcf() {
    var t = T(), d = state.dcf, data = state.data.dcf;
    return '<section class="rd-card" aria-labelledby="if-dcf-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-dcf-title"><span class="rd-num">4</span>' + esc(t.dcfTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.dcfSub) + '</p></div></div>' +
        '<div class="if-in-grid">' + inpField(t.dBook, 'data-dcf="book"', d.book, t.unit) + inpField(t.dEir, 'data-dcf="eir"', d.eir, '%') +
          inpField(t.dCollAmt, 'data-dcf="collAmt"', d.collAmt, t.unit) + inpField(t.dCollT, 'data-dcf="collT"', d.collT, t.unitYear) + '</div>' +
        '<div class="if-subhead">' + esc(t.dCfHead) + '</div>' +
        '<div class="if-in-grid">' + [0, 1, 2, 3].map(function (i) {
          return inpField(t.dCfT + ' ' + (i + 1), 'data-dcf-cf="' + i + ':t"', d.cfT[i], t.unitYear) ;
        }).join('') + '</div>' +
        '<div class="if-in-grid">' + [0, 1, 2, 3].map(function (i) {
          return inpField(t.dCfA + ' ' + (i + 1), 'data-dcf-cf="' + i + ':a"', d.cfA[i], t.unit);
        }).join('') + '</div>' +
      '</section>' +
      '<section class="if-kpi-grid" data-dcf-kpi aria-label="' + esc(t.dcfTitle) + '"></section>' +
      '<section class="rd-card"><div data-dcf-table></div><div data-dcf-delay></div><div data-dcf-scen></div></section>' +
      '<section class="rd-card" aria-labelledby="if-dcf-notes-t"><div class="rd-card-head"><div><h3 class="rd-h3" id="if-dcf-notes-t">' + esc(t.dNotes) + '</h3></div></div>' +
        accListHTML((data.notes || []).map(function (n, i) { return { id: 'dcfn-' + i, tag: 'DCF', title: n.t, title_ja: n.t, summary: n.d, summary_ja: n.d, body: [{ type: 'p', text: n.d }] }; })) +
      '</section>';
  }

  /* =========================================================
     10. ⑤ FLI Monitor
     ========================================================= */
  function updateFli() {
    if (!state.host || !state.data) return;
    var t = T(), f = state.fli, data = state.data.fli;
    var pd = clamp(nval(f.pd), 0, 100), lgd = clamp(nval(f.lgd), 0, 100), ead = Math.max(0, nval(f.ead)), mat = clamp(nval(f.mat), 0.25, 30), eir = clamp(nval(f.eir), 0, 100);
    var base = fliEcl(pd, lgd, ead, eir, mat);
    var sc = state.ecl.scen;
    var wsum = 0; sc.forEach(function (x) { wsum += Math.max(0, nval(x.w)); });
    var weighted = 0;
    var rows = sc.map(function (x) {
      var tot = fliEcl(clamp(pd * nval(x.pdMul), 0, 100), clamp(lgd * nval(x.lgdMul), 0, 100), ead, eir, mat);
      var w = wsum > 0 ? Math.max(0, nval(x.w)) / wsum : 0;
      weighted += tot * w;
      var key = x.id === 'up' ? 'Up' : x.id === 'down' ? 'Down' : 'Base';
      return '<tr><td>' + esc(t['scen' + key]) + '</td><td class="num">' + fmt(nval(x.w), 1) + '%</td><td class="num">' + fmt(nval(x.pdMul), 2) + '</td><td class="num">' + fmt(nval(x.lgdMul), 2) + '</td>' +
        '<td class="num">' + esc(fmtAmt(tot)) + '</td><td class="num">' + esc(signed(tot - base, 1)) + '</td></tr>';
    }).join('');
    rows += '<tr class="if-total"><td>' + esc(t.fliWeighted) + '</td><td class="num">100%</td><td class="num">—</td><td class="num">—</td><td class="num">' + esc(fmtAmt(weighted)) + '</td><td class="num">' + esc(signed(weighted - base, 1)) + '</td></tr>';
    var out = document.querySelector('#rd-ifrs-host [data-fli-out]');
    if (out) {
      out.innerHTML = '<div class="if-kv">' +
        '<div><span>' + esc(t.baseRow) + '</span><b>' + esc(fmtAmt(base)) + esc(t.unit) + '</b></div>' +
        '<div><span>' + esc(t.fliWeighted) + '</span><b>' + esc(fmtAmt(weighted)) + esc(t.unit) + '</b></div>' +
        '<div><span>' + esc(t.fliWeightedDelta) + '</span><b>' + esc(signed(weighted - base, 1)) + esc(t.unit) + '</b></div></div>' +
        '<div class="if-tbl-wrap"><table><thead><tr><th>' + esc(t.colScen) + '</th><th class="num">' + esc(t.fliScenW) + '</th><th class="num">' + esc(t.fliScenPd) + '</th><th class="num">' + esc(t.fliScenLgd) + '</th><th class="num">' + esc(t.colEcl) + ' (' + esc(t.unit) + ')</th><th class="num">' + esc(t.colVsBase) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    }
    var el = document.querySelector('#rd-ifrs-host [data-fli-elast]');
    if (el) {
      var erows = (data.elasticities || []).map(function (x) {
        var tot = fliEcl(clamp(pd * x.pdMul, 0, 100), lgd, ead, eir, mat);
        return '<tr><td>' + esc(x.name) + '</td><td class="num">×' + esc(fmt(x.pdMul, 2)) + '</td><td class="num">' + esc(signed(tot - base, 1)) + '</td><td>' + esc(x.note) + '</td></tr>';
      }).join('');
      el.innerHTML = '<div class="if-subhead">' + esc(t.fliElastTitle) + '</div><div class="if-tbl-wrap"><table><thead><tr><th>' + esc(t.fliElastHead[0]) + '</th><th class="num">' + esc(t.fliElastHead[1]) + '</th><th class="num">' + esc(t.fliElastHead[2]) + '</th><th>' + esc(t.fliElastHead[3]) + '</th></tr></thead><tbody>' + erows + '</tbody></table></div>';
    }
  }

  function renderFli() {
    var t = T(), f = state.fli, data = state.data.fli;
    function varRow(v) {
      var dir = v.dir === '+' ? t.fliDirUp : v.dir === '-' ? t.fliDirDown : t.fliDirMix;
      var cell = function (val) { return (typeof val === 'string') ? '<td style="white-space:normal; min-width:130px">' + esc(val) + '</td>' : '<td class="num">' + esc(fmt(val, val % 1 === 0 ? 0 : 1)) + '</td>'; };
      return '<tr><td>' + esc(state.lang === 'ja' && v.name_ja ? v.name_ja : v.name) + '</td><td>' + esc(v.unit || '') + '</td>' +
        cell(v.base) + cell(v.up) + cell(v.down) +
        '<td>' + esc(dir) + '</td><td style="white-space:normal; min-width:150px">' + esc(v.anchor || '') + '</td></tr>';
    }
    var varTable = '<div class="if-tbl-wrap"><table><thead><tr>' + t.fliVarHead.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (data.variables || []).map(varRow).join('') + '</tbody></table></div>';
    var sc = state.ecl.scen;
    function scenRow(x) {
      var key = x.id === 'up' ? 'Up' : x.id === 'down' ? 'Down' : 'Base';
      return '<div class="if-scen-row"><div class="if-scen-name">' + esc(t['scen' + key]) + '</div>' +
        inpField(t.fliScenW, 'data-fli-scen="' + x.id + ':w"', x.w, '%') +
        inpField(t.fliScenPd, 'data-fli-scen="' + x.id + ':pdMul"', x.pdMul, '×') +
        inpField(t.fliScenLgd, 'data-fli-scen="' + x.id + ':lgdMul"', x.lgdMul, '×') + '</div>';
    }
    return '<section class="rd-card" aria-labelledby="if-fli-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-fli-title"><span class="rd-num">5</span>' + esc(t.fliTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.fliSub) + '</p></div></div>' +
        '<p class="rd-note-box" style="margin-top:0">' + esc(t.fliNote) + '</p>' +
        '<div class="if-subhead">' + esc(t.fliVarTitle) + '</div>' +
        varTable +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-fli-ecl-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-fli-ecl-t">' + esc(t.fliEclTitle) + '</h3></div></div>' +
        '<div class="if-in-grid">' + inpField(t.fliPd, 'data-fli="pd"', f.pd, '%') + inpField(t.fliLgd, 'data-fli="lgd"', f.lgd, '%') +
          inpField(t.fliEad, 'data-fli="ead"', f.ead, t.unit) + inpField(t.fliMat, 'data-fli="mat"', f.mat, t.unitYear) + '</div>' +
        '<div class="if-in-grid">' + inpField(t.fliEir, 'data-fli="eir"', f.eir, '%') + '<div></div><div></div><div></div></div>' +
        '<div class="if-subhead">' + esc(t.scenTitle) + '</div>' + scenRow(sc[0]) + scenRow(sc[1]) + scenRow(sc[2]) +
        '<div data-fli-out></div>' +
      '</section>' +
      '<section class="rd-card"><div data-fli-elast></div></section>' +
      accListHTML(data.cards || []);
  }

  /* =========================================================
     11. ⑥ Overlay & 감사·결산
     ========================================================= */
  function updateOverlay() {
    if (!state.host || !state.data) return;
    var t = T(), o = state.ov;
    var amt = Math.max(0, nval(o.exposure)) * Math.max(0, nval(o.rate)) / 100;
    var baseEcl = Math.max(0, nval(o.ecl));
    var out = document.querySelector('#rd-ifrs-host [data-ov-out]');
    if (!out) return;
    out.innerHTML = '<div class="if-kv">' +
      '<div><span>' + esc(t.ovAmt) + '</span><b>' + esc(fmtAmt(amt)) + esc(t.unit) + '</b></div>' +
      '<div><span>' + esc(t.ovShare) + '</span><b>' + esc(fmt(baseEcl > 0 ? amt / baseEcl * 100 : 0, 1)) + '%</b></div>' +
      '<div><span>' + esc(t.ovTotal) + '</span><b>' + esc(fmtAmt(baseEcl + amt)) + esc(t.unit) + '</b></div></div>';
  }

  function renderOverlay() {
    var t = T(), o = state.ov, data = state.data.overlay;
    var guidePanel =
      '<section class="rd-card" aria-labelledby="if-ov-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-ov-title"><span class="rd-num">6</span>' + esc(t.ovTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.ovSubT) + '</p></div></div>' +
        '<div class="if-subhead">' + esc(t.ovCalcTitle) + '</div>' +
        '<div class="if-in-grid3">' + inpField(t.ovExp, 'data-ov="exposure"', o.exposure, t.unit) + inpField(t.ovRate, 'data-ov="rate"', o.rate, '%') + inpField(t.ovBaseEcl, 'data-ov="ecl"', o.ecl, t.unit) + '</div>' +
        '<div data-ov-out></div>' +
        '<p class="if-mini-note">' + esc(t.ovCalcNote) + '</p>' +
      '</section>' +
      accListHTML(data.cards || []);

    var checkPanel =
      '<section class="rd-card" aria-labelledby="if-chk-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-chk-title">' + esc(t.chkTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.chkSub) + '</p></div></div>' +
        '<div data-chk-body></div>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-qa-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-qa-title">' + esc(t.qaTitle) + '</h3></div></div>' +
        '<dl class="if-qa">' + (data.qa || []).map(function (x) { return '<dt>' + esc(t.qaQ) + ' · ' + esc(x.q) + '</dt><dd>' + esc(t.qaA) + ' · ' + esc(x.a) + '</dd>'; }).join('') + '</dl>' +
      '</section>';

    return subSeg('data-ifrs-view', state.overlayView, { aria: t.segOverlay, items: [{ id: 'guide', label: t.ovSubGuide }, { id: 'check', label: t.ovSubCheck }] }) +
      '<div class="rd-subpanel" data-ifrs-subpanel="overlay:guide"' + (state.overlayView === 'guide' ? '' : ' hidden') + '>' + guidePanel + '</div>' +
      '<div class="rd-subpanel" data-ifrs-subpanel="overlay:check"' + (state.overlayView === 'check' ? '' : ' hidden') + '>' + checkPanel + '</div>';
  }

  function renderChecklist() {
    var host = state.host && state.host.querySelector('[data-chk-body]');
    if (!host || !state.data) return;
    var t = T(), groups = state.data.checklist.groups || [];
    var total = 0, done = 0;
    groups.forEach(function (g) { (g.items || []).forEach(function (it, i) { total++; if (state.checks[g.id + '-' + i]) done++; }); });
    var pctv = total ? Math.round(done / total * 100) : 0;
    var active = groups.filter(function (g) { return g.id === state.chkGroup; })[0] || groups[0];
    if (!active) { host.innerHTML = ''; return; }
    var gTotal = (active.items || []).length, gDone = 0;
    (active.items || []).forEach(function (it, i) { if (state.checks[active.id + '-' + i]) gDone++; });
    var chips = '<div class="rd-cat-chips" role="group" aria-label="' + esc(t.chkGroupAria) + '">' + groups.map(function (g) {
      var gd = 0, gt = (g.items || []).length;
      (g.items || []).forEach(function (it, i) { if (state.checks[g.id + '-' + i]) gd++; });
      var title = state.lang === 'ja' && g.title_ja ? g.title_ja : g.title;
      return '<button type="button" class="rd-chip" data-chk-group="' + esc(g.id) + '" aria-pressed="' + (g.id === active.id ? 'true' : 'false') + '">' + esc(title) + ' ' + gd + '/' + gt + '</button>';
    }).join('') + '</div>';
    var items = (active.items || []).map(function (it, i) {
      var id = active.id + '-' + i;
      var checked = !!state.checks[id];
      var label = (state.lang === 'ja' && it.text_ja) ? it.text_ja : it;
      if (typeof label !== 'string') label = it;
      return '<label class="rd-chk' + (checked ? ' done' : '') + '"><input type="checkbox" data-ifrs-chk="' + esc(id) + '"' + (checked ? ' checked' : '') + '><span>' + esc(label) + '</span></label>';
    }).join('');
    host.innerHTML =
      '<div class="rd-prog"><div class="rd-prog-head"><span>' + esc(t.chkOverall) + '</span><b>' + esc(tp(t.chkDone, { d: done, t: total })) + '</b></div>' +
      '<div class="rd-prog-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pctv + '"><i style="width:' + pctv + '%"></i></div></div>' +
      chips +
      '<div class="rd-check-head"><h4>' + esc(state.lang === 'ja' && active.title_ja ? active.title_ja : active.title) + ' <span>' + esc(tp(t.chkGroupDone, { d: gDone, t: gTotal })) + '</span></h4>' +
      '<p>' + esc(state.lang === 'ja' && active.freq_ja ? active.freq_ja : (active.freq || '')) + '</p>' +
      '<button type="button" class="rd-mini" data-chk-reset style="margin-left:auto">' + esc(t.chkReset) + '</button></div>' +
      '<div class="rd-chk-list">' + items + '</div>' +
      (state.lang === 'ja' ? '<p class="rd-note">' + esc(t.chkJaNote) + '</p>' : '');
  }

  /* =========================================================
     12. ⑦ IFRS Peer Monitor
     ========================================================= */
  function fmtCell(v, unit, dec) {
    if (v === null || v === undefined || !isFinite(v)) return T().pNone;
    return fmt(v, dec == null ? 2 : dec) + (unit || '');
  }

  function renderPeer() {
    var t = T(), d = state.data.peer;
    var comps = d.companies || [];
    var metricDefs = {
      stage2: { label: t.peerM2, get: function (c) { return c.stage2Ratio; }, unit: '%', dec: 2 },
      stage3: { label: t.peerM3, get: function (c) { return c.stage3Ratio; }, unit: '%', dec: 2 },
      cov: { label: t.peerMCov, get: function (c) { return c.cov ? c.cov.total : null; }, unit: '%', dec: 2 },
      allow: { label: t.peerMAllow, get: function (c) { return c.allow ? c.allow.total : null; }, unit: t.jo, dec: 2 },
      gross: { label: t.peerMGross, get: function (c) { return c.gross ? c.gross.total : null; }, unit: t.jo, dec: 2 }
    };
    var md = metricDefs[state.peerMetric] || metricDefs.stage2;
    var ranked = comps.map(function (c) { return { c: c, v: md.get(c) }; }).filter(function (x) { return x.v !== null && x.v !== undefined && isFinite(x.v); })
      .sort(function (a, b) { return b.v - a.v; });
    var maxV = ranked.length ? Math.max.apply(null, ranked.map(function (x) { return x.v; })) : 1;
    var rankHTML = ranked.map(function (x, i) {
      var w = maxV > 0 ? Math.max(2, x.v / maxV * 100) : 0;
      return '<div class="rd-peer-row' + (i === 0 ? ' top' : '') + '"><span class="rd-peer-rank">' + (i + 1) + '</span>' +
        '<span class="rd-peer-name">' + esc(state.lang === 'ja' && x.c.name_ja ? x.c.name_ja : x.c.name) + '<small>' + esc(x.c.scope || '') + '</small></span>' +
        '<span class="rd-peer-bar"><i style="width:' + w.toFixed(1) + '%"></i></span>' +
        '<span class="rd-peer-val">' + esc(fmtCell(x.v, md.unit, md.dec)) + '</span></div>';
    }).join('') || '<p class="rd-empty">' + esc(t.pNone) + '</p>';
    var missing = comps.filter(function (c) { var v = md.get(c); return v === null || v === undefined || !isFinite(v); });

    var chips = '<div class="rd-cat-chips" role="group" aria-label="' + esc(t.peerMetricAria) + '">' +
      Object.keys(metricDefs).map(function (k) { return '<button type="button" class="rd-chip" data-peer-metric="' + k + '" aria-pressed="' + (k === state.peerMetric ? 'true' : 'false') + '">' + esc(metricDefs[k].label) + '</button>'; }).join('') + '</div>';

    function grossRows() {
      return comps.map(function (c) {
        var g = c.gross || {};
        return [state.lang === 'ja' && c.name_ja ? c.name_ja : c.name, fmtCell(g.s1, '', 2), fmtCell(g.s2, '', 2), fmtCell(g.s3, '', 2), fmtCell(g.poci, '', 2), fmtCell(g.total, '', 2)]
          .map(function (v, i) { return i === 0 ? v : { html: esc(v), cls: 'num' }; });
      });
    }
    function allowRows() {
      return comps.map(function (c) {
        var a = c.allow || {};
        return [state.lang === 'ja' && c.name_ja ? c.name_ja : c.name, fmtCell(a.s1, '', 2), fmtCell(a.s2, '', 2), fmtCell(a.s3, '', 2), fmtCell(a.poci, '', 2), fmtCell(a.total, '', 2)]
          .map(function (v, i) { return i === 0 ? v : { html: esc(v), cls: 'num' }; });
      });
    }
    function ratioRows() {
      return comps.map(function (c) {
        var cov = c.cov || {};
        return [state.lang === 'ja' && c.name_ja ? c.name_ja : c.name,
          fmtCell(c.stage2Ratio, '%', 2), fmtCell(c.stage3Ratio, '%', 2),
          fmtCell(cov.s1, '%', 2), fmtCell(cov.s2, '%', 2), fmtCell(cov.s3, '%', 2), fmtCell(cov.total, '%', 2),
          fmtCell(c.creditCostAmt, '', 2), c.ccr === null || c.ccr === undefined ? t.pNone : fmt(c.ccr, 2) + '%'
        ].map(function (v, i) { return i === 0 ? v : { html: esc(v), cls: 'num' }; });
      });
    }
    function scenRows() {
      return comps.map(function (c) {
        var srcs = (c.src || []).map(function (s) { return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label) + '</a>'; }).join('<br>');
        return [state.lang === 'ja' && c.name_ja ? c.name_ja : c.name, c.scenario || t.pNone, c.overlayText || t.pNone, srcs || t.pNone]
          .map(function (v, i) { return i === 0 ? v : { html: i === 3 ? '<span class="if-src-list" style="margin:0">' + v + '</span>' : esc(v) }; });
      });
    }

    return '<section class="rd-card" aria-labelledby="if-peer-title">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-peer-title"><span class="rd-num">7</span>' + esc(t.peerTitle) + '</h3>' +
        '<p class="rd-sub">' + esc(t.peerSub) + '</p></div></div>' +
        '<p class="rd-note-box" style="margin-top:0">📌 ' + esc(d.published || '') + ' · ' + esc(d.asOf || '') + '</p>' +
        chips +
        '<div class="if-subhead">' + esc(tp(t.peerRankTitle, { m: md.label })) + '</div>' +
        '<div class="rd-peer-list">' + rankHTML + '</div>' +
        '<p class="if-rank-note">' + esc(t.peerRankNote) + (missing.length ? ' (' + esc(missing.map(function (c) { return state.lang === 'ja' && c.name_ja ? c.name_ja : c.name; }).join(', ')) + ': ' + esc(t.pNone) + ')' : '') + '</p>' +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-peer-gross-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-peer-gross-t">' + esc(t.peerGrossTitle) + '</h3></div></div>' +
        tableHTML([t.pColCo, t.pColS1, t.pColS2, t.pColS3, t.pColPoci, t.pColTot], grossRows()) +
        '<div class="rd-card-head" style="margin-top:16px"><div><h3 class="rd-h3">' + esc(t.peerAllowTitle) + '</h3></div></div>' +
        tableHTML([t.pColCo, t.pColS1, t.pColS2, t.pColS3, t.pColPoci, t.pColTot], allowRows()) +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-peer-ratio-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-peer-ratio-t">' + esc(t.peerRatioTitle) + '</h3></div></div>' +
        tableHTML([t.pColCo, t.pColR2, t.pColR3, t.pColC1, t.pColC2, t.pColC3, t.pColCT, t.pColCC, t.pColCcr], ratioRows()) +
        '<div class="rd-card-head" style="margin-top:16px"><div><h3 class="rd-h3">' + esc(t.peerScenTitle) + '</h3></div></div>' +
        tableHTML([t.pColCo, t.pColScen, t.pColOv, t.pColSrc], scenRows()) +
      '</section>' +
      '<section class="rd-card" aria-labelledby="if-peer-note-t">' +
        '<div class="rd-card-head"><div><h3 class="rd-h3" id="if-peer-note-t">' + esc(t.pNotesTitle) + '</h3></div></div>' +
        '<div class="rd-row"><p class="rd-note-box" style="margin-top:0">' + esc(d.scopeNote || '') + '</p></div>' +
        '<ul style="margin:8px 0 0; padding-left:18px">' + (d.notes || []).map(function (n) { return '<li style="font-size:13px; font-weight:600; color:var(--ink-2); line-height:1.65; margin:4px 0; word-break:keep-all">' + esc(n) + '</li>'; }).join('') + '</ul>' +
      '</section>';
  }

  /* =========================================================
     13. 셸 · 세그먼트 전환
     ========================================================= */
  function navSeg() {
    return state.navHost ? state.navHost.querySelector('.rd-seg') : null;
  }

  function buildShell() {
    var t = T();
    var nav = '<div class="rd-topnav">' +
        '<button type="button" class="rd-arrow rd-arrow-prev" data-sub-nav="prev" aria-label="' + esc(t.segPrevAria) + '" disabled>‹</button>' +
        '<div class="rd-topseg"><div class="rd-seg" role="group" aria-label="' + esc(t.segAria) + '">' +
          '<button type="button" data-ifrs-sub="stage">' + esc(t.segStage) + '</button>' +
          '<button type="button" data-ifrs-sub="ecl">' + esc(t.segEcl) + '</button>' +
          '<button type="button" data-ifrs-sub="bridge">' + esc(t.segBridge) + '</button>' +
          '<button type="button" data-ifrs-sub="dcf">' + esc(t.segDcf) + '</button>' +
          '<button type="button" data-ifrs-sub="fli">' + esc(t.segFli) + '</button>' +
          '<button type="button" data-ifrs-sub="overlay">' + esc(t.segOverlay) + '</button>' +
          '<button type="button" data-ifrs-sub="peer">' + esc(t.segPeer) + '</button>' +
        '</div></div>' +
        '<button type="button" class="rd-arrow rd-arrow-next" data-sub-nav="next" aria-label="' + esc(t.segNextAria) + '" disabled>›</button>' +
      '</div>' +
      '<div class="rd-dots" role="group" aria-label="' + esc(t.segAria) + '">' +
        SEGS.map(function (k) { return '<button type="button" data-ifrs-dot="' + k + '" aria-label="' + esc(t['seg' + k.charAt(0).toUpperCase() + k.slice(1)]) + '" aria-pressed="false"><i></i></button>'; }).join('') +
      '</div>';
    if (state.navHost) state.navHost.innerHTML = nav;
    if (!state.host) return;
    state.host.innerHTML =
      '<p class="if-meta">' + esc(t.metaLine) + '</p>' +
      SEGS.map(function (k) { return '<div class="rd-panel" data-ifrs-panel="' + k + '" hidden><section class="rd-card"><p class="if-loading">' + esc(t.loading) + '</p></section></div>'; }).join('') +
      '<p class="if-foot">' + esc(t.foot) + '</p>';
  }

  function renderAll() {
    if (!state.host || !state.data) return;
    var map = { stage: renderStage, ecl: renderEcl, bridge: renderBridge, dcf: renderDcf, fli: renderFli, overlay: renderOverlay, peer: renderPeer };
    SEGS.forEach(function (k) {
      var panel = state.host.querySelector('[data-ifrs-panel="' + k + '"]');
      if (panel) panel.innerHTML = map[k]();
    });
    renderChecklist();
    if (state.sub === 'ecl') { updateEcl(); }
    if (state.sub === 'bridge') { updateBridge(); }
    if (state.sub === 'dcf') { updateDcf(); }
    if (state.sub === 'fli') { updateFli(); }
    if (state.sub === 'overlay') { updateOverlay(); }
    applyIfrsSub(true);
  }

  function applyIfrsSub(noCenter) {
    if (!state.host) return;
    var t = T();
    if (state.navHost) {
      state.navHost.querySelectorAll('[data-ifrs-sub]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.ifrsSub === state.sub ? 'true' : 'false'); });
      state.navHost.querySelectorAll('[data-ifrs-dot]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.ifrsDot === state.sub ? 'true' : 'false'); });
    }
    state.host.querySelectorAll('[data-ifrs-panel]').forEach(function (p) { p.hidden = p.dataset.ifrsPanel !== state.sub; });
    if (state.data) {
      if (state.sub === 'ecl') updateEcl();
      if (state.sub === 'bridge') updateBridge();
      if (state.sub === 'dcf') updateDcf();
      if (state.sub === 'fli') updateFli();
      if (state.sub === 'overlay') updateOverlay();
    }
    if (!noCenter) centerIfrsSub(state.sub);
    var seg = navSeg();
    if (seg) { try { seg.dispatchEvent(new Event('scroll')); } catch (e) {} }
    void t;
  }

  function centerIfrsSub(val, smooth) {
    var seg = navSeg();
    if (!seg) return;
    var btn = seg.querySelector('[data-ifrs-sub="' + val + '"]');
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

  function applyView() {
    if (!state.host) return;
    state.host.querySelectorAll('[data-ifrs-subpanel]').forEach(function (p) {
      var parts = p.dataset.ifrsSubpanel.split(':');
      var seg = parts[0], view = parts[1];
      var cur = seg === 'stage' ? state.stageView : seg === 'ecl' ? state.eclView : state.overlayView;
      p.hidden = view !== cur;
    });
    state.host.querySelectorAll('[data-ifrs-view]').forEach(function (b) {
      // 각 세그먼트의 서브 버튼: 해당 패널 안에 있는 것만 맞춰 준다
      var panel = b.closest('[data-ifrs-panel]');
      if (!panel) return;
      var k = panel.dataset.ifrsPanel;
      var cur = k === 'stage' ? state.stageView : k === 'ecl' ? state.eclView : state.overlayView;
      b.setAttribute('aria-pressed', b.dataset.ifrsView === cur ? 'true' : 'false');
    });
  }

  /* =========================================================
     14. 데이터 · 마운트
     ========================================================= */
  function fetchData() {
    if (state.data) return Promise.resolve(state.data);
    if (state.dataPromise) return state.dataPromise;
    state.dataPromise = fetch('/risk-ifrs.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) { state.data = j; return j; })
      .catch(function (e) { state.dataPromise = null; throw e; });
    return state.dataPromise;
  }

  function loadChecks() {
    try {
      var o = JSON.parse(localStorage.getItem(LS_CHK) || '{}');
      state.checks = (o && typeof o === 'object') ? o : {};
    } catch (e) { state.checks = {}; }
  }
  function saveChecks() {
    try { localStorage.setItem(LS_CHK, JSON.stringify(state.checks)); } catch (e) {}
  }

  function applyBareData() {
    if (!state.host || !state.data) return;
    renderAll();
    applyView();
  }

  function mount(host, navHost) {
    if (!host) return;
    state.host = host;
    state.navHost = navHost || host.parentNode.querySelector('#rd-ifrs-nav');
    state.lang = isJa() ? 'ja' : 'ko';
    loadChecks();
    if (!state.br) {
      var p = state.data && state.data.bridge ? JSON.parse(JSON.stringify(state.data.bridge.presets.base)) : null;
      state.br = p;
    }
    injectCSS();
    buildShell();
    if (!host.dataset.ifrsBound) {
      host.addEventListener('click', onHostClick);
      host.addEventListener('input', onHostInput);
      host.addEventListener('change', onHostChange);
      host.dataset.ifrsBound = '1';
    }
    if (state.navHost && !state.navHost.dataset.ifrsBound) {
      state.navHost.addEventListener('click', onHostClick);
      state.navHost.dataset.ifrsBound = '1';
    }
    state.mounted = true;
    if (state.data) { applyBareData(); return; }
    state.dataError = false;
    fetchData().then(function (d) {
      if (!state.br) state.br = JSON.parse(JSON.stringify(d.bridge.presets.base));
      applyBareData();
      try { window.dispatchEvent(new Event('resize')); } catch (e) {}
    }).catch(function (err) {
      state.dataError = true;
      try { console.warn('risk ifrs mount failed:', err && err.stack ? err.stack : err); } catch (e) {}
      var t = T();
      host.innerHTML = '<section class="rd-card"><p class="rd-empty">' + esc(t.loadFail) + '</p>' +
        '<div class="rd-quiz-actions" style="justify-content:center"><button type="button" class="rd-btn ghost" data-ifrs-retry>' + esc(t.retry) + '</button></div></section>';
    });
  }

  /* =========================================================
     15. 이벤트
     ========================================================= */
  function onHostClick(e) {
    var b = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!b) return;

    if (b.dataset.ifrsSub || b.dataset.ifrsDot) {
      var next = b.dataset.ifrsSub || b.dataset.ifrsDot;
      if (SEGS.indexOf(next) < 0) return;
      state.sub = next;
      applyIfrsSub();
      return;
    }
    if (b.dataset.ifrsRetry !== undefined) {
      state.dataError = false; state.dataPromise = null;
      if (state.host) state.host.innerHTML = '<p class="if-loading">' + esc(T().loading) + '</p>';
      mount(state.host, state.navHost);
      return;
    }
    if (b.dataset.ifrsView !== undefined) {
      var panel = b.closest('[data-ifrs-panel]');
      var k = panel ? panel.dataset.ifrsPanel : state.sub;
      if (k === 'stage') state.stageView = b.dataset.ifrsView;
      else if (k === 'ecl') state.eclView = b.dataset.ifrsView;
      else if (k === 'overlay') state.overlayView = b.dataset.ifrsView;
      applyView();
      if (k === 'ecl') updateEcl();
      return;
    }
    if (b.dataset.acc !== undefined) {
      var id = b.dataset.acc;
      state.open[id] = !state.open[id];
      var box = b.closest('.rd-acc');
      if (box) {
        box.classList.toggle('open', !!state.open[id]);
        b.setAttribute('aria-expanded', state.open[id] ? 'true' : 'false');
      }
      return;
    }
    /* Stage 판단기 */
    if (b.dataset.stOverdue !== undefined) { state.stageSel.overdue = b.dataset.stOverdue; syncStageChips(); return; }
    if (b.dataset.stRating !== undefined) { state.stageSel.rating = b.dataset.stRating; syncStageChips(); return; }
    if (b.dataset.stQual !== undefined) { toggleArr(state.stageSel.qual, b.dataset.stQual); syncStageChips(); return; }
    if (b.dataset.stImp !== undefined) { toggleArr(state.stageSel.impair, b.dataset.stImp); syncStageChips(); return; }
    if (b.dataset.stPoci !== undefined) { state.stageSel.poci = b.dataset.stPoci === '1'; syncStageChips(); return; }
    /* ECL */
    if (b.dataset.eclTr12 !== undefined) { state.ecl.tr12 = nval(b.dataset.eclTr12); syncPressed(b); updateEcl(); return; }
    if (b.dataset.eclTr23 !== undefined) { state.ecl.tr23 = nval(b.dataset.eclTr23); syncPressed(b); updateEcl(); return; }
    /* Bridge 프리셋 */
    if (b.dataset.brPreset !== undefined) {
      var pre = state.data && state.data.bridge.presets[b.dataset.brPreset];
      if (pre) {
        state.br = JSON.parse(JSON.stringify(pre));
        var p = state.host.querySelector('[data-ifrs-panel="bridge"]');
        if (p) { p.innerHTML = renderBridge(); updateBridge(); }
      }
      return;
    }
    /* Peer 지표 */
    if (b.dataset.peerMetric !== undefined) {
      state.peerMetric = b.dataset.peerMetric;
      var pp = state.host.querySelector('[data-ifrs-panel="peer"]');
      if (pp) pp.innerHTML = renderPeer();
      return;
    }
    /* 체크리스트 */
    if (b.dataset.chkGroup !== undefined) { state.chkGroup = b.dataset.chkGroup; renderChecklist(); return; }
    if (b.dataset.chkReset !== undefined) { state.checks = {}; saveChecks(); renderChecklist(); return; }
  }

  function toggleArr(arr, v) {
    var i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1); else arr.push(v);
  }
  function syncPressed(btn) {
    var attr = btn.dataset.eclTr12 !== undefined ? 'data-ecl-tr12' : 'data-ecl-tr23';
    var cur = btn.dataset.eclTr12 !== undefined ? state.ecl.tr12 : state.ecl.tr23;
    var group = btn.parentNode;
    if (group) group.querySelectorAll('[' + attr + ']').forEach(function (x) { x.setAttribute('aria-pressed', nval(x.getAttribute(attr)) === cur ? 'true' : 'false'); });
  }

  function onHostInput(e) {
    var el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.ecl) {
      state.ecl[el.dataset.ecl] = el.value;
      updateEcl();
    } else if (el.dataset.eclScen) {
      var p = el.dataset.eclScen.split(':');
      var sc = state.ecl.scen.filter(function (x) { return x.id === p[0]; })[0];
      if (sc) { sc[p[1]] = el.value; updateEcl(); updateFli(); }
    } else if (el.dataset.br) {
      state.br[el.dataset.br] = el.value;
      updateBridge();
    } else if (el.dataset.dcf) {
      state.dcf[el.dataset.dcf] = el.value;
      updateDcf();
    } else if (el.dataset.dcfCf) {
      var q = el.dataset.dcfCf.split(':');
      var idx = Number(q[0]);
      if (q[1] === 't') state.dcf.cfT[idx] = el.value; else state.dcf.cfA[idx] = el.value;
      updateDcf();
    } else if (el.dataset.fli) {
      state.fli[el.dataset.fli] = el.value;
      updateFli();
    } else if (el.dataset.fliScen) {
      var p2 = el.dataset.fliScen.split(':');
      var sc2 = state.ecl.scen.filter(function (x) { return x.id === p2[0]; })[0];
      if (sc2) { sc2[p2[1]] = el.value; updateFli(); updateEcl(); }
    } else if (el.dataset.ov) {
      state.ov[el.dataset.ov] = el.value;
      updateOverlay();
    }
  }

  function onHostChange(e) {
    var el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.ifrsChk) {
      if (el.checked) state.checks[el.dataset.ifrsChk] = true; else delete state.checks[el.dataset.ifrsChk];
      saveChecks();
      renderChecklist();
    }
  }

  /* =========================================================
     16. 노출
     ========================================================= */
  /* CALC_REGIMES 확장 포인트용 IFRS 9 체계 정의 (RiskDesk.registerRegime('ifrs9', …)로 등록) */
  var REGIME = {
    standard: 'ifrs9',
    label: { ko: 'K-IFRS 1109호 기대신용손실', ja: 'K-IFRS 第1109号 期待信用損失' },
    note: 'IFRS Risk Desk 자체 엔진(Stage·ECL·DCF·Bridge)을 사용합니다.',
    rates: function () { return [0, 0, 0, 0, 0]; },
    computeBase: function () {
      return { b: [0, 0, 0, 0, 0], rates: [0, 0, 0, 0, 0], prov: [0, 0, 0, 0, 0], total: 0, npe: 0, sub: 0, overdue: 0, held: 0, minProv: 0, npl: 0, subRatio: 0, delinqRatio: 0, coverage: 0, holdVsMin: 0, gap: 0 };
    },
    cleanup: function () { return null; },
    target: function () { return null; },
    downgrade: function () { return null; }
  };

  window.RiskIFRS = {
    mount: mount,
    regime: REGIME,
    getState: function () { return state; },
    activate: function () {
      var host = document.getElementById('rd-ifrs-host');
      if (host && !state.mounted) mount(host, document.getElementById('rd-ifrs-nav'));
    }
  };
})();
