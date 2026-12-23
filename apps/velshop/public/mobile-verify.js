(() => {
  "use strict";
  window.__velnoxTurnstileToken = null;
  const action = new URLSearchParams(location.search).get("action");
  const status = document.getElementById("status");
  const retry = document.getElementById("retry");
  if (location.origin !== "https://velshop.pages.dev" || !["mobile_password_login","mobile_password_register"].includes(action)) {
    status.textContent = "ไม่สามารถเปิดการตรวจสอบได้";
    return;
  }
  let widget;
  function failed(message) {
    window.__velnoxTurnstileToken = null;
    status.textContent = message;
    retry.hidden = false;
  }
  function render() {
    if (!window.turnstile) { failed("โหลดการตรวจสอบไม่สำเร็จ"); return; }
    try {
      widget = window.turnstile.render("#widget", {
        sitekey: "0x4AAAAAAGNbdQsm_1lsMK06",
        action, size:"compact",
        callback: token => {
          window.__velnoxTurnstileToken = typeof token==="string" && token.length>0 && token.length<=2048 ? token : null;
          status.textContent = window.__velnoxTurnstileToken ? "ยืนยันแล้ว" : "กรุณาลองใหม่";
          retry.hidden = !!window.__velnoxTurnstileToken;
        },
        "expired-callback": () => failed("การยืนยันหมดอายุ กรุณาลองใหม่"),
        "error-callback": () => failed("ยืนยันไม่สำเร็จ กรุณาลองใหม่"),
        "timeout-callback": () => failed("หมดเวลา กรุณาลองใหม่")
      });
    } catch { failed("ไม่สามารถเปิดการตรวจสอบได้"); }
  }
  retry.addEventListener("click",()=>{window.__velnoxTurnstileToken=null;retry.hidden=true;status.textContent="กำลังตรวจสอบ";if(widget!==undefined&&window.turnstile)window.turnstile.reset(widget);else location.reload();});
  window.addEventListener("load",render,{once:true});
})();
