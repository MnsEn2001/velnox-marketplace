export type ReorderBody={orderId:string;requestId:string};
export type ReorderResult=ReorderBody&{owner:string;cartOnly:true;alreadyApplied:boolean;addedLines:number;addedUnits:number};
export function safeReorderBody(v:unknown):ReorderBody|null;
export function safeReorderResult(v:unknown,owner:string|null|undefined,body:ReorderBody):ReorderResult|null;
