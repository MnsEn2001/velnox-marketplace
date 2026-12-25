package com.velnox.app.core.customer
import kotlinx.coroutines.runBlocking
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PrimaryPersonalizationTest {
    private val owner="11111111-1111-4111-8111-111111111111"
    private val other="22222222-2222-4222-8222-222222222222"
    private val product="33333333-3333-4333-8333-333333333333"
    private val related="44444444-4444-4444-8444-444444444444"
    private val token="a".repeat(64)
    private fun row(id:String)=JSONObject().put("productId",id).put("name","Fixture product").put("shopName","Fixture shop")
    private fun data(enabled:Boolean)=JSONObject().put("owner",owner).put("enabled",enabled).put("windowDays",30)
        .put("recent",if(enabled)JSONArray().put(row(product).put("viewedAt","2026-12-25T00:00:00Z"))else JSONArray())
        .put("recommendations",if(enabled)JSONArray().put(row(related))else JSONArray())
    @Test fun strictPrivacyResponse(){
        assertFalse(PersonalizationCodec.decode(data(false),owner).enabled)
        assertEquals(related,PersonalizationCodec.decode(data(true),owner).recommendations.single().productId)
        assertTrue(runCatching{PersonalizationCodec.decode(data(true),other)}.isFailure)
        assertTrue(runCatching{PersonalizationCodec.decode(data(true).put("enabled",false),owner)}.isFailure)
        assertTrue(runCatching{PersonalizationCodec.decode(data(true).put("recommendations",JSONArray().put(row(product))),owner)}.isFailure)
        assertTrue(runCatching{PersonalizationCodec.body("disable",product)}.isFailure)
        assertTrue(runCatching{PersonalizationCodec.body("view",null)}.isFailure)
    }
    @Test fun exactOwnerRouteAndConsentResponse()=runBlocking{
        var current=owner;var calls=0
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val r=chain.request();calls++
            assertEquals("https://velshop.pages.dev/api/mobile-auth/provisional/personalization",r.url.toString())
            assertEquals("Bearer "+token,r.header("Authorization"))
            assertEquals(owner,r.header("X-Velnox-Personalization-Owner"))
            assertNull(r.header("Cookie"));assertNull(r.header("Origin"))
            if(calls==1)assertEquals("GET",r.method)
            else {assertEquals("POST",r.method);val b=Buffer();r.body!!.writeTo(b);val json=JSONObject(b.readUtf8())
                assertEquals(if(calls==2)"enable" else if(calls==3)"view" else "disable",json.getString("action"))
                if(calls==3)assertEquals(product,json.getString("productId"))else assertEquals(1,json.length())
            }
            if(calls==4)current=other
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body(JSONObject().put("success",true).put("data",data(calls==2||calls==3)).toString().toResponseBody("application/json".toMediaType())).build()
        }.build()){current}
        val off=api.primaryPersonalization(token,owner) as CustomerResult.Ok;assertFalse(off.value.enabled)
        val on=api.primaryPersonalization(token,owner,"enable") as CustomerResult.Ok;assertTrue(on.value.enabled)
        assertTrue(api.primaryPersonalization(token,owner,"view",product) is CustomerResult.Ok)
        assertTrue(api.primaryPersonalization(token,owner,"disable") is CustomerResult.Failed)
        assertTrue(api.primaryPersonalization(token,owner) is CustomerResult.Failed);assertEquals(4,calls)
    }
}
