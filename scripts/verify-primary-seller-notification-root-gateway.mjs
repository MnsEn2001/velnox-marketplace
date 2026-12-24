import assert from 'node:assert/strict';
import {onRequest as root} from '../functions/api/auth/[[route]].js';
import {onRequest as app} from '../apps/velseller/functions/api/auth/[[route]].js';
const site='https://velseller.pages.dev',path='/api/auth/provisional-seller/notifications',token='a'.repeat(64),shop='11111111-1111-4111-8111-111111111111';
let calls=0;const env={VELNOX_API:{fetch:async req=>{
 calls++;assert.equal(req.headers.get('X-Velnox-Primary-Seller-Notification-Gateway'),'1');assert.equal(req.headers.get('X-Velnox-Seller-Notification-Shop'),shop);
 assert.equal(req.headers.get('Cookie'),'velnox_provisional_seller='+token);
 assert.equal(req.url,'https://velnox-identity.internal/api/primary-seller/notifications'+(req.method==='POST'?'/read-all':''));
 return Response.json({success:true,data:{owner:shop,testOnly:false,items:[],updated:true}});
}}};
for(const handler of [root,app]){
 const call=(route,headers={},method='GET',body=undefined)=>handler({request:new Request(site+route,{method,headers,...(body?{body}: {})}),env});
 assert.equal((await call(path)).status,401);
 assert.equal((await call(path,{Cookie:'velnox_provisional_seller='+token})).status,400);
 const headers={Cookie:'velnox_provisional_seller='+token,'X-Velnox-Seller-Notification-Shop':shop};
 assert.equal((await call(path,headers)).status,200);
 assert.equal((await call(path+'/read-all',{...headers,Origin:site,'Content-Type':'application/json'},'POST','{}')).status,200);
 assert.equal((await call(path+'/read-all',{...headers,Origin:'https://velshop.pages.dev','Content-Type':'application/json'},'POST','{}')).status,403);
}
assert.equal(calls,4);
console.log('PASS actual repo-root and app seller notification dispatch, exact internal path, guest and cross-origin denials');
