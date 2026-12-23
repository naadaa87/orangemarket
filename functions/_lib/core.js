/**
 * 회원·관리자·KPI 기능이 함께 쓰는 공통 모듈
 *
 * 필요한 연결 (Cloudflare Pages > 프로젝트 > Settings)
 *   D1 바인딩   DB               회원·문의·공지·KPI 저장소 (표는 처음 접속할 때 자동으로 만들어집니다)
 *   비밀 변수   ADMIN_SETUP_KEY  최초 관리자 계정을 만들 때 한 번 쓰는 열쇠
 */

export const DAY = 86400000;
export const LEAD_TYPES = ["notify", "business", "supply", "general"];
export const CATEGORIES = ["신선식품", "대용량·벌크", "생활용품", "가전·리빙", "오렌지 PB"];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY, no TEXT UNIQUE, email TEXT UNIQUE, pw TEXT, salt TEXT, name TEXT, phone TEXT,
    type TEXT NOT NULL DEFAULT 'personal', company TEXT, biz_no TEXT, biz_status TEXT,
    region TEXT, categories TEXT, marketing INTEGER NOT NULL DEFAULT 0, marketing_at TEXT,
    status TEXT NOT NULL DEFAULT 'active', memo TEXT, created_at TEXT NOT NULL, day TEXT NOT NULL,
    last_login_at TEXT, withdrawn_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS ix_members_day ON members(day)`,
  `CREATE TABLE IF NOT EXISTS admins (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
    pw TEXT, salt TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, last_login_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY, kind TEXT NOT NULL, uid TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ix_sessions_uid ON sessions(kind, uid)`,
  `CREATE TABLE IF NOT EXISTS tokens (
    hash TEXT PRIMARY KEY, kind TEXT NOT NULL, uid TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY, type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
    name TEXT, phone TEXT, email TEXT, company TEXT, region TEXT, category TEXT, data TEXT,
    marketing INTEGER NOT NULL DEFAULT 0, assignee TEXT, memo TEXT, member_id TEXT,
    created_at TEXT NOT NULL, day TEXT NOT NULL, due_at TEXT, replied_at TEXT, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS ix_leads_day ON leads(day, type)`,
  `CREATE INDEX IF NOT EXISTS ix_leads_member ON leads(member_id)`,
  `CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
    starts_on TEXT, ends_on TEXT, published INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS traffic (
    day TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0, visits INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, path, source))`,
  `CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, admin_id TEXT, admin_name TEXT,
    action TEXT NOT NULL, target TEXT, detail TEXT)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

let ready = null;
let ipSecret = null;

/** DB가 연결돼 있으면 표를 준비해 돌려주고, 없으면 null */
export async function openDb(env) {
  if (!env.DB) return null;
  if (!ready) {
    ready = (async () => {
      await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q)));
      await env.DB.prepare("INSERT OR IGNORE INTO settings(key, value) VALUES('ip_secret', ?)")
        .bind(JSON.stringify(randomToken())).run();
      ipSecret = await getSetting(env.DB, "ip_secret");
    })();
    ready.catch(() => { ready = null; });
  }
  await ready;
  return env.DB;
}

export async function getSetting(db, key) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; }
}
export const putSetting = (db, key, value) =>
  db.prepare("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, JSON.stringify(value)).run();

/* ---------- 응답 ---------- */
export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });

export async function handle(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) return json({ ok: false, error: err.message, ...(err.extra || {}) }, err.status);
    console.error(err && err.stack ? err.stack : err);
    return json({ ok: false, error: "처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요." }, 500);
  }
}

/** 다른 사이트에서 보낸 요청을 막고 JSON 본문을 읽습니다 */
export async function readBody(request) {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) throw new HttpError(403, "허용되지 않은 요청입니다.");
  if (!(request.headers.get("Content-Type") || "").startsWith("application/json"))
    throw new HttpError(415, "요청 형식이 올바르지 않습니다.");
  const text = await request.text();
  if (text.length > 40000) throw new HttpError(413, "내용이 너무 깁니다.");
  try {
    const body = JSON.parse(text || "{}");
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch { /* 아래에서 처리 */ }
  throw new HttpError(400, "본문을 읽지 못했습니다.");
}

