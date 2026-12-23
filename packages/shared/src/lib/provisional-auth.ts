// Provisional browser identity is deliberately NOT a Velnox customer/JWT.
export const provisionalPrefix = "/api/auth/provisional";
export function provisionalAvailable(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const outer = payload as Record<string, unknown>;
  if ("success" in outer && outer.success !== true) return false;
  const body = outer.success === true ? outer.data : outer;
  if (!body || typeof body !== "object") return false;
  const data = body as Record<string, unknown>;
  return data.enabled === true && data.turnstileRequired === true;
}
export type ProvisionalUser = {accountId:string;email:string;name:string;emailVerified:false;scope:"provisional-browse"};
export function provisionalUser(payload: unknown): ProvisionalUser | null {
  const envelope = payload as {success?:unknown;data?:{user?:Partial<ProvisionalUser>}} | null;
  const user = envelope?.data?.user;
  if (envelope?.success !== true || !user || typeof user.accountId !== "string" || !user.accountId ||
      typeof user.email !== "string" || typeof user.name !== "string" || user.emailVerified !== false ||
      user.scope !== "provisional-browse") return null;
  // Copy only the explicitly allowed public fields, never token/role metadata.
  return {accountId:user.accountId,email:user.email,name:user.name,emailVerified:false,scope:"provisional-browse"};
}
export function registrationAccepted(status:number,payload:unknown):boolean {
  const x = payload as {success?:unknown;data?:{accepted?:unknown;emailVerified?:unknown}} | null;
  return status===202 && x?.success===true && x.data?.accepted===true && x.data.emailVerified===false;
}
