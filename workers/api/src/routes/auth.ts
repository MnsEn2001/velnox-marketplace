import { Hono } from "hono";
import {
  createSuccessEnvelope,
  loginResponseSchema,
  registerResponseSchema,
  tokenRefreshResponseSchema,
} from "@velnox/api-contract";
import { loginInputSchema, registerInputSchema, emailSchema, passwordSchema, phoneSchema, z } from "@velnox/validation";
import { REFRESH_COOKIE_NAME } from "@velnox/config";
import { createClearSessionCookies, createRefreshCookie, createSessionCookie, parseCookies } from "../core/security/cookies.js";
import { authMiddleware } from "../middleware/auth.js";
import { InMemoryIdentityRepository, SqlIdentityRepository } from "../modules/identity/identity-repository.js";
import {qaPasswordEmail,qaWebPasswordChallengeRequired,requireQaDatabase} from "../modules/identity/qa-database.js";
import {configuredSignupMailer} from "../modules/identity/signup-mailer.js";
import { EmailSignupService } from "../modules/identity/email-verification.js";
import { SqlAuthRateLimiter, type AuthAction } from "../modules/identity/rate-limiter.js";
import { IdentityService } from "../modules/identity/identity-service.js";
import { createNeonClient } from "../core/database/db-client.js";
import { identitySecret, isLocalIdentity, identityUnavailable, isTrustedAuthOrigin } from "../core/security/identity-policy.js";
import {identityReadiness} from "../modules/identity/readiness.js";
import {passwordHasher,requirePasswordKdf} from "../core/security/password-kdf.js";
import {verifyTurnstileToken,type AuthTurnstileAction} from "../core/security/turnstile.js";
import {qaGoogleConfig,startQaGoogle,consumeQaGoogle,exchangeQaGoogleCode,resolveQaGoogleBuyer,GOOGLE_STATE_COOKIE,GOOGLE_ORIGIN,googleStateCookie} from "../modules/identity/qa-google.js";
import {createQaPasswordBuyer} from "../modules/identity/qa-password-signup.js";
import { verifyJwt } from "../core/security/jwt.js";
import type { Bindings, Variables } from "../types.js";

export const authRoutes = new Hono<{ Bindings: Bindings; Variables: Variables }>();

// Cache of identity service per environment
let identityServiceInstance: IdentityService | null = null;
let cachedJwtSecret: string | null = null;

function getIdentityService(c: any): IdentityService {
  const env = c.env as Bindings | undefined;
  const jwtSecret=identitySecret(env);
  // Never share a DB service instance or credentials across requests/environments.
  if(env?.DATABASE_URL)return new IdentityService(new SqlIdentityRepository(createNeonClient(env.DATABASE_URL,env.ENVIRONMENT),qaPasswordEmail(env)),jwtSecret,!isLocalIdentity(env),qaPasswordEmail(env),passwordHasher(env));

  if (identityServiceInstance && cachedJwtSecret === jwtSecret) return identityServiceInstance;

  let repo;
  if(!isLocalIdentity(env))throw identityUnavailable();
  repo = new InMemoryIdentityRepository();

  identityServiceInstance = new IdentityService(repo, jwtSecret);
  cachedJwtSecret = jwtSecret;
  return identityServiceInstance;
}

export function setTestIdentityService(service: IdentityService | null) {
  identityServiceInstance = service;
  cachedJwtSecret = null;
}

async function requireTurnstile(c:any,rawBody:any,action:AuthTurnstileAction) {
  if(isLocalIdentity(c.env))return;
  // Production password flows stay closed unless explicitly enabled, with verified challenge.
  identitySecret(c.env);
  const origin=c.req.header("Origin");
  if(!c.env?.TURNSTILE_SECRET_KEY||!isTrustedAuthOrigin(origin,c.env))throw identityUnavailable();
  if(!await verifyTurnstileToken(rawBody.turnstileToken,c.env.TURNSTILE_SECRET_KEY,c.req.header("CF-Connecting-IP"),origin,action))
    throw Object.assign(new Error("Bot verification failed."),{status:400,code:"VALIDATION_ERROR"});
}

