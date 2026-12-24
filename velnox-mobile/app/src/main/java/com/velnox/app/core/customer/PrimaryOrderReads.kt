package com.velnox.app.core.customer

import org.json.JSONObject
import java.math.BigDecimal
import java.time.Instant

/** Deliberately excludes addresses, contact fields and Stripe identifiers. */
data class PrimaryOrderItem(val id:String,val productId:String,val productName:String,val variantName:String?,val quantity:Int,val unitPriceSatang:String,val subtotalSatang:String)
data class PrimaryOrderRead(val id:String,val number:String,val shopId:String,val shopName:String,val status:String,val paymentStatus:String,
    val totalSatang:String,val shippingSatang:String,val discountSatang:String,val createdAt:String,val carrierName:String,val serviceName:String,val items:List<PrimaryOrderItem>)
data class PrimaryOrderPage(val items:List<PrimaryOrderRead>,val nextCursor:String?)

internal object PrimaryOrderReadCodec {
    private val uuid=Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
    fun id(s:String)=s.also{require(uuid.matches(it))}
    private fun JSONObject.idField(key:String)=id(text(key))
    private fun JSONObject.text(key:String):String=(get(key) as String).also{require(it.isNotEmpty()&&it.length<=4000)}
    private fun JSONObject.optional(key:String):String?{require(has(key));return if(isNull(key))null else text(key)}
    private fun JSONObject.satang(key:String):String{
        val value=get(key)
        require(value is String||value is Int||value is Long)
        return value.toString().also{require(Regex("^\\d{1,30}$").matches(it))}
    }
    private fun item(x:JSONObject):PrimaryOrderItem{
        val q=x.get("quantity");require(q is Int&&q>0)
        return PrimaryOrderItem(x.idField("id"),x.idField("productId"),x.text("productName"),x.optional("variantName"),q,
            x.satang("unitPriceSatang"),x.satang("subtotalSatang"))
    }
    private fun read(x:JSONObject):PrimaryOrderRead{
        require(x.opt("paymentEnvironment")=="stripe_sandbox"&&x.opt("currency")=="THB")
        val state=x.text("status");require(state in setOf("pending_payment","paid","processing","shipped","delivered","cancelled","refunded"))
        val payment=x.text("paymentStatus");require(payment in setOf("unpaid","paid","refunded","failed"))
        val date=x.text("createdAt");Instant.parse(date)
        val raw=x.getJSONArray("items");require(raw.length() in 1..1000)
        val items=(0 until raw.length()).map{item(raw.getJSONObject(it))}
        require(items.distinctBy{it.id}.size==items.size)
        return PrimaryOrderRead(x.idField("id"),x.text("orderNumber"),x.idField("shopId"),x.text("shopName"),state,payment,
            x.satang("totalSatang"),x.satang("shippingSatang"),x.satang("discountSatang"),date,x.text("carrierName"),x.text("serviceName"),items)
    }
    fun page(data:JSONObject):PrimaryOrderPage{
        val raw=data.getJSONArray("items");require(raw.length()<=30)
        val items=(0 until raw.length()).map{read(raw.getJSONObject(it))}
        val cursor=data.optional("nextCursor")?.let(::id)
        require(items.distinctBy{it.id}.size==items.size&&(cursor==null||cursor==items.lastOrNull()?.id))
        return PrimaryOrderPage(items,cursor)
    }
    fun detail(data:JSONObject,id:String)=read(data.getJSONObject("order")).also{require(it.id==id)}
}
internal fun satangText(s:String)="฿"+BigDecimal(s).movePointLeft(2).stripTrailingZeros().toPlainString()
