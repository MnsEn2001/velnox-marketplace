package com.velnox.app.feature.home

import com.velnox.app.core.catalog.CatalogPage
import com.velnox.app.core.catalog.CatalogProduct
import com.velnox.app.core.catalog.CatalogResult

internal sealed interface HomeFeed {
    data object Loading : HomeFeed
    data object Empty : HomeFeed
    data object Error : HomeFeed
    data class Content(
        val items: List<CatalogProduct>,
        val hasMore: Boolean,
        val nextOffset: Int = items.size,
        val loadingMore: Boolean = false,
        val pageFailed: Boolean = false,
    ) : HomeFeed
}

internal fun CatalogResult<CatalogPage>.toFeed(): HomeFeed = when (this) {
    is CatalogResult.Failed -> HomeFeed.Error
    is CatalogResult.Ok -> when {
        value.items.isEmpty() -> HomeFeed.Empty
        else -> HomeFeed.Content(
            items = value.items.distinctBy { it.id },
            hasMore = value.hasMore,
            nextOffset = value.items.size,
        )
    }
}

// A late response may only complete the exact pending request, not a new
// search or reset. Advance by raw server rows, not deduplicated visible rows.
internal fun HomeFeed.completePage(
    pending: HomeFeed.Content,
    response: CatalogResult<CatalogPage>,
): HomeFeed {
    if (this !== pending || !pending.loadingMore) return this
    return when (response) {
        is CatalogResult.Ok -> pending.copy(
            items = (pending.items + response.value.items).distinctBy { it.id },
            hasMore = response.value.hasMore && response.value.items.isNotEmpty(),
            nextOffset = pending.nextOffset + response.value.items.size,
            loadingMore = false,
            pageFailed = false,
        )
        is CatalogResult.Failed -> pending.copy(loadingMore = false, pageFailed = true)
    }
}
