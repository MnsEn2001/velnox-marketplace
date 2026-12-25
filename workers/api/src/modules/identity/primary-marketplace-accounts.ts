import type {IDatabaseClient} from "../../core/database/db-client.js";
import type {PasswordHasher} from "../../core/security/password-kdf.js";
import {generateSecureToken,hashToken} from "../../core/security/password.js";
import type {ProvisionalSurface} from "./provisional-buyer.js";

export class PrimaryMarketplaceAccounts {
  constructor(private readonly db:IDatabaseClient,private readonly passwords:PasswordHasher,private readonly dummy:string){}
  async register(input:{email:string;name:string;password:string}){
    const hash=await this.passwords.hashPassword(input.password);
    // The function creates the real public.users row and credential atomically.
    // Duplicate or previously claimed email never grants ownership.
    await this.db.query("SELECT velnox_marketplace_auth.register_buyer($1,$2,$3)",[input.email.trim().toLowerCase(),input.name.trim(),hash]);
    return {accepted:true as const,emailVerified:false as const};
  }
  async login(surface:ProvisionalSurface,email:string,password:string){
    const row=(await this.db.query<{user_id:string;password_hash:string}>(
      "SELECT * FROM velnox_marketplace_auth.password_lookup($1)",[email.trim().toLowerCase()])).rows[0];
    const pass=await this.passwords.verifyPassword(password,row?.password_hash??this.dummy);
    if(!row||!pass)return null;
    const token=generateSecureToken(32);
    const issued=(await this.db.query<{issued:boolean}>("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,$4) AS issued",
      [row.user_id,row.password_hash,await hashToken(token),surface])).rows[0]?.issued;
    return issued?token:null;
  }
  async account(surface:ProvisionalSurface,token:string){
    if(!/^[a-f0-9]{64}$/.test(token))return null;
    const row=(await this.db.query<{user_id:string;email:string;name:string;email_verified:boolean}>(
      "SELECT * FROM velnox_marketplace_auth.principal($1,$2)",[await hashToken(token),surface])).rows[0];
    return row?{accountId:row.user_id,email:row.email,name:row.name,emailVerified:row.email_verified,scope:"provisional-browse" as const,accountType:"marketplace" as const}:null;
  }
  async changePassword(surface:"web"|"mobile",token:string,expectedOwner:string,currentPassword:string,newPassword:string){
    const account=await this.account(surface,token);
    if(!account)return {error:"UNAUTHORIZED"};
    if(account.accountId!==expectedOwner)return {error:"FORBIDDEN"};
    const row=(await this.db.query<{user_id:string;password_hash:string}>("SELECT * FROM velnox_marketplace_auth.password_lookup($1)",[account.email])).rows[0];
    const verified=await this.passwords.verifyPassword(currentPassword,row?.password_hash??this.dummy);
    if(!row||row.user_id!==expectedOwner||!verified)return {error:"INVALID_CURRENT_PASSWORD"};
    const next=await this.passwords.hashPassword(newPassword);
    const result=(await this.db.query<{data:unknown}>("SELECT velnox_marketplace_auth.change_password($1,$2,$3,$4,$5) AS data",[await hashToken(token),surface,expectedOwner,row.password_hash,next])).rows[0]?.data;
    return result;
  }
  async manageSessions(surface:"web"|"mobile",token:string,owner:string,action:"read"|"revoke-others",currentPassword?:string){
    const account=await this.account(surface,token);
    if(!account)return {error:"UNAUTHORIZED"};
    if(account.accountId!==owner)return {error:"FORBIDDEN"};
    let hash:string|null=null;
    if(action==="revoke-others"){
      if(!currentPassword)return {error:"VALIDATION_ERROR"};
      const row=(await this.db.query<{user_id:string;password_hash:string}>("SELECT * FROM velnox_marketplace_auth.password_lookup($1)",[account.email])).rows[0];
      const verified=await this.passwords.verifyPassword(currentPassword,row?.password_hash??this.dummy);
      if(!row||row.user_id!==owner||!verified)return {error:"INVALID_CURRENT_PASSWORD"};
      hash=row.password_hash;
    }
    return (await this.db.query<{data:unknown}>("SELECT velnox_marketplace_auth.manage_sessions($1,$2,$3,$4,$5) AS data",[await hashToken(token),surface,owner,action,hash])).rows[0]?.data;
  }
  async logout(surface:ProvisionalSurface,token:string){
    if(/^[a-f0-9]{64}$/.test(token))await this.db.query("SELECT velnox_marketplace_auth.revoke_session($1,$2)",[await hashToken(token),surface]);
  }
  async shop(surface:"web"|"seller-web",token:string){
    if(!/^[a-f0-9]{64}$/.test(token))return null;
    return (await this.db.query<{shop:unknown}>("SELECT velnox_marketplace_auth.my_shop($1,$2) AS shop",[await hashToken(token),surface])).rows[0]?.shop??null;
  }
  async testBalance(surface:"web"|"seller-web",token:string){
    if(!/^[a-f0-9]{64}$/.test(token))return null;
    return (await this.db.query<{balance:unknown}>("SELECT velnox_marketplace_auth.test_payment_balance($1,$2) AS balance",[await hashToken(token),surface])).rows[0]?.balance??null;
  }
  async enroll(token:string,name:string){
    if(!/^[a-f0-9]{64}$/.test(token))return null;
    return (await this.db.query<{shop:unknown}>("SELECT velnox_marketplace_auth.enroll_shop($1,$2) AS shop",[await hashToken(token),name])).rows[0]?.shop??null;
  }
}
