import { z } from "@velnox/validation";
import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError, identityUnavailable } from "../../core/security/identity-policy.js";
import { signJwt, verifyJwt, type JwtPayload } from "../../core/security/jwt.js";
import { generateSecureToken, hashToken, verifyPassword } from "../../core/security/password.js";
import { verifyTurnstileToken } from "../../core/security/turnstile.js";
import { requireQaDatabase } from "./qa-database.js";
import { SqlAuthRateLimiter } from "./rate-limiter.js";

const SELLER_ORIGIN = "https://velseller.pages.dev";
const ISSUER = "velnox-seller-prelaunch";
const AUDIENCE = "velseller.pages.dev";
const SESSION_PREFIX = "seller-prelaunch:";
const TTL_SECONDS = 900;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dummyHash = "$pbkdf2-sha256$i=600000$" + "00".repeat(16) + "$" + "00".repeat(32);
const loginSchema = z.object({
  email: z.string().email().max(254).transform(s => s.toLowerCase()),
  password: z.string().min(15).max(128),
  turnstileToken: z.string().min(1).max(2048),
}).strict();

export type SellerPrelaunchConfig = {
  environment?: string;
  enabled?: string;
  allowedEmail?: string;
  databaseMarker?: string;
  jwtSecret?: string;
  rateLimitKey?: string;
  turnstileSecret?: string;
};
type ReadyConfig = Required<SellerPrelaunchConfig>;
type ChallengeVerifier = typeof verifyTurnstileToken;
type LoginRow = { id: string; email: string; password_hash: string | null };
const denied = () => identityError(401, "UNAUTHORIZED", "Invalid seller credentials or unavailable session.");

/**
 * Closed seller pilot candidate. Apply only in a separate private Worker with
 * distinct signing/rate keys, bound to the VelSeller Pages gateway, pointing at
 * the marked prelaunch primary DB with a purpose-limited database role.
 * No routes, provisioning, signup, browser token response or refresh are exposed.
 * The caller must take Origin and client IP from the trusted Pages request.
 */
export class SellerPrelaunchSessionService {
  constructor(
    private readonly db: IDatabaseClient,
    private readonly config: SellerPrelaunchConfig,
    private readonly verifyChallenge: ChallengeVerifier = verifyTurnstileToken,
  ) {}

  private async ready(origin: string | undefined): Promise<ReadyConfig> {
    const c = this.config;
    if (origin !== SELLER_ORIGIN || c.environment !== "qa" || c.enabled !== "1" ||
        !c.allowedEmail || !/^[^\s@]+@(?:[a-z0-9-]+\.)*example\.invalid$/i.test(c.allowedEmail) ||
        c.allowedEmail.length > 254 || c.allowedEmail !== c.allowedEmail.toLowerCase() ||
        !c.databaseMarker || !/^[0-9a-f]{64}$/.test(c.databaseMarker) ||
        !c.jwtSecret || c.jwtSecret.length < 32 || c.jwtSecret === "velnox-default-development-jwt-secret-at-least-32-chars" ||
        !c.rateLimitKey || c.rateLimitKey.length < 32 || c.rateLimitKey === c.jwtSecret ||
        c.jwtSecret === c.databaseMarker || c.rateLimitKey === c.databaseMarker ||
        !c.turnstileSecret || /^[123]x0000/.test(c.turnstileSecret)) throw identityUnavailable();
    await requireQaDatabase({
      ENVIRONMENT: "qa", AUTH_QA_PASSWORD_SIGNUP: "1", AUTH_QA_DB_MARKER: c.databaseMarker,
    }, this.db);
    return c as ReadyConfig;
  }

