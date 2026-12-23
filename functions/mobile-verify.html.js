// Serve the exact legacy QA challenge URL without Pages pretty-URL redirects.
// Passwords are never collected by this document.
const html = "<!doctype html>\n<html lang=\"th\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<meta name=\"referrer\" content=\"no-referrer\">\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline';\">\n<title>Velnox — ยืนยันความปลอดภัย</title>\n<style>body{font:16px system-ui,sans-serif;margin:12px;color:#0f172a;background:#fff;text-align:center}#widget{display:flex;justify-content:center;min-height:145px}#status{font-size:13px;color:#475569}button{background:#0f172a;color:white;border:0;padding:8px 15px;border-radius:7px}</style>\n<script src=\"/mobile-verify.js\" defer></script>\n<script src=\"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit\" defer></script>\n</head>\n<body><p>ยืนยันความปลอดภัย</p><div id=\"widget\"></div><p id=\"status\" role=\"status\">กำลังโหลดการตรวจสอบ</p><button type=\"button\" id=\"retry\" hidden>ลองใหม่</button></body>\n</html>\n";
export function onRequestGet({request}) {
 const url=new URL(request.url);
 if(url.origin!=="https://velshop.pages.dev"||url.pathname!=="/mobile-verify.html"||
   url.searchParams.getAll("action").length!==1||[...url.searchParams.keys()].length!==1||
   !["mobile_password_login","mobile_password_register"].includes(url.searchParams.get("action")))
   return new Response("Not found",{status:404});
 return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}});
}
