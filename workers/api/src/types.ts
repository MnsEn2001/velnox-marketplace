/**
 * Cloudflare Workers Runtime Environment Bindings & Context Variables
 */

import type { JwtPayload } from "./core/security/jwt.js";

export interface Bindings {
  ENVIRONMENT?: string;
  APP_NAME?: string;
  APP_VERSION?: string;
  CORS_ORIGINS?: string;
  DATABASE_URL?: string;
  JWT_SECRET?: string;
  AUTH_PASSWORD_ENABLED?: string;
  AUTH_PASSWORD_KDF_MODE?: "native"|"neon-node";
  AUTH_PASSWORD_KDF_RUNTIME_VERIFIED?: string;
  AUTH_PASSWORD_KDF_URL?: string;
  AUTH_PASSWORD_KDF_BRANCH?: string;
  AUTH_PASSWORD_KDF_SECRET?: string;
  AUTH_RATE_LIMIT_KEY?: string;
  AUTH_EMAIL_FROM?: string;
  AUTH_EMAIL_SIGNUP_ENABLED?: string;
  AUTH_EMAIL_MODE?: string;
  AUTH_QA_EMAIL?: string;
  AUTH_QA_PASSWORD_SIGNUP?: string;
  AUTH_PROVISIONAL_SIGNUP_ENABLED?: string;
  AUTH_PRIMARY_MARKETPLACE_ENABLED?: string;
  PRIMARY_BUYER_CART_ADDRESS_ENABLED?: string;
  PRIMARY_DELIVERY_PREVIEW_ENABLED?: string;
  PRIMARY_SELLER_PRODUCTS_ENABLED?: string;
  AUTH_PROVISIONAL_SELLER_SANDBOX?: string;
  AUTH_PROVISIONAL_SELLER_WEB?: string;
  AUTH_PROVISIONAL_DATABASE_URL?: string;
  PROVISIONAL_SANDBOX_CHECKOUT_ENABLED?: string;
  PROVISIONAL_SANDBOX_DATABASE_URL?: string;
  PROVISIONAL_SANDBOX_STRIPE_KEY?: string;
  PROVISIONAL_SANDBOX_STRIPE_ACCOUNT?: string;
  PROVISIONAL_SANDBOX_STRIPE_METHOD_CONFIG?: string;
  PROVISIONAL_SANDBOX_STRIPE_WEBHOOK_SECRET?: string;
  AUTH_PROVISIONAL_KDF_MODE?: "pbkdf2"|"pgcrypto-bcrypt12";
  AUTH_PROVISIONAL_PASSWORD_PEPPER?: string;
  AUTH_QA_PROFILE_ENABLED?: string;
  AUTH_QA_GOOGLE_ENABLED?: string;
  AUTH_QA_DB_MARKER?: string;
  RESEND_TEST_API_KEY?: string;
  AUTH_EMAIL?: {send(message:{to:string;from:string;subject:string;text:string}):Promise<unknown>};
  TURNSTILE_SECRET_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  LINE_CHANNEL_ID?: string;
  LINE_CHANNEL_SECRET?: string;
  LINE_REDIRECT_URI?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
  STRIPE_MODE?: string;
  BUYER_QA_CHECKOUT_ENABLED?: string;
  BUYER_QA_DELIVERY_ENABLED?: string;
  BUYER_QA_CART_ADDRESS_ENABLED?: string;
  BUYER_QA_MOBILE_AUTH_ENABLED?: string;
  BUYER_QA_MOBILE_BROWSER_ENABLED?: string;
  BUYER_QA_MOBILE_TURNSTILE_REQUIRED?: string;
  BUYER_QA_WEB_TURNSTILE_REQUIRED?: string;
  BUYER_QA_STRIPE_READY?: string;
  STRIPE_QA_PAYMENT_METHOD_CONFIG?: string;
  PRIMARY_BUYER_PROFILE_ENABLED?: string;
  PRIMARY_PROFILE_BUCKET?: R2Bucket;
  R2_BUCKET?: R2Bucket;
  R2_PUBLIC_URL_PREFIX?: string;
  REALTIME_HUB?: DurableObjectNamespace;
  NOTIFICATIONS_QUEUE?: Queue<any>;
}

export interface Variables {
  requestId: string;
  startTime: number;
  user: JwtPayload;
}
