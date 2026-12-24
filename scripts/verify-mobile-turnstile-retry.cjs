const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync("apps/velshop/public/mobile-verify.js","utf8");
function run(search,origin="https://velshop.pages.dev"){
 const status={textContent:""},retry={hidden:true,addEventListener(_,fn){this.click=fn;}};
 const widgets=[],events={},timers=new Map();let next=0,reloaded=0;
 const loc={origin,search,reload(){reloaded++;}};
 const window={addEventListener(name,fn){events[name]=fn;},setTimeout(fn){timers.set(++next,fn);return next;},clearTimeout(id){timers.delete(id);},turnstile:{render(_,o){widgets.push(o);return widgets.length;},remove(){}}};
 const ctx={window,location:loc,document:{getElementById(id){return id==="status"?status:retry;}},URLSearchParams};
 vm.runInNewContext(source,ctx);return {window,widgets,events,status,retry,timers,get reloaded(){return reloaded;}};
}
for(const search of ["?action=mobile_password_login","?action=mobile_password_register"]){
 const f=run(search);f.events.load();assert.equal(f.widgets.length,1);assert.equal(f.window.__velnoxTurnstileToken,null);assert.equal(f.retry.hidden,true);
 assert.match(f.status.textContent,/Verify you are human/);for(const fn of f.timers.values())fn();assert.equal(f.retry.hidden,false);
 f.retry.click();assert.equal(f.widgets.length,2);f.widgets[0].callback("stale");assert.equal(f.window.__velnoxTurnstileToken,null);
 f.widgets[1].callback("fixture-token");assert.equal(f.window.__velnoxTurnstileToken,"fixture-token");f.widgets[1]["expired-callback"]();assert.equal(f.window.__velnoxTurnstileToken,null);
 f.retry.click();assert.equal(f.widgets.length,3);f.widgets[1].callback("stale");assert.equal(f.window.__velnoxTurnstileToken,null);
}
for(const search of ["?action=wrong","?action=mobile_password_login&action=mobile_password_register","?action=mobile_password_login&extra=1"]){const f=run(search);assert.equal(f.events.load,undefined);assert.equal(f.window.__velnoxTurnstileToken,null);}
console.log("PASS mobile challenge script: recovery, one action and generation, stale response ignored");
