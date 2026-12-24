import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError, identityUnavailable } from "../../core/security/identity-policy.js";
import { hashToken } from "../../core/security/password.js";
import type { StaffPrincipal } from "./service.js";
import {safeCenterOrderSupport} from "../../../../../packages/shared/cloudflare/center-order-support.mjs";
const roles = new Set(["admin","owner","center_admin","center_superadmin"]);
export async function centerOrderSupportReady(db:IDatabaseClient):Promise<boolean>{
 try{return (await db.query<{ok:boolean}>(`SELECT current_user='velnox_center_primary_runtime'
 AND has_function_privilege(current_user,'public.center_primary_order_support(text,text,uuid)','EXECUTE')
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='velnox_marketplace_auth' AND c.relname IN ('primary_order_support_requests','primary_order_support_events')
 AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS ok`)).rows[0]?.ok===true;}
 catch{return false;}
}
export async function loadCenterOrderSupport(db:IDatabaseClient,marker:string|undefined,token:string,principal:StaffPrincipal){
 if(principal.audience!=="velcenter"||principal.method!=="password+totp"||!roles.has(principal.role))throw identityError(403,"FORBIDDEN","Administrator or owner required.");
 if(!marker||!/^[a-f0-9]{64}$/.test(marker)||!/^[a-f0-9]{64}$/.test(token)||!await centerOrderSupportReady(db))throw identityUnavailable();
 const result=await db.query<{value:unknown}>("SELECT public.center_primary_order_support($1,$2,$3) value",[marker,await hashToken(token),principal.sub]);
 if(!result.rows[0]?.value)throw identityError(403,"FORBIDDEN","Operator session not permitted.");
 const data=safeCenterOrderSupport(result.rows[0].value,principal.sub);
 if(!data)throw identityUnavailable();
 return data;
}
