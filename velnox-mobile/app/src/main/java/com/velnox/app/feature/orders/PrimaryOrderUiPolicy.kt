package com.velnox.app.feature.orders

import com.velnox.app.core.customer.PrimaryOrderRead

/** Maps only the primary service's enumerated states. An unrecognised status
 * never silently turns into a pending payment. Payment status stays separate. */
internal fun matchesPrimaryOrderFilter(status: String, filter: OrdersFilter): Boolean =
    when (filter) {
        OrdersFilter.All -> true
        OrdersFilter.Pending -> status == "pending_payment"
        OrdersFilter.Processing -> status in setOf("paid", "processing")
        OrdersFilter.Shipping -> status == "shipped"
        OrdersFilter.Completed -> status == "delivered"
        OrdersFilter.Cancelled -> status in setOf("cancelled", "refunded")
    }

internal fun primaryOrderMatches(row: PrimaryOrderRead, filter: OrdersFilter, input: String): Boolean {
    if (!matchesPrimaryOrderFilter(row.status, filter)) return false
    val query = input.trim()
    return query.isEmpty() || sequenceOf(row.number, row.shopName, row.carrierName, row.serviceName)
        .plus(row.items.asSequence().flatMap { sequenceOf(it.productName, it.variantName.orEmpty()) })
        .any { it.contains(query, ignoreCase = true) }
}

/** A current-stage hint, not an event/parcel timeline. Never imply progress for
 * cancelled/refunded or unknown orders. */
internal fun primaryOrderCurrentStage(status: String): Int? = when(status) {
    "pending_payment" -> 0
    "paid", "processing" -> 1
    "shipped" -> 2
    "delivered" -> 3
    else -> null
}
