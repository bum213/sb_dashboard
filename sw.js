/* 모두의 저축은행 — Service Worker
 * 홈 화면 설치(PWA) 지원 + 평일 17시 자동 갱신 후에도 최신 HTML이 바로 보이도록
 * 화면(HTML) 요청은 Network-First, 아이콘·매니페스트는 Stale-While-Revalidate.
 * v2: 웹 푸시 알림 수신(push) · 알림 클릭 시 해당 화면 열기(notificationclick)
 * v3: 알림 클릭 추적(notificationclick → POST /api/push-click, keepalive)
 * v4: 시장현황 `새로고침` 글자 버튼 배포 — 이전에 캐시된 화면을 한 번 정리합니다.
 * v5: 관리자 페이지(/admin, /admin.html)와 /api/* 는 서비스워커가 가로채거나 캐시하지 않습니다.
 * v6: 알림 구독자 그룹('core')·관리자 그룹 관리·대상별 발송 배포 — 이전 캐시 화면을 정리합니다.
 * v7: PWA 앱 아이콘 배지 — 알림마다 고유 tag로 쌓아 안드로이드/One UI 숫자 배지(1,2,3…)를 올리고,
 *     iOS Badging API(setAppBadge/clearAppBadge)로 안 읽은 개수를 표시합니다. 앱을 확인하면 배지·알림을 지웁니다.
 * v8: 앱을 직접 열어 확인한 경우에도 서버 확인 집계 — 안 읽은 알림 id(unreadIds)를 IndexedDB 에 쌓아 두고
 *     앱 열기·포커스(CLEAR_BADGE) 시 /api/push-click(tag: 'app-open')으로 보고합니다.
 *     알림을 눌러 들어온 경우 클릭된 알림은 먼저 unreadIds 에서 빼 같은 클릭이 두 번 집계되지 않게 합니다.
 * v9: 대시보드를 이미 열어 둔 상태에서 푸시를 받으면 즉시 반영 —
 *     · 열려 있는 비-관리자 대시보드 창에 PUSH_RECEIVED 를 보내 index.html 이 1분 주기를 기다리지 않고
 *       동적 배너를 바로 다시 불러옵니다.
 *     · 그중 하나라도 사용자가 보고 있으면(visible 또는 focused) 알림은 그대로 띄우되,
 *       안 읽은 배지(incrementUnreadBadge·badgeAddId)를 건너뛰고 즉시 app-open 으로 확인 집계합니다.
 *       (unreadIds 에 넣지 않으므로 나중에 CLEAR_BADGE 가 같은 알림을 또 보고하지 않습니다.)
 *     · 열린 보이는 창이 없을 때만 기존처럼 안 읽은 배지·unreadIds 에 쌓습니다.
 * v10: 동적 배너 일본어 지원 — 배너의 일본어 필드(_ja)와 언어 전환(한국어↔日本語)에 맞춰
 *      긴급 배너·이슈 카드를 바로 다시 그립니다. 이전 캐시 화면을 정리합니다.
 * v11: 수신 탭 개편 — 12개월 정기예금 금리 순위 79개사 전체·한 줄 은행 선택(전체·상위 10개사·초기화)·
 *      행 클릭 시 1년 금리 추이 차트 모달. 이전 캐시 화면을 정리합니다.
 * v12: 수신 탭 상단의 은행 선택·KPI 카드(총수신·가중평균 공시 수신금리·12개월 정기예금 최고금리·요구불 비중)
 *      영역을 삭제해 12개월 정기예금 금리 순위 카드가 바로 시작되도록 정리. 이전 캐시 화면을 정리합니다.
 * v13: 건전성(Risk Desk) 탭 1차 추가 — 실무 계산기·규정 가이드를 별도 파일(risk-desk.js, risk-guide.json)로
 *      분리해 탭 진입 시에만 지연 로드합니다. 이 두 파일은 아이콘과 같은 Stale-While-Revalidate 로 캐시하고,
 *      버전이 올라가면 이전 캐시를 정리합니다.
 * v14: 건전성 탭 가독성 개선 — 실무 계산기 내부를 1. 등급별 잔액·KPI / 2. 시나리오·역산, 규정·판단 가이드 내부를
 *      A. 선택형 판단 내비게이터 / B. 감독규정·가이드 검색 서브 세그먼트로 분리해 하나씩만 표시합니다.
 *      2번 화면 상단에 현재 기준 한 줄 요약 배지(총여신·NPL·최저충당금)를 추가했습니다.
 * v15: 건전성 탭 2차 — ③ 경쟁사 비교(Peer Monitor) · ④ 업무 캘린더(Risk Calendar) · ⑤ 실무 아카데미(Risk Academy) 추가.
 *      상단 세그먼트를 1줄 가로 스크롤 필로 정리하고, 캘린더·아카데미 콘텐츠는 risk-phase2.json 으로 분리해
 *      해당 탭을 열 때만 불러옵니다(아이콘·risk-desk.js 와 같은 Stale-While-Revalidate 캐시).
 * v16: 홈 화면 설치·알림 유도 카드 — 요약 탭 상단에 알림 미구독자에게만 보이고, 안드로이드는
 *      beforeinstallprompt로 📲 앱으로 설치 버튼을, 아이폰 사파리는 공유(□↑)→홈 화면에 추가 안내를
 *      띄웁니다. 이미 알림을 켴 사용자·×로 닫은 사용자(localStorage)에게는 뜨지 않습니다.
 *      이전 캐시 화면을 정리합니다.
 * v17: 건전성 탭 3차 ① 리스크 레이더(Risk Radar) — 일간 건전성 브리핑·시장 지표·금융위/금감원 보도자료·
 *      PF/경공매/취약업종 동향 데이터를 risk-radar.json 으로 분리해 리스크 레이더 탭을 열 때만 지연 로드합니다.
 *      risk-radar.json 은 아이콘·risk-desk.js 와 같은 Stale-While-Revalidate 로 캐시하고,
 *      평일 17:00 자동 업데이트가 이 파일을 갱신합니다.
 * v18: 7탭 통합·다이어트 — 분석·시계열 / 재무·여신 / 이슈·규제를 서브 세그먼트 탭으로 합치고,
 *      출처·안내는 하단 푸터 '출처 및 유의사항' 모달로 이동, 건전성 탭은 5개 실무 도구로 슬림화
 *      (리스크 레이더의 일반 거시 지표 카드는 시장현황 탭과 중복되어 제외). 구 ?tab=timeseries·loans·regs·sources
 *      주소를 새 탭·서브·출처 모달로 연결합니다. 이전 캐시 화면을 정리합니다.
 * v19: 건전성 탭 IFRS Risk Desk(K-IFRS 제1109호·제1107호) — 히어로의 기준 체계 전환에서
 *      `📘 K-IFRS 9호·7호`를 선택할 때만 risk-ifrs.js·risk-ifrs.json 을 지연 로딩합니다.
 *      두 파일은 아이콘·risk-desk.js 와 같은 Stale-While-Revalidate 로 캐시하고, 이전 캐시 화면을 정리합니다.
 * v20: 일별 중복 제거 방문자 카운터 — index.html 이 하루 한 번 POST /api/visit(익명 visitorId·mode)을
 *      보내고 /admin 에 오늘·최근 7일 방문자 카드를 표시합니다. /api/* 는 기존대로 서비스워커가
 *      가로채거나 캐시하지 않고 네트워크로만 나갑니다. 이전 캐시 화면을 정리합니다.
 * v21: 준법감시(Compliance Intelligence) 1단계 MVP — 이슈·규제 탭을 이슈(이슈+배너)와 준법감시 탭으로 분리해
 *      총 8개 탭으로 재편했습니다. 준법감시 탭의 compliance-desk.js·compliance-data.json 은 탭 진입 시에만
 *      지연 로딩하며, 두 파일은 아이콘·risk-desk.js 와 같은 Stale-While-Revalidate 로 캐시합니다.
 *      구 ?tab=regs / #regs / ?tab=issues&sub=regs 주소는 준법감시 탭으로 연결됩니다. 이전 캐시 화면을 정리합니다.
 * v22: 준법감시 제재 상세 모달(#cd-modal-host)을 body 직계로 마운트해 모바일/iOS 화면 멈춤 현상 수정.
 * v23: 12-22 장 마감 반영 — 시장현황(코스피·코스닥·미국 증시·국채금리) 갱신, 12-22 이슈 4건
 *      (대부업 후속·SC제일은행 해킹·공동 AMC·중금리/건설업) 추가, 리스크 레이더·일정 보완. 이전 캐시 화면을 정리합니다.
 * v24: 준법감시 제재사례 수집 기간을 2020~2026년으로 확대(저축은행 85건, 연도별 추이 7개년)하고
 *      제재 0건 주요 은행(신한·DB·하나저축은행) 안내를 추가했습니다. panel.innerHTML 교체 시 스크롤 점프를
 *      preserveScroll로 막고, 법령 관계도 SVG에 핀치 줌·드래그 팬·휠 줌을 추가했습니다. 히어로 제목 한 줄 고정. 이전 캐시 화면을 정리합니다.
 * v25: 준법감시 탭 가독성 개편 — ① 종합 대시보드는 중복 통계 차트를 걷어내고 검색·KPI 4개·최근 제재 3건(전체 보기)·예정 규제 3건·
 *      규제·정책 동향 접힘 아코디언으로 줄였고, ⑤ 제재사례 분석은 검색·필터·목록을 맨 위로 올리고 통계는 접이식 카드로 정리했습니다.
 *      제재·검색 카드의 태그/조항 칩을 최대 2개(+N)로 줄이고 요약을 3줄로 제한했습니다. 이전 캐시 화면을 정리합니다.
 * v26: 준법감시 2단계 — ⑥ 업무별 교차 탐색(Cross-Law Explorer)·⑦ 금융위 법령해석·비조치의견서·⑧ 신·구 조문 비교.
 *      compliance-p2.js 와 compliance-phase2.json 은 2단계 메뉴를 처음 열 때만 지연 로딩하며,
 *      아이콘·compliance-desk.js 와 같은 Stale-While-Revalidate 로 캐시합니다. 이전 캐시 화면을 정리합니다.
 * v27: 시장현황 탭 기준금리 카드(미국 연준(Fed)·한국은행(BOK))를 누르면 열리는 ‘기준금리 5년 추이’ 모달 —
 *      2021-12 ~ 2026-12 계단형 SVG 차트(연준은 목표 범위 하단~상단 음영 밴드, 한은은 단일 실선), 날짜·금리·변동폭 툴팁,
 *      5년 최저·최고·현재 요약과 최근 결정 이력 표(최신순), 미국 연준 / 한국은행 / 한·미 동시 비교 탭. 이전 캐시 화면을 정리합니다.
 * v28: 기준금리 추이 모달 인터랙티브 개선 — 기간 프리셋(6개월·1년·2년·3년·5년 전체, 기본 2년), 차트 좌우 드래그 패닝,
 *      두 손가락 핀치·마우스 휠 줌(최소 3개월~최대 5년), 차트 아래 미니 타임라인 스크러버(구간 창 이동·양끝 핸들 조절),
 *      보고 있는 구간에 맞춘 X축 눈금(월/분기/연도)·Y축 범위·구간 최저·최고·시작/끝 라벨 실시간 재계산, JA 번역 추가. 이전 캐시 화면을 정리합니다.
 * v29: 서비스 이름을 '모두의 저축은행'으로 변경 — 타이틀·앱 이름·매니페스트·히어로 제목·설치/알림 안내·관리자 페이지·기본 푸시 제목.
 *      히어로 맨 위 왼쪽에 HOME 버튼 추가 — 어느 탭에서든(스크롤 중에도) 요약(overview) 탭 맨 위로 이동합니다. 이전 캐시 화면을 정리합니다.
 * v30: 건전성 → ④ 업무 캘린더 하위 메뉴 순서를 주요 금융·공시 일정(기본) → 업무 체크리스트 순으로 변경.
 * v31: HOME 버튼을 미니멀 SVG 아이콘·정돈된 버튼 스타일로 다듬고, 히어로 제목(모두의 저축은행) 크기를 키움.
 * v32: HOME 버튼에서 텍스트를 제거하고 집 모양 아이콘만 표시.
 * v33: 요약 탭 맨 아래(푸터 출처 및 유의사항 위)에 공유 바 추가 — 링크 복사(클립보드 + textarea 폴백),
 *      오프라인 파일 저장(원본 index.html + 지연 로딩 JS·JSON + 오늘 배너를 묶은 자기완결 HTML
 *      모두의저축은행-YYYY-MM-DD.html — file:// 에서도 모든 탭 동작). 버튼 아이콘은 미니멀 선형 SVG. 이전 캐시 화면을 정리합니다.
 * v34: iOS(아이폰 사파리·PWA)에서 오프라인 저장 시 'Pass에서 열기' 대신 네이티브 공유 시트(파일에 저장·AirDrop·메일)가
 *      바로 열리도록 오프라인 파일 저장을 navigator.share(file) 우선으로 변경. NotAllowedError(제스처 만료) 시
 *      파일을 보관하고 버튼을 '파일 저장 준비됨 (한 번 더 탭)'으로 바꿔 다음 탭에서 동기 호출, AbortError 는 조용히 복구.
 *      PC(Mac/Windows Chrome·Edge 등 canShare({files}) 미지원)는 기존 <a download> 1클릭 다운로드 유지. JA 번역 추가.
 *      요약 탭 맨 아래 공유 바 카드를 없애고 푸터 .foot-links(출처 및 유의사항 옆)에 같은 .foot-btn 톤의
 *      '링크'(링크 아이콘)·'다운로드'(다운로드 아이콘) 버튼으로 배치. 오프라인 저장본에서는 다운로드 버튼을 숨기고
 *      푸터에 '오프라인 저장본 · YYYY-MM-DD 기준' 배지를 표시합니다. 이전 캐시 화면을 정리합니다.
 * v35: 차트·숫자·카드·신호등 다이나믹 효과 — 막대·스택·워터폴 차트 성장(아래→위·왼→오), SVG 라인 드로잉,
 *      영역 페이드인, KPI·시장지수·건전성·준법감시·시뮬레이터 숫자 카운트업(0.44s 이내),
 *      게이지·산점도 점 이동/팝과 평균 눈금 슬라이드, 카드 호버 리프트·그림자, 상태 뱃지·신호등 은은한 발광.
 *      탭·서브탭·아코디언·모달·기간 프리셋·지표/은행/필터 변경 시마다 재생, prefers-reduced-motion 과 무관하게 항상 재생.
 *      드래그 팬·줌은 매 프레임 재생하지 않음. 오프라인 저장본에서도 동일 동작. 이전 캐시 화면을 정리합니다.
 * v36: 시장현황 국채금리 — 미국 국채 30년(5.41%, +4.0bp) 추가, 막대 눈금 3.0~5.6%로 확대.
 *      국채금리 5년 추이 모달(#yield-modal-bg) 추가 — 한국 국고채(3·5·10·30년, 한국은행 ECOS 월평균),
 *      미국 국채(2·10·30년, 미 재무부 월평균), 한·미 10년물 비교 탭, 기간 프리셋·드래그 팬·핀치/휠 줌·
 *      미니 타임라인 스크러버·툴팁, 차트 라인 드로잉 애니메이션(모달 열기·탭·프리셋·만기 토글 때만).
 *      JA 번역 추가. 터치 기기에서 탭할 때 카드가 축소(scale(.995))되며 화면이 흔들리던 @media (hover:none) 규칙을 없애고,
 *      카드 호버 리프트는 (hover:hover) and (pointer:fine)에서만 큰 컨테이너(.card·.rd-card·.cd-card·.p2-card)를 제외해 적용.
 *      애니메이션 엔진은 버튼·셀렉트·세그먼트/칩 줄에는 등장·팝 효과를 걸지 않음. 준법감시 ④ 조문 비교 '기준 조문' select 동작 수정.
 *      이전 캐시 화면을 정리합니다.
 * v37: 다중 선 차트 색상 대비 개선 — 국채금리 5년 추이 모달의 한국 국고채(3·5·10·30년)·미국 국채(2·10·30년)·한·미 10년물 비교,
 *      기준금리 5년 추이 모달(연준 파랑·한국은행 주황), 1년 금리 추이 모달(최고 우대금리 파랑·기본금리 주황), 시계열 탭(TS_COLORS)
 *      및 시장현황 국채금리 막대·범례를 서로 다른 색상 계열의 고대비 팔레트로 통일. 이전 캐시 화면을 정리합니다.
 * v38: 시장현황 1단계 금리·자금조달 분석 — 시장현황 탭 상단 하위 메뉴(시장현황 요약 · 금리 통합 추이 · 국고채 수익률 곡선 ·
 *      금리 스프레드). market-rates.js·market-rates.json 을 시장현황 탭 진입 시 1회 지연 로딩
 *      (SW는 Stale-While-Revalidate 캐시). 오프라인 저장본에 두 파일 내장. 국채금리 모달 만기 버튼 모바일 1줄 배치·
 *      만기 토글 즉시 반응(재애니메이션 제거). 이전 캐시 화면을 정리합니다.
 * v39: 수익률 곡선 장단기 판정 기준을 ±3bp 로 조정(1개월 10Y−3Y −3.9bp 판정 모순 제거), 수익률 곡선 모달의 iOS :hover 잔상·
 *      backdrop-filter 를 없애고 터치 동작을 정리.
 * v40: 수신 탭 2단계 금리비교·선행후행·포지셔닝 — 수신 탭 상단 하위 메뉴(정기예금 순위 · 은행·저축은행 비교 · 선행·후행 분석 ·
 *      수신 경쟁 포지셔닝). funding-desk.js·funding-data.json 을 수신 탭 진입 시 1회 지연 로딩(SW는 Stale-While-Revalidate 캐시).
 *      오프라인 저장본에 두 파일 내장. 이전 캐시 화면을 정리합니다.
 * v41: 재무·여신 탭 3단계 금리·경영지표 상관관계 / 시뮬레이터 금리 시나리오 연동 — 재무·여신 탭 상단 하위 메뉴에
 *      '금리·경영지표 상관' 추가(금리 8종 × 14개사 12개 경영지표·시차 0~4분기 피어슨/스피어만·산점도·오버레이·히트맵·순위표),
 *      기존 당기순이익 시뮬레이터에 금리 시나리오 연동 토글·전가율(DL K=6 실측 63.1%)·재설정 비중·규칙 기반 요약 카드.
 *      fin-rates.js·fin-rates.json 을 재무·여신 탭 진입 시 1회 지연 로딩(SW는 Stale-While-Revalidate 캐시).
 *      오프라인 저장본에 두 파일 내장. 이전 캐시 화면을 정리합니다.
 * v42: 12-23 08시 정기 업데이트 — 시장현황 미국 3대 지수·미 국채 12-22 마감(미 2년 4.85%·10년 5.02%·30년 5.41%),
 *      국고채 수익률 각주·D-day(D−35/D−21), 12개월 정기예금 금리 12-23 기준(스카이 4.00→3.95%, DEP79 기준일 12-23),
 *      이슈 4건(대부업 우수업체 선정 기준·3대 민생 프로젝트 금융 안심·중금리 생활안정대출·은행 대손충당금)과
 *      리스크 레이더·업무 캘린더 보완. 이전 캐시 화면을 정리합니다.
 * v43: 차트 툴팁·지표 표시 일괄 정리 — 모든 차트(시장현황 금리 통합 추이·수익률 곡선·스프레드,
 *      수신 탭 비교·선행후행·포지셔닝 맵, 재무·여신 상관 오버레이·산점도, 분석 시계열·산점도·점도표,
 *      기준금리·국채금리·1년 금리 모달)에서 마우스가 차트를 벗어나면 즉시 툴팁이 사라지고,
 *      터치·클릭으로 표시된 상태에서 같은 지점을 한 번 더 누르면 닫히는 토글 동작을 추가.
 *      차트 바깥 탭·탭/서브메뉴 전환·모달 닫기·스크롤 시에도 툴팁·십자선·하이라이트를 초기화합니다.
 *      이전 캐시 화면을 정리합니다.
 * v44: 시장현황 금리 통합 추이 — ① 지표 선택 카드를 차트 위로 올리고 그룹(정책금리·한국 국고채·미국 국채·단기시장·신용·수신)마다
 *      한 줄 배치(좁은 화면은 칩 줄만 가로 스크롤). ② 국채에 한국 국고채 30년(ECOS 817Y002)·미국 국채 30년
 *      (미 재무부 Daily Treasury Par Yield Curve, 일별) 추가, 지표 15종 → 17종. ③ 시장현황 요약의 규칙 기반 시장 브리핑 삭제.
 *      이전 캐시 화면을 정리합니다.
 * v45: 알림 받기 → '홈 화면에 추가' 안내 모달 — 홈 화면 앱(standalone)으로 열리지 않은 모바일 브라우저에서
 *      알림 받기를 누르면 '이 브라우저에서는 알림을 지원하지 않습니다' 토스트 대신 기기·브라우저별
 *      홈 화면에 추가 안내만 띄웁니다(아이폰 Safari: 공유 → 홈 화면에 추가 / 아이폰 Chrome·인앱: Safari로 열기·링크 복사 /
 *      안드로이드 Chrome·삼성인터넷: beforeinstallprompt 있으면 설치 창, 없으면 ⋮ → 홈 화면에 추가 /
 *      안드로이드 인앱: Chrome으로 열기 + ⋮ → 홈 화면에 추가). 이전 캐시 화면을 정리합니다.
 * v46: 수신 경쟁 포지셔닝 맵 선택 영역 정리 — 상단 컨트롤을 작은 캡션 위·컨트롤 아래의 폼 그리드로 재배치
 *      (모바일 2열 / PC 4열): X·Y·버블 크기 선택, 색 기준·기준선 세그먼트, 관심 은행(약칭), 시점,
 *      과거 분기 이동 경로 스위치. 중복 머리글·긴 설명을 줄이고 셀렉트에 화살표 표시,
 *      분기 시계열 없는 지표에서는 이동 경로 스위치도 비활성. 차트·툴팁·상세 모달·이동 경로 동작은 그대로.
 *      이전 캐시 화면을 정리합니다.
 * v47: 앱 직접 열기 확인 집계(app-open) 신뢰성 개선 — clearUnreadBadge 가 unreadIds 를 먼저 비운 뒤 보고하던 흐름을
 *      '서버 POST 성공 후에만 지우기'로 변경했습니다. 네트워크 오류·5xx 로 실패한 알림은 unreadIds 에 남겨 두어
 *      다음 포커스·visibilitychange·CLEAR_BADGE 때 다시 보고합니다(400/404 최종 응답만 지움).
 *      동시에 들어온 CLEAR_BADGE 는 하나만 실행(clearBadgeFlow)하고 알림 id 별 inFlightAppOpen 가드로 중복 보고를 막고, 서비스워커 fetch 의
 *      keepalive: true 를 제거했습니다(waitUntil 이 수명을 유지하므로 iOS WebKit 에서 keepalive fetch 가
 *      누락·실패할 수 있음). 이전 캐시 화면을 정리합니다.
 * v48: 12-23 17시 정기 업데이트 — 시장현황 국내 증시·국고채 12-23 마감(코스피 5,223.44 +0.97%·코스닥 740.53 −0.50%,
 *      국고 3년 3.463%·10년 3.660%·30년 3.862%, 미 증시·미 국채는 12-22 그대로), 비트코인 12-23 09:00 KST 일봉
 *      64,795,000원(+6.09%), 12개월 정기예금 금리 12-23 17시 기준(79개사 평균 최고 4.028%·기본 3.999%, 오후
 *      7개사 변동: DH 4.10→3.93·JT 4.10→4.05·우리 4.10→3.90·유안타 4.16→4.11·참 4.21→4.18·평택 4.20→4.21·
 *      한국투자 4.10→3.80, 스카이 4.00→3.95는 오전 반영), 이슈 4건(한국은행 금융안정보고서·부동산 PF 특별보고·
 *      기촉법 워크아웃 4년 연장·대부업 15곳 회계법인 실사·안전대부 중복담보)과 리스크 레이더·업무 캘린더 보완.
 *      이전 캐시 화면을 정리합니다.
 * v49: 12-24 08시 정기 업데이트 — 시장현황 미국장 12-23 마감 반영(S&P 500 7,378.44 +0.82%·나스닥 25,028.96 +1.14%·
 *      다우 50,106.46 +0.65%; 미 국채 2년 4.86%·10년 5.03%·30년 5.42%로 전 만기 1bp 상승), 국내 증시·국고채는 12-23 마감 유지,
 *      비트코인 12-23 09:00 KST 일봉 64,795,000원(+6.09%) 유지(09:00 이전 조회), D−34 FOMC·D−20 금통위, 12개월 정기예금 금리
 *      12-24 조회 시 79개사 변동 없음(평균 최고 4.028%·기본 3.999%, 일별 스냅샷 12-24 1건 추가), 이슈 6건 신규(한은 12월
 *      소비자동향조사·서민금융 고비용·대부업 3곳 4,000억·저축은행중앙회 IPS·중금리대출 금리상한 15.97%·대출 포트폴리오 재편)과
 *      리스크 레이더·업무 캘린더 보완. 이전 캐시 화면을 정리합니다.
 * v50: 12-24 17시 정기 업데이트 — 시장현황 국내 증시·국고채 12-24 마감(코스피 5,246.43 +0.44%·코스닥 737.23 −0.45%,
 *      국고 3년 3.456%·10년 3.642%·30년 3.853%, 미 증시·미 국채는 12-23 그대로), 비트코인 12-24 09:00 KST 일봉
 *      63,589,000원(−1.86%), 12개월 정기예금 금리 12-24 17시 기준(79개사 평균 최고 4.020%·기본 3.990%, 7개사 변동:
 *      CK 4.22→4.20·국제 4.20→4.00·다올 4.15→4.10·부림 4.23→4.15·상상인플러스 4.21→4.10·솔브레인 4.10→4.00·스마트 4.17→4.05),
 *      이슈 5건 신규(새도약기금 대부업권 간담회·한신평 저축은행 PF 정리펀드·은행연합회 5.9만명 유출·OK저축은행 843억
 *      채권 양수·JT친애 대표 내정)과 리스크 레이더·업무 캘린더 보완. 이전 캐시 화면을 정리합니다.
 * v51: 요청 탭·4대 신규 기능 — ① 기능·내용 요청 탭(작성·목록·상태 필터, /api/requests, /admin 관리 화면) 추가,
 *      ② 내 기준 저축은행 고정(localStorage) + 비슷한 자산 규모 피어 4개사 평균 대비 격차 요약 카드와 순위표·산점도·은행 카드 강조,
 *      ③ 재무·여신 탭 PF·연체 스트레스 테스트(14개사 추가 충당금·충격 후 BIS·규제 기준 여력),
 *      ④ 수신 탭 '오늘 금리 바뀐 곳' 스트립(최근 2영업일 스냅샷 비교),
 *      ⑤ 준법감시 ⑨ 업무별 자가점검(체크 항목 ↔ 공개 제재 85건 즉시 연결·상세 모달). 이전 캐시 화면을 정리합니다.
 * v52: 수신 탭 '오늘 금리 바뀐 곳' 시각화 개편 — 칩 나열을 1행 1은행 덤벨 화살표 차트로 바꾸고 변동폭 큰 순으로 정렬,
 *      공통 금리 좌표(상단 눈금·점선 가이드) 위에 기존금리 회색 점 → 바뀐금리 점(인하 파랑 #2563eb·인상 빨강 #dc2626)을
 *      방향 화살표로 잇고, 오른쪽에 `4.15 → 4.10% ▼0.05` 표시. 기본금리는 최고금리와 변동폭이 다를 때만 작게 보조 표기.
 *      헤더 기준일은 `12.23 → 12.24`·우측 `7개사 변동` 배지. 이전 캐시 화면을 정리합니다.
 * v53: 수신 탭 '오늘 금리 바뀐 곳' 덤벨 차트 보완형 — 각 행에 연한 회색 기준 레일(#e8eef5)을 깔고,
 *      기존·바뀐 금리 숫자를 점 바깥쪽(인하는 끝점 왼쪽·시작점 오른쪽, 인상은 반대)에 붙여 화살표와 한 시선에서 읽게 정리
 *      (좌우 64px 여백으로 끝단 숫자 잘림·근접 점 라벨 겹침 방지). 은행 행을 클릭·엔터·스페이스로 누르면
 *      해당 은행의 1년 금리 추이 모달이 열리도록 연동(role=button·tabindex·호버/터치 하이라이트·› 표시).
 *      이전 캐시 화면을 정리합니다.
 * v54: 내 기준 저축은행 전 화면 연동 — ① 기준 저축은행을 선택·변경·해제하거나 페이지 로드 시 localStorage 에서
 *      복원할 때 모든 탭의 14개사 은행 선택기(분석·시계열 3사 비교, 재무·여신 결산 시뮬레이터·금리 상관 분석 대상,
 *      수신 비교 칩·포지셔닝 관심 은행, 준법감시 제재 회사 필터)와 선택 상태(재무현황·여신·시계열·79개사 수신 칩)가
 *      기준 은행을 가리키게 하고 관련 차트·표를 다시 렌더링(해제 시 기본값 복원). ② 기준 은행 이름이 나오는 모든 화면
 *      (14개사 표·카드·순위 행·순위 모달·산점도 라벨·3사 비교·은행 상세 모달·1년 금리 모달·시계열 칩·그래프 범례·수치 표·
 *      79개사 수신 목록·오늘 금리 바뀐 곳·공시 평균 vs 최고금리·수신/여신 구조 막대·금리 변동·스냅샷 목록·포지셔닝 맵 라벨·
 *      PF·연체 스트레스 테스트 표·은행별 이슈·제재사례 카드·자가점검 결과·관계도 제재 노드·제재 상세 모달·툴팁)에서
 *      .is-my-bank 하이라이트(배경·테두리·굵은 글씨)와 '기준' 배지 적용. 은행 이름 정규화 헬퍼(normBankName)로
 *      저축은행 접미사·공백·대소문자·한글 별칭(에스비아이→교보SBI, 오케이→OK, 케이비→KB, 제이티→JT 등)을 정확 일치 비교.
 *      이전 캐시 화면을 정리합니다.
 * v55: 수신 탭 '오늘 금리 바뀐 곳' 접기·펼치기 — 헤더 전체를 토글 버튼(role=button·aria-expanded·엔터/스페이스)으로
 *      바꿔 기본은 접힌 상태로 두고, 누르면 덤벨 차트·행 목록(또는 0건 안내)이 펼쳐집니다. 오른쪽 끝 chevron 이
 *      상태를 표시하고, 오늘 바뀐 곳이 있으면 제목 옆에 빨간 NEW 배지를 붙입니다. 기준 은행 변경·탭 재진입처럼
 *      다시 렌더해도 사용자가 펼쳐 둔 상태를 유지합니다. 이전 캐시 화면을 정리합니다.
 * v56: 요약·분석의 '자산 규모가 비슷한 피어 4개사 평균 대비' 카드에 육각형 레이더 차트 추가 —
 *      기존 6개 지표(총자산·BIS비율·연체율·고정이하여신비율·12개월 정기예금 최고금리·ROA)를 6개 축으로 쓰고,
 *      14개사 최소~최대를 20~100 상대점수로 정규화(방향 통일: 바깥쪽 = 우위). 기준 은행(남색 실선·채움)과
 *      피어 4개사 평균(주황 점선)을 겹쳐 그리고, 축 호버·탭·키보드로 실제 값·피어 평균·차이 툴팁을 띄웁니다.
 *      데스크탑 2열(차트 옆 수치 카드)·모바일 1열(차트 아래 수치 카드) 반응형, 일본어 번역 포함.
 *      기준 은행 변경·해제 시 즉시 다시 그립니다. 이전 캐시 화면을 정리합니다.
 * v57: 피어 비교 육각형 레이더의 6번째 축을 '12개월 정기예금 최고금리'(기준일 2026-12-24 상품공시)에서
 *      '3분기 누적 당기순이익'(ytd, 2026.09.30 분기공시, 높을수록 우위)으로 교체 — 다른 5개 지표와 같은
 *      분기공시 기준으로 맞추고, 적자 은행은 음수(−153억원 등) 그대로 표시합니다. 차이·단위는 억원,
 *      20~100 상대점수 정규화는 14개사 최소(페퍼 −153)~최대(OK 2,330) 구간을 선형으로 씁니다.
 *      카드 하단 주석에서 정기예금 금리 문구를 빼고 '총자산·순이익·BIS·연체율·고정이하여신비율은
 *      2026.09.30 분기공시 기준'으로 정리, 일본어 번역 갱신. 이전 캐시 화면을 정리합니다.
 * v58: 은행 상세 모달의 「최근 동향·이슈」를 카드식으로 개편 — 기존 불릿 목록 대신 카드마다
 *      핵심 키워드 태그(1~3개)와 짧은 헤드라인(BANK_ISSUE_META)만 먼저 보여 주고, 카드 안
 *      [상세보기] 버튼(aria-expanded)을 누르면 그 카드 안에 points 원문이 펼쳐지며 문구가
 *      [접기]로 바뀝니다(카드별 독립 토글). 이슈 탭의 은행별 목록은 기존 그대로입니다.
 *      일본어 번역 추가. 이전 캐시 화면을 정리합니다.
 * v59: 순위 모달에서 은행 행을 누르면 은행 상세 모달을 바로 열지 않고, 그 행 바로 아래에
 *      핵심 키워드 태그와 짧은 헤드라인(BANK_ISSUE_META, 최대 4개)만 담은 인라인 요약 카드를
 *      먼저 펼칩니다(다른 행을 누르면 기존 카드는 닫힘, 같은 행을 다시 누르면 접힘).
 *      카드 아래 [상세보기 →]를 누르면 전체 은행 상세 모달이 열리고, 상세 모달의
 *      「최근 동향·이슈」는 v58처럼 접지 않고 원문까지 바로 보이도록 되돌렸습니다.
 *      일본어 번역 갱신. 이전 캐시 화면을 정리합니다.
 * v60: ① 건전성 악화 지표 문구 수정 — 한국투자저축은행·웰컴저축은행 요약 카드 헤드라인의
 *      '상위 10개사 중 최고'를 '상위 10개사 중 최하위'로 바로잡았습니다(일본어 번역 포함).
 *      ② 분석·시계열 탭 안 서브탭(순위·포지셔닝·3사 비교 ↔ 2년 분기 추이)을 눌렀을 때
 *      페이지가 맨 위로 튀던 문제 수정 — 서브탭 전환 시 현재 스크롤 위치를 그대로 유지합니다.
 *      이전 캐시 화면을 정리합니다.
 * v61: 육각형 피어 비교 카드(피어 4개사 평균 대비 격차 + 레이더) 단일화 — 요약 탭과 분석·시계열 탭에
 *      중복 노출되던 카드를 분석·시계열 탭(#ref-card-analysis)에만 남기고 요약 탭의 호스트·안내 문구에서
 *      피어 비교 언급을 뺐습니다(내 기준 저축은행 선택 바는 전 화면 동기화·강조를 위해 그대로 유지).
 *      일본어 번역 갱신. 이전 캐시 화면을 정리합니다.
 * v62: 내 기준 저축은행 칩을 선택(aria-pressed="true")했을 때 배경(var(--navy))과 글자색(var(--navy))이
 *      같아져 글씨가 보이지 않던 문제를 수정했습니다(.chip.is-my-bank[aria-pressed="true"] 글자색 #fff).
 *      이전 캐시 화면을 정리합니다.
 * v63: 12-25 08시 정기 업데이트 — 미국 증시 12-24 마감(S&P 500 7,430.93·나스닥 25,187.15·다우 50,539.15)과
 *      미 국채 12-24(2년 4.85%·10년 5.04%·30년 5.43%) 반영, D−33 FOMC·D−19 금통위, 청주저축은행 12개월 정기예금
 *      4.20→4.00%(79개사 평균 최고 4.017%) 반영, 신규 이슈 4건(CK저축은행 신용공여한도 위반 제재·대부업 중복담보
 *      5,574억·3분기 이자이익 6년 최저·NH저축은행 대표 내정), 준법감시 제재 86건(CK 제재 추가), 리스크 레이더 갱신.
 *      이전 캐시 화면을 정리합니다.
 * v64: 상단 탭의 '요청' 버튼을 빼고(상단 탭 8개) 푸터 [다운로드] 옆 [기능 요청] 버튼으로
 *      요청 화면(#view-requests)을 옮겼습니다. ?tab=requests·#requests 직접 진입 유지, 일본어 번역 갱신.
 *      이전 캐시 화면을 정리합니다.
 * v65: 이슈 카드 세부 내용의 출처 옆에 '원문 보기 ↗' 링크 — ISSUES 46건에 원문 URL 추가,
 *      .src-line flex/wrap 정돈, 일본어 '원문 보기' 번역 반영. 이전 캐시 화면을 정리합니다.
 * v66: 시장현황 「주요 증시」 카드 그리드에 원/달러 환율(USD/KRW) 카드 추가 —
 *      /api/market-quotes 에 usdkrw(네이버 금융 FX_USDKRW 하나은행 고시, 폴백 Yahoo KRW=X) 추가,
 *      새로고침 시 환율도 함께 갱신, 초기·폴백 값 1,333.90원(−4.60, −0.34%), 일본어 번역 반영.
 *      이전 캐시 화면을 정리합니다.
 * v67: 이슈 카드 세부 내용의 출처 옆 '인용 리포트 ↗' 링크 추가 — ISSUES 46건 중 외부 리포트·보고서·
 *      공식 문서 인용이 있는 11건(한신평 PF 리포트, 한은 금융안정보고서·PF 보고서·소비자동향조사,
 *      금융위 고시·비조치의견서, 금감원 보도자료·FISIS 통계, 저축은행중앙회 금융통계)에 reportUrl·
 *      reportLabel 연결, .issue-report-link 알약 스타일, 일본어 번역 반영. 이전 캐시 화면을 정리합니다.
 * v68: 스크롤 통합 검색 — 평소(맨 위)에는 숨겨져 있다가 .hero 를 지나 탭바(.tabbar)가 상단에 고정되면
 *      탭바 바로 아래 컴팩트 검색 박스가 나타납니다. 14개 저축은행(BANKS)·이슈(ISSUES)·금융당국 제재
 *      (compliance-data.json sanctions)·금융 용어(risk-phase2.json academy.terms)를 실시간 드롭다운(최대 12건,
 *      카테고리 뱃지)으로 찾고, 은행은 상세 모달, 이슈는 이슈 탭 카드 강조·스크롤, 제재는 준법감시 탭 제재
 *      상세 모달, 용어는 용어 모달로 연결합니다. 일본어 번역 반영, 이전 캐시 화면을 정리합니다.
 * v69: 스크롤 통합 검색 확장·커서 안정화·스마트 스크롤 —
 *      ① 검색 대상 확장: 79개사 수신금리(정기예금 상품·6/12/24/36개월), 재무·여신 지표·표·2년 시계열·스트레스,
 *         시장(지수·환율·기준금리·국채·금리 추이·수익률 곡선·스프레드), 건전성(규정·가이드·K-IFRS 9호·리스크 레이더·
 *         실무 사례·검사 체크리스트·업무 캘린더), 준법감시(법령·229개 조문·규제 동향·법령해석 41건·신·구 조문 18건·
 *         업무별 교차 탐색·자가점검 29개 항목), 긴급 이슈 배너·탭/섹션 바로가기. 최대 15건, 뱃지
 *         은행·수신금리·재무·여신·시장·건전성·이슈·제재·준법·용어·뉴스·메뉴. 결과 클릭 시 해당 탭·섹션으로 이동·강조.
 *      ② 커서 튐 수정: #sbsearch 의 transform(ssDrop) 애니메이션·backdrop-filter 제거(opacity 페이드만),
 *         sb-anim-engine MutationObserver 가 #sbsearch 내부 변경을 완전히 무시, 입력창 type=text(inputmode=search),
 *         한글 IME 조합 중에는 목록을 다시 그리지 않고 조합 종료 후 짧은 디바운스로 렌더, 입력 중에는
 *         syncTabbarH·표시 토글·결과 DOM 재사용(동일 HTML 이면 쓰지 않음).
 *      ③ 스마트 스크롤(Headroom): 탭바가 상단에 고정된 뒤에는 아래로 스크롤하면 검색창을 숨기고,
 *         위로 살짝 스크롤하면 나타납니다(누적 하향 >10px 숨김 · 상향 >8px 노출 · scrollY 경계 클램프 히스테리시스).
 *         입력창 포커스·드롭다운 열림 중에는 스크롤 방향과 무관하게 유지합니다. 일본어 번역 반영.
 * v70: 12-25 17시 정기 업데이트 — 비트코인 2026-12-25 09:00 KST 완료 일봉 66,164,000원(+4.05%)·
 *      USD 폴백 $49,834, 원/달러 폴백 1,337.00원(16:15 KST), 조회 시각 17:11 KST, 이슈 1건 추가
 *      (국가데이터처 개인사업자 부채 잠정 — 연체율 1.16%·비은행권 2.45%). 일본어 번역 반영.
 * v71: 최근 업데이트 NEW 배지 — KST 기준 오늘·어제(최근 2일) 갱신된 항목에 빨간 NEW pill 표시.
 *      이슈 카드(date) · 건전성 리스크 레이더 regulators(date)·sectorWatch(asOf) ·
 *      준법감시 제재사례(제재일·공개일·반영일 asOfDate)·규제 동향(date/shortDate).
 *      상단 탭바(이슈·수신·건전성·준법감시)에 최근 항목이 있으면 우측 상단 빨간 미니 점 표시
 *      (기존 '오늘 금리 바뀐 곳' NEW 배지는 유지). 일본어 아리아 라벨 반영.
 * v72: 탭 빨간 점 확인(읽음) 시 해제 — 탭별 최근 2일 항목 시그니처('개수-해시')를 계산해
 *      사용자가 그 탭을 열어 보면(switchTab·초기 ?tab= 진입·현재 활성 탭에 데이터 도착)
 *      localStorage 'sb_tab_seen_v1'에 { [tab]: 시그니처 }로 기록하고 빨간 점을 즉시 숨깁니다.
 *      이후 새 항목이 추가되어 시그니처가 저장값과 달라지면 다시 빨간 점이 나타납니다.
 *      카드 안 NEW pill(isRecentUpdate)은 기존처럼 오늘·어제 동안 유지됩니다.
 * v73: 79개사 전체 확장 — 14개사 한정 영역(요약·재무·여신·분석·시계열·시뮬레이터·기준 은행)을 79개사 전체로
 *      넓히고 banks79-data.json(지연 로드·Stale-While-Revalidate 캐시)을 추가했습니다.
 *      순위·분포 차트는 Top 15 + 내 기준 은행을 기본으로 하고 전체 79·대형·중형·소형으로 전환합니다.
 * v74: 내 기준 저축은행 UI 정리 — '빠른 선택' 칩과 별도 '🔍 79개사 검색' 버튼을 없애고,
 *      내 기준 저축은행 선택 박스(▾)를 누르면 맨 위 검색창이 있는 79개사 선택 모달이 바로 열립니다.
 *      모달 상단에 '선택 안 함 (해제)'를 두고, 일본어 문구(未選択·未選択（解除）)를 반영했습니다.
 * v75: 통합 검색창 슬림·깔끔 개선 — 스크롤 통합 검색(#sbsearch)을 알약형 34px 입력·상하 4px 여백·
 *      560px 중앙 정렬·1px 얕은 테두리·15px 돋보기·22px ✕ 버튼으로 축소했습니다(v69 커서 안정화 규칙 유지).
 *      79개사 검색 모달 입력창도 알약형 슬림(34px·16px 글씨)으로 다듬고, 목록 항목에서 '총자산' 수치를
 *      제거해 은행 이름만 표시합니다. 통합 검색 은행 항목 부제의 빈 계열 표시('대형 ·')도 정리했습니다.
 * v76: 데이터에 질문하기 — 푸터 [요청] 옆에 [💬 질문하기] 버튼을 두고, 데스크톱 우측 드로어·모바일 바텀시트에서
 *      대시보드 내장 데이터(79개사 공시·정기예금 금리·제재·이슈·용어·시장금리)만으로 질문에 답합니다.
 *      외부 LLM·외부 API 호출은 0건이며, 추천 질문 칩·요약 수치 표·미니 막대/추이 차트를 함께 보여 줍니다.
 * v77: 드로어 부제에서 '외부 AI 호출 없음' 문구를 빼고(일본어 번역도 함께), 모바일 푸터의 [링크] [다운로드]
 *      [기능 요청] [💬 질문하기] 4개 버튼을 한 줄로 컴팩트하게 모읍니다(오프라인 저장본은 남은 3개가 한 줄·가운데 정렬).
 *      [💬 질문하기] 버튼은 대시보드 블루 톤의 은은한 포인트 배경·테두리·글씨로 살짝 강조합니다.
 * v78: '데이터에 질문하기' 확장 — 충당금 분류·적립률(제36조·제38조, 별표 7), 부동산 PF 사업성 평가 4단계·PF 적립률,
 *      K-IFRS 9 Stage 1·2·3·PD/LGD/ECL, 다중채무자 가산, 회수예상가액, 만기연장·채권재조정, 대손준비금,
 *      은행별 대손충당금적립비율(FISIS 시계열)까지 규정·수치 질문에 답합니다(risk-guide.json 지연 로드).
 *      준법감시 탭 데이터도 질문에 연결 — 법령·조문 229개 검색(금소법 설명의무, 상호저축은행법 영업구역 등),
 *      법령해석·비조치의견서 41건, 금감원 제재 유형별 통계·사례 86건, 규제·개정 10·18건, 업무별 자가점검 5개 영역
 *      (compliance-data.json · compliance-phase2.json · compliance-desk.js 자가점검을 질문 시 지연 로드).
 *      추천 질문 칩에 '충당금 분류 기준?', '금소법 설명의무 조문은?' 2개를 추가하고 도움말 표를 보강했습니다.
 * v79: 이슈·요청 목록 '최신 5건 + 더 보기·접기' — 이슈 탭 업권·은행별 주요 이슈(47건)를 최신 날짜순으로 정렬해 기본 5건만
 *      보여 주고 [더 보기 (+N건)]로 5건씩 펼치며 [접기]로 다시 5건으로 접습니다. 카테고리 칩 옆에 월별 필터(전체·2026.12…)를
 *      두어 카테고리와 AND 로 걸러지고 표시/전체 건수를 보여 줍니다. 요청 목록(10건)도 상태 필터 옆 월별 셀렉트와 함께
 *      최신 5건 + 더 보기·접기로 정리했습니다. 통합 검색으로 숨겨진 이슈 카드로 이동할 때 필터를 초기화하고 그 위치까지
 *      표시 개수를 늘린 뒤 ss-hit 로 스크롤합니다. 일본어 번역(월별·월별 필터·최신 5건부터 등) 반영.
 * v80: 질문하기 시장현황 데이터 연동 — 시장현황 탭 전체(기준금리 한은·연준·한미 금리차, 국고채 1·2·3·5·10·20·30·50년과
 *      미국 국채 30년, 수익률 곡선, 장단기·정책·신용 스프레드, CD 91일·CP 91일·KOFR, 은행채 AAA·회사채 AA-/BBB-,
 *      월별 은행·저축은행 12개월 정기예금과 업권 금리차, 원/달러 환율, 주요 증시·비트코인, 연준 점도표·K점도표)을
 *      질문으로 물어보면 최신 수치·전일/전월 대비 변동·최근 추이 미니 차트·기준일·출처 각주로 답합니다.
 *      market-rates.json·fin-rates.json은 질문 시 자동 지연 로드하고, 화면에 그려진 시장현황 값(환율·증시 카드·국채금리·
 *      점도표)은 같은 화면에서 읽어 오프라인 저장본에서도 동작합니다. 추천 칩 '시장금리·환율 현황은?' 추가, 도움말 보강.
 * v81: 주요 증시 추이 모달 — 시장현황 › 주요 증시 7개 카드(코스피·코스닥·S&P 500·나스닥·다우·비트코인·원/달러 환율)를
 *      누르면 최근 1개월·3개월·1년 일별 종가 추이 차트 모달이 열립니다. /api/market-quotes?history=1&symbol=…&range=…
 *      (네이버 금융 일별 시세·환율, 업비트 일봉, 실패 시 Yahoo Finance 폴백 · CDN 5분 캐시)로 그리고,
 *      현재가·기간 최고/최저/변동률 요약, 마우스 호버·모바일 탭·키보드 툴팁, 로딩·실패 재시도·오프라인 안내,
 *      일본어 번역을 포함합니다. 카드에는 '📈 추이 보기 ›' 힌트와 role=button·tabindex 를 넣었습니다.
 * v82: 주요 증시 추이 버튼 위치 통일·속도 개선 — ① 시장현황 주요 증시 7개 카드(.mkt)와 기준금리 카드(.rc-card)를
 *      flex column 으로 바꾸고 '📈 추이 보기 ›' 배지(.mkt-more·.rc-more)를 margin-top:auto 로 카드 맨 아래 오른쪽에
 *      같은 높이로 정렬(비트코인 카드의 ≈$ 줄·기준 시각 줄바꿈 차이로 생기던 위아래 어긋남 해소).
 *      ② 추이 모달은 1년(1y) 시계열 하나를 받아 클라이언트에서 1개월·3개월 points·summary 를 서버와 같은 기준으로
 *      잘라 MEM[symbol|1m]·[symbol|3m]·[symbol|1y] 를 한 번에 채우고, 시장현황 탭이 열리면(또는 주요 증시 시세 로드가
 *      끝나면, 새로고침 시에는 다시) 7개 지표 1y 를 백그라운드로 미리 받아 둡니다(동시성 3, requestIdleCallback).
 *      ③ api/market-quotes.js history=1 응답: HISTORY_TTL 15분, Cache-Control public, s-maxage=1800,
 *      stale-while-revalidate=3600.
 * v83: 매일 아침 8시 '저축은행 업권 특화 브리핑' & 단톡방 공유·카드뉴스 — 이슈 탭 상단(#briefing)에
 *      daily-briefing.json(한국어·일본어)으로 그리는 업권 브리핑 카드 1개를 추가했습니다.
 *      · [공유] 아이콘 버튼 1개: ① 단톡방용 요약 3줄+대시보드 새 소식+핵심 지표+딥링크를 클립보드에 즉시 복사
 *        ② 카드뉴스 PNG(1080×1350)를 캔버스로 생성 → navigator.share({files:[png], title, text})
 *        · 미지원(PC 등) 또는 오류: PNG 다운로드 + 미리보기 모달 + 토스트
 *      · 딥링크 ?tab=issues#briefing / #briefing → 이슈 탭 활성화 + #briefing 스크롤
 *      · 통합 검색 '업권 브리핑 / 카드뉴스' 바로가기, 일본어 카드·버튼·토스트·카드뉴스, 오프라인 HTML 인라인 포함
 *      · /daily-briefing.json 은 네트워크 우선(실패 시 캐시)으로 매일 새 브리핑을 바로 받습니다.
 * v84: 업권 실무 브리핑 개편 — `새로워진 대시보드`(dashboardUpdate)를 카드·공유 문구·카드뉴스에서 완전히 빼고
 *      업권 실무자용 4섹션으로 재구성했습니다. ① 수신·금리(12개월 정기예금 금리 변동 저축은행·인상/인하폭,
 *      79개사 평균 4.017%·TOP 3, 시중은행 18개사 평균 대비 스프레드 +0.11%p·ECOS 10월 +0.13%p)
 *      ② 조달·시장(국고채 3·30년, 미국채 10·30년, CD 91일, 원/달러 환율, S&P 500·나스닥, 비트코인 9개 3×3 지표 박스 + 기준 시각)
 *      ③ 감독·제재(금감원 제재 공개·금융위 입법예고 핵심) ④ 업권 핵심 이슈(기사 1건 요약·원문 링크).
 *      📅 오늘 일정(todaySchedule)은 값이 있을 때만 표시하고 없으면 화면에서 숨깁니다(일본어 *_ja 포함).
 *      공유 아이콘 버튼 1개(단톡방 요약+딥링크 즉시 복사 + 카드뉴스 PNG 1080×1350·공유 시트/미리보기 모달)는 유지,
 *      카드뉴스도 4섹션+오늘 일정+3×3 그리드로 다시 그립니다. 오프라인 단일 HTML·통합 검색·딥링크 유지.
 * v85: 단톡방 공유 텍스트를 핵심 5~6줄 요약으로 개편 — 제목(MM.DD), 오늘 일정(괄호·대시 뒤 부연 생략),
 *      79개사 평균·금리 변동(1개사면 약칭·변동폭), 핵심 시장 3개(국고3년·환율·나스닥), 감독·제재 키워드,
 *      업권 핵심 이슈 제목(50자 말줄임), CTA·딥링크. 카드 UI·카드뉴스 PNG는 그대로 유지.
 * v86: 업권 브리핑 차트·키워드 개편 — 글자를 줄이고 차트·그래프와 핵심 키워드 중심으로 다시 짰습니다.
 *      · ① 수신·금리: 핵심 배지 2개(변동·시중은행 대비) + 수신금리 비교 가로 막대 5행(SVG/Canvas —
 *        TOP 3 · 저축은행 평균(79) · 시중은행 평균(18), min~max 눈금으로 격차 강조)
 *      · ② 조달·시장: 한·미 국채 금리 비교 막대 4개(국고 3·30년 / 미 10·30년 + 등락 bp) + 핵심 5타일
 *        (CD 91일·원/달러·S&P 500·나스닥·비트코인, 1~2줄 그리드) + 짧은 각주
 *      · ③ 감독·제재: 긴 문단 제거 — [제재]/[규제] 배지 + 핵심 키워드 1줄(최대 2줄)
 *      · ④ 업권 핵심 이슈: 헤드라인 + 키워드 칩(#…, issue.keywords) + 1줄 요약 + 원문 보기 ↗
 *      · daily-briefing.json 텍스트 다이어트(한·국어 *_ja 모두 1줄 키워드, issue.keywords/keywords_ja 추가)
 *      · 공유 텍스트: 맨 끝 CTA 문구를 없애고 '모두의 저축은행'(JA みんなの貯蓄銀行) + 딥링크만 출력
 *      · PNG 카드뉴스(1080×1350): 같은 차트·키워드 4섹션 + 푸터 '모두의 저축은행 · sbdashboard-black.vercel.app'
 * v87: 업권 브리핑 공유 텍스트를 서비스 이름 + 딥링크 2줄만 남기고 요약 6줄 삭제
 *      ('모두의 저축은행' / 'みんなの貯蓄銀行' + https://sbdashboard-black.vercel.app/?tab=issues#briefing).
 *      카드 UI·카드뉴스 PNG(1080×1350)·daily-briefing.json은 v86 그대로, 토스트 문구를 '링크가 복사되었어요!'로.
 * v88: 업권 브리핑 공유 버튼에 카카오 JavaScript SDK(Kakao.Share) 연동 — 카카오톡 공유 시
 *      1080×1350 카드뉴스 이미지 + [모두의 저축은행 보기] 버튼이 한 말풍선으로 전송.
 *      · <head> 에 Kakao JS SDK v2.7.4(defer, crossorigin) 로드 — typeof Kakao 가드, isInitialized() 체크 후 init.
 *      · 브리핑 로드·언어 전환 시 buildCardCanvas() → canvasToFile() → Kakao.Share.uploadImage 로
 *        카카오 CDN URL(state.kakaoImg[ko|ja])을 백그라운드 프리페치(실패는 조용히 무시, 클릭 시 재시도).
 *      · 공유 클릭: 캐시된 URL 이 있으면 동기적으로 즉시 Kakao.Share.sendDefault(objectType 'feed',
 *        제목 '오늘의 저축은행 업권 브리핑 (MM.DD)', 설명 '79개사 수신금리 · 국채·환율 · 감독제재 · 핵심이슈',
 *        imageWidth 1080·imageHeight 1350, 딥링크 ?tab=issues#briefing, 버튼 '모두의 저축은행 보기'/JA 번역).
 *        없으면 uploadImage 후 호출. 카카오 공유는 말풍선에 링크가 내장되므로 클립보드는 복사하지 않음(성공 토스트만).
 *      · 카카오 SDK 없음(오프라인·차단)·업로드/호출 실패 시 기존 폴백(링크 복사 + navigator.share / PNG 미리보기 모달).
 *      · 오프라인 저장본(HTML)은 카카오 SDK 스크립트 태그를 빼고 묶음.
 * v89: 업권 브리핑 딥링크(?tab=issues#briefing) 스크롤 고정 — 카카오톡 공유 링크로 열면 긴급 이슈(#urgent-issues)에
 *      머무르던 문제 수정. /api/banner(동적 긴급 이슈 카드)가 늦게 DOM에 들어오며 #briefing 이 아래로 밀리는데,
 *      기존 settleBriefScroll(약 1.1초)이 끝난 뒤라 보정이 안 됐음.
 *      · scrollToBriefing(instant) 는 ScrollToOptions({behavior:'instant'}) 대신 window.scrollTo(0, y) 로 직접 이동
 *        (iOS·카카오 인앱 구형 WebView 호환, html{scroll-behavior:smooth} 는 잠시 auto 로 두고 복원).
 *      · 딥링크(window.__sbBriefDeepLink) 진입 시 사용자가 직접 터치·휠·포인터·키 입력을 하기 전까지(최대 6초)
 *        #urgent-issues · #urgent-banner · #sb-daily-briefing · body 를 MutationObserver·ResizeObserver 로 감시하고
 *        250ms 간격 확인을 더해 #briefing 상단이 .tabbar 바로 아래(+10px)에 오도록 즉시 재정렬, 사용자 조작 시 즉시 해제.
 * v90: 새 창 딥링크 보강 — 카카오톡 인앱 브라우저의 '새 창으로 열기'(Safari)로 열었을 때도
 *      업권 브리핑(#briefing)으로 바로 이동하도록 보강.
 *      · 쿼리 파라미터 ?tab=briefing 또는 ?go=briefing(예: ?tab=issues&go=briefing)도 __sbBriefDeepLink 로 인정
 *        → 해시가 없거나 잘려도 이슈 탭 + #briefing 스크롤이 동작.
 *      · syncTabUrl(): 이슈 탭 && __sbBriefDeepLink 이면 주소 해시를 #issues 로 덮어쓰지 않고 #briefing 유지
 *        (초기 진입 직후 주소가 #issues 로 바뀌어 새 창으로 넘길 때 #briefing 이 사라지던 문제). 다른 탭으로 이동하면 해제.
 *      · DEEP_LINK_FALLBACK · daily-briefing.json deepLink = https://sbdashboard-black.vercel.app/?tab=issues&go=briefing#briefing
 * v91: 업권 브리핑 공유용 카드뉴스 PNG(1080×1350 Canvas)를 티저형(큰 글씨 3카드)으로 개편 —
 *      · 다크 네이비 그라데이션 배경 + 우상단 블루·좌하단 그린 글로우, 상단 알약 배지 '☀️ 오늘의 업권 브리핑' + 기준 시각(d.updatedAt 기반).
 *      · 브랜드 '모두의 저축은행' + 확정 제목 2줄('한눈에 보는' / '출근길 체크', 일본어 'ひと目でわかる' / '朝の業界チェック').
 *      · 핵심 3카드(① 수신·금리 ② 조달·시장 ③ 감독·핵심 이슈) + 하단 CTA '79개사 금리·차트·원문 바로 보기 →'.
 *      · 문구는 daily-briefing.json 기존 필드에서 동적 생성하며, 선택 필드 teaser(c1Main·c1Sub·c2Main·c2Sub·c3Main·c3Sub·title1·title2·updatedAt, *_ja)가 있으면 우선 사용.
 *      · 텍스트 폭은 ctx.measureText 기반 크기 축소·2줄 줄바꿈·말줄임으로 카드 밖으로 넘치지 않게 보호(넘치면 전체 비율을 줄여 맞춤).
 *      · Kakao.Share.uploadImage 로 올라가는 PNG 와 폴백 미리보기 모달·다운로드 PNG 모두 이 티저형 이미지. 웹 카드(#briefing) 안의 차트·표 UI 는 그대로 유지.
 * v92: 🔥 요즘 왜 이슈? + 큰 글씨 티저 v92 —
 *      · 카드뉴스 PNG(1080×1350)를 '큰 글씨 우선'으로 재설계: 상단 헤더 컴팩트(☀️ 오늘의 업권 브리핑 + 12.27 08:00),
 *        히어로 제목 62px('한눈에 보는' / '출근길 체크'), 핵심 3카드 1줄 56→46px 자동 조절(46px 에서도 길면 2줄),
 *        보조줄 27px, 3번 카드와 CTA 사이 레드·오렌지 '🔥 요즘 왜 이슈?' 배너(배지 29px + 주제 46→40px),
 *        하단 CTA 40px '전체 차트·원문 바로 보기 →'. 일본어 모드 동일. 카드 오른쪽에 10px 안전 여백.
 *      · 이슈 탭 #briefing 바로 아래 '🔥 요즘 왜 이슈?' 팩트 브리핑 카드(#hot-issue) 추가 —
 *        daily-briefing.json hotIssue 객체(한국어 + *_ja)로 ① 왜 이슈가 됐나(배경 + 소추 6사유 칩) ② 현재까지 경과
 *        (타임라인 4 + 각 측 공식 입장 + 결정 요건) + 출처 링크를 렌더. hotIssue 가 없으면 섹션을 숨깁니다.
 *      · 첫 주제: 조희대 대법원장 탄핵심판(2026-12-27 23:00 기준) — 12·10 국회 가결, 12·29 헌재 첫 변론준비기일.
 *      · 카드뉴스 배너 주제는 hotIssue.teaser/_ja 에서 동적 생성.
 * v93: 티저 이미지 하단 버튼 제거 +
 *      · 카드뉴스 PNG(1080×1350)에서 하단 파란 CTA 바('전체 차트·원문 바로 보기 →' / JA '全体チャート・原文を見る →') 제거.
 *        카톡 말풍선에는 이미지 바로 아래 [모두의 저축은행 보기] 버튼이 붙어 중복(눌리지 않는 가짜 버튼처럼 보임).
 *      · 그로 생긴 하단 여유(~110px)를 핵심 3카드·🔥 요즘 왜 이슈? 배너의 간격과 여백에 배분(카드 안쪽 여백·카드 간격·
 *        배너 간격 확대, 남는 만큼 세로 가운데 정렬)하고, 카드 핵심 글씨 56→60px급(60→50px 자동 조절),
 *        🔥 배너 주제 46→50px급(50→44px), 보조줄 27→28px 로 키움(measureText 넘침 방지 안전장치 유지). JA·hotIssue 없음 동일.
 *      · Kakao share 템플릿(buildKakaoTemplate): content.description 삭제, content.title 도 제거 — [모두의 저축은행 보기] 버튼 위
 *        설명줄 없이 이미지 + 버튼만 전송(카카오 템플릿 검증 API 200 OK · sharer.kakao.com/picker/link 302 short_key 확인).
 * v94: 🔥 요즘 왜 이슈? 접기·요약 — 이슈 탭 #hot-issue 를 기본 접힘 아코디언으로 개편하고 내용을 핵심만 1줄 불릿으로 압축.
 *      · #hot-issue 기본 접힘: 컴팩트한 헤더 바(배지 + 주제 제목 + 한 줄 서브 + 우측 '펼치기 ▾'/'접기 ▴' 토글)만 보이고,
 *        헤더 바 전체를 누르면 부드럽게 펼쳐지고 다시 누르면 접힘(aria-expanded·aria-controls, 접힌 본문 inert·aria-hidden,
 *        prefers-reduced-motion 시 애니메이션 끔, 일본어 라벨 開く/閉じる, 언어 전환·재렌더에도 열림 상태 유지).
 *      · #hot-issue 해시로 직접 들어오면 이슈 탭을 열고 카드를 자동으로 펼쳐 그 위치로 스크롤(?tab=issues#hot-issue 유지).
 *      · daily-briefing.json hotIssue 다이어트(분량 기존 대비 30%): 왜 이슈? 3줄 + 소추 사유 6칩 + 타임라인 3줄 +
 *        입장 3줄 + 결정 요건 1줄 + 출처 4링크. 한국어·일본어 동일.
 * v95: 12-28 08시 정기 업데이트 — 시장현황(12-25 성탄절·주말 휴장으로 국내 증시·국고채·미국 증시·미 국채 12-24 마감 유지, 비트코인 12-27 09:00 KST
 *      완료 일봉 66,575,000원 −1.01%, 원/달러 1,340.00원), 12개월 정기예금 12-28 조회(부림 4.15→4.00%·바로 4.15→4.10%, 79개사 평균 4.015%),
 *      D−30 FOMC·D−16 금통위, 신규 이슈 5건(저축은행 특별계정 일몰 위기·자영업자 대출 1,097조·새도약기금 쿼터제 반발·예가람 해킹 보상안·주식투자 한도 확대),
 *      리스크 레이더·업무 캘린더(29일 본회의·한은 가중평균금리·PF 점검회의·대부업 실태조사) 갱신, 업권 브리핑 12-28·요즘 왜 이슈 갱신. 이전 캐시 화면을 정리합니다.
 * v96: 💬 질문하기 전 영역 연동 — SBAsk 가 대시보드 모든 탭·모든 JSON/내장 데이터에 답하도록 확장.
 *      · daily-briefing.json(업권 브리핑 4섹션·오늘 일정·요즘 왜 이슈 hotIssue), risk-radar.json(리스크 레이더 4섹션),
 *        /api/banner+URGENT_ISSUES(긴급 이슈 배너), ISSUES 키워드 검색, risk-phase2.json(업무 캘린더·업무 체크리스트·실무 사례·퀴즈·검사 대응),
 *        risk-ifrs.json(IFRS Desk — Stage·ECL·Bridge·DCF·FLI·Overlay·체크리스트·Peer), funding-data.json(14개사 공시 수신금리·업권 금리차 월별·전가율/시차·평균 산출 방식),
 *        BANKS 14개사 수신·여신 구조·PF·공시 수신금리·퇴직연금 안내·스트레스 테스트·당기순이익 시뮬레이터·피어 레이더, fin-rates·TS 금리·경영지표 상관계산,
 *        키워드 스코어링 통합 폴백(Universal Fallback) 추가. 첫 안내·추천 질문 칩도 전 영역 범위로 갱신. 이전 캐시 화면을 정리합니다.
 * v98: 12-28 17시 정기 업데이트 — 시장현황(코스피 5,139.09 −2.05%·코스닥 737.70 +0.06%, 국고 3년 3.470%·10년 3.627%·30년 3.865% 12-28 최종호가수익률,
 *      비트코인 12-28 09:00 KST 완료 일봉 66,367,000원 −0.31%, 원/달러 1,339.10원 −0.07%, 미국 증시·국채는 12-24 유지), 12개월 정기예금 오후 최종
 *      (79개사 평균 4.014%·기본 3.985%·최고 조흥 4.22%, 12-25 대비 7개사 변동: 머스트삼일↑0.20%p·부림·대한·CK·OK·바로·참↓),
 *      신규 이슈 5건(테크메이트·유미캐피탈대부 기업회생 신청·금융권 PQC 전환·은행·저축은행 협업대출·페퍼저축은행 CFO 교체·JT친애·다올 파킹통장),
 *      리스크 레이더·업무 캘린더(PQC 협의체 2027.1 추가)·업권 브리핑 12-28 17:25·요즘 왜 이슈 갱신, 일본어 번역 추가. 이전 캐시 화면을 정리합니다.
 * v97: 79개사 PF·연체·수신/여신 구조 확장 — 79개사 2026년 3분기 통일경영공시 원문에서 부동산PF 잔액·PF 연체율·건전성 분류,
 *      연체대출비율(연체율), 형태별·예금자별 예수금, 용도별·담보별 대출금, 중소기업대출 비율, 부동산 관련 신용공여를 직접 확인해 banks79-data.json 에 반영.
 *      · PF 잔액 79개사 합계 6조 8,969억원(2026-09-30) · PF 연체율 63개사 확인 · 연체율 79개사 확인 · 수신 구조 79개사 · 여신 구조 78개사(대원저축은행 공시 원문 백지=null)
 *      · index.html: BANKS 79개사 전원에 fund 구조 주입 → 여신 구조·수신 구조 차트/표·PF 스트레스 테스트가 79개사 기준으로 동작(선택 칩 80개, 대출금 운용 공백인 대원은 여신 구조에서 제외)
 *      · SBAsk: 'PF 잔액 순위'·'부동산PF 순위'·'PF 가장 많은 곳'·'부동산 관련 신용공여 순위'·'OO저축은행 PF 잔액'을 79개사 데이터로 답변, '14개사' 한정 문구 제거
 *      · 상단 KPI·수신/여신 지표 제목·연체율 안내문 79개사 기준으로 교체, i18n 사전(79개사 문구) 추가, 오프라인 HTML 동작 유지.
 */
