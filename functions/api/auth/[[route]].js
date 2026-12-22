// The Git-connected Pages build uses a repository-root functions directory.
import {identityGateway} from "../../../packages/shared/cloudflare/identity-gateway.mjs";
export const onRequest=identityGateway;
