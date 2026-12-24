package com.velnox.app.feature.checkout

import com.velnox.app.core.customer.DeliveryPreview
import com.velnox.app.feature.cart.CartItem

/** Original card/summary display is never payment authority. If rate lookup
 * fails we preserve the chosen product review, but the payable total is absent. */
internal data class PrimaryCheckoutReview(val subtotal:Double?,val shipping:Double?,val discount:Double,val total:Double?,val estimated:Boolean)
internal fun primaryCheckoutReview(items:List<CartItem>,preview:DeliveryPreview?,busy:Boolean,error:String?):PrimaryCheckoutReview{
    val server=preview?.takeIf{!busy&&error==null}
    val estimate=items.takeIf{it.isNotEmpty()&&it.all{row->row.price?.let{p->p.isFinite()&&p>=0}==true&&row.quantity in 1..99}}?.sumOf{it.price!!*it.quantity}
    return PrimaryCheckoutReview(server?.subtotal?.toDoubleOrNull()?:estimate,server?.shippingTotal?.toDoubleOrNull(),
        server?.discount?.toDoubleOrNull()?:0.0,server?.total?.toDoubleOrNull(),server==null)
}
