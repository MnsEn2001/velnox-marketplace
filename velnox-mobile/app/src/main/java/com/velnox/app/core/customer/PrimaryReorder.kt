package com.velnox.app.core.customer

import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import kotlin.coroutines.resume

data class ReorderReceipt(val orderId:String,val requestId:String,val addedLines:Int,val addedUnits:Int,val alreadyApplied:Boolean)
internal object ReorderCodec{
    val uuid=PrimaryChatCodec.uuid
    fun body(order:String,request:String):JSONObject{
        require(uuid.matches(order)&&uuid.matches(request))
        return JSONObject().put("orderId",order).put("requestId",request)
    }
    fun decode(data:JSONObject,owner:String,order:String,request:String):ReorderReceipt{
        require(data.opt("owner")==owner&&data.opt("orderId")==order&&data.opt("requestId")==request&&data.opt("cartOnly")==true)
        fun integer(key:String):Int {val v=data.get(key) as Number;require(v.toDouble()==v.toInt().toDouble());return v.toInt()}
        val lines=integer("addedLines");val units=integer("addedUnits");require(lines in 1..100&&units in lines..lines*99)
        return ReorderReceipt(order,request,lines,units,data.get("alreadyApplied") as Boolean)
    }
}
internal class PrimaryReorderRemote(client:OkHttpClient,private val ownerId:()->String?){
    private val client=client.newBuilder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
    suspend fun reorder(token:String,owner:String,order:String,request:String):CustomerResult<ReorderReceipt>{
        if(!ReorderCodec.uuid.matches(owner)||ownerId()!=owner||!Regex("^[a-f0-9]{64}$").matches(token))return CustomerResult.Failed(CustomerError.Unauthorized)
        val b=runCatching{ReorderCodec.body(order,request)}.getOrElse{return CustomerResult.Failed(CustomerError.Rejected)}
        val req=Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/reorder")
            .header("Authorization","Bearer "+token).header("X-Velnox-Reorder-Owner",owner).header("Accept","application/json").header("Cache-Control","no-store")
            .post(b.toString().toRequestBody("application/json".toMediaType())).build()
        return suspendCancellableCoroutine {cont->
            val call=client.newCall(req);cont.invokeOnCancellation{call.cancel()}
            call.enqueue(object:Callback{
                override fun onFailure(call:Call,e:IOException){if(cont.isActive)cont.resume(CustomerResult.Failed(CustomerError.Network))}
                override fun onResponse(call:Call,response:Response){
                    val result=try{response.use{r->
                        if(!r.isSuccessful){
                            val code=runCatching{JSONObject(r.peekBody(2048).string()).optJSONObject("error")?.optString("code")}.getOrNull()
                            CustomerResult.Failed(when(r.code){401,403->CustomerError.Unauthorized;404->CustomerError.NotFound;400,409,429->CustomerError.Rejected;else->CustomerError.Server},code?.takeIf{it in setOf("PRODUCT_UNAVAILABLE","STOCK_UNAVAILABLE","CART_CHANGED","CART_LIMIT","ORDER_NOT_ELIGIBLE","RATE_LIMITED")})
                        }else{
                            val rb=r.body?:throw IOException();require(rb.contentLength()<=4096)
                            val source=rb.source();source.request(4097);require(source.buffer.size<=4096)
                            val json=JSONObject(source.readUtf8());require(json.opt("success")==true)
                            val value=ReorderCodec.decode(json.getJSONObject("data"),owner,order,request)
                            if(ownerId()!=owner)CustomerResult.Failed(CustomerError.Unauthorized)else CustomerResult.Ok(value)
                        }
                    }}catch(_:IOException){CustomerResult.Failed(CustomerError.Network)}catch(_:Exception){CustomerResult.Failed(CustomerError.Server)}
                    if(cont.isActive)cont.resume(result)
                }
            })
        }
    }
}
