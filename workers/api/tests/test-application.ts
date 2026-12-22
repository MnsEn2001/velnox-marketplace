// Mock/in-process test repositories must be explicitly selected. The actual
// application defaults to closed when ENVIRONMENT is absent.
import { createApplication as createRaw } from "../src/app.js";
import type { Bindings } from "../src/types.js";
export function createApplication(){
  const app=createRaw();
  const request=app.request.bind(app);
  app.request=((input:Request|string|URL,init?:RequestInit,env?:Bindings,executionCtx?:any)=>
    request(input,init,{ENVIRONMENT:"test",...env},executionCtx)) as typeof app.request;
  return app;
}
export const app=createApplication();