async function requireBuyerPasswordChallenge(c:any,body:any,action:"password_login"|"password_register",email:string) {
  const env=c.env as Bindings;
  // Only the configured canonical prelaunch allowlisted buyer can omit the challenge.
  if(!qaWebPasswordChallengeRequired(env,c.req.header("Origin"))){
    identitySecret(env);
    if(email!==qaPasswordEmail(env))throw Object.assign(new Error("Invalid credentials."),{status:401,code:"UNAUTHORIZED"});
    if(!env.DATABASE_URL)throw identityUnavailable();
    await requireQaDatabase(env,createNeonClient(env.DATABASE_URL,env.ENVIRONMENT));
    return;
  }
  await requireTurnstile(c,body,action);
}

async function rateLimit(c:any,action:AuthAction,subject:string) {
  if(isLocalIdentity(c.env))return;
  identitySecret(c.env);
  const key=c.env?.AUTH_RATE_LIMIT_KEY;
  const ip=c.req.header("CF-Connecting-IP");
  if(typeof key!=="string"||key.length<32||key===c.env.JWT_SECRET||!ip)throw identityUnavailable();
  const db=createNeonClient(c.env.DATABASE_URL,c.env.ENVIRONMENT);
  const limiter=new SqlAuthRateLimiter(db,key);
  let allowed:boolean;
  try{allowed=await limiter.consume(action,ip,subject);}catch{throw identityUnavailable();}
  if(!allowed){
    c.header("Retry-After","900");
    throw Object.assign(new Error("Too many attempts. Please try again later."),{status:429,code:"RATE_LIMITED"});
  }
}
async function signupService(c:any) {
  identitySecret(c.env);
  requirePasswordKdf(c.env);
  if(c.env?.AUTH_QA_PASSWORD_SIGNUP==="1")throw identityUnavailable();
  const mailer=configuredSignupMailer(c.env);
  if(!c.env?.DATABASE_URL||!mailer)throw identityUnavailable();
  const db=createNeonClient(c.env.DATABASE_URL,c.env.ENVIRONMENT);
  await requireQaDatabase(c.env,db);
  return {service:new EmailSignupService(db,mailer,passwordHasher(c.env)),accepts:mailer.accepts};
}
authRoutes.get("/status",async c=>c.json({success:true,data:await identityReadiness(c.env,c.req.header("Origin"))}));
const verifyEmailSchema=emailSchema.refine(value=>value.length<=254);
const completeEmailSchema=z.object({
  token:z.string().regex(/^[a-f0-9]{64}$/),name:z.string().trim().min(1).max(100),
  password:passwordSchema.min(15,"Use at least 15 characters."),phone:phoneSchema.optional()
});
authRoutes.post("/email/start",async c=>{
  const body=await c.req.json().catch(()=>null);
  const parsed=verifyEmailSchema.safeParse(body?.email);
  if(!parsed.success)return c.json({success:false,error:{code:"VALIDATION_ERROR",message:"Invalid email."}},400);
  // Validate provider even for existing accounts; never send an actual message in local fixture mode.
  if(isLocalIdentity(c.env))throw identityUnavailable();
  const {service,accepts}=await signupService(c);
  await rateLimit(c,"email_start",parsed.data);
  await requireTurnstile(c,body,"email_signup_start");
  // Return the same response without waiting for provider delivery or account lookup.
  // The candidate is a real Worker; waitUntil keeps the bounded provider operation alive.
  if(accepts(parsed.data))c.executionCtx.waitUntil(service.start(parsed.data).catch(()=>console.warn("signup verification delivery unavailable")));
  return c.json({success:true,data:{message:"If the address is eligible, a verification code will be sent."}},202);
});
authRoutes.post("/email/complete",async c=>{
  const raw=await c.req.json().catch(()=>null);
  const parsed=completeEmailSchema.safeParse(raw);
  if(!parsed.success)return c.json({success:false,error:{code:"VALIDATION_ERROR",message:"Invalid verification or registration details."}},400);
  if(isLocalIdentity(c.env))throw identityUnavailable();
  const {service}=await signupService(c);
  await rateLimit(c,"email_complete",parsed.data.token);
  await requireTurnstile(c,raw,"email_signup_complete");
  if(!await service.complete(parsed.data))return c.json({success:false,error:{code:"VALIDATION_ERROR",message:"Verification invalid or expired."}},400);
  return c.json({success:true,data:{message:"Email verified. Sign in to continue."}},201);
});

