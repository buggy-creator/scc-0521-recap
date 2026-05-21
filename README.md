# SCC 0521 챌린지 결산 — 라이브 대시보드

**Live**: https://buggy-creator.github.io/scc-0521-recap/

5월 21일 세계 접근성의 날 챌린지 결산 페이지. BigQuery → Google Sheets (5분 주기) → 정적 GitHub Pages.

## 아키텍처

```
[BigQuery]                    [Google Sheets]              [GitHub Pages]
   ↑                                 ↑                            ↑
   │ rds_public.challenge_*          │ 평탄화된 type|key|label|value  │ index.html
   │                                 │                            │ korea-map.js
   └─ Apps Script (5분 트리거) ─────────┘                            └─ 클라이언트가 gviz API로 fetch
```

## Apps Script 셋업 (최초 1회)

1. https://script.google.com 접속 → **New project**
2. 좌측 `Code.gs` 내용을 `apps-script/Code.gs` 의 내용으로 교체
3. 좌측 톱니바퀴(설정) → **Show "appsscript.json" manifest file in editor** 켜기
4. `appsscript.json`을 `apps-script/appsscript.json` 으로 교체
5. 좌측 **Services**(+ 버튼) → **BigQuery API** 추가 (v2)
6. 좌측 **Project Settings** → **Google Cloud Platform (GCP) Project** → **Change project** → 다음 입력:
   - Project number: `337564009979`  (stair-crusher-club)
7. 에디터 상단에서 `refreshSheet` 함수 선택 → **Run** → OAuth 동의 → 첫 적재
   - "권한 인증되지 않음" 등 메시지는 모두 승인
8. `installTrigger` 함수 선택 → **Run** → 5분 주기 트리거 자동 등록
9. 좌측 시계 아이콘(**Triggers**)에서 `refreshSheet` 트리거가 5분 간격으로 등록됐는지 확인

이후 5분마다 자동 갱신됩니다.

## 데이터 시트

- Spreadsheet: https://docs.google.com/spreadsheets/d/1Y24Z74Dep-F567_8FKL-j81xawA-LF_kP9bDzf-7-8Q
- 탭: `data`
- 컬럼: `type | key | label | value`
- 공개(누구나 읽기 가능)

## 정적 사이트 로컬 미리보기

```bash
python3 -m http.server 8000
# → http://localhost:8000/
```
