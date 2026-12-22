# 모두의 저축은행

국내 저축은행 14개사의 2026년 3분기 공시 기준 주요 경영지표(총자산·순이익·BIS비율·연체율 등), 최근 이슈, 관련 규제를 한 페이지로 정리한 대시보드입니다.

- 저장소: https://github.com/bum213/sb_dashboard
- 데이터 기준: 2026-09-30 통일경영공시, 저축은행중앙회 소비자포털 분기공시(2026-11-30 게시) 등 공개 자료. 자세한 출처는 페이지 하단 `출처 및 유의사항` 버튼(모달) 참고.
- 구성: 단일 파일 `index.html` (Vercel 정적 배포용 `vercel.json` 포함). 웹폰트는 페이퍼로지(Paperlogy, OFL) woff2를 jsDelivr CDN(눈누 `projectnoonnu/2408-3@1.0`)에서 `font-display: swap`으로 불러오며, 로드되지 않으면 시스템 산세리프로 폴백합니다.

## 화면 구성 (8개 탭, 2026-12-22 준법감시 1·2단계 반영)

상단 탭은 `요약 · 분석·시계열 · 수신 · 재무·여신 · 건전성 · 준법감시 · 시장현황 · 이슈` 8개입니다.

- `분석·시계열`: 서브 세그먼트 `순위·포지셔닝·3사 비교` / `2년 분기 추이(시계열)`
- `재무·여신`: 서브 세그먼트 `재무현황·결산 시뮬레이터` / `여신 구조·건전성 지표`
- `준법감시`: 8개 세그먼트 `① 종합 대시보드` / `② 법령 통합 검색` / `③ 법령 관계도` / `④ 조문 다단 비교` / `⑤ 제재사례 분석` / `⑥ 업무별 교차 탐색` / `⑦ 법령해석·비조치` / `⑧ 신·구 조문 비교`. 기존 `이슈·규제` 탭의 `금융 규제·정책 동향`은 이 탭의 종합 대시보드로 옮겨 중복을 없앴고, ⑥⑦⑧은 2단계로 별도 파일 지연 로딩합니다.
- `시장현황`: 서브 메뉴 `시장현황 요약` / `금리 통합 추이` / `국고채 수익률 곡선` / `금리 스프레드`(1단계 금리·자금조달 분석).
- `이슈`: 업권·은행별 주요 이슈 + 긴급 배너 전담(서브 세그먼트 없음).
- `출처·안내`는 상단 탭에서 빠지고 페이지 하단 푸터의 `출처 및 유의사항` 버튼(모달)으로 열립니다.
- 구 주소 호환: `?tab=timeseries`(또는 `#timeseries`) → `분석·시계열`의 시계열 서브, `?tab=loans` → `재무·여신`의 여신 서브, `?tab=regs` / `#regs` / `?tab=issues&sub=regs` → `준법감시` 탭, `?tab=sources` → 출처 모달. 새 주소는 `?tab=analysis&sub=ts`처럼 서브를 함께 남길 수 있습니다.

## 시계열 (분석·시계열 탭 — 2년 분기 추이)

`분석·시계열` 탭의 `2년 분기 추이(시계열)` 서브는 14개 저축은행의 2024.09~2026.09(9개 분기) 지표를 지표별·은행별로 이어 보여 줍니다.

- 지표 10종: 총자산·총여신·총수신·자기자본·누적 당기순이익·분기 당기순이익·BIS비율·연체율·고정이하여신비율·유동성비율
- 보기 방식: 항상 `은행별`(최대 5개사 다중 선 그래프). 차트 상단의 `평균선` 버튼으로 14개사 평균선(점선)을 겹쳐 볼 수 있습니다.
- 처음 열면 **JT저축은행·JT친애 2곳**이 선택되어 있고, `초기화`는 선택을 모두 해제(0곳)합니다. 0곳일 때는 차트·전분기 요약·수치 표에 빈 상태 안내가 뜨고, `평균선`을 켜면 은행을 고르지 않아도 14개사 평균선만 그려집니다. `전체`는 14개사 모두 선택(모두 선택된 상태에서 한 번 더 누르면 해제)입니다.
- 차트 헤더는 **제목·도구(평균선·단위) 1행 + 부제 2행 고정**이라 지표명(한국어·일본어)이 길어져도 높이가 변하거나 도구가 아래로 밀리지 않습니다.
- 지표 선택 줄과 은행 선택 줄(14개사)은 여러 줄로 감싸지 않고 **한 줄 가로 스크롤**이며, 지금 고른 은행 칩을 줄 앞에 두어 좁은 화면에서도 선택한 칩이 보입니다. `전체`·`초기화`는 칩줄 밖 ‘은행 선택’ 줄에 있어 가로로 밀어도 가려지지 않습니다. 이 줄 위에서 좌우로 쓸면 탭이 바뀌지 않고 줄만 스크롤됩니다(`bindTabSwipe`의 `inHorizontalScroller`에 `#ts-metrics`·`#ts-banks` 포함).
- 2026.09 수치와 전분기 대비 증감 요약은 차트 바로 아래에, 범례는 그 아래에 둡니다.
- 분기 점을 호버·탭하면 해당 분기의 은행별 값과 전분기·전년동기 증감을 보여 주고, 아래 `분기별 수치 표`에는 9개 분기 수치와 전분기·2년 변화가 들어갑니다.
- 데이터: 2024.09~2026.06은 금감원 금융통계정보시스템(FISIS) 업무보고서 통계, 2026.09은 저축은행중앙회 분기공시(통일경영공시)입니다. 추정·보간값은 넣지 않았고, 값이 없는 분기는 선이 끊기고 표에서는 `–`(미집계)로 표시합니다. 14개사 평균선은 각사 값으로 계산한 값이며 공시값이 아닙니다.

