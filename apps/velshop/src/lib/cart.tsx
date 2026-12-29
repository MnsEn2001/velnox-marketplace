import {confirmedCartAdd,cartAddReason,type CartAddFailure,type CartAddResult} from "@/lib/cart-add-result";
import {tryRefreshToken,getAuthState} from "@velnox/shared/lib/api-client";
import { useAuth } from "@velnox/shared/hooks/use-auth";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTracking } from "@velnox/shared/lib/track";
import { apiBaseUrl as API_BASE, authBaseUrl as AUTH_BASE, buyerQaCommerce } from "@velnox/shared/lib/sites";
import {
  clearGuestCart,
  readGuestCart,
  writeGuestCart,
  type GuestCartRecord,
  type StorageLike,
} from "@velnox/shared/lib/guest-cart";
import {canShowCart,canPersistGuestCart} from "@/lib/cart-scope";
import { cartItemsFromResponse } from "@/lib/cart-response";

/**
 * Cart line — the real cart lives in the backend (Neon via API).
 * Guests get a local in-memory cart for browsing; signing in switches to the server cart.
 */
export interface CartLine {
  id: string;
  productId: string;
  /** True when the server priced this line at a wholesale pack tier. */
  wholesale?: boolean;
  packSize?: number | null;
  packs?: number | null;
  pricePerPack?: string | null;
  wholesaleReason?: string | null;
  variantId: string | null;
  variantName?: string | null;
  variantSku?: string | null;
  variantOptionLabels?: string | null;
  name: string;
  unit: string;
  price: number;
  qty: number;
  stock: number;
  eligible?: boolean;
  /** products.shop_id — how orders are grouped and created (one order per shop) */
  shopId?: string | null;
  shopName?: string;
  imageUrl?: string;
}

export interface AddToCartProduct {
  id: string;
  name: string;
  unit: string;
  price?: number | null;
  stock: number;
  variantId?: string | null;
  variantOptionLabels?: Record<string, string>;
  imageUrl?: string;
}

