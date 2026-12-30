import {primaryPersonalizationRoutes} from "./routes/primary-personalization.js";
import {primaryReorderRoutes} from "./routes/primary-reorder.js";
import {primaryCustomerSupportRoutes} from "./routes/primary-customer-support.js";
import {primaryOrderSupportRoutes} from "./routes/primary-order-support.js";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import {qaPasswordEmail,requireQaDatabase} from "./modules/identity/qa-database.js";
import {qaGoogleConfig} from "./modules/identity/qa-google.js";
import {createNeonClient} from "./core/database/db-client.js";
import { isLocalIdentity, isTrustedAuthOrigin } from "./core/security/identity-policy.js";
import { errorHandler, notFoundHandler } from "./middleware/error.js";
import { healthRoutes } from "./routes/health.js";
import {buyerMobileAuthRoutes} from "./routes/buyer-mobile-auth.js";
import {buyerQaCartAddressRoutes} from "./routes/buyer-qa-cart-address.js";
import {buyerQaDeliveryRoutes} from "./routes/buyer-qa-delivery.js";
import {buyerQaCheckoutRoutes} from "./routes/buyer-qa-checkout.js";
import { buyerQaProfileRoutes } from "./routes/buyer-qa-profile.js";
import { authRoutes } from "./routes/auth.js";
import { primaryProductMediaRoutes } from "./routes/primary-product-media.js";
import { primarySellerNotificationRoutes } from "./routes/primary-seller-notifications.js";
import { primarySellerProductRoutes } from "./routes/primary-seller-products.js";
import { primarySellerFulfillmentRoutes } from "./routes/primary-seller-fulfillment.js";
import { primaryBuyerProfileRoutes } from "./routes/primary-buyer-profile.js";
import { primaryWishlistRoutes } from "./routes/primary-wishlist.js";
import { primaryChatRoutes } from "./routes/primary-chat.js";
import { primaryOrderReadRoutes } from "./routes/primary-order-reads.js";
import { primaryTestPurchaseRoutes } from "./routes/primary-test-purchase.js";
import { primaryCheckoutRoutes } from "./routes/primary-checkout.js";
import { primaryDeliveryPreviewRoutes } from "./routes/primary-delivery-preview.js";
import { primaryBuyerNotificationsRoutes } from "./routes/primary-buyer-notifications.js";
import { primaryBuyerCartAddressRoutes } from "./routes/primary-buyer-cart-address.js";
import { provisionalSellerPortal } from "./routes/provisional-seller-portal.js";
import { provisionalSandboxRoutes } from "./routes/provisional-sandbox-checkout.js";
import { primarySocialRoutes } from "./routes/primary-social.js";
import { provisionalAuthRoutes } from "./routes/provisional-auth.js";
import { catalogRoutes } from "./routes/catalog.js";
import { sellerRoutes } from "./routes/seller.js";
import { mediaRoutes } from "./routes/media.js";
import { cartRoutes } from "./routes/cart.js";
import { orderRoutes } from "./routes/orders.js";
import { paymentRoutes } from "./routes/payments.js";
import { realtimeRoutes, handleWebSocketRequest } from "./routes/realtime.js";
import { chatRoutes } from "./routes/chat.js";
import { adminRoutes } from "./routes/admin.js";
import { customerRoutes } from "./routes/customer.js";
import type { Bindings, Variables } from "./types.js";

