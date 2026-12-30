import type { Product } from "./primary-seller-products";

type Kind = "draft" | "details" | "stock" | "variants" | "review";
export type ProductWriteExpectation = {
  kind: Kind;
  owner: string;
  productId: string | null;
  status: string;
  body: Record<string, unknown> | undefined;
  existingIds: string[];
  existingVariantIds: string[];
};

export function productWriteKind(path: string): Kind | null {
  if(path.endsWith("/drafts"))return "draft";
  if(path.endsWith("/details"))return "details";
  if(path.endsWith("/stock"))return "stock";
  if(path.endsWith("/variants"))return "variants";
  if(path.endsWith("/submit-review"))return "review";
  return null;
}

/** A shape-valid product is not proof of the requested mutation. Verify the
 * exact fields that the endpoint actually controls. No inference from prices,
 * stock or status belonging to another product, owner or variant. */
export function confirmsProductWrite(item:Product, expectation:ProductWriteExpectation):boolean {
  const {kind,owner,productId,status,body,existingIds,existingVariantIds}=expectation;
  if(item.shopId!==owner || item.status!==status ||
    (productId===null?existingIds.includes(item.id):item.id!==productId))return false;
  if(kind==="review")return status==="pending_review";
  if(!body)return false;
  if(kind==="stock")return item.hasVariants!==true&&item.inventory.quantity===body.totalQuantity;
  if(kind==="draft"||kind==="details"){
    const metadataMatches=item.name===body.name&&item.categoryId===body.categoryId&&item.description===body.description&&
      item.price===body.priceBaht&&item.originalPrice===body.originalPriceBaht&&item.hasVariants!==true;
    if(!metadataMatches)return false;
    return kind==="details" || item.inventory.quantity===body.totalQuantity&&item.inventory.reservedQuantity===0;
  }
  const rows=body.variants;
  if(!Array.isArray(rows)||!rows.length||!item.hasVariants||!item.variants||item.variants.length!==rows.length||
      item.originalPrice!==null||item.inventory.reservedQuantity!==0)return false;
  const matched=new Set<string>();
  for(const row of rows){
    const variant=item.variants.find(v=>!matched.has(v.id)&&v.name===row.name&&v.sku===row.sku&&
      v.price===row.priceBaht&&v.stock===row.stock&&
      (row.id===null?!existingVariantIds.includes(v.id):v.id===row.id));
    if(!variant)return false;
    matched.add(variant.id);
  }
  return item.inventory.quantity===rows.reduce((sum,row)=>sum+row.stock,0)&&
    item.price===Math.min(...rows.map(row=>row.priceBaht));
}

/** The route provides these exact rejected-operation codes. A malformed or
 * unrecognized failure is not considered a definitive rejection. */
export function definiteProductRejection(status:number,code:string,payload:unknown):boolean{
  const root=payload as {success?:unknown;error?:{code?:unknown}}|null;
  if(root?.success!==false||root.error?.code!==code)return false;
  return (status===400||status===415)&&code==="VALIDATION_ERROR" ||
    status===413&&code==="PAYLOAD_TOO_LARGE" ||
    status===404&&code==="NOT_FOUND" ||
    status===409&&["SHOP_CHANGED","DRAFT_LIMIT","PRODUCT_NOT_EDITABLE","STOCK_RESERVED","VARIANTS_REQUIRED","PRODUCT_NOT_READY","PRODUCT_CHANGED"].includes(code);
}
