import {test} from "node:test";
import assert from "node:assert/strict";
import {parseQuoteRequest,parseTestQuoteRequest} from "../src/modules/shipping/buyer-shipping.js";
test("opaque deterministic delivery option IDs accept only explicit test shipping parser",()=>{
 const input={addressId:"11111111-1111-4111-8111-111111111111",cartItemIds:["11111111-1111-4111-8111-111111111111"],selections:[{shopId:"22222222-2222-4222-8222-222222222222",offerId:"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"}]};
 assert(parseTestQuoteRequest(input).success);
 assert(!parseQuoteRequest(input).success);
 assert(!parseTestQuoteRequest({...input,addressId:"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"}).success);
 assert(!parseTestQuoteRequest({...input,selections:[{...input.selections[0],offerId:"not-a-uuid"}]}).success);
});
