package com.velnox.app.core.catalog

import java.math.BigDecimal

/** Purchase previews use authoritative SKU IDs. A partial or ambiguous combination is not a SKU. */
object ProductPurchaseRules {
    const val MAX_QUANTITY = 99

    fun optionId(group: ProductOptionGroup, variant: ProductVariant): String? {
        // The canonical mapping is keyed by group ID and contains the option-value ID.
        variant.options[group.id]?.let { id ->
            return group.values.singleOrNull { it.id == id }?.id
        }
        // Older catalog responses contain an explicit, exact group-name/value map.
        val value = variant.options[group.name] ?: return null
        return group.values.singleOrNull { it.value == value }?.id
    }

    fun resolve(product: ProductDetail, selections: Map<String, String>, directId: String?): ProductVariant? {
        if (product.optionGroups.isEmpty()) {
            return product.variants.singleOrNull { it.id == directId }
        }
        val groups = product.optionGroups.associateBy { it.id }
        if (product.optionGroups.any { it.required && selections[it.id] == null }) return null
        if (selections.any { (groupId, optionId) -> groups[groupId]?.values?.none { it.id == optionId } != false }) return null
        return product.variants.singleOrNull { variant ->
            selections.all { (groupId, valueId) ->
                optionId(groups.getValue(groupId), variant) == valueId
            }
        }
    }

    fun unitPrice(product: ProductDetail, variant: ProductVariant?): Double? {
        val value = if (product.variants.isNotEmpty()) variant?.price else product.displayPrice
        return value?.takeIf { it.isFinite() && it > 0 && it <= 1_000_000_000 }
    }

    fun availableStock(product: ProductDetail, variant: ProductVariant?): Int? {
        val total = product.availableStock ?: return null
        if (total < 0) return null
        if (product.variants.isEmpty()) return total
        val stock = variant?.stock ?: return null
        return stock.takeIf { it >= 0 }?.coerceAtMost(total)
    }

    fun maxQuantity(product: ProductDetail, variant: ProductVariant?): Int =
        if ((product.optionGroups.isNotEmpty() || product.variants.isNotEmpty()) &&
            (variant == null || product.variants.singleOrNull { it.id == variant.id } != variant)
        ) 0
        else if (unitPrice(product, variant) == null) 0
        else availableStock(product, variant)?.coerceAtMost(MAX_QUANTITY) ?: 0

    fun canOpen(product: ProductDetail): Boolean =
        if (product.variants.isEmpty()) maxQuantity(product, null) > 0
        else product.variants.any { maxQuantity(product, it) > 0 }

    fun subtotal(product: ProductDetail, variant: ProductVariant?, quantity: Int): Double? {
        if (quantity !in 1..maxQuantity(product, variant)) return null
        val unit = unitPrice(product, variant) ?: return null
        return BigDecimal.valueOf(unit).multiply(BigDecimal.valueOf(quantity.toLong())).toDouble()
    }
}
