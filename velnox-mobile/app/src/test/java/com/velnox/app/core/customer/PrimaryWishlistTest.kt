package com.velnox.app.core.customer

import com.velnox.app.feature.wishlist.PrimaryWishlistState
import kotlinx.coroutines.runBlocking
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PrimaryWishlistTest {
    private val buyer="11111111-1111-4111-8111-111111111111"
    private val other="22222222-2222-4222-8222-222222222222"
    private val product="33333333-3333-4333-8333-333333333333"
    private val media="44444444-4444-4444-8444-444444444444"
    private val token="a".repeat(64)
    private fun row()=JSONObject().put("productId",product).put("savedAt","2026-12-24T00:00:00Z").put("product",JSONObject()
        .put("id",product).put("shopId",other).put("name","Fixture").put("shopName","Fixture store").put("currency","THB")
        .put("priceSatang","12345").put("inStock",true).put("imageMediaId",media))
    private fun page(saved:Boolean)=JSONObject().put("items",if(saved)JSONArray().put(row())else JSONArray()).put("nextCursor",JSONObject.NULL)
    @Test fun strictPublicProductAndTombstone(){
        val p=PrimaryWishlistCodec.page(page(true)).items.single().product!!
        assertEquals(12345L,p.priceSatang);assertEquals(media,p.imageMediaId)
        val tomb=JSONObject().put("items",JSONArray().put(row().put("product",JSONObject.NULL))).put("nextCursor",JSONObject.NULL)
        assertNull(PrimaryWishlistCodec.page(tomb).items.single().product)
        assertTrue(runCatching{PrimaryWishlistCodec.page(page(true).put("nextCursor",product))}.isFailure)
        val invalid=row();invalid.getJSONObject("product").put("id",other)
        assertTrue(runCatching{PrimaryWishlistCodec.page(JSONObject().put("items",JSONArray().put(invalid)).put("nextCursor",JSONObject.NULL))}.isFailure)
        assertTrue(runCatching{PrimaryWishlistCodec.state(JSONObject().put("productId",product).put("saved",false),product,true)}.isFailure)
    }
    @Test fun canonicalTransportExplicitStateAndOwnerFence()=runBlocking{
        var owner=buyer;var calls=0;val bodies=mutableListOf<String>()
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val req=chain.request()
            assertTrue(req.url.toString().startsWith("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/wishlist/items"))
            assertEquals("Bearer "+token,req.header("Authorization"));assertEquals(buyer,req.header("X-Velnox-Wishlist-Owner"))
            assertNull(req.header("Origin"));assertNull(req.header("Cookie"));calls++
            val data=if(req.method=="POST"){
                val buffer=Buffer();req.body!!.writeTo(buffer);bodies.add(buffer.readUtf8())
                JSONObject().put("productId",product).put("saved",true)
            }else page(true)
            if(calls==3)owner=other
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(if(calls==1)503 else 200).message("fixture").body(JSONObject().put("success",true).put("data",data).toString().toResponseBody("application/json".toMediaType())).build()
        }.build()){owner}
        assertTrue(api.primaryWishlistSet(token,buyer,product,true) is CustomerResult.Failed)
        assertTrue(api.primaryWishlistSet(token,buyer,product,true) is CustomerResult.Ok)
        assertEquals(bodies[0],bodies[1]);assertEquals(true,JSONObject(bodies[0]).get("saved"))
        assertTrue(api.primaryWishlist(token,buyer,null) is CustomerResult.Failed)
        assertTrue(api.primaryWishlist(token,buyer,null) is CustomerResult.Failed)
        assertEquals(3,calls)
    }
    @Test fun ambiguityClearsVisibleStateUntilAuthoritativeReload()=runBlocking {
        var owner=buyer;var saved=false;var writes=0
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val req=chain.request()
            val post=req.method=="POST"
            if(post){val buffer=Buffer();req.body!!.writeTo(buffer);saved=JSONObject(buffer.readUtf8()).getBoolean("saved");writes++}
            val data=if(post)JSONObject().put("productId",product).put("saved",saved)else page(saved)
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(if(post&&writes==1)503 else 200).message("fixture").body(JSONObject().put("success",true).put("data",data).toString().toResponseBody("application/json".toMediaType())).build()
        }.build()){owner}
        val repository=CustomerRepository(api,{token})
        PrimaryWishlistState.bind(null);PrimaryWishlistState.bind(buyer)
        try{
            assertTrue(PrimaryWishlistState.load(repository,buyer){owner} is CustomerResult.Ok)
            assertTrue(PrimaryWishlistState.set(repository,buyer,{owner},product,true) is CustomerResult.Failed)
            assertEquals(LoadStatus.Failed,PrimaryWishlistState.status(buyer));assertTrue(PrimaryWishlistState.items(buyer).isEmpty())
            assertTrue(PrimaryWishlistState.set(repository,buyer,{owner},product,false) is CustomerResult.Failed)
            assertEquals(1,writes)
            assertTrue(PrimaryWishlistState.load(repository,buyer){owner} is CustomerResult.Ok)
            assertEquals(product,PrimaryWishlistState.items(buyer).single().productId)
            owner=other;assertTrue(PrimaryWishlistState.items(other).isEmpty())
            assertTrue(PrimaryWishlistState.set(repository,buyer,{owner},product,false) is CustomerResult.Failed)
            assertEquals(1,writes)
        }finally{PrimaryWishlistState.bind(null)}
    }
}