async function handleRegister(c: any, isPasswordRegister = false) {
  if(!isLocalIdentity(c.env)){
    const emailAllowed=qaPasswordEmail(c.env);
    if(!isPasswordRegister||!emailAllowed||c.req.header("Origin")!=="https://velshop.pages.dev")throw identityUnavailable();
    identitySecret(c.env);
    requirePasswordKdf(c.env);
    const body=await c.req.json().catch(()=>null);
    const schema=z.object({email:verifyEmailSchema,name:z.string().trim().min(1).max(100),password:passwordSchema.min(8).max(128),turnstileToken:z.string().max(2048)}).strict();
    const checked=schema.safeParse(body);
    if(!checked.success)return c.json({success:false,error:{code:"VALIDATION_ERROR",message:"Invalid registration details."}},400);
    const {email,name,password}=checked.data;
    if(email.toLowerCase()!==emailAllowed)throw identityUnavailable();
    const db=createNeonClient(c.env.DATABASE_URL,c.env.ENVIRONMENT);
    await requireQaDatabase(c.env,db);
    await rateLimit(c,"email_start",emailAllowed); // registration shares the existing signup throttle
    await requireBuyerPasswordChallenge(c,body,"password_register",email);
    if(!await createQaPasswordBuyer(db,c.env,{email,name,password},passwordHasher(c.env)))return c.json({success:false,error:{code:"CONFLICT",message:"Account already exists."}},409);
    return c.json({success:true,data:{message:"Test account created; sign in to continue."}},201);
  }
  const rawBody = (await c.req.json().catch(() => ({}))) || {};
  const email = typeof rawBody.email === "string" ? rawBody.email.trim().toLowerCase() : "";
  const name =
    typeof rawBody.name === "string" && rawBody.name.trim()
      ? rawBody.name.trim()
      : email.includes("@")
        ? email.split("@")[0]
        : "Customer";

  await requireTurnstile(c, rawBody,"password_register");

  const validated = registerInputSchema.parse({
    ...rawBody,
    name,
    email,
    role: rawBody.role || "customer",
  });

  const service = getIdentityService(c);
  const session = await service.register(validated);

  const isProd = !isLocalIdentity(c.env);
  c.header("Set-Cookie", createSessionCookie(session.tokens.accessToken, isProd));
  c.header("Set-Cookie", createRefreshCookie(session.tokens.refreshToken!, isProd), { append: true });

  const statusCode = isPasswordRegister ? 200 : 201;
  return c.json({ success: true, data: session }, statusCode);
}

async function handleLogin(c: any) {
  const rawBody = (await c.req.json().catch(() => ({}))) || {};
  const email = typeof rawBody.email === "string" ? rawBody.email.trim().toLowerCase() : "";

  requirePasswordKdf(c.env);
  const checked = loginInputSchema.safeParse({...rawBody,email});
  if(!checked.success||checked.data.password.length>128)return c.json({success:false,error:{code:"VALIDATION_ERROR",message:"Invalid login details."}},400);
  await rateLimit(c,"login",checked.data.email);
  await requireBuyerPasswordChallenge(c,rawBody,"password_login",checked.data.email);
  const validated=checked.data;

  const service = getIdentityService(c);
  const session = await service.login(validated);

  const isProd = !isLocalIdentity(c.env);
  c.header("Set-Cookie", createSessionCookie(session.tokens.accessToken, isProd));
  c.header("Set-Cookie", createRefreshCookie(session.tokens.refreshToken!, isProd), { append: true });

  loginResponseSchema.parse({ success: true, data: session });
  return c.json({ success: true, data: session }, 200);
}

/**
 * POST /api/v1/auth/register
 */
authRoutes.post("/register", async (c) => handleRegister(c, false));

/**
 * POST /api/v1/auth/password-register (Frontend alias)
 */
authRoutes.post("/password-register", async (c) => handleRegister(c, true));

/**
 * POST /api/v1/auth/login
 */
authRoutes.post("/login", async (c) => handleLogin(c));

/**
 * POST /api/v1/auth/password-login (Frontend alias)
 */
authRoutes.post("/password-login", async (c) => handleLogin(c));

/**
 * POST /api/v1/auth/member-login (VelCenter staff)
 */
