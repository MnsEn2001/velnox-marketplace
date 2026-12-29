/** Display-only checkout guard; the server still checks price, stock and ownership. */
export function isCartLinePurchasable(line:{qty:number;stock:number;price:number;eligible?:boolean}):boolean {
 return line.eligible!==false&&Number.isSafeInteger(line.qty)&&line.qty>0&&line.qty<=99&&Number.isSafeInteger(line.stock)&&line.stock>=line.qty&&Number.isFinite(line.price)&&line.price>0;
}
export function cartLineMaxQuantity(line:{stock:number;eligible?:boolean}):number {
 return line.eligible===false||!Number.isSafeInteger(line.stock)?0:Math.max(0,Math.min(99,line.stock));
}
