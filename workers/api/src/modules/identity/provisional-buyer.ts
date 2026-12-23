import type { IDatabaseClient } from "../../core/database/db-client.js";
import type { PasswordHasher } from "../../core/security/password-kdf.js";
import { generateSecureToken, hashToken } from "../../core/security/password.js";

export type ProvisionalSurface = "web" | "mobile" | "seller-web";
const SHA = /^[0-9a-f]{64}$/;
const dummyHash = "$pbkdf2-sha256$i=600000$"+"00".repeat(16)+"$"+"00".repeat(32);
function identityEmail(input: string) {
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Invalid account details");
  return email;
}
function validSurface(value: ProvisionalSurface) {
  if (value !== "web" && value !== "mobile" && value !== "seller-web") throw new Error("Invalid session surface");
}
function validPassword(value: string) {
  if (Array.from(value).length < 8 || value.length > 128 || !/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) throw new Error("Invalid account details");
}

/** Caller must consume durable IP+subject rate limits and verify human challenge before KDF. */
export class ProvisionalBuyerAccounts {
  constructor(private readonly db: IDatabaseClient, private readonly passwords: PasswordHasher, private readonly unknownAccountHash=dummyHash) {}

  async register(input: { email: string; name: string; password: string }) {
    const email = identityEmail(input.email), name = input.name.trim();
    validPassword(input.password);
    if (!name || name.length > 100) throw new Error("Invalid account details");
    const hash = await this.passwords.hashPassword(input.password);
    // Cannot overwrite a current claim. Once expired, reset the public account ID (lease) so
    // prior sessions cannot authenticate and the new account has no old identity.
    await this.db.query(`INSERT INTO velnox_provisional.accounts AS a(email,name,password_hash)
      VALUES($1,$2,$3)
      ON CONFLICT(email) DO UPDATE SET lease_id=gen_random_uuid(),name=excluded.name,
          password_hash=excluded.password_hash,expires_at=excluded.expires_at
      WHERE a.expires_at<=statement_timestamp()`, [email,name,hash]);
    // Never reveal whether an address was already registered. Do not issue a session here.
    return { accepted: true as const, emailVerified: false as const };
  }

  async login(surface: ProvisionalSurface, emailInput: string, password: string) {
    validSurface(surface);
    const email = identityEmail(emailInput);
    if (!password || password.length > 128) throw new Error("Invalid account details");
    const result=await this.db.query<{id:string;lease_id:string;password_hash:string}>(
      `SELECT id,lease_id,password_hash FROM velnox_provisional.accounts
        WHERE email=$1 AND expires_at>statement_timestamp()`, [email]);
    const row=result.rows[0];
    const passwordOk=await this.passwords.verifyPassword(password,row?.password_hash??this.unknownAccountHash);
    if(!row||!passwordOk)return null;
    const token=generateSecureToken(32);
    const issued=await this.db.query(`INSERT INTO velnox_provisional.sessions(token_hash,account_id,lease_id,surface)
      SELECT $1,id,lease_id,$2 FROM velnox_provisional.accounts
      WHERE id=$3 AND lease_id=$4 AND password_hash=$5 AND expires_at>statement_timestamp()
      RETURNING token_hash`,[await hashToken(token),surface,row.id,row.lease_id,row.password_hash]);
    return issued.rows.length===1?token:null;
  }

  async account(surface:ProvisionalSurface,token:string) {
    validSurface(surface);
    if(!SHA.test(token))return null;
    const {rows}=await this.db.query<{accountId:string;email:string;name:string}>(
      `SELECT a.lease_id AS "accountId",a.email,a.name FROM velnox_provisional.sessions s
        JOIN velnox_provisional.accounts a ON a.id=s.account_id AND a.lease_id=s.lease_id
        WHERE s.token_hash=$1 AND s.surface=$2 AND s.expires_at>statement_timestamp()
          AND a.expires_at>statement_timestamp()`,[await hashToken(token),surface]);
    return rows[0]?{...rows[0],emailVerified:false as const,scope:"provisional-browse" as const}:null;
  }

  async logout(surface:ProvisionalSurface,token:string) {
    validSurface(surface);
    if(SHA.test(token))await this.db.query(
      "DELETE FROM velnox_provisional.sessions WHERE token_hash=$1 AND surface=$2",[await hashToken(token),surface]);
  }
}