데이터는 `index.html`의 `const TS = {…}`(14개사 × 9개 분기, 지표별 배열)에 들어 있고, 차트·표는 같은 파일의 `renderTimeseries()`가 그립니다.

## 시장현황 기준금리 5년 추이 모달

`시장현황` 탭 2번 `기준금리와 다음 결정일`의 `미국 연준(Fed)`·`한국은행(BOK)` 카드(우하단 `📈 5년 추이 보기 ›`)를 누르면(또는 키보드 Enter/Space) body 직계 모달 `#pol-modal-bg`가 열립니다.

- 상단 탭: `미국 연준(Fed)` / `한국은행(BOK)` / `한·미 동시 비교` (기본값은 누른 카드).
- 계단형(Step-line) SVG 차트 — 2021-12-22 ~ 2026-12-22. 연준은 연방기금금리 목표 범위 하단~상단을 음영 밴드(상단 실선·하단 점선)로, 한국은행은 단일 실선으로 표시합니다. 포인트 호버·터치·키보드 포커스 시 날짜·금리·변동폭 툴팁.
- 차트 아래 5년 최저·최고·현재 금리 요약, 최근 결정 이력 표(최신순 스크롤), 출처·안내 문구. 데이터는 한국은행 「한국은행 기준금리 추이」와 `federalreserve.gov` FOMC 결정문 기준입니다.
- 데이터·차트·툴팁은 `index.html` 하단 스크립트의 `FED`·`BOK` 배열과 `openPolModal()`·`chartSvg()`가 그립니다. i18n 일본어 번역은 `tools/i18n/extra.json`에 있습니다.

## 시장현황 국채금리 5년 추이 모달

`시장현황` 탭 5번 `주요 국채금리`(한국·미국 국채금리) 카드의 각 행(`.y-row`)이나 카드 오른쪽 아래 `📈 5년 추이 보기 ›` 버튼을 누르면 body 직계 모달 `#yield-modal-bg`가 열립니다(행을 누르면 그 국가 탭이 기본 선택).

- 상단 탭: `한국 국고채`(3·5·10·30년) / `미국 국채`(2·10·30년) / `한·미 10년물 비교`(한국 국고 10년 vs 미국 국채 10년). 만기 토글로 계열을 켜고 끌 수 있습니다.
- 꺾은선 SVG 차트 — 2021-12-22 ~ 2026-12-22. 기간 프리셋(`6개월`·`1년`·`2년`(기본)·`3년`·`5년(전체)`), 좌우 드래그 패닝, 두 손가락 핀치·마우스 휠 줌(최소 3개월 ~ 최대 5년), 차트 아래 미니 타임라인 스크러버, 호버·탭·키보드(←/→) 날짜·금리 툴팁, 구간 최저·최고·현재 금리 요약, 최근 월별 금리 표(최신순 스크롤).
- 데이터: 한국 국고채는 한국은행 ECOS 721Y001 「시장금리(월,분기,년)」 월평균(2021.12~2026.11) + 2026-12-22 최종호가수익률(금융투자협회 고시), 미국 국채는 미 재무부 Daily Treasury Par Yield Curve 월평균(2021.12~2026.11) + 2026-12-21 일별 수익률입니다. `index.html`의 `YIELD_MONTHS`·`YIELD_SER`에 들어 있습니다.
- 차트 라인 드로잉·숫자 카운트업은 `#sb-anim-engine`과 연동해 모달 열기·탭 전환·프리셋 때만 재생하고 드래그 팬·줌 중에는 재생하지 않습니다(옵서버에서 `#pol-modal-bg`·`#yield-modal-bg` 제외). **v38부터 만기 토글(`bindToggles`)은 `drawAll()`만 즉시 실행하고 모달 전체 재애니메이션(`playYieldAnim`)을 부르지 않아 클릭 반응이 바로 옵니다.** 모바일 ≤480px에서는 국고채 4개(일본어 `国債3年` 등)·미국 국채 3개 만기 버튼이 한 줄에 고르게 들어갑니다(높이·좌표 동일, 버튼 줄 가로 넘침 없음).

## 시장현황 금리·자금조달 분석 (Market Rate & Funding Intelligence, 1단계)

`시장현황` 탭 상단에 1줄 하위 메뉴(`시장현황 요약` · `금리 통합 추이` · `국고채 수익률 곡선` · `금리 스프레드`)를 두고, 기존 시장현황 요약은 그대로 보존합니다. `market-rates.js`·`market-rates.json`은 **시장현황 탭에 처음 들어올 때 1회** 지연 로딩(SW는 Stale-While-Revalidate 캐시, 오프라인 저장본에는 두 파일을 인라인 내장)합니다.