const VERSION = 'v98';
const HTML_CACHE = `sb-html-${VERSION}`;
const ASSET_CACHE = `sb-assets-${VERSION}`;
const HTML_KEY = '/index.html';
const NETWORK_TIMEOUT_MS = 4000;
const DEFAULT_ICON = '/icons/icon-192.png';

const CORE_ASSETS = [
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(ASSET_CACHE);
    await Promise.all(CORE_ASSETS.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res);
      } catch (e) { /* 개별 실패는 무시하고 설치 진행 */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([HTML_CACHE, ASSET_CACHE]);
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => (keep.has(k) ? null : caches.delete(k))));
    await self.clients.claim();
  })());
});

// 화면 요청: 네트워크 우선(최신 배포 반영). 실패·지연 시 마지막 성공본으로 폴백.
async function networkFirst(request) {
  const cache = await caches.open(HTML_CACHE);
  const network = fetch(request).then(async (res) => {
    if (res && res.ok) {
      try { await cache.put(HTML_KEY, res.clone()); } catch (e) { /* 저장 실패는 무시 */ }
    }
    return res;
  });

  const cached = cache.match(HTML_KEY);
  const timeout = new Promise((resolve) => {
    setTimeout(async () => {
      const hit = await cached;
      resolve(hit || null);
    }, NETWORK_TIMEOUT_MS);
  });

  try {
    const res = await Promise.race([network.catch(() => null), timeout]);
    if (res) return res;
    return (await cached) || (await network);
  } catch (e) {
    return (await cached) || Response.error();
  }
}

