/**
 * SCC 0521 챌린지 결산 — BigQuery → Google Sheets 적재
 *
 * 셋업:
 * 1. https://script.google.com → New project
 * 2. 이 코드를 Code.gs 에 붙여넣기, appsscript.json 도 함께 교체
 * 3. Services(서비스 추가) → BigQuery API v2 추가
 * 4. Project Settings → Google Cloud Platform Project → stair-crusher-club 으로 변경 (project number 필요)
 * 5. 첫 실행: refreshSheet() 직접 실행 → OAuth 동의
 * 6. installTrigger() 한 번 실행 → 5분 트리거 자동 등록
 */

const PROJECT_ID = 'stair-crusher-club';
const CHALLENGE_ID = '568aca8f-b458-4a6d-92e6-8b09e75e22b2';
const CHALLENGE_DATE_KST = '2026-05-21';
const SHEET_ID = '1Y24Z74Dep-F567_8FKL-j81xawA-LF_kP9bDzf-7-8Q';
const TAB = 'data';
const GOAL = 1042;

function buildSql() {
  return `
WITH
rank_data AS (
  SELECT cr.user_id, cr.contribution_count, su.nickname
  FROM \`stair-crusher-club.scc_rds_public.challenge_rank\` cr
  LEFT JOIN \`stair-crusher-club.scc_rds_public.scc_user\` su ON su.user_id = cr.user_id
  WHERE cr.challenge_id = '${CHALLENGE_ID}'
    AND cr.aggregation_period IS NULL
),
participation AS (
  SELECT COUNT(DISTINCT user_id) AS n
  FROM \`stair-crusher-club.scc_rds_public.challenge_participation\`
  WHERE challenge_id = '${CHALLENGE_ID}'
),
contrib AS (
  SELECT *
  FROM \`stair-crusher-club.scc_rds_public.challenge_contribution\`
  WHERE challenge_id = '${CHALLENGE_ID}'
    AND DATE(created_at, 'Asia/Seoul') = '${CHALLENGE_DATE_KST}'
),
region_raw AS (
  SELECT COALESCE(b1.address_si_do, b2.address_si_do, b3.address_si_do) AS si_do_raw
  FROM contrib cc
  LEFT JOIN \`stair-crusher-club.scc_rds_public.place_accessibility\` pa ON pa.id = cc.place_accessibility_id
  LEFT JOIN \`stair-crusher-club.scc_rds_public.place\` p1 ON p1.id = pa.place_id
  LEFT JOIN \`stair-crusher-club.scc_rds_public.building\` b1 ON b1.id = p1.building_id
  LEFT JOIN \`stair-crusher-club.scc_rds_public.building_accessibility\` ba ON ba.id = cc.building_accessibility_id
  LEFT JOIN \`stair-crusher-club.scc_rds_public.building\` b2 ON b2.id = ba.building_id
  LEFT JOIN \`stair-crusher-club.scc_rds_public.place_review\` pr ON pr.id = cc.place_review_id
  LEFT JOIN \`stair-crusher-club.scc_rds_public.place\` p3 ON p3.id = pr.place_id
  LEFT JOIN \`stair-crusher-club.scc_rds_public.building\` b3 ON b3.id = p3.building_id
),
region_norm AS (
  SELECT CASE
    WHEN si_do_raw LIKE '서울%' THEN '서울특별시'
    WHEN si_do_raw LIKE '부산%' THEN '부산광역시'
    WHEN si_do_raw LIKE '대구%' THEN '대구광역시'
    WHEN si_do_raw LIKE '인천%' THEN '인천광역시'
    WHEN si_do_raw LIKE '광주%' THEN '광주광역시'
    WHEN si_do_raw LIKE '대전%' THEN '대전광역시'
    WHEN si_do_raw LIKE '울산%' THEN '울산광역시'
    WHEN si_do_raw LIKE '세종%' THEN '세종특별자치시'
    WHEN si_do_raw LIKE '경기%' THEN '경기도'
    WHEN si_do_raw LIKE '강원%' THEN '강원도'
    WHEN si_do_raw LIKE '충북%' OR si_do_raw LIKE '충청북%' THEN '충청북도'
    WHEN si_do_raw LIKE '충남%' OR si_do_raw LIKE '충청남%' THEN '충청남도'
    WHEN si_do_raw LIKE '전북%' OR si_do_raw LIKE '전라북%' THEN '전라북도'
    WHEN si_do_raw LIKE '전남%' OR si_do_raw LIKE '전라남%' THEN '전라남도'
    WHEN si_do_raw LIKE '경북%' OR si_do_raw LIKE '경상북%' THEN '경상북도'
    WHEN si_do_raw LIKE '경남%' OR si_do_raw LIKE '경상남%' THEN '경상남도'
    WHEN si_do_raw LIKE '제주%' THEN '제주특별자치도'
    ELSE NULL
  END AS si_do
  FROM region_raw
)
SELECT 'total' AS kind, CAST(NULL AS INT64) AS ord, CAST(NULL AS STRING) AS label, COALESCE(SUM(contribution_count), 0) AS cnt FROM rank_data
UNION ALL SELECT 'participants', CAST(NULL AS INT64), CAST(NULL AS STRING), n FROM participation
UNION ALL SELECT 'contributors', CAST(NULL AS INT64), CAST(NULL AS STRING), COUNTIF(contribution_count > 0) FROM rank_data
UNION ALL SELECT 'hour', EXTRACT(HOUR FROM DATETIME(created_at, 'Asia/Seoul')), CAST(NULL AS STRING), COUNT(*) FROM contrib GROUP BY 2
UNION ALL SELECT 'content', 1, '외부 접근성', COUNTIF(place_accessibility_id IS NOT NULL) FROM contrib
UNION ALL SELECT 'content', 2, '건물 접근성', COUNTIF(building_accessibility_id IS NOT NULL) FROM contrib
UNION ALL SELECT 'content', 3, '방문리뷰', COUNTIF(place_review_id IS NOT NULL) FROM contrib
UNION ALL SELECT 'region', CAST(NULL AS INT64), COALESCE(si_do, '(미상)'), COUNT(*) FROM region_norm GROUP BY si_do
UNION ALL
SELECT 'top', rn, COALESCE(nickname, '이름 없음'), contribution_count FROM (
  SELECT nickname, contribution_count,
         ROW_NUMBER() OVER (ORDER BY contribution_count DESC, user_id) AS rn
  FROM rank_data
) WHERE rn <= 5
ORDER BY kind, ord
  `.trim();
}

