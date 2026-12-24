import {expect,test} from "bun:test";
import {canShowCart,canPersistGuestCart} from "../src/lib/cart-scope";
test("only the matching session can see its cart; never persist server lines as guest",()=>{
 expect(canShowCart(true,"buyer-a","buyer-a")).toBe(false);
 expect(canShowCart(false,"buyer-a","buyer-b")).toBe(false);
 expect(canShowCart(false,"buyer-a",null)).toBe(false);
 expect(canShowCart(false,"buyer-a","buyer-a")).toBe(true);
 expect(canShowCart(false,null,null)).toBe(true);
 expect(canPersistGuestCart(false,false,"buyer-a",null)).toBe(false);
 expect(canPersistGuestCart(false,true,null,"buyer-a")).toBe(false);
 expect(canPersistGuestCart(false,false,null,null)).toBe(true);
});