// 아이콘·매니페스트: 캐시 즉시 응답 + 백그라운드 갱신
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  return cached || (await network) || Response.error();
}

// 매일 바뀌는 아침 브리핑(v83~v84): 네트워크 우선 — 실패(오프라인) 시 캐시된 마지막 브리핑
async function networkFirstAsset(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    const hit = await cache.match(request);
    return hit || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 폰트 CDN 등 외부 자원은 그대로 통과

  // API 요청은 서비스워커 캐시를 거치지 않습니다.
  if (url.pathname.startsWith('/api/')) return;

  // 관리자 페이지는 항상 네트워크에서 바로 받고, 캐시(index.html)을 덮어쓰지 않습니다.
  if (url.pathname === '/admin' || url.pathname === '/admin.html' || url.pathname.startsWith('/admin/')) return;

  // 화면(문서) 요청
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(networkFirst(request));
    return;
  }

  // 건전성(Risk Desk) 지연 로드 파일 — 캐시 즉시 응답 + 백그라운드 갱신(Stale-While-Revalidate)
  // · 탭을 열기 전에는 요청 자체가 없고, 한 번 연 뒤에는 캐시로 빠르게 뜨면서 최신 파일로 갱신됩니다.
  if (url.pathname === '/risk-desk.js' || url.pathname === '/risk-guide.json' || url.pathname === '/risk-phase2.json' || url.pathname === '/risk-radar.json' || url.pathname === '/risk-ifrs.js' || url.pathname === '/risk-ifrs.json') {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }

  // 준법감시(Compliance Intelligence) 지연 로드 파일 — 탭 진입 전에는 요청 자체가 없습니다.
  if (url.pathname === '/compliance-desk.js' || url.pathname === '/compliance-data.json' || url.pathname === '/compliance-p2.js' || url.pathname === '/compliance-phase2.json') {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }

  // 시장현황 금리 분석 지연 로드 파일 — 시장현황 탭 진입 전에는 요청 자체가 없습니다.
  if (url.pathname === '/market-rates.js' || url.pathname === '/market-rates.json') {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }

  // 수신 탭 2단계(은행·저축은행 비교·선행후행·포지셔닝) 지연 로드 파일 — 수신 탭 진입 전에는 요청 자체가 없습니다.
  if (url.pathname === '/funding-desk.js' || url.pathname === '/funding-data.json') {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }

  // 재무·여신 탭 3단계(금리·경영지표 상관관계·시뮬레이터 금리 시나리오) 지연 로드 파일 — 재무·여신 탭 진입 전에는 요청 자체가 없습니다.
  if (url.pathname === '/fin-rates.js' || url.pathname === '/fin-rates.json') {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }

  // 79개사 전체 데이터(v73) — 지연 로드 파일입니다.
  if (url.pathname === '/banks79-data.json') {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }

  // 업권 아침 브리핑(v83~v84) — 매일 아침 새 내용이 바로 보이도록 네트워크 우선(실패 시 캐시)
  if (url.pathname === '/daily-briefing.json') {
    event.respondWith(networkFirstAsset(request, ASSET_CACHE));
    return;
  }

  // 아이콘·매니페스트
  if (url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
  }
});

