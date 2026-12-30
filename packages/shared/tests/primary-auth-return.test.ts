import {test,expect} from "bun:test";
import {safePrimaryBuyerReturn as safe} from "../src/lib/primary-auth-return";
test("buyer authentication return is restricted to known internal routes",()=>{
 for(const value of [null,"//evil.invalid/x","/\\evil.invalid","/api/auth/provisional/me","/auth?returnTo=/","/products/..","/products%2f../profile","https://velshop.pages.dev/products","/orders/abc/pay","/products/../../cart","/\nproducts"])
  expect(safe(value)).toBeNull();
 expect(safe("/orders/abc/tracking")).toBe("/orders/abc/tracking");
 expect(safe("/shops/de000000-0000-4000-8000-000000000300#foo")).toBe("/shops/de000000-0000-4000-8000-000000000300");
});
test("preserve only bounded market filters and strip payment callback or private query values",()=>{
 expect(safe("/products?q=hello&sort=newest&token=secret")).toBe("/products?q=hello&sort=newest");
 expect(safe("/cart?session_id=secret")).toBe("/cart");
 expect(safe("/checkout")).toBe("/cart");
 expect(safe("/checkout?session_id=cs_test_unsafe")).toBe("/cart");
 const batch="46000000-0000-4000-8000-000000000001";
 expect(safe("/checkout/return?batchId="+batch+"&session_id=cs_test_hidden")).toBe("/checkout/return?batchId="+batch);
 expect(safe("/checkout/return?testBatchId="+batch)).toBe("/checkout/return?testBatchId="+batch);
 expect(safe("/checkout/return?batchId="+batch+"&testBatchId="+batch)).toBe("/orders");
 expect(safe("/checkout/return")).toBe("/orders");
 expect(safe("/checkout/return?batchId=bad")).toBe("/orders");
 expect(safe("/products?q=one&q=two&min=100")).toBe("/products?q=one&min=100");
 expect(safe("/products?q="+"a".repeat(251))).toBe("/products");
});
