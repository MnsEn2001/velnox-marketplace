export function isBuyerQaCheckoutRoute(path:string):boolean;
export function buyerQaCheckoutGateway(input:{request:Request;binding?:{fetch(request:Request):Promise<Response>}}):Promise<Response>;
