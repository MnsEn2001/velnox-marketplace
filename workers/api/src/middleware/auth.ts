import type { MiddlewareHandler } from "hono";
import { parseCookies } from "../core/security/cookies.js";
import { type JwtPayload, verifyJwt } from "../core/security/jwt.js";
import type { Bindings, Variables } from "../types.js";
import { createNeonClient } from "../core/database/db-client.js";
import { SqlIdentityRepository } from "../modules/identity/identity-repository.js";
import type { UserRecord } from "../modules/identity/types.js";
import { identitySecret, isLocalIdentity, isMarketplaceRole, identityError } from "../core/security/identity-policy.js";
import {qaPasswordEmail} from "../modules/identity/qa-database.js";
import { SESSION_COOKIE_NAME } from "@velnox/config";

/**
 * Authentication Middleware: extracts & verifies JWT from Bearer header or Session Cookie
 */
type SessionLookup=(env: Bindings, sid:string, userId:string)=>Promise<UserRecord|null>;
const lookup:SessionLookup=(env,sid,userId)=>new SqlIdentityRepository(createNeonClient(env.DATABASE_URL!,env.ENVIRONMENT),qaPasswordEmail(env)).findActiveSession(sid,userId);
export function createAuthMiddleware(findSession:SessionLookup=lookup):MiddlewareHandler<{Bindings:Bindings;Variables:Variables}> {
  return async(c,next)=>{
    const secret=identitySecret(c.env);
    const authHeader=c.req.header("Authorization");
    const token=authHeader?.startsWith("Bearer ")?authHeader.slice(7).trim():parseCookies(c.req.header("Cookie"))[SESSION_COOKIE_NAME];
    if(!token)throw identityError(401,"UNAUTHORIZED","Authentication required.");
    let payload:JwtPayload;
    try{payload=await verifyJwt(token,secret);}catch{throw identityError(401,"UNAUTHORIZED","Invalid or expired session token.");}
    if(payload.type!=="access")throw identityError(401,"UNAUTHORIZED","Invalid session token.");
    if(!isLocalIdentity(c.env)){
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const sid=payload.sid;
      if(typeof sid!=="string"||!uuid.test(sid)||!uuid.test(payload.sub)||payload.iss!=="velnox-api"||payload.aud!=="velnox-marketplace")
        throw identityError(401,"UNAUTHORIZED","Invalid session token.");
      let user:UserRecord|null;
      try{user=await findSession(c.env,sid,payload.sub);}catch{throw identityError(503,"UNAVAILABLE","Session validation unavailable.");}
      const allowedQaEmail=qaPasswordEmail(c.env);
      const eligible=user&&(allowedQaEmail ? user.role==="customer"&&user.email.toLowerCase()===allowedQaEmail : !!user.email_verified_at);
      if(!user||user.status!=="active"||!eligible||user.role!==payload.role)throw identityError(401,"UNAUTHORIZED","Session no longer active.");
      if(!isMarketplaceRole(user.role))throw identityError(403,"FORBIDDEN","Staff authentication requires MFA.");
      payload={...payload,email:user.email,name:user.name,role:user.role};
    }
    c.set("user",payload);
    await next();
  };
}
export const authMiddleware=createAuthMiddleware();

/**
 * Role-Based Access Control (RBAC) Guard Middleware
 */
export function requireRole(
  ...allowedRoles: Array<"customer" | "seller" | "center_staff" | "center_admin" | "center_superadmin" | "admin" | "owner" | "staff">
): MiddlewareHandler<{ Bindings: Bindings; Variables: Variables }> {
  return async (c, next) => {
    const user = c.get("user");
    if (!user) {
      const err = new Error("Authentication required.");
      (err as any).status = 401;
      (err as any).code = "UNAUTHORIZED";
      throw err;
    }

    const userRole = user.role;
    const hasRole = allowedRoles.includes(userRole as any) ||
      (allowedRoles.includes("admin") && userRole === "owner") ||
      (allowedRoles.includes("admin") && (userRole === "center_admin" || userRole === "center_superadmin"));

    if (!hasRole) {
      const err = new Error(`Forbidden: required role '${allowedRoles.join(", ")}' not granted.`);
      (err as any).status = 403;
      (err as any).code = "FORBIDDEN";
      throw err;
    }

    await next();
  };
}