/* ---------- 웹 푸시 ---------- */

// payload 어느 위치에 있어도 알림 id 를 찾아냅니다(data.notificationId → notificationId).
function readNotificationId(data) {
  if (!data || typeof data !== 'object') return '';
  const inner = data.data && typeof data.data === 'object' ? data.data : {};
  const id = inner.notificationId || data.notificationId || inner.id || data.id || '';
  return typeof id === 'string' ? id.slice(0, 64) : '';
}

// 서버(api/send.js)는 JSON { title, body, url, tag, notificationId, data } 을 보냅니다.
function readPushPayload(event) {
  if (!event.data) return {};
  try {
    const parsed = event.data.json();
    return parsed && typeof parsed === 'object' ? parsed : { body: String(parsed) };
  } catch (e) {
    try { return { body: event.data.text() }; } catch (e2) { return {}; }
  }
}

/* ---------- 앱 아이콘 배지 (안 읽은 알림 개수) ----------
 * 서비스워커가 재시작돼도 안 읽은 개수가 유지되도록 IndexedDB 에 보관합니다. */
const BADGE_DB = 'sb-badge-db';
const BADGE_STORE = 'kv';
const BADGE_KEY = 'unreadCount';
const UNREAD_IDS_KEY = 'unreadIds';
const MAX_UNREAD_IDS = 50;

