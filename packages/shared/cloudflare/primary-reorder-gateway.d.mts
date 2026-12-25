export function isPrimaryReorderRequest(request:Request):boolean;
export function primaryReorderGateway(context:{request:Request;env:{VELNOX_API?:{fetch(request:Request):Response|Promise<Response>}}}):Promise<Response>;