authRoutes.post("/member-login", async (c) => {
  const rawBody = (await c.req.json().catch(() => ({}))) || {};
  if(!isLocalIdentity(c.env))throw identityUnavailable();
  const identifier = typeof rawBody.identifier === "string" ? rawBody.identifier.trim().toLowerCase() : "";
  const password = typeof rawBody.password === "string" ? rawBody.password : "";

  if (!identifier || !password) {
    return c.json({ success: false, error: { code: "VALIDATION_ERROR", message: "Identifier and password are required" } }, 400);
  }

  const service = getIdentityService(c);
  const session = await service.login({ email: identifier, password });

  const isProd = !isLocalIdentity(c.env);
  c.header("Set-Cookie", createSessionCookie(session.tokens.accessToken, isProd));
  c.header("Set-Cookie", createRefreshCookie(session.tokens.refreshToken!, isProd), { append: true });

  return c.json({ success: true, data: session }, 200);
});

/**
 * POST /api/v1/auth/preauth (Pre-authentication proof for Google flow)
 */
authRoutes.post("/preauth", async (c) => {
  const rawBody = (await c.req.json().catch(() => ({}))) || {};
  if(!isLocalIdentity(c.env))throw identityUnavailable();
  const isProd = !isLocalIdentity(c.env);
  c.header("Set-Cookie", `velnox_preauth=1; Path=/; HttpOnly; ${isProd ? "Secure; SameSite=None" : "SameSite=Lax"}; Max-Age=300`);
  return c.json({ success: true, data: { preauth: true } }, 200);
});

/** Dedicated same-origin Google QA start. No legacy preauth cookie or token is accepted. */
authRoutes.post("/google/start",async c=>{
  const config=qaGoogleConfig(c.env);
  if(!config||c.req.path!=="/api/auth/google/start"||c.req.header("Origin")!==GOOGLE_ORIGIN||
     !(await identityReadiness(c.env,GOOGLE_ORIGIN)).qaGoogleLogin)throw identityUnavailable();
  const raw=await c.req.json().catch(()=>null);
  const checked=z.object({turnstileToken:z.string().min(1).max(2048)}).strict().safeParse(raw);
  if(!checked.success)return c.json({success:false,error:{code:"VALIDATION_ERROR",message:"Invalid request."}},400);
  // Sharing the existing signup IP throttle keeps state creation bounded.
  await rateLimit(c,"email_start","google:"+config.email);
  await requireTurnstile(c,checked.data,"google_start");
  const db=createNeonClient(c.env.DATABASE_URL!,c.env.ENVIRONMENT);
  const result=await startQaGoogle(db,c.env);
  c.header("Set-Cookie",result.cookie);
  c.header("Referrer-Policy","no-referrer");
  return c.json({success:true,data:{authorizationUrl:result.authorizationUrl}});
});

async function handleQaGoogleCallback(c:any){
  const config=qaGoogleConfig(c.env);
  if(!config||c.req.path!=="/api/auth/google/callback"||c.req.header("Origin")!==GOOGLE_ORIGIN||
    !(await identityReadiness(c.env,GOOGLE_ORIGIN)).qaGoogleLogin)throw identityUnavailable();
  c.header("Referrer-Policy","no-referrer");
  const finish=(error?:string)=>c.redirect(GOOGLE_ORIGIN+"/auth?qa=1"+(error?"&error="+error:""),303);
  const q=new URL(c.req.url).searchParams;
  if(q.getAll("state").length!==1||q.getAll("code").length>1||q.getAll("error").length>1)return finish("google_failed");
  const db=createNeonClient(c.env.DATABASE_URL,c.env.ENVIRONMENT);
  try{
    const state=await consumeQaGoogle(db,c.env,q.get("state")??"",parseCookies(c.req.header("Cookie"))[GOOGLE_STATE_COOKIE]??"");
    c.header("Set-Cookie",googleStateCookie(""));
    if(q.has("error"))return finish(q.get("error")==="access_denied"&&!q.has("code")?"google_cancelled":"google_failed");
    const identity=await exchangeQaGoogleCode(config,q.get("code")??"",state);
    const user=await resolveQaGoogleBuyer(db,c.env,identity);
    const session=await getIdentityService(c).issueQaGoogleSession(user);
    c.header("Set-Cookie",createSessionCookie(session.tokens.accessToken,true),{append:true});
    c.header("Set-Cookie",createRefreshCookie(session.tokens.refreshToken!,true),{append:true});
    return finish();
  }catch(err){return finish((err as {status?:number})?.status===409?"google_conflict":"google_failed");}
}

/**
 * GET /api/v1/auth/google (OAuth redirect entry point)
 */