function badgeDb() {
  return new Promise((resolve, reject) => {
    try {
      if (typeof indexedDB === 'undefined') { reject(new Error('no_indexeddb')); return; }
      const req = indexedDB.open(BADGE_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BADGE_STORE)) db.createObjectStore(BADGE_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('idb_open_failed'));
      req.onblocked = () => reject(new Error('idb_blocked'));
    } catch (e) { reject(e); }
  });
}

function badgeGet() {
  return badgeDb().then((db) => new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(BADGE_STORE, 'readonly');
      const req = tx.objectStore(BADGE_STORE).get(BADGE_KEY);
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => reject(req.error || new Error('idb_get_failed'));
    } catch (e) { reject(e); }
  })).catch(() => 0);
}

function badgeSet(value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  return badgeDb().then((db) => new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(BADGE_STORE, 'readwrite');
      tx.objectStore(BADGE_STORE).put(n, BADGE_KEY);
      tx.oncomplete = () => resolve(n);
      tx.onerror = () => reject(tx.error || new Error('idb_put_failed'));
    } catch (e) { reject(e); }
  })).catch(() => n);
}

function cleanIdList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, 64));
}

// 안 읽은 알림 id 목록 읽기
function badgeGetIds() {
  return badgeDb().then((db) => new Promise((resolve, reject) => {
    try {
      const req = db.transaction(BADGE_STORE, 'readonly').objectStore(BADGE_STORE).get(UNREAD_IDS_KEY);
      req.onsuccess = () => resolve(cleanIdList(req.result));
      req.onerror = () => reject(req.error || new Error('idb_get_ids_failed'));
    } catch (e) { reject(e); }
  })).catch(() => []);
}