- **규칙 기반 시장 브리핑**(시장현황 요약 상단 `#mr-brief`): LLM 없이 관측 수치와 사전에 정한 조건으로만 문장을 만듭니다 — ① 국고채 3년 − 기준금리, ② 수익률 곡선 형태(10Y−1Y ±30bp: 정상형/평탄형/역전형)와 1개월 장단기차 변화(10Y−3Y ±5bp: 스티프닝/플래트닝/유지), ③ 회사채 AA- 3년 신용스프레드 vs 최근 1년 평균, ④ 저축은행 − 은행 12개월 정기예금 격차 전월 대비(신규취급액 기준), ⑤ 한은·연준 기준금리 최근 결정, ⑥ 급변 알림. 각 항목에 근거 수치·비교 기준과 `상세 분석 ›` 버튼(해당 하위 메뉴로 이동, 스프레드·지표 선택 프리셋 포함)이 붙습니다.
- **금리 통합 추이**: 지표 15종(한국은행 기준금리·미 연준 기준금리(상단)은 계단형, 국고채 1·3·5·10년, CD 91일, CP 91일, KOFR, 은행채 AAA 1·3년, 회사채 AA-·BBB- 3년, 은행·저축은행 12개월 정기예금 평균) 중 복수 선택, 기간 `1개월·3개월·6개월·1년·3년·5년`, 주기 `일별·주별·월별`. 기준금리 변경 시점(상단 삼각형·옅은 세로선)과 변경 이력(일자·변경 폭) 표시, 선택 지표의 최신값과 전일·전월·전분기·전년 대비 변화(bp) 표, 호버·터치 툴팁. 고대비 15색 팔레트(국채금리 5년 추이 모달과 같은 색 계열 재사용). 지표 토글은 해당 컨테이너만 다시 그리며 전체 영역 재애니메이션을 걸지 않습니다.
- **국고채 수익률 곡선**: 만기 `1·2·3·5·10·20·30·50년`(한은 ECOS 817Y002 일별 최종호가수익률). `현재` vs `1주 전`·`1개월 전`·`3개월 전`·`1년 전`·`사용자 지정일`(날짜 입력, 비영업일이면 직전 영업일 적용·실제 기준일 표시) 비교, 한국은행 기준금리 기준선 토글, 만기별 수익률·변동폭(bp) 표, 10Y−3Y·10Y−1Y·곡선 형태·장단기 판정 KPI, 비교 기준별 요약 표. **형태 분류 기준: 10Y−1Y ≥ +30bp 정상형 · ±30bp 내 평탄형 · ≤ −30bp 역전형**, 스티프닝/플래트닝은 현재 대비 10Y−3Y 변화 ±5bp 이상일 때만 표시하며 경기 전망·향후 금리 방향을 단정하지 않습니다.
- **금리 스프레드**: 14종(정책·시장 3: 국고 1·3·10년 − 한은 / 장단기 3: 10Y−3Y·10Y−1Y·30Y−10Y / 신용 4: AA- 3Y−국고 3Y·BBB- 3Y−국고 3Y·BBB-−AA-·은행채 AAA 1Y−국고 1Y / 수신 4: 저축은행 12M−한은·국고 1Y·은행채 AAA 1Y·은행 12M). bp 단위, 0bp 기준선, 전일·전주·전월·전년 대비 변화, 1·3·5년 평균·최고/최저(일자)·5년 분포상 위치(백분위), 추이 차트(1년 평균 점선), 주요 스프레드 통합 비교 차트(다중 선택·기간 1·3·5년), 규칙 기반 급변 알림(**일별 스프레드 전일 |변동| ≥ 5bp, 월별(수신) 전월 |변동| ≥ 15bp**). 수신 스프레드 4종은 ECOS 신규취급액 기준 월별 가중평균이라 월별 빈도이며(전일·전주 `–`), 상품 최고금리와 다릅니다.
- **데이터**: 한국은행 ECOS 817Y002(시장금리 일별)·722Y001(기준금리)·121Y002·121Y004(수신금리 월별, 최신 공표 2026-10), 금융투자협회 채권정보센터 채권시가평가기준수익률 — 금융채 I(은행채) 무보증 AAA 1·3년(2023-01-09~ 4사 평균: 나이스피앤아이·한국자산평가·KIS자산평가·에프앤자산평가, 2021-12-23~2023-01-06 공시된 평가사 평균(~23.1.8)), 미 연준 FOMC 결정일 기준 목표 범위(FRED DFEDTARU/L로 교차확인). 공통 영업일 축 2021-12-23~2026-12-22(1,227일). 월별 수신금리는 공표 월의 마지막 영업일 위치에만 표시하며, 값이 없는 날(KOFR 2026-12-22 등)은 `null`로 두고 임의 추정·보간하지 않습니다.
- **검증**: 로컬(데스크톱 1440×900·모바일 390×844), `file://` 오프라인 저장본에서 콘솔 에러 0·가로 넘침 0, 하위 메뉴 전환·지표 토글·기간/주기·사용자 지정일·스프레드 선택·통합 비교·툴팁·브리핑 바로가기·일본어 전환을 확인했습니다.

## 모바일 터치 — 호버·눌림 효과

카드 호버 리프트(`translateY(-2px)`)는 `@media (hover:hover) and (pointer:fine)`(마우스 PC)에서만 적용하고, 카드 전체를 감싸는 큰 컨테이너(`.card`·`.rd-card`·`.cd-card`·`.p2-card`)는 대상에서 제외합니다. 터치 기기에서 탭할 때 카드가 축소(`scale(.995)`)되며 화면이 흔들리던 `@media (hover:none)` 규칙은 없앴습니다. `#sb-anim-engine`은 버튼·셀렉트·세그먼트/칩 줄(`.rd-seg`·`.cd-seg`·`.p2-seg`·`.rd-chips`·`.cd-chips` 등)과 카드 껍데기에는 등장·팝 애니메이션을 걸지 않습니다.

## 모바일 좌우 스와이프 탭 이동

휴대폰에서 화면을 좌우로 쓸면 인접 탭으로 넘어갑니다. 왼쪽으로 쓸면 다음 탭, 오른쪽으로 쓸면 이전 탭이며, 첫 탭에서 오른쪽·마지막 탭에서 왼쪽으로 쓸면 그대로 머뭅니다. 탭이 바뀌면 상단 탭 바에서 활성 탭이 보이도록 스크롤되고 페이지는 맨 위로 올라갑니다.

동작 조건(`bindTabSwipe`): 가로 이동 56px 이상 · 가로 이동이 세로 이동의 1.6배 초과 · 제스처 700ms 이하. 아래 경우에는 탭이 바뀌지 않습니다.

- 순위·상세 모달이 열려 있을 때
- 손가락이 닿은 곳(또는 그 조상)이 가로 스크롤 영역일 때 — `.table-wrap`·`.ts-table-wrap`·`.tabbar-in`·`.view-seg`·`.chips`·`.rmchips`·`#ts-metrics`·`#ts-banks`·`<input type="range">` 등. 그 밖에 `overflow-x`가 auto/scroll이면서 내용이 넘치는 영역도 자동으로 제외됩니다.
- 세로로 스크롤하거나 대각선으로 드래그할 때, 너무 짧거나 느린 제스처