function runQuery_(sql) {
  const request = { query: sql, useLegacySql: false };
  let res = BigQuery.Jobs.query(request, PROJECT_ID);
  const jobId = res.jobReference.jobId;
  let waited = 0;
  while (!res.jobComplete && waited < 30000) {
    Utilities.sleep(500);
    waited += 500;
    res = BigQuery.Jobs.getQueryResults(PROJECT_ID, jobId);
  }
  if (!res.jobComplete) throw new Error('BigQuery query timeout');
  const fields = res.schema.fields.map(f => f.name);
  return (res.rows || []).map(row => {
    const o = {};
    fields.forEach((name, i) => { o[name] = row.f[i].v; });
    return o;
  });
}

function refreshSheet() {
  const rows = runQuery_(buildSql());
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(TAB) || ss.insertSheet(TAB);

  const out = [['type', 'key', 'label', 'value']];
  rows.forEach(r => {
    out.push([
      r.kind || '',
      r.ord == null ? '' : r.ord,
      r.label == null ? '' : r.label,
      r.cnt == null ? '' : Number(r.cnt),
    ]);
  });

  // 마지막에 goal과 갱신 시각 추가
  out.push(['goal', '', '', GOAL]);
  const tz = 'Asia/Seoul';
  const stamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');
  out.push(['updated', '', '', stamp]);

  sheet.clear();
  sheet.getRange(1, 1, out.length, 4).setValues(out);
  Logger.log(`적재 완료: ${out.length - 1} rows, updated=${stamp}`);
}

function installTrigger() {
  // 기존 트리거 제거 후 5분 트리거 새로 등록
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'refreshSheet') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('refreshSheet').timeBased().everyMinutes(5).create();
  Logger.log('5분 트리거 등록 완료');
}

function uninstallTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'refreshSheet') ScriptApp.deleteTrigger(t);
  });
  Logger.log('모든 트리거 제거 완료');
}
