import {test} from "node:test";
import assert from "node:assert/strict";
import {primaryDeliveryPreview,primaryPreviewMessage} from "./primary-delivery-preview";
const shopId="00000000-0000-0000-0000-000000000001",offerId="00000000-0000-0000-0000-000000000002";
function valid(){
 return {success:true,data:{method:"buyer_selected_carrier",previewOnly:true,checkoutReady:false,quoteId:null,testOnly:false,currency:"THB",
 subtotal:"200.70",shippingTotal:"30.00",discount:"0.70",total:"230.00",
 shops:[{shopId,shopName:"Local fixture",selectedOfferId:offerId,options:[
  {offerId,carrierName:"Carrier",serviceName:"Service",fee:"30.00",minDays:1,maxDays:3,testOnly:false}]}]}};
}
test("preview accepts exact server-selected totals and no independent price calculation",()=>{
 assert.equal(primaryDeliveryPreview(valid())?.total,"230.00");
 const unselected=valid();Object.assign(unselected.data,{total:null,discount:null,shippingTotal:null});Object.assign(unselected.data.shops[0]!,{selectedOfferId:null});
 assert.equal(primaryDeliveryPreview(unselected)?.total,null);
});
test("preview rejects tests, payable quote IDs, partial totals and unrounded values",()=>{
 for(const bad of [{testOnly:true},{quoteId:"unexpected"},{checkoutReady:true},{total:"230.70"},{total:null}]){
  const x=valid();Object.assign(x.data,bad);assert.equal(primaryDeliveryPreview(x),null);
 }
 const x=valid();x.data.shops[0]!.options[0]!.testOnly=true;assert.equal(primaryDeliveryPreview(x),null);
});
test("unknown options and missing coverage never become a price",()=>{
 const x=valid();x.data.shops[0]!.selectedOfferId=shopId;assert.equal(primaryDeliveryPreview(x),null);
 assert.match(primaryPreviewMessage(422,"NO_DELIVERY_OFFERS"),/ยังไม่มีค่าจัดส่งจริง/);
});

test("opt-in partial review keeps true item subtotal without shipping or payable amount",()=>{
 const x=valid();Object.assign(x.data,{shippingTotal:null,discount:null,total:null});Object.assign(x.data.shops[0],{selectedOfferId:null,options:[],deliveryAvailable:false});
 assert.equal(primaryDeliveryPreview(x,{})?.subtotal,"200.70");
 assert.equal(primaryDeliveryPreview(x,{})?.total,null);
 Object.assign(x.data.shops[0],{deliveryAvailable:true});assert.equal(primaryDeliveryPreview(x),null);
});
test("server total must match selected exact fees and requested carrier",()=>{
 for(const mutation of [{shippingTotal:"0.00"},{discount:"1.70"},{total:"231.00"}]){
 const x=valid();Object.assign(x.data,mutation);assert.equal(primaryDeliveryPreview(x),null);
 }
 assert.equal(primaryDeliveryPreview(valid(),{}),null);
 assert.equal(primaryDeliveryPreview(valid(),{[shopId]:offerId})?.total,"230.00");
});
test("explicit test review requires a simulation marker, isolates all options and cannot be decoded as a real quote",()=>{
 const x=valid();Object.assign(x.data,{testOnly:true,shippingEnvironment:"simulation"});x.data.shops[0]!.options[0]!.testOnly=true;
 assert.equal(primaryDeliveryPreview(x,{[shopId]:offerId},true)?.total,"230.00");
 assert.equal(primaryDeliveryPreview(x),null);
 x.data.shops[0]!.options[0]!.testOnly=false;
 assert.equal(primaryDeliveryPreview(x,undefined,true),null);
 assert.equal(primaryDeliveryPreview(valid(),undefined,true),null);
});
