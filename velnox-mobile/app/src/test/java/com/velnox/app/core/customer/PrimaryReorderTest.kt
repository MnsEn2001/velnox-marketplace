package com.velnox.app.core.customer
import kotlinx.coroutines.runBlocking
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PrimaryReorderTest{
    private val owner="11111111-1111-4111-8111-111111111111"
    private val other="22222222-2222-4222-8222-222222222222"
    private val order="33333333-3333-4333-8333-333333333333"
    private val request="44444444-4444-4444-8444-444444444444"
    private val token="a".repeat(64)
    private fun value()=JSONObject().put("owner",owner).put("orderId",order).put("requestId",request).put("cartOnly",true).put("alreadyApplied",true).put("addedLines",2).put("addedUnits",3)
    @Test fun strictReceipt(){
        assertEquals(3,ReorderCodec.decode(value(),owner,order,request).addedUnits)
        assertTrue(runCatching{ReorderCodec.decode(value().put("owner",other),owner,order,request)}.isFailure)
        assertTrue(runCatching{ReorderCodec.decode(value().put("requestId",other),owner,order,request)}.isFailure)
        assertTrue(runCatching{ReorderCodec.decode(value().put("cartOnly",false),owner,order,request)}.isFailure)
        assertTrue(runCatching{ReorderCodec.decode(value().put("addedUnits",1),owner,order,request)}.isFailure)
        assertTrue(runCatching{ReorderCodec.decode(value().put("addedLines",2.5),owner,order,request)}.isFailure)
    }
    @Test fun exactOriginRetryAndOwnerChange()=runBlocking{
        var current=owner;var calls=0;val bodies=mutableListOf<String>()
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val r=chain.request();calls++
            assertEquals("https://velshop.pages.dev/api/mobile-auth/provisional/reorder",r.url.toString())
            assertEquals("POST",r.method);assertEquals("Bearer "+token,r.header("Authorization"));assertEquals(owner,r.header("X-Velnox-Reorder-Owner"));assertNull(r.header("Cookie"));assertNull(r.header("Origin"))
            val buffer=Buffer();r.body!!.writeTo(buffer);bodies.add(buffer.readUtf8())
            if(calls==3)current=other
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(if(calls==1)503 else 200).message("fixture").body(JSONObject().put("success",true).put("data",value()).toString().toResponseBody("application/json".toMediaType())).build()
        }.build()){current}
        assertTrue(api.primaryReorder(token,owner,order,request) is CustomerResult.Failed)
        assertTrue(api.primaryReorder(token,owner,order,request) is CustomerResult.Ok)
        assertEquals(bodies[0],bodies[1]);assertEquals(request,JSONObject(bodies[0]).getString("requestId"))
        assertTrue(api.primaryReorder(token,owner,order,request) is CustomerResult.Failed)
        assertTrue(api.primaryReorder(token,owner,order,request) is CustomerResult.Failed)
        assertEquals(3,calls)
    }
}
