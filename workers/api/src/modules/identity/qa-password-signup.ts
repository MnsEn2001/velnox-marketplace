import type { IDatabaseClient } from "../../core/database/db-client.js";
import type { Bindings } from "../../types.js";
import {nativePasswordHasher,type PasswordHasher} from "../../core/security/password-kdf.js";
import {identityUnavailable} from "../../core/security/identity-policy.js";
import {qaPasswordEmail,requireQaDatabase} from "./qa-database.js";

/** QA-only signup; never asserts email ownership and cannot overwrite an identity. */
export async function createQaPasswordBuyer(db:IDatabaseClient,env:Bindings,input:{email:string;name:string;password:string},passwords:PasswordHasher=nativePasswordHasher):Promise<boolean>{
 const email=qaPasswordEmail(env);
 if(!email||input.email.toLowerCase()!==email)throw identityUnavailable();
 await requireQaDatabase(env,db);
 const hash=await passwords.hashPassword(input.password);
 const result=await db.query<{id:string}>(`WITH created AS (
   INSERT INTO users(email,name,password_hash,role,email_verified_at)
   VALUES($1,$2,$3,'customer',NULL) ON CONFLICT DO NOTHING RETURNING id
 ) INSERT INTO auth_identities(user_id,provider,provider_user_id,email)
    SELECT id,'local',$1,$1 FROM created RETURNING user_id AS id`,[email,input.name,hash]);
 return result.rows.length===1;
}