새로 가로 스크롤되는 UI를 추가하면 `bindTabSwipe` 안의 `inHorizontalScroller` 선택자에 클래스를 넣어 주세요. 루트(`html`, `body`)에는 `overscroll-behavior-x: none`이 걸려 있어 가로 스와이프가 브라우저 뒤로가기로 새지 않습니다.

## 웹 푸시(알림) 설정

헤더의 `🔔 알림 받기` 버튼으로 브라우저·홈 화면 앱에서 푸시 알림을 구독합니다. 구독자는 Redis(Upstash REST)에 저장하고, 발송은 `api/send.js`가 `web-push`로 처리합니다.

필요한 Vercel 환경변수(Project → Settings → Environment Variables):

| 이름 | 설명 |
| --- | --- |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | 푸시 서명 키(생성 스크립트: `tools/push/gen-keys.py`) |
| `VAPID_SUBJECT` | `https://sbdashboard-black.vercel.app` |
| `PUSH_ADMIN_SECRET` | 발송 API 관리자 시크릿 |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis (Vercel KV를 쓰면 `KV_REST_API_URL` / `KV_REST_API_TOKEN` 도 인식) |

상태 확인: `GET /api/push-status`

알림 보내기(예: 긴급 이슈):

```bash
curl -X POST https://sbdashboard-black.vercel.app/api/send \
  -H "Authorization: Bearer $PUSH_ADMIN_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"title":"🚨 긴급 이슈","body":"내용 한 줄","url":"/?tab=issues","tag":"urgent","urgency":"high"}'
```

발송하면 응답에 고유 `notificationId` 가 함께 오고, Redis 에 발송 기록이 남습니다. `urgency` 는 `high`·`normal`·`low` 중 하나이며 생략하면 기본값 `high` 로 발송됩니다. 본문에 `"target": "core"` 를 넣으면 `group === "core"` 로 지정된 구독자(기존 5인 그룹)에게만 발송합니다(기본값 `"all"` = 전체). 발송 기록만 남기고 구독자에게는 보내지 않으려면 `"dryRun": true` 를 넣습니다(관리자 검증용).

### 구독자 그룹(`core`) · 관리자 API

구독 레코드는 `sb:push:subs` 해시에 저장되며 `group` 은 `'core'` 또는 `''` 입니다. 대시보드의 알림을 껐다 켜도 같은 브라우저에서는 `localStorage` 키 `sb_push_group` 으로 `core` 그룹이 자동 유지되고, 페이지를 열 때 이미 구독 중이면 `POST /api/subscribe` 로 서버 상태를 한 번 동기화해 `localStorage` 에 캐시합니다.

| 엔드포인트 | 인증 | 설명 |
| --- | --- | --- |
| `POST /api/subscribe` | 공개(같은 사이트 origin) | 구독 저장. 요청 `group === 'core'` 또는 기존 레코드가 `core` 면 그룹 유지. 기존 `createdAt`·`group` 은 덮어쓰지 않음. 응답 `{ ok, total, group }` |
| `DELETE /api/subscribe` | 공개(같은 사이트 origin) | 구독 삭제(기기는 `localStorage` 의 그룹 캐시를 유지) |
| `GET /api/subscribers` | 관리자 | 구독자 목록. `id`(endpoint SHA-256)·`provider`(Apple APNs / Google FCM / Mozilla / 기타)·`ua` 요약·`uaRaw`(원문 일부)·`createdAt`·`group` 만 반환. `keys`·`endpoint` 원문은 절대 반환하지 않음. `total`·`coreCount` 포함 |
| `PATCH` / `POST /api/subscribers` | 관리자 | 본문 `{ id, group }` (`'core'` 또는 `''`) 로 그룹 지정/해제. `{ ids: [...], group }` 일괄 지정도 가능. `createdAt`·키는 유지 |

### 클릭 추적

| 엔드포인트 | 설명 |
| --- | --- |
| `POST /api/push-click` | 서비스워커가 알림 클릭 시 호출. 본문 `{ notificationId, tag, endpoint }` → `clicks`(총 클릭) · `uniqueClicks`(endpoint SHA-256 해시 기준 기기 수) 기록 |
| `GET /api/push-stats?limit=20` | `Authorization: Bearer $PUSH_ADMIN_SECRET`. 최근 발송별 `title`·`body`·`tag`·`url`·`sentAt`·`sent`·`total`·`target`·`clicks`·`uniqueClicks` 반환 (dryRun 기록은 `includeTest=1` 일 때만) |
| `DELETE /api/push-stats?id=<notificationId>` | 발송 기록·클릭 집계 키 삭제(테스트 데이터 정리·오발송 정정) |

`sw.js` 의 `notificationclick` 은 `self.registration.pushManager.getSubscription()` 으로 endpoint 를 얻어 `keepalive: true` 로 클릭을 보낸 뒤 창을 엽니다. 집계 요청이 실패해도 창 열기는 그대로 동작합니다.

Redis 키(모두 90일 TTL): `sb:push:notifs`(최근 id 목록) · `sb:push:notif:<id>`(발송 기록) · `sb:push:clicks:<id>`(총 클릭) · `sb:push:uniq:<id>`(클릭한 기기 해시 집합).

```bash
curl -s "https://sbdashboard-black.vercel.app/api/push-stats" -H "Authorization: Bearer $PUSH_ADMIN_SECRET"
```

### 일별 중복 제거 방문자 카운터 (`/api/visit`)

