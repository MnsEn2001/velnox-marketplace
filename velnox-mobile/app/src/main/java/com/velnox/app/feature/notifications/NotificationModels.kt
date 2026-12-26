package com.velnox.app.feature.notifications

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.velnox.app.core.customer.CustomerNotification
import com.velnox.app.core.customer.CustomerRepository
import com.velnox.app.core.customer.CustomerResult
import com.velnox.app.core.customer.LoadStatus

/**
 * Categories of user notifications.
 */
enum class NotificationCategory {
    ALL,
    ORDERS,
    PROMOTIONS,
    SYSTEM,
}

/**
 * An individual notification item displayed in the Notification Center.
 */
data class AppNotification(
    val id: String,
    val category: NotificationCategory,
    val title: String,
    val body: String,
    val timeAgo: String,
    val unread: Boolean = true,
    val targetRoute: String? = null,
)

/**
 * Observable state holder for notifications mirrored from `/api/customer/notifications`.
 *
 * Starts empty (zero mock notifications).
 */
class NotificationsState(
    initialItems: List<AppNotification> = emptyList(),
    private val ownerId:String?=null,
    val primary:Boolean=false,
) {
    private var generation=0L
    var busy by mutableStateOf(false)
        private set

    private suspend fun serialized(block:suspend ()->CustomerResult<Unit>):CustomerResult<Unit>{
        if(busy)return CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Rejected)
        busy=true
        return try{block()}finally{busy=false}
    }
    private val _items = mutableStateListOf<AppNotification>().apply {
        addAll(initialItems)
    }

    var status by mutableStateOf(if (initialItems.isEmpty()) LoadStatus.Idle else LoadStatus.Ready)
        private set

    val items: List<AppNotification>
        get() = _items

    val unreadCount: Int
        get() = _items.count { it.unread }

    /**
     * Local preference affects only the Home bell badge, never inbox access,
     * read state, server delivery, or security/system notices.
     */
    fun unreadBadgeCount(showOrders: Boolean, showPromotions: Boolean): Int =
        _items.count { item ->
            item.unread && when (item.category) {
                NotificationCategory.ORDERS -> showOrders
                NotificationCategory.PROMOTIONS -> showPromotions
                NotificationCategory.SYSTEM, NotificationCategory.ALL -> true
            }
        }

    fun unreadCountForCategory(category: NotificationCategory): Int {
        return if (category == NotificationCategory.ALL) {
            unreadCount
        } else {
            _items.count { it.category == category && it.unread }
        }
    }

    /** Fetch notifications from `GET /api/customer/notifications`. */
    suspend fun load(
        repository: CustomerRepository,
        nowMillis: Long = System.currentTimeMillis(),
    ): CustomerResult<Unit> = serialized {
        val cycle=++generation
        status=LoadStatus.Loading
        if(primary)_items.clear()
        val fence=repository.captureFence(ownerId,primary) ?: run {status=LoadStatus.Failed;return@serialized CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)}
        val result=repository.callScoped(fence){api,token->api.notifications(token)}
        if(cycle!=generation||!repository.isCurrent(fence))return@serialized CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)
        return@serialized when (result) {
            is CustomerResult.Ok -> {
                _items.clear()
                _items.addAll(result.value.map { it.toAppNotification(nowMillis) })
                status = LoadStatus.Ready
                CustomerResult.Ok(Unit)
            }

            is CustomerResult.Failed -> {
                status = LoadStatus.Failed
                result
            }
        }
    }

    /** Mark one notification read via `PATCH /api/customer/notifications/:id/read`. */
    suspend fun markAsReadRemote(
        repository: CustomerRepository,
        id: String,
    ): CustomerResult<Unit> = serialized {
        val current = _items.firstOrNull { it.id == id }
        if (current != null && !current.unread && !primary) return@serialized CustomerResult.Ok(Unit)
        val cycle=generation
        val fence=repository.captureFence(ownerId,primary) ?: return@serialized CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)
        val result=repository.callScoped(fence){api,token->api.markNotificationRead(token,id)}
        if(cycle!=generation||!repository.isCurrent(fence))return@serialized CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)
        if(result is CustomerResult.Failed){status=LoadStatus.Failed}
        if (result is CustomerResult.Ok) {
            markAsRead(id)
            status=LoadStatus.Ready
        }
        return@serialized result
    }

    /** Mark all notifications read via `PUT /api/customer/notifications/read-all`. */
    suspend fun markAllAsReadRemote(repository: CustomerRepository): CustomerResult<Unit> = serialized {
        if (unreadCount == 0 && !primary) return@serialized CustomerResult.Ok(Unit)
        val cycle=generation
        val fence=repository.captureFence(ownerId,primary) ?: return@serialized CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)
        val result=repository.callScoped(fence){api,token->api.markAllNotificationsRead(token)}
        if(cycle!=generation||!repository.isCurrent(fence))return@serialized CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)
        if(result is CustomerResult.Failed){status=LoadStatus.Failed}
        if (result is CustomerResult.Ok) {
            markAllAsRead()
            status=LoadStatus.Ready
        }
        return@serialized result
    }

    suspend fun dismissRemote(repository:CustomerRepository,id:String?=null):CustomerResult<Unit> = serialized {
        if(!primary){if(id==null)clearAll() else deleteNotification(id);return@serialized CustomerResult.Ok(Unit)}
        val cycle=generation
        val fence=repository.captureFence(ownerId,true) ?: return@serialized CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)
        val result=repository.callScoped(fence){api,token->if(id==null)api.dismissAllNotifications(token)else api.dismissNotification(token,id)}
        if(cycle!=generation||!repository.isCurrent(fence))return@serialized CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)
        if(result is CustomerResult.Ok){if(id==null)clearAll()else deleteNotification(id);status=LoadStatus.Ready}else status=LoadStatus.Failed
        return@serialized result
    }

    fun markAsRead(id: String) {
        val index = _items.indexOfFirst { it.id == id }
        if (index >= 0) {
            val item = _items[index]
            if (item.unread) {
                _items[index] = item.copy(unread = false)
            }
        }
    }

    fun markAllAsRead() {
        for (i in _items.indices) {
            if (_items[i].unread) {
                _items[i] = _items[i].copy(unread = false)
            }
        }
    }

    fun deleteNotification(id: String) {
        _items.removeAll { it.id == id }
    }

    fun clearAll() {
        generation++
        _items.clear()
        status = LoadStatus.Idle
    }

    fun addNotification(notification: AppNotification) {
        _items.add(0, notification)
    }

    fun filterByCategory(category: NotificationCategory): List<AppNotification> {
        return if (category == NotificationCategory.ALL) {
            _items.toList()
        } else {
            _items.filter { it.category == category }
        }
    }

    companion object {
        fun categoryFor(rawType: String): NotificationCategory = when {
            rawType.contains("order") ||
                rawType.contains("ship") ||
                rawType.contains("payment") ||
                rawType.contains("deliver") -> NotificationCategory.ORDERS
            rawType.contains("promo") ||
                rawType.contains("voucher") ||
                rawType.contains("deal") ||
                rawType.contains("sale") -> NotificationCategory.PROMOTIONS
            else -> NotificationCategory.SYSTEM
        }

        fun formatTimeAgo(createdAtMillis: Long?, nowMillis: Long): String {
            if (createdAtMillis == null || createdAtMillis <= 0L) return ""
            val diffSec = ((nowMillis - createdAtMillis) / 1000L).coerceAtLeast(0L)
            return when {
                diffSec < 60L -> "now"
                diffSec < 3600L -> "${diffSec / 60L}m"
                diffSec < 86400L -> "${diffSec / 3600L}h"
                else -> "${diffSec / 86400L}d"
            }
        }
    }
}

private fun CustomerNotification.toAppNotification(nowMillis: Long): AppNotification = AppNotification(
    id = id,
    category = NotificationsState.categoryFor(type),
    title = title,
    body = body,
    timeAgo = NotificationsState.formatTimeAgo(createdAt, nowMillis),
    unread = !read,
    targetRoute = link,
)
