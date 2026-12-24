package com.velnox.app.core.customer

import kotlinx.coroutines.runBlocking
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PrimaryOrderReadsTest {
    val id="11111111-1111-4111-8111-111111111111"
    val other="22222222-2222-4222-8222-222222222222"
    val token="a".repeat(64)
    fun row()=JSONObject("""{"id":"$id","orderNumber":"VL-1","shopId":"$other","shopName":"Shop","status":"pending_payment","paymentStatus":"unpaid","paymentEnvironment":"stripe_sandbox","currency":"THB","totalSatang":14300,"shippingSatang":"2000","discountSatang":45,"createdAt":"2026-12-24T00:00:00Z","carrierName":"Carrier","serviceName":"Standard","items":[{"id":"$id","productId":"$other","productName":"Product","variantName":null,"quantity":1,"unitPriceSatang":"12345","subtotalSatang":"12345"}],"email":"must-not-appear@example.invalid"}""")
    fun page()=JSONObject("""{"items":[${row()}],"nextCursor":"$id"}""")
    @Test fun strictlyReadsSandboxAndCursor(){
        assertEquals("14300",PrimaryOrderReadCodec.page(page()).items.single().totalSatang)
        assertEquals("฿143",satangText("14300"))
        assertTrue(runCatching{PrimaryOrderReadCodec.page(page().put("nextCursor",other))}.isFailure)
        val live=JSONObject().put("order",row().put("paymentEnvironment","stripe_live"))
        assertTrue(runCatching{PrimaryOrderReadCodec.detail(live,id)}.isFailure)
        assertTrue(runCatching{PrimaryOrderReadCodec.detail(JSONObject().put("order",row()),other)}.isFailure)
    }
    @Test fun exactBearerRoutesAndSessionFence()=runBlocking{
        var owner=id;var calls=0
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val req=chain.request()
            calls++
            assertEquals("GET",req.method);assertEquals("Bearer $token",req.header("Authorization"));assertNull(req.header("Cookie"));assertNull(req.header("Origin"));assertNull(req.body)
            val expected="https://velshop.pages.dev/api/mobile-auth/provisional/commerce/orders"+when(calls){1->"?cursor=$id";else->"/$id"}
            assertEquals(expected,req.url.toString())
            if(calls==3)owner=other
            val value=if(calls==1)page() else JSONObject().put("order",row())
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(JSONObject().put("success",true).put("data",value).toString().toResponseBody("application/json".toMediaType())).build()
        }.build()){owner}
        assertTrue(api.primaryOrders(token,id) is CustomerResult.Ok)
        assertTrue(api.primaryOrder(token,id) is CustomerResult.Ok)
        assertTrue(api.primaryOrder(token,id) is CustomerResult.Failed)
        assertTrue(api.primaryOrders(token,"bad") is CustomerResult.Failed)
        assertEquals(3,calls)
    }
}
