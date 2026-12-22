import type {StoreProduct} from "./commerce";

export const publicOnly=import.meta.env.VITE_VELNOX_PUBLIC_ONLY==="1";
const slug=/^[a-z0-9-]{1,64}$/;
async function read(path:"products"|"categories",search?:URLSearchParams):Promise<unknown[]> {
  const base=new URL(import.meta.env.VITE_API_URL||"");
  if(base.protocol!=="https:"||base.pathname!=="/"||base.username||base.password||base.search||base.hash)throw new Error("Catalog unavailable");
  const url=new URL("/api/v1/catalog/"+path,base);
  if(search)url.search=search.toString();
  const res=await fetch(url,{signal:AbortSignal.timeout(12000),credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",headers:{Accept:"application/json"}});
  if(!res.ok)throw new Error("Catalog unavailable");
  const body=await res.json();if(body?.success!==true||!Array.isArray(body.data))throw new Error("Catalog unavailable");
  return body.data;
}

type Item={id:string;title:string;category:string;categorySlug?:string;storeName:string;priceSatang:number};
export async function loadPublicProducts(input?:{q?:string;category?:string;sortBy?:string;sort?:string;limit?:number|string;minPrice?:number|string;maxPrice?:number|string;min?:number|string;max?:number|string}){
  const search=new URLSearchParams();
  if(input?.q)search.set("q",input.q.trim().slice(0,80));
  if(input?.category&&slug.test(input.category)&&input.category!=="all")search.set("category",input.category);
  const seen=new Set<string>();
  const items=(await read("products",search)).map((value):StoreProduct=>{
    const p=value as Item;
    if(!p||typeof p.id!=="string"||!p.id||seen.has(p.id)||typeof p.title!=="string"||typeof p.category!=="string"||typeof p.storeName!=="string"||!Number.isSafeInteger(p.priceSatang)||p.priceSatang<0)throw new Error("Catalog unavailable");
    seen.add(p.id);
    return {id:p.id,shopId:"",sellerId:"",shopName:p.storeName,name:p.title,description:null,
      category:(p.categorySlug||p.category) as StoreProduct["category"],categorySlug:p.categorySlug,
      unit:"",price:p.priceSatang/100,currency:"THB",status:"published",rejectionReason:null,
      supplier:null,createdAt:0,updatedAt:0};
  });
  const sort=input?.sortBy||input?.sort;
  if(sort==="price_asc"||sort==="price_desc")items.sort((a,b)=>(a.price-b.price)*(sort==="price_asc"?1:-1));
  const minimum=input?.minPrice??input?.min, maximum=input?.maxPrice??input?.max;
  const filtered=items.filter(p=>(minimum===undefined||minimum===""||p.price>=Number(minimum))&&(maximum===undefined||maximum===""||p.price<=Number(maximum)));
  return {items:filtered,total:filtered.length};
}

type Node={id:string;slug:string;name:string;display_name:string;parentId:string|null;level:number;description:null;productCount:number;children:Node[]};
export async function loadPublicCategoryTree():Promise<Node[]> {
  const nodes=new Map<string,Node>();
  for(const value of await read("categories")){
    const c=value as {slug:string;name:string;parentSlug:string|null;productCount:number};
    if(!c||typeof c.slug!=="string"||!slug.test(c.slug)||nodes.has(c.slug)||typeof c.name!=="string"||!c.name.trim()||
       (c.parentSlug!==null&&(typeof c.parentSlug!=="string"||!slug.test(c.parentSlug)))||
       !Number.isSafeInteger(c.productCount)||c.productCount<0)throw new Error("Categories unavailable");
    nodes.set(c.slug,{id:c.slug,slug:c.slug,name:c.name,display_name:c.name,parentId:c.parentSlug,level:0,description:null,productCount:c.productCount,children:[]});
  }
  const roots=[];
  for(const node of nodes.values()){
    const seen=new Set([node.slug]);let parent=node.parentId;
    while(parent&&nodes.has(parent)){
      if(seen.has(parent))throw new Error("Invalid category hierarchy");
      seen.add(parent);node.level++;parent=nodes.get(parent)!.parentId;
    }
    const direct=node.parentId?nodes.get(node.parentId):undefined;
    if(direct)direct.children.push(node);else roots.push(node);
  }
  return roots;
}
