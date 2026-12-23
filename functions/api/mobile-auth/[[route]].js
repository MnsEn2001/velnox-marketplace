// Git-connected Pages uses the repository-root functions directory.
import {mobileAuthGateway} from "../../../packages/shared/cloudflare/mobile-auth-gateway.mjs";
export const onRequest=mobileAuthGateway;
