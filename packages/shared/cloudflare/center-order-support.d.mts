export type CenterOrderSupportItem={id:string;orderId:string;orderNumber:string;shopId:string;shopName:string;kind:"cancel"|"return";reason:string;status:string;createdAt:string;updatedAt:string};
export type CenterOrderSupportQueue={scope:"primary_marketplace";actorId:string;hasMore:boolean;items:CenterOrderSupportItem[]};
export function safeCenterOrderSupport(value:unknown,expected:string|null|undefined):CenterOrderSupportQueue|null;
