export type BuyerOrderFilter = "all" | "pending_payment" | "processing" | "shipped" | "delivered" | "closed";
export const buyerOrderFilters: BuyerOrderFilter[] = ["all","pending_payment","processing","shipped","delivered","closed"];
type BuyerOrdersState = { buyerOrdersOwner:string; buyerOrdersFilter: BuyerOrderFilter; buyerOrdersQuery: string };
export function buyerOrdersState(value:unknown, owner:string):BuyerOrdersState {
  const candidate=value&&typeof value==="object"?value as Partial<BuyerOrdersState>:{};
  const state=candidate.buyerOrdersOwner===owner?candidate:{};
  return {
    buyerOrdersOwner:owner,
    buyerOrdersFilter:buyerOrderFilters.includes(state.buyerOrdersFilter as BuyerOrderFilter)?state.buyerOrdersFilter as BuyerOrderFilter:"all",
    buyerOrdersQuery:typeof state.buyerOrdersQuery==="string"?state.buyerOrdersQuery.slice(0,200):"",
  };
}
export function ordersListPath(state:unknown,owner:string) {
  const {buyerOrdersFilter}=buyerOrdersState(state,owner);
  return buyerOrdersFilter==="all"?"/orders":"/orders?status="+buyerOrdersFilter;
}
