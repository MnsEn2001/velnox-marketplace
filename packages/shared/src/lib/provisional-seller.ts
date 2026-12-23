export type SellerSession={shop:{id:string;name:string;sandboxOnly:true};balance:{totalSatang:string}|null};
export function decodeSellerSession(payload:unknown):SellerSession|null{
 const x=payload as {success?:unknown;data?:{shop?:{id?:unknown;name?:unknown;sandboxOnly?:unknown};balance?:unknown}};
 const s=x?.data?.shop;
 if(x?.success!==true||!s||typeof s.id!=="string"||!s.id||typeof s.name!=="string"||!s.name.trim()||s.sandboxOnly!==true)return null;
 const b=x.data?.balance as {currency?:unknown;testOnly?:unknown;withdrawable?:unknown;totalSatang?:unknown}|null;
 const balance=b?.currency==="THB"&&b.testOnly===true&&b.withdrawable===false&&typeof b.totalSatang==="string"&&/^[0-9]{1,30}$/.test(b.totalSatang)?{totalSatang:b.totalSatang}:null;
 return {shop:{id:s.id,name:s.name,sandboxOnly:true},balance};
}
export function simulatedBalanceAmount(s:string){const n=BigInt(s);return (n/100n).toLocaleString("th-TH")+"."+(n%100n).toString().padStart(2,"0");}
