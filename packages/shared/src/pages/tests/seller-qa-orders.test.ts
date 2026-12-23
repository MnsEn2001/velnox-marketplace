import {test,expect} from "bun:test";
import {parseSellerQaOrders,formatSellerMinor} from "../seller-qa-orders";
const example={id:"test-id",orderNumber:"QA-A",shopId:"shop-a",testOnly:true,currency:"THB",status:"paid",paymentStatus:"paid",totalSatang:"17900",shippingSatang:"5000",itemCount:1,delivery:{carrier:"Buyer choice",service:"Standard",minDays:2,maxDays:4},shippingAddress:"private"};
test("scoped sandbox order projection and exact whole-satang display",()=>{
 const found=parseSellerQaOrders([example],["shop-a"]);expect(found).not.toBeNull();expect(found?.[0]?.totalSatang).toBe("17900");expect(JSON.stringify(found)).not.toContain("private");
 expect(formatSellerMinor("17900")).toBe("179.00");expect(formatSellerMinor("5")).toBe("0.05");
});
test("rejects real, cross-owner, invalid money, and inconsistent delivery payload",()=>{
 expect(parseSellerQaOrders([example],["shop-b"])).toBeNull();
 for(const updates of [{testOnly:false},{totalSatang:"1.29"},{shippingSatang:"99999"},{paymentStatus:"unknown"},{itemCount:1.5},{delivery:{...example.delivery,maxDays:1}}])expect(parseSellerQaOrders([{...example,...updates}],["shop-a"])).toBeNull();
 expect(parseSellerQaOrders([],["shop-a"])).toEqual([]);
});