// 안 읽은 알림 id 추가(중복 없이, 최신순 — 최대 MAX_UNREAD_IDS 개 유지)
function badgeAddId(notificationId) {
  const nid = typeof notificationId === 'string' ? notificationId.slice(0, 64) : '';
  if (!nid) return Promise.resolve([]);
  return badgeDb().then((db) => new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(BADGE_STORE, 'readwrite');
      const store = tx.objectStore(BADGE_STORE);
      let next = [];
      const req = store.get(UNREAD_IDS_KEY);
      req.onsuccess = () => {
        next = cleanIdList(req.result).filter((x) => x !== nid);
        next.push(nid);
        if (next.length > MAX_UNREAD_IDS) next = next.slice(next.length - MAX_UNREAD_IDS);
        try { store.put(next, UNREAD_IDS_KEY); } catch (e) { /* 저장 실패는 무시 */ }
      };
      tx.oncomplete = () => resolve(next);
      tx.onerror = () => reject(tx.error || new Error('idb_put_ids_failed'));
    } catch (e) { reject(e); }
  })).catch(() => []);
}

// 안 읽은 알림 id 하나 빼기(알림 클릭으로 이미 보고한 알림이 app-open 으로 또 보고되지 않게)
function badgeRemoveId(notificationId) {
  const nid = typeof notificationId === 'string' ? notificationId.slice(0, 64) : '';
  if (!nid) return Promise.resolve([]);
  return badgeDb().then((db) => new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(BADGE_STORE, 'readwrite');
      const store = tx.objectStore(BADGE_STORE);
      let next = [];
      const req = store.get(UNREAD_IDS_KEY);
      req.onsuccess = () => {
        next = cleanIdList(req.result).filter((x) => x !== nid);
        try { store.put(next, UNREAD_IDS_KEY); } catch (e) { /* 저장 실패는 무시 */ }
      };
      tx.oncomplete = () => resolve(next);
      tx.onerror = () => reject(tx.error || new Error('idb_put_ids_failed'));
    } catch (e) { reject(e); }
  })).catch(() => []);
}

