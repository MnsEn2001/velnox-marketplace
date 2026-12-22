import type {Bindings} from "../../types.js";
import type {IDatabaseClient} from "../../core/database/db-client.js";
import {identityUnavailable} from "../../core/security/identity-policy.js";
export function qaPasswordEmail(env?:Bindings):string|undefined {
 if(env?.ENVIRONMENT!=="qa"||env.AUTH_QA_PASSWORD_SIGNUP!=="1"||!env.AUTH_QA_DB_MARKER||!/^[a-f0-9]{64}$/.test(env.AUTH_QA_DB_MARKER))return;
 const email=env.AUTH_QA_EMAIL?.trim().toLowerCase();
 return email&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254?email:undefined;
}
/** The shared-sender test route must point at an explicitly marked isolated DB.
 * The marker is deliberately NOT in any production migration lineage. */
export async function requireQaDatabase(env:Bindings,db:IDatabaseClient){
 if(env.AUTH_EMAIL_MODE!=="resend-test"&&env.AUTH_QA_PASSWORD_SIGNUP!=="1")return;
 if(env.ENVIRONMENT!=="qa"||!env.AUTH_QA_DB_MARKER||!/^[a-f0-9]{64}$/.test(env.AUTH_QA_DB_MARKER))throw identityUnavailable();
 try{
  const result=await db.query<{ok:boolean}>("SELECT EXISTS(SELECT 1 FROM public.velnox_qa_environment WHERE marker=$1) AS ok",[env.AUTH_QA_DB_MARKER]);
  if(result.rows[0]?.ok!==true)throw identityUnavailable();
 }catch{throw identityUnavailable();}
}
