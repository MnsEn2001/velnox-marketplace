import {describe,it,expect} from "bun:test";
import {confirmedCartAdd,cartAddReason} from "../src/lib/cart-add-result";
describe("confirmed primary cart add",()=>{
 const row={id:"line",productId:"product",variantId:"variant",quantity:3,eligible:true};
 const good={success:true,data:{testOnly:false,id:"line",quantity:3,items:[row]}};
 it("requires authoritative requested line, exact variant, eligible state and quantity",()=>{
  expect(confirmedCartAdd(good,"product","variant",2,true)).toBe(true);
  expect(confirmedCartAdd(good,"product",null,2,true)).toBe(false);
  expect(confirmedCartAdd(good,"product","variant",4,true)).toBe(false);
  expect(confirmedCartAdd({...good,data:{...good.data,id:"wrong"}},"product","variant",2,true)).toBe(false);
  expect(confirmedCartAdd({...good,data:{...good.data,items:[{...row,eligible:false}]}},"product","variant",2,true)).toBe(false);
  expect(confirmedCartAdd({...good,data:{...good.data,items:[row,row]}},"product","variant",2,true)).toBe(false);
  expect(confirmedCartAdd({...good,data:{...good.data,testOnly:true}},"product","variant",2,true)).toBe(false);
  expect(confirmedCartAdd({...good,success:false},"product","variant",2,true)).toBe(false);
 });
 it("classifies stock, unavailable product and owner rejection",()=>{
  expect(cartAddReason(409,"STOCK_UNAVAILABLE")).toBe("stock");
  expect(cartAddReason(409,"PRODUCT_UNAVAILABLE")).toBe("product");
  expect(cartAddReason(403,"FORBIDDEN")).toBe("account");
 });
});
