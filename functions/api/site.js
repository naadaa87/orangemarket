/** GET /api/site — 관리자가 바꾼 공지·행사·오픈 준비 현황을 홈페이지에 내려줍니다 */
import { getSetting, handle, json, kstDay, openDb } from "../_lib/core.js";

export const onRequestGet = ({ env }) => handle(async () => {
  const db = await openDb(env);
  if (!db) return json({ ready: false });
  const today = kstDay();
  const { results } = await db.prepare(
    `SELECT type, title, body, starts_on, ends_on, created_at FROM posts
     WHERE published = 1 AND (starts_on IS NULL OR starts_on <= ?1) AND (ends_on IS NULL OR ends_on >= ?1)
     ORDER BY COALESCE(starts_on, created_at) DESC LIMIT 30`).bind(today).all();
  return json({ ready: true, topbar: await getSetting(db, "topbar"), progress: await getSetting(db, "progress"), posts: results },
    200, { "Cache-Control": "public, max-age=60" });
});
