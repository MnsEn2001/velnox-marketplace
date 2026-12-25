package com.velnox.app.core.customer

import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import kotlin.coroutines.resume

data class CustomerSupportTicket(val id:String,val category:String,val description:String,val state:String,val response:String?,val updatedAt:String)
data class CustomerSupportAction(val action:String,val clientId:String?=null,val category:String?=null,val description:String?=null,val ticketId:String?=null)
internal object CustomerSupportCodec {
    val categories=setOf("account","shopping","payment","delivery","other")
    private val states=setOf("open","acknowledged","withdrawn","closed")
    private val uuid=PrimaryChatCodec.uuid
    private fun plain(value:String,min:Int,max:Int)=value==value.trim()&&value.codePointCount(0,value.length) in min..max&&value.none{it.code<32||it.code in 127..159}
    fun body(a:CustomerSupportAction):JSONObject=when(a.action){
        "submit"->{require(a.clientId!=null&&uuid.matches(a.clientId)&&a.category in categories&&a.description!=null&&plain(a.description,10,500)&&a.ticketId==null);JSONObject().put("action","submit").put("clientId",a.clientId).put("category",a.category).put("description",a.description)}
        "withdraw"->{require(a.ticketId!=null&&uuid.matches(a.ticketId)&&a.clientId==null&&a.category==null&&a.description==null);JSONObject().put("action","withdraw").put("ticketId",a.ticketId)}
        else->throw IllegalArgumentException("Invalid action")
    }
    fun decode(data:JSONObject,owner:String):List<CustomerSupportTicket>{
        require(data.opt("owner")==owner&&uuid.matches(owner))
        val rows=data.getJSONArray("items");require(rows.length()<=30)
        val items=(0 until rows.length()).map{i->
            val t=rows.getJSONObject(i)
            val id=t.get("id") as String;val category=t.get("category") as String;val description=t.get("description") as String;val state=t.get("state") as String
            require(t.has("response"));val response=if(t.isNull("response"))null else t.get("response") as String
            val created=Instant.parse(t.get("createdAt") as String);val updated=t.get("updatedAt") as String
            require(uuid.matches(id)&&category in categories&&state in states&&plain(description,10,500)&&Instant.parse(updated)>=created&&
                (response==null||plain(response,1,500))&&!(state=="open"&&response!=null)&&!(state in setOf("acknowledged","closed")&&response==null))
            CustomerSupportTicket(id,category,description,state,response,updated)
        }
        require(items.map{it.id}.distinct().size==items.size);return items
    }
}
internal class CustomerSupportRemote(client:OkHttpClient,private val ownerId:()->String?){
    private val client=client.newBuilder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
    private val tokenRegex=Regex("^[a-f0-9]{64}$")
    suspend fun tickets(token:String,owner:String,action:CustomerSupportAction?):CustomerResult<List<CustomerSupportTicket>>{
        if(!PrimaryChatCodec.uuid.matches(owner)||ownerId()!=owner||!tokenRegex.matches(token))return CustomerResult.Failed(CustomerError.Unauthorized)
        val body=if(action==null)null else runCatching{CustomerSupportCodec.body(action)}.getOrElse{return CustomerResult.Failed(CustomerError.Rejected)}
        val req=Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/customer-support")
            .header("Authorization","Bearer "+token).header("X-Velnox-Support-Owner",owner).header("Accept","application/json").header("Cache-Control","no-store")
            .method(if(body==null)"GET" else "POST",body?.toString()?.toRequestBody("application/json".toMediaType())).build()
        return suspendCancellableCoroutine { cont->
            val call=client.newCall(req);cont.invokeOnCancellation{call.cancel()}
            call.enqueue(object:Callback{
                override fun onFailure(call:Call,e:IOException){if(cont.isActive)cont.resume(CustomerResult.Failed(CustomerError.Network))}
                override fun onResponse(call:Call,response:Response){
                    val result=try{response.use{r->
                        if(!r.isSuccessful)CustomerResult.Failed(when(r.code){401,403->CustomerError.Unauthorized;404->CustomerError.NotFound;400,409,429->CustomerError.Rejected;else->CustomerError.Server},if(r.code==429)"RATE_LIMITED" else null)
                        else{
                            val rb=r.body?:throw IOException();require(rb.contentLength()<=262144)
                            val src=rb.source();src.request(262145);require(src.buffer.size<=262144)
                            val json=JSONObject(src.readUtf8());require(json.opt("success")==true)
                            val value=CustomerSupportCodec.decode(json.getJSONObject("data"),owner)
                            if(ownerId()!=owner)CustomerResult.Failed(CustomerError.Unauthorized)else CustomerResult.Ok(value)
                        }
                    }}catch(_:IOException){CustomerResult.Failed(CustomerError.Network)}catch(_:Exception){CustomerResult.Failed(CustomerError.Server)}
                    if(cont.isActive)cont.resume(result)
                }
            })
        }
    }
}
