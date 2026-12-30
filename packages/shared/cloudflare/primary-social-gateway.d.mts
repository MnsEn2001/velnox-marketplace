export function isPrimarySocialRequest(request:Request):boolean;
export function primarySocialGateway(context:{request:Request;env:{VELNOX_API?:{fetch(request:Request):Response|Promise<Response>}}}):Promise<Response>;
