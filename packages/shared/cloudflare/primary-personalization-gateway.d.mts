export function isPrimaryPersonalizationRequest(request:Request):boolean;
export function primaryPersonalizationGateway(context:{request:Request;env:{VELNOX_API?:{fetch(request:Request):Response|Promise<Response>}}}):Promise<Response>;
