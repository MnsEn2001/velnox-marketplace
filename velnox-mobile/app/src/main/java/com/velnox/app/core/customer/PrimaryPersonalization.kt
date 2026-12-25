package com.velnox.app.core.customer

import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import kotlin.coroutines.resume

data class PersonalProduct(val productId:String,val name:String,val shopName:String,val viewedAt:String?=null)
data class PersonalizationData(val enabled:Boolean,val recent:List<PersonalProduct>,val recommendations:List<PersonalProduct>)
internal object PersonalizationCodec{
    val uuid=PrimaryChatCodec.uuid
    fun body(action:String,product:String?):JSONObject{
        require(action in setOf("enable","disable","clear","view")&&(action=="view")== (product!=null))
        require(product==null||uuid.matches(product))
        return JSONObject().put("action",action).apply{if(product!=null)put("productId",product)}
    }
    fun decode(data:JSONObject,owner:String):PersonalizationData{
        require(data.opt("owner")==owner&&uuid.matches(owner)&&data.opt("windowDays")==30)
        val enabled=data.get("enabled") as Boolean
        fun rows(key:String,recent:Boolean):List<PersonalProduct>{
            val array=data.getJSONArray(key);require(array.length()<=12)
            val result=(0 until array.length()).map{i->
                val o=array.getJSONObject(i);val id=o.get("productId") as String;val name=o.get("name") as String;val shop=o.get("shopName") as String
                fun valid(v:String)=v.length in 1..400&&v.none{it.code<32||it.code in 127..159}
                require(uuid.matches(id)&&valid(name)&&valid(shop))
                val viewed=if(recent)(o.get("viewedAt") as String).also{Instant.parse(it)}else null
                PersonalProduct(id,name,shop,viewed)
            }
            require(result.map{it.productId}.distinct().size==result.size);return result
        }
        val recent=rows("recent",true);val picks=rows("recommendations",false)
        require(enabled||recent.isEmpty()&&picks.isEmpty())
        require(picks.none{x->recent.any{it.productId==x.productId}})
        return PersonalizationData(enabled,recent,picks)
    }
}
internal class PrimaryPersonalizationRemote(client:OkHttpClient,private val ownerId:()->String?){
    private val client=client.newBuilder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
    suspend fun update(token:String,owner:String,action:String?,product:String?):CustomerResult<PersonalizationData>{
        if(!PersonalizationCodec.uuid.matches(owner)||ownerId()!=owner||!Regex("^[a-f0-9]{64}$").matches(token))return CustomerResult.Failed(CustomerError.Unauthorized)
        if(action==null&&product!=null)return CustomerResult.Failed(CustomerError.Rejected)
        val body=if(action==null)null else runCatching{PersonalizationCodec.body(action,product)}.getOrElse{return CustomerResult.Failed(CustomerError.Rejected)}
        val req=Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/personalization")
            .header("Authorization","Bearer "+token).header("X-Velnox-Personalization-Owner",owner).header("Accept","application/json").header("Cache-Control","no-store")
            .method(if(body==null)"GET" else "POST",body?.toString()?.toRequestBody("application/json".toMediaType())).build()
        return suspendCancellableCoroutine{cont->
            val call=client.newCall(req);cont.invokeOnCancellation{call.cancel()}
            call.enqueue(object:Callback{
                override fun onFailure(call:Call,e:IOException){if(cont.isActive)cont.resume(CustomerResult.Failed(CustomerError.Network))}
                override fun onResponse(call:Call,response:Response){
                    val result=try{response.use{r->
                        if(!r.isSuccessful)CustomerResult.Failed(when(r.code){401,403->CustomerError.Unauthorized;400,409,429->CustomerError.Rejected;else->CustomerError.Server})
                        else{
                            val rb=r.body?:throw IOException();require(rb.contentLength()<=65536)
                            val source=rb.source();source.request(65537);require(source.buffer.size<=65536)
                            val json=JSONObject(source.readUtf8());require(json.opt("success")==true)
                            val value=PersonalizationCodec.decode(json.getJSONObject("data"),owner)
                            if(ownerId()!=owner)CustomerResult.Failed(CustomerError.Unauthorized)else CustomerResult.Ok(value)
                        }
                    }}catch(_:IOException){CustomerResult.Failed(CustomerError.Network)}catch(_:Exception){CustomerResult.Failed(CustomerError.Server)}
                    if(cont.isActive)cont.resume(result)
                }
            })
        }
    }
}
