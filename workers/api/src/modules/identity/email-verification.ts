import type { IDatabaseClient } from "../../core/database/db-client.js";
import { generateSecureToken, hashToken } from "../../core/security/password.js";
import {nativePasswordHasher,type PasswordHasher} from "../../core/security/password-kdf.js";
import { identityError } from "../../core/security/identity-policy.js";

export type SignupVerificationInput={token:string;name:string;password:string;phone?:string};
export interface VerificationMailer {sendCode(email:string,code:string):Promise<void>;}
export class EmailSignupService {
  constructor(private db:IDatabaseClient,private mailer:VerificationMailer,private passwords:PasswordHasher=nativePasswordHasher){}
  async start(email:string):Promise<void>{
    email=email.trim().toLowerCase();
    // Existing users must use account recovery, never signup to overwrite credentials.
    const existing=await this.db.query("SELECT 1 FROM users WHERE lower(email)=$1",[email]);
    if(existing.rows.length)return;
    const token=generateSecureToken(32);
    const hash=await hashToken(token);
    // A newer challenge invalidates the older challenge. No password/account/session has been created.
    await this.db.query(`INSERT INTO auth_signup_challenges(email,token_hash,expires_at,consumed_at)
      VALUES($1,$2,NOW()+INTERVAL '15 minutes',NULL)
      ON CONFLICT(email) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at,consumed_at=NULL`,[email,hash]);
    try{await this.mailer.sendCode(email,token);}
    catch{
      // A provider failure invalidates only this undelivered challenge, not a later attempt.
      await this.db.query("UPDATE auth_signup_challenges SET consumed_at=NOW() WHERE email=$1 AND token_hash=$2",[email,hash]);
      throw identityError(503,"UNAVAILABLE","Verification service unavailable.");
    }
  }
  async complete(input:SignupVerificationInput):Promise<boolean>{
    if(!/^[a-f0-9]{64}$/.test(input.token))return false;
    const tokenHash=await hashToken(input.token);
    // Cheap pre-check before expensive password hashing; the transaction rechecks and claims atomically.
    const exists=await this.db.query("SELECT 1 FROM auth_signup_challenges WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>NOW()",[tokenHash]);
    if(!exists.rows.length)return false;
    const passwordHash=await this.passwords.hashPassword(input.password);
    return this.db.transaction(async tx=>{
      const claim=await tx.query<{email:string}>(`UPDATE auth_signup_challenges SET consumed_at=NOW()
        WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>NOW() RETURNING email`,[tokenHash]);
      const email=claim.rows[0]?.email;if(!email)return false;
      const newUser=await tx.query<{id:string}>(`INSERT INTO users(email,name,password_hash,phone,role,email_verified_at)
        VALUES($1,$2,$3,$4,'customer',NOW()) ON CONFLICT DO NOTHING RETURNING id`,[email,input.name,passwordHash,input.phone??null]);
      const id=newUser.rows[0]?.id;if(!id)return false;
      await tx.query("INSERT INTO auth_identities(user_id,provider,provider_user_id,email) VALUES($1,'local',$2,$2)",[id,email]);
      return true;
    });
  }
}
