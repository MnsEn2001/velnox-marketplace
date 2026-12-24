package com.velnox.app.core.customer

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import kotlin.coroutines.resume

data class PrimaryChatThread(val id:String,val shopId:String,val shopName:String,val counterpartyName:String,val lastMessageAt:Long)
data class PrimaryChatText(val id:String,val threadId:String,val clientId:String?,val own:Boolean,val body:String,val createdAt:Long)
data class PrimaryChatThreads(val items:List<PrimaryChatThread>,val nextCursor:String?)
data class PrimaryChatMessages(val thread:PrimaryChatThread,val items:List<PrimaryChatText>,val nextCursor:String?)

internal object PrimaryChatCodec {
    val uuid=Regex("^[0-9a-f]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$")
    fun id(v:String)=v.also{require(uuid.matches(it))}
    fun body(v:String)=v.also{require(it.isNotBlank()&&it.length<=4000&&it.toByteArray(Charsets.UTF_8).size<=16000&&'\u0000' !in it)}
    private fun JSONObject.text(k:String)=(get(k) as String).also{require(it.isNotBlank()&&it.length<=4000)}
    private fun JSONObject.idField(k:String)=id(text(k))
    private fun JSONObject.nullId(k:String):String?{require(has(k));return if(isNull(k))null else idField(k)}
    fun thread(o:JSONObject)=PrimaryChatThread(o.idField("id"),o.idField("shopId"),o.text("shopName"),o.text("counterpartyName"),Instant.parse(o.text("lastMessageAt")).toEpochMilli())
    fun message(o:JSONObject,thread:String):PrimaryChatText {
        require(o.idField("threadId")==thread)
        val own=o.get("own") as Boolean
        require(o.text("senderRole")==if(own)"buyer" else "seller")
        val client=o.nullId("clientId");require((client!=null)==own)
        return PrimaryChatText(o.idField("id"),thread,client,own,body(o.text("body")),Instant.parse(o.text("createdAt")).toEpochMilli())
    }
    private fun <T> page(o:JSONObject,max:Int,parse:(JSONObject)->T,id:(T)->String):Pair<List<T>,String?>{
        val list=o.getJSONArray("items");require(list.length()<=max)
        val rows=(0 until list.length()).map{parse(list.getJSONObject(it))}
        val cursor=o.nullId("nextCursor")
        require(rows.map(id).distinct().size==rows.size&&(cursor==null||rows.size==max&&rows.lastOrNull()?.let(id)==cursor))
        return rows to cursor
    }
    fun threads(o:JSONObject):PrimaryChatThreads{val (items,c)=page(o,30,::thread){it.id};return PrimaryChatThreads(items,c)}
    fun messages(o:JSONObject,id:String):PrimaryChatMessages{
        val thread=thread(o.getJSONObject("thread"));require(thread.id==id)
        val (items,c)=page(o,50,{message(it,id)}){it.id}
        return PrimaryChatMessages(thread,items,c)
    }
    fun started(o:JSONObject,shop:String)=thread(o.getJSONObject("thread")).also{require(it.shopId==shop)}
    fun sent(o:JSONObject,id:String,client:String,body:String)=message(o.getJSONObject("message"),id).also{require(it.own&&it.clientId==client&&it.body==body)}
}

/** Text-only and private: pinned host, no cookie/redirect, bounded payload,
 * cancellation on lifecycle/account/thread change, no legacy chat fallback. */
internal class PrimaryChatRemote(client:OkHttpClient,private val ownerId:()->String?) {
    private val client=client.newBuilder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
    private val tokenRegex=Regex("^[a-f0-9]{64}$")
    private fun unavailable()=CustomerResult.Failed(CustomerError.Server)
    private fun rejected()=CustomerResult.Failed(CustomerError.Rejected)
    private suspend fun <T> request(token:String,owner:String,path:String,body:JSONObject?=null,parse:(JSONObject)->T):CustomerResult<T>{
        if(!PrimaryChatCodec.uuid.matches(owner)||ownerId()!=owner)return rejected()
        if(!tokenRegex.matches(token))return CustomerResult.Failed(CustomerError.Unauthorized)
        val req=Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/chat/"+path)
            .header("Authorization","Bearer "+token).header("X-Velnox-Chat-Owner",owner).header("Accept","application/json").header("Cache-Control","no-store")
            .method(if(body==null)"GET" else "POST",body?.toString()?.toRequestBody("application/json".toMediaType())).build()
        return suspendCancellableCoroutine { cont->
            val call=client.newCall(req)
            cont.invokeOnCancellation{call.cancel()}
            call.enqueue(object:Callback{
                override fun onFailure(call:Call,e:IOException){if(cont.isActive)cont.resume(CustomerResult.Failed(CustomerError.Network))}
                override fun onResponse(call:Call,response:Response){
                    val result:CustomerResult<T> = try{response.use{res->
                        if(!res.isSuccessful) CustomerResult.Failed(when(res.code){401,403->CustomerError.Unauthorized;404->CustomerError.NotFound;400,409,422,429->CustomerError.Rejected;else->CustomerError.Server},if(res.code==429)"RATE_LIMITED" else null)
                        else {
                            val rb=res.body?:throw IOException()
                            require(rb.contentLength()<=1_048_576)
                            val src=rb.source();src.request(1_048_577);require(src.buffer.size<=1_048_576)
                            val json=JSONObject(src.readUtf8());require(json.opt("success")==true)
                            val value=parse(json.getJSONObject("data"))
                            if(ownerId()!=owner)CustomerResult.Failed(CustomerError.Unauthorized) else CustomerResult.Ok(value)
                        }
                    }}catch(_:IOException){CustomerResult.Failed(CustomerError.Network)}catch(_:Exception){unavailable()}
                    if(cont.isActive)cont.resume(result)
                }
            })
        }
    }
    suspend fun threads(token:String,owner:String,cursor:String?):CustomerResult<PrimaryChatThreads>{
        if(cursor!=null&&!PrimaryChatCodec.uuid.matches(cursor))return rejected()
        return request(token,owner,"threads"+(cursor?.let{"?cursor=$it"}?:""),parse=PrimaryChatCodec::threads)
    }
    suspend fun thread(token:String,owner:String,id:String,cursor:String?):CustomerResult<PrimaryChatMessages>{
        if(!PrimaryChatCodec.uuid.matches(id)||cursor!=null&&!PrimaryChatCodec.uuid.matches(cursor))return rejected()
        return request(token,owner,"threads/$id/messages"+(cursor?.let{"?cursor=$it"}?:"")){PrimaryChatCodec.messages(it,id)}
    }
    suspend fun start(token:String,owner:String,shop:String):CustomerResult<PrimaryChatThread>{
        if(!PrimaryChatCodec.uuid.matches(shop))return rejected()
        return request(token,owner,"threads/start",JSONObject().put("shopId",shop)){PrimaryChatCodec.started(it,shop)}
    }
    suspend fun send(token:String,owner:String,id:String,client:String,body:String):CustomerResult<PrimaryChatText>{
        if(runCatching{PrimaryChatCodec.id(id);PrimaryChatCodec.id(client);PrimaryChatCodec.body(body);require(body==body.trim())}.isFailure)return rejected()
        return request(token,owner,"threads/$id/messages",JSONObject().put("clientId",client).put("body",body)){PrimaryChatCodec.sent(it,id,client,body)}
    }
}