/* ---------- 값 정리 ---------- */
export function clean(value, max = 200, multiline = false) {
  if (value === undefined || value === null) return "";
  const text = Array.isArray(value) ? value.join(", ") : String(value);
  // eslint-disable-next-line no-control-regex
  const re = multiline ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g;
  return text.replace(/\r\n/g, "\n").replace(re, " ").trim().slice(0, max);
}
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
export const isPhone = (v) => /^0\d{1,2}-?\d{3,4}-?\d{4}$/.test(v);
export const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const normEmail = (v) => clean(v, 120).toLowerCase();
export function normPhone(v) {
  const d = clean(v, 20).replace(/\D/g, "");
  if (/^02\d{7,8}$/.test(d)) return d.replace(/^(02)(\d{3,4})(\d{4})$/, "$1-$2-$3");
  return d.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");
}
/** 사업자등록번호 검증(자리수 + 검증번호) */
export function normBizNo(v) {
  const d = clean(v, 20).replace(/\D/g, "");
  if (d.length !== 10) return "";
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = w.reduce((a, x, i) => a + x * Number(d[i]), 0);
  sum += Math.floor((5 * Number(d[8])) / 10);
  if ((10 - (sum % 10)) % 10 !== Number(d[9])) return "";
  return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
}
export const kstDay = (t = Date.now()) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
export const addDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);

/** 영업일(토·일 제외) n일 뒤 자정(한국시간)을 답변 기한으로 잡습니다 */
export function dueAt(type, from = Date.now()) {
  let left = { business: 3, general: 3, supply: 7 }[type];
  if (!left) return null;
  let day = kstDay(from);
  while (left > 0) {
    day = addDays(day, 1);
    const w = new Date(day).getUTCDay();
    if (w !== 0 && w !== 6) left--;
  }
  return new Date(Date.parse(day) + DAY - 9 * 3600000 - 1000).toISOString();
}

/* ---------- 암호 ---------- */
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

/*
 * 비밀번호 원문은 서버로 오지 않습니다. 브라우저가 PBKDF2(30만 회)로 늘린 값(pk)만 보내고,
 * 서버는 그 값을 계정마다 다른 salt로 한 번 더 해시해 저장합니다.
 * 무거운 계산을 브라우저가 맡아 Cloudflare 무료 요금제의 처리시간 제한 안에서 동작합니다.
 */
export const isPk = (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
async function derive(pk, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pk), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 5000 }, key, 256));
}
export async function hashPk(pk) {
  const salt = randomToken().slice(0, 32);
  return { salt, pw: await derive(pk, salt) };
}
export async function verifyPk(pk, row) {
  const got = await derive(pk, row && row.salt ? row.salt : "no-such-account");
  return safeEqual(got, row && row.pw ? row.pw : "0".repeat(64)) && !!(row && row.pw);
}
export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ---------- 시도 횟수 제한 ---------- */
/** IP는 원문 대신 되돌릴 수 없는 값으로 바꿔 제한 시간 동안만 보관합니다 */
export async function ipKey(request) {
  return (await sha256(ipSecret + (request.headers.get("CF-Connecting-IP") || "local"))).slice(0, 24);
}
export async function limit(db, key, max, minutes) {
  const now = Date.now();
  const row = await db.prepare(
    `INSERT INTO attempts(key, n, reset_at) VALUES(?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       n = CASE WHEN reset_at < ?3 THEN 1 ELSE n + 1 END,
       reset_at = CASE WHEN reset_at < ?3 THEN ?2 ELSE reset_at END
     RETURNING n, reset_at`).bind(key, now + minutes * 60000, now).first();
  if (row.n > max) {
    const wait = Math.max(1, Math.ceil((row.reset_at - now) / 60000));
    throw new HttpError(429, `시도 횟수가 많습니다. ${wait}분 뒤에 다시 시도해 주세요.`);
  }
}
export const clearLimit = (db, key) => db.prepare("DELETE FROM attempts WHERE key = ?").bind(key).run();

/* ---------- 로그인 유지 ---------- */
const COOKIE = { member: "om_s", admin: "om_a" };
const LIFE = { member: 14 * DAY, admin: 10 * 3600000 };

