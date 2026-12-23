/**
 * /api/admin/* — 관리자 기능
 *
 * 권한은 화면이 아니라 여기서 확인합니다.
 *   viewer   KPI와 목록 조회 (개인정보는 가려서 내려감)
 *   manager  + 문의·회원 처리, 공지·행사, 개인정보 열람, 내려받기
 *   owner    + 삭제, 관리자 계정, 설정, 활동 기록
 */
import {
  DAY, HttpError, LEAD_TYPES, WIPE_LEAD, addDays, clean, clearLimit, currentUser, endSession, getSetting, handle, hashPk, ipKey, isDate,
  isEmail, isPk, issueToken, json, kstDay, leadStatement, limit, normEmail, openDb, peekToken, purge, putSetting, readBody,
  safeEqual, sha256, startSession, useToken, verifyPk, withdraw,
} from "../../_lib/core.js";

const RANK = { viewer: 1, manager: 2, owner: 3 };
const LEAD_STATUS = ["new", "progress", "replied", "closed"];
const PER = 30;

/* ---------- 공통 ---------- */
const audit = (c, action, target = "", detail = "") =>
  c.db.prepare("INSERT INTO audit(at, admin_id, admin_name, action, target, detail) VALUES(?,?,?,?,?,?)")
    .bind(new Date().toISOString(), c.me ? c.me.id : null, c.me ? c.me.name : null, action, String(target).slice(0, 120), String(detail).slice(0, 400));
const me = (a) => a && { id: a.id, name: a.name, email: a.email, role: a.role };
const like = (q) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;
const pageOf = (url) => Math.max(1, Math.min(1000, parseInt(url.searchParams.get("page"), 10) || 1));

const maskName = (v) => v && (v.length < 2 ? "*" : v[0] + "*".repeat(Math.max(1, v.length - 2)) + (v.length > 2 ? v[v.length - 1] : ""));
const maskPhone = (v) => v && v.replace(/^(\d+)-?(\d+)-?(\d{4})$/, "$1-****-$3");
const maskEmail = (v) => v && v.replace(/^(.{1,2})[^@]*(@.*)$/, "$1***$2");
function mask(c, row) {
  if (RANK[c.me.role] >= RANK.manager) return row;
  const r = { ...row, name: maskName(row.name), phone: maskPhone(row.phone), email: maskEmail(row.email) };
  if ("memo" in r) r.memo = null;
  if ("data" in r) r.data = {};
  if ("biz_no" in r) r.biz_no = r.biz_no && "***-**-*****";
  return r;
}
const parse = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };

/* ---------- 조회 조건 ---------- */
function leadWhere(src) {
  const w = ["status != 'erased'"], v = [];
  const type = src("type"), status = src("status"), q = clean(src("q"), 60), from = src("from"), to = src("to");
  if (LEAD_TYPES.includes(type)) { w.push("type = ?"); v.push(type); }
  if (status === "overdue") { w.push("replied_at IS NULL AND status IN ('new','progress') AND due_at < ?"); v.push(new Date().toISOString()); }
  else if (status === "open") w.push("status IN ('new','progress')");
  else if (LEAD_STATUS.includes(status)) { w.push("status = ?"); v.push(status); }
  // 오픈 알림은 답변할 문의가 아니므로, 유형을 고르지 않고 처리 상태로 찾을 때는 뺍니다 (KPI의 숫자와 같게)
  if (["new", "progress", "open", "overdue"].includes(status) && !LEAD_TYPES.includes(type)) w.push("type != 'notify'");
  if (src("marketing") === "1") w.push("marketing = 1");
  if (isDate(from || "")) { w.push("day >= ?"); v.push(from); }
  if (isDate(to || "")) { w.push("day <= ?"); v.push(to); }
  return { w, v, q, cols: ["name", "phone", "email", "company", "region", "data"] };
}
function memberWhere(src) {
  const w = ["status != 'withdrawn'"], v = [];
  const status = src("status"), type = src("type"), q = clean(src("q"), 60);
  if (status === "active" || status === "suspended") { w.push("status = ?"); v.push(status); }
  if (status === "bizpending") w.push("biz_status = 'pending'");
  if (type === "personal" || type === "business") { w.push("type = ?"); v.push(type); }
  if (src("marketing") === "1") w.push("marketing = 1");
  return { w, v, q, cols: ["name", "phone", "email", "company", "region", "no"] };
}
function finish(c, f) {
  if (f.q) {
    // 조회 전용 계정이 검색으로 가려진 개인정보를 알아내지 못하게 합니다
    const cols = RANK[c.me.role] >= RANK.manager ? f.cols : ["region"];
    f.w.push("(" + cols.map((k) => `${k} LIKE ? ESCAPE '\\'`).join(" OR ") + ")");
    cols.forEach(() => f.v.push(like(f.q)));
  }
  return { sql: f.w.join(" AND "), v: f.v };
}