| 엔드포인트 | 인증 | 설명 |
| --- | --- | --- |
| `POST /api/visit` | 공개 | 본문 `{ visitorId, mode }` (`visitorId`: 영숫자·하이픈 8~64자, `mode`: `'pwa'` \| `'web'`). 오늘(`Asia/Seoul`) 기준 `sb:visits:YYYY-MM-DD`(전체) · `:pwa` · `:web` Set 에 중복 제거 저장하고 `sb:visit_hits:YYYY-MM-DD` 를 1 올림. 응답 `{ ok: true, date, uniqueToday }`. IP·UA·개인정보 원문은 저장하지 않음 |
| `GET /api/visit?days=7` | 관리자 | 최근 `days`일(기본 7, 최대 31, 오늘 포함 내림차순)의 `{ date, unique, pwa, web, hits }` 목록과 `today` 반환 |
| `DELETE /api/visit?date=YYYY-MM-DD&visitorId=...&hits=N` | 관리자 | 검증용 방문 기록 정리(`date` 생략 시 오늘 KST). `visitorId` 를 세 Set 에서 빼고, `hits=N` 이면 총 열람도 N회 되돌림 |

Redis 키(모두 90일 TTL): `sb:visits:<YYYY-MM-DD>` · `sb:visits:<YYYY-MM-DD>:pwa` · `sb:visits:<YYYY-MM-DD>:web` · `sb:visit_hits:<YYYY-MM-DD>`. `index.html` 은 `localStorage` `sb_visitor_id`(브라우저마다 랜덤 UUID 1개)와 `sessionStorage` `sb_visit_sent_date`(같은 탭·같은 날 중복 요청 방지)를 쓰고, 홈 화면 앱(`display-mode: standalone`)이면 `pwa`, 아니면 `web` 으로 보냅니다. `sw.js` 는 `/api/*` 를 가로채거나 캐시하지 않습니다(네트워크 전용).

## 관리자 페이지(`/admin`)와 동적 긴급 배너

관리자 전용 빠른 발송·배너 관리 페이지는 `admin.html`이며 `https://sbdashboard-black.vercel.app/admin.html`(cleanUrls 로 `/admin` 리다이렉트)에서 엽니다. `noindex, nofollow` 메타와 `X-Robots-Tag` 헤더가 붙고, 서비스워커(`sw.js`)는 `/admin`·`/api/*` 요청을 가로채거나 캐시하지 않습니다.

- **비밀번호**: 페이지 코드에는 비밀값을 두지 않습니다. 화면에서 입력한 `PUSH_ADMIN_SECRET` 을 요청 헤더 `Authorization: Bearer …` 에만 실어 보내며, 원할 때만 ‘이 브라우저에 기억하기’로 `localStorage` 키 `sb_admin_secret` 에 저장합니다.
- **즉시 알림**: 제목(기본 `모두의 저축은행 알림`)·본문을 `POST /api/send`(`urgency: "high"`)로 보냅니다. **발송 대상**에서 `전체 구독자` / `기존 5인 그룹` 을 골라 보내고(실제 인원 표시), ‘테스트 발송’을 체크하면 `dryRun: true` 로 기록만 남깁니다. 발송 기록에는 `전체` / `그룹` 뱃지가 붙습니다.
- **구독자·그룹 관리**: `GET /api/subscribers` 로 구독자별 기기 요약·푸시 서비스·구독 시각·그룹 상태를 보고 `[그룹 지정]` / `[그룹 해제]`(`PATCH /api/subscribers`)로 `core` 그룹을 관리합니다.
- **즉시 배너**: 배너 문구를 `POST /api/banner` 로 등록하면 재배포 없이 1~2초 내 대시보드 배너와 이슈 탭 카드가 갱신됩니다. ‘배너 내리기’는 `DELETE /api/banner`(전체), 개별 ‘내리기’는 `DELETE /api/banner?id=…` 입니다. ‘알림 + 배너 함께 보내기’는 배너 등록 후 알림을 발송합니다.
- **현황**: `GET /api/push-status`(구독자 수), `GET /api/push-stats`(최근 발송별 `sent`·`clicks`·`uniqueClicks`), `DELETE /api/push-stats?id=…`(기록 삭제), `GET /api/visit?days=7`(오늘·최근 7일 일별 유니크 방문자 · PWA 앱/웹 링크 구분 · 총 열람).

### 동적 배너 API

| 엔드포인트 | 인증 | 설명 |
| --- | --- | --- |
| `GET /api/banner` | 공개 | Redis `sb:banner:active` 의 배너 목록 `{ ok, count, banners: [{ id, date, level, title, lead?, body?, src?, link?, createdAt }], checkedAt }` 반환 (`Cache-Control: no-store`) |
| `POST /api/banner` | 관리자 | 본문 `{ title, level?, date?, lead?, body?, src?, link?, points?, id?, mode? }`. `id` 가 있으면 해당 항목 수정, `mode: "add"` 는 목록에 추가(최대 10건), 기본은 활성 배너를 이 배너 하나로 교체 |
| `DELETE /api/banner` | 관리자 | `?id=<bannerId>` 해당 배너만 제거, `id` 없이 호출하면 동적 배너 전체 비우기 |

`index.html` 의 정적 `URGENT_ISSUES` 배열은 그대로 유지되고, 페이지 로드·탭 복귀·60초마다 `GET /api/banner` 결과를 앞에 합쳐 `#urgent-banner` 와 `이슈` 탭의 `🚨 긴급 이슈` 카드를 다시 그립니다. API 가 실패해도 정적 항목은 그대로 보입니다.

### 열어 둔 화면 자동 갱신 · 푸시 수신 즉시 반영 (`sw.js` v9)

