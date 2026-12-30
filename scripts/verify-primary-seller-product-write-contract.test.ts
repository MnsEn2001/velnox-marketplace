import {describe,expect,test} from "bun:test";
import {confirmsProductWrite,definiteProductRejection,productWriteKind,type ProductWriteExpectation} from "../apps/velseller/src/lib/primary-seller-product-write";
import {product,type Product} from "../apps/velseller/src/lib/primary-seller-products";

const id=(n:number)=>"99000000-0000-4000-8000-"+String(n).padStart(12,"0");
const owner=id(1),itemId=id(2),categoryId=id(3),variantId=id(4),newVariantId=id(5);
const row:Product={id:itemId,shopId:owner,name:"Fixture",description:"Description",categoryId,categorySlug:"fixture",status:"draft",currency:"THB",price:100,originalPrice:null,inventory:{quantity:5,reservedQuantity:0,available:5},revision:"a".repeat(64),hasVariants:false,variants:[]};
const expectation=(kind:ProductWriteExpectation["kind"],body:Record<string,unknown>|undefined,productId:string|null=itemId):ProductWriteExpectation=>({kind,body,owner,productId,status:kind==="review"?"pending_review":"draft",existingIds:[itemId],existingVariantIds:[variantId]});
const metadata={name:row.name,categoryId,description:row.description,priceBaht:row.price,originalPriceBaht:null};
describe("seller product write confirmation",()=>{
 test("new draft must be a new same-shop ID and match exact submitted fields",()=>{
  const e=expectation("draft",{...metadata,totalQuantity:5},null);
  expect(confirmsProductWrite({...row,id:id(8)},e)).toBe(true);
  expect(confirmsProductWrite(row,e)).toBe(false);
  for(const changed of [{shopId:id(9)},{name:"Wrong"},{categoryId:id(9)},{description:"Wrong"},{price:99},{originalPrice:150},{inventory:{quantity:6,reservedQuantity:0,available:6}},{status:"published"}])
   expect(confirmsProductWrite({...row,id:id(8),...changed},e)).toBe(false);
 });
 test("detail and stock responses prove exact intended values, no false success from same ID",()=>{
  expect(confirmsProductWrite(row,expectation("details",metadata))).toBe(true);
  expect(confirmsProductWrite({...row,description:"Wrong"},expectation("details",metadata))).toBe(false);
  expect(confirmsProductWrite(row,expectation("stock",{totalQuantity:5}))).toBe(true);
  expect(confirmsProductWrite(row,expectation("stock",{totalQuantity:6}))).toBe(false);
  expect(confirmsProductWrite({...row,hasVariants:true},expectation("stock",{totalQuantity:5}))).toBe(false);
  expect(confirmsProductWrite({...row,status:"pending_review"},expectation("review",undefined))).toBe(true);
  expect(confirmsProductWrite({...row,status:"published"},expectation("review",undefined))).toBe(false);
 });
 test("variant updates must preserve existing IDs and exact new variant details, regardless of response order",()=>{
  const body={variants:[{id:variantId,name:"Black",sku:"BLACK",priceBaht:101,stock:3},{id:null,name:"White",sku:null,priceBaht:120,stock:4}]};
  const e=expectation("variants",body);
  const result:Product={...row,hasVariants:true,price:101,inventory:{quantity:7,reservedQuantity:0,available:7},variants:[{id:newVariantId,name:"White",sku:null,price:120,stock:4},{id:variantId,name:"Black",sku:"BLACK",price:101,stock:3}]};
  expect(confirmsProductWrite(result,e)).toBe(true);
  expect(confirmsProductWrite({...result,price:100},e)).toBe(false);
  expect(confirmsProductWrite({...result,inventory:{quantity:8,reservedQuantity:0,available:8}},e)).toBe(false);
  expect(confirmsProductWrite({...result,variants:[{...result.variants![0]!,sku:"WRONG"},result.variants![1]!]},e)).toBe(false);
  expect(confirmsProductWrite({...result,variants:[{...result.variants![0]!,id:variantId},{...result.variants![1]!,id:newVariantId}]},e)).toBe(false);
  expect(confirmsProductWrite({...result,variants:[result.variants![0]!]},e)).toBe(false);
  expect(product({...result,inventory:{quantity:8,reservedQuantity:1,available:8}})).toBeNull();
 });
 test("only known rejection envelope/status pairs are treated as definite",()=>{
  const payload=(code:string)=>({success:false,error:{code}});
  expect(definiteProductRejection(409,"PRODUCT_CHANGED",payload("PRODUCT_CHANGED"))).toBe(true);
  expect(definiteProductRejection(404,"NOT_FOUND",payload("NOT_FOUND"))).toBe(true);
  expect(definiteProductRejection(400,"VALIDATION_ERROR",payload("VALIDATION_ERROR"))).toBe(true);
  expect(definiteProductRejection(503,"MARKETPLACE_UNAVAILABLE",payload("MARKETPLACE_UNAVAILABLE"))).toBe(false);
  expect(definiteProductRejection(409,"PRODUCT_CHANGED",{success:true,error:{code:"PRODUCT_CHANGED"}})).toBe(false);
  expect(definiteProductRejection(409,"PRODUCT_CHANGED",null)).toBe(false);
  expect(definiteProductRejection(200,"PRODUCT_CHANGED",payload("PRODUCT_CHANGED"))).toBe(false);
  expect(productWriteKind("products/"+itemId+"/stock")).toBe("stock");
  expect(productWriteKind("products/"+itemId+"/anything")).toBeNull();
 });
});