authRoutes.get("/google", async (c) => {
  if(!isLocalIdentity(c.env))throw identityUnavailable();
  const env = c.env as Bindings | undefined;
  const clientId = env?.GOOGLE_CLIENT_ID;
  let returnTo = c.req.query("returnTo") || "/";
  if (returnTo.startsWith("/auth")) {
    returnTo = "/";
  }
  const originQuery = c.req.query("origin");
  const referer = c.req.header("Referer") || "";
  let frontendOrigin = originQuery || "";
  if (!frontendOrigin && referer) {
    try {
      frontendOrigin = new URL(referer).origin;
    } catch {}
  }
  if (!frontendOrigin) {
    frontendOrigin = "https://velnox-shop-3mh.pages.dev";
  }

  if (!clientId) {
    return c.redirect(`${frontendOrigin}/auth?error=google_not_configured`);
  }

  const reqUrl = new URL(c.req.url);
  const redirectUri = env?.GOOGLE_REDIRECT_URI || `${reqUrl.origin}${reqUrl.pathname}/callback`;
  const stateObj = { returnTo, frontendOrigin, redirectUri };
  const state = btoa(JSON.stringify(stateObj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "offline",
    prompt: "select_account",
    state,
  });

  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

/**
 * GET /api/v1/auth/google/callback (OAuth exchange and session issuance)
 */
authRoutes.get("/google/callback", async (c) => {
  if(!isLocalIdentity(c.env))return handleQaGoogleCallback(c);
  const env = c.env as Bindings | undefined;
  const clientId = env?.GOOGLE_CLIENT_ID;
  const clientSecret = env?.GOOGLE_CLIENT_SECRET;
  const code = c.req.query("code");
  const stateParam = c.req.query("state");

  let returnTo = "/";
  let frontendOrigin = "https://shop.velnox.live";
  let redirectUri = `${new URL(c.req.url).origin}${new URL(c.req.url).pathname}`;
  if (stateParam) {
    try {
      const decoded = JSON.parse(atob(stateParam.replace(/-/g, "+").replace(/_/g, "/")));
      if (decoded.returnTo) returnTo = decoded.returnTo;
      if (decoded.frontendOrigin) frontendOrigin = decoded.frontendOrigin;
      if (decoded.redirectUri) redirectUri = decoded.redirectUri;
    } catch {}
  }

  if (!code || !clientId || !clientSecret) {
    return c.redirect(`${frontendOrigin}/auth?error=generic`);
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return c.redirect(`${frontendOrigin}/auth?error=generic`);
    }

    const tokenData = (await tokenRes.json()) as any;
    const accessToken = tokenData.access_token;

    const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!userRes.ok) {
      return c.redirect(`${frontendOrigin}/auth?error=generic`);
    }

    const userInfo = (await userRes.json()) as any;
    const service = getIdentityService(c);
    const session = await service.loginWithOAuth(
      "google",
      userInfo.sub,
      userInfo.email,
      userInfo.name || "Google User",
      userInfo.picture || ""
    );

    const isProd = !isLocalIdentity(c.env);
    c.header("Set-Cookie", createSessionCookie(session.tokens.accessToken, isProd));
    c.header("Set-Cookie", createRefreshCookie(session.tokens.refreshToken!, isProd), { append: true });

    const targetPath = returnTo.startsWith("/") ? returnTo : `/${returnTo}`;
    const redirectUrl = new URL(targetPath, frontendOrigin);
    redirectUrl.searchParams.set("token", session.tokens.accessToken);
    if (session.tokens.refreshToken) {
      redirectUrl.searchParams.set("refresh_token", session.tokens.refreshToken);
    }

    return c.redirect(redirectUrl.toString());
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    return c.redirect(`${frontendOrigin}/auth?error=generic`);
  }
});

/**
 * GET /api/v1/auth/line (LINE OAuth redirect entry point)
 */