- **새 배포 자동 반영**: `index.html` 이 `ServiceWorkerRegistration` 을 보관하고 화면이 보일 때(`visibilitychange`)와 보이는 동안 3분마다 `reg.update()` 로 새 서비스워커를 확인합니다(최소 30초 쿨다운). 새 서비스워커(`skipWaiting` + `clients.claim()`)가 활성화돼 `controllerchange` 가 오면 `window.location.reload()` 로 최신 화면을 반영합니다. 최초 방문(컨트롤러 없음)에는 새로고침하지 않고 `reloading` 플래그로 중복 새로고침을 막습니다.
- **푸시 수신 즉시 배너 갱신**: `sw.js` 의 `push` 핸들러가 열려 있는 비-관리자 대시보드 창에 `postMessage({ type: 'PUSH_RECEIVED', notificationId })` 를 보내면 `index.html` 이 1분 주기를 기다리지 않고 `loadDynamicBanners()` 를 바로 실행합니다.
- **보고 있는 중이면 즉시 확인 집계**: 열린 대시보드 창 중 하나라도 `visibilityState === 'visible'` 또는 `focused` 이면 알림(`showNotification`)은 그대로 띄우되, 안 읽은 배지(`incrementUnreadBadge`)와 `unreadIds` 적재(`badgeAddId`)는 건너뛰고 바로 `POST /api/push-click`(`tag: 'app-open'`)으로 확인을 보고합니다. `unreadIds` 에 넣지 않으므로 나중에 `CLEAR_BADGE` 가 같은 알림을 다시 보고하지 않습니다. 열린 보이는 창이 없을 때만 기존처럼 배지에 쌓습니다.

### 직행 웹훅 — `POST /api/webhook-issue` (뮤즈 등 외부 AI 연동)

외부 AI(메타 '뮤즈' 등)가 시장/기업 리스크 이슈를 감지하면 **검수·재배포 없이 1~2초 안에** 대시보드 배너·`이슈` 탭에 등록하고 전체 웹 푸시까지 바로 보내는 엔드포인트입니다. 인증은 `/api/send`·`/api/banner` 와 같은 Vercel 환경변수 `PUSH_ADMIN_SECRET` 을 그대로 씁니다(추가 환경변수 없음).

```bash
curl -X POST https://sbdashboard-black.vercel.app/api/webhook-issue \
  -H "Authorization: Bearer $PUSH_ADMIN_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "OO캐피탈 대부업 익스포저 확대",
    "lead": "저축은행 3개사 관련 채권 1,200억원 — 추가 충당금 우려",
    "level": "high",
    "src": "한국경제 2026.12.18",
    "link": "https://www.hankyung.com/article/...",
    "points": ["관련 사채 잔액 1,200억원", "3분기 충당금 적립률 82%"]
  }'
```

| 필드 | 필수 | 설명 |
| --- | --- | --- |
| `title` | ✅ | 이슈 제목(120자 제한, 필수) |
| `lead` / `body` | | 1~2줄 요약 / 상세(선택) |
| `level` | | `high`(긴급, 기본) 또는 `watch`(주목 → 대시보드에서는 `notice`) |
| `date` | | 표시 날짜, 생략 시 오늘(KST) `YYYY.MM.DD` |
| `src` / `link` / `points` | | 출처명 / 원문 링크(`http://`·`https://`만 허용, `javascript:` 등 제거) / 핵심 포인트 문자열 배열(최대 5개) |
| `sendPush` | | 기본 `true`. `false` 면 배너만 등록하고 푸시는 보내지 않음 |
| `pushTitle` / `pushBody` | | 푸시 제목(기본 `🚨 모두의 저축은행 이슈 알림`) / 본문(기본 `title`) |
| `dryRun` | | `true` 면 Redis 배너 저장·실제 푸시 발송 없이 검증 응답만 반환 |

- 동작: Redis `sb:banner:active` 에 새 배너를 **맨 앞**에 추가(최대 10건 유지, 같은 `title`+`date` 는 중복으로 쌓지 않고 맨 앞으로 갱신) → `sendPush !== false` 이면 전체 구독자에게 `urgency: 'high'`, `url: '/?tab=issues'` 로 즉시 발송하고 발송 기록(클릭 집계용 `notificationId`)을 남김(만료 404/410 구독은 정리).
- 응답: `{ ok: true, dryRun, banner, push: { sent, failed, removed, total, notificationId, recorded } }`
- 오류: 인증 없음·불일치 `401 unauthorized`, `title` 없음 `400 title_required`, 잘못된 메서드 `405`, Redis 미설정 `503 redis_not_configured`

## 준법감시 탭 (Compliance Intelligence) — 1단계 MVP

`준법감시` 탭은 `compliance-desk.js`(지연 로드)와 `compliance-data.json`(탭 진입 시 fetch·메모리 캐시)으로 동작합니다. `index.html`에는 탭 버튼과 빈 컨테이너(`#compliance-root`)만 있어 초기 로딩 용량에 영향이 없고, 두 파일은 `sw.js` v21에서 Stale-While-Revalidate로 캐시합니다(`vercel.json` 헤더 포함).