interface CartContextValue {
  lines: CartLine[];
  count: number;
  total: number;
  add: (product: AddToCartProduct, qty?: number) => Promise<CartAddResult>;
  setQty: (productId: string, qty: number, variantId?: string | null) => void;
  remove: (productId: string, variantId?: string | null) => void;
  clear: () => void;
  syncing: boolean;
  mutating: boolean;
  error: string | null;
  reload: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

function toLine(item: {
  id: string;
  productId: string;
  variantId?: string | null;
  variantName?: string | null;
  variantSku?: string | null;
  variantOptionLabels?: string | null;
  quantity: number;
  priceSnapshot: number;
  productName?: string;
  unit?: string;
  availableStock?: number;
  eligible?: boolean;
  shopId?: string | null;
  shopName?: string;
  productImageUrl?: string;
  /** Server-resolved wholesale annotation (null/absent for a retail line). */
  wholesale?: boolean;
  packSize?: number | null;
  packs?: number | null;
  pricePerPack?: string | null;
  wholesaleReason?: string | null;
}): CartLine {
  return {
    id: item.id,
    productId: item.productId,
    variantId: item.variantId ?? null,
    variantName: item.variantName ?? null,
    variantSku: item.variantSku ?? null,
    variantOptionLabels: item.variantOptionLabels ?? item.variantName ?? null,
    name: item.productName ?? "สินค้า",
    unit: item.unit ?? "piece",
    price: item.priceSnapshot,
    qty: item.quantity,
    // Use availableStock from backend. Only fall back to quantity if backend didn't provide stock info at all.
    // When availableStock is explicitly 0 or null, treat as out-of-stock (don't use qty as stock).
    stock: item.eligible === false ? 0 : item.availableStock != null ? item.availableStock : (buyerQaCommerce || getAuthState().user?.accountType === "marketplace") ? 0 : 9999,
    eligible: item.eligible,
    shopId: item.shopId ?? null,
    shopName: item.shopName,
    imageUrl: item.productImageUrl,
    wholesale: item.wholesale === true,
    packSize: item.packSize ?? null,
    packs: item.packs ?? null,
    pricePerPack: item.pricePerPack ?? null,
    wholesaleReason: item.wholesaleReason ?? null,
  };
}

let guestSeq = 0;

/**
 * localStorage when this runs in a browser, otherwise null. Reading it can throw
 * (Safari private mode, locked-down WebViews), so the access itself is guarded.
 */
function resolveGuestStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

const guestStorage = resolveGuestStorage();

/** Only the durable fields survive a refresh; server-only annotations do not. */
function toGuestRecord(line: CartLine): GuestCartRecord {
  return {
    productId: line.productId,
    variantId: line.variantId,
    name: line.name,
    unit: line.unit,
    price: line.price,
    qty: line.qty,
    stock: line.stock,
    ...(line.imageUrl ? { imageUrl: line.imageUrl } : {}),
    ...(line.shopId ? { shopId: line.shopId } : {}),
  };
}

/** A restored line gets a fresh id so it can never collide with a new guest line. */
function toGuestLine(record: GuestCartRecord): CartLine {
  return {
    id: `guest-${++guestSeq}`,
    productId: record.productId,
    variantId: record.variantId,
    name: record.name,
    unit: record.unit,
    price: record.price,
    qty: record.qty,
    stock: record.stock,
    imageUrl: record.imageUrl,
    shopId: record.shopId ?? null,
  };
}

/** Unwrap the {success, data} envelope that the backend sends. */
function unwrapJson(raw: any): any {
  if (raw && typeof raw === "object" && "data" in raw && raw.success !== undefined) {
    return raw.data;
  }
  return raw;
}

const cartBase = () => getAuthState().user?.accountType==="marketplace" ? "/api/auth/provisional/commerce/cart" : buyerQaCommerce ? `${AUTH_BASE}/buyer-qa/cart` : `${API_BASE}/customer/cart`;
async function cartFetch(path:string,owner:string,init:RequestInit={}){
  const isPrimary=path.startsWith("/api/auth/provisional/commerce/cart");
  const matches=()=>getAuthState().user?.id===owner&&(!isPrimary||getAuthState().user?.accountType==="marketplace");
  const send=()=>{
    if(!owner||!matches())throw new Error("บัญชีเปลี่ยนแล้ว");
    return fetch(path,{...init,headers:{...(init.headers||{}),...(isPrimary?{"X-Velnox-Commerce-Owner":owner}:{})},credentials:"include",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  };
  let response=await send();
  if(response.status===401&&!isPrimary&&buyerQaCommerce&&matches()&&await tryRefreshToken())response=await send();
  if(!matches())throw new Error("บัญชีเปลี่ยนแล้ว");
  return response;
}
async function apiCartGet(owner:string): Promise<{ items: unknown[] }> {
  const res = await cartFetch(cartBase(),owner);
  if (!res.ok) throw new Error("ไม่สามารถโหลดตะกร้าจริงได้");
  const raw = await res.json();
  const d=unwrapJson(raw);if(raw?.success===false||!Array.isArray(d?.items))throw new Error("ข้อมูลตะกร้าไม่ถูกต้อง");
  return d;
}
class CartAddRejected extends Error {readonly reason:CartAddFailure;constructor(reason:CartAddFailure){super(reason);this.reason=reason;}}
async function apiCartAdd(owner:string,productId: string, quantity: number, variantId?: string | null): Promise<any> {
  const path=`${cartBase()}/add`;
  const res = await cartFetch(path, owner, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productId, quantity, variantId: variantId ?? null }),
  });
  const raw = await res.json();
  // A rejected add must be a rejection: the guest-cart merge relies on this to
  // keep only the lines the server refused, instead of dropping them silently.
  if (!res.ok) {
    throw new CartAddRejected(cartAddReason(res.status,(raw as any)?.error?.code));
  }
  if(!confirmedCartAdd(raw,productId,variantId??null,quantity,path.startsWith("/api/auth/provisional/commerce/cart")))throw new CartAddRejected("unknown");
  return unwrapJson(raw);
}
async function apiCartItemUpdate(owner:string,cartItemId: string, quantity: number): Promise<any> {
  const res = await cartFetch(`${cartBase()}/item/${cartItemId}`, owner, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quantity }),
  });
  const raw = await res.json();
  // A rejection must be a REJECTION. The optimistic quantity is already on
  // screen, so a silently-swallowed 400 (over stock, variant gone) would leave
  // the customer looking at a number the server does not have. Throwing lets
  // the caller's `.catch(() => reload())` put the real cart back.
  if (!res.ok) {
    throw new Error((raw as any)?.error?.message ?? `cart update failed (${res.status})`);
  }
  const result=unwrapJson(raw);
  const items=cartItemsFromResponse(result);
  if(raw?.success===false||!items?.some((item:any)=>item?.id===cartItemId&&item?.quantity===quantity))throw new Error("Cart quantity not confirmed");
  return result;
}
async function apiCartItemRemove(owner:string,cartItemId: string): Promise<any> {
  const res = await cartFetch(`${cartBase()}/item/${cartItemId}`, owner, {
    method: "DELETE",
    credentials: "include",
  });
  const raw = await res.json();
  // Same rule as the update: a failed removal must resync, or the line stays
  // hidden locally while it still exists on the server.
  if (!res.ok) {
    throw new Error((raw as any)?.error?.message ?? `cart remove failed (${res.status})`);
  }
  const result=unwrapJson(raw);
  const items=cartItemsFromResponse(result);
  if(raw?.success===false||!items||items.some((item:any)=>item?.id===cartItemId))throw new Error("Cart removal not confirmed");
  return result;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();
  const accountId=isAuthenticated&&user?.id?user.id:null;
  const currentAccount=useRef<string|null>(accountId);currentAccount.current=accountId;
  const [loadedOwner,setLoadedOwner]=useState<string|null>(null);
  const lastAccount=useRef<string|null>(null);
  const mutationTail=useRef<Promise<unknown>>(Promise.resolve());
  const sequence=useRef(0);
  const pendingAdds=useRef(new Set<string>());
  const [pendingMutationCount,setPendingMutationCount]=useState(0);
  const enqueue=useCallback((actor:string|null,operation:(owner:string)=>Promise<any>)=>{
    setPendingMutationCount(n=>n+1);
    const task=mutationTail.current.catch(()=>{}).then(()=>{
      if(!actor||currentAccount.current!==actor)throw new Error("บัญชีเปลี่ยนแล้ว");
      return operation(actor);
    }).finally(()=>setPendingMutationCount(n=>Math.max(0,n-1)));mutationTail.current=task.catch(()=>{});return task;
  },[]);
  const { track } = useTracking();

  // Read during the initial render, not in an effect: a guest cart restored in
  // an effect would be momentarily `[]`, and the persist effect could write
  // that empty value over the stored one.
  const [lines, setLines] = useState<CartLine[]>(() =>
    readGuestCart(guestStorage).map(toGuestLine),
  );
  const [syncing, setSyncing] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  // A rejected write may have committed on the server; retain a separate warning
  // through the automatic read-back. Clear it only on a deliberate retry/new edit.
  const [mutationError,setMutationError]=useState<string|null>(null);
  const [version, setVersion] = useState(0);

  /** One guest→server merge per sign-in; `version` bumps must not repeat it. */
  const mergedRef = useRef(false);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const reload = useCallback(() => {setMutationError(null);refresh();}, [refresh]);

  // Mirror guest edits to storage. Skipped while signed in — the server owns the
  // cart then, and writing here would resurrect stale guest lines next sign-in.
  useEffect(() => {
    if (!canPersistGuestCart(authLoading,isAuthenticated,loadedOwner,accountId)) return;
    writeGuestCart(guestStorage, lines.map(toGuestRecord));
  }, [lines, isAuthenticated, authLoading,loadedOwner,accountId]);

  // Load the server cart whenever auth state changes (or after mutations), and
  // fold a guest's pending cart into it exactly once on sign-in.
  useEffect(() => {
    if (authLoading) return;
    if (lastAccount.current!==accountId) {
      lastAccount.current=accountId; mergedRef.current=false; sequence.current++;
      setLoadedOwner(accountId);setLines(accountId?[]:readGuestCart(guestStorage).map(toGuestLine));
      setCartError(null);setMutationError(null);
    }
    if (!accountId) {setSyncing(false);return;}
    let alive = true;
    setSyncing(true);
    // Clear a previous failure so a retry starts from a clean state (a stale
    // error must not survive the request that fixes it).
    setCartError(null);

    let loadedSequence=sequence.current;
    const load = async () => {
      await mutationTail.current.catch(()=>{});
      if(!alive||currentAccount.current!==accountId)throw new Error("บัญชีเปลี่ยนแล้ว");
      if (!mergedRef.current) {
        mergedRef.current = true;
        const pending = readGuestCart(guestStorage);
        if (pending.length > 0) {
          const refused: GuestCartRecord[] = [];
          for (const [index,record] of pending.entries()) {
            if(!alive||currentAccount.current!==accountId)throw new Error("บัญชีเปลี่ยนแล้ว");
            try { await enqueue(accountId,owner=>apiCartAdd(owner,record.productId, record.qty, record.variantId)); }
            catch { refused.push(record); }
            // A confirmed add must not be duplicated if the owner signs out or
            // a navigation interrupts this merge between requests.
            const unresolved=[...refused,...pending.slice(index+1)];
            if(unresolved.length)writeGuestCart(guestStorage,unresolved);else clearGuestCart(guestStorage);
          }
          // Keep ONLY the lines the server refused. Clearing everything would
          // lose their cart; keeping everything would re-add the successful ones
          // and double their quantity on the next sign-in.
          if(!alive||currentAccount.current!==accountId)throw new Error("บัญชีเปลี่ยนแล้ว");
          if (refused.length > 0) writeGuestCart(guestStorage, refused);
          else clearGuestCart(guestStorage);
        }
      }
      loadedSequence=sequence.current;
      return apiCartGet(accountId);
    };

    load()
      .then((cart) => {
        if (!alive||currentAccount.current!==accountId||loadedSequence!==sequence.current) return;
        setLoadedOwner(accountId);setLines(cart.items.map(toLine as (i:unknown)=>CartLine));
      })
      .catch((err) => {
        console.error("[cart] load failed:", err);
        if (alive) setCartError("ไม่สามารถโหลดตะกร้าได้");
      })
      .finally(() => alive && setSyncing(false));
    return () => { alive = false; };
  }, [isAuthenticated, authLoading, version,accountId,enqueue]);

  /**
   * Latest mutation per cart line.
   *
   * The optimistic update lands immediately and the server then answers with
   * the whole cart. Mashing +/- puts several requests in flight at once, and
   * applying an EARLIER response last would snap the quantity backwards. Only
   * the newest request for a line may apply its result.
   */
  /**
   * Apply a server cart response.
   *
   * EVERY cart route (`GET`, `POST /add`, `PUT /item/:id`, `DELETE /item/:id`)
   * answers `{ items: [...] }`. This used to be typed as a bare array and call
   * `items.map(...)`, which threw a TypeError on the envelope — and the
   * caller's `.catch()` turned that into `reload()`. Result: a full cart
   * refetch on every single +/- press, which is the "it reloads every time"
   * the owner reported.
   */
  const applyServer = useCallback((payload: unknown) => {
    setCartError(null);
    const items = cartItemsFromResponse(payload);
    // No usable cart in the response: keep the optimistic state instead of
    // refetching (a refetch is what makes the list flash).
    if (items === null) return;
    setLines(items.map(toLine as (i: unknown) => CartLine));
  }, []);

  /** Whole-cart snapshots may only be applied by the latest mutation of the same owner. */
  const beginLineRequest = useCallback((_key:string)=>{
    const seq=++sequence.current,actor=currentAccount.current;
    return (payload:unknown)=>{
      if(sequence.current!==seq||currentAccount.current!==actor)return;
      applyServer(payload);
    };
  },[applyServer]);

  /** Guest cart identity key: productId + variantId */
  const lineKey = (p: { productId: string; variantId?: string | null }) =>
    `${p.productId}::${p.variantId ?? ""}`;

  const add = useCallback(
    async (product: AddToCartProduct, qty = 1):Promise<CartAddResult> => {
      const price = product.price ?? 0;
      const vid = product.variantId ?? null;
      if(!Number.isFinite(price)||price<=0||!Number.isSafeInteger(qty)||qty<1||qty>99||!Number.isSafeInteger(product.stock)||product.stock<qty)return {ok:false,reason:"stock"};
      if(authLoading||loadedOwner!==accountId)return {ok:false,reason:"account"};
      const key=lineKey({productId:product.id,variantId:vid});
      if (!isAuthenticated) {
        const existing=lines.find(l=>lineKey(l)===key);
        if((existing?.qty??0)+qty>Math.min(99,product.stock,existing?.stock??product.stock))return {ok:false,reason:"stock"};
        setLines(prev=>{
          const current=prev.find(l=>lineKey(l)===key);
          return current?prev.map(l=>lineKey(l)===key?{...l,qty:Math.min(99,l.stock,product.stock,l.qty+qty)}:l):
            [...prev,{id:`guest-${++guestSeq}`,productId:product.id,variantId:vid,name:product.name,unit:product.unit,price,qty,stock:product.stock,imageUrl:product.imageUrl}];
        });
        track("CART_ADD", {entityId:product.id,value:product.name,context:{qty,variantId:vid}});
        return {ok:true,quantity:qty};
      }
      if(!accountId||currentAccount.current!==accountId)return {ok:false,reason:"account"};
      const pendingKey=accountId+":"+key;
      if(pendingAdds.current.has(pendingKey))return {ok:false,reason:"busy"};
      pendingAdds.current.add(pendingKey);
      const applyAdd=beginLineRequest(key);
      try{
        const payload=await enqueue(accountId,owner=>apiCartAdd(owner,product.id,qty,vid));
        if(currentAccount.current!==accountId||getAuthState().user?.id!==accountId)return {ok:false,reason:"account"};
        applyAdd(payload);
        track("CART_ADD",{entityId:product.id,value:product.name,context:{qty,variantId:vid}});
        return {ok:true,quantity:qty};
      }catch(err){
        if(currentAccount.current!==accountId||getAuthState().user?.id!==accountId)return {ok:false,reason:"account"};
        // A timeout may still have committed. Refresh once, never auto-repeat the add.
        reload();
        return {ok:false,reason:err instanceof CartAddRejected?err.reason:"unknown"};
      }finally{pendingAdds.current.delete(pendingKey);}
    },
    [isAuthenticated, authLoading,loadedOwner,lines,beginLineRequest,reload,track,enqueue,accountId],
  );

  const setQty = useCallback(
    (productId: string, qty: number, variantId?: string | null) => {
      const vid = variantId ?? null;
      if (!isAuthenticated) {
        setLines((prev) => {
          const key = lineKey({ productId, variantId: vid });
          const line = prev.find((l) => lineKey({ productId: l.productId, variantId: l.variantId }) === key);
          if (line && qty <= 0) track("CART_REMOVE", { entityId: line.productId, value: line.name });
          return prev.map((l) =>
            lineKey({ productId: l.productId, variantId: l.variantId }) === key
              ? { ...l, qty: Math.max(0, Math.min(l.stock, qty)) }
              : l,
          ).filter((l) => l.qty > 0);
        });
        return;
      }
      const key = lineKey({ productId, variantId: vid });
      const line = loadedOwner===accountId ? lines.find((l) => lineKey({ productId: l.productId, variantId: l.variantId }) === key) : undefined;
      if (!line || authLoading || !Number.isSafeInteger(qty) || (qty>0 && qty > Math.min(99,line.stock))) return;
      setMutationError(null);
      if (qty <= 0) {
        track("CART_REMOVE", { entityId: line.productId, value: line.name });
        const applyRemove = beginLineRequest(key);
        enqueue(accountId,owner=>apiCartItemRemove(owner,line.id)).then(applyRemove).catch(() => {if(currentAccount.current===accountId){setMutationError("Cart write could not be confirmed");refresh();}});
        return;
      }
      setLines((prev) => prev.map((l) =>
        lineKey({ productId: l.productId, variantId: l.variantId }) === key
          ? { ...l, qty: Math.max(0, Math.min(l.stock, qty)) }
          : l,
      ));
      // Reserve the slot BEFORE the request so responses are applied in the
      // order the customer clicked, not the order the network answered.
      const applyQty = beginLineRequest(key);
      enqueue(accountId,owner=>apiCartItemUpdate(owner,line.id, qty)).then(applyQty).catch(() => {if(currentAccount.current===accountId){setMutationError("Cart write could not be confirmed");refresh();}});
    },
    [isAuthenticated, lines, beginLineRequest, refresh, track,enqueue,loadedOwner,accountId,authLoading],
  );

  const remove = useCallback(
    (productId: string, variantId?: string | null) => {
      const vid = variantId ?? null;
      if (!isAuthenticated) {
        setLines((prev) => {
          const key = lineKey({ productId, variantId: vid });
          const line = prev.find((l) => lineKey({ productId: l.productId, variantId: l.variantId }) === key);
          if (line) track("CART_REMOVE", { entityId: line.productId, value: line.name });
          return prev.filter((l) => lineKey({ productId: l.productId, variantId: l.variantId }) !== key);
        });
        return;
      }
      const key = lineKey({ productId, variantId: vid });
      const line = loadedOwner===accountId ? lines.find((l) => lineKey({ productId: l.productId, variantId: l.variantId }) === key) : undefined;
      if (!line || authLoading) return;
      setMutationError(null);
      track("CART_REMOVE", { entityId: line.productId, value: line.name });
      setLines((prev) => prev.filter((l) => lineKey({ productId: l.productId, variantId: l.variantId }) !== key));
      const applyRemove = beginLineRequest(lineKey({ productId, variantId: vid }));
      enqueue(accountId,owner=>apiCartItemRemove(owner,line.id)).then(applyRemove).catch(() => {if(currentAccount.current===accountId){setMutationError("Cart write could not be confirmed");refresh();}});
    },
    [isAuthenticated, lines, beginLineRequest, refresh, track,enqueue,loadedOwner,accountId,authLoading],
  );

  const clear = useCallback(() => setLines([]), []);

  // A signed-in cart must never appear for a guest or a different account.
  const visibleLines=useMemo(()=>canShowCart(authLoading,loadedOwner,accountId)?lines:[],[authLoading,loadedOwner,accountId,lines]);
  const { count, total } = useMemo(() => ({
    count: visibleLines.reduce((sum, l) => sum + l.qty, 0),
    total: visibleLines.reduce((sum, l) => sum + l.qty * l.price, 0),
  }), [visibleLines]);

  const mutating=pendingMutationCount>0;
  const value = useMemo(
    () => ({ lines:visibleLines, count, total, add, setQty, remove, clear, syncing, mutating, error: cartError||mutationError, reload }),
    [visibleLines, count, total, add, setQty, remove, clear, syncing, mutating, cartError, mutationError, reload],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (ctx === null) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
