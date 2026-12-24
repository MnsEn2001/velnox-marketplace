import type { IDatabaseClient } from "../../core/database/db-client.js";
import {passwordHasher,requirePasswordKdf,type PasswordHasher} from "../../core/security/password-kdf.js";
import {identityUnavailable} from "../../core/security/identity-policy.js";
import type {Bindings} from "../../types.js";

const tag="$velnox-bcrypt12-hmac-v1$";
const bcrypt=/^\$2a\$12\$[./A-Za-z0-9]{53}$/;
const pbkdf2=/^\$pbkdf2-sha256\$i=600000\$[0-9a-f]{32}\$[0-9a-f]{64}$/;
const safeDummy=tag+"$2a$12$"+".".repeat(53);
const legacyDummy="$pbkdf2-sha256$i=600000$"+"00".repeat(16)+"$"+"00".repeat(32);

export function provisionalKdfReadiness(env:Bindings) {
  if(!env.AUTH_PROVISIONAL_KDF_MODE||env.AUTH_PROVISIONAL_KDF_MODE==="pbkdf2") {
    requirePasswordKdf(env);
    return {mode:"pbkdf2",dummy:legacyDummy} as const;
  }
  const pepper=env.AUTH_PROVISIONAL_PASSWORD_PEPPER?.toLowerCase();
  if(env.AUTH_PROVISIONAL_KDF_MODE!=="pgcrypto-bcrypt12"||!pepper||!/^[0-9a-f]{64}$/.test(pepper)||
     [env.JWT_SECRET,env.AUTH_RATE_LIMIT_KEY,env.AUTH_PASSWORD_KDF_SECRET,env.TURNSTILE_SECRET_KEY]
       .some(secret=>secret?.toLowerCase()===pepper))throw identityUnavailable();
  return {mode:"pgcrypto-bcrypt12",pepper,dummy:safeDummy} as const;
}

export function provisionalPasswordHasher(env:Bindings,db:IDatabaseClient):PasswordHasher {
  const cfg=provisionalKdfReadiness(env);
  if(cfg.mode==="pbkdf2")return passwordHasher(env);
  const enc=new TextEncoder();
  const key=crypto.subtle.importKey("raw",Uint8Array.from(cfg.pepper.match(/../g)!,v=>parseInt(v,16)),
    {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const call=async(password:string,storedBcrypt:string|null)=>{
    if(!password||password.length>128)throw identityUnavailable();
    const signature=await crypto.subtle.sign("HMAC",await key,enc.encode("velnox/provisional/password/v1\0"+password));
    const prehash=Array.from(new Uint8Array(signature),v=>v.toString(16).padStart(2,"0")).join("");
    // Only the 64-character HMAC digest and (for verification) the stored bcrypt hash cross this DB boundary.
    const result=await db.query<{value:string}>("SELECT velnox_provisional_kdf.bcrypt12($1,$2) AS value",[prehash,storedBcrypt]);
    if(typeof result.rows[0]?.value!=="string")throw identityUnavailable();
    return result.rows[0].value;
  };
  return {
    async hashPassword(password){
      const value=await call(password,null);
      if(!bcrypt.test(value))throw identityUnavailable();
      return tag+value;
    },
    async verifyPassword(password,stored){
      if(stored.startsWith(tag)&&bcrypt.test(stored.slice(tag.length)))return await call(password,stored.slice(tag.length))==="match";
      // Existing PBKDF2 records use their original attested implementation only.
      if(pbkdf2.test(stored))return passwordHasher(env).verifyPassword(password,stored);
      return false;
    },
  };
}
