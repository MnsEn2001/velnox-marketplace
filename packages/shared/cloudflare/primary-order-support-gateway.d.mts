export function isPrimaryOrderSupportRequest(request:Request):boolean;
export function primaryOrderSupportGateway(context:{request:Request;env:{VELNOX_API?:{fetch(request:Request):Response|Promise<Response>};PRIMARY_ORDER_READ_ENABLED?:string}}):Promise<Response>;