authRoutes.get("/line", async (c) => {
  if(!isLocalIdentity(c.env))throw identityUnavailable();
  const env = c.env as Bindings | undefined;
  const channelId = env?.LINE_CHANNEL_ID;
  let returnTo = c.req.query("returnTo") || "/";
  if (returnTo.startsWith("/auth")) {
    returnTo = "/";
  }
  const originQuery = c.req.query("origin");
  const referer = c.req.header("Referer") || "";
  let frontendOrigin = originQuery || "";
  if (!frontendOrigin && referer) {
    try {
      frontendOrigin = new URL(referer).origin;
    } catch {}
  }
  if (!frontendOrigin) {
    frontendOrigin = "https://velnox-shop-3mh.pages.dev";
  }

  if (!channelId) {
    return c.redirect(`${frontendOrigin}/auth?error=line_not_configured`);
  }

  const reqUrl = new URL(c.req.url);
  const redirectUri = env?.LINE_REDIRECT_URI || `${reqUrl.origin}${reqUrl.pathname}/callback`;
  const stateObj = { returnTo, frontendOrigin, redirectUri };
  const state = btoa(JSON.stringify(stateObj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const params = new URLSearchParams({
    response_type: "code",
    client_id: channelId,
    redirect_uri: redirectUri,
    state,
    scope: "profile openid email",
  });

  return c.redirect(`https://access.line.me/oauth2/v2.1/authorize?${params}`);
});

/**
 * GET /api/v1/auth/line/callback (LINE OAuth exchange and session issuance)
 */
authRoutes.get("/line/callback", async (c) => {
  if(!isLocalIdentity(c.env))throw identityUnavailable();
  const env = c.env as Bindings | undefined;
  const channelId = env?.LINE_CHANNEL_ID;
  const channelSecret = env?.LINE_CHANNEL_SECRET;
  const code = c.req.query("code");
  const stateParam = c.req.query("state");

  let returnTo = "/";
  let frontendOrigin = "https://shop.velnox.live";
  let redirectUri = `${new URL(c.req.url).origin}${new URL(c.req.url).pathname}`;
  if (stateParam) {
    try {
      const decoded = JSON.parse(atob(stateParam.replace(/-/g, "+").replace(/_/g, "/")));
      if (decoded.returnTo) returnTo = decoded.returnTo;
      if (decoded.frontendOrigin) frontendOrigin = decoded.frontendOrigin;
      if (decoded.redirectUri) redirectUri = decoded.redirectUri;
    } catch {}
  }

  if (!code || !channelId || !channelSecret) {
    return c.redirect(`${frontendOrigin}/auth?error=generic`);
  }

  try {
    const tokenRes = await fetch("https://api.line.me/oauth2/v2.1/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: channelId,
        client_secret: channelSecret,
      }),
    });

    if (!tokenRes.ok) {
      return c.redirect(`${frontendOrigin}/auth?error=generic`);
    }

    const tokenData = (await tokenRes.json()) as any;
    const accessToken = tokenData.access_token;

    const profileRes = await fetch("https://api.line.me/v2/profile", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!profileRes.ok) {
      return c.redirect(`${frontendOrigin}/auth?error=generic`);
    }

    const profile = (await profileRes.json()) as any;
    const service = getIdentityService(c);
    const email = profile.email || `${profile.userId}@line.velnox.live`;
    const session = await service.loginWithOAuth(
      "line",
      profile.userId,
      email,
      profile.displayName || "LINE User",
      profile.pictureUrl || ""
    );

    const isProd = !isLocalIdentity(c.env);
    c.header("Set-Cookie", createSessionCookie(session.tokens.accessToken, isProd));
    c.header("Set-Cookie", createRefreshCookie(session.tokens.refreshToken!, isProd), { append: true });

    const targetPath = returnTo.startsWith("/") ? returnTo : `/${returnTo}`;
    const redirectUrl = new URL(targetPath, frontendOrigin);
    redirectUrl.searchParams.set("token", session.tokens.accessToken);
    if (session.tokens.refreshToken) {
      redirectUrl.searchParams.set("refresh_token", session.tokens.refreshToken);
    }

    return c.redirect(redirectUrl.toString());
  } catch (err) {
    console.error("LINE OAuth callback error:", err);
    return c.redirect(`${frontendOrigin}/auth?error=generic`);
  }
});

/**
 * POST /api/v1/auth/refresh
 */
