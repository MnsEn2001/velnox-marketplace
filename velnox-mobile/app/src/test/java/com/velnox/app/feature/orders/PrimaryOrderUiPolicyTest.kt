package com.velnox.app.feature.orders

import com.velnox.app.core.customer.PrimaryOrderItem
import com.velnox.app.core.customer.PrimaryOrderRead
import org.junit.Assert.*
import org.junit.Test

class PrimaryOrderUiPolicyTest {
    private val row=PrimaryOrderRead(
        id="order", number="VNX-001", shopId="shop", shopName="ร้านชาไทย", status="paid",
        paymentStatus="paid", totalSatang="10000", shippingSatang="3500", discountSatang="0",
        createdAt="2026-12-27T00:00:00Z", carrierName="Buyer Courier", serviceName="Standard",
        items=listOf(PrimaryOrderItem("item","product","Matcha","Green",1,"6500","6500")),
    )

    @Test fun `filters map only API order status and retain paid processing bucket`() {
        assertTrue(matchesPrimaryOrderFilter("pending_payment", OrdersFilter.Pending))
        assertTrue(matchesPrimaryOrderFilter("paid", OrdersFilter.Processing))
        assertTrue(matchesPrimaryOrderFilter("processing", OrdersFilter.Processing))
        assertTrue(matchesPrimaryOrderFilter("shipped", OrdersFilter.Shipping))
        assertTrue(matchesPrimaryOrderFilter("delivered", OrdersFilter.Completed))
        assertTrue(matchesPrimaryOrderFilter("cancelled", OrdersFilter.Cancelled))
        assertTrue(matchesPrimaryOrderFilter("refunded", OrdersFilter.Cancelled))
        assertFalse(matchesPrimaryOrderFilter("unknown", OrdersFilter.Pending))
        assertFalse(matchesPrimaryOrderFilter("paid", OrdersFilter.Completed))
    }

    @Test fun `search covers order number shop items variants and selected carrier`() {
        for (q in listOf("vnx-001", " ร้านชา ", "MATCHA", "green", "buyer courier", "standard", "")) {
            assertTrue(q, primaryOrderMatches(row, OrdersFilter.Processing, q))
        }
        assertFalse(primaryOrderMatches(row, OrdersFilter.Completed, "Matcha"))
        assertFalse(primaryOrderMatches(row, OrdersFilter.All, "No match"))
    }

    @Test fun `cancelled refunded and unknown have no fabricated tracking stage`() {
        assertEquals(0, primaryOrderCurrentStage("pending_payment"))
        assertEquals(1, primaryOrderCurrentStage("paid"))
        assertEquals(1, primaryOrderCurrentStage("processing"))
        assertEquals(2, primaryOrderCurrentStage("shipped"))
        assertEquals(3, primaryOrderCurrentStage("delivered"))
        assertNull(primaryOrderCurrentStage("cancelled"))
        assertNull(primaryOrderCurrentStage("refunded"))
        assertNull(primaryOrderCurrentStage("unknown"))
    }
}
