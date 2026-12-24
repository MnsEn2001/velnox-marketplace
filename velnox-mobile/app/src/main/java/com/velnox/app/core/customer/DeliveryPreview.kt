package com.velnox.app.core.customer

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigInteger

/** A nonbinding preview; no quote identifier or payment capability exists in this model. */
data class DeliverySelection(val shopId:String,val offerId:String)
data class DeliveryPreviewRequest(val addressId:String,val cartItemIds:List<String>?=null,val buyNow:CheckoutLine?=null,val selections:List<DeliverySelection> = emptyList(),val testOnly:Boolean=false)
data class CarrierOffer(val id:String,val carrierName:String,val serviceName:String,val fee:String,val minDays:Int,val maxDays:Int)
data class DeliveryShop(val id:String,val name:String,val offers:List<CarrierOffer>,val selectedOfferId:String?)
data class DeliveryPreview(val subtotal:String,val shippingTotal:String?,val discount:String?,val total:String?,val shops:List<DeliveryShop>)

internal object DeliveryPreviewCodec {
    private val uuid=Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
    private val money=Regex("^\\d{1,15}\\.\\d{2}$")
    private fun checkedId(s:String):String=s.also{require(uuid.matches(it))}
    private fun amount(o:JSONObject,key:String):String=o.getString(key).also{require(o.opt(key) is String&&money.matches(it))}
    private fun cents(s:String)=BigInteger(s.replace(".",""))
    private fun nullableAmount(o:JSONObject,key:String):String?=if(o.has(key)&&o.isNull(key))null else amount(o,key)
    private fun list(a:JSONArray,max:Int):List<JSONObject>{require(a.length() in 1..max);return (0 until a.length()).map{a.getJSONObject(it)}}
    fun encode(r:DeliveryPreviewRequest):JSONObject{
        require((r.cartItemIds!=null)!=(r.buyNow!=null))
        val json=JSONObject().put("addressId",checkedId(r.addressId))
        r.cartItemIds?.let { ids->require(ids.size in 1..100&&ids.distinct().size==ids.size);json.put("cartItemIds",JSONArray(ids.map(::checkedId))) }
        r.buyNow?.let { line->require(line.quantity in 1..99);json.put("buyNow",JSONObject().put("productId",checkedId(line.productId))
            .put("variantId",line.variantId?.let(::checkedId)?:JSONObject.NULL).put("quantity",line.quantity)) }
        require(r.selections.size<=100&&r.selections.map{it.shopId}.distinct().size==r.selections.size)
        json.put("selections",JSONArray(r.selections.map{JSONObject().put("shopId",checkedId(it.shopId)).put("offerId",checkedId(it.offerId))}))
        return json
    }
    fun decode(p:JSONObject, request:DeliveryPreviewRequest):DeliveryPreview{
        require(p.opt("method")=="buyer_selected_carrier"&&p.opt("previewOnly")==true&&p.opt("checkoutReady")==false&&
            p.has("quoteId")&&p.isNull("quoteId")&&p.has("expiresAt")&&p.isNull("expiresAt")&&p.opt("testOnly")==request.testOnly&&(!request.testOnly||p.opt("shippingEnvironment")=="simulation")&&p.opt("currency")=="THB")
        val subtotal=amount(p,"subtotal")
        val shops=list(p.getJSONArray("shops"),100).map{s->
            val id=checkedId(s.getString("shopId"))
            val rawOptions=s.getJSONArray("options")
            val available=s.opt("deliveryAvailable")
            require(rawOptions.length()<=40&&(rawOptions.length()>0||available==false)&&(available==null||available is Boolean&&available==(rawOptions.length()>0)))
            val offers=(0 until rawOptions.length()).map{rawOptions.getJSONObject(it)}.map{o->
                val min=o.getInt("minDays");val max=o.getInt("maxDays")
                require(o.opt("testOnly")==request.testOnly&&min in 1..60&&max in min..60)
                CarrierOffer(checkedId(o.getString("offerId")),o.getString("carrierName"),o.getString("serviceName"),amount(o,"fee"),min,max)
            }
            require(offers.map{it.id}.distinct().size==offers.size)
            require(s.has("selectedOfferId"))
            val selected=if(s.isNull("selectedOfferId"))null else checkedId(s.getString("selectedOfferId"))
            require(selected==null||offers.any{it.id==selected})
            DeliveryShop(id,s.getString("shopName"),offers,selected)
        }
        require(shops.map{it.id}.distinct().size==shops.size)
        require(shops.mapNotNull{shop->shop.selectedOfferId?.let{DeliverySelection(shop.id,it)}}.toSet()==request.selections.toSet())
        val shipping=nullableAmount(p,"shippingTotal"); val discount=nullableAmount(p,"discount");val total=nullableAmount(p,"total")
        if(shops.all{it.selectedOfferId!=null}){
            require(shipping!=null&&discount!=null&&total!=null&&total.endsWith(".00"))
            val selectedFee=shops.fold(BigInteger.ZERO){acc,shop->acc+cents(shop.offers.single{it.id==shop.selectedOfferId}.fee)}
            require(cents(shipping)==selectedFee&&cents(discount)<BigInteger.valueOf(100L)&&
                cents(subtotal)+cents(shipping)-cents(discount)==cents(total))
        }else require(shipping==null&&discount==null&&total==null)
        return DeliveryPreview(subtotal,shipping,discount,total,shops)
    }
}
