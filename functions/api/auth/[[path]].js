/** /api/auth/* — 홈페이지 회원가입·로그인·내 정보 */
import {
  CATEGORIES, HttpError, clean, clearLimit, currentUser, endSession, handle, hashPk, ipKey, isEmail, isPhone, isPk, json,
  kstDay, limit, normBizNo, normEmail, normPhone, openDb, peekToken, readBody, sha256, startSession, useToken, verifyPk, withdraw,
} from "../../_lib/core.js";

const HINT_ON = "om_in=1; Path=/; Secure; SameSite=Lax; Max-Age=1209600";
const HINT_OFF = "om_in=; Path=/; Secure; SameSite=Lax; Max-Age=0";

function withCookies(data, cookies) {
  const res = json(data);
  cookies.forEach((c) => res.headers.append("Set-Cookie", c));
  return res;
}
const view = (m) => ({
  no: m.no, email: m.email, name: m.name, phone: m.phone, type: m.type, company: m.company || "", bizNo: m.biz_no || "",
  bizStatus: m.biz_status || "", region: m.region || "", categories: m.categories ? m.categories.split(", ") : [],
  marketing: !!m.marketing, marketingAt: m.marketing_at, createdAt: m.created_at,
});

/** 가입과 정보 수정이 함께 쓰는 입력 확인 */
function profile(b) {
  const p = {
    name: clean(b.name, 40), phone: normPhone(b.phone), type: b.type === "business" ? "business" : "personal",
    company: "", biz_no: "", region: clean(b.region, 60),
    categories: (Array.isArray(b.categories) ? b.categories : []).filter((c) => CATEGORIES.includes(c)).join(", "),
  };
  if (!p.name) throw new HttpError(400, "이름을 입력해 주세요.", { field: "name" });
  if (!isPhone(p.phone)) throw new HttpError(400, "휴대폰 번호를 확인해 주세요.", { field: "phone" });
  if (p.type === "business") {
    p.company = clean(b.company, 80);
    p.biz_no = normBizNo(b.bizNo);
    if (!p.company) throw new HttpError(400, "상호를 입력해 주세요.", { field: "company" });
    if (!p.biz_no) throw new HttpError(400, "사업자등록번호 10자리를 확인해 주세요.", { field: "bizNo" });
  }
  return p;
}

