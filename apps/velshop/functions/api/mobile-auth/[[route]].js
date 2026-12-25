import {isPrimaryPersonalizationRequest,primaryPersonalizationGateway} from "../../../../../packages/shared/cloudflare/primary-personalization-gateway.mjs";
import {isPrimaryReorderRequest,primaryReorderGateway} from "../../../../../packages/shared/cloudflare/primary-reorder-gateway.mjs";
import {isPrimaryCustomerSupportRequest,primaryCustomerSupportGateway} from "../../../../../packages/shared/cloudflare/primary-customer-support-gateway.mjs";
import {isPrimaryOrderSupportRequest,primaryOrderSupportGateway} from "../../../../../packages/shared/cloudflare/primary-order-support-gateway.mjs";
import {primaryTestPurchaseGateway} from "../../../../../packages/shared/cloudflare/primary-test-purchase-gateway.mjs";
import {isPrimaryWishlistRequest,primaryWishlistGateway} from "../../../../../packages/shared/cloudflare/primary-wishlist-gateway.mjs";
import {isPrimaryChatRequest,primaryChatGateway} from "../../../../../packages/shared/cloudflare/primary-chat-gateway.mjs";
import {isPrimaryOrderRequest,primaryOrderGateway} from "../../../../../packages/shared/cloudflare/primary-order-gateway.mjs";
import {primaryCheckoutGateway} from "../../../../../packages/shared/cloudflare/primary-checkout-gateway.mjs";
import {primaryBuyerGateway} from "../../../../../packages/shared/cloudflare/primary-buyer-gateway.mjs";
import {provisionalSandboxGateway} from "../../../../../packages/shared/cloudflare/provisional-sandbox-gateway.mjs";
import {provisionalAuthGateway} from "../../../../../packages/shared/cloudflare/provisional-auth-gateway.mjs";
import {mobileAuthGateway} from "../../../../../packages/shared/cloudflare/mobile-auth-gateway.mjs";
export const onRequest = context => isPrimaryPersonalizationRequest(context.request) ? primaryPersonalizationGateway(context) : isPrimaryReorderRequest(context.request) ? primaryReorderGateway(context) : isPrimaryCustomerSupportRequest(context.request) ? primaryCustomerSupportGateway(context) : isPrimaryOrderSupportRequest(context.request) ? primaryOrderSupportGateway(context) : isPrimaryWishlistRequest(context.request)
  ? primaryWishlistGateway(context) : isPrimaryChatRequest(context.request)
  ? primaryChatGateway(context) : isPrimaryOrderRequest(context.request)
  ? primaryOrderGateway(context) : new URL(context.request.url).pathname.startsWith("/api/mobile-auth/provisional/commerce/checkout/")
  ? primaryCheckoutGateway(context) : new URL(context.request.url).pathname.startsWith("/api/mobile-auth/provisional/commerce/test-purchase/")
  ? primaryTestPurchaseGateway(context) : new URL(context.request.url).pathname.startsWith("/api/mobile-auth/provisional/commerce/")
  ? primaryBuyerGateway(context) : new URL(context.request.url).pathname.startsWith("/api/mobile-auth/provisional/sandbox/")
  ? provisionalSandboxGateway(context)
  : new URL(context.request.url).pathname.startsWith("/api/mobile-auth/provisional/")
  ? provisionalAuthGateway(context) : mobileAuthGateway(context);