function readCookie(request, name) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  return m ? m[1] : "";
}
export async function startSession(db, kind, uid) {
  const token = randomToken();
  const now = Date.now();
  await db.prepare("INSERT INTO sessions(hash, kind, uid, created_at, expires_at) VALUES(?,?,?,?,?)")
    .bind(await sha256(token), kind, uid, now, now + LIFE[kind]).run();
  const same = kind === "admin" ? "Strict" : "Lax";
  return `${COOKIE[kind]}=${token}; Path=/; HttpOnly; Secure; SameSite=${same}; Max-Age=${LIFE[kind] / 1000}`;
}
export async function endSession(db, kind, request) {
  const token = readCookie(request, COOKIE[kind]);
  if (token) await db.prepare("DELETE FROM sessions WHERE hash = ?").bind(await sha256(token)).run();
  return `${COOKIE[kind]}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
export async function currentUser(db, kind, request) {
  const token = readCookie(request, COOKIE[kind]);
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const sql = kind === "admin"
    ? "SELECT u.* FROM sessions s JOIN admins u ON u.id = s.uid WHERE s.hash = ? AND s.kind = 'admin' AND s.expires_at > ? AND u.active = 1"
    : "SELECT u.* FROM sessions s JOIN members u ON u.id = s.uid WHERE s.hash = ? AND s.kind = 'member' AND s.expires_at > ? AND u.status = 'active'";
  return db.prepare(sql).bind(await sha256(token), Date.now()).first();
}

/* ---------- 일회용 링크 ---------- */
export async function issueToken(db, kind, uid, hours) {
  const token = randomToken();
  await db.batch([
    db.prepare("DELETE FROM tokens WHERE kind = ? AND uid = ?").bind(kind, uid),
    db.prepare("INSERT INTO tokens(hash, kind, uid, expires_at) VALUES(?,?,?,?)")
      .bind(await sha256(token), kind, uid, Date.now() + hours * 3600000),
  ]);
  return token;
}
export async function peekToken(db, kind, token) {
  if (!isPk(token)) return null;
  return db.prepare("SELECT uid FROM tokens WHERE hash = ? AND kind = ? AND expires_at > ?")
    .bind(await sha256(token), kind, Date.now()).first();
}
export async function useToken(db, kind, token) {
  if (!isPk(token)) return null;
  return db.prepare("DELETE FROM tokens WHERE hash = ? AND kind = ? AND expires_at > ? RETURNING uid")
    .bind(await sha256(token), kind, Date.now()).first();
}

/* ---------- 문의 저장 ---------- */
export function leadStatement(db, id, r, memberId) {
  const t = Date.parse(r.receivedAt);
  const data = {};
  for (const k of ["item", "price", "moq", "biztype", "inquiryType", "message", "ready", "pageUrl", "referrer"]) if (r[k]) data[k] = r[k];
  return db.prepare(
    `INSERT OR IGNORE INTO leads(id, type, name, phone, email, company, region, category, data, marketing, member_id, created_at, day, due_at, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, r.formType, r.name || null, r.phone || null, r.email || null, r.company || null, r.region || null,
      r.category || null, JSON.stringify(data), r.agreeMarketing ? 1 : 0, memberId || null,
      r.receivedAt, kstDay(t), dueAt(r.formType, t), r.receivedAt);
}

/** 개인정보처리방침의 보유기간에 맞춘 자동 파기. 하루 한 번만 실행됩니다. */
export async function purge(db) {
  const today = kstDay();
  if ((await getSetting(db, "last_purge")) === today) return;
  await putSetting(db, "last_purge", today);
  const now = Date.now();
  const yearAgo = new Date(now - 365 * DAY).toISOString();
  const wipe = "status = 'erased', name = NULL, phone = NULL, email = NULL, company = NULL, region = NULL, data = '{}', memo = NULL, member_id = NULL";
  const jobs = [
    db.prepare(`UPDATE leads SET ${wipe} WHERE type != 'notify' AND marketing = 0 AND created_at < ? AND status != 'erased'`).bind(yearAgo),
    // 마케팅 수신에 동의한 분은 연락처만 남기고 문의 내용은 지웁니다
    db.prepare("UPDATE leads SET data = '{}', memo = NULL WHERE type != 'notify' AND marketing = 1 AND created_at < ?").bind(yearAgo),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM tokens WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM attempts WHERE reset_at < ?").bind(now),
  ];
  const sent = await getSetting(db, "alert_sent_on");
  if (sent && addDays(sent, 180) < today)
    jobs.push(db.prepare(`UPDATE leads SET ${wipe} WHERE type = 'notify' AND marketing = 0 AND status != 'erased'`));
  await db.batch(jobs);
}
export const WIPE_LEAD = "status = 'erased', name = NULL, phone = NULL, email = NULL, company = NULL, region = NULL, data = '{}', memo = NULL, member_id = NULL, marketing = 0";

/** 탈퇴: 개인정보를 지우고 가입일만 남겨 KPI 합계가 바뀌지 않게 합니다 */
export async function withdraw(db, id) {
  await db.batch([
    db.prepare(`UPDATE members SET status = 'withdrawn', email = NULL, pw = NULL, salt = NULL, name = NULL, phone = NULL,
      company = NULL, biz_no = NULL, biz_status = NULL, region = NULL, categories = NULL, marketing = 0, marketing_at = NULL,
      memo = NULL, last_login_at = NULL, withdrawn_at = ? WHERE id = ?`).bind(new Date().toISOString(), id),
    db.prepare("DELETE FROM sessions WHERE kind = 'member' AND uid = ?").bind(id),
    db.prepare("DELETE FROM tokens WHERE kind = 'member_reset' AND uid = ?").bind(id),
    db.prepare("UPDATE leads SET member_id = NULL WHERE member_id = ?").bind(id),
  ]);
}
