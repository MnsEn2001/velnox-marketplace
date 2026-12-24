/** The primary catalog exposes real flat variants; adapt them to the original
 * option sheet without fabricating separate color/size combinations. */
export function withFlatProductVariants<T>(product:T,label:string):T {
 const p=product as T&{id?:string;variants?:Array<{id:string;name:string;price:number;stock:number;productId?:string}>;optionGroups?:unknown[];variantOptions?:unknown};
 if(!p||Array.isArray(p.optionGroups)&&p.optionGroups.length||!Array.isArray(p.variants)||p.variants.length===0)return product;
 const rows=p.variants.filter(v=>v&&typeof v.id==="string"&&typeof v.name==="string"&&v.name.trim()&&Number.isFinite(v.price)&&v.price>=0&&Number.isSafeInteger(v.stock)&&v.stock>=0&&(!v.productId||v.productId===p.id));
 // Reject malformed/duplicate catalog variants rather than selecting a base-price line.
 if(rows.length!==p.variants.length||new Set(rows.map(v=>v.id)).size!==rows.length)throw Error("Invalid product variants");
 const gid="flat-variant";
 return {...p,optionGroups:[{id:gid,name:label,displayType:"text",required:true,values:rows.map(v=>({id:v.id,value:v.name,label:v.name,stock:v.stock,imageUrl:null}))}],
 variantOptions:Object.fromEntries(rows.map(v=>[v.id,{[gid]:v.id}]))};
}
