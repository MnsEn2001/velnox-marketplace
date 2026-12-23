export function primaryBuyerGateway(context: {
 request: Request;
 env: {VELNOX_API?: {fetch(request: Request): Response | Promise<Response>}};
}): Promise<Response>;
