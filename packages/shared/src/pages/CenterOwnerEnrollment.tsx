import { useEffect, useRef, useState, type FormEvent } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@velnox/shared/components/ui/card";
import { Input } from "@velnox/shared/components/ui/input";
import { Button } from "@velnox/shared/components/ui/button";
import { Logo } from "@velnox/shared/components/Logo";

const TOKEN=/^[a-f0-9]{64}$/;
function base32(bytes:Uint8Array){
 const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,acc=0,output="";
 for(const byte of bytes){acc=(acc<<8)|byte;bits+=8;while(bits>=5){bits-=5;output+=alphabet[(acc>>bits)&31];}}
 if(bits)output+=alphabet[(acc<<(5-bits))&31];return output;
}
// Local preflight only. The server must still independently verify the TOTP,
 // invitation and rate limits, and make the enrollment atomic.
async function matchesCurrentCode(seed:Uint8Array,code:string){
 const key=await crypto.subtle.importKey("raw",new Uint8Array(seed),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
 const counter=Math.floor(Date.now()/30000);
 for(const step of [counter,counter-1,counter+1]){
  const input=new ArrayBuffer(8);new DataView(input).setBigUint64(0,BigInt(step),false);
  const mac=new Uint8Array(await crypto.subtle.sign("HMAC",key,input));
  const offset=mac[mac.length-1]!&15;
  const value=new DataView(mac.buffer).getUint32(offset,false)&0x7fffffff;
  if(String(value%1000000).padStart(6,"0")===code)return true;
 }
 return false;
}
export default function CenterOwnerEnrollment({token}:{token:string}){
 const [info,setInfo]=useState<{email:string;name:string}|null>(null);
 const [seed,setSeed]=useState<Uint8Array|null>(null);
 const [password,setPassword]=useState(""),[confirm,setConfirm]=useState(""),[totp,setTotp]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[done,setDone]=useState(false),[copied,setCopied]=useState(false);
 const inFlight=useRef(false);
 useEffect(()=>{
  const controller=new AbortController();
  if(!TOKEN.test(token)){setError("คำเชิญไม่ถูกต้องหรือหมดอายุ");return;}
  fetch("/api/center-qa/owner-invite/info",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},credentials:"same-origin",cache:"no-store",redirect:"error",body:JSON.stringify({inviteToken:token}),signal:controller.signal})
   .then(async r=>{const d=await r.json(); if(!r.ok||d.success!==true||typeof d.data?.email!=="string"||typeof d.data?.name!=="string")throw Error();if(!controller.signal.aborted){setInfo(d.data);setSeed(crypto.getRandomValues(new Uint8Array(32)));}})
   .catch(()=>{if(!controller.signal.aborted)setError("คำเชิญไม่ถูกต้อง หมดอายุ หรือระบบยังไม่พร้อม");});
  return()=>controller.abort();
 },[token]);
 async function enroll(e:FormEvent){
  e.preventDefault();
  if(inFlight.current||!info||!seed||password.length<8||password.length>128||password!==confirm||!/^\d{6}$/.test(totp))return;
  inFlight.current=true;setBusy(true);setError("");
  try{
   if(!await matchesCurrentCode(seed,totp)){
    setError("รหัส 6 หลักไม่ตรงกับคีย์บนหน้านี้ ตรวจสอบ SHA-1, เวลาอัตโนมัติ และลองรหัสใหม่จากแอป Authenticator");
    return;
   }
   const seedHex=Array.from(seed,x=>x.toString(16).padStart(2,"0")).join("");
   const r=await fetch("/api/center-qa/owner-invite/finish",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},credentials:"same-origin",cache:"no-store",redirect:"error",body:JSON.stringify({inviteToken:token,password,seedHex,totp,algorithm:"SHA-1"}),signal:AbortSignal.timeout(15000)});
   const d=await r.json();if(!r.ok||d.success!==true||d.data?.enrolled!==true)throw Error();
   seed.fill(0);setSeed(null);setPassword("");setConfirm("");setDone(true);
  }catch{setError("ระบบยังไม่สามารถยืนยันบัญชีได้ กรุณาตรวจสอบเวลาบนอุปกรณ์ รอรหัสใหม่ และลองอีกครั้งโดยไม่รีเฟรชหน้านี้");}
  finally{setTotp("");setBusy(false);inFlight.current=false;}
 }
 return <main className="min-h-screen flex items-center justify-center bg-background px-4 py-8">
  <Card className="w-full max-w-md"><CardHeader><div className="flex justify-center"><Logo/></div><CardTitle>ตั้งค่าบัญชีเจ้าของบริษัท</CardTitle></CardHeader>
   <CardContent className="grid gap-4">
    {done?<><p role="status">สร้างบัญชีเจ้าของบริษัทเรียบร้อยแล้ว รอรหัสยืนยันใหม่จากแอป Authenticator ก่อนเข้าสู่ระบบ</p><Button asChild><a href="/auth">เข้าสู่ VelCenter</a></Button></>:info&&seed?
     <form className="grid gap-3" onSubmit={enroll}>
      <p className="text-sm break-all">{info.name} · {info.email}</p>
      <p className="text-sm">ตั้งรหัสผ่าน 8–128 ตัวอักษร แนะนำรหัสผ่านที่ยาวและไม่ใช้ซ้ำ จากนั้นเพิ่มบัญชีใหม่ด้วย Google Authenticator หรือแอป Authenticator ทั่วไป</p>
      <div className="rounded-lg border p-3 text-sm"><p className="font-medium">คีย์สำหรับ Authenticator (เก็บไว้ในอุปกรณ์ของคุณเท่านั้น)</p><code className="block break-all select-all">{base32(seed)}</code>
      <div className="mt-3 flex flex-wrap gap-2">
       <Button type="button" variant="outline" className="min-h-11" onClick={async()=>{try{if(!navigator.clipboard)throw Error();await navigator.clipboard.writeText(base32(seed));setCopied(true);}catch{setError("คัดลอกอัตโนมัติไม่ได้ กรุณาเลือกคัดลอกคีย์ด้านบน");}}}>{copied?"คัดลอกแล้ว":"คัดลอกคีย์"}</Button>
       <Button asChild variant="outline" className="min-h-11"><a href={"otpauth://totp/"+encodeURIComponent("Velnox:"+info.email)+"?secret="+base32(seed)+"&issuer=Velnox&algorithm=SHA1&digits=6&period=30"}>เปิดแอป Authenticator</a></Button>
      </div><ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
       <li>เพิ่มบัญชีใหม่ในแอป Authenticator แบบกรอกคีย์เอง แล้วใส่คีย์จากด้านบนให้ครบ</li>
       <li>เลือก TOTP (ตามเวลา), SHA-1 (ค่ามาตรฐาน), 6 หลัก, 30 วินาที หากแอปไม่มีตัวเลือก SHA-1 ให้ใช้ค่าเริ่มต้น</li>
       <li>เปิดการตั้งวันที่และเวลาอัตโนมัติ แล้วกรอกรหัส 6 หลักที่เพิ่งแสดงในแอป</li>
      </ol><p className="mt-2 text-xs font-medium">อย่ารีเฟรชหรือเปิดหน้านี้ใหม่ระหว่างตั้งค่า เพราะจะสร้างคีย์ใหม่ หากเปิดใหม่แล้วให้เพิ่มบัญชีด้วยคีย์ปัจจุบันอีกครั้ง</p></div>
      <label className="grid gap-1 text-sm">รหัสผ่านใหม่<Input required minLength={8} maxLength={128} type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/></label>
      <label className="grid gap-1 text-sm">ยืนยันรหัสผ่าน<Input required minLength={8} maxLength={128} type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} disabled={busy}/></label>
      <label className="grid gap-1 text-sm">รหัส Authenticator 6 หลัก<Input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={totp} onChange={e=>setTotp(e.target.value)} disabled={busy}/></label>
      <Button disabled={busy||password.length<8||password.length>128||password!==confirm||!/^\d{6}$/.test(totp)} type="submit">{busy?"กำลังตั้งค่า…":"สร้างบัญชีเจ้าของบริษัท"}</Button>
     </form>:!error?<p role="status">กำลังตรวจคำเชิญ…</p>:null}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {!done&&<a className="text-sm underline" href="/auth">กลับหน้าเข้าสู่ระบบ</a>}
   </CardContent>
  </Card>
 </main>;
}