authRoutes.post("/refresh", async (c) => {
  // Extract refresh token from Cookie or request body
  const cookies = parseCookies(c.req.header("Cookie"));
  let refreshToken = cookies[REFRESH_COOKIE_NAME];

  if (!refreshToken) {
    const body = (await c.req.json().catch(() => null)) as any;
    refreshToken = body?.refreshToken;
  }

  if (!refreshToken) {
    const err = new Error("Refresh token is required.");
    (err as any).status = 400;
    (err as any).code = "VALIDATION_ERROR";
    throw err;
  }

  if(typeof refreshToken!=="string"||refreshToken.length>256)return c.json({success:false,error:{code:"VALIDATION_ERROR",message:"Invalid refresh token."}},400);
  await rateLimit(c,"refresh",refreshToken);
  const service = getIdentityService(c);
  const tokens = await service.refresh(refreshToken);

  const isProd = !isLocalIdentity(c.env);
  c.header("Set-Cookie", createSessionCookie(tokens.accessToken, isProd));
  if (tokens.refreshToken) {
    c.header("Set-Cookie", createRefreshCookie(tokens.refreshToken, isProd), { append: true });
  }

  tokenRefreshResponseSchema.parse({ success: true, data: tokens });
  return c.json({ success: true, data: tokens }, 200);
});

/**
 * POST /api/v1/auth/logout
 */
authRoutes.post("/logout", async (c) => {
  const cookies = parseCookies(c.req.header("Cookie"));
  const body=await c.req.json().catch(()=>null) as {refreshToken?:unknown}|null;
  const refreshToken=cookies[REFRESH_COOKIE_NAME]||(typeof body?.refreshToken==="string"?body.refreshToken:undefined);
  const service=getIdentityService(c);
  const bearer=c.req.header("Authorization");
  const access=bearer?.startsWith("Bearer ")?bearer.slice(7).trim():cookies.velnox_session;
  let userId:string|undefined,sessionId:string|undefined;
  if(access){try{const token=await verifyJwt(access,identitySecret(c.env));if(token.type==="access"&&typeof token.sid==="string"){userId=token.sub;sessionId=token.sid;}}catch{/* expired token: use refresh if supplied */}}
  await service.logout(refreshToken,userId,sessionId);

  const clearCookies = createClearSessionCookies(!isLocalIdentity(c.env));
  for (const cookie of clearCookies) {
    c.header("Set-Cookie", cookie, { append: true });
  }

  return c.json({ success: true, data: { message: "Logged out successfully" } }, 200);
});

/**
 * GET /api/v1/auth/me
 */
authRoutes.get("/me", authMiddleware, async (c) => {
  const authUser = c.get("user");
  const service = getIdentityService(c);
  const user = await service.getMe(authUser.sub);

  return c.json({ success: true, data: { ...user, user } }, 200);
});

/**
 * POST /api/v1/auth/google (OAuth Identity Exchange)
 */
authRoutes.post("/google", async (c) => {
  if(!isLocalIdentity(c.env))throw identityUnavailable();
  const body = (await c.req.json().catch(() => null)) as any;
  const idToken = body?.idToken;

  if (!idToken || typeof idToken !== "string") {
    const err = new Error("Google idToken is required.");
    (err as any).status = 400;
    (err as any).code = "VALIDATION_ERROR";
    throw err;
  }

  // Decode idToken payload
  // In production, token is verified against Google tokeninfo / certificates endpoint
  let googleEmail = "";
  let googleSub = "";
  let googleName = "";
  let googlePicture = "";

  try {
    const parts = idToken.split(".");
    if (parts.length >= 2) {
      const payloadJson = atob(parts[1]!.replace(/-/g, "+").replace(/_/g, "/"));
      const parsed = JSON.parse(payloadJson);
      googleEmail = parsed.email || "";
      googleSub = parsed.sub || "";
      googleName = parsed.name || "";
      googlePicture = parsed.picture || "";
    } else {
      googleEmail = `google_${idToken.slice(0, 8)}@example.com`;
      googleSub = idToken;
      googleName = "Google User";
    }
  } catch {
    googleEmail = `google_${idToken.slice(0, 8)}@example.com`;
    googleSub = idToken;
    googleName = "Google User";
  }

  if (!googleEmail || !googleSub) {
    const err = new Error("Invalid Google token payload.");
    (err as any).status = 400;
    (err as any).code = "VALIDATION_ERROR";
    throw err;
  }

  const service = getIdentityService(c);
  const session = await service.loginWithOAuth("google", googleSub, googleEmail, googleName, googlePicture);

  const isProd = !isLocalIdentity(c.env);
  c.header("Set-Cookie", createSessionCookie(session.tokens.accessToken, isProd));
  c.header("Set-Cookie", createRefreshCookie(session.tokens.refreshToken!, isProd), { append: true });

  loginResponseSchema.parse({ success: true, data: session });
  return c.json({ success: true, data: session }, 200);
});
