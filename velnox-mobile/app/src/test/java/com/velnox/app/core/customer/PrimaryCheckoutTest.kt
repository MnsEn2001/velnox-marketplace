package com.velnox.app.core.customer

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant

class PrimaryCheckoutTest {
    private val fixture=DeliveryPreviewTest()
    private fun state()=JSONObject().put("testOnly",true).put("paymentEnvironment","stripe_sandbox").put("currency","THB")
    @Test fun explicitReadyAndStrictQuote(){
        val status=state().put("enabled",true).put("realRatesAvailable",true)
        assertTrue(PrimaryCheckoutCodec.available(status))
        assertFalse(PrimaryCheckoutCodec.available(status.put("realRatesAvailable",false)))
        val request=DeliveryPreviewRequest(fixture.a,cartItemIds=listOf(fixture.a),selections=listOf(DeliverySelection(fixture.shop,fixture.offer)))
        val quote=fixture.response(true).put("previewOnly",false).put("checkoutReady",true).put("paymentTestOnly",true)
            .put("paymentEnvironment","stripe_sandbox").put("expiresAt",Instant.now().plusSeconds(120).toString()).put("quoteId",fixture.a)
        assertEquals("143.00",PrimaryCheckoutCodec.quote(quote,request).preview.total)
        assertTrue(runCatching{PrimaryCheckoutCodec.quote(quote.put("paymentTestOnly",false),request)}.isFailure)
    }
    @Test fun onlySandboxProviderUrl(){
        val order=state().put("id",fixture.a).put("status","open").put("amountSatang",14300)
            .put("checkoutUrl","https://checkout.stripe.com/c/pay/cs_test_fixture")
        assertEquals(14300L,PrimaryCheckoutCodec.order(order).amountSatang)
        assertTrue(runCatching{PrimaryCheckoutCodec.order(order.put("checkoutUrl","https://checkout.stripe.com.evil.invalid"))}.isFailure)
        assertTrue(runCatching{PrimaryCheckoutCodec.order(order.put("checkoutUrl",JSONObject.NULL).put("testOnly",false))}.isFailure)
    }
}
