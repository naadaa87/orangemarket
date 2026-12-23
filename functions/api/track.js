/**
 * POST /api/track — 방문 집계
 * 날짜·페이지·유입경로별 횟수만 더합니다. 개인을 알아볼 수 있는 값이나 IP, 방문자 번호는 저장하지 않습니다.
 */
import { handle, json, kstDay, openDb, readBody } from "../_lib/core.js";

const PAGES = new Set(["/", "/brand", "/category", "/deals", "/stores", "/store-detail", "/business", "/supply", "/membership",
  "/faq", "/notify", "/signup", "/guide", "/guide-bulk-storage", "/guide-refurb", "/guide-supplier-overstock", "/guide-warehouse-shopping"]);
const SOURCES = [
  [/(^|\.)naver\.com$/, "네이버"], [/(^|\.)google\.[a-z.]+$/, "구글"], [/(^|\.)(daum\.net|kakao\.com)$/, "다음·카카오"],
  [/(^|\.)bing\.com$/, "빙"], [/(^|\.)instagram\.com$/, "인스타그램"], [/(^|\.)(facebook\.com|fb\.com)$/, "페이스북"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "유튜브"],
  [/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/, "AI 검색"],
  [/(^|\.)(hmkholdings\.com|hmkstorage\.com|hmkpartner\.com|kimjaedong\.com|orangeliveon\.com|orangemembership\.com)$/, "HMK 그룹 사이트"],
];

export const onRequestPost = ({ request, env }) => handle(async () => {
  const b = await readBody(request);
  if (!PAGES.has(b.path)) return json({ ok: true });
  if (/bot|crawl|spider|slurp|headless|preview/i.test(request.headers.get("User-Agent") || "")) return json({ ok: true });
  const db = await openDb(env);
  if (!db) return json({ ok: true });
  let source = "직접 방문";
  if (typeof b.source === "string" && b.source) {
    const ai = SOURCES[7];
    const hit = ai[0].test(b.source) ? ai : SOURCES.find(([re]) => re.test(b.source));
    source = hit ? hit[1] : "기타 사이트";
  }
  await db.prepare(
    `INSERT INTO traffic(day, path, source, views, visits) VALUES(?1, ?2, ?3, 1, ?4)
     ON CONFLICT(day, path, source) DO UPDATE SET views = views + 1, visits = visits + ?4`)
    .bind(kstDay(), b.path, source, b.first === true ? 1 : 0).run();
  return json({ ok: true });
});