- 데이터(추측·임의 생성 없음): 국가법령정보센터(law.go.kr) 현행 조문 229개(법령 11개 — 상호저축은행법·금융소비자 보호에 관한 법률·신용정보의 이용 및 보호에 관한 법률과 각 시행령·감독규정·시행세칙)와 금융감독원(fss.or.kr) 검사제재현황 제재내용 공개안 19건(2024~2026년 제재조치일 기준 저축은행). 모든 조문에 `id·lawId·tier·articleNo·title·text·effectiveDate·delegatesTo·cites·topics·sourceUrl·asOfDate`가 있고, 제재사례의 `violatedArticleIds`는 조문과 양방향(`sanctionIds`)으로 연결됩니다. 공개일자처럼 원문에서 확인되지 않는 필드는 `미확인`으로 둡니다.
- 엔진: LLM·생성형 AI·외부 AI API 없이 정적 JSON + 규칙 기반 검색(약칭/동의어 확장·조문번호·가중치)·인덱싱·SVG 관계도. 내부 문서 업로드·고객정보 수집·외부 AI 호출 없음(Zero-Data). 즐겨찾기는 `localStorage`의 `sb_cd_favs`에만 저장합니다.
- ① 종합 대시보드: 통합 검색(Enter 시 ②로 이동), 핵심 3법 바로가기 칩, 최근 제재·시행 예정 규제·빈발 위반 조항 TOP, 연도별/유형별/법령별 제재 차트, 기존 규제·정책 동향 카드.
- ② 법령 통합 검색: 약칭·동의어 사전(`금소법`=`금융소비자 보호에 관한 법률`, `저축은행법`=`상호저축은행법`, `신정법`=`신용정보법` 등)·조문번호(`제19조`)·가중치 검색, 법령 가족/위계 필터, 즐겨찾기, 조문별 연결 제재사례·관계도·다단 비교 점프.
- ③ 법령 관계도: 선택 조항 중심 SVG 네트워크(노드 클릭 상세, 중심 재구성, 확대/축소, 모바일 가로 스크롤). 연결선 범례 — 파란 실선=위임, 녹색 점선=인용, 보라 점선=업무주제, 주황 실선=제재 위반근거, 회색 점선=참고/해석.
- ④ 조문 다단 비교: 법률 계열을 고르면 `법률 | 시행령 | 감독규정 | 시행세칙`을 PC에서는 가로 다단, 모바일에서는 위계 탭으로 전환해 비교. 기준 조문·주제 선택, 위임·인용 조문 강조, 시행일, 원문 복사, 관계도/제재 점프.
- ⑤ 제재사례 분석: 연도별·유형별·위반 법령/조항별 통계, 회사·법령·유형·키워드·조항 필터, 상세 모달(위반 조항 클릭 시 ② 검색의 해당 조문으로 이동, ②의 연결 제재에서 ⑤ 조항 필터로 양방향 이동).
- 검증: 모바일 390×844·PC 1280×900에서 8탭 전환, 지연 로딩, 동의어 검색, SVG 관계도, 다단 비교, 제재↔조문 양방향 이동, 구 `?tab=regs`/`#regs`/`?tab=issues&sub=regs` 호환, 일본어 전환, 콘솔 에러 0, 가로 넘침 0을 확인했습니다.

## 준법감시 2단계 — 업무별 교차 탐색 · 법령해석·비조치의견서 · 신·구 조문 비교

2단계는 `compliance-p2.js`와 `compliance-phase2.json`으로 분리해 **⑥⑦⑧ 세그먼트를 처음 열 때만** 내려받습니다(`compliance-desk.js`가 `<script>`를 지연 삽입 → `compliance-phase2.json`은 그때 1회 fetch 후 메모리 캐시). `index.html`과 `compliance-data.json`은 2단계 때문에 커지지 않았고, 조문·제재사례는 `articleId`·`sanctionId` 참조만 저장합니다. `sw.js` v26부터 두 파일을 Stale-While-Revalidate로 캐시하며 `vercel.json`에도 헤더가 있습니다.

- ⑥ 업무별 교차 탐색(Cross-Law Explorer): 8개 실무 영역(여신심사·한도·PF / 수신·금리·약관 / 금융소비자보호·광고·판매 / 신용정보·개인정보 / 자산건전성·대손충당금 / 내부통제·지배구조·대주주 / IT·정보보호·전자금융 / 자금세탁방지·고객확인)별로 3법·하위법령 조문을 법령 가족 필터와 함께 모으고, 연결된 제재사례·법령해석을 같은 화면에 보여 줍니다. 조문 카드는 3줄 요약·칩 최대 2개(+N)이고 `② 검색`·`④ 비교`·`⑤ 제재`로 바로 이동합니다.
- ⑦ 금융위 법령해석·비조치의견서: 금융위원회 금융규제·법령해석포털(better.fsc.go.kr) 공개 회신사례 41건(법령해석 24·비조치의견서 17, 2015~2026년 회신일)을 원문 그대로 수록(회신일·일련번호·제목·질의 요지·회답·이유·관련 조문 ID·원문 링크). 키워드·회신 구분·관련 법령 필터, `#cd-modal-host` 상세 모달(스크롤 위치 유지), 관련 조문 `② 검색` 점프.
- ⑧ 신·구 조문 비교(Amendment Diff): law.go.kr 공개 신구조문대비표·제정·개정이유 기준 최근 개정 18건(상호저축은행법·시행령·감독규정, 금소법·시행령·감독규정, 신용정보법·시행령·감독규정). 개정 이력·변경 조문 선택, PC 2단(종전/개정)·모바일 종전/개정 탭 전환과 상하 카드, `del`/`ins` 하이라이트, 개정이유 전문·원문 링크.
- JA: 새 UI 문구와 법령명은 `tools/i18n/extra.json` + `build.py`로 반영했고, `tools/i18n/engine.js`에서 `제22조의2`·`제19조` 같은 조문 번호를 금액(`兆ウォン`)으로 바꾸지 않도록 고쳤습니다(조문 번호는 `第22条の2`로 표기).
- 검증: 로컬·실서버(`https://sbdashboard-black.vercel.app/?tab=compliance&notrack=1`) PC 1280×900·모바일 390×844, 초기 로드 시 `compliance-p2.js`·`compliance-phase2.json` 미요청→⑥ 클릭 시 1회 로드, JA 전환 시 `兆ウォン` 오변환 0, 콘솔 에러 0, 가로 넘침 0을 확인했습니다.

## 건전성 탭 (Risk Desk) — 1차·2차·3차

`건전성` 탭은 `risk-desk.js`(지연 로드)와 `risk-guide.json`·`risk-phase2.json`·`risk-radar.json`(해당 화면을 열 때만 fetch·메모리 캐시)으로 동작합니다. 모든 계산·체크리스트·퀴즈 점수는 브라우저 안에서만 처리하고, 저장은 `localStorage`에만 합니다(Zero-Data).

