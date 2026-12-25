import type {IDatabaseClient} from "../../core/database/db-client.js";
import {identityError,identityUnavailable} from "../../core/security/identity-policy.js";
import {hashToken} from "../../core/security/password.js";
import type {StaffPrincipal} from "./service.js";
import {safeCenterSupport,safeCenterSupportBody} from "../../../../../packages/shared/cloudflare/customer-support.mjs";
const roles=new Set(["admin","owner","center_admin","center_superadmin"]);
export async function centerCustomerSupportReady(db:IDatabaseClient){
 try{return (await db.query<{ok:boolean}>(`SELECT current_user='velnox_center_primary_runtime'
 AND coalesce(has_function_privilege(to_regprocedure('public.center_primary_customer_support(text,text,uuid,text,uuid,text)'),'EXECUTE'),false)
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='velnox_marketplace_auth' AND c.relname IN ('primary_customer_support','primary_customer_support_events')
 AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS ok`)).rows[0]?.ok===true;}catch{return false;}
}
export async function centerCustomerSupport(db:IDatabaseClient,marker:string|undefined,token:string,principal:StaffPrincipal,body?:unknown){
 if(principal.audience!=="velcenter"||principal.method!=="password+totp"||!roles.has(principal.role))throw identityError(403,"FORBIDDEN","Administrator or owner required.");
 if(!marker||!/^[a-f0-9]{64}$/.test(marker)||!/^[a-f0-9]{64}$/.test(token)||!await centerCustomerSupportReady(db))throw identityUnavailable();
 const b=body===undefined?null:safeCenterSupportBody(body);if(body!==undefined&&!b)throw identityError(400,"VALIDATION_ERROR","Invalid request.");
 const id=b?.ticketId??null;
 const x=(await db.query<{value:any}>("SELECT public.center_primary_customer_support($1,$2,$3,$4,$5,$6) value",[marker,await hashToken(token),principal.sub,b?.action??"list",id,b?.response??null])).rows[0]?.value;
 if(!x)throw identityError(403,"FORBIDDEN","Operator session not permitted.");
 if(x.error==="NOT_FOUND")throw identityError(404,"NOT_FOUND","Ticket not found.");
 if(x.error==="REQUEST_CHANGED")throw identityError(409,"CONFLICT","Ticket changed.");
 if(x.error==="VALIDATION_ERROR")throw identityError(400,"VALIDATION_ERROR","Invalid request.");
 const data=safeCenterSupport(x,principal.sub,id);if(!data)throw identityUnavailable();return data;
}