const ROUTES = {
  async "POST signup"({ db, request }) {
    const b = await readBody(request);
    if (clean(b.website, 50)) return json({ ok: true });
    const ip = await ipKey(request);
    await limit(db, `signup:${ip}`, 10, 60);
    const email = normEmail(b.email);
    if (!isEmail(email)) throw new HttpError(400, "이메일 형식을 확인해 주세요.", { field: "email" });
    if (!isPk(b.pk)) throw new HttpError(400, "비밀번호를 확인해 주세요.", { field: "password" });
    const p = profile(b);
    if (b.agreeAge !== true || b.agreeTerms !== true || b.agreePrivacy !== true)
      throw new HttpError(400, "필수 항목에 모두 동의해 주세요.", { field: "agree" });
    const { salt, pw } = await hashPk(b.pk);
    const id = crypto.randomUUID();
    const now = new Date();
    const rnd = crypto.getRandomValues(new Uint32Array(1))[0] % 90000000 + 10000000;
    const marketing = b.agreeMarketing === true ? 1 : 0;
    const row = await db.prepare(
      `INSERT INTO members(id, no, email, pw, salt, name, phone, type, company, biz_no, biz_status, region, categories, marketing, marketing_at, created_at, day, last_login_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`)
      .bind(id, String(rnd), email, pw, salt, p.name, p.phone, p.type, p.company || null, p.biz_no || null,
        p.type === "business" ? "pending" : null, p.region || null, p.categories || null, marketing,
        marketing ? now.toISOString() : null, now.toISOString(), kstDay(now.getTime()), now.toISOString()).first();
    if (!row) throw new HttpError(409, "이미 가입된 이메일입니다. 로그인해 주세요.", { field: "email" });
    return withCookies({ ok: true }, [await startSession(db, "member", id), HINT_ON]);
  },

  async "POST login"({ db, request }) {
    const b = await readBody(request);
    const email = normEmail(b.email);
    if (!isEmail(email) || !isPk(b.pk)) throw new HttpError(400, "이메일과 비밀번호를 확인해 주세요.");
    const ip = await ipKey(request);
    const key = `login:${ip}:${(await sha256(email)).slice(0, 24)}`;
    await limit(db, `login:${ip}`, 40, 60);
    await limit(db, key, 6, 15);
    const m = await db.prepare("SELECT * FROM members WHERE email = ?").bind(email).first();
    if (!(await verifyPk(b.pk, m))) throw new HttpError(401, "이메일 또는 비밀번호가 맞지 않습니다.");
    if (m.status !== "active") throw new HttpError(403, "이용이 정지된 계정입니다. 문의 양식으로 연락해 주세요.");
    await clearLimit(db, key);
    await db.prepare("UPDATE members SET last_login_at = ? WHERE id = ?").bind(new Date().toISOString(), m.id).run();
    return withCookies({ ok: true }, [await startSession(db, "member", m.id), HINT_ON]);
  },

  async "POST logout"({ db, request }) {
    await readBody(request);
    return withCookies({ ok: true }, [await endSession(db, "member", request), HINT_OFF]);
  },

  async "GET me"({ db, request }) {
    const m = await currentUser(db, "member", request);
    if (!m) return withCookies({ ok: true, member: null }, [HINT_OFF]);
    const { results } = await db.prepare(
      "SELECT type, status, data, created_at FROM leads WHERE member_id = ? AND status != 'erased' ORDER BY created_at DESC LIMIT 30").bind(m.id).all();
    const inquiries = results.map((r) => {
      let d = {};
      try { d = JSON.parse(r.data); } catch { /* 내용 없음 */ }
      return { type: r.type, status: r.status, createdAt: r.created_at, summary: (d.item || d.message || "").slice(0, 80) };
    });
    return json({ ok: true, member: view(m), inquiries });
  },

  async "PATCH me"({ db, request }) {
    const b = await readBody(request);
    const m = await need(db, request);
    const p = profile(b);
    const marketing = b.marketing === true ? 1 : 0;
    const same = p.type === "business" && m.biz_no === p.biz_no && m.company === p.company;
    await db.prepare(
      `UPDATE members SET name=?, phone=?, type=?, company=?, biz_no=?, biz_status=?, region=?, categories=?, marketing=?, marketing_at=? WHERE id=?`)
      .bind(p.name, p.phone, p.type, p.company || null, p.biz_no || null,
        p.type === "business" ? (same ? m.biz_status : "pending") : null, p.region || null, p.categories || null, marketing,
        marketing === m.marketing ? m.marketing_at : new Date().toISOString(), m.id).run();
    return json({ ok: true, member: view(await db.prepare("SELECT * FROM members WHERE id = ?").bind(m.id).first()) });
  },

  async "POST password"({ db, request }) {
    const b = await readBody(request);
    const m = await need(db, request);
    await limit(db, `pw:${m.id}`, 6, 15);
    if (!isPk(b.pk) || !isPk(b.newPk)) throw new HttpError(400, "비밀번호를 확인해 주세요.");
    if (!(await verifyPk(b.pk, m))) throw new HttpError(401, "현재 비밀번호가 맞지 않습니다.");
    const h = await hashPk(b.newPk);
    await db.batch([
      db.prepare("UPDATE members SET pw = ?, salt = ? WHERE id = ?").bind(h.pw, h.salt, m.id),
      db.prepare("DELETE FROM sessions WHERE kind = 'member' AND uid = ?").bind(m.id),
    ]);
    return withCookies({ ok: true }, [await startSession(db, "member", m.id), HINT_ON]);
  },

  async "POST withdraw"({ db, request }) {
    const b = await readBody(request);
    const m = await need(db, request);
    await limit(db, `pw:${m.id}`, 6, 15);
    if (!isPk(b.pk) || !(await verifyPk(b.pk, m))) throw new HttpError(401, "비밀번호가 맞지 않습니다.");
    await withdraw(db, m.id);
    return withCookies({ ok: true }, [await endSession(db, "member", request), HINT_OFF]);
  },

  async "POST reset-info"({ db, request }) {
    const b = await readBody(request);
    await limit(db, `reset:${await ipKey(request)}`, 20, 60);
    const t = await peekToken(db, "member_reset", b.token);
    const m = t && await db.prepare("SELECT email FROM members WHERE id = ? AND status = 'active'").bind(t.uid).first();
    if (!m) throw new HttpError(410, "사용할 수 없는 링크입니다. 새 링크를 요청해 주세요.");
    return json({ ok: true, email: m.email });
  },

  async "POST reset"({ db, request }) {
    const b = await readBody(request);
    await limit(db, `reset:${await ipKey(request)}`, 20, 60);
    if (!isPk(b.newPk)) throw new HttpError(400, "비밀번호를 확인해 주세요.");
    const t = await useToken(db, "member_reset", b.token);
    if (!t) throw new HttpError(410, "사용할 수 없는 링크입니다. 새 링크를 요청해 주세요.");
    const h = await hashPk(b.newPk);
    await db.batch([
      db.prepare("UPDATE members SET pw = ?, salt = ? WHERE id = ? AND status = 'active'").bind(h.pw, h.salt, t.uid),
      db.prepare("DELETE FROM sessions WHERE kind = 'member' AND uid = ?").bind(t.uid),
    ]);
    return json({ ok: true });
  },
};

async function need(db, request) {
  const m = await currentUser(db, "member", request);
  if (!m) throw new HttpError(401, "로그인이 필요합니다.");
  return m;
}

export const onRequest = ({ request, env, params }) => handle(async () => {
  const fn = ROUTES[`${request.method} ${(params.path || []).join("/")}`];
  if (!fn) throw new HttpError(404, "없는 주소입니다.");
  const db = await openDb(env);
  if (!db) throw new HttpError(503, "회원 기능을 준비하고 있습니다.", { ready: false });
  return fn({ db, request });
});