  async login(origin: string | undefined, clientIp: string | undefined, input: unknown) {
    const c = await this.ready(origin);
    const parsed = loginSchema.safeParse(input);
    if (!parsed.success || !clientIp || clientIp.length > 64) {
      throw identityError(400, "VALIDATION_ERROR", "Invalid seller login.");
    }
    if (!await new SqlAuthRateLimiter(this.db, c.rateLimitKey).consume("login", clientIp, parsed.data.email)) {
      throw identityError(429, "RATE_LIMITED", "Too many sign-in attempts.");
    }
    // Same action name as the original UI; siteverify still pins the distinct
    // VelSeller hostname. A buyer-portal token cannot authenticate a seller.
    if (!await this.verifyChallenge(parsed.data.turnstileToken, c.turnstileSecret, clientIp, origin, "password_login")) {
      throw identityError(403, "FORBIDDEN", "Human verification failed.");
    }
    const eligible = parsed.data.email === c.allowedEmail
      ? await this.db.query<LoginRow>(`
        SELECT u.id,u.email,u.password_hash
        FROM public.users u JOIN public.sellers se ON se.user_id=u.id
        WHERE lower(u.email)=$1 AND u.role='seller' AND u.status='active'
          AND se.verification_status='verified'
          AND EXISTS (SELECT 1 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active')
        LIMIT 1`, [c.allowedEmail])
      : { rows: [] as LoginRow[] };
    const user = eligible.rows[0];
    const good = await verifyPassword(parsed.data.password, user?.password_hash || dummyHash);
    if (!user || !user.password_hash || !good) throw denied();

    // Existing session storage, with a server-only namespaced token hash.
    // No raw refresh token is returned or accepted by this candidate. A regular
    // buyer refresh hash cannot resolve a seller-prelaunch session and vice versa.
    const marker = SESSION_PREFIX + await hashToken(generateSecureToken(32));
    const session = await this.db.query<{ id: string }>(`
      WITH eligible AS (
        SELECT u.id FROM public.users u JOIN public.sellers se ON se.user_id=u.id
        JOIN public.shops sh ON sh.seller_id=se.id
        WHERE u.id=$1 AND lower(u.email)=$2 AND u.password_hash=$3
          AND u.role='seller' AND u.status='active'
          AND se.verification_status='verified' AND sh.status='active'
          AND EXISTS (SELECT 1 FROM public.velnox_qa_environment WHERE marker=$4)
        LIMIT 1 FOR SHARE OF u,se,sh
      )
      INSERT INTO public.refresh_tokens(user_id,token_hash,expires_at)
      SELECT id,$5,NOW()+INTERVAL '15 minutes' FROM eligible RETURNING id
    `, [user.id, c.allowedEmail, user.password_hash, c.databaseMarker, marker]);
    if (session.rowCount !== 1 || !session.rows[0]) throw denied();
    const accessToken = await signJwt({
      sub: user.id, email: user.email, role: "seller", type: "access",
      sid: session.rows[0].id, iss: ISSUER, aud: AUDIENCE,
    }, c.jwtSecret, TTL_SECONDS);
    // Only for the future gateway's secure host-only HttpOnly cookie;
    // never serialize accessToken as part of a browser-facing JSON response.
    return { accessToken, expiresIn: TTL_SECONDS, seller: { id: user.id, role: "seller" as const } };
  }

  async authorize(origin: string | undefined, token: string): Promise<JwtPayload> {
    const c = await this.ready(origin);
    if (!token || token.length > 4096) throw denied();
    let payload: JwtPayload;
    try { payload = await verifyJwt(token, c.jwtSecret); } catch { throw denied(); }
    if (payload.type !== "access" || payload.iss !== ISSUER || payload.aud !== AUDIENCE ||
        payload.role !== "seller" || typeof payload.sid !== "string" || !uuid.test(payload.sid) ||
        !uuid.test(payload.sub)) throw denied();
    const result = await this.db.query<{ id: string; email: string }>(`
      SELECT u.id,u.email FROM public.refresh_tokens rt JOIN public.users u ON u.id=rt.user_id
      JOIN public.sellers se ON se.user_id=u.id
      WHERE rt.id=$1 AND u.id=$2 AND lower(u.email)=$3 AND rt.token_hash LIKE $4
        AND rt.revoked=FALSE AND rt.expires_at>NOW()
        AND u.role='seller' AND u.status='active' AND se.verification_status='verified'
        AND EXISTS (SELECT 1 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active')
        AND EXISTS (SELECT 1 FROM public.velnox_qa_environment WHERE marker=$5)
    `, [payload.sid, payload.sub, c.allowedEmail, SESSION_PREFIX + "%", c.databaseMarker]);
    const user = result.rows[0];
    if (!user) throw denied();
    return { ...payload, sub: user.id, email: user.email, role: "seller" };
  }

  async logout(origin: string | undefined, token: string): Promise<void> {
    const payload = await this.authorize(origin, token);
    await this.db.query(`
      UPDATE public.refresh_tokens SET revoked=TRUE
      WHERE id=$1 AND user_id=$2 AND token_hash LIKE $3
    `, [payload.sid, payload.sub, SESSION_PREFIX + "%"]);
  }
}
