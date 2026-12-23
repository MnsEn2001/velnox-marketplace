// Serve the exact legacy QA challenge URL without Pages pretty-URL redirects.
// Passwords are never collected by this document.
const html = "<!doctype html>\n<html lang=\"th\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<meta name=\"referrer\" content=\"no-referrer\">\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline';\">\n<title>Velnox — ยืนยันความปลอดภัย</title>\n<style>html,body{margin:0;padding:0;background:#fff;color:#0f172a;font:14px system-ui,sans-serif;text-align:center}main{display:grid;justify-items:center;gap:4px;padding:2px 0 4px;box-sizing:border-box}#widget{display:flex;justify-content:center;min-height:140px;max-width:100%}#status{font-size:12px;line-height:1.4;color:#475569;margin:0 8px}button{background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1;padding:6px 14px;border-radius:8px;font:inherit}button:focus-visible{outline:2px solid #2563eb;outline-offset:2px}</style>\n<script src=\"/mobile-verify.js\" defer></script>\n<script src=\"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit\" defer></script>\n</head>\n<body><main aria-label=\"ยืนยันความปลอดภัย\"><div id=\"widget\"></div><p id=\"status\" role=\"status\" aria-live=\"polite\">กำลังโหลดการตรวจสอบ</p><button type=\"button\" id=\"retry\" hidden>ลองใหม่</button></main></body>\n</html>\n";
export function onRequestGet({request}) {
 const url=new URL(request.url);
 if(url.origin!=="https://velshop.pages.dev"||url.pathname!=="/mobile-verify.html"||
   url.searchParams.getAll("action").length!==1||[...url.searchParams.keys()].length!==1||
   !["mobile_password_login","mobile_password_register"].includes(url.searchParams.get("action")))
   return new Response("Not found",{status:404});
 return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}});
}
