import type { Bindings } from "../../types.js";

export const AUTH_ORIGINS = new Set([
  "https://velshop.pages.dev",
  "https://velseller.pages.dev",
  "https://velcenter.pages.dev",
]);
const DEV_SECRET = "velnox-default-development-jwt-secret-at-least-32-chars";
export const isLocalIdentity = (env?: Bindings) => env?.ENVIRONMENT === "test" || env?.ENVIRONMENT === "development";
export function identityError(status: number, code: string, message: string) {
  return Object.assign(new Error(message), { status, code });
}
export function identitySecret(env?: Bindings): string {
  const secret = env?.JWT_SECRET;
  if (isLocalIdentity(env)) return secret || DEV_SECRET;
  if (!secret || secret.length < 32 || secret === DEV_SECRET || !env?.DATABASE_URL || env.AUTH_PASSWORD_ENABLED !== "1") {
    throw identityError(503, "UNAVAILABLE", "Authentication is not configured.");
  }
  return secret;
}
export const isMarketplaceRole = (role: string) => role === "customer" || role === "seller";
export function assertMarketplaceRole(role: string) {
  if (!isMarketplaceRole(role)) throw identityError(403, "FORBIDDEN", "Staff authentication requires the separate verified MFA flow.");
}
export const identityUnavailable = () => identityError(503, "UNAVAILABLE", "This authentication flow is not enabled.");
export function isTrustedAuthOrigin(origin: string | undefined, env?: Bindings) {
  if (!origin) return false;
  return AUTH_ORIGINS.has(origin) || (isLocalIdentity(env) && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
}
