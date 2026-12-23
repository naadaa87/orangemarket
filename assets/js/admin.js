/* 오렌지 1,000 창고 관리자 화면. 권한은 서버가 확인하고, 화면은 쓸 수 있는 메뉴만 보여줍니다. */
(function () {
  "use strict";
  var api = function (p, m, b) { return OM.api("admin/" + p, m, b); };
  var esc = OM.esc, app = document.getElementById("app");
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.from((c || document).querySelectorAll(s)); };
  var ME = null, RANK = { viewer: 1, manager: 2, owner: 3 };
  var ROLE = { viewer: "조회 전용", manager: "운영 담당", owner: "최고관리자" };
  var TYPE = { notify: "오픈 알림", business: "대량 구매", supply: "입점·납품", general: "일반 문의" };
  var STATUS = { "new": ["신규", "warn"], progress: ["처리 중", "navy"], replied: ["회신 완료", "good"], closed: ["종료", ""] };
  var BIZ = { pending: ["확인 대기", "warn"], verified: ["확인 완료", "good"], rejected: ["반려", "bad"] };
  var can = function (r) { return ME && RANK[ME.role] >= RANK[r]; };
  var tag = function (t) { return t ? '<span class="tag' + (t[1] ? " tag--" + t[1] : "") + '">' + t[0] + "</span>" : ""; };
  var n = function (v) { return Number(v || 0).toLocaleString("ko-KR"); };
  var when = function (iso, time) {
    if (!iso) return "없음";
    return new Date(iso).toLocaleString("ko-KR", time === false ? { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric" }
      : { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  };
  var md = function (d) { return +d.slice(5, 7) + "." + +d.slice(8, 10); };
  var toastT;
  function toast(t) { var el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove("on"); }, 3200); }
  function fail(e) { if (e.status === 401 && ME) { ME = null; closeAll(); gateLogin("로그인 시간이 끝났습니다. 다시 로그인해 주세요."); } else toast(e.message); }
  function closeAll() { $$("dialog").forEach(function (d) { d.remove(); }); }

  /** 폼 제출 공통: 버튼 잠금, 오류 표시 */
  function onSubmit(form, fn) {
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var btn = $('[type="submit"]', form), err = $(".err", form), label = btn.textContent;
      if (err) err.textContent = "";
      btn.disabled = true; btn.textContent = "처리 중";
      try { await fn(Object.fromEntries(new FormData(form)), form); }
      catch (e) { if (e.status === 401 && ME) fail(e); else if (err) err.textContent = e.message; else toast(e.message); }
      finally { btn.disabled = false; btn.textContent = label; }
    });
  }
  async function guard(btn, fn) { btn.disabled = true; try { await fn(); } catch (e) { fail(e); } finally { btn.disabled = false; } }

  function dialog(cls, title, html) {
    var d = document.createElement("dialog"); d.className = cls;
    d.setAttribute("aria-label", title);
    d.innerHTML = '<div class="dlg"><div class="dlg__hd"><h2>' + esc(title) + '</h2><button class="x" type="button" aria-label="닫기">&times;</button></div>' + html + "</div>";
    document.body.appendChild(d);
    d.addEventListener("close", function () { d.remove(); });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
    $(".x", d).onclick = function () { d.close(); };
    d.showModal(); return d;
  }
  function confirmBox(title, text, label) {
    return new Promise(function (ok) {
      var d = dialog("modal", title, "<p>" + esc(text) + '</p><div class="row row--end"><button class="btn" data-no>취소</button><button class="btn btn--bad" data-yes>' + esc(label) + "</button></div>"), v = false;
      $("[data-no]", d).onclick = function () { d.close(); };
      $("[data-yes]", d).onclick = function () { v = true; d.close(); };
      d.addEventListener("close", function () { ok(v); });
    });
  }
  function linkBox(title, text, link) {
    var d = dialog("modal", title, "<p>" + esc(text) + '</p><label class="f"><span>링크</span><input class="inp" readonly value="' + esc(link) + '"></label><div class="row row--end"><button class="btn btn--main" data-copy>링크 복사</button></div>');
    $("[data-copy]", d).onclick = async function () { try { await navigator.clipboard.writeText(link); toast("링크를 복사했습니다."); } catch (e) { $("input", d).select(); toast("링크를 직접 복사해 주세요."); } };
    $("input", d).onfocus = function () { this.select(); };
  }

  /* ---------- 로그인 전 화면 ---------- */
  var gate = function (html, wide) { app.innerHTML = '<div class="gate' + (wide ? " gate--wide" : "") + '"><div class="gate__box">' + html + "</div></div>"; };
  var pwField = function (label, name, auto) { return '<label class="f"><span>' + label + '</span><input class="inp" type="password" name="' + name + '" required autocomplete="' + auto + '"></label>'; };
  function newPw(d) {
    var p = OM.pwProblem(d.pw, 10); if (p) throw new Error(p);
    if (d.pw !== d.pw2) throw new Error("비밀번호 두 칸이 서로 다릅니다.");
  }
  function gateGuide(st) {
    gate('<h1>관리자 준비</h1><p class="lead">아래 순서대로 Cloudflare에 등록하면 이 화면이 최초 관리자 만들기로 바뀝니다. 브라우저에서 모두 할 수 있습니다.</p>' +
      '<ol class="setup"><li><div><b>데이터베이스 만들기</b><p class="muted">Cloudflare 왼쪽 메뉴에서 D1 SQL database로 들어가 Create Database를 누릅니다. 이름은 <code>orange1000</code>으로 하면 됩니다.</p></div></li>' +
      '<li><div><b>홈페이지에 연결하기</b><p class="muted">Workers &amp; Pages에서 이 홈페이지 프로젝트를 열고 Settings, Bindings, Add, D1 database bindings를 차례로 누릅니다. 방금 만든 데이터베이스를 고르고, Variable name은 반드시 <code>DB</code>로 적습니다.</p></div></li>' +
      '<li><div><b>설정 열쇠 등록하기</b> ' + (st.setupKey ? '<span class="tag tag--good">등록됨</span>' : "") + '<p class="muted">Settings, Variables and Secrets에서 Add를 누르고 이름에 <code>ADMIN_SETUP_KEY</code>를 적습니다. Encrypt를 선택해 저장합니다. 값은 20자 이상으로 직접 정하고 다른 사람에게 알려주지 마세요.</p></div></li>' +
      '<li><div><b>다시 배포하기</b><p class="muted">Deployments에서 가장 위 배포의 메뉴를 열고 Retry deployment를 누릅니다. 1~2분 뒤 이 화면을 새로고침하세요.</p></div></li></ol>' +
      '<button class="btn btn--main" data-reload>새로고침</button>', true);
  }
  function gateSetup(st) {
    gate('<h1>최초 관리자 만들기</h1><p class="lead">이 계정이 최고관리자가 됩니다. 한 번 만들면 이 화면은 다시 열리지 않습니다.</p>' + (st.setupKey ? "" : '<p class="note note--bad" style="margin-bottom:16px">ADMIN_SETUP_KEY가 등록돼 있지 않습니다. Cloudflare에 Secret으로 추가하고 다시 배포해 주세요.</p>') +
      '<form class="form">' + pwField("설정 열쇠 (ADMIN_SETUP_KEY)", "key", "off") + '<label class="f"><span>이름</span><input class="inp" name="name" required autocomplete="name"></label><label class="f"><span>이메일</span><input class="inp" type="email" name="email" required autocomplete="username"></label>' +
      pwField("비밀번호 (10자 이상)", "pw", "new-password") + pwField("비밀번호 확인", "pw2", "new-password") + '<p class="err" role="alert"></p><button class="btn btn--main" type="submit">관리자 만들기</button></form>');
    onSubmit($("form"), async function (d) { newPw(d); ME = (await api("setup", "POST", { key: d.key, name: d.name, email: d.email, pk: await OM.pk("admin", d.email, d.pw) })).me; start(); });
  }
  function gateLogin(msg) {
    gate('<h1>관리자 로그인</h1><p class="lead">' + esc(msg || "오렌지 1,000 창고 홈페이지를 관리합니다.") + '</p><form class="form"><label class="f"><span>이메일</span><input class="inp" type="email" name="email" required autocomplete="username"></label>' + pwField("비밀번호", "pw", "current-password") +
      '<p class="err" role="alert"></p><button class="btn btn--main" type="submit">로그인</button><p class="small muted">비밀번호를 잊었다면 최고관리자에게 새 링크를 요청해 주세요.</p></form>');
    onSubmit($("form"), async function (d) { ME = (await api("login", "POST", { email: d.email, pk: await OM.pk("admin", d.email, d.pw) })).me; start(); });
  }
  async function gateInvite(token) {
    try {
      var a = await api("invite-info", "POST", { token: token });
      gate("<h1>비밀번호 정하기</h1><p class=\"lead\">" + esc(a.name) + "님, 관리자 계정에 쓸 비밀번호를 정해 주세요.</p>" + '<form class="form"><label class="f"><span>이메일</span><input class="inp" type="email" name="email" readonly autocomplete="username" value="' + esc(a.email) + '"></label>' + pwField("비밀번호 (10자 이상)", "pw", "new-password") + pwField("비밀번호 확인", "pw2", "new-password") + '<p class="err" role="alert"></p><button class="btn btn--main" type="submit">저장하고 시작</button></form>');
      onSubmit($("form"), async function (d) { newPw(d); ME = (await api("invite", "POST", { token: token, pk: await OM.pk("admin", a.email, d.pw) })).me; history.replaceState(null, "", "/admin"); start(); });
    } catch (e) { history.replaceState(null, "", "/admin"); gateLogin(e.message); }
  }

  /* ---------- 뼈대 ---------- */
  var PAGES = [["kpi", "KPI 현황", "viewer"], ["leads", "문의함", "viewer"], ["members", "회원", "viewer"], ["posts", "공지·행사", "viewer"], ["site", "홈페이지 표시", "owner"], ["admins", "관리자 계정", "owner"], ["audit", "활동 기록", "owner"]];
  function start() {
    var i = 0;
    app.innerHTML = '<div class="shell"><aside class="side"><div class="brand"><img src="/assets/icons/favicon.svg" alt=""><div><b>오렌지 1,000 창고</b><span>관리자</span></div></div><nav class="nav" aria-label="관리자 메뉴">' +
      PAGES.filter(function (p) { return can(p[2]); }).map(function (p) { i++; return '<a href="#/' + p[0] + '" data-p="' + p[0] + '"><i aria-hidden="true">0' + i + "</i>" + p[1] + "</a>"; }).join("") +
      '</nav><div class="who"><b>' + esc(ME.name) + '</b><span class="muted">' + ROLE[ME.role] + '</span><div class="row"><button class="btn btn--text" data-pw>비밀번호 변경</button><button class="btn btn--text" data-out>로그아웃</button></div></div></aside><main class="main" id="view" tabindex="-1"></main></div>';
    $("[data-out]").onclick = function () { guard(this, async function () { await api("logout", "POST", {}); ME = null; gateLogin("로그아웃했습니다."); }); };
    $("[data-pw]").onclick = changePw;
    route();
  }
  function changePw() {
    var d = dialog("modal", "비밀번호 변경", '<form class="form">' + pwField("현재 비밀번호", "cur", "current-password") + pwField("새 비밀번호 (10자 이상)", "pw", "new-password") + pwField("새 비밀번호 확인", "pw2", "new-password") + '<p class="err" role="alert"></p><button class="btn btn--main" type="submit">변경</button></form>');
    onSubmit($("form", d), async function (v) { newPw(v); await api("password", "POST", { pk: await OM.pk("admin", ME.email, v.cur), newPk: await OM.pk("admin", ME.email, v.pw) }); d.close(); toast("비밀번호를 바꿨습니다."); });
  }
  var seq = 0;
  async function route() {
    if (!ME) return;
    var raw = location.hash.replace(/^#\/?/, "").split("?"), key = raw[0] || "kpi", q = new URLSearchParams(raw[1] || "");
    var page = PAGES.find(function (p) { return p[0] === key && can(p[2]); }) || PAGES[0], mine = ++seq;
    $$(".nav a").forEach(function (a) { if (a.dataset.p === page[0]) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    document.title = page[1] + " | 오렌지 1,000 창고 관리자";
    var v = $("#view");
    try { await VIEW[page[0]](v, q, function () { return mine === seq && ME; }); }
    catch (e) { if (mine !== seq) return; if (e.status === 401) return fail(e); v.innerHTML = '<div class="panel"><p class="none">' + esc(e.message) + '</p><p style="text-align:center"><button class="btn" data-again>다시 불러오기</button></p></div>'; $("[data-again]", v).onclick = route; }
  }
  var go = function (page, q) { var s = q.toString(), h = "#/" + page + (s ? "?" + s : ""); if (location.hash === h) route(); else location.hash = h; };
  var head = function (t, sub, right) { return '<div class="head"><div><h1>' + t + "</h1>" + (sub ? "<p>" + sub + "</p>" : "") + "</div>" + (right || "") + "</div>"; };

  /* ---------- 차트 ---------- */
  var ACTS = [["signup", "회원가입", "--c1"], ["notify", "오픈 알림", "--c2"], ["business", "대량 구매", "--c3"], ["supply", "입점·납품", "--c4"]];
  function bucket(s) {
    if (s.length <= 31) return s.map(function (x) { return Object.assign({ label: md(x.day) }, x); });
    var out = [];
    for (var i = s.length; i > 0; i -= 7) {
      var part = s.slice(Math.max(0, i - 7), i), o = { label: md(part[0].day) + "~" + md(part[part.length - 1].day) };
      part.forEach(function (x) { for (var k in x) if (k !== "day") o[k] = (o[k] || 0) + x[k]; });
      out.unshift(o);
    }
    return out;
  }
  function top(max) { if (max <= 4) return 4; var p = Math.pow(10, Math.floor(Math.log10(max))), k = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find(function (m) { return m * p >= max && Math.round(m * p) % 2 === 0 && Number.isInteger(Math.round(m * p * 10) / 10); }) || 10; return Math.max(4, Math.round(k * p)); }
  function plot(el, rows, line) {
    if (!rows.some(function (r) { return line ? r.visits : ACTS.some(function (a) { return r[a[0]]; }); })) { el.innerHTML = '<p class="none">이 기간에 집계된 기록이 없습니다.</p>'; return; }
    var W = Math.max(300, el.clientWidth), H = 220, L = 40, B = 26, T = 8, iw = W - L - 6, ih = H - B - T;
    var tot = function (r) { return line ? r.visits : ACTS.reduce(function (t, a) { return t + r[a[0]]; }, 0); };
    var m = top(Math.max.apply(null, rows.map(tot))), step = iw / rows.length, x = function (i) { return L + step * (i + .5); }, y = function (v) { return T + ih - ih * v / m; };
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + (line ? "방문 추이" : "가입과 신청 추이") + '. 값은 아래 표로 볼 수 있습니다.">';
    [0, m / 2, m].forEach(function (g) { s += '<line x1="' + L + '" x2="' + W + '" y1="' + y(g) + '" y2="' + y(g) + '" stroke="' + (g ? "#ecece6" : "#cfcfc6") + '"/><text x="' + (L - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + n(g) + "</text>"; });
    var every = Math.ceil(rows.length / Math.max(2, Math.floor(iw / 78)));
    rows.forEach(function (r, i) { if (i % every === 0) s += '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + r.label.split("~")[0] + "</text>"; });
    if (line) {
      s += '<polyline fill="none" stroke="var(--c1)" stroke-width="2" stroke-linejoin="round" points="' + rows.map(function (r, i) { return x(i) + "," + y(r.visits); }).join(" ") + '"/><line class="cx" y1="' + T + '" y2="' + (T + ih) + '" stroke="#8d8d84" visibility="hidden"/><circle class="cd" r="5" fill="var(--c1)" stroke="#fff" stroke-width="2" visibility="hidden"/>';
    } else {
      var bw = Math.min(26, step * .62);
      rows.forEach(function (r, i) {
        var b = 0, live = ACTS.filter(function (a) { return r[a[0]]; });
        live.forEach(function (a, j) {
          var y0 = y(b), y1 = y(b + r[a[0]]), h = Math.max(1, y0 - y1 - (j ? 2 : 0)), last = j === live.length - 1, q = last ? Math.min(4, h, bw / 2) : 0, l = x(i) - bw / 2;
          s += '<path fill="var(' + a[2] + ')" d="M' + l + " " + (y1 + h) + "v" + -(h - q) + "q0 " + -q + " " + q + " " + -q + "h" + (bw - 2 * q) + "q" + q + " 0 " + q + " " + q + "v" + (h - q) + 'z"/>';
          b += r[a[0]];
        });
      });
    }
    el.innerHTML = s + '</svg><div class="tip" hidden></div>';
    var svg = $("svg", el), tip = $(".tip", el);
    svg.addEventListener("pointermove", function (e) {
      var r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(rows.length - 1, Math.floor(((e.clientX - r.left) * W / r.width - L) / step))), d = rows[i];
      tip.innerHTML = "<b>" + d.label + "</b>" + (line ? "방문 " + n(d.visits) + "<br>페이지 조회 " + n(d.views) : ACTS.map(function (a) { return '<i style="background:var(' + a[2] + ')"></i>' + a[1] + " " + n(d[a[0]]); }).join("<br>"));
      tip.hidden = false;
      tip.style.left = Math.min(Math.max(0, x(i) - tip.offsetWidth / 2), W - tip.offsetWidth) + "px"; tip.style.top = (line ? Math.max(0, y(d.visits) - tip.offsetHeight - 12) : 0) + "px";
      if (line) { var c = $(".cx", svg), o = $(".cd", svg); c.setAttribute("x1", x(i)); c.setAttribute("x2", x(i)); o.setAttribute("cx", x(i)); o.setAttribute("cy", y(d.visits)); c.setAttribute("visibility", "visible"); o.setAttribute("visibility", "visible"); }
    });
    svg.addEventListener("pointerleave", function () { tip.hidden = true; if (line) { $(".cx", svg).setAttribute("visibility", "hidden"); $(".cd", svg).setAttribute("visibility", "hidden"); } });
  }
  function table(rows, cols) { return '<details class="tv"><summary>표로 보기</summary><div class="scroll"><table><thead><tr><th>날짜</th>' + cols.map(function (c) { return "<th>" + c[1] + "</th>"; }).join("") + "</tr></thead><tbody>" + rows.slice().reverse().map(function (r) { return "<tr><td>" + r.label + "</td>" + cols.map(function (c) { return '<td class="num">' + n(r[c[0]]) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div></details>"; }
  function bars(items, name) { if (!items.length) return '<p class="none">아직 기록이 없습니다.</p>'; var m = items[0].n; return '<ul class="bars">' + items.map(function (x) { return "<li><span>" + esc(name ? name(x.label) : x.label) + '</span><span class="t"><i style="width:' + (100 * x.n / m) + '%"></i></span><b>' + n(x.n) + "</b></li>"; }).join("") + "</ul>"; }
  var PATHS = { "/": "홈", "/brand": "브랜드", "/category": "상품 카테고리", "/deals": "특가·행사", "/stores": "지점 안내", "/store-detail": "1호점 미리보기", "/business": "사업자 구매", "/supply": "입점·납품", "/membership": "멤버십 안내", "/faq": "고객센터", "/notify": "오픈 알림·문의", "/signup": "회원가입", "/guide": "쇼핑 가이드", "/guide-bulk-storage": "가이드: 대용량 보관법", "/guide-refurb": "가이드: 리퍼브 상품", "/guide-supplier-overstock": "가이드: 재고 납품", "/guide-warehouse-shopping": "가이드: 창고형 쇼핑" };

  /* ---------- 화면 ---------- */
  var VIEW = {};
  VIEW.kpi = async function (v, q, live) {
    var days = +q.get("days") || 30, k = await api("kpi?days=" + days);
    if (!live()) return;
    var acts = function (s) { return (s.signup || 0) + (s.notify || 0) + (s.business || 0) + (s.supply || 0) + (s.general || 0); };
    var hasPrev = k.trackedSince && k.trackedSince <= k.prevFrom;
    var delta = function (a, b, ok) {
      if (!ok) return '<span class="delta">비교할 이전 기록 없음</span>';
      if (!b) return '<span class="delta">이전 기간 0</span>';
      var p = Math.round(100 * (a - b) / b);
      return '<span class="delta' + (p > 0 ? " delta--up" : p < 0 ? " delta--down" : "") + '">이전 ' + k.days + "일보다 " + (p === 0 ? "변화 없음" : Math.abs(p) + "% " + (p > 0 ? "증가" : "감소")) + "</span>";
    };
    var rate = k.now.visits ? 100 * acts(k.now) / k.now.visits : null, full = k.trackedSince && k.trackedSince <= k.from;
    var tile = function (t, val, d) { return '<div class="kpi"><dt>' + t + "</dt><dd><b class=\"num\">" + val + "</b>" + d + "</dd></div>"; };
    var rows = bucket(k.series), r = k.response, qn = k.queue, m = k.members, g = k.month.goals;
    var goals = [["visits", "방문"], ["signup", "회원가입"], ["notify", "오픈 알림"], ["business", "대량 구매 문의"], ["supply", "입점·납품 제안"]].filter(function (x) { return g[x[0]]; });
    v.innerHTML = head("KPI 현황", when(k.from + "T00:00:00Z", false) + "부터 " + when(k.to + "T00:00:00Z", false) + "까지, 한국시간 기준", '<div class="seg" role="group" aria-label="기간">' + [7, 30, 90].map(function (d) { return '<button data-d="' + d + '" aria-pressed="' + (d === k.days) + '">' + d + "일</button>"; }).join("") + "</div>") +
      '<div class="todo"><a href="#/leads?status=overdue"' + (qn.overdue ? ' class="is-bad"' : "") + ">답변 기한 지남 <b>" + n(qn.overdue) + '</b></a><a href="#/leads?status=new">신규 문의 <b>' + n(qn.fresh) + '</b></a><a href="#/leads?status=progress">처리 중 <b>' + n(qn.progress) + '</b></a><a href="#/members?status=bizpending">사업자 확인 대기 <b>' + n(m.pending) + "</b></a></div>" +
      '<dl class="kpis">' + tile("방문", n(k.now.visits), delta(k.now.visits, k.prev.visits, hasPrev)) + tile("전환율", rate === null || !full ? "-" : rate.toFixed(1) + "%", '<span class="delta">' + (full || !k.trackedSince ? "가입·신청·문의 ÷ 방문" : when(k.trackedSince + "T00:00:00Z", false) + "부터 방문 집계") + "</span>") +
      tile("회원가입", n(k.now.signup), delta(k.now.signup, k.prev.signup, hasPrev)) + tile("오픈 알림", n(k.now.notify), delta(k.now.notify, k.prev.notify, hasPrev)) + tile("대량 구매 문의", n(k.now.business), delta(k.now.business, k.prev.business, hasPrev)) + tile("입점·납품 제안", n(k.now.supply), delta(k.now.supply, k.prev.supply, hasPrev)) + "</dl>" +
      '<div class="cols"><section class="panel"><div class="panel__hd"><h2>방문 추이</h2><span class="small muted">' + (k.days > 31 ? "7일 단위" : "일 단위") + '</span></div><div class="chart" data-c="v"></div>' + table(rows, [["visits", "방문"], ["views", "페이지 조회"]]) + '</section><section class="panel"><div class="panel__hd"><h2>가입과 신청 추이</h2><div class="key">' + ACTS.map(function (a) { return '<span><i style="background:var(' + a[2] + ')"></i>' + a[1] + "</span>"; }).join("") + '</div></div><div class="chart" data-c="a"></div>' + table(rows, ACTS.concat([["general", "일반 문의"]])) + "</section></div>" +
      '<div class="cols"><section class="panel"><div class="panel__hd"><h2>이번 달 목표</h2>' + (can("owner") ? '<button class="btn" data-goal>목표 정하기</button>' : "") + "</div>" + (goals.length ? '<div class="goal">' + goals.map(function (x) { var now = k.month.sum[x[0]] || 0, p = Math.round(100 * now / g[x[0]]); return '<div><div class="goal__t"><span>' + x[1] + '</span><span class="num"><b>' + n(now) + "</b> / " + n(g[x[0]]) + " (" + p + '%)</span></div><div class="meter" role="img" aria-label="' + p + '퍼센트"><i style="width:' + Math.min(100, p) + '%"></i></div></div>'; }).join("") + "</div>" : '<p class="none">정해 둔 목표가 없습니다.</p>') + "</section>" +
      '<section class="panel"><div class="panel__hd"><h2>문의 응대</h2><span class="small muted">대량 구매·일반 3영업일, 입점 7영업일 기준</span></div><dl class="facts"><dt>기간 내 접수</dt><dd>' + n(r.total) + "건</dd><dt>회신 완료</dt><dd>" + n(r.replied) + "건</dd><dt>기한 내 답변율</dt><dd>" + (r.judged ? Math.round(100 * r.ontime / r.judged) + "%" : "-") + "</dd><dt>평균 답변 시간</dt><dd>" + (r.hours === null ? "-" : r.hours < 48 ? r.hours.toFixed(1) + "시간" : (r.hours / 24).toFixed(1) + "일") + "</dd></dl></section></div>" +
      '<div class="cols"><section class="panel"><div class="panel__hd"><h2>유입 경로</h2><span class="small muted">방문 기준</span></div>' + bars(k.sources) + '</section><section class="panel"><div class="panel__hd"><h2>많이 본 페이지</h2><span class="small muted">조회 기준</span></div>' + bars(k.pages, function (p) { return PATHS[p] || p; }) + '</section><section class="panel"><div class="panel__hd"><h2>관심 지역</h2><span class="small muted">오픈 알림·회원가입에서 적은 그대로</span></div>' + bars(k.regions) + '</section><section class="panel"><div class="panel__hd"><h2>관심 카테고리</h2><span class="small muted">중복 선택 포함</span></div>' + bars(k.categories) + "</section></div>" +
      '<section class="panel"><div class="panel__hd"><h2>모은 고객</h2><span class="small muted">전체 누적, 현재 기준</span></div><dl class="facts" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:18px">' + [["회원", m.total], ["사업자 회원", m.business], ["마케팅 동의 회원", m.marketing], ["오픈 알림 신청자", k.alertPeople], ["기간 내 탈퇴", m.withdrawn]].map(function (x) { return '<div><dt class="muted">' + x[0] + '</dt><dd style="text-align:left;font-size:22px">' + n(x[1]) + "명</dd></div>"; }).join("") + "</dl></section>" +
      '<p class="small muted">매출·객단가·재고회전 지표는 매장 계산 시스템(POS)이 연결된 뒤에 집계할 수 있어 지금은 표시하지 않습니다.</p>';
    var draw = function () { plot($('[data-c="v"]', v), rows, true); plot($('[data-c="a"]', v), rows, false); };
    draw(); redraw = draw;
    $$("[data-d]", v).forEach(function (b) { b.onclick = function () { go("kpi", new URLSearchParams({ days: b.dataset.d })); }; });
    var gb = $("[data-goal]", v);
    if (gb) gb.onclick = function () {
      var d = dialog("modal", "월 목표", '<form class="form"><p class="muted">매달 같은 목표로 진행률을 보여줍니다. 비워 두면 표시하지 않습니다.</p>' + [["visits", "방문"], ["signup", "회원가입"], ["notify", "오픈 알림"], ["business", "대량 구매 문의"], ["supply", "입점·납품 제안"]].map(function (x) { return '<label class="f"><span>' + x[1] + '</span><input class="inp" type="number" min="0" inputmode="numeric" name="' + x[0] + '" value="' + (g[x[0]] || "") + '"></label>'; }).join("") + '<p class="err" role="alert"></p><button class="btn btn--main" type="submit">저장</button></form>');
      onSubmit($("form", d), async function (x) { await api("settings", "PUT", { goals: x }); d.close(); toast("목표를 저장했습니다."); route(); });
    };
  };
  var redraw = null, rt;
  addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { if (redraw && $('[data-c="v"]')) redraw(); }, 150); });

  function filterBar(q, page, selects) {
    return '<form class="filters" role="search"><input class="inp q" type="search" name="q" aria-label="검색" placeholder="' + (can("manager") ? "이름, 연락처, 이메일, 업체명 검색" : "지역 검색") + '" value="' + esc(q.get("q") || "") + '">' + selects.map(function (s) { return '<select class="inp" name="' + s[0] + '" aria-label="' + s[1] + '"><option value="">' + s[1] + " 전체</option>" + s[2].map(function (o) { return '<option value="' + o[0] + '"' + (q.get(s[0]) === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select>"; }).join("") +
      '<label class="check"><input type="checkbox" name="marketing" value="1"' + (q.get("marketing") ? " checked" : "") + '>마케팅 동의만</label><button class="btn" type="submit">찾기</button></form>';
  }
  function wireFilter(v, page) {
    var f = $(".filters", v), run = function () { var p = new URLSearchParams(); new FormData(f).forEach(function (x, k) { if (x) p.set(k, x); }); go(page, p); };
    f.onsubmit = function (e) { e.preventDefault(); run(); };
    $$("select, [type=checkbox]", f).forEach(function (s) { s.onchange = run; });
  }
  function pager(r) { var last = Math.max(1, Math.ceil(r.total / r.per)); return '<div class="pager"><span class="muted">전체 ' + n(r.total) + "건</span>" + (last > 1 ? '<div class="row"><button class="btn" data-pg="' + (r.page - 1) + '"' + (r.page <= 1 ? " disabled" : "") + '>이전</button><span class="num">' + r.page + " / " + last + '</span><button class="btn" data-pg="' + (r.page + 1) + '"' + (r.page >= last ? " disabled" : "") + ">다음</button></div>" : "") + "</div>"; }
  function wirePager(v, page, q) { $$("[data-pg]", v).forEach(function (b) { b.onclick = function () { q.set("page", b.dataset.pg); go(page, q); }; }); }
  function wireOpen(v, fn) { $$("tr[data-open]", v).forEach(function (tr) { tr.onclick = function () { fn(tr.dataset.open).catch(fail); }; }); }
  function exportBox(what, q) {
    var d = dialog("modal", what === "leads" ? "문의 내려받기" : "회원 내려받기", '<form class="form"><p>지금 화면의 검색 조건에 맞는 목록을 엑셀에서 열 수 있는 파일로 받습니다. 개인정보가 들어 있으니 쓰고 나면 삭제해 주세요.</p><label class="f"><span>내려받는 이유 (활동 기록에 남습니다)</span><input class="inp" name="reason" required placeholder="예) 오픈 안내 문자 발송"></label><p class="err" role="alert"></p><button class="btn btn--main" type="submit">내려받기</button></form>');
    onSubmit($("form", d), async function (x) {
      var b = Object.fromEntries(q); b.reason = x.reason;
      var r = await api(what + "-export", "POST", b), a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" })); a.download = (what === "leads" ? "문의" : "회원") + "_" + new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }) + ".csv"; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); d.close(); toast(n(r.count) + "건을 내려받았습니다.");
    });
  }

  VIEW.leads = async function (v, q, live) {
    var r = await api("leads?" + q); if (!live()) return;
    var late = function (x) { return !x.replied_at && x.due_at && (x.status === "new" || x.status === "progress") && new Date(x.due_at) < new Date(); };
    v.innerHTML = head("문의함", "오픈 알림, 대량 구매, 입점·납품, 일반 문의가 모두 여기로 들어옵니다.", can("manager") ? '<button class="btn" data-ex>내려받기</button>' : "") +
      filterBar(q, "leads", [["type", "유형", Object.entries(TYPE)], ["status", "상태", [["overdue", "답변 기한 지남"], ["open", "처리 전체"], ["new", "신규"], ["progress", "처리 중"], ["replied", "회신 완료"], ["closed", "종료"]]]]) +
      '<div class="panel list"><div class="scroll">' + (r.items.length ? "<table><thead><tr><th>신청인</th><th>유형</th><th>연락처</th><th>지역·카테고리</th><th>상태</th><th>담당</th><th>접수</th><th>답변 기한</th></tr></thead><tbody>" + r.items.map(function (x) {
        return '<tr data-open="' + esc(x.id) + '"><td><button class="open">' + esc(x.company || x.name || "이름 없음") + "</button>" + (x.company ? '<span class="small">' + esc(x.name) + "</span>" : "") + '</td><td class="nw">' + TYPE[x.type] + "</td><td>" + esc(x.phone || "") + '<span class="small">' + esc(x.email || "") + "</span></td><td>" + esc(x.region || "") + '<span class="small">' + esc(x.category || "") + "</span></td><td>" + tag(x.type === "notify" && x.status === "new" ? ["신청", ""] : STATUS[x.status]) + "</td><td" + (x.assignee ? ' data-l="담당"' : "") + ">" + esc(x.assignee || "") + '</td><td class="nw" data-l="접수">' + when(x.created_at) + '</td><td class="nw"' + (x.due_at && !x.replied_at && x.status !== "closed" ? ' data-l="기한"' : "") + ">" + (late(x) ? '<span class="tag tag--bad">' + md(new Date(Date.parse(x.due_at) + 324e5).toISOString()) + " 지남</span>" : x.due_at && !x.replied_at && x.status !== "closed" ? md(new Date(Date.parse(x.due_at) + 324e5).toISOString()) : "") + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="none">조건에 맞는 문의가 없습니다.</p>') + "</div></div>" + pager(r);
    wireFilter(v, "leads"); wirePager(v, "leads", q); wireOpen(v, openLead);
    var ex = $("[data-ex]", v); if (ex) ex.onclick = function () { exportBox("leads", q); };
  };
  async function openLead(id) {
    var both = await Promise.all([api("leads/" + encodeURIComponent(id)), api("staff")]), x = both[0].item, D = x.data, edit = can("manager");
    var row = function (l, val) { return val ? "<dt>" + l + "</dt><dd>" + val + "</dd>" : ""; };
    var tel = x.phone && edit ? '<a href="tel:' + esc(x.phone) + '">' + esc(x.phone) + "</a>" : esc(x.phone), mail = x.email && edit ? '<a href="mailto:' + esc(encodeURI(x.email)) + '">' + esc(x.email) + "</a>" : esc(x.email);
    var d = dialog("drawer", TYPE[x.type] + (x.company ? ", " + x.company : x.name ? ", " + x.name : ""), '<dl class="info">' + row("상태", tag(STATUS[x.status])) + row("이름", esc(x.name)) + row("업체명", esc(x.company)) + row("연락처", tel) + row("이메일", mail) + row("관심 지역", esc(x.region)) + row("카테고리", esc(x.category)) + row("업종", esc(D.biztype)) + row("문의 유형", esc(D.inquiryType)) + row("제안 품목", esc(D.item)) + row("희망 단가", esc(D.price)) + row("최소 주문량", esc(D.moq)) + row("준비 서류", esc(D.ready)) + row("회원번호", esc(x.member_no)) + row("접수", when(x.created_at)) + row("답변 기한", x.due_at ? when(x.due_at) : "") + row("답변", x.replied_at ? when(x.replied_at) : "") + row("마케팅", x.marketing ? "수신 동의" : "동의하지 않음") + "</dl>" +
      (D.message ? '<div class="msg">' + esc(D.message) + "</div>" : "") +
      (edit ? '<form class="form cut"><label class="f"><span>처리 상태</span><select class="inp" name="status">' + Object.keys(STATUS).map(function (s) { return '<option value="' + s + '"' + (s === x.status ? " selected" : "") + ">" + STATUS[s][0] + "</option>"; }).join("") + '</select></label><label class="f"><span>담당자</span><select class="inp" name="assignee"><option value="">정하지 않음</option>' + Array.from(new Set(both[1].items.concat(x.assignee ? [x.assignee] : []))).map(function (s) { return "<option" + (s === x.assignee ? " selected" : "") + ">" + esc(s) + "</option>"; }).join("") + '</select></label><label class="f"><span>내부 메모 (고객에게 보이지 않습니다)</span><textarea class="inp" name="memo" maxlength="2000">' + esc(x.memo) + '</textarea></label><p class="err" role="alert"></p><div class="row"><button class="btn btn--main" type="submit">저장</button>' + (x.marketing ? '<button class="btn" type="button" data-off>수신 거부 처리</button>' : "") + (can("owner") ? '<button class="btn btn--bad" type="button" data-del>삭제</button>' : "") + "</div></form>" : '<p class="note">조회 전용 계정이라 개인정보와 문의 내용은 가려집니다.</p>'));
    if (!edit) return;
    var url = "leads/" + encodeURIComponent(id);
    onSubmit($("form", d), async function (b) { await api(url, "PATCH", b); d.close(); toast("저장했습니다."); route(); });
    var off = $("[data-off]", d); if (off) off.onclick = function () { guard(off, async function () { await api(url, "PATCH", { marketing: false }); d.close(); toast("수신 거부로 바꿨습니다."); route(); }); };
    var del = $("[data-del]", d); if (del) del.onclick = async function () { if (await confirmBox("문의를 삭제할까요?", "이름, 연락처, 문의 내용이 지워지고 되돌릴 수 없습니다. KPI의 접수 건수는 그대로 남습니다.", "삭제")) guard(del, async function () { await api(url, "DELETE", {}); d.close(); toast("삭제했습니다."); route(); }); };
  }

  VIEW.members = async function (v, q, live) {
    var r = await api("members?" + q); if (!live()) return;
    v.innerHTML = head("회원", "홈페이지에서 가입한 무료 회원입니다. 유료 오렌지 멤버십 회원과는 따로 관리됩니다.", can("manager") ? '<button class="btn" data-ex>내려받기</button>' : "") +
      filterBar(q, "members", [["type", "구분", [["personal", "개인"], ["business", "사업자"]]], ["status", "상태", [["active", "이용 중"], ["suspended", "정지"], ["bizpending", "사업자 확인 대기"]]]]) +
      '<div class="panel list"><div class="scroll">' + (r.items.length ? "<table><thead><tr><th>회원</th><th>구분</th><th>연락처</th><th>지역</th><th>상태</th><th>마케팅</th><th>가입</th><th>마지막 로그인</th></tr></thead><tbody>" + r.items.map(function (x) {
        return '<tr data-open="' + esc(x.id) + '"><td><button class="open">' + esc(x.company || x.name) + '</button><span class="small">' + (x.company ? esc(x.name) + " " : "") + esc(x.no) + '</span></td><td class="nw">' + (x.type === "business" ? "사업자 " + tag(BIZ[x.biz_status]) : "개인") + "</td><td>" + esc(x.phone) + '<span class="small">' + esc(x.email) + "</span></td><td>" + esc(x.region || "") + "</td><td>" + (x.status === "active" ? tag(["이용 중", "good"]) : tag(["정지", "bad"])) + '</td><td data-l="마케팅">' + (x.marketing ? "동의" : "미동의") + '</td><td class="nw" data-l="가입">' + when(x.created_at) + '</td><td class="nw" data-l="로그인">' + when(x.last_login_at) + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="none">조건에 맞는 회원이 없습니다.</p>') + "</div></div>" + pager(r);
    wireFilter(v, "members"); wirePager(v, "members", q); wireOpen(v, openMember);
    var ex = $("[data-ex]", v); if (ex) ex.onclick = function () { exportBox("members", q); };
  };
  async function openMember(id) {
    var r = await api("members/" + id), x = r.item, edit = can("manager"), biz = x.type === "business";
    var row = function (l, val) { return val ? "<dt>" + l + "</dt><dd>" + val + "</dd>" : ""; };
    var d = dialog("drawer", x.company || x.name, '<dl class="info">' + row("회원번호", esc(x.no)) + row("구분", biz ? "사업자 " + tag(BIZ[x.biz_status]) : "개인") + row("이름", esc(x.name)) + row("상호", esc(x.company)) + row("사업자번호", esc(x.biz_no)) + row("연락처", esc(x.phone)) + row("이메일", esc(x.email)) + row("관심 지역", esc(x.region)) + row("카테고리", esc(x.categories)) + row("마케팅", (x.marketing ? "수신 동의" : "동의하지 않음") + (x.marketing_at ? " (" + when(x.marketing_at) + ")" : "")) + row("가입", when(x.created_at)) + row("마지막 로그인", when(x.last_login_at)) + "</dl>" +
      (r.leads.length ? '<div class="cut"><h2>로그인하고 남긴 문의</h2><ul style="margin-top:10px;display:grid;gap:8px">' + r.leads.map(function (l) { return "<li>" + when(l.created_at) + " " + TYPE[l.type] + " " + tag(STATUS[l.status]) + "</li>"; }).join("") + "</ul></div>" : "") +
      (edit ? '<form class="form cut">' + (biz ? '<label class="f"><span>사업자 확인 (국세청 홈택스에서 조회한 뒤 바꿔 주세요)</span><select class="inp" name="bizStatus">' + Object.keys(BIZ).map(function (s) { return '<option value="' + s + '"' + (s === x.biz_status ? " selected" : "") + ">" + BIZ[s][0] + "</option>"; }).join("") + "</select></label>" : "") + '<label class="f"><span>이용 상태</span><select class="inp" name="status"><option value="active">이용 중</option><option value="suspended"' + (x.status === "suspended" ? " selected" : "") + '>정지</option></select></label><label class="f"><span>내부 메모 (회원에게 보이지 않습니다)</span><textarea class="inp" name="memo" maxlength="2000">' + esc(x.memo) + '</textarea></label><p class="err" role="alert"></p><div class="row"><button class="btn btn--main" type="submit">저장</button><button class="btn" type="button" data-reset' + (x.status !== "active" ? " disabled" : "") + ">비밀번호 재설정 링크</button>" + (x.marketing ? '<button class="btn" type="button" data-off>수신 거부 처리</button>' : "") + (can("owner") ? '<button class="btn btn--bad" type="button" data-del>탈퇴 처리</button>' : "") + "</div></form>" : '<p class="note">조회 전용 계정이라 개인정보는 가려집니다.</p>'));
    if (!edit) return;
    onSubmit($("form", d), async function (b) { await api("members/" + id, "PATCH", b); d.close(); toast("저장했습니다."); route(); });
    $("[data-reset]", d).onclick = function () { guard(this, async function () { var l = await api("members/" + id + "/reset", "POST", {}); linkBox("비밀번호 재설정 링크", "24시간 동안 한 번만 쓸 수 있습니다. 본인 확인을 위해 반드시 가입 이메일(" + l.email + ")로만 보내 주세요.", l.link); }); };
    var off = $("[data-off]", d); if (off) off.onclick = function () { guard(off, async function () { await api("members/" + id, "PATCH", { marketing: false }); d.close(); toast("수신 거부로 바꿨습니다."); route(); }); };
    var del = $("[data-del]", d); if (del) del.onclick = async function () { if (await confirmBox("탈퇴 처리할까요?", "회원의 개인정보가 바로 지워지고 되돌릴 수 없습니다.", "탈퇴 처리")) guard(del, async function () { await api("members/" + id, "DELETE", {}); d.close(); toast("탈퇴 처리했습니다."); route(); }); };
  }

  VIEW.posts = async function (v, q, live) {
    var r = await api("posts"); if (!live()) return;
    var st = function (p) { if (!p.published) return ["비공개", ""]; if (p.starts_on && p.starts_on > r.today) return ["게시 예정", "navy"]; if (p.ends_on && p.ends_on < r.today) return ["기간 종료", ""]; return ["게시 중", "good"]; };
    v.innerHTML = head("공지·행사", "공지는 1호점 페이지, 행사는 특가·행사 페이지에 나옵니다. 종료일이 지나면 자동으로 내려갑니다.", can("manager") ? '<button class="btn btn--main" data-new>새 글 쓰기</button>' : "") +
      '<div class="panel list"><div class="scroll">' + (r.items.length ? "<table><thead><tr><th>제목</th><th>종류</th><th>기간</th><th>상태</th><th>수정</th></tr></thead><tbody>" + r.items.map(function (p) { return "<tr" + (can("manager") ? ' data-open="' + p.id + '"' : "") + ">" + "<td>" + (can("manager") ? '<button class="open">' + esc(p.title) + "</button>" : "<b>" + esc(p.title) + "</b>") + '</td><td class="nw">' + (p.type === "deal" ? "행사" : "공지") + '</td><td class="nw">' + (p.starts_on || p.ends_on ? (p.starts_on || "") + " ~ " + (p.ends_on || "") : "기간 없음") + "</td><td>" + tag(st(p)) + '</td><td class="nw" data-l="수정">' + when(p.updated_at) + "</td></tr>"; }).join("") + "</tbody></table>" : '<p class="none">아직 쓴 글이 없습니다.</p>') + "</div></div>";
    var form = function (p) {
      p = p || { type: "notice", title: "", body: "", published: 1 };
      var d = dialog("drawer", p.id ? "글 수정" : "새 글 쓰기", '<form class="form"><label class="f"><span>종류</span><select class="inp" name="type"><option value="notice">공지</option><option value="deal"' + (p.type === "deal" ? " selected" : "") + '>행사</option></select></label><label class="f"><span>제목</span><input class="inp" name="title" required maxlength="100" value="' + esc(p.title) + '"></label><label class="f"><span>내용</span><textarea class="inp" name="body" required maxlength="3000" style="min-height:200px">' + esc(p.body) + '</textarea></label><label class="f"><span>시작일 (행사는 필수)</span><input class="inp" type="date" name="startsOn" value="' + esc(p.starts_on) + '"></label><label class="f"><span>종료일 (행사는 필수)</span><input class="inp" type="date" name="endsOn" value="' + esc(p.ends_on) + '"></label><label class="check"><input type="checkbox" name="pub"' + (p.published ? " checked" : "") + '>홈페이지에 게시</label><p class="small muted">가격을 적을 때는 승인된 가격인지 먼저 확인해 주세요. 게시 후 홈페이지에 나타나기까지 1분쯤 걸립니다.</p><p class="err" role="alert"></p><div class="row"><button class="btn btn--main" type="submit">저장</button>' + (p.id ? '<button class="btn btn--bad" type="button" data-del>삭제</button>' : "") + "</div></form>");
      onSubmit($("form", d), async function (b) { b.published = b.pub === "on"; delete b.pub; await api("posts" + (p.id ? "/" + p.id : ""), p.id ? "PUT" : "POST", b); d.close(); toast("저장했습니다."); route(); });
      var del = $("[data-del]", d); if (del) del.onclick = async function () { if (await confirmBox("글을 삭제할까요?", "삭제한 글은 되돌릴 수 없습니다.", "삭제")) guard(del, async function () { await api("posts/" + p.id, "DELETE", {}); d.close(); toast("삭제했습니다."); route(); }); };
    };
    var nb = $("[data-new]", v); if (nb) nb.onclick = function () { form(); };
    wireOpen(v, async function (id) { form(r.items.find(function (p) { return p.id === id; })); });
  };

  var STEPS = [["브랜드·매장 콘셉트 확정", "done", "완료"], ["출점 후보지 검토", "now", "진행 중"], ["공급사 입점·상품 소싱", "now", "제안 접수 중"], ["매장 시공·집기 반입", "next", "예정"], ["채용·시범 운영·오픈", "next", "예정"]];
  VIEW.site = async function (v, q, live) {
    var r = await api("settings"); if (!live()) return;
    var s = r.settings, t = s.topbar || { badge: "오픈 준비 중", text: "1호점 오픈일은 확정되는 대로 이 곳과 문자로 안내드립니다." }, pr = s.progress || STEPS.map(function (x) { return { state: x[1], label: x[2] }; });
    v.innerHTML = head("홈페이지 표시", "저장하면 1분쯤 뒤 홈페이지에 반영됩니다. 파일을 고치거나 다시 배포하지 않아도 됩니다.") +
      '<form class="panel form" data-f="top"><h2>맨 위 안내줄</h2><label class="f"><span>강조 표시</span><input class="inp" name="badge" maxlength="20" value="' + esc(t.badge) + '"></label><label class="f"><span>안내 문장</span><input class="inp" name="text" maxlength="80" value="' + esc(t.text) + '"></label><p class="err" role="alert"></p><div><button class="btn btn--main" type="submit">저장</button></div></form>' +
      '<form class="panel form" data-f="prog"><div><h2>오픈 준비 현황</h2><p class="muted">홈 화면의 다섯 단계입니다. 실제 진행과 같은지 확인하고 저장해 주세요.</p></div><ol class="steps">' + STEPS.map(function (x, i) { return "<li><span>" + (i + 1) + ". " + x[0] + '</span><select class="inp" name="s' + i + '" aria-label="' + x[0] + ' 상태">' + [["done", "완료"], ["now", "진행"], ["next", "예정"]].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === pr[i].state ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + '</select><input class="inp" name="l' + i + '" maxlength="20" aria-label="' + x[0] + ' 표시 문구" value="' + esc(pr[i].label) + '"></li>'; }).join("") + '</ol><p class="err" role="alert"></p><div><button class="btn btn--main" type="submit">저장</button></div></form>' +
      '<form class="panel form" data-f="sent"><div><h2>오픈 안내 발송일</h2><p class="muted">오픈 알림 신청자에게 안내를 모두 보낸 날을 적어 주세요. 개인정보처리방침에 따라 180일 뒤 신청자 정보가 자동으로 지워집니다. 마케팅 수신에 동의한 분은 제외됩니다.</p></div><label class="f"><span>발송을 마친 날</span><input class="inp" type="date" name="alert_sent_on" value="' + esc(s.alert_sent_on) + '"></label><p class="err" role="alert"></p><div><button class="btn btn--main" type="submit">저장</button></div></form>' +
      '<section class="panel"><h2>연결 상태</h2><dl class="info" style="margin-top:14px"><dt>데이터베이스</dt><dd>' + tag(["연결됨", "good"]) + "</dd><dt>예전 KV 저장소</dt><dd>" + (r.links.kv ? tag(["연결됨", "good"]) + ' <button class="btn" data-kv>예전 접수분 가져오기</button>' : tag(["연결 안 됨", ""])) + "</dd><dt>접수 알림 웹훅</dt><dd>" + (r.links.webhook ? tag(["연결됨", "good"]) : tag(["연결 안 됨", ""])) + "</dd></dl></section>";
    onSubmit($('[data-f="top"]', v), async function (b) { await api("settings", "PUT", { topbar: b }); toast("안내줄을 저장했습니다."); });
    onSubmit($('[data-f="prog"]', v), async function (b) { await api("settings", "PUT", { progress: STEPS.map(function (x, i) { return { state: b["s" + i], label: b["l" + i] }; }) }); toast("준비 현황을 저장했습니다."); });
    onSubmit($('[data-f="sent"]', v), async function (b) { await api("settings", "PUT", b); toast("발송일을 저장했습니다."); });
    var kv = $("[data-kv]", v); if (kv) kv.onclick = function () { guard(kv, async function () { var cur = "", sum = 0; do { var x = await api("import-kv", "POST", { cursor: cur }); sum += x.added; cur = x.cursor; kv.textContent = "가져오는 중 " + sum + "건"; } while (cur); kv.textContent = "예전 접수분 가져오기"; toast(sum ? sum + "건을 문의함으로 가져왔습니다." : "새로 가져올 접수분이 없습니다."); }); };
  };

  VIEW.admins = async function (v, q, live) {
    var r = await api("admins"); if (!live()) return;
    var roles = function (cur) { return Object.keys(ROLE).map(function (k) { return '<option value="' + k + '"' + (k === cur ? " selected" : "") + ">" + ROLE[k] + "</option>"; }).join(""); };
    v.innerHTML = head("관리자 계정", "조회 전용은 개인정보가 가려집니다. 운영 담당은 문의·회원·공지를 처리하고, 최고관리자는 설정과 계정까지 관리합니다.", '<button class="btn btn--main" data-new>관리자 추가</button>') +
      '<div class="panel list"><div class="scroll"><table><thead><tr><th>이름</th><th>권한</th><th>상태</th><th>마지막 로그인</th><th></th></tr></thead><tbody>' + r.items.map(function (a) { var self = a.id === ME.id; return '<tr data-id="' + a.id + '"><td><b>' + esc(a.name) + '</b><span class="small">' + esc(a.email) + "</span></td><td>" + (self ? ROLE[a.role] + " (본인)" : '<select class="inp" data-role aria-label="' + esc(a.name) + ' 권한">' + roles(a.role) + "</select>") + "</td><td>" + (!a.active ? tag(["사용 중지", "bad"]) : a.joined ? tag(["사용 중", "good"]) : tag(["비밀번호 설정 전", "warn"])) + '</td><td class="nw" data-l="로그인">' + when(a.last_login_at) + "</td><td>" + (self ? "" : '<div class="row row--end">' + (a.active ? '<button class="btn" data-link>비밀번호 링크</button>' : "") + '<button class="btn' + (a.active ? " btn--bad" : "") + '" data-act="' + (a.active ? 0 : 1) + '">' + (a.active ? "사용 중지" : "다시 사용") + "</button></div>") + "</td></tr>"; }).join("") + "</tbody></table></div></div>";
    var msg = "72시간 동안 한 번만 쓸 수 있습니다. 본인에게만 보내 주세요.";
    $("[data-new]", v).onclick = function () {
      var d = dialog("modal", "관리자 추가", '<form class="form"><label class="f"><span>이름</span><input class="inp" name="name" required maxlength="40"></label><label class="f"><span>이메일</span><input class="inp" type="email" name="email" required></label><label class="f"><span>권한</span><select class="inp" name="role">' + roles("manager") + '</select></label><p class="err" role="alert"></p><button class="btn btn--main" type="submit">추가하고 링크 만들기</button></form>');
      onSubmit($("form", d), async function (b) { var x = await api("admins", "POST", b); d.close(); await route(); linkBox("비밀번호 설정 링크", msg, x.link); });
    };
    $$("tr[data-id]", v).forEach(function (tr) {
      var id = tr.dataset.id, ro = $("[data-role]", tr), li = $("[data-link]", tr), ac = $("[data-act]", tr);
      if (ro) ro.onchange = function () { guard(ro, async function () { try { await api("admins/" + id, "PATCH", { role: ro.value }); toast("권한을 바꿨습니다."); } finally { route(); } }); };
      if (li) li.onclick = function () { guard(li, async function () { linkBox("비밀번호 설정 링크", msg, (await api("admins/" + id + "/reset", "POST", {})).link); }); };
      if (ac) ac.onclick = function () { guard(ac, async function () { await api("admins/" + id, "PATCH", { active: ac.dataset.act === "1" }); toast(ac.dataset.act === "1" ? "다시 사용할 수 있습니다." : "사용을 중지했습니다."); route(); }); };
    });
  };
  VIEW.audit = async function (v, q, live) {
    var r = await api("audit?" + q); if (!live()) return;
    v.innerHTML = head("활동 기록", "로그인, 개인정보 열람, 내려받기, 변경, 삭제가 모두 남습니다. 이 기록은 화면에서 고치거나 지울 수 없습니다.") + '<div class="panel list"><div class="scroll"><table><thead><tr><th>시각</th><th>관리자</th><th>한 일</th><th>대상</th><th>내용</th></tr></thead><tbody>' + r.items.map(function (a) { return '<tr><td class="nw">' + when(a.at) + '</td><td class="nw">' + esc(a.admin_name || "") + '</td><td class="nw"><b>' + esc(a.action) + '</b></td><td>' + esc(a.target) + "</td><td>" + esc(a.detail) + "</td></tr>"; }).join("") + "</tbody></table></div></div>" + pager(r);
    wirePager(v, "audit", q);
  };

  /* ---------- 시작 ---------- */
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-reload]")) location.reload(); });
  addEventListener("hashchange", function () { closeAll(); route(); });
  (async function () {
    try {
      var st = await api("state"), inv = (location.hash.match(/^#invite=([0-9a-f]{64})$/) || [])[1];
      if (!st.ready) return gateGuide(st);
      if (inv) return gateInvite(inv);
      if (!st.hasAdmin) return gateSetup(st);
      if (st.me) { ME = st.me; return start(); }
      gateLogin();
    } catch (e) { gate('<h1>연결하지 못했습니다</h1><p class="lead">' + esc(e.message) + '</p><button class="btn btn--main" data-reload>다시 시도</button>'); }
  })();
})();