export function createApplication() {
  const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

  // Request ID and timing tracking
  app.use("*", async (c, next) => {
    c.set("requestId", crypto.randomUUID());
    c.set("startTime", Date.now());
    await next();
    const duration = Date.now() - c.get("startTime");
    c.header("X-Request-Id", c.get("requestId"));
    c.header("X-Response-Time", `${duration}ms`);
  });

  // Production legacy Worker is an auth-only candidate, never a shortcut to unverified commerce/admin routes.
  app.use("*", async(c,next)=>{
    const local=isLocalIdentity(c.env);
    const origin=c.req.header("Origin");
    if(origin&&!isTrustedAuthOrigin(origin,c.env))return c.json({success:false,error:{code:"FORBIDDEN",message:"Origin is not allowed."}},403);
    if(!local){
      const path=c.req.path;
      const health=/^\/(?:api\/(?:v1\/)?)?health(?:\/(?:live|ready))?$/.test(path);
      const google=!!qaGoogleConfig(c.env)&&/^\/api\/auth\/google\/(?:start|callback)$/.test(path);
      const auth=google||/^\/(?:api\/(?:v1\/)?)?auth\/(?:register|password-register|login|password-login|email\/start|email\/complete|refresh|logout|me|status)$/.test(path);
      const buyerProfile=c.env?.AUTH_QA_PROFILE_ENABLED==="1"&&/^\/api\/buyer-qa\/(?:profile|upload\/(?:avatar|cover)|media\/[a-f0-9-]{36})$/.test(path);
      const buyerCheckout=c.env?.BUYER_QA_CHECKOUT_ENABLED==="1"&&/^\/api\/buyer-qa\/(?:status|checkout(?:\/[a-f0-9-]{36})?|stripe\/webhook)$/.test(path);
      const buyerDelivery=c.env?.BUYER_QA_DELIVERY_ENABLED==="1"&&path==="/api/buyer-qa/shipping/quote"&&c.req.method==="POST";
      const buyerCartAddress=c.env?.BUYER_QA_CART_ADDRESS_ENABLED==="1"&&/^\/api\/buyer-qa\/(?:cart|cart\/(?:add|remove|item\/[a-f0-9-]{36})|addresses(?:\/(?:create|[a-f0-9-]{36}))?)$/.test(path);
      const buyerMobile=c.env?.BUYER_QA_MOBILE_AUTH_ENABLED==="1"&&/^\/api\/mobile-auth\/(?:status|login|register|authorize|exchange|me|refresh|logout)$/.test(path);
      const social=c.env?.AUTH_PRIMARY_SOCIAL_ENABLED==="1"&&/^\/api\/primary-social\/(?:web|seller-web)\/(?:google|line)\/(?:status|start|callback)$/.test(path);
      const provisional=c.env?.AUTH_PROVISIONAL_SIGNUP_ENABLED==="1"&&/^\/api\/provisional-auth\/(?:web|mobile)\/(?:status|register|login|me|logout|seller|seller-enroll|change-password|session-summary|revoke-other-sessions)$/.test(path);
      const provisionalSeller=c.env?.AUTH_PROVISIONAL_SELLER_WEB==="1"&&/^\/api\/provisional-seller\/(?:status|login|me|logout)$/.test(path);
      const provisionalSandbox=c.env?.PROVISIONAL_SANDBOX_CHECKOUT_ENABLED==="1"&&/^\/api\/provisional-sandbox\/(?:stripe\/webhook|(?:web|mobile)\/(?:status|cart|delivery|quote|start|order))$/.test(path);
      const primaryProfile=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_BUYER_PROFILE_ENABLED==="1"&&/^\/api\/primary-buyer\/(?:web|mobile)\/(?:profile|upload\/(?:avatar|cover)|media\/[a-f0-9-]{36})$/.test(path);
      const primaryBuyer=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_BUYER_CART_ADDRESS_ENABLED==="1"&&/^\/api\/primary-buyer\/(?:web|mobile)\/(?:cart(?:\/(?:add|remove|item\/[a-f0-9-]{36}))?|addresses(?:\/(?:create|[a-f0-9-]{36}))?)$/.test(path);
      const primarySellerFulfillment=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_SELLER_FULFILLMENT_ENABLED==="1"&&/^\/api\/primary-seller-fulfillment\/shops\/[a-f0-9-]{36}\/(?:origin|products\/[a-f0-9-]{36}\/parcel)$/.test(path);
      const primarySeller=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_SELLER_PRODUCTS_ENABLED==="1"&&/^\/api\/primary-seller\/(?:categories|products(?:\/[a-f0-9-]{36}\/(?:stock|details|variants|submit-review))?|shops\/[a-f0-9-]{36}\/(?:drafts|profile))$/.test(path);
      const buyerNotifications=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_BUYER_CART_ADDRESS_ENABLED==="1"&&c.env?.PRIMARY_BUYER_NOTIFICATIONS_ENABLED!=="0"&&/^\/api\/primary-buyer\/(?:web|mobile)\/notifications(?:\/(?:read|dismiss|read-all|dismiss-all))?$/.test(path);
      const sellerNotifications=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.AUTH_PROVISIONAL_SELLER_WEB==="1"&&c.env?.PRIMARY_ORDER_READ_ENABLED==="1"&&/^\/api\/primary-seller\/notifications(?:\/(?:read|dismiss|read-all|dismiss-all))?$/.test(path);
      const primaryDelivery=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_DELIVERY_PREVIEW_ENABLED==="1"&&/^\/api\/primary-delivery\/(?:web|mobile)\/shipping\/(?:quote|review|test-review)$/.test(path);
      const primaryProductMedia=(c.env?.PRIMARY_PRODUCT_MEDIA_ENABLED==="1"&&/^\/api\/primary-product-media\/seller\/[a-f0-9-]{36}(?:\/[a-f0-9-]{36}(?:\/primary)?)?$/.test(path))||(c.env?.PRIMARY_PUBLIC_PRODUCT_MEDIA_ENABLED==="1"&&/^\/api\/primary-product-media\/public\/[a-f0-9-]{36}$/.test(path));
      const primaryWishlist=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_WISHLIST_ENABLED==="1"&&/^\/api\/primary-wishlist\/(?:web|mobile)\/items(?:\/(?:state|[a-f0-9-]{36}))?$/.test(path);
      const primaryChat=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_CHAT_ENABLED==="1"&&/^\/api\/primary-chat\/(?:web|mobile|seller-web)\/threads(?:\/(?:start|[a-f0-9-]{36}\/messages))?$/.test(path);
      const primaryPersonalization=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&/^\/api\/primary-personalization\/(?:web|mobile)\/preferences$/.test(path);
      const primaryReorder=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_ORDER_READ_ENABLED==="1"&&c.env?.PRIMARY_BUYER_CART_ADDRESS_ENABLED==="1"&&/^\/api\/primary-reorder\/(?:web|mobile)\/order$/.test(path);
      const primaryCustomerSupport=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&/^\/api\/primary-customer-support\/(?:web|mobile)\/tickets$/.test(path);
      const primarySupport=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_ORDER_READ_ENABLED==="1"&&/^\/api\/primary-order-support\/(?:web|mobile|seller-web)\/order-support\/[a-f0-9-]{36}$/.test(path);
      const primaryOrderReads=c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_ORDER_READ_ENABLED==="1"&&/^\/api\/primary-orders\/(?:web|mobile|seller-web)\/(?:orders(?:\/[a-f0-9-]{36})?|order-credits)$/.test(path);
      const primaryCheckout=c.env?.PRIMARY_CHECKOUT_RECONCILE_ENABLED==="1"&&
        (/^\/api\/primary-checkout\/(?:stripe\/webhook|(?:web|mobile)\/order)$/.test(path)||
         c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_CHECKOUT_ENABLED==="1"&&/^\/api\/primary-checkout\/(?:web|mobile)\/(?:status|quote|start)$/.test(path));
      const testPurchase=c.env?.PRIMARY_TEST_PURCHASE_RECONCILE_ENABLED==="1"&&
        (/^\/api\/primary-test-purchase\/(?:stripe\/webhook|(?:web|mobile)\/receipt)$/.test(path)||
         c.env?.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&c.env?.PRIMARY_TEST_PURCHASE_ENABLED==="1"&&/^\/api\/primary-test-purchase\/(?:web|mobile)\/(?:status|issue|start)$/.test(path));
      if(!social&&!primaryPersonalization&&!primaryReorder&&!primaryCustomerSupport&&!primarySupport&&!buyerNotifications&&!sellerNotifications&&!testPurchase&&!health&&!auth&&!primaryProductMedia&&!primaryWishlist&&!primaryChat&&!primaryOrderReads&&!primaryCheckout&&!primaryDelivery&&!primarySellerFulfillment&&!primarySeller&&!primaryProfile&&!primaryBuyer&&!provisionalSeller&&!provisionalSandbox&&!provisional&&!buyerMobile&&!buyerProfile&&!buyerCheckout&&!buyerDelivery&&!buyerCartAddress)return c.json({success:false,error:{code:"UNAVAILABLE",message:"This route is not enabled."}},503);
      if(auth&&!["GET","OPTIONS"].includes(c.req.method)&&!origin)
        return c.json({success:false,error:{code:"FORBIDDEN",message:"Trusted origin is required."}},403);
      if(auth&&c.req.method!=="OPTIONS")c.header("Cache-Control","no-store");

    }
    const allowed=cors({
      origin:(value)=>isTrustedAuthOrigin(value,c.env)?value:null,
      allowMethods:["GET","POST","PUT","PATCH","DELETE","OPTIONS"],
      allowHeaders:["Content-Type","Authorization","X-Requested-With","Idempotency-Key","stripe-signature"],
      exposeHeaders:["X-Request-Id","X-Response-Time"],credentials:true,maxAge:600,
    });
    return allowed(c,next);
  });

  app.use("*", async(c,next)=>{
    if(!isLocalIdentity(c.env)&&/\/auth\//.test(c.req.path)&&!["GET","OPTIONS"].includes(c.req.method)){
      return bodyLimit({maxSize:16*1024,onError:ctx=>ctx.json({success:false,error:{code:"PAYLOAD_TOO_LARGE",message:"Request is too large."}},413)})(c,next);
    }
    return next();
  });

  // A shared-sender QA deployment cannot read or change a production account even if
  // its DB URL is accidentally misconfigured. The exact marker exists only on the test branch.
  app.use("*",async(c,next)=>{
    if((c.env?.AUTH_EMAIL_MODE==="resend-test"||c.env?.AUTH_QA_PASSWORD_SIGNUP==="1")&&/\/auth\//.test(c.req.path)&&!c.req.path.endsWith("/status")&&c.req.method!=="OPTIONS"){
      if(c.env.AUTH_QA_PASSWORD_SIGNUP==="1"&&(!qaPasswordEmail(c.env)||c.req.header("Origin")!=="https://velshop.pages.dev"))return c.json({success:false,error:{code:"UNAVAILABLE",message:"QA identity not configured."}},503);
      if(!c.env.DATABASE_URL)return c.json({success:false,error:{code:"UNAVAILABLE",message:"QA database not configured."}},503);
      try{await requireQaDatabase(c.env,createNeonClient(c.env.DATABASE_URL,c.env.ENVIRONMENT));}
      catch{return c.json({success:false,error:{code:"UNAVAILABLE",message:"QA database not configured."}},503);}
    }
    return next();
  });

  // Register Global Error & 404 Handlers
  app.onError(errorHandler);
  app.notFound(notFoundHandler);

  // Mount Health Routes
  app.route("/", healthRoutes);

  // Mount Realtime WebSockets & Coordination
  app.get("/ws", handleWebSocketRequest);
  app.get("/api/ws", handleWebSocketRequest);
  app.route("/ws", realtimeRoutes);
  app.route("/api/v1/realtime", realtimeRoutes);
  app.route("/api/realtime", realtimeRoutes);

  // Mount Version 1 Routes
  app.route("/api/v1/health", healthRoutes);
  app.route("/api/v1/auth", authRoutes);
  app.route("/api/v1/catalog", catalogRoutes);
  app.route("/api/v1/seller", sellerRoutes);
  app.route("/api/v1/media", mediaRoutes);
  app.route("/api/v1/upload", mediaRoutes);
  app.route("/api/v1/cart", cartRoutes);
  app.route("/api/v1/orders", orderRoutes);
  app.route("/api/v1/payments", paymentRoutes);
  app.route("/api/v1/stripe", paymentRoutes);
  app.route("/api/v1/admin", adminRoutes);
  app.route("/api/v1/customer", customerRoutes);
  app.route("/api/v1", chatRoutes);
  app.route("/api/v1", catalogRoutes);

  // Mount Unversioned /api Aliases for Full Frontend & Legacy Client Compatibility
  app.route("/api/health", healthRoutes);
  app.route("/api/auth", authRoutes);
  app.route("/api/mobile-auth",buyerMobileAuthRoutes);
  app.route("/api/primary-social",primarySocialRoutes);
  app.route("/api/provisional-auth",provisionalAuthRoutes);
  app.route("/api/primary-seller",primarySellerNotificationRoutes);
  app.route("/api/primary-seller",primarySellerProductRoutes);
  app.route("/api/primary-seller-fulfillment",primarySellerFulfillmentRoutes);
  app.route("/api/primary-delivery",primaryDeliveryPreviewRoutes);
  app.route("/api/primary-product-media",primaryProductMediaRoutes);
  app.route("/api/primary-orders",primaryOrderReadRoutes);
  app.route("/api/primary-personalization",primaryPersonalizationRoutes);
  app.route("/api/primary-reorder",primaryReorderRoutes);
  app.route("/api/primary-customer-support",primaryCustomerSupportRoutes);
  app.route("/api/primary-order-support",primaryOrderSupportRoutes);
  app.route("/api/primary-chat",primaryChatRoutes);
  app.route("/api/primary-wishlist",primaryWishlistRoutes);
  app.route("/api/primary-checkout",primaryCheckoutRoutes);
  app.route("/api/primary-test-purchase",primaryTestPurchaseRoutes);
  app.route("/api/primary-buyer",primaryBuyerNotificationsRoutes);
  app.route("/api/primary-buyer",primaryBuyerCartAddressRoutes);
  app.route("/api/primary-buyer",primaryBuyerProfileRoutes);
  app.route("/api/provisional-sandbox",provisionalSandboxRoutes);
  app.route("/api/provisional-seller",provisionalSellerPortal);
  app.route("/api/buyer-qa",buyerQaProfileRoutes);
  app.route("/api/buyer-qa",buyerQaCartAddressRoutes);
  app.route("/api/buyer-qa",buyerQaDeliveryRoutes);
  app.route("/api/buyer-qa",buyerQaCheckoutRoutes);
  app.route("/auth", authRoutes);
  app.route("/api/catalog", catalogRoutes);
  app.route("/api/seller", sellerRoutes);
  app.route("/api/media", mediaRoutes);
  app.route("/api/upload", mediaRoutes);
  app.route("/upload", mediaRoutes);
  app.route("/api/seller/evidence", mediaRoutes);
  app.route("/api/cart", cartRoutes);
  app.route("/api/orders", orderRoutes);
  app.route("/api/payments", paymentRoutes);
  app.route("/api/stripe", paymentRoutes);
  app.route("/stripe", paymentRoutes);
  app.route("/api/customer", customerRoutes);
  app.route("/customer", customerRoutes);
  app.route("/api/admin", adminRoutes);
  app.route("/admin", adminRoutes);
  app.route("/api", chatRoutes);
  app.route("/", chatRoutes);
  app.route("/api", catalogRoutes);

  // Market Insights (Privacy-safe aggregate interest for Center)
  const insightsHandler = (c: any) => {
    return c.json({
      success: true,
      data: {
        topSearches: [],
        topCategories: [],
        popularProducts: [],
        eventCount: 0,
        windowDays: 7,
      },
    });
  };
  app.get("/api/memory/insights", insightsHandler);
  app.get("/memory/insights", insightsHandler);
  app.get("/api/v1/memory/insights", insightsHandler);

  // Default root index endpoint
  app.get("/", (c) => {
    return c.json({
      name: c.env?.APP_NAME || "Velnox Marketplace API",
      version: c.env?.APP_VERSION || "3.0.0",
      runtime: "cloudflare-workers",
      docs: "https://api.velnox.live/api/v1/docs",
      health: "https://api.velnox.live/health",
    });
  });

  return app;
}

export const app = createApplication();
