import type { AuthSessionData, AuthTokens, AuthUser, LoginInput, RegisterInput } from "@velnox/api-contract";
import { signJwt } from "../../core/security/jwt.js";
import { generateSecureToken, hashToken } from "../../core/security/password.js";
import {nativePasswordHasher,type PasswordHasher} from "../../core/security/password-kdf.js";
import type { IIdentityRepository } from "./identity-repository.js";
import { assertMarketplaceRole } from "../../core/security/identity-policy.js";
import type { UserRecord } from "./types.js";

export class IdentityService {
  constructor(
    private readonly repo: IIdentityRepository,
    private readonly jwtSecret: string,
    private readonly strictMarketplace = false,
    private readonly qaBuyerEmail?:string,
    private readonly passwords:PasswordHasher=nativePasswordHasher,
  ) {}

  private emailEligible(user:UserRecord):boolean {
    return this.qaBuyerEmail ? user.role==="customer" && user.email.toLowerCase()===this.qaBuyerEmail : !!user.email_verified_at;
  }

  private userToAuthUser(user: UserRecord): AuthUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name || null,
      role: user.role === "center_admin" || user.role === "center_superadmin" ? "admin" : (user.role as any),
      avatarUrl: user.avatar_url || null,
      createdAt: Math.floor(new Date(user.created_at).getTime() / 1000),
    };
  }

  private async generateDualTokens(user: UserRecord, oldRefreshHash?: string): Promise<AuthTokens> {
    if (this.strictMarketplace) {
      assertMarketplaceRole(user.role);
      if(!this.emailEligible(user))throw Object.assign(new Error("Invalid email or password."),{status:401,code:"UNAUTHORIZED"});
    }
    const rawRefreshToken=generateSecureToken(32);
    const tokenHash=await hashToken(rawRefreshToken);
    const refreshInput={user_id:user.id,token_hash:tokenHash,expires_at:new Date(Date.now()+7*24*60*60*1000)};
    const record=oldRefreshHash
      ? await this.repo.rotateRefreshToken(oldRefreshHash,refreshInput)
      : await this.repo.createRefreshToken(refreshInput);
    if(!record) {
      const err=new Error("Refresh token is invalid or no longer active.");
      throw Object.assign(err,{status:401,code:"UNAUTHORIZED"});
    }
    const accessToken=await signJwt({
      sub:user.id,email:user.email,role:user.role,name:user.name,type:"access",
      sid:record.id,iss:"velnox-api",aud:"velnox-marketplace",
    },this.jwtSecret,15*60);
    return {accessToken,tokenType:"Bearer",expiresIn:15*60,refreshToken:rawRefreshToken};
  }

  async register(input: RegisterInput): Promise<AuthSessionData> {
    if(this.strictMarketplace)throw Object.assign(new Error("Email verification required."),{status:503,code:"UNAVAILABLE"});
    const existing = await this.repo.findUserByEmail(input.email);
    if (existing) {
      const err = new Error("An account with this email address already exists.");
      (err as any).status = 409;
      (err as any).code = "CONFLICT";
      throw err;
    }

    const passwordHash = await this.passwords.hashPassword(input.password);
    const user = await this.repo.createUser({
      email: input.email,
      name: input.name,
      role: "customer",
      password_hash: passwordHash,
      phone: input.phone,
    });

    // Record local auth identity
    await this.repo.createIdentity({
      user_id: user.id,
      provider: "local",
      provider_user_id: user.email,
      email: user.email,
    });

    const tokens = await this.generateDualTokens(user);

    return {
      user: this.userToAuthUser(user),
      tokens,
    };
  }

  async login(input: LoginInput): Promise<AuthSessionData> {
    const user = await this.repo.findUserByEmail(input.email);
    // Use comparable password work even if the email does not exist; never reveal account state.
    const dummy="$pbkdf2-sha256$i=600000$"+"00".repeat(16)+"$"+"00".repeat(32);
    const stored=user?.password_hash||dummy;
    const isValid=await this.passwords.verifyPassword(input.password,stored);
    if(!user||!user.password_hash||!isValid||user.status!=="active"||(this.strictMarketplace&&!this.emailEligible(user))){
      throw Object.assign(new Error("Invalid email or password."),{status:401,code:"UNAUTHORIZED"});
    }

    const tokens = await this.generateDualTokens(user);

    return {
      user: this.userToAuthUser(user),
      tokens,
    };
  }

  /**
   * Refresh Token Rotation: Revokes existing token and issues fresh pair
   */
  async refresh(rawRefreshToken: string): Promise<AuthTokens> {
    if (!rawRefreshToken || rawRefreshToken.length < 10) {
      const err = new Error("Refresh token is required.");
      (err as any).status = 400;
      (err as any).code = "VALIDATION_ERROR";
      throw err;
    }

    const tokenHash = await hashToken(rawRefreshToken);
    const tokenRecord = await this.repo.findRefreshToken(tokenHash);

    if (!tokenRecord) {
      const err = new Error("Invalid refresh token.");
      (err as any).status = 401;
      (err as any).code = "UNAUTHORIZED";
      throw err;
    }

    if (tokenRecord.revoked) {
      // Possible token theft! Revoke all user refresh tokens for safety
      await this.repo.revokeAllUserRefreshTokens(tokenRecord.user_id);
      const err = new Error("Refresh token has been revoked. All sessions invalidated.");
      (err as any).status = 401;
      (err as any).code = "UNAUTHORIZED";
      throw err;
    }

    const now = new Date();
    if (new Date(tokenRecord.expires_at) < now) {
      const err = new Error("Refresh token has expired.");
      (err as any).status = 401;
      (err as any).code = "UNAUTHORIZED";
      throw err;
    }

    const user = await this.repo.findUserById(tokenRecord.user_id);
    if (!user || user.status !== "active") {
      const err = new Error("User account is inactive or not found.");
      (err as any).status = 401;
      (err as any).code = "UNAUTHORIZED";
      throw err;
    }

    // Issue fresh pair
    return this.generateDualTokens(user,tokenHash);
  }

  async logout(rawRefreshToken?: string, userId?: string, sessionId?: string): Promise<void> {
    if(sessionId&&userId)await this.repo.revokeRefreshTokenById(sessionId,userId);
    if (rawRefreshToken) {
      const tokenHash = await hashToken(rawRefreshToken);
      await this.repo.revokeRefreshToken(tokenHash);
    } else if (userId) {
      await this.repo.revokeAllUserRefreshTokens(userId);
    }
  }

  async getMe(userId: string): Promise<AuthUser> {
    const user = await this.repo.findUserById(userId);
    if (!user) {
      const err = new Error("User not found.");
      (err as any).status = 404;
      (err as any).code = "NOT_FOUND";
      throw err;
    }
    return this.userToAuthUser(user);
  }

  /** Only call with the result of the verified, isolated Google QA resolver. */
  async issueQaGoogleSession(user:UserRecord):Promise<AuthSessionData>{
    if(!this.strictMarketplace||!this.qaBuyerEmail||user.email.toLowerCase()!==this.qaBuyerEmail||
       user.role!=="customer"||user.status!=="active"||!user.email_verified_at||user.password_hash)
      throw Object.assign(new Error("Google account unavailable."),{status:401,code:"UNAUTHORIZED"});
    return {user:this.userToAuthUser(user),tokens:await this.generateDualTokens(user)};
  }

  async loginWithOAuth(
    provider: "google" | "line",
    providerUserId: string,
    email: string,
    name: string = "",
    avatarUrl?: string,
  ): Promise<AuthSessionData> {
    // 1. Check if identity already exists
    let identity = await this.repo.findIdentity(provider, providerUserId);
    let user: UserRecord | null = null;

    if (identity) {
      user = await this.repo.findUserById(identity.user_id);
    } else {
      // Never link an existing identity merely by matching the email.
      user = await this.repo.findUserByEmail(email);
      if(user)throw Object.assign(new Error("Account linking requires explicit verification."),{status:409,code:"CONFLICT"});
      if (!user) {
        // Create new user
        user = await this.repo.createUser({
          email,
          name,
          avatar_url: avatarUrl,
          role: "customer",
        });
      }

      // Link identity
      await this.repo.createIdentity({
        user_id: user.id,
        provider,
        provider_user_id: providerUserId,
        email,
      });
    }

    if (!user || user.status !== "active") {
      const err = new Error("Failed to resolve user account.");
      (err as any).status = 500;
      throw err;
    }

    const tokens = await this.generateDualTokens(user);
    return {
      user: this.userToAuthUser(user),
      tokens,
    };
  }
}
