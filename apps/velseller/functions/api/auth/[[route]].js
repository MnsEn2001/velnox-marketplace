import {isPrimarySocialRequest,primarySocialGateway} from "../../../../../packages/shared/cloudflare/primary-social-gateway.mjs";
import {isPrimaryOrderSupportRequest,primaryOrderSupportGateway} from "../../../../../packages/shared/cloudflare/primary-order-support-gateway.mjs";
import {isPrimarySellerNotificationRequest,primarySellerNotificationGateway} from "../../../../../packages/shared/cloudflare/primary-seller-notifications-gateway.mjs";
import {isPrimarySellerFulfillmentRequest,primarySellerFulfillmentGateway} from "../../../../../packages/shared/cloudflare/primary-seller-fulfillment-gateway.mjs";
import {isPrimaryChatRequest,primaryChatGateway} from "../../../../../packages/shared/cloudflare/primary-chat-gateway.mjs";
import {isPrimaryProductMediaSellerRequest,primaryProductMediaGateway} from "../../../../../packages/shared/cloudflare/primary-product-media-gateway.mjs";
import {isPrimaryOrderRequest,primaryOrderGateway} from "../../../../../packages/shared/cloudflare/primary-order-gateway.mjs";
import {provisionalSellerGateway} from "../../../../../packages/shared/cloudflare/provisional-seller-gateway.mjs";
import { identityGateway } from "../../../../../packages/shared/cloudflare/identity-gateway.mjs";
export const onRequest = context => isPrimarySocialRequest(context.request) ? primarySocialGateway(context) : isPrimaryOrderSupportRequest(context.request) ? primaryOrderSupportGateway(context) : isPrimarySellerNotificationRequest(context.request)
  ? primarySellerNotificationGateway(context) : isPrimarySellerFulfillmentRequest(context.request)
  ? primarySellerFulfillmentGateway(context) : isPrimaryChatRequest(context.request)
  ? primaryChatGateway(context) : isPrimaryProductMediaSellerRequest(context.request)
  ? primaryProductMediaGateway(context) : isPrimaryOrderRequest(context.request)
  ? primaryOrderGateway(context) : new URL(context.request.url).pathname.startsWith("/api/auth/provisional-seller/")
  ? provisionalSellerGateway(context) : identityGateway(context);
