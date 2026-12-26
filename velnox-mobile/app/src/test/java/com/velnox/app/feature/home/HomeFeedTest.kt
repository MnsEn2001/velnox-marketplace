package com.velnox.app.feature.home

import com.velnox.app.core.catalog.CatalogError
import com.velnox.app.core.catalog.CatalogPage
import com.velnox.app.core.catalog.CatalogProduct
import com.velnox.app.core.catalog.CatalogResult
import org.junit.Assert.*
import org.junit.Test

class HomeFeedTest {
    private fun product(id: String) = CatalogProduct(
        id, id, 10.0, "THB", null, null, null, true, 0,
    )

    @Test fun staleResponseCannotReplaceNewSearchOrReset() {
        val pending = HomeFeed.Content(listOf(product("old")), true, loadingMore = true)
        val newSearch = HomeFeed.Content(listOf(product("new")), false)
        val response = CatalogResult.Ok(CatalogPage(listOf(product("late")), false))
        assertSame(newSearch, newSearch.completePage(pending, response))
        assertSame(HomeFeed.Loading, HomeFeed.Loading.completePage(pending, response))
        val sameDataDifferentRequest = pending.copy()
        assertSame(sameDataDifferentRequest, sameDataDifferentRequest.completePage(pending, response))
    }

    @Test fun failedPagePreservesRowsAndRetryOffset() {
        val pending = HomeFeed.Content(listOf(product("a")), true, loadingMore = true)
        val failed = pending.completePage(pending, CatalogResult.Failed(CatalogError.Network)) as HomeFeed.Content
        assertEquals(listOf("a"), failed.items.map { it.id })
        assertEquals(1, failed.nextOffset)
        assertTrue(failed.hasMore)
        assertTrue(failed.pageFailed)
        assertFalse(failed.loadingMore)
    }

    @Test fun deduplicationDoesNotCorruptServerOffset() {
        val first = CatalogResult.Ok(CatalogPage(listOf(product("a"), product("a")), true)).toFeed() as HomeFeed.Content
        assertEquals(2, first.nextOffset)
        val pending = first.copy(loadingMore = true)
        val next = pending.completePage(pending, CatalogResult.Ok(CatalogPage(listOf(product("a"), product("b")), true))) as HomeFeed.Content
        assertEquals(listOf("a", "b"), next.items.map { it.id })
        assertEquals(4, next.nextOffset)
        assertTrue(next.hasMore)
        val waiting = next.copy(loadingMore = true)
        val empty = waiting.completePage(waiting, CatalogResult.Ok(CatalogPage(emptyList(), true))) as HomeFeed.Content
        assertFalse(empty.hasMore)
        assertEquals(4, empty.nextOffset)
    }
}
