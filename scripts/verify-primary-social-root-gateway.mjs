// Exercise deployed repository-root route, not just app wrappers.
import assert from 'node:assert/strict';
import {onRequest as root} from '../functions/api/auth/[[route]].js';
import {onRequest as buyer} from '../apps/velshop/functions/api/auth/[[route]].js';
import {onRequest as seller} from '../apps/velseller/functions/api/auth/[[route]].js';
const shopOrigin='https://velshop.pages.dev', sellerOrigin='https://velseller.pages.dev';
for(const [handler,origin,prefix,surface] of [[root,shopOrigin,'provisional','web'],[buyer,shopOrigin,'provisional','web'],[root,sellerOrigin,'provisional-seller','seller-web'],[seller,sellerOrigin,'provisional-seller','seller-web']]){
 let calls=0;
 const env={VELNOX_API:{fetch:async req=>{
  calls++;assert.equal(req.url,'https://velnox-identity.internal/api/primary-social/'+surface+'/google/status');
  assert.equal(req.headers.get('X-Velnox-Primary-Social-Gateway'),'1');
  assert.equal(req.headers.get('Origin'),origin);
  return Response.json({success:true,data:{enabled:true,linked:false,passwordless:false,canSetPassword:false}});
 }}};
 const url=origin+'/api/auth/'+prefix+'/social/google/status';
 const ok=await handler({request:new Request(url),env});
 assert.equal(ok.status,200);assert.equal((await ok.json()).data.enabled,true);
 assert.equal((await handler({request:new Request(url,{headers:{Origin:'https://example.invalid'}}),env})).status,403);
 assert.equal((await handler({request:new Request('https://velcenter.pages.dev/api/auth/'+prefix+'/social/google/status'),env})).status,404);
 assert.equal((await handler({request:new Request(origin+'/api/auth/'+(prefix==='provisional'?'provisional-seller':'provisional')+'/social/google/status'),env})).status,404);
 assert.equal(calls,1);
}
// Google password setup callback may only be accepted for buyer-web; no new session cookie.
for(const [origin,prefix,status] of [[shopOrigin,'provisional',303],[sellerOrigin,'provisional-seller',503]]){
 const clear='__Host-velnox_social_google=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
 const result=await root({request:new Request(origin+'/api/auth/'+prefix+'/social/google/callback?code=fixture&state=fixture'),env:{VELNOX_API:{fetch:async()=>new Response(null,{status:303,headers:{Location:origin+'/auth?social=password-set'+(origin===sellerOrigin?'&account=1':''),'Set-Cookie':clear}})}}});
 assert.equal(result.status,status);
 if(status===303)assert.equal(result.headers.get('Location'),origin+'/auth?social=password-set');
}
console.log('PASS root and app Google dispatch, canonical surface, foreign-origin denial, buyer-only password callback');
