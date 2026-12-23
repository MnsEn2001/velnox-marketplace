export type SellerSession={accountType?:"marketplace";shop:{id:string;name:string;sandboxOnly?:true;verificationStatus?:string;status?:string};balance:{totalSatang:string}|null};
export function decodeSellerSession(payload:unknown):SellerSession|null{
 const x=payload as {success?:unknown;data?:{accountType?:unknown;shop?:{id?:unknown;name?:unknown;sandboxOnly?:unknown;verificationStatus?:unknown;status?:unknown};balance?:unknown}};
 const s=x?.data?.shop,primary=x?.data?.accountType==="marketplace";
 if(x?.success!==true||!s||typeof s.id!=="string"||!s.id||typeof s.name!=="string"||!s.name.trim()||(primary?typeof s.verificationStatus!=="string"||typeof s.status!=="string":s.sandboxOnly!==true))return null;
 const b=x.data?.balance as {currency?:unknown;testOnly?:unknown;withdrawable?:unknown;totalSatang?:unknown}|null;
 const balance=b?.currency==="THB"&&b.testOnly===true&&b.withdrawable===false&&typeof b.totalSatang==="string"&&/^[0-9]{1,30}$/.test(b.totalSatang)?{totalSatang:b.totalSatang}:null;
 return {shop:{id:s.id,name:s.name,...(primary?{verificationStatus:s.verificationStatus as string,status:s.status as string}:{sandboxOnly:true as const})},balance,...(primary?{accountType:"marketplace" as const}:{})};
}
export function simulatedBalanceAmount(s:string){const n=BigInt(s);return (n/100n).toLocaleString("th-TH")+"."+(n%100n).toString().padStart(2,"0");}
