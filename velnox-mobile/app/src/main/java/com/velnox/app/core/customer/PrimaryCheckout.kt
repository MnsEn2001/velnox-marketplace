package com.velnox.app.core.customer

import org.json.JSONObject
import java.net.URI
import java.time.Instant

data class PrimaryCheckoutQuote(val id:String,val preview:DeliveryPreview)
data class PrimaryCheckoutOrder(val id:String,val amountSatang:Long,val status:String,val url:String?)

internal object PrimaryCheckoutCodec {
    private val uuid=Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
    fun id(value:String)=value.also{require(uuid.matches(it))}
    fun available(o:JSONObject):Boolean = o.opt("enabled")==true&&o.opt("testOnly")==true&&
        o.opt("paymentEnvironment")=="stripe_sandbox"&&o.opt("currency")=="THB"&&o.opt("realRatesAvailable")==true
    fun quote(o:JSONObject,r:DeliveryPreviewRequest):PrimaryCheckoutQuote {
        require(o.opt("checkoutReady")==true&&o.opt("previewOnly")==false&&o.opt("paymentTestOnly")==true&&
            o.opt("paymentEnvironment")=="stripe_sandbox"&&o.opt("testOnly")==false)
        val q=id(o.getString("quoteId")); val expiry=Instant.parse(o.getString("expiresAt")); val now=Instant.now()
        require(expiry.isAfter(now)&&!expiry.isAfter(now.plusSeconds(310)))
        val preview=DeliveryPreviewCodec.decode(JSONObject(o.toString()).put("checkoutReady",false).put("previewOnly",true)
            .put("quoteId",JSONObject.NULL).put("expiresAt",JSONObject.NULL),r)
        require(preview.total!=null)
        return PrimaryCheckoutQuote(q,preview)
    }
    fun order(o:JSONObject):PrimaryCheckoutOrder{
        require(o.opt("testOnly")==true&&o.opt("paymentEnvironment")=="stripe_sandbox"&&o.opt("currency")=="THB")
        val amount=o.opt("amountSatang");require(amount is Int||amount is Long)
        val cents=(amount as Number).toLong();require(cents in 100..99999900&&cents%100==0L)
        val state=o.getString("status");require(state in setOf("reserved","open","processing","paid","expired","failed"))
        val url=if(o.isNull("checkoutUrl"))null else o.getString("checkoutUrl").also{
            val u=URI(it);require(state=="open"&&u.scheme=="https"&&u.host=="checkout.stripe.com"&&u.port==-1&&u.userInfo==null)
        }
        return PrimaryCheckoutOrder(id(o.getString("id")),cents,state,url)
    }
}
