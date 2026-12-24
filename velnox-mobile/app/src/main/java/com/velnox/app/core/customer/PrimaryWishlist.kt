package com.velnox.app.core.customer

import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import kotlin.coroutines.resume

data class PrimaryWishlistProduct(val id:String,val shopId:String,val name:String,val shopName:String,val priceSatang:Long,val inStock:Boolean,val imageMediaId:String?)
data class PrimaryWishlistItem(val productId:String,val savedAt:Long,val product:PrimaryWishlistProduct?)
data class PrimaryWishlistPage(val items:List<PrimaryWishlistItem>,val nextCursor:String?)

internal object PrimaryWishlistCodec {
    private val uuid=PrimaryChatCodec.uuid
    private fun JSONObject.text(k:String)=(get(k) as String).also{require(it.isNotBlank()&&it.length<=4000)}
    private fun JSONObject.id(k:String)=text(k).also{require(uuid.matches(it))}
    private fun JSONObject.nullId(k:String):String?{require(has(k));return if(isNull(k))null else id(k)}
    fun page(data:JSONObject):PrimaryWishlistPage {
        val array=data.getJSONArray("items");require(array.length()<=30)
        val items=(0 until array.length()).map { i ->
            val row=array.getJSONObject(i);val id=row.id("productId")
            require(row.has("product"))
            val p=if(row.isNull("product"))null else row.getJSONObject("product").let{
                require(it.id("id")==id&&it.text("currency")=="THB")
                val raw=it.text("priceSatang");require(raw.matches(Regex("^[0-9]{1,16}$")))
                val price=raw.toLong();require(price<=9_007_199_254_740_991L)
                PrimaryWishlistProduct(id,it.id("shopId"),it.text("name"),it.text("shopName"),price,it.get("inStock") as Boolean,it.nullId("imageMediaId"))
            }
            PrimaryWishlistItem(id,Instant.parse(row.text("savedAt")).toEpochMilli(),p)
        }
        val cursor=data.nullId("nextCursor");require(items.map{it.productId}.distinct().size==items.size)
        require(cursor==null||items.size==30&&items.last().productId==cursor)
        return PrimaryWishlistPage(items,cursor)
    }
    fun state(data:JSONObject,product:String,expected:Boolean):Boolean {
        require(data.id("productId")==product)
        val saved=data.get("saved") as Boolean;require(saved==expected);return saved
    }
}

internal class PrimaryWishlistRemote(client:OkHttpClient,private val ownerId:()->String?){
    private val client=client.newBuilder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
    private val uuid=PrimaryChatCodec.uuid
    private val tokenRegex=Regex("^[a-f0-9]{64}$")
    private fun rejected()=CustomerResult.Failed(CustomerError.Rejected)
    private suspend fun <T> request(token:String,owner:String,path:String,body:JSONObject?=null,parse:(JSONObject)->T):CustomerResult<T>{
        if(!uuid.matches(owner)||ownerId()!=owner||!tokenRegex.matches(token))return rejected()
        val req=Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/wishlist/items"+path)
            .header("Authorization","Bearer "+token).header("X-Velnox-Wishlist-Owner",owner)
            .header("Accept","application/json").header("Cache-Control","no-store")
            .method(if(body==null)"GET" else "POST",body?.toString()?.toRequestBody("application/json".toMediaType())).build()
        return suspendCancellableCoroutine { cont ->
            val call=client.newCall(req);cont.invokeOnCancellation{call.cancel()}
            call.enqueue(object:Callback {
                override fun onFailure(call:Call,e:IOException){if(cont.isActive)cont.resume(CustomerResult.Failed(CustomerError.Network))}
                override fun onResponse(call:Call,response:Response){
                    val result:CustomerResult<T> = try{response.use { res ->
                        if(ownerId()!=owner)rejected()
                        else if(!res.isSuccessful)CustomerResult.Failed(when(res.code){401->CustomerError.Unauthorized;403,400,409,422,429->CustomerError.Rejected;404->CustomerError.NotFound;else->CustomerError.Server})
                        else{
                            val rb=res.body?:throw IOException();require(rb.contentLength()<=1_048_576)
                            val src=rb.source();src.request(1_048_577);require(src.buffer.size<=1_048_576)
                            val json=JSONObject(src.readUtf8());require(json.opt("success")==true)
                            val value=parse(json.getJSONObject("data"))
                            if(ownerId()!=owner)rejected() else CustomerResult.Ok(value)
                        }
                    }}catch(_:IOException){CustomerResult.Failed(CustomerError.Network)}catch(_:Exception){CustomerResult.Failed(CustomerError.Server)}
                    if(cont.isActive)cont.resume(result)
                }
            })
        }
    }
    suspend fun page(token:String,owner:String,cursor:String?):CustomerResult<PrimaryWishlistPage>{
        if(cursor!=null&&!uuid.matches(cursor))return rejected()
        return request(token,owner,cursor?.let{"?cursor=$it"}?:"",parse=PrimaryWishlistCodec::page)
    }
    suspend fun set(token:String,owner:String,product:String,saved:Boolean):CustomerResult<Boolean>{
        if(!uuid.matches(product))return rejected()
        return request(token,owner,"/state",JSONObject().put("productId",product).put("saved",saved)){PrimaryWishlistCodec.state(it,product,saved)}
    }
}
