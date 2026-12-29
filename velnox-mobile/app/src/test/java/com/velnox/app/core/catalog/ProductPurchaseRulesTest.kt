package com.velnox.app.core.catalog

import org.junit.Assert.*
import org.junit.Test
import java.util.Locale

class ProductPurchaseRulesTest {
    private val color = ProductOptionGroup("color", "Color", required = true, values = listOf(
        ProductOptionValue("red", "Red", "Red"),
        ProductOptionValue("blue", "Blue", "Blue"),
    ))
    private val size = ProductOptionGroup("size", "Size", required = true, values = listOf(
        ProductOptionValue("small", "S", "S"),
        ProductOptionValue("large", "L", "L"),
    ))
    // Titles deliberately conflict with option metadata. They are labels, not identifiers.
    private val red = ProductVariant("v-red", "Red Large", 590.50, stock = 5, options = mapOf("color" to "red", "size" to "small"))
    private val blue = ProductVariant("v-blue", "Blue Small", 690.0, stock = 120, options = mapOf("color" to "blue", "size" to "large"))
    private val product = ProductDetail("p", "Fixture", null, 999.0, "THB", emptyList(),
        null, "Shop", "piece", 150, 0, variants = listOf(red, blue), optionGroups = listOf(color, size))

    @Test fun exactRequiredCombinationIsNeverGuessed() {
        assertSame(red, ProductPurchaseRules.resolve(product, mapOf("color" to "red", "size" to "small"), null))
        assertNull(ProductPurchaseRules.resolve(product, mapOf("color" to "red", "size" to "large"), null))
        assertNull(ProductPurchaseRules.resolve(product, mapOf("color" to "red"), null))
        assertNull(ProductPurchaseRules.resolve(product, mapOf("color" to "red", "size" to "unknown"), null))
        assertNull(ProductPurchaseRules.resolve(product.copy(variants = listOf(red, red.copy(id = "duplicate"))),
            mapOf("color" to "red", "size" to "small"), null))
    }

    @Test fun explicitLegacyOptionMapIsUsedInsteadOfSubstring() {
        val legacy = red.copy(options = mapOf("Color" to "Red", "Size" to "S"))
        assertSame(legacy, ProductPurchaseRules.resolve(product.copy(variants = listOf(legacy)),
            mapOf("color" to "red", "size" to "small"), null))
        assertNull(ProductPurchaseRules.resolve(product.copy(variants = listOf(red.copy(options = emptyMap()))),
            mapOf("color" to "red", "size" to "small"), null))
    }

    @Test fun boundsAndSubtotalFollowSelectedSKU() {
        assertEquals(5, ProductPurchaseRules.maxQuantity(product, red))
        assertEquals(99, ProductPurchaseRules.maxQuantity(product, blue))
        assertEquals(2, ProductPurchaseRules.maxQuantity(product.copy(availableStock = 2), blue))
        assertEquals(0, ProductPurchaseRules.maxQuantity(product, null))
        assertNull(ProductPurchaseRules.subtotal(product, red, 6))
        assertEquals("฿1,181", PriceFormat.format(ProductPurchaseRules.subtotal(product, red, 2), "THB", Locale.US))
        assertEquals("฿590.50", PriceFormat.format(ProductPurchaseRules.subtotal(product, red, 1), "THB", Locale.US))
        assertNull(ProductPurchaseRules.subtotal(product, blue, 100))
    }

    @Test fun flatVariantsAndBaseProductsFailClosedForUnknownPriceOrStock() {
        val flat = product.copy(optionGroups = emptyList())
        assertSame(blue, ProductPurchaseRules.resolve(flat, emptyMap(), "v-blue"))
        assertNull(ProductPurchaseRules.resolve(flat, emptyMap(), "unknown"))
        assertNull(ProductPurchaseRules.resolve(flat, emptyMap(), null))
        val noStock = blue.copy(stock = null)
        val noPrice = blue.copy(price = null)
        assertFalse(ProductPurchaseRules.canOpen(flat.copy(variants = listOf(noStock))))
        assertFalse(ProductPurchaseRules.canOpen(flat.copy(variants = listOf(noPrice))))
        val base = flat.copy(variants = emptyList())
        assertEquals(99, ProductPurchaseRules.maxQuantity(base, null))
        assertEquals(0, ProductPurchaseRules.maxQuantity(base.copy(availableStock = null), null))
    }
}
