import type { IDatabaseClient } from "../../core/database/db-client.js";
export type AuthAction="login"|"email_start"|"email_complete"|"refresh";
const limits:Record<AuthAction,{ip:number,subject:number,seconds:number}>={
 login:{ip:60,subject:8,seconds:900},email_start:{ip:15,subject:3,seconds:900},
 email_complete:{ip:25,subject:5,seconds:900},refresh:{ip:120,subject:15,seconds:900},
};
async function fingerprint(key:string,value:string){
 const bytes=new TextEncoder();
 const cryptoKey=await crypto.subtle.importKey("raw",bytes.encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signed=await crypto.subtle.sign("HMAC",cryptoKey,bytes.encode(value));
 return [...new Uint8Array(signed)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
export class SqlAuthRateLimiter{
 constructor(private db:IDatabaseClient,private secret:string){}
 async consume(action:AuthAction,ip:string,subject:string):Promise<boolean>{
  if(!ip||ip.length>64||!subject||subject.length>1024||this.secret.length<32)throw Error("Rate limit configuration invalid");
  const limit=limits[action];
  const [ipHash,subjectHash]=await Promise.all([fingerprint(this.secret,"ip:"+ip),fingerprint(this.secret,"subject:"+subject)]);
  const result=await this.db.query<{subject_hash:string;hits:number}>(`INSERT INTO auth_rate_windows(action,subject_hash,window_end,hits)
   SELECT $1,x,NOW()+($4::int*INTERVAL '1 second'),1 FROM unnest(ARRAY[$2::text,$3::text]) AS t(x) ORDER BY x
   ON CONFLICT(action,subject_hash) DO UPDATE SET hits=CASE WHEN auth_rate_windows.window_end<=NOW() THEN 1 ELSE LEAST(auth_rate_windows.hits+1,1000000) END,
     window_end=CASE WHEN auth_rate_windows.window_end<=NOW() THEN EXCLUDED.window_end ELSE auth_rate_windows.window_end END
   RETURNING subject_hash,hits`,[action,ipHash,subjectHash,limit.seconds]);
  return result.rows.length===2 && result.rows.every(r=>r.hits<=(r.subject_hash===ipHash?limit.ip:limit.subject));
 }
}
