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

class PrimaryChatTest {
    val buyer="11111111-1111-4111-8111-111111111111"
    val shop="22222222-2222-4222-8222-222222222222"
    val thread="33333333-3333-4333-8333-333333333333"
    val client="44444444-4444-4444-8444-444444444444"
    val message="55555555-5555-4555-8555-555555555555"
    val token="a".repeat(64)
    fun row()=JSONObject().put("id",thread).put("shopId",shop).put("shopName","Fixture shop").put("counterpartyName","Fixture shop").put("lastMessageAt","2026-12-24T00:00:00+00:00")
    fun text(own:Boolean)=JSONObject().put("id",message).put("threadId",thread).put("clientId",if(own)client else JSONObject.NULL).put("senderRole",if(own)"buyer" else "seller").put("own",own).put("body","ทดสอบ").put("createdAt","2026-12-24T00:00:00Z")
    fun page()=JSONObject().put("items",JSONArray().put(row())).put("nextCursor",JSONObject.NULL)
    @Test fun strictWireOwnership(){
        assertEquals(shop,PrimaryChatCodec.started(JSONObject().put("thread",row()),shop).shopId)
        assertFalse(PrimaryChatCodec.message(text(false),thread).own)
        assertTrue(runCatching{PrimaryChatCodec.message(text(false).put("clientId",client),thread)}.isFailure)
        assertTrue(runCatching{PrimaryChatCodec.message(text(true).put("senderRole","seller"),thread)}.isFailure)
        assertTrue(runCatching{PrimaryChatCodec.message(text(true),shop)}.isFailure)
        assertTrue(runCatching{PrimaryChatCodec.threads(page().put("nextCursor",thread))}.isFailure)
        assertTrue(runCatching{PrimaryChatCodec.sent(JSONObject().put("message",text(true)),thread,client,"changed")}.isFailure)
    }
    @Test fun canonicalBearerAndReplayAndAccountFence()=runBlocking {
        var owner=buyer;var calls=0;val bodies=mutableListOf<String>()
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val req=chain.request();calls++
            assertTrue(req.url.toString().startsWith("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/chat/"))
            assertEquals("Bearer "+token,req.header("Authorization"));assertEquals(owner,req.header("X-Velnox-Chat-Owner"));assertNull(req.header("Origin"));assertNull(req.header("Cookie"))
            if(req.body!=null){val buffer=Buffer();req.body!!.writeTo(buffer);bodies.add(buffer.readUtf8())}
            val value=when(calls){
                1->{assertEquals("/api/mobile-auth/provisional/commerce/chat/threads/start",req.url.encodedPath);assertEquals(shop,JSONObject(bodies.last()).getString("shopId"));JSONObject().put("thread",row())}
                2->{assertEquals("cursor="+thread,req.url.query);page()}
                3->JSONObject().put("thread",row()).put("items",JSONArray().put(text(false))).put("nextCursor",JSONObject.NULL)
                4,5->{assertEquals(client,JSONObject(bodies.last()).getString("clientId"));JSONObject().put("message",text(true))}
                else->{owner=shop;page()}
            }
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(if(calls==4)503 else 200).message("fixture").body(JSONObject().put("success",true).put("data",value).toString().toResponseBody("application/json".toMediaType())).build()
        }.build()){owner}
        assertTrue(api.primaryChatStart(token,owner,shop) is CustomerResult.Ok)
        assertTrue(api.primaryChatThreads(token,owner,thread) is CustomerResult.Ok)
        assertTrue(api.primaryChatMessages(token,owner,thread) is CustomerResult.Ok)
        assertTrue(api.primaryChatSend(token,owner,thread,client,"ทดสอบ") is CustomerResult.Failed)
        assertTrue(api.primaryChatSend(token,owner,thread,client,"ทดสอบ") is CustomerResult.Ok)
        assertEquals(bodies[1],bodies[2])
        assertTrue(api.primaryChatThreads(token,owner) is CustomerResult.Failed)
        assertTrue(api.primaryChatStart(token,buyer,shop) is CustomerResult.Failed)
        assertTrue(api.primaryChatStart(token,owner,"slug") is CustomerResult.Failed)
        assertEquals(6,calls)
    }
}
