package com.velnox.app.core.customer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PrimaryTestPurchaseTest{
    private val f=DeliveryPreviewTest()
    private fun batch()=JSONObject().put("id",f.a).put("testOnly",true).put("shippingEnvironment","simulation").put("paymentEnvironment","stripe_sandbox").put("currency","THB").put("fulfillable",false).put("expiresAt","2030-01-01T00:00:00Z").put("status","open").put("amountSatang",14300)
    @Test fun strictIsolatedMode(){
        assertTrue(PrimaryTestPurchaseCodec.available(batch().put("enabled",true)))
        assertFalse(PrimaryTestPurchaseCodec.available(batch().put("enabled",true).put("fulfillable",true)))
        assertEquals(14300L,PrimaryTestPurchaseCodec.batch(batch(),f.a,14300).amountSatang)
        assertTrue(runCatching{PrimaryTestPurchaseCodec.batch(batch(),f.shop,14300)}.isFailure)
        assertTrue(runCatching{PrimaryTestPurchaseCodec.batch(batch(),f.a,14400)}.isFailure)
        assertTrue(runCatching{PrimaryTestPurchaseCodec.batch(batch().put("checkoutUrl","https://checkout.stripe.com.evil.invalid"),f.a,14300,true)}.isFailure)
        assertTrue(runCatching{PrimaryTestPurchaseCodec.batch(batch().put("checkoutUrl","https://checkout.stripe.com/c/pay/cs_test_example"),f.a,14300,false)}.isFailure)
    }
    @Test fun exactAmountAndRetryIdentity(){
        assertEquals(14300L,PrimaryTestPurchaseCodec.amount("143.00"))
        assertNull(PrimaryTestPurchaseCodec.amount("143.01"))
        val r=DeliveryPreviewRequest(f.a,cartItemIds=listOf(f.a),selections=listOf(DeliverySelection(f.shop,f.offer)),testOnly=true)
        val id=PrimaryTestPurchaseCodec.fingerprint(f.a,r,14300)
        assertEquals(id,PrimaryTestPurchaseCodec.fingerprint(f.a,r,14300))
        assertNotEquals(id,PrimaryTestPurchaseCodec.fingerprint(f.shop,r,14300))
        assertNotEquals(id,PrimaryTestPurchaseCodec.fingerprint(f.a,r,14400))
        assertTrue(runCatching{PrimaryTestPurchaseCodec.issueBody(r.copy(testOnly=false),f.a,14300)}.isFailure)
    }
}
