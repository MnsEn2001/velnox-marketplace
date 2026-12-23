export type AuthReadiness = { passwordLogin: boolean; verifiedSignup: boolean; qaPasswordSignup?: boolean; qaPasswordTurnstileRequired?: boolean; qaGoogleLogin?: boolean };
export const unavailableAuth: AuthReadiness = { passwordLogin: false, verifiedSignup: false };
export function parseAuthReadiness(payload: unknown, firstParty: boolean): AuthReadiness {
  if (!firstParty || !payload || typeof payload !== "object") return unavailableAuth;
  const result = payload as { success?: unknown; data?: { serviceConfigured?: unknown; passwordLogin?: unknown; verifiedSignup?: unknown; qaPasswordSignup?: unknown; qaPasswordTurnstileRequired?: unknown; qaGoogleLogin?: unknown } };
  if (result.success !== true || result.data?.serviceConfigured !== true) return unavailableAuth;
  return { passwordLogin: result.data.passwordLogin === true, verifiedSignup: result.data.verifiedSignup === true, ...(result.data.qaPasswordSignup===true?{qaPasswordSignup:true,qaPasswordTurnstileRequired:result.data.qaPasswordTurnstileRequired!==false}:{}),...(result.data.qaGoogleLogin===true?{qaGoogleLogin:true}:{}) };
}
/** Render controlled translation keys only, without leaking server messages. */
export function credentialErrorKey(status: number, code: unknown, mode: "login" | "register"): string {
  if (status === 404 || status === 405 || status >= 500 || code === "UNAVAILABLE") return "auth.serviceUnavailable";
  if (status === 429 || code === "RATE_LIMITED") return "auth.rateLimited";
  if (mode === "login" && [400,401,403].includes(status)) return "auth.invalidCredentials";
  if (mode === "register" && status === 400) return "auth.registrationInvalid";
  return mode === "login" ? "auth.loginError" : "auth.registerError";
}
export const EMAIL_VERIFICATION_CODE = /^[a-f0-9]{64}$/i;
