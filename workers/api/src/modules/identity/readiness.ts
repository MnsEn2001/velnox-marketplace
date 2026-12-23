import type {Bindings} from "../../types.js";
import {createNeonClient} from "../../core/database/db-client.js";
import {identitySecret,isTrustedAuthOrigin,isLocalIdentity} from "../../core/security/identity-policy.js";
import {qaPasswordEmail,qaWebPasswordChallengeRequired,requireQaDatabase} from "./qa-database.js";
import {qaGoogleConfig,GOOGLE_ORIGIN} from "./qa-google.js";
import {configuredSignupMailer} from "./signup-mailer.js";
import {passwordKdfReady} from "../../core/security/password-kdf.js";
type Ready={serviceConfigured:boolean;staffLogin:false;legacySignup:false;passwordLogin:boolean;verifiedSignup:boolean;qaPasswordSignup?:boolean;qaGoogleLogin?:boolean;qaPasswordTurnstileRequired?:boolean};
const disabled=():Ready=>({serviceConfigured:false,staffLogin:false,legacySignup:false,passwordLogin:false,verifiedSignup:false});
type Probe=(env:Bindings)=>Promise<{login:boolean;signup:boolean;google?:boolean}>;
const probePermissions:Probe=async env=>{
 const db=createNeonClient(env.DATABASE_URL!,env.ENVIRONMENT);
 await requireQaDatabase(env,db);
 // Reads schema/permission metadata only, never personal details. Missing schema is not ready.
 const r=await db.query<{login:boolean;signup:boolean;google?:boolean}>(`SELECT
  (has_column_privilege('public.users','email_verified_at','SELECT')
   AND has_table_privilege('public.users','SELECT')
   AND has_table_privilege('public.refresh_tokens','SELECT')
   AND has_table_privilege('public.refresh_tokens','INSERT')
   AND has_table_privilege('public.refresh_tokens','UPDATE')
   AND has_table_privilege('public.auth_rate_windows','SELECT')
   AND has_table_privilege('public.auth_rate_windows','INSERT')
   AND has_table_privilege('public.auth_rate_windows','UPDATE')) AS login,
  (has_table_privilege('public.users','INSERT')
   AND has_table_privilege('public.auth_identities','INSERT')
   AND has_table_privilege('public.auth_signup_challenges','SELECT')
   AND has_table_privilege('public.auth_signup_challenges','INSERT')
   AND has_table_privilege('public.auth_signup_challenges','UPDATE')) AS signup,
  (has_table_privilege('public.auth_identities','SELECT')
   AND has_table_privilege('public.auth_identities','INSERT')
   AND has_table_privilege('public.users','INSERT')
   AND has_table_privilege(to_regclass('public.velnox_qa_google_states'),'SELECT')
   AND has_table_privilege(to_regclass('public.velnox_qa_google_states'),'INSERT')
   AND has_table_privilege(to_regclass('public.velnox_qa_google_states'),'DELETE')) AS google`);
 return r.rows[0]??{login:false,signup:false};
};
export async function identityReadiness(env:Bindings|undefined,origin:string|undefined,probe:Probe=probePermissions):Promise<Ready>{
 if(!env||isLocalIdentity(env)||!isTrustedAuthOrigin(origin,env)||origin==="https://velcenter.pages.dev")return disabled();
 if(env.AUTH_QA_PASSWORD_SIGNUP==="1"&&(!qaPasswordEmail(env)||origin!=="https://velshop.pages.dev"))return disabled();
 try{
  identitySecret(env);
  const key=env.AUTH_RATE_LIMIT_KEY;
  if(!key||key.length<32||key===env.JWT_SECRET||!env.TURNSTILE_SECRET_KEY||/^[123]x0000/.test(env.TURNSTILE_SECRET_KEY))return disabled();
  const result=await probe(env);
  const sessionReady=result.login===true;
  const passwordLogin=sessionReady&&passwordKdfReady(env);
  const qaPasswordSignup=passwordLogin&&result.signup===true&&!!qaPasswordEmail(env)&&origin==="https://velshop.pages.dev";
  const verifiedSignup=passwordLogin&&result.signup===true&&env.AUTH_QA_PASSWORD_SIGNUP!=="1"&&configuredSignupMailer(env)!==null;
  const qaGoogleLogin=sessionReady&&result.google===true&&origin===GOOGLE_ORIGIN&&!!qaGoogleConfig(env);
  return {serviceConfigured:passwordLogin||qaGoogleLogin,staffLogin:false,legacySignup:false,passwordLogin,verifiedSignup,...(qaPasswordSignup?{qaPasswordSignup:true,qaPasswordTurnstileRequired:qaWebPasswordChallengeRequired(env,origin)}: {}),...(qaGoogleLogin?{qaGoogleLogin:true}:{})};
 }catch{return disabled();}
}
