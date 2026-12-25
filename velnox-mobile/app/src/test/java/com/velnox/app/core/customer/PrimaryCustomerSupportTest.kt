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
class PrimaryCustomerSupportTest {
    private val owner="11111111-1111-4111-8111-111111111111"
    private val other="22222222-2222-4222-8222-222222222222"
    private val id="33333333-3333-4333-8333-333333333333"
    private val client="44444444-4444-4444-8444-444444444444"
    private val token="a".repeat(64)
    private fun row()=JSONObject().put("id",id).put("category","account").put("description","Fixture support issue").put("state","open").put("response",JSONObject.NULL).put("createdAt","2026-12-25T00:00:00Z").put("updatedAt","2026-12-25T00:00:00Z")
    private fun data()=JSONObject().put("owner",owner).put("items",JSONArray().put(row()))
    @Test fun strictProjection(){
        assertEquals(id,CustomerSupportCodec.decode(data(),owner).single().id)
        assertTrue(runCatching{CustomerSupportCodec.decode(data(),other)}.isFailure)
        assertTrue(runCatching{CustomerSupportCodec.decode(data().put("items",JSONArray().put(row().put("state","closed"))),owner)}.isFailure)
        assertTrue(runCatching{CustomerSupportCodec.decode(data().put("items",JSONArray().put(row()).put(row())),owner)}.isFailure)
        assertTrue(runCatching{CustomerSupportCodec.body(CustomerSupportAction("submit",client,"account","short"))}.isFailure)
        assertTrue(runCatching{CustomerSupportCodec.body(CustomerSupportAction("submit",client,"account","line break\nnot allowed"))}.isFailure)
    }
    @Test fun nativeSignedOwnerAndRetryFence()=runBlocking{
        var current=owner;var calls=0;val bodies=mutableListOf<String>()
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val r=chain.request();calls++
            assertEquals("https://velshop.pages.dev/api/mobile-auth/provisional/customer-support",r.url.toString())
            assertEquals("Bearer "+token,r.header("Authorization"));assertEquals(owner,r.header("X-Velnox-Support-Owner"))
            assertNull(r.header("Cookie"));assertNull(r.header("Origin"))
            r.body?.let{val buffer=Buffer();it.writeTo(buffer);bodies.add(buffer.readUtf8())}
            if(calls==4)current=other
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(if(calls==2)503 else 200).message("fixture").body(JSONObject().put("success",true).put("data",data()).toString().toResponseBody("application/json".toMediaType())).build()
        }.build()){current}
        val action=CustomerSupportAction("submit",client,"account","Fixture support issue")
        assertTrue(api.primaryCustomerSupport(token,owner) is CustomerResult.Ok)
        assertTrue(api.primaryCustomerSupport(token,owner,action) is CustomerResult.Failed)
        assertTrue(api.primaryCustomerSupport(token,owner,action) is CustomerResult.Ok)
        assertEquals(bodies[0],bodies[1]);assertEquals(client,JSONObject(bodies[0]).getString("clientId"))
        assertTrue(api.primaryCustomerSupport(token,owner) is CustomerResult.Failed)
        assertTrue(api.primaryCustomerSupport(token,owner) is CustomerResult.Failed)
        assertEquals(4,calls)
    }
}
