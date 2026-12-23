import { test } from "node:test";
import assert from "node:assert/strict";
import { provisionalAvailable, provisionalUser, registrationAccepted } from "../src/lib/provisional-auth";
test("provisional requires affirmative server readiness and CAPTCHA requirement",()=>{
  assert.equal(provisionalAvailable({enabled:true,turnstileRequired:true}),true);
  assert.equal(provisionalAvailable({success:true,data:{enabled:true,turnstileRequired:true}}),true);
  for(const x of [undefined,null,{}, {enabled:true},{enabled:true,turnstileRequired:false},{enabled:"true",turnstileRequired:true},{success:false,data:{enabled:true,turnstileRequired:true}}]) assert.equal(provisionalAvailable(x),false);
});
test("only explicit provisional identities are rendered, no token or normal role",()=>{
  const user={accountId:"synthetic",email:"test@example.invalid",name:"Test",emailVerified:false,scope:"provisional-browse"};
  assert.deepEqual(provisionalUser({success:true,data:{user:{...user,token:"irrelevant",role:"admin"}}}),user);
  for(const x of [undefined,{...user,scope:"customer"},{...user,emailVerified:true},{...user,accountId:undefined}]) assert.equal(provisionalUser({success:true,data:{user:x}}),null);
});
test("registration is only acceptance, never a verified identity or success on HTTP 200",()=>{
  const body={success:true,data:{accepted:true,emailVerified:false}};
  assert.equal(registrationAccepted(202,body),true);
  assert.equal(registrationAccepted(200,body),false);
  assert.equal(registrationAccepted(202,{success:true,data:{accepted:true,emailVerified:true}}),false);
});