- 1차: ② 실무 계산기(등급별 잔액·KPI / 시나리오·역산) · ③ 규정·판단 가이드(선택형 내비게이터 / 규정 검색)
- 2차: ④ 업무 캘린더(체크리스트 / 주요 금융·공시 일정) · ⑤ 실무 아카데미(용어 사전 / 실무 사례·검사 대응 / 판단 퀴즈 12문항). 경쟁사 비교(Peer Monitor)는 2026-12-22 7탭 통합 때 상단 세그먼트에서 제거했습니다(분석·시계열 탭의 순위·포지셔닝·3사 비교와 중복).
- 3차(기본 첫 화면): ① 리스크 레이더(Risk Radar) — `risk-radar.json` 지연 로드. 서브 세그먼트 2개: `일간 브리핑·지표`(일간 건전성 브리핑 3~4줄 + 핵심 판단 포인트 3 + 건전성·리스크 지표 카드 5) / `보도자료·PF/업종`(금융위·금감원 최신 보도자료·감독 동향 5 + 부동산 PF·경공매·취약업종 카드 4). 지표 카드는 시장현황 탭과 중복되는 한·미 기준금리·국고채·환율을 빼고 저축은행 연체율·은행 원화대출 연체율·PF대출 연체율·전국 미분양 주택·전 금융권 가계대출 증감 5개만 둡니다. AI 자유 질의응답은 넣지 않습니다.
- `risk-radar.json`은 평일 17:00 자동 업데이트(`🏦 저축은행 대시보드 자동 업데이트`)가 갱신합니다. 최상위 `updatedAt`("YYYY-MM-DD HH:MM KST") · `meta`(asOfDate·disclaimer) · `dailyBriefing` · `regulators` · `marketIndicators` · `sectorWatch` 구조이고, 모든 콘텐츠에 `*_ja` 일본어 필드를 둡니다.
- 상단 세그먼트는 5개 실무 도구(`① 리스크 레이더 · ② 실무 계산기 · ③ 규정·판단 가이드 · ④ 업무 캘린더 · ⑤ 실무 아카데미`)를 1줄 가로 스크롤 필로 보여 주며 좌우 `‹ ›` 화살표·양끝 페이드·5점 인디케이터가 자동 연동됩니다. `CALC_REGIMES` 레지스트리와 `standard` 태그는 K-IFRS 9호 확장 포인트로 그대로 유지합니다.
- `localStorage` 키: `sb_risk_checklist_v1`(업무 체크리스트), `sb_risk_inspect_v1`(검사·감사 대응 체크리스트), `sb_risk_quiz_v1`(퀴즈 최고·최근 점수·횟수)

### K-IFRS 제1109호 확장 포인트

- **계산 체계 레지스트리**: `risk-desk.js`의 `CALC_REGIMES`에 체계별 플러그인을 등록합니다. 현재 `fss`(감독규정 최저 적립률)만 등록되어 있고, `window.RiskDesk.registerRegime('ifrs9', { standard: 'ifrs9', rates(state), computeBase(state), cleanup(state, base), target(state, base), downgrade(state, base) })`로 K-IFRS 9호 계산기를 추가할 수 있습니다. 화면 코드는 `computeBase()`·`calcCleanup()`·`calcTarget()`·`calcDowngrade()`·`effRates()` 래퍼와 `state.regime`만 사용합니다.
- **기준 태그**: `risk-guide.json`·`risk-phase2.json`의 모든 카드·용어·사례·퀴즈에 `standard: "fss" | "ifrs9" | "common"`을 두고 `meta.standards`에 목록을 둡니다. `matchesStandard()` 필터 훅과 `state.standardFilter`(기본 `all`)가 있어 K-IFRS 9호 기준 전환·비교 필터를 바로 얹을 수 있습니다.

## 카카오톡 인앱 브라우저 → 외부 브라우저 전환

카카오톡으로 링크를 열면 카톡 안의 간이 브라우저에서는 웹 푸시(알림) 구독이 막히므로, `index.html` 맨 위(또는 `head`)의 인라인 스크립트가 카톡 UA(`KAKAOTALK`)를 감지해 `kakaotalk://web/openExternal?url=…` 로 외부 브라우저 열기를 시도합니다.

- 자동 전환은 숨은 `iframe` 으로 호출합니다(스킴을 처리할 앱이 없어도 현재 페이지가 그대로 남도록).
- 화면에는 안내 배너를 두지 않습니다. 자동 전환만 동작하며, 필요할 때 `window.SB_EXT.open()` 이 `location.href` 로 스킴을 다시 호출하고, 안드로이드에서는 실패 시 `intent://…#Intent;scheme=https;package=com.android.chrome;…;end` 로 기본 브라우저 열기를 한 번 더 시도합니다.
- 일반 Chrome·Safari·Edge, 홈 화면 앱(`display-mode: standalone`), headless 브라우저에서는 동작하지 않습니다.
- 중복 리다이렉트 방지: `sessionStorage['sb-ext-try']` 로 15초 안의 재시도를 막습니다.

## 🚨 긴급 이슈 추가

`index.html`의 `const URGENT_ISSUES = [];` 배열에 항목을 넣으면 요약 탭 최상단 배너와 이슈 탭 최상단 카드가 자동으로 그려집니다(배열이 비면 둘 다 숨김). 배포 없이 바로 바꾸려면 관리자 페이지(`/admin`)에서 동적 배너를 등록하세요.

```js
URGENT_ISSUES.push({
  date: '2026.12.18',
  level: 'high',        // 'high'(긴급) | 'notice'(주목)
  title: '제목',
  lead: '한두 줄 요약',
  body: '상세(선택)',
  src: '출처(선택)',
  link: 'https://…'     // 원문(선택)
});
```

일본어 화면용 문구는 `tools/i18n/extra.json`에 한국어 원문을 키로 추가한 뒤 `python3 tools/i18n/build.py`를 실행합니다.
