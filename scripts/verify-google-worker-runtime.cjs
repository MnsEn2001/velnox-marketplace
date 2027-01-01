// Run with Node after installing the workspace (Wrangler provides Miniflare).
// No real Google credentials, network traffic, database or user data are used.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { transformSync } = require("esbuild");
const { Miniflare } = require("miniflare");
const source = fs.readFileSync(path.join(__dirname,"../workers/api/src/modules/identity/primary-social-provider.ts"),"utf8");
const configPath = path.join(__dirname,"../workers/api/wrangler.jsonc");
const config = JSON.parse(fs.readFileSync(configPath,"utf8"));
const clientId = "fixture.apps.googleusercontent.com";
const nonce = "a".repeat(64);
const verifier = "b".repeat(64);
const now = Date.now();
const iat = Math.floor(now / 1000) - 1;
const pair = crypto.generateKeyPairSync("rsa",{modulusLength:2048});
const jwk = {...pair.publicKey.export({format:"jwk"}),kid:"fixture",alg:"RS256",use:"sig"};
const b64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const unsigned = b64({alg:"RS256",kid:"fixture"}) + "." + b64({iss:"https://accounts.google.com",aud:clientId,nonce,iat,exp:iat+600,sub:"fixture-subject",email:"fixture@example.invalid",email_verified:true,name:"Fixture"});
const token = unsigned + "." + crypto.sign("sha256",Buffer.from(unsigned),pair.privateKey).toString("base64url");
const worker = transformSync(source + `
export default { async fetch() {
  try {
    const result = await exchangePrimarySocial(
      {provider:"google",clientId:${JSON.stringify(clientId)},clientSecret:"fixture-not-a-secret",redirectUri:"https://velshop.pages.dev/api/auth/provisional/social/google/callback"},
      "fixture-code",{nonce:${JSON.stringify(nonce)},verifier:${JSON.stringify(verifier)}},fetch,${now});
    return Response.json({result});
  } catch(error) { return Response.json({code:safeGoogleFailureCode(error)}); }
}};
`,{loader:"ts",format:"esm"}).code;
async function scenario(name, tokenMode, certMode, expected){
 const calls = [];
 const outboundService = async request => {
   const url = request.url;
   calls.push(url);
   if(url==="https://oauth2.googleapis.com/token"){
     assert.equal(request.method,"POST");
     const form=await request.formData();
     assert.equal(form.get("client_secret"),"fixture-not-a-secret");
     assert.equal(form.get("code_verifier"),verifier);
     if(tokenMode==="redirect")return new Response(null,{status:307,headers:{location:"https://unexpected.example.invalid/token"}});
     if(tokenMode==="invalid")return Response.json({error:"invalid_grant"},{status:400});
     return Response.json({id_token:token});
   }
   if(url==="https://www.googleapis.com/oauth2/v3/certs"){
     assert.equal(request.method,"GET");
     if(certMode==="redirect")return new Response(null,{status:302,headers:{location:"https://unexpected.example.invalid/keys"}});
     return Response.json({keys:[jwk]});
   }
   return new Response("unexpected destination",{status:500});
 };
 const mf = new Miniflare({modules:true,compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,outboundService,script:worker});
 try{
   const response = await mf.dispatchFetch("http://localhost/");
   assert.deepEqual(await response.json(),expected);
   assert.deepEqual(calls,tokenMode==="valid"?["https://oauth2.googleapis.com/token","https://www.googleapis.com/oauth2/v3/certs"]:["https://oauth2.googleapis.com/token"]);
   console.log("PASS",name);
 }finally{ await mf.dispose(); }
}
(async()=>{
 await scenario("signed Google ID token verifies on deployed runtime","valid","valid",{result:{provider:"google",subject:"fixture-subject",registration:{email:"fixture@example.invalid",name:"Fixture"}}});
 await scenario("Google token redirect fails closed","redirect",null,{code:"G05"});
 await scenario("Google JWKS redirect fails closed","valid","redirect",{code:"G05"});
 await scenario("documented Google invalid_grant remains distinct","invalid",null,{code:"G04"});
})().catch(error=>{console.error(error);process.exitCode=1});
