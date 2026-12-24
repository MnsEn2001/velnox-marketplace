import {describe,expect,it} from "bun:test";
import {parseTariffs,tariffCreatePayload} from "../CenterPrimaryCarrierTariffs";
const shop={id:"11111111-1111-4111-8111-111111111111",name:"Fixture shop"};
const draft={shopId:shop.id,carrierCode:"carrier-a",serviceCode:"std",carrierName:"Fixture Carrier",serviceName:"Standard",postalPrefix:"10",feeBaht:"30",minDays:"1",maxDays:"3",validUntil:new Date(Date.now()+3600000).toISOString(),sourceReference:"Fixture reference"};
describe("primary carrier tariff controls",()=>{
 it("requires actual shop, reference, confirmation and whole baht",()=>{
  expect(tariffCreatePayload(draft,true,[shop])?.feeBaht).toBe(30);
  expect(tariffCreatePayload(draft,false,[shop])).toBeNull();
  expect(tariffCreatePayload({...draft,feeBaht:"30.5"},true,[shop])).toBeNull();
  expect(tariffCreatePayload({...draft,sourceReference:""},true,[shop])).toBeNull();
  expect(tariffCreatePayload(draft,true,[])).toBeNull();
 });
 it("rejects wrong scope and malformed rates",()=>{
  expect(parseTariffs({scope:"synthetic_prelaunch",shops:[shop],rates:[]})).toBeNull();
  expect(parseTariffs({scope:"primary_marketplace",shops:[shop],rates:[]})).not.toBeNull();
  expect(parseTariffs({scope:"primary_marketplace",shops:[shop],rates:[{feeBaht:1.5}]})).toBeNull();
 });
});
