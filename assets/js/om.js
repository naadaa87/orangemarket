/* 회원·관리자 화면이 함께 쓰는 도구: 비밀번호 변환과 API 호출 */
(function () {
  "use strict";
  var enc = new TextEncoder();
  window.OM = {
    /* 비밀번호 원문은 이 브라우저 밖으로 나가지 않습니다. 늘린 값만 서버로 보냅니다. */
    pk: async function (kind, email, password) {
      var key = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
      var bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", iterations: 300000, salt: enc.encode("orange1000:" + kind + ":" + email.trim().toLowerCase()) }, key, 256);
      return Array.from(new Uint8Array(bits)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    },
    pwProblem: function (pw, min) {
      if (pw.length < min) return "비밀번호는 " + min + "자 이상으로 정해 주세요.";
      if (/^(.)\1+$/.test(pw) || /^(0123456789|1234567890|12345678|123456789|password|qwertyuiop?)$/i.test(pw)) return "너무 쉬운 비밀번호입니다. 다른 비밀번호로 정해 주세요.";
      return "";
    },
    api: async function (path, method, body) {
      var res;
      try {
        res = await fetch("/api/" + path, {
          method: method || "GET", credentials: "same-origin",
          headers: body === undefined ? {} : { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body)
        });
      } catch (e) { throw Object.assign(new Error("인터넷 연결을 확인해 주세요."), { status: 0 }); }
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || data.ok === false) throw Object.assign(new Error(data.error || "처리하지 못했습니다. 잠시 후 다시 시도해 주세요."), { status: res.status, data: data });
      return data;
    },
    esc: function (v) {
      return String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; });
    }
  };
})();
