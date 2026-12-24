package com.velnox.app.feature.checkout

import com.velnox.app.core.customer.DeliveryPreview
import com.velnox.app.feature.cart.CartItem
import org.junit.Assert.*
import org.junit.Test

class PrimaryCheckoutReviewTest {
    private val items=listOf(CartItem(id="review",productId="product",quantity=2,selected=true,price=100.35,name="Chosen product"))
    private val confirmed=DeliveryPreview("200.70","30.00","0.70","230.00",emptyList())
    @Test fun noRealRatesKeepProductReviewButNoPayableTotal(){
        val r=primaryCheckoutReview(items,null,false,"NO_DELIVERY_OFFERS")
        assertEquals(200.70,r.subtotal!!,0.001)
        assertNull(r.shipping);assertNull(r.total);assertTrue(r.estimated)
    }
    @Test fun onlyCurrentServerTotalIsShown(){
        val r=primaryCheckoutReview(items,confirmed,false,null)
        assertEquals(230.0,r.total!!,0.001);assertEquals(30.0,r.shipping!!,0.001);assertFalse(r.estimated)
        assertNull(primaryCheckoutReview(items,confirmed,true,null).total)
        assertNull(primaryCheckoutReview(items,confirmed,false,"OFFER_UNAVAILABLE").total)
    }
    @Test fun incompleteOrMissingDataNeverAppearsAsFree(){
        assertNull(primaryCheckoutReview(emptyList(),null,false,null).subtotal)
        assertNull(primaryCheckoutReview(items.map{it.copy(price=null)},null,false,null).subtotal)
        assertNull(primaryCheckoutReview(items,confirmed.copy(shippingTotal=null,total=null),false,null).total)
    }
}
