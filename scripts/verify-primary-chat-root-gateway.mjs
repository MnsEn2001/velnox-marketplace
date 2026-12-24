// Exercise the Git-connected, repository-root Pages functions, not just the app wrapper.
import assert from 'node:assert/strict';
import {onRequest as web} from '../functions/api/auth/[[route]].js';
import {onRequest as mobile} from '../functions/api/mobile-auth/[[route]].js';
const token='1'.repeat(64),id='31000000-0000-4000-8000-000000000001';
const buyer='https://velshop.pages.dev',seller='https://velseller.pages.dev';
const paths=[
 [web,buyer+'/api/auth/provisional/commerce/chat/threads',{Cookie:'velnox_provisional='+token},'web'],
 [web,seller+'/api/auth/provisional-seller/chat/threads',{Cookie:'velnox_provisional_seller='+token},'seller-web'],
 [mobile,buyer+'/api/mobile-auth/provisional/commerce/chat/threads',{Authorization:'Bearer '+token},'mobile'],
];
let calls=0;
for(const [handler,url,headers,surface] of paths){
 headers['X-Velnox-Chat-Owner']=id;
 const binding={fetch:async req=>{calls++;assert.equal(req.url,'https://velnox-identity.internal/api/primary-chat/'+surface+'/threads?cursor='+id);assert.equal(req.headers.get('X-Velnox-Primary-Chat-Gateway'),'1');assert.equal(req.headers.get('X-Velnox-Chat-Owner'),id);return Response.json({success:true,data:{items:[],nextCursor:null}})}};
 const off=await handler({request:new Request(url+'?cursor='+id,{headers}),env:{VELNOX_API:binding,PRIMARY_CHAT_ENABLED:'0'}});
 assert.equal(off.status,503);assert.equal((await off.json()).error.code,'MARKETPLACE_NOT_READY');
 const missing=await handler({request:new Request(url),env:{VELNOX_API:binding,PRIMARY_CHAT_ENABLED:'1'}});
 assert.equal(missing.status,401);
 const noOwner={...headers};delete noOwner['X-Velnox-Chat-Owner'];
 assert.equal((await handler({request:new Request(url,{headers:noOwner}),env:{VELNOX_API:binding,PRIMARY_CHAT_ENABLED:'1'}})).status,400);
 const on=await handler({request:new Request(url+'?cursor='+id,{headers}),env:{VELNOX_API:binding,PRIMARY_CHAT_ENABLED:'1'}});assert.equal(on.status,200);
}
assert.equal(calls,3);
const foreign=await web({request:new Request(buyer+'/api/auth/provisional/commerce/chat/threads/start',{method:'POST',headers:{Cookie:'velnox_provisional='+token,Origin:'https://foreign.example','Content-Type':'application/json'},body:JSON.stringify({shopId:id})}),env:{PRIMARY_CHAT_ENABLED:'1',VELNOX_API:{fetch:()=>{throw Error('unexpected')}}}});
assert.equal(foreign.status,403);
console.log('PASS: Git-connected root Pages buyer, seller and mobile dispatch, disabled/missing session/foreign-origin denial and exact service path');
