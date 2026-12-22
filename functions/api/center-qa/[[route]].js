// No direct network fallback: the private Worker is reachable solely by service binding.
import {centerQaGateway} from "../../../packages/shared/cloudflare/center-qa-gateway.mjs";
export const onRequest=centerQaGateway;