// 안 읽은 알림 id 전부 비우기
function badgeClearIds() {
  return badgeDb().then((db) => new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(BADGE_STORE, 'readwrite');
      tx.objectStore(BADGE_STORE).put([], UNREAD_IDS_KEY);
      tx.oncomplete = () => resolve([]);
      tx.onerror = () => reject(tx.error || new Error('idb_clear_ids_failed'));
    } catch (e) { reject(e); }
  })).catch(() => []);
}

// 푸시 1건 수신: 안 읽은 개수 +1 → iOS Badging API 로 앱 아이콘 배지에 숫자를 표시합니다.
async function incrementUnreadBadge() {
  const prev = await badgeGet();
  const next = prev + 1;
  await badgeSet(next);
  try {
    if (self.navigator && 'setAppBadge' in self.navigator) {
      self.navigator.setAppBadge(next).catch(() => {});
    }
  } catch (e) { /* Badging API 미지원(PC 브라우저 등)은 무시 */ }
  return next;
}

// 앱 열기 확인(app-open) 보고가 진행 중인 알림 id — 동시에 들어온 CLEAR_BADGE 가 같은 알림을 두 번 보고하지 않게 합니다.
const inFlightAppOpen = new Set();

// app-open 1건 POST. 서버가 최종 응답(2xx · 400 잘못된 id · 404 모르는 알림)을 준 경우에만 true.
// 네트워크 오류·5xx 는 false — unreadIds 에 남겨 두어 다음에 다시 보고합니다.
async function postAppOpen(notificationId, endpoint) {
  try {
    const res = await fetch('/api/push-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notificationId, tag: 'app-open', endpoint }),
      cache: 'no-store',
      credentials: 'omit'
    });
    return !!(res && (res.ok || res.status === 400 || res.status === 404));
  } catch (e) {
    return false; // 집계 실패는 무시 — 앱 동작은 계속 진행
  }
}

