import {buyerQaProfileGateway} from "../../../packages/shared/cloudflare/buyer-qa-profile-gateway.mjs";
import {buyerQaCheckoutGateway,isBuyerQaCheckoutRoute} from "../../../packages/shared/cloudflare/buyer-qa-checkout-gateway.mjs";
export const onRequest=context=>isBuyerQaCheckoutRoute(new URL(context.request.url).pathname)
  ?buyerQaCheckoutGateway({request:context.request,binding:context.env.VELNOX_API})
  :buyerQaProfileGateway(context);
