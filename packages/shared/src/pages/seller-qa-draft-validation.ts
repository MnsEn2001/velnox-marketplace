export const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function parseDraftFields(input:{categoryId:string;name:string;description:string;price:string;quantity:string}) {
  const name=input.name.trim(),description=input.description.trim();
  if(!uuid.test(input.categoryId)||!name||name.length>160||description.length>4000||
    !/^\d+$/.test(input.price)||!/^\d+$/.test(input.quantity))return null;
  const priceBaht=Number(input.price),totalQuantity=Number(input.quantity);
  if(!Number.isSafeInteger(priceBaht)||priceBaht<1||priceBaht>100000000||
     !Number.isSafeInteger(totalQuantity)||totalQuantity<0||totalQuantity>1000000)return null;
  return {categoryId:input.categoryId,name,description,priceBaht,totalQuantity};
}
