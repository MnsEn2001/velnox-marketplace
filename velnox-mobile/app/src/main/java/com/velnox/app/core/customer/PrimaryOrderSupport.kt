package com.velnox.app.core.customer

import org.json.JSONObject
import java.time.Instant

data class PrimarySupportCase(val id:String,val kind:String,val reason:String,val status:String,val updatedAt:String)
data class PrimarySupportData(val orderId:String,val canCancel:Boolean,val canReturn:Boolean,val items:List<PrimarySupportCase>)
data class PrimarySupportAction(val action:String,val kind:String?=null,val reason:String?=null,val requestId:String?=null)
internal object PrimarySupportCodec {
    private val uuid=Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
    val reasons=setOf("ordered_by_mistake","changed_mind","delivery_issue","damaged","wrong_item","other")
    private val kinds=setOf("cancel","return")
    fun validId(s:String?)=s!=null&&uuid.matches(s)
    fun body(action:PrimarySupportAction):JSONObject{
        return when(action.action){
            "request"->{require(action.kind in kinds&&action.reason in reasons&&action.requestId==null);JSONObject().put("action","request").put("kind",action.kind).put("reason",action.reason)}
            "withdraw"->{require(action.kind==null&&action.reason==null&&validId(action.requestId));JSONObject().put("action","withdraw").put("requestId",action.requestId)}
            else->throw IllegalArgumentException("Invalid case action")
        }
    }
    fun decode(data:JSONObject,owner:String,order:String):PrimarySupportData{
        require(data.opt("owner")==owner&&data.opt("orderId")==order&&data.opt("requestOnly")==true&&
                data.opt("testOnly")==false&&data.opt("paymentEnvironment")=="stripe_sandbox")
        require(data.opt("canCancel") is Boolean&&data.opt("canReturn") is Boolean)
        val raw=data.getJSONArray("items");require(raw.length()<=2)
        val items=(0 until raw.length()).map{
            val x=raw.getJSONObject(it)
            val id=x.getString("id");val kind=x.getString("kind");val reason=x.getString("reason");val status=x.getString("status");val updated=x.getString("updatedAt")
            require(validId(id)&&kind in kinds&&reason in reasons&&status in setOf("requested","acknowledged","withdrawn"));Instant.parse(updated)
            PrimarySupportCase(id,kind,reason,status,updated)
        }
        require(items.distinctBy{it.id}.size==items.size&&items.distinctBy{it.kind}.size==items.size)
        return PrimarySupportData(order,data.getBoolean("canCancel"),data.getBoolean("canReturn"),items)
    }
}