// 앱을 직접 열어 확인한 알림들을 서버 집계(/api/push-click, tag: 'app-open')로 보고합니다.
// removeOnSuccess 가 true 면 서버가 확인해 준 알림만 unreadIds 에서 지웁니다(실패 건은 남겨 재시도).
async function reportAppOpen(notificationIds, removeOnSuccess) {
  const ids = (Array.isArray(notificationIds) ? notificationIds : [])
    .filter((id) => id && !inFlightAppOpen.has(id));
  if (!ids.length) return [];
  ids.forEach((id) => inFlightAppOpen.add(id));
  try {
    let endpoint = '';
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub && sub.endpoint) endpoint = sub.endpoint;
    } catch (e) { /* 구독이 없거나 조회 실패 — 총 확인 수만 셉니다 */ }
    const confirmed = [];
    await Promise.all(ids.map(async (notificationId) => {
      const ok = await postAppOpen(notificationId, endpoint);
      if (!ok) return;
      confirmed.push(notificationId);
      if (removeOnSuccess) await badgeRemoveId(notificationId);
    }));
    return confirmed;
  } finally {
    ids.forEach((id) => inFlightAppOpen.delete(id));
  }
}

// 앱을 확인했을 때: 안 읽은 개수 0 · 앱 아이콘 배지 지우기 · 쌓인 알림 닫기(안드로이드 OS 배지도 함께 사라짐)
// · 아직 보고하지 않은 알림 id 는 꺼내서 '앱 열기 확인'(app-open)으로 서버에 보고
// 앱 로드 시 CLEAR_BADGE 가 두 번(controller·ready.then(active)) 올 수 있어 한 번에 하나만 실행합니다.
let clearBadgeFlow = null;
function clearUnreadBadge() {
  if (clearBadgeFlow) return clearBadgeFlow;
  clearBadgeFlow = doClearUnreadBadge()
    .catch(() => null)
    .then(() => { clearBadgeFlow = null; });
  return clearBadgeFlow;
}

async function doClearUnreadBadge() {
  await badgeSet(0);
  try {
    if (self.navigator && 'clearAppBadge' in self.navigator) {
      self.navigator.clearAppBadge().catch(() => {});
    }
  } catch (e) { /* 미지원은 무시 */ }
  try {
    const list = await self.registration.getNotifications();
    list.forEach((n) => { try { n.close(); } catch (e) {} });
  } catch (e) { /* 알림 조회 실패는 무시 */ }
  try {
    // 먼저 읽고, 서버가 최종 응답을 준 알림만 지웁니다.
    // 네트워크 오류·5xx 로 실패한 알림은 unreadIds 에 남아 다음 포커스·visibilitychange·CLEAR_BADGE 때 다시 보고됩니다.
    const ids = await badgeGetIds();
    if (ids.length) await reportAppOpen(ids, true);
  } catch (e) { /* 집계 실패는 무시 — 배지 초기화는 이미 완료 */ }
}

/* ---------- 열려 있는 대시보드 창 확인 (v9) ---------- */
// 관리자 페이지(/admin, /admin.html, /admin/*)는 대시보드 창에서 제외합니다.
function isAdminClientUrl(url) {
  try {
    const path = new URL(url).pathname;
    return path === '/admin' || path === '/admin.html' || path === '/admin/' || path.startsWith('/admin/');
  } catch (e) {
    return false;
  }
}

// type: 'window' 로 열린 창 중 같은 출처의 비-관리자 대시보드 창만 골라냅니다.
function isDashboardClient(client) {
  if (!client) return false;
  try {
    if (new URL(client.url).origin !== self.location.origin) return false;
  } catch (e) { return false; }
  return !isAdminClientUrl(client.url);
}

// 사용자가 그 창을 지금 보고 있는지 — 화면이 보이거나(visible) 포커스를 받은(focused) 상태
function isClientBeingViewed(client) {
  if (!client) return false;
  return client.visibilityState === 'visible' || client.focused === true;
}

self.addEventListener('push', (event) => {
  const data = readPushPayload(event);
  const title = (data.title && String(data.title)) || '모두의 저축은행';
  const notificationId = readNotificationId(data);
  // 알림마다 고유 tag — 같은 tag 로 덮어쓰지 않고 안드로이드/One UI 에서 여러 알림이 쌓여
  // OS 숫자 배지가 1, 2, 3… 으로 올라갑니다(명시적 tag 가 있으면 그대로 사용).
  // 서버(api/send.js)는 tag 미지정 시 'sb-update' 를 보내므로 이를 "명시 안 됨" 으로 간주합니다.
  const explicitTag = (data.tag && String(data.tag)) || '';
  const tag = (explicitTag && explicitTag !== 'sb-update')
    ? explicitTag
    : (notificationId ? 'sb-' + notificationId : 'sb-update');
  const options = {
    body: (data.body && String(data.body)) || '새 소식이 올라왔습니다.',
    icon: data.icon || DEFAULT_ICON,
    badge: DEFAULT_ICON,
    tag,
    renotify: true,
    data: {
      url: (data.url && String(data.url)) || '/',
      // 클릭 집계용 — 없으면 추적 없이 열기만 합니다.
      notificationId,
      tag
    }
  };

  // OS 알림은 사용자가 보고 있을 때도 그대로 띄워 방금 온 알림 내용을 볼 수 있게 유지합니다.
  const notify = self.registration.showNotification(title, options).catch(() => {
    // 일부 브라우저는 renotify/badge 를 지원하지 않습니다 — 최소 옵션으로 한 번 더
    return self.registration.showNotification(title, { body: options.body, icon: options.icon, tag: options.tag, data: options.data });
  });

  // 열려 있는 창 확인 → 대시보드 창이 보이면 PUSH_RECEIVED 로 배너를 즉시 갱신시키고,
  // 사용자가 보고 있으면 배지에 쌓지 않고 바로 확인(app-open)으로 보고합니다.
  const handleOpenWindows = (async () => {
    let windows = [];
    try {
      windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    } catch (e) { windows = []; }
    const dashboards = (windows || []).filter(isDashboardClient);

    const anyBeingViewed = dashboards.some(isClientBeingViewed);

    // 열려 있는 비-관리자 대시보드 창들: 1분 주기를 기다리지 않고 동적 배너를 즉시 다시 불러옵니다.
    dashboards.forEach((client) => {
      try { if (client.postMessage) client.postMessage({ type: 'PUSH_RECEIVED', notificationId }); } catch (e) { /* 전달 실패는 무시 */ }
    });

    if (anyBeingViewed) {
      // 이미 보고 있는 상태 — 안 읽은 배지·unreadIds 에 쌓지 않고 즉시 확인으로 집계합니다.
      // (unreadIds 에 넣지 않으므로 추후 CLEAR_BADGE 때 같은 알림이 다시 보고되지 않습니다.)
      if (notificationId) await reportAppOpen([notificationId]);
      return;
    }

    // 열린 보이는 창이 없을 때만 기존처럼 안 읽은 배지 + 앱 열기 보고용 id 를 쌓습니다.
    await Promise.all([
      incrementUnreadBadge(),
      // 앱을 직접 열었을 때 서버에 확인으로 보고할 id — notificationId 가 있을 때만 쌓습니다.
      notificationId ? badgeAddId(notificationId) : Promise.resolve([])
    ]);
  })();

  event.waitUntil(Promise.all([notify, handleOpenWindows]));
});

// 클릭 1건을 서버에 남깁니다. 실패해도 페이지 열기는 그대로 진행합니다.
async function reportClick(notification) {
  const data = (notification && notification.data) || {};
  const notificationId = readNotificationId({ data });
  if (!notificationId) return null;

  let endpoint = '';
  try {
    const sub = await self.registration.pushManager.getSubscription();
    if (sub && sub.endpoint) endpoint = sub.endpoint;
  } catch (e) { /* 구독이 없거나 조회 실패 — 총 클릭 수만 셉니다 */ }

  try {
    await fetch('/api/push-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        notificationId,
        tag: (data.tag && String(data.tag)) || (notification.tag && String(notification.tag)) || '',
        endpoint
      }),
      cache: 'no-store',
      credentials: 'omit'
    });
  } catch (e) { /* 집계 실패는 무시 — 창 열기는 계속 진행 */ }
  return null;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || '/';
  let target;
  try {
    target = new URL(raw, self.location.origin).href;
  } catch (e) {
    target = self.location.origin + '/';
  }

  const clickedId = readNotificationId({ data: event.notification.data || {} });

  const flow = (async () => {
    // 클릭으로 보고할 알림은 unreadIds 에서 먼저 빼, 아래 clearUnreadBadge 가
    // 같은 알림을 app-open 으로 한 번 더 보고하지 않게 합니다(clicks 중복 방지).
    if (clickedId) await badgeRemoveId(clickedId);

    // 집계 요청을 먼저 띄우고(await 하지 않음) 창 열기를 병행합니다.
    // 집계가 실패·지연돼도 페이지 열기는 영향을 받지 않습니다.
    const click = reportClick(event.notification).catch(() => null);

    const opened = (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // 1) 같은 주소가 이미 열려 있으면 그 창으로
      for (const client of windows) {
        if (client.url === target && 'focus' in client) {
          try { await client.focus(); return; } catch (e) {}
        }
      }
      // 2) 같은 사이트 창이 있으면 그 창을 해당 주소로 이동
      for (const client of windows) {
        let sameOrigin = false;
        try { sameOrigin = new URL(client.url).origin === self.location.origin; } catch (e) {}
        if (sameOrigin && 'navigate' in client) {
          try { await client.focus(); await client.navigate(target); return; } catch (e) {}
        }
      }
      // 3) 새 창
      if (self.clients.openWindow) await self.clients.openWindow(target);
    })().catch(() => null);

    // 나머지 안 읽은 알림이 있으면 clearUnreadBadge 가 앱 열기 확인(app-open)으로 함께 보고합니다.
    await Promise.all([click, opened, clearUnreadBadge()]);
  })().catch(() => null);

  event.waitUntil(flow);
});

// 앱 화면(페이지)이 열리거나 포커스를 받으면 안 읽은 배지·알림을 지웁니다.
// (직접 연 경우도 clearUnreadBadge 안에서 서버 확인(app-open)으로 보고합니다.)
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_BADGE') {
    event.waitUntil(clearUnreadBadge());
  }
});
