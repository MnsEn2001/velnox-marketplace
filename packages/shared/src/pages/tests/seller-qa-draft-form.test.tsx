import {describe,test,expect} from "bun:test";
import {parseDraftFields} from "../seller-qa-draft-validation";
const valid={categoryId:"00000000-0000-4000-8000-00000000abcd",name:"  QA Product  ",description:"  Example  ",price:"129",quantity:"5"};
describe("prelaunch seller draft validation",()=>{
 test("passes whole-baht prices and integer stock without inventing a publication state",()=>{
   expect(parseDraftFields(valid)).toEqual({categoryId:valid.categoryId,name:"QA Product",description:"Example",priceBaht:129,totalQuantity:5});
   expect(parseDraftFields({...valid,quantity:"0"})?.totalQuantity).toBe(0);
 });
 test("rejects decimal, exponent, negative, overflow, empty and invalid IDs",()=>{
   for(const price of ["0","129.5","1e4","-1","100000001","99999999999999999",""])expect(parseDraftFields({...valid,price})).toBeNull();
   for(const quantity of ["-1","1.5","1000001",""])expect(parseDraftFields({...valid,quantity})).toBeNull();
   expect(parseDraftFields({...valid,categoryId:"fake"})).toBeNull();
   expect(parseDraftFields({...valid,name:"   "})).toBeNull();
   expect(parseDraftFields({...valid,description:"a".repeat(4001)})).toBeNull();
 });
});
