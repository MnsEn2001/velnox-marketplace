(() => {
  "use strict";
  window.__velnoxTurnstileToken = null;
  const query = new URLSearchParams(location.search), action = query.get("action");
  const status = document.getElementById("status"), retry = document.getElementById("retry");
  if (location.origin !== "https://velshop.pages.dev" || query.getAll("action").length !== 1 || [...query.keys()].length !== 1 ||
      !["mobile_password_login","mobile_password_register"].includes(action)) {
    status.textContent = "ไม่สามารถเปิดการตรวจสอบได้";
    return;
  }
  let widget, generation=0, timer;
  function pending(message) {
    window.clearTimeout(timer);
    status.textContent = message;
    retry.hidden = true;
    timer = window.setTimeout(() => {retry.hidden=false;status.textContent="หากยังไม่ผ่านการยืนยัน ให้กดลองใหม่";}, 15000);
  }
  function failed(message) {
    window.clearTimeout(timer);
    window.__velnoxTurnstileToken = null;
    status.textContent = message;
    retry.hidden = false;
  }
  function render() {
    if (widget !== undefined) return;
    if (!window.turnstile) { failed("โหลดการตรวจสอบไม่สำเร็จ"); return; }
    const attempt=++generation;
    pending("แตะช่อง Verify you are human เพื่อดำเนินการต่อ");
    try {
      widget = window.turnstile.render("#widget", {
        sitekey: "0x4AAAAAAGNbdQsm_1lsMK06",
        action, size:"compact",
        callback: token => {
          if(attempt!==generation)return;
          window.clearTimeout(timer);
          window.__velnoxTurnstileToken = typeof token==="string" && token.length>0 && token.length<=2048 ? token : null;
          status.textContent = window.__velnoxTurnstileToken ? "ยืนยันแล้ว" : "กรุณาลองใหม่";
          retry.hidden = !!window.__velnoxTurnstileToken;
        },
        "expired-callback": () => {if(attempt===generation)failed("การยืนยันหมดอายุ กรุณาลองใหม่");},
        "error-callback": () => {if(attempt===generation)failed("ยืนยันไม่สำเร็จ กรุณาลองใหม่");},
        "timeout-callback": () => {if(attempt===generation)failed("หมดเวลา กรุณาลองใหม่");},
        "unsupported-callback": () => {if(attempt===generation)failed("ระบบยืนยันไม่พร้อม กรุณาลองใหม่");}
      });
    } catch { failed("ไม่สามารถเปิดการตรวจสอบได้"); }
  }
  retry.addEventListener("click",()=>{
    ++generation;
    window.__velnoxTurnstileToken=null;
    if(widget!==undefined&&window.turnstile){try{window.turnstile.remove(widget);}catch{location.reload();return;}widget=undefined;render();}
    else if(window.turnstile)render();else location.reload();
  });
  pending("กำลังโหลดการตรวจสอบ");
  window.addEventListener("load",render,{once:true});
})();
