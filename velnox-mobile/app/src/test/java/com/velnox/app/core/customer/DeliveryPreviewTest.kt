package com.velnox.app.core.customer
import kotlinx.coroutines.runBlocking
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
class DeliveryPreviewTest {
    val a="11111111-1111-4111-8111-111111111111"
    val shop="22222222-2222-4222-8222-222222222222"
    val offer="33333333-3333-4333-8333-333333333333"
    val token="a".repeat(64)
    fun response(selected:Boolean)=JSONObject("""{"method":"buyer_selected_carrier","previewOnly":true,"checkoutReady":false,"quoteId":null,"expiresAt":null,"testOnly":false,"currency":"THB","subtotal":"123.45","shippingTotal":${if(selected)"\"20.00\"" else "null"},"discount":${if(selected)"\"0.45\"" else "null"},"total":${if(selected)"\"143.00\"" else "null"},"shops":[{"shopId":"$shop","shopName":"Store","selectedOfferId":${if(selected)"\"$offer\"" else "null"},"options":[{"offerId":"$offer","carrierName":"Carrier","serviceName":"Standard","fee":"20.00","minDays":1,"maxDays":3,"testOnly":false}]}]}""")
    @Test fun exactCarrierSelectionWholeBahtAndReadOnly(){
        val r=DeliveryPreviewRequest(a,cartItemIds=listOf(a),selections=listOf(DeliverySelection(shop,offer)))
        assertEquals("143.00",DeliveryPreviewCodec.decode(response(true),r).total)
        assertNull(DeliveryPreviewCodec.decode(response(false),r.copy(selections=emptyList())).total)
        for (bad in listOf(response(true).put("testOnly",true),response(true).put("checkoutReady",true),
            response(true).put("quoteId",a),response(true).put("total","143.01"),response(true).put("shippingTotal","0.00"))){
            assertTrue(runCatching{DeliveryPreviewCodec.decode(bad,r)}.isFailure)
        }
        assertTrue(runCatching{DeliveryPreviewCodec.decode(response(true),r.copy(selections=emptyList()))}.isFailure)
    }
    @Test fun explicitTestModeNeverDecodesAsReal(){
        val r=DeliveryPreviewRequest(a,cartItemIds=listOf(a),selections=listOf(DeliverySelection(shop,offer)))
        val body=response(true).put("testOnly",true).put("shippingEnvironment","simulation")
        val option=body.getJSONArray("shops").getJSONObject(0).getJSONArray("options").getJSONObject(0)
        option.put("testOnly",true)
        assertEquals("143.00",DeliveryPreviewCodec.decode(body,r.copy(testOnly=true)).total)
        assertTrue(runCatching{DeliveryPreviewCodec.decode(body,r)}.isFailure)
        option.put("testOnly",false)
        assertTrue(runCatching{DeliveryPreviewCodec.decode(body,r.copy(testOnly=true))}.isFailure)
    }
    @Test fun nonbindingReviewRealSubtotalWithoutRate(){
        val r=DeliveryPreviewRequest(a,cartItemIds=listOf(a))
        val body=response(false);val store=body.getJSONArray("shops").getJSONObject(0)
        store.put("deliveryAvailable",false).put("options",org.json.JSONArray())
        val result=DeliveryPreviewCodec.decode(body,r)
        assertEquals("123.45",result.subtotal);assertNull(result.total);assertTrue(result.shops.single().offers.isEmpty())
        store.put("deliveryAvailable",true);assertTrue(runCatching{DeliveryPreviewCodec.decode(body,r)}.isFailure)
        store.remove("deliveryAvailable");assertTrue(runCatching{DeliveryPreviewCodec.decode(body,r)}.isFailure)
    }
    @Test fun apiExactCanonicalPostAndNoDeliveryOfferError()=runBlocking {
        var count=0
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor { chain->
            val r=chain.request();count++
            assertEquals("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/shipping/"+if(count==3)"quote" else "review",r.url.toString())
            assertEquals("POST",r.method);assertEquals("Bearer $token",r.header("Authorization"));assertNull(r.header("Cookie"));assertNull(r.header("Origin"))
            val json=JSONObject(Buffer().also{r.body!!.writeTo(it)}.readUtf8())
            assertEquals(a,json.getString("addressId"))
            if(count==1)assertEquals(a,json.getJSONArray("cartItemIds").getString(0))
            else assertEquals(a,json.getJSONObject("buyNow").getString("productId"))
            val data=when(count){1->"""{"success":true,"data":${response(true)}}""";2->"""{"success":false,"error":{"code":"UNAVAILABLE"}}""";else->"""{"success":false,"error":{"code":"NO_DELIVERY_OFFERS"}}"""}
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(when(count){1->200;2->503;else->422}).message("result")
                .body(data.toResponseBody("application/json".toMediaType())).build()
        }.build())
        val r=DeliveryPreviewRequest(a,cartItemIds=listOf(a),selections=listOf(DeliverySelection(shop,offer)))
        assertEquals("143.00",(api.deliveryPreview(token,r) as CustomerResult.Ok).value.total)
        val rejected=api.deliveryPreview(token,DeliveryPreviewRequest(a,buyNow=CheckoutLine(a,null,1))) as CustomerResult.Failed
        assertEquals("NO_DELIVERY_OFFERS",rejected.message)
        assertEquals(3,count)
    }
    @Test fun deliveryPreviewRequiresEchoFromCurrentAccountWhenAvailable()=runBlocking {
        val input=DeliveryPreviewRequest(a,cartItemIds=listOf(a),selections=listOf(DeliverySelection(shop,offer)))
        val owner=a
        for (echo in listOf(owner,shop)) {
            val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
                val req=chain.request();assertEquals(owner,req.header("X-Velnox-Commerce-Owner"))
                val envelope=JSONObject().put("success",true).put("data",response(true).put("owner",echo))
                Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                  .body(envelope.toString().toResponseBody("application/json".toMediaType())).build()
            }.build()){owner}
            val result=api.deliveryPreview(token,input)
            if(echo==owner)assertTrue(result is CustomerResult.Ok) else assertTrue(result is CustomerResult.Failed)
        }
    }
}
