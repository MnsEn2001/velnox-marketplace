import {test,expect} from "bun:test";
import {checkoutAvailable,checkoutOrder,checkoutQuote} from "../src/lib/primary-checkout";
const id="1b5bd620-713a-44c9-927f-0cf99c1a97ed",offer="cb76edb7-47b3-4bee-8956-b1d27710ce03";
const state={success:true,data:{enabled:true,testOnly:true,paymentEnvironment:"stripe_sandbox",currency:"THB",realRatesAvailable:true}};
test("checkout is explicitly payment sandbox with real rates only",()=>{
 expect(checkoutAvailable(state)).toBe(true);
 for(const x of [{testOnly:false},{realRatesAvailable:false},{enabled:false},{paymentEnvironment:"stripe_live"}])expect(checkoutAvailable({success:true,data:{...state.data,...x}})).toBe(false);
});
test("quote requires real carrier selection and exact amount; order must be owned server response and test only",()=>{
 const data={method:"buyer_selected_carrier",previewOnly:false,checkoutReady:true,quoteId:id,expiresAt:new Date(Date.now()+120000).toISOString(),testOnly:false,paymentTestOnly:true,paymentEnvironment:"stripe_sandbox",currency:"THB",subtotal:"100.00",shippingTotal:"30.00",discount:"0.00",total:"130.00",shops:[{shopId:id,shopName:"Fixture",selectedOfferId:offer,options:[{offerId:offer,carrierName:"Fixture",serviceName:"Standard",fee:"30.00",minDays:1,maxDays:3,testOnly:false}]}]};
 expect(checkoutQuote({success:true,data})?.preview.total).toBe("130.00");
 expect(checkoutQuote({success:true,data:{...data,paymentTestOnly:false}})).toBeNull();
 expect(checkoutQuote({success:true,data:{...data,total:"130.01"}})).toBeNull();
 const order={id,amountSatang:13000,currency:"THB",testOnly:true,paymentEnvironment:"stripe_sandbox",status:"open",checkoutUrl:"https://checkout.stripe.com/c/pay/cs_test_Fixture"};
 expect(checkoutOrder({success:true,data:order})?.checkoutUrl).toBe(order.checkoutUrl);
 for(const delta of [{testOnly:false},{checkoutUrl:"https://checkout.stripe.com.evil.invalid/"},{status:"paid"},{amountSatang:13001}])expect(checkoutOrder({success:true,data:{...order,...delta}})).toBeNull();
});
