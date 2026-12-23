/* 회원가입·로그인·비밀번호 재설정·내 정보 */
(function () {
  "use strict";
  var page = document.body.dataset.account, esc = OM.esc;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.from((c || document).querySelectorAll(s)); };
  var api = function (p, m, b) { return OM.api("auth/" + p, m, b); };

  function clear(f) { $$(".is-err", f).forEach(function (x) { x.classList.remove("is-err"); }); $$("[aria-invalid]", f).forEach(function (x) { x.removeAttribute("aria-invalid"); }); msg(f, ""); }
  function msg(f, t, ok) { var m = $("[data-msg]", f); if (!m) return; m.textContent = t; m.className = "form__msg form__msg--" + (ok ? "ok" : "ng") + (t ? " is-on" : ""); }
  function mark(f, name, text) {
    var e = $('[data-err="' + name + '"]', f); if (!e) return msg(f, text);
    e.textContent = text; (e.closest(".field") || e.closest(".consent")).classList.add("is-err");
    var c = f.elements[name] || (name === "agree" && f.elements.agreeAge);
    if (c && c.focus) { c.setAttribute("aria-invalid", "true"); c.focus(); }
  }
  var stop = function (name, text) { throw Object.assign(new Error(text), { data: { field: name } }); };
  function submit(f, fn) {
    f.addEventListener("submit", async function (ev) {
      ev.preventDefault(); clear(f);
      var b = $('[type="submit"]', f), t = b.textContent; b.disabled = true; b.textContent = "처리 중";
      try { await fn(f.elements, f); }
      catch (e) { if (e.data && e.data.ready === false) notReady(); else if (e.data && e.data.field) mark(f, e.data.field, e.message); else msg(f, e.message); }
      finally { b.disabled = false; b.textContent = t; }
    });
  }
  function notReady() { $("[data-notready]").hidden = false; $$("[data-ready]").forEach(function (x) { x.hidden = true; }); }
  function pair(e) { var p = OM.pwProblem(e.password.value, 8); if (p) stop("password", p); if (e.password.value !== e.password2.value) stop("password2", "비밀번호가 서로 다릅니다."); }
  function email(e) { var v = e.email.value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) stop("email", "이메일 형식을 확인해 주세요."); return v; }
  function profile(f) {
    var e = f.elements, type = e.type.value;
    return { type: type, name: e.name.value, phone: e.phone.value, company: type === "business" ? e.company.value : "", bizNo: type === "business" ? e.bizNo.value : "", region: e.region.value, categories: $$('[name="categories"]:checked', f).map(function (x) { return x.value; }) };
  }
  function bizToggle(f) { var run = function () { $("[data-biz]", f).hidden = f.elements.type.value !== "business"; }; $$('[name="type"]', f).forEach(function (r) { r.onchange = run; }); run(); }
  var next = function () { location.href = "/my"; };

  if (page === "signup") {
    var sf = $("form[data-ready]"); bizToggle(sf);
    submit(sf, async function (e, f) {
      var mail = email(e); pair(e);
      var b = profile(f);
      if (!b.name.trim()) stop("name", "이름을 입력해 주세요.");
      if (!/^0\d{8,10}$/.test(b.phone.replace(/\D/g, ""))) stop("phone", "휴대폰 번호를 확인해 주세요.");
      if (!e.agreeAge.checked || !e.agreeTerms.checked || !e.agreePrivacy.checked) stop("agree", "필수 항목에 모두 동의해 주세요.");
      Object.assign(b, { email: mail, pk: await OM.pk("member", mail, e.password.value), website: e.website.value, agreeAge: true, agreeTerms: true, agreePrivacy: true, agreeMarketing: e.agreeMarketing.checked });
      await api("signup", "POST", b); next();
    });
  }
  if (page === "login") submit($("form[data-ready]"), async function (e) {
    var mail = email(e); if (!e.password.value) stop("password", "비밀번호를 입력해 주세요.");
    await api("login", "POST", { email: mail, pk: await OM.pk("member", mail, e.password.value) }); next();
  });
  if (page === "reset") (async function () {
    var f = $("form[data-ready]"), t = (location.hash.match(/^#t=([0-9a-f]{64})$/) || [])[1];
    try { f.elements.email.value = (await api("reset-info", "POST", { token: t || "" })).email; }
    catch (e) { if (e.data && e.data.ready === false) return notReady(); $('[type="submit"]', f).disabled = true; return msg(f, e.message); }
    history.replaceState(null, "", "/reset");
    submit(f, async function (e) {
      pair(e); await api("reset", "POST", { token: t, newPk: await OM.pk("member", e.email.value, e.password.value) });
      f.innerHTML = '<p class="form__msg form__msg--ok is-on" role="status">비밀번호를 바꿨습니다.</p><div><a class="btn btn--primary" href="/login">로그인하기</a></div>';
    });
  })();
  if (page === "my") (async function () {
    var r;
    try { r = await api("me"); } catch (e) { if (e.data && e.data.ready === false) { $("[data-hello]").textContent = ""; return notReady(); } $("[data-hello]").textContent = e.message; return; }
    if (!r.member) { location.replace("/login"); return; }
    var TYPE = { notify: "오픈 알림", business: "대량 구매 문의", supply: "입점·납품 제안", general: "일반 문의" }, ST = { "new": "접수됨", progress: "확인 중", replied: "회신 완료", closed: "종료" };
    var box = $("[data-my]"), pf = $('[data-f="profile"]'), cf = $('[data-f="password"]'), wf = $('[data-f="withdraw"]'), m;
    function show(x) {
      m = x; var e = pf.elements;
      $("[data-hello]").textContent = m.name + "님, 회원번호 " + m.no + " (" + m.email + ")" + (m.type === "business" ? ", 사업자 " + ({ pending: "확인 대기", verified: "확인 완료", rejected: "확인 반려" }[m.bizStatus]) : "");
      e.type.value = m.type; e.name.value = m.name; e.phone.value = m.phone; e.company.value = m.company; e.bizNo.value = m.bizNo; e.region.value = m.region; e.marketing.checked = m.marketing;
      $$('[name="categories"]', pf).forEach(function (c) { c.checked = m.categories.indexOf(c.value) > -1; });
      $("[data-mk]").textContent = m.marketingAt ? "(" + new Date(m.marketingAt).toLocaleDateString("ko-KR") + (m.marketing ? " 동의" : " 철회") + ")" : "";
      cf.elements.email.value = m.email; bizToggle(pf);
    }
    show(r.member);
    $("[data-inq]").innerHTML = r.inquiries.length ? r.inquiries.map(function (q) { return "<li><b>" + TYPE[q.type] + '</b><span class="badge">' + ST[q.status] + '</span><span class="small">' + new Date(q.createdAt).toLocaleDateString("ko-KR") + "</span>" + (q.summary ? "<p>" + esc(q.summary) + "</p>" : "") + "</li>"; }).join("") : '<li class="small">아직 남기신 문의가 없습니다.</li>';
    box.hidden = false;
    submit(pf, async function (e, f) { show((await api("me", "PATCH", Object.assign(profile(f), { marketing: e.marketing.checked }))).member); msg(f, "저장했습니다.", true); });
    submit(cf, async function (e, f) { pair(e); await api("password", "POST", { pk: await OM.pk("member", m.email, e.current.value), newPk: await OM.pk("member", m.email, e.password.value) }); f.reset(); cf.elements.email.value = m.email; msg(f, "비밀번호를 바꿨습니다.", true); });
    submit(wf, async function (e) { await api("withdraw", "POST", { pk: await OM.pk("member", m.email, e.current.value) }); location.href = "/"; });
    $("[data-logout]").onclick = async function () { try { await api("logout", "POST", {}); } catch (e) { /* 이미 로그아웃됨 */ } location.href = "/"; };
  })();
})();
