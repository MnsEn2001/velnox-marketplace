package com.velnox.app.core.customer

import org.json.JSONObject
import java.time.Instant
import java.security.MessageDigest

data class PrimaryTestPurchase(val id:String,val amountSatang:Long,val status:String,val url:String?)
internal object PrimaryTestPurchaseCodec {
    private fun isolated(o:JSONObject)=o.opt("testOnly")==true&&o.opt("shippingEnvironment")=="simulation"&&
        o.opt("paymentEnvironment")=="stripe_sandbox"&&o.opt("currency")=="THB"&&o.opt("fulfillable")==false
    fun available(o:JSONObject)=isolated(o)&&o.opt("enabled")==true
    fun amount(total:String?):Long?=total?.takeIf{Regex("^\\d{1,6}\\.00$").matches(it)}?.replace(".","")?.toLongOrNull()?.takeIf{it in 100..99999900&&it%100==0L}
    fun batch(o:JSONObject,expectedId:String?,expectedAmount:Long,allowUrl:Boolean=false):PrimaryTestPurchase{
        require(isolated(o));Instant.parse(o.getString("expiresAt"))
        val b=PrimaryCheckoutCodec.order(o)
        require((expectedId==null||b.id==expectedId)&&b.amountSatang==expectedAmount&&(allowUrl||b.url==null))
        return PrimaryTestPurchase(b.id,b.amountSatang,b.status,b.url)
    }
    fun issueBody(request:DeliveryPreviewRequest,requestId:String,amount:Long):JSONObject {
        require(request.testOnly&&request.selections.isNotEmpty()&&amount in 100..99999900&&amount%100==0L)
        return DeliveryPreviewCodec.encode(request.copy(cartItemIds=request.cartItemIds?.sorted(),selections=request.selections.sortedBy{it.shopId}))
            .put("requestId",PrimaryCheckoutCodec.id(requestId)).put("confirmedAmountSatang",amount).put("confirmSimulation",true)
    }
    fun fingerprint(owner:String,request:DeliveryPreviewRequest,amount:Long):String{
        val raw=PrimaryCheckoutCodec.id(owner)+":"+issueBody(request,"00000000-0000-0000-0000-000000000000",amount).toString()
        return MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
    }
}
