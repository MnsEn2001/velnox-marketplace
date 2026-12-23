import {test} from "node:test";import assert from "node:assert/strict";
import {decodeSellerSession,simulatedBalanceAmount} from "../src/lib/provisional-seller";
const shop={id:"test",name:"Sandbox shop",sandboxOnly:true};const balance={currency:"THB",testOnly:true,withdrawable:false,totalSatang:"12345"};const wrap=(data:unknown)=>({success:true,data});
test("explicit sandbox-only seller and exact nonwithdrawing balance",()=>{
 assert.deepEqual(decodeSellerSession(wrap({shop,balance})),{shop,balance:{totalSatang:"12345"}});
 assert.equal(decodeSellerSession(wrap({shop:{...shop,sandboxOnly:false},balance})),null);
 for(const b of [{...balance,withdrawable:true},{...balance,testOnly:false},{...balance,currency:"USD"},{...balance,totalSatang:12345},{...balance,totalSatang:"-1"}])assert.equal(decodeSellerSession(wrap({shop,balance:b}))?.balance,null);
 assert.equal(simulatedBalanceAmount("12345"),"123.45");
 assert.equal(simulatedBalanceAmount("900719925474099300"),"9,007,199,254,740,993.00");
});
