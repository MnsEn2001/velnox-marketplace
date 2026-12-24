export interface KdfHandler { fetch(request:Request):Promise<Response> }
export function createKdfHandler(secret:string|undefined,now?:()=>number):KdfHandler;
declare const handler: KdfHandler;
export default handler;