/** 엑셀에서 수식으로 실행되지 않게 처리한 CSV */
function csv(head, rows) {
  const cell = (x) => {
    let s = x === null || x === undefined ? "" : String(x);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
const reasonOf = (b) => {
  const r = clean(b.reason, 200);
  if (r.length < 4) throw new HttpError(400, "내려받는 이유를 4자 이상 적어 주세요.");
  return r;
};

/* ---------- KPI ---------- */
async function kpi(c) {
  const days = [7, 30, 90].includes(+c.url.searchParams.get("days")) ? +c.url.searchParams.get("days") : 30;
  const today = kstDay();
  const from = addDays(today, 1 - days), prev = addDays(from, -days), month = today.slice(0, 8) + "01";
  const oldest = prev < month ? prev : month;
  const now = new Date().toISOString();
  const q = (sql, ...v) => c.db.prepare(sql).bind(...v);
  const res = await c.db.batch([
    q("SELECT day, SUM(views) views, SUM(visits) visits FROM traffic WHERE day >= ? GROUP BY day", oldest),
    q("SELECT day, type, COUNT(*) n FROM leads WHERE day >= ? GROUP BY day, type", oldest),
    q("SELECT day, COUNT(*) n FROM members WHERE day >= ? GROUP BY day", oldest),
    q("SELECT source label, SUM(visits) n FROM traffic WHERE day >= ? GROUP BY source HAVING n > 0 ORDER BY n DESC LIMIT 10", from),
    q("SELECT path label, SUM(views) n FROM traffic WHERE day >= ? GROUP BY path ORDER BY n DESC LIMIT 10", from),
    q("SELECT category, COUNT(*) n FROM leads WHERE day >= ? AND category IS NOT NULL GROUP BY category", from),
    q("SELECT categories category, COUNT(*) n FROM members WHERE day >= ? AND categories IS NOT NULL GROUP BY categories", from),
    q(`SELECT label, COUNT(*) n FROM (SELECT TRIM(region) label FROM leads WHERE day >= ?1 AND type = 'notify' AND region IS NOT NULL
       UNION ALL SELECT TRIM(region) FROM members WHERE day >= ?1 AND region IS NOT NULL) GROUP BY label ORDER BY n DESC, label LIMIT 10`, from),
    q(`SELECT COUNT(*) total, SUM(replied_at IS NOT NULL) replied, SUM(replied_at IS NOT NULL AND replied_at <= due_at) ontime,
       SUM(replied_at IS NOT NULL OR due_at < ?1) judged, AVG((julianday(replied_at) - julianday(created_at)) * 24) hours
       FROM leads WHERE day >= ?2 AND due_at IS NOT NULL AND status != 'erased' AND NOT (status = 'closed' AND replied_at IS NULL)`, now, from),
    q(`SELECT SUM(status = 'new') fresh, SUM(status = 'progress') progress,
       SUM(status IN ('new','progress') AND replied_at IS NULL AND due_at < ?) overdue FROM leads WHERE type != 'notify'`, now),
    q(`SELECT COUNT(*) total, SUM(type = 'business') business, SUM(biz_status = 'pending') pending, SUM(marketing) marketing
       FROM members WHERE status != 'withdrawn'`),
    q("SELECT MIN(day) day FROM traffic"),
    q("SELECT COUNT(*) n FROM members WHERE withdrawn_at >= ?", new Date(Date.parse(from) - 9 * 3600000).toISOString()),
    q("SELECT COUNT(DISTINCT phone) n FROM leads WHERE type = 'notify' AND phone IS NOT NULL"),
  ]);
  const r = res.map((x) => x.results);
  const table = {};
  const cell = (d) => (table[d] = table[d] || { day: d, views: 0, visits: 0, signup: 0, notify: 0, business: 0, supply: 0, general: 0 });
  r[0].forEach((x) => { cell(x.day).views = x.views; cell(x.day).visits = x.visits; });
  r[1].forEach((x) => { cell(x.day)[x.type] = x.n; });
  r[2].forEach((x) => { cell(x.day).signup = x.n; });
  const range = (a, b) => { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(cell(d)); return out; };
  const sum = (rows) => rows.reduce((t, x) => { for (const k in x) if (k !== "day") t[k] = (t[k] || 0) + x[k]; return t; }, {});
  const series = range(from, today);
  const cats = {};
  [...r[5], ...r[6]].forEach((x) => x.category.split(", ").forEach((k) => { if (k) cats[k] = (cats[k] || 0) + x.n; }));
  return {
    ok: true, days, from, to: today, series, now: sum(series), prev: sum(range(prev, addDays(from, -1))),
    prevFrom: prev, trackedSince: r[11][0].day, month: { from: month, sum: sum(range(month, today)), goals: (await getSetting(c.db, "goals")) || {} },
    sources: r[3], pages: r[4], regions: r[7],
    categories: Object.entries(cats).map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n),
    response: r[8][0], queue: r[9][0], members: { ...r[10][0], withdrawn: r[12][0].n }, alertPeople: r[13][0].n,
  };
}

/* ---------- 주소별 처리: "메서드 경로" → [필요 권한, 처리] ---------- */
const OPEN = {
  async "GET state"(c) {
    const n = await c.db.prepare("SELECT COUNT(*) n FROM admins").first("n");
    return { ok: true, ready: true, hasAdmin: n > 0, setupKey: !!c.env.ADMIN_SETUP_KEY, me: me(c.me) };
  },
  async "POST setup"(c) {
    const b = await readBody(c.request);
    await limit(c.db, `setup:${await ipKey(c.request)}`, 8, 60);
    if (!c.env.ADMIN_SETUP_KEY) throw new HttpError(403, "ADMIN_SETUP_KEY가 등록돼 있지 않습니다.");
    if (!safeEqual(await sha256(String(b.key || "").trim()), await sha256(c.env.ADMIN_SETUP_KEY.trim())))
      throw new HttpError(401, "설정 열쇠가 맞지 않습니다.");
    const email = normEmail(b.email), name = clean(b.name, 40);
    if (!isEmail(email) || !name || !isPk(b.pk)) throw new HttpError(400, "이름, 이메일, 비밀번호를 확인해 주세요.");
    const { salt, pw } = await hashPk(b.pk);
    const row = await c.db.prepare(
      `INSERT INTO admins(id, email, name, role, pw, salt, created_at, last_login_at)
       SELECT ?1,?2,?3,'owner',?4,?5,?6,?6 WHERE NOT EXISTS (SELECT 1 FROM admins) RETURNING *`)
      .bind(crypto.randomUUID(), email, name, pw, salt, new Date().toISOString()).first();
    if (!row) throw new HttpError(409, "이미 관리자가 있습니다. 로그인해 주세요.");
    c.me = row;
    await audit(c, "최초 관리자 생성", email).run();
    return [{ ok: true, me: me(row) }, await startSession(c.db, "admin", row.id)];
  },
  async "POST login"(c) {
    const b = await readBody(c.request);
    const email = normEmail(b.email), ip = await ipKey(c.request);
    if (!isEmail(email) || !isPk(b.pk)) throw new HttpError(400, "이메일과 비밀번호를 확인해 주세요.");
    const key = `alogin:${ip}:${(await sha256(email)).slice(0, 24)}`;
    await limit(c.db, `alogin:${ip}`, 20, 60);
    await limit(c.db, key, 5, 15);
    const a = await c.db.prepare("SELECT * FROM admins WHERE email = ?").bind(email).first();
    if (!(await verifyPk(b.pk, a)) || !a.active) {
      await audit(c, "로그인 실패", email).run();
      throw new HttpError(401, "이메일 또는 비밀번호가 맞지 않습니다.");
    }
    await clearLimit(c.db, key);
    c.me = a;
    await c.db.batch([c.db.prepare("UPDATE admins SET last_login_at = ? WHERE id = ?").bind(new Date().toISOString(), a.id), audit(c, "로그인")]);
    return [{ ok: true, me: me(a) }, await startSession(c.db, "admin", a.id)];
  },
  async "POST logout"(c) {
    await readBody(c.request);
    return [{ ok: true }, await endSession(c.db, "admin", c.request)];
  },
  async "POST invite-info"(c) {
    const b = await readBody(c.request);
    await limit(c.db, `invite:${await ipKey(c.request)}`, 20, 60);
    const t = await peekToken(c.db, "admin_invite", b.token);
    const a = t && await c.db.prepare("SELECT email, name FROM admins WHERE id = ? AND active = 1").bind(t.uid).first();
    if (!a) throw new HttpError(410, "사용할 수 없는 링크입니다. 최고관리자에게 새 링크를 요청해 주세요.");
    return { ok: true, ...a };
  },
  async "POST invite"(c) {
    const b = await readBody(c.request);
    await limit(c.db, `invite:${await ipKey(c.request)}`, 20, 60);
    if (!isPk(b.pk)) throw new HttpError(400, "비밀번호를 확인해 주세요.");
    const t = await useToken(c.db, "admin_invite", b.token);
    const a = t && await c.db.prepare("SELECT * FROM admins WHERE id = ? AND active = 1").bind(t.uid).first();
    if (!a) throw new HttpError(410, "사용할 수 없는 링크입니다. 최고관리자에게 새 링크를 요청해 주세요.");
    const h = await hashPk(b.pk);
    c.me = a;
    await c.db.batch([
      c.db.prepare("UPDATE admins SET pw = ?, salt = ?, last_login_at = ? WHERE id = ?").bind(h.pw, h.salt, new Date().toISOString(), a.id),
      c.db.prepare("DELETE FROM sessions WHERE kind = 'admin' AND uid = ?").bind(a.id),
      audit(c, "비밀번호 설정"),
    ]);
    return [{ ok: true, me: me(a) }, await startSession(c.db, "admin", a.id)];
  },
};

const ROUTES = {
  "GET kpi": ["viewer", async (c) => { c.wait(purge(c.db)); return kpi(c); }],

  /* ----- 문의함 ----- */
  "GET leads": ["viewer", async (c) => {
    const f = finish(c, leadWhere((k) => c.url.searchParams.get(k)));
    const page = pageOf(c.url);
    const [list, count] = await c.db.batch([
      c.db.prepare(`SELECT id, type, status, name, phone, email, company, region, category, marketing, assignee, created_at, due_at, replied_at
        FROM leads WHERE ${f.sql} ORDER BY created_at DESC LIMIT ${PER} OFFSET ${(page - 1) * PER}`).bind(...f.v),
      c.db.prepare(`SELECT COUNT(*) n FROM leads WHERE ${f.sql}`).bind(...f.v),
    ]);
    return { ok: true, items: list.results.map((x) => mask(c, x)), total: count.results[0].n, page, per: PER };
  }],
  "GET leads/:id": ["viewer", async (c) => {
    const r = await c.db.prepare("SELECT l.*, m.no member_no FROM leads l LEFT JOIN members m ON m.id = l.member_id WHERE l.id = ? AND l.status != 'erased'").bind(c.id).first();
    if (!r) throw new HttpError(404, "문의를 찾을 수 없습니다.");
    if (RANK[c.me.role] >= RANK.manager) await audit(c, "문의 열람", c.id).run();
    return { ok: true, item: mask(c, { ...r, data: parse(r.data) }) };
  }],
  "PATCH leads/:id": ["manager", async (c) => {
    const b = await readBody(c.request);
    const r = await c.db.prepare("SELECT * FROM leads WHERE id = ? AND status != 'erased'").bind(c.id).first();
    if (!r) throw new HttpError(404, "문의를 찾을 수 없습니다.");
    const next = { status: r.status, assignee: r.assignee, memo: r.memo, marketing: r.marketing };
    const changed = [];
    if ("status" in b) {
      if (!LEAD_STATUS.includes(b.status)) throw new HttpError(400, "상태 값이 올바르지 않습니다.");
      if (b.status !== r.status) { next.status = b.status; changed.push(`상태 ${r.status}→${b.status}`); }
    }
    if ("assignee" in b && clean(b.assignee, 40) !== (r.assignee || "")) { next.assignee = clean(b.assignee, 40) || null; changed.push(`담당 ${next.assignee || "없음"}`); }
    if ("memo" in b && clean(b.memo, 2000, true) !== (r.memo || "")) { next.memo = clean(b.memo, 2000, true) || null; changed.push("메모"); }
    if (b.marketing === false && r.marketing) { next.marketing = 0; changed.push("수신 거부"); }
    if (!changed.length) return { ok: true };
    const now = new Date().toISOString();
    // 처음 '회신 완료'로 바꾼 때를 답변 시각으로 기록합니다. 답변 없이 종료한 건은 답변으로 세지 않습니다.
    const replied = r.replied_at || (next.status === "replied" ? now : null);
    await c.db.batch([
      c.db.prepare("UPDATE leads SET status=?, assignee=?, memo=?, marketing=?, replied_at=?, updated_at=? WHERE id=?")
        .bind(next.status, next.assignee, next.memo, next.marketing, replied, now, c.id),
      audit(c, "문의 처리", c.id, changed.join(", ")),
    ]);
    return { ok: true };
  }],
  "DELETE leads/:id": ["owner", async (c) => {
    await readBody(c.request);
    const [r] = await c.db.batch([c.db.prepare(`UPDATE leads SET ${WIPE_LEAD} WHERE id = ? AND status != 'erased'`).bind(c.id), audit(c, "문의 삭제", c.id)]);
    if (!r.meta.changes) throw new HttpError(404, "문의를 찾을 수 없습니다.");
    if (c.env.LEADS) await c.env.LEADS.delete(c.id);
    return { ok: true };
  }],
  "POST leads-export": ["manager", async (c) => {
    const b = await readBody(c.request);
    const reason = reasonOf(b);
    const f = finish(c, leadWhere((k) => (typeof b[k] === "string" ? b[k] : null)));
    const { results } = await c.db.prepare(`SELECT * FROM leads WHERE ${f.sql} ORDER BY created_at DESC LIMIT 5000`).bind(...f.v).all();
    await audit(c, "문의 내려받기", `${results.length}건`, reason).run();
    const T = { notify: "오픈 알림", business: "대량 구매", supply: "입점·납품", general: "일반 문의" };
    const S = { new: "신규", progress: "처리 중", replied: "회신 완료", closed: "종료" };
    return { ok: true, count: results.length, csv: csv(
      ["접수일시(UTC)", "유형", "상태", "이름", "연락처", "이메일", "업체명", "관심지역", "카테고리", "업종/문의유형", "품목", "단가", "MOQ", "내용", "마케팅 동의", "담당자", "메모", "답변기한(UTC)", "답변일시(UTC)"],
      results.map((r) => { const d = parse(r.data); return [r.created_at, T[r.type], S[r.status], r.name, r.phone, r.email, r.company, r.region, r.category, d.biztype || d.inquiryType, d.item, d.price, d.moq, d.message, r.marketing ? "동의" : "미동의", r.assignee, r.memo, r.due_at, r.replied_at]; })) };
  }],

  /* ----- 회원 ----- */
  "GET members": ["viewer", async (c) => {
    const f = finish(c, memberWhere((k) => c.url.searchParams.get(k)));
    const page = pageOf(c.url);
    const [list, count] = await c.db.batch([
      c.db.prepare(`SELECT id, no, email, name, phone, type, company, biz_status, region, marketing, status, created_at, last_login_at
        FROM members WHERE ${f.sql} ORDER BY created_at DESC LIMIT ${PER} OFFSET ${(page - 1) * PER}`).bind(...f.v),
      c.db.prepare(`SELECT COUNT(*) n FROM members WHERE ${f.sql}`).bind(...f.v),
    ]);
    return { ok: true, items: list.results.map((x) => mask(c, x)), total: count.results[0].n, page, per: PER };
  }],
  "GET members/:id": ["viewer", async (c) => {
    const [m, l] = await c.db.batch([
      c.db.prepare(`SELECT id, no, email, name, phone, type, company, biz_no, biz_status, region, categories, marketing, marketing_at, status, memo, created_at, last_login_at
        FROM members WHERE id = ? AND status != 'withdrawn'`).bind(c.id),
      c.db.prepare("SELECT id, type, status, created_at FROM leads WHERE member_id = ? AND status != 'erased' ORDER BY created_at DESC LIMIT 20").bind(c.id),
    ]);
    if (!m.results[0]) throw new HttpError(404, "회원을 찾을 수 없습니다.");
    if (RANK[c.me.role] >= RANK.manager) await audit(c, "회원 열람", m.results[0].no).run();
    return { ok: true, item: mask(c, m.results[0]), leads: l.results };
  }],
  "PATCH members/:id": ["manager", async (c) => {
    const b = await readBody(c.request);
    const m = await c.db.prepare("SELECT * FROM members WHERE id = ? AND status != 'withdrawn'").bind(c.id).first();
    if (!m) throw new HttpError(404, "회원을 찾을 수 없습니다.");
    const set = [], v = [], changed = [];
    const put = (k, val, label) => { set.push(`${k} = ?`); v.push(val); changed.push(label); };
    if (["active", "suspended"].includes(b.status) && b.status !== m.status) put("status", b.status, b.status === "active" ? "이용 재개" : "이용 정지");
    if (m.type === "business" && ["pending", "verified", "rejected"].includes(b.bizStatus) && b.bizStatus !== m.biz_status) put("biz_status", b.bizStatus, `사업자 확인 ${b.bizStatus}`);
    if ("memo" in b && clean(b.memo, 2000, true) !== (m.memo || "")) put("memo", clean(b.memo, 2000, true) || null, "메모");
    if (b.marketing === false && m.marketing) { put("marketing", 0, "수신 거부"); set.push("marketing_at = ?"); v.push(new Date().toISOString()); }
    if (!set.length) return { ok: true };
    const jobs = [c.db.prepare(`UPDATE members SET ${set.join(", ")} WHERE id = ?`).bind(...v, c.id), audit(c, "회원 처리", m.no, changed.join(", "))];
    if (b.status === "suspended") jobs.push(c.db.prepare("DELETE FROM sessions WHERE kind = 'member' AND uid = ?").bind(c.id));
    await c.db.batch(jobs);
    return { ok: true };
  }],
  "POST members/:id/reset": ["manager", async (c) => {
    await readBody(c.request);
    const m = await c.db.prepare("SELECT no, email FROM members WHERE id = ? AND status = 'active'").bind(c.id).first();
    if (!m) throw new HttpError(404, "이용 중인 회원이 아닙니다.");
    const token = await issueToken(c.db, "member_reset", c.id, 24);
    await audit(c, "비밀번호 재설정 링크 발급", m.no).run();
    return { ok: true, email: m.email, link: `${c.url.origin}/reset#t=${token}` };
  }],
  "DELETE members/:id": ["owner", async (c) => {
    await readBody(c.request);
    const m = await c.db.prepare("SELECT no FROM members WHERE id = ? AND status != 'withdrawn'").bind(c.id).first();
    if (!m) throw new HttpError(404, "회원을 찾을 수 없습니다.");
    await withdraw(c.db, c.id);
    await audit(c, "회원 탈퇴 처리", m.no).run();
    return { ok: true };
  }],
  "POST members-export": ["manager", async (c) => {
    const b = await readBody(c.request);
    const reason = reasonOf(b);
    const f = finish(c, memberWhere((k) => (typeof b[k] === "string" ? b[k] : null)));
    const { results } = await c.db.prepare(`SELECT * FROM members WHERE ${f.sql} ORDER BY created_at DESC LIMIT 5000`).bind(...f.v).all();
    await audit(c, "회원 내려받기", `${results.length}건`, reason).run();
    const B = { pending: "확인 대기", verified: "확인 완료", rejected: "반려" };
    return { ok: true, count: results.length, csv: csv(
      ["회원번호", "가입일시(UTC)", "구분", "이름", "연락처", "이메일", "상호", "사업자등록번호", "사업자 확인", "관심지역", "관심 카테고리", "마케팅 동의", "동의 변경일시(UTC)", "상태", "메모"],
      results.map((m) => [m.no, m.created_at, m.type === "business" ? "사업자" : "개인", m.name, m.phone, m.email, m.company, m.biz_no, B[m.biz_status], m.region, m.categories, m.marketing ? "동의" : "미동의", m.marketing_at, m.status === "active" ? "이용 중" : "정지", m.memo])) };
  }],

  /* ----- 공지·행사 ----- */
  "GET posts": ["viewer", async (c) => ({ ok: true, today: kstDay(), items: (await c.db.prepare("SELECT * FROM posts ORDER BY created_at DESC LIMIT 200").all()).results })],
  "POST posts": ["manager", (c) => savePost(c, null)],
  "PUT posts/:id": ["manager", (c) => savePost(c, c.id)],
  "DELETE posts/:id": ["manager", async (c) => {
    await readBody(c.request);
    const r = await c.db.prepare("DELETE FROM posts WHERE id = ? RETURNING title").bind(c.id).first();
    if (!r) throw new HttpError(404, "글을 찾을 수 없습니다.");
    await audit(c, "글 삭제", r.title).run();
    return { ok: true };
  }],

  /* ----- 홈페이지 표시·설정 ----- */
  "GET settings": ["viewer", async (c) => {
    const s = {};
    for (const k of ["topbar", "progress", "goals", "alert_sent_on"]) s[k] = await getSetting(c.db, k);
    return { ok: true, settings: s, links: { db: true, kv: !!c.env.LEADS, webhook: !!c.env.LEAD_WEBHOOK_URL } };
  }],
  "PUT settings": ["owner", async (c) => {
    const b = await readBody(c.request);
    const done = [];
    if ("topbar" in b) {
      const t = b.topbar || {};
      const badge = clean(t.badge, 20), text = clean(t.text, 80);
      await putSetting(c.db, "topbar", badge || text ? { badge, text } : null); done.push("상단 안내");
    }
    if ("progress" in b) {
      if (!Array.isArray(b.progress) || b.progress.length !== 5) throw new HttpError(400, "준비 단계는 5개여야 합니다.");
      await putSetting(c.db, "progress", b.progress.map((p) => ({ state: ["done", "now", "next"].includes(p.state) ? p.state : "next", label: clean(p.label, 20) }))); done.push("오픈 준비 현황");
    }
    if ("goals" in b) {
      const g = {};
      for (const k of ["visits", "signup", "notify", "business", "supply"]) {
        const n = Math.floor(Number((b.goals || {})[k]));
        if (n > 0 && n < 1e8) g[k] = n;
      }
      await putSetting(c.db, "goals", g); done.push("월 목표");
    }
    if ("alert_sent_on" in b) {
      const d = clean(b.alert_sent_on, 10);
      if (d && (!isDate(d) || d > kstDay())) throw new HttpError(400, "오픈 안내 발송일은 오늘까지의 날짜로 입력해 주세요.");
      await putSetting(c.db, "alert_sent_on", d || null); done.push("오픈 안내 발송일");
    }
    if (done.length) await audit(c, "설정 변경", done.join(", ")).run();
    return { ok: true };
  }],

  /* ----- 관리자 계정 ----- */
  "GET admins": ["owner", async (c) => ({
    ok: true, items: (await c.db.prepare("SELECT id, email, name, role, active, pw IS NOT NULL joined, created_at, last_login_at FROM admins ORDER BY created_at").all()).results })],
  "GET staff": ["viewer", async (c) => ({ ok: true, items: (await c.db.prepare("SELECT name FROM admins WHERE active = 1 ORDER BY name").all()).results.map((x) => x.name) })],
  "POST admins": ["owner", async (c) => {
    const b = await readBody(c.request);
    const email = normEmail(b.email), name = clean(b.name, 40);
    if (!isEmail(email) || !name || !RANK[b.role]) throw new HttpError(400, "이름, 이메일, 권한을 확인해 주세요.");
    const id = crypto.randomUUID();
    const row = await c.db.prepare("INSERT INTO admins(id, email, name, role, created_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id")
      .bind(id, email, name, b.role, new Date().toISOString()).first();
    if (!row) throw new HttpError(409, "이미 등록된 이메일입니다.");
    await audit(c, "관리자 추가", email, b.role).run();
    return { ok: true, link: await inviteLink(c, id) };
  }],
  "PATCH admins/:id": ["owner", async (c) => {
    const b = await readBody(c.request);
    if (c.id === c.me.id) throw new HttpError(400, "본인 계정의 권한은 바꿀 수 없습니다.");
    const a = await c.db.prepare("SELECT * FROM admins WHERE id = ?").bind(c.id).first();
    if (!a) throw new HttpError(404, "관리자를 찾을 수 없습니다.");
    const role = RANK[b.role] ? b.role : a.role, active = typeof b.active === "boolean" ? +b.active : a.active;
    await c.db.batch([
      c.db.prepare("UPDATE admins SET role = ?, active = ? WHERE id = ?").bind(role, active, c.id),
      ...(active ? [] : [c.db.prepare("DELETE FROM sessions WHERE kind = 'admin' AND uid = ?").bind(c.id), c.db.prepare("DELETE FROM tokens WHERE kind = 'admin_invite' AND uid = ?").bind(c.id)]),
      audit(c, "관리자 변경", a.email, `${role}, ${active ? "사용" : "중지"}`),
    ]);
    return { ok: true };
  }],
  "POST admins/:id/reset": ["owner", async (c) => {
    await readBody(c.request);
    const a = await c.db.prepare("SELECT email FROM admins WHERE id = ? AND active = 1").bind(c.id).first();
    if (!a) throw new HttpError(404, "사용 중인 관리자가 아닙니다.");
    await audit(c, "관리자 비밀번호 링크 발급", a.email).run();
    return { ok: true, link: await inviteLink(c, c.id) };
  }],
  "POST password": ["viewer", async (c) => {
    const b = await readBody(c.request);
    await limit(c.db, `apw:${c.me.id}`, 6, 15);
    if (!isPk(b.pk) || !isPk(b.newPk) || !(await verifyPk(b.pk, c.me))) throw new HttpError(400, "현재 비밀번호가 맞지 않습니다.");
    const h = await hashPk(b.newPk);
    await c.db.batch([
      c.db.prepare("UPDATE admins SET pw = ?, salt = ? WHERE id = ?").bind(h.pw, h.salt, c.me.id),
      c.db.prepare("DELETE FROM sessions WHERE kind = 'admin' AND uid = ?").bind(c.me.id), audit(c, "비밀번호 변경"),
    ]);
    return [{ ok: true }, await startSession(c.db, "admin", c.me.id)];
  }],

  "GET audit": ["owner", async (c) => {
    const page = pageOf(c.url);
    const [list, count] = await c.db.batch([
      c.db.prepare(`SELECT * FROM audit ORDER BY id DESC LIMIT 50 OFFSET ${(page - 1) * 50}`), c.db.prepare("SELECT COUNT(*) n FROM audit")]);
    return { ok: true, items: list.results, total: count.results[0].n, page, per: 50 };
  }],

  /* ----- 예전 KV 접수분 가져오기: 한 번에 25건씩 이어서 ----- */
  "POST import-kv": ["owner", async (c) => {
    const b = await readBody(c.request);
    if (!c.env.LEADS) throw new HttpError(400, "연결된 KV 저장소가 없습니다.");
    const list = await c.env.LEADS.list({ prefix: "lead:", limit: 25, cursor: typeof b.cursor === "string" && b.cursor ? b.cursor : undefined });
    const jobs = [];
    for (const k of list.keys) {
      const r = parse(await c.env.LEADS.get(k.name));
      if (!LEAD_TYPES.includes(r.formType) || Number.isNaN(Date.parse(r.receivedAt))) continue;
      if (r.formType !== "notify" && !r.agreeMarketing && Date.now() - Date.parse(r.receivedAt) > 365 * DAY) continue;
      jobs.push(leadStatement(c.db, k.name, r, null));
    }
    const added = jobs.length ? (await c.db.batch(jobs)).reduce((n, x) => n + x.meta.changes, 0) : 0;
    if (added) await audit(c, "예전 접수분 가져오기", `${added}건`).run();
    return { ok: true, added, cursor: list.list_complete ? null : list.cursor };
  }],
};

async function inviteLink(c, id) {
  return `${c.url.origin}/admin#invite=${await issueToken(c.db, "admin_invite", id, 72)}`;
}
async function savePost(c, id) {
  const b = await readBody(c.request);
  const p = { type: b.type === "deal" ? "deal" : "notice", title: clean(b.title, 100), body: clean(b.body, 3000, true), s: clean(b.startsOn, 10), e: clean(b.endsOn, 10), pub: b.published === true ? 1 : 0 };
  if (!p.title || !p.body) throw new HttpError(400, "제목과 내용을 입력해 주세요.");
  if ((p.s && !isDate(p.s)) || (p.e && !isDate(p.e))) throw new HttpError(400, "날짜를 확인해 주세요.");
  if (p.type === "deal" && (!p.s || !p.e)) throw new HttpError(400, "행사는 시작일과 종료일을 모두 입력해야 합니다.");
  if (p.s && p.e && p.s > p.e) throw new HttpError(400, "종료일이 시작일보다 빠릅니다.");
  const now = new Date().toISOString();
  if (id) {
    const r = await c.db.prepare("UPDATE posts SET type=?, title=?, body=?, starts_on=?, ends_on=?, published=?, updated_at=? WHERE id=? RETURNING id")
      .bind(p.type, p.title, p.body, p.s || null, p.e || null, p.pub, now, id).first();
    if (!r) throw new HttpError(404, "글을 찾을 수 없습니다.");
  } else {
    await c.db.prepare("INSERT INTO posts(id, type, title, body, starts_on, ends_on, published, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), p.type, p.title, p.body, p.s || null, p.e || null, p.pub, now, now).run();
  }
  await audit(c, id ? "글 수정" : "글 등록", p.title, p.pub ? "게시" : "비공개").run();
  return { ok: true };
}

export const onRequest = (context) => handle(async () => {
  const { request, env, params } = context;
  // 문의 번호에 들어 있는 콜론(:)이 %3A로 넘어오므로 되돌립니다
  const path = (params.path || []).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  const db = await openDb(env);
  if (!db) {
    if (path[0] === "state") return json({ ok: true, ready: false, setupKey: !!env.ADMIN_SETUP_KEY });
    throw new HttpError(503, "데이터베이스가 연결돼 있지 않습니다.");
  }
  const c = {
    db, env, request, url: new URL(request.url), id: path[1] || "", me: await currentUser(db, "admin", request),
    wait: (p) => context.waitUntil(p.catch((e) => console.error(e))),
  };
  const send = (r) => (Array.isArray(r) ? json(r[0], 200, { "Set-Cookie": r[1] }) : json(r));
  const open = OPEN[`${request.method} ${path.join("/")}`];
  if (open) return send(await open(c));
  if (!c.me) throw new HttpError(401, "로그인이 필요합니다.");
  const key = path.length > 1 ? [path[0], ":id", ...path.slice(2)].join("/") : path[0];
  const route = ROUTES[`${request.method} ${key}`];
  if (!route) throw new HttpError(404, "없는 주소입니다.");
  if (RANK[c.me.role] < RANK[route[0]]) throw new HttpError(403, "이 작업을 할 권한이 없습니다.");
  return send(await route[1](c));
});
