export type PersonalizedProduct={productId:string;name:string;shopName:string};
export type PersonalizationData={owner:string;enabled:boolean;windowDays:30;recent:(PersonalizedProduct&{viewedAt:string})[];recommendations:PersonalizedProduct[]};
export type PersonalizationAction={action:"enable"|"disable"|"clear";productId?:never}|{action:"view";productId:string};
export function safePersonalizationAction(v:unknown):PersonalizationAction|null;
export function safePersonalization(v:unknown,owner:string|null|undefined):PersonalizationData|null;
