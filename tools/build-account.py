#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
회원 화면(signup / login / my / reset) 생성 스크립트

머리말·꼬리말은 membership.html 에서 그대로 가져옵니다. 메뉴를 바꾼 뒤 이 스크립트를 다시 실행하면
회원 화면에도 같은 메뉴가 들어갑니다. 배포에는 필요하지 않습니다.

    python3 tools/build-account.py
"""
import os, re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
src = open(os.path.join(ROOT, "membership.html"), encoding="utf-8").read()
top = src[src.index('<a class="skip"'):src.index('<main id="main">')].replace(' aria-current="page"', "")
end = src[src.index("</main>") + 7:src.index('<script src="/assets/js/site.js')]
SITE_JS = re.search(r'<script src="/assets/js/site\.js[^>]*></script>', src).group(0)
SITE_CSS = re.search(r'<link rel="stylesheet" href="/assets/css/site\.css[^>]*>', src).group(0)

CATS = ["신선식품", "대용량·벌크", "생활용품", "가전·리빙", "오렌지 PB"]


def field(fid, label, name, typ="text", req=True, auto="", ph="", hint="", extra=""):
    return f'''<div class="field"><label for="{fid}">{label}{' <span class="req" aria-hidden="true">*</span>' if req else ''}</label>
<input class="inp" id="{fid}" name="{name}" type="{typ}"{' required' if req else ''}{f' autocomplete="{auto}"' if auto else ''}{f' placeholder="{ph}"' if ph else ''}{extra}>
{f'<p class="hint">{hint}</p>' if hint else ''}<p class="err" data-err="{name}"></p></div>'''


def profile(px):
    chips = "".join(f'<label class="chip"><input type="checkbox" name="categories" value="{c}"><span>{c}</span></label>' for c in CATS)
    return f'''<fieldset class="fieldset"><legend>회원 구분</legend><div class="chips">
<label class="chip"><input type="radio" name="type" value="personal" checked><span>개인</span></label>
<label class="chip"><input type="radio" name="type" value="business"><span>사업자</span></label></div></fieldset>
<div class="grid g-2" style="gap:18px">
{field(px+"-name", "이름", "name", auto="name")}
{field(px+"-phone", "휴대폰 번호", "phone", "tel", auto="tel", ph="010-0000-0000", extra=' inputmode="tel"')}
</div>
<div class="grid g-2" style="gap:18px" data-biz hidden>
{field(px+"-company", "상호", "company", auto="organization")}
{field(px+"-biz", "사업자등록번호", "bizNo", ph="000-00-00000", hint="담당자가 확인한 뒤 사업자 회원으로 전환됩니다.", extra=' inputmode="numeric"')}
</div>
{field(px+"-region", "관심 지역", "region", req=False, ph="예) 경기 남부, 서울 마포구", hint="가까운 지점 소식을 먼저 보내드리는 데 씁니다.")}
<fieldset class="fieldset"><legend>관심 카테고리</legend><div class="chips">{chips}</div></fieldset>'''


def page(name, title, desc, h1, lead, body, narrow=True):
    html = f'''<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} | 오렌지 창고마켓</title>
<meta name="description" content="{desc}">
<meta name="robots" content="noindex">
<meta name="referrer" content="same-origin">
<meta name="theme-color" content="#FF6A00">
<link rel="icon" href="/assets/icons/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&display=swap">
{SITE_CSS}
<link rel="stylesheet" href="/assets/css/account.css?v=1">
</head>
<body data-account="{name}">
{top}<main id="main">
<section class="phd"><div class="wrap {'wrap-xs' if narrow else 'wrap-sm'}">
<h1 class="h1">{h1}</h1>
<p class="lead">{lead}</p>
</div></section>
<section class="sec sec--tight"><div class="wrap {'wrap-xs' if narrow else 'wrap-sm'}">
<div class="note" data-notready hidden><strong>회원 기능을 준비하고 있습니다.</strong> 오픈 소식은 <a href="/notify">오픈 알림</a>에서 먼저 신청하실 수 있습니다.</div>
{body}
</div></section>
</main>{end}{SITE_JS}
<script src="/assets/js/om.js?v=1" defer></script>
<script src="/assets/js/account.js?v=1" defer></script>
</body>
</html>
'''
    open(os.path.join(ROOT, name + ".html"), "w", encoding="utf-8").write(html)
    print("written:", name + ".html")


PW_HINT = "8자 이상, 다른 곳에서 쓰지 않는 비밀번호로 정해 주세요."
MSG = '<p class="form__msg form__msg--ng" role="alert" data-msg></p>'

page("signup", "회원가입", "오렌지 창고마켓 홈페이지 무료 회원가입.", "회원가입",
     "가입비가 없는 홈페이지 회원입니다. 남기신 문의의 처리 상태를 확인하고, 관심 있는 지점과 상품 소식을 받아보실 수 있습니다.",
     f'''<form class="form" data-ready novalidate>
{field("s-email", "이메일", "email", "email", auto="username", ph="name@example.com", hint="로그인할 때 쓰는 주소입니다. 가입한 뒤에는 바꿀 수 없습니다.")}
<div class="grid g-2" style="gap:18px">
{field("s-pw", "비밀번호", "password", "password", auto="new-password", hint=PW_HINT)}
{field("s-pw2", "비밀번호 확인", "password2", "password", auto="new-password")}
</div>
{profile("s")}
<div class="hp" aria-hidden="true"><label>웹사이트 <input name="website" tabindex="-1" autocomplete="off"></label></div>
<div class="consent"><p class="consent__hd">약관 동의</p>
<label class="check"><input type="checkbox" name="agreeAge"><span><b>[필수]</b> 만 14세 이상입니다.</span></label>
<label class="check"><input type="checkbox" name="agreeTerms"><span><b>[필수]</b> <a href="/terms" target="_blank" rel="noopener">이용약관</a>에 동의합니다.</span></label>
<label class="check"><input type="checkbox" name="agreePrivacy"><span><b>[필수]</b> 회원 관리와 문의 처리를 위해 이메일, 비밀번호, 이름, 휴대폰 번호(사업자는 상호와 사업자등록번호 포함)를 수집하며 탈퇴할 때까지 보관합니다. 동의하지 않으면 가입할 수 없습니다. <a href="/privacy" target="_blank" rel="noopener">개인정보처리방침</a></span></label>
<label class="check"><input type="checkbox" name="agreeMarketing"><span><b>[선택]</b> 오픈 소식과 특가 안내를 문자와 이메일로 받겠습니다. 동의하지 않아도 가입할 수 있고, 내 정보에서 언제든 끌 수 있습니다.</span></label>
<p class="err" data-err="agree"></p></div>
{MSG}
<button class="btn btn--primary btn--lg" type="submit">가입하기</button>
<p class="small">이미 회원이신가요? <a class="lnk" href="/login">로그인</a></p>
<p class="small">매장·공유창고·온라인을 함께 쓰는 유료 회원제는 <a class="lnk" href="https://orangemembership.com/" target="_blank" rel="noopener">오렌지 멤버십</a>에서 따로 안내합니다.</p>
</form>''')

page("login", "로그인", "오렌지 창고마켓 홈페이지 회원 로그인.", "로그인", "가입하신 이메일로 로그인해 주세요.",
     f'''<form class="form" data-ready novalidate>
{field("l-email", "이메일", "email", "email", auto="username")}
{field("l-pw", "비밀번호", "password", "password", auto="current-password")}
{MSG}
<button class="btn btn--primary btn--lg" type="submit">로그인</button>
<p class="small">아직 회원이 아니신가요? <a class="lnk" href="/signup">회원가입</a></p>
<p class="small">비밀번호를 잊으셨다면 <a class="lnk" href="/notify#contact">문의 양식</a>에 가입 이메일을 남겨 주세요. 확인 후 그 이메일로 재설정 링크를 보내드립니다.</p>
</form>''')

page("reset", "비밀번호 재설정", "비밀번호 재설정.", "비밀번호 재설정", "새로 쓸 비밀번호를 정해 주세요.",
     f'''<form class="form" data-ready novalidate>
{field("r-email", "이메일", "email", "email", req=False, auto="username", extra=" readonly")}
{field("r-pw", "새 비밀번호", "password", "password", auto="new-password", hint=PW_HINT)}
{field("r-pw2", "새 비밀번호 확인", "password2", "password", auto="new-password")}
{MSG}
<button class="btn btn--primary btn--lg" type="submit">비밀번호 저장</button>
</form>''')

page("my", "내 정보", "회원 정보와 문의 내역.", "내 정보", '<span data-hello>회원 정보를 불러오고 있습니다.</span>',
     f'''<div data-ready data-my hidden>
<section class="acct"><h2 class="h3">내 문의</h2><p class="small">로그인한 상태로 남기신 문의가 표시됩니다.</p><ul class="acct__list" data-inq></ul></section>
<section class="acct"><h2 class="h3">회원 정보</h2><form class="form" data-f="profile" novalidate>
{profile("m")}
<label class="check"><input type="checkbox" name="marketing"><span>오픈 소식과 특가 안내를 문자와 이메일로 받겠습니다. <span class="small" data-mk></span></span></label>
{MSG}
<div><button class="btn btn--primary" type="submit">저장</button></div></form></section>
<section class="acct"><h2 class="h3">비밀번호 변경</h2><form class="form" data-f="password" novalidate>
<input type="email" name="email" autocomplete="username" hidden>
{field("m-cur", "현재 비밀번호", "current", "password", auto="current-password")}
<div class="grid g-2" style="gap:18px">
{field("m-pw", "새 비밀번호", "password", "password", auto="new-password", hint=PW_HINT)}
{field("m-pw2", "새 비밀번호 확인", "password2", "password", auto="new-password")}
</div>
{MSG}
<div><button class="btn btn--ghost" type="submit">비밀번호 변경</button></div></form></section>
<section class="acct"><h2 class="h3">로그아웃·탈퇴</h2><div><button class="btn btn--ghost" type="button" data-logout>로그아웃</button></div>
<details><summary>회원 탈퇴</summary><form class="form" data-f="withdraw" novalidate>
<p class="small">탈퇴하면 회원 정보가 바로 지워지고 되돌릴 수 없습니다. 이미 남기신 문의는 답변을 위해 개인정보처리방침의 보관 기간 동안 남습니다.</p>
{field("m-wd", "비밀번호 확인", "current", "password", auto="current-password")}
{MSG}
<div><button class="btn btn--ghost" type="submit">탈퇴하기</button></div></form></details></section>
</div>''', narrow=False)
