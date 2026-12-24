@file:OptIn(ExperimentalMaterial3Api::class)

package com.velnox.app.feature.wishlist

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.velnox.app.R
import com.velnox.app.core.catalog.PriceFormat
import com.velnox.app.core.customer.CustomerResult
import com.velnox.app.core.customer.LoadStatus
import com.velnox.app.core.customer.rememberCustomerRepository
import com.velnox.app.core.customer.userMessage
import com.velnox.app.feature.cart.CartState
import com.velnox.app.ui.components.BrandBadge
import com.velnox.app.ui.components.CardDivider
import com.velnox.app.ui.components.EmptyState
import com.velnox.app.ui.components.PageGutter
import com.velnox.app.ui.components.SectionCard
import com.velnox.app.ui.components.StandaloneScreen
import com.velnox.app.ui.components.velnoxClickable
import com.velnox.app.ui.icons.VelnoxIcons
import com.velnox.app.ui.theme.Squircle
import com.velnox.app.ui.theme.SquircleLg
import com.velnox.app.ui.theme.SquircleSm
import com.velnox.app.ui.theme.Text2xs
import com.velnox.app.ui.theme.TextXs
import com.velnox.app.ui.theme.VelnoxBrand
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Dedicated Wishlist screen displaying bookmarked products with immediate Move to Cart,
 * stock status indicator, and quick removal with undo capability.
 */
@Composable
fun WishlistScreen(
    cartState: CartState,
    onBack: () -> Unit,
    onOpenProduct: (productId: String) -> Unit,
    onExplore: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val items = WishlistState.items
    val status = WishlistState.status
    val locale = LocalConfiguration.current.locales[0]
    val context = LocalContext.current
    val repository = rememberCustomerRepository()
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        WishlistState.load(repository)
    }

    var recentlyRemoved by remember { mutableStateOf<WishlistItem?>(null) }
    var actionNotice by remember { mutableStateOf<String?>(null) }

    StandaloneScreen(
        title = stringResource(R.string.wishlist_title),
        onBack = onBack,
        scrollable = false,
        horizontalPadding = 0.dp,
        modifier = modifier.fillMaxSize(),
    ) {
        if (items.isEmpty()) {
            when (status) {
                LoadStatus.Loading -> {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = stringResource(R.string.customer_loading),
                            style = TextXs,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                LoadStatus.Failed -> {
                    EmptyState(
                        icon = VelnoxIcons.Heart,
                        title = stringResource(R.string.wishlist_load_failed),
                        body = stringResource(R.string.customer_error_network),
                        actionLabel = stringResource(R.string.common_retry),
                        onAction = { scope.launch { WishlistState.load(repository) } },
                    )
                }

                LoadStatus.Idle, LoadStatus.Ready -> {
                    EmptyState(
                        icon = VelnoxIcons.Heart,
                        title = stringResource(R.string.wishlist_empty_title),
                        body = stringResource(R.string.wishlist_empty_body),
                        actionLabel = stringResource(R.string.wishlist_explore),
                        onAction = onExplore,
                    )
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .weight(1f),
                contentPadding = PaddingValues(horizontal = PageGutter, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                item {
                    Text(
                        text = stringResource(R.string.wishlist_count, items.size),
                        style = Text2xs.copy(fontWeight = FontWeight.Medium),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(bottom = 2.dp),
                    )
                }

                items(items, key = { it.productId }) { item ->
                    WishlistItemCard(
                        item = item,
                        locale = locale,
                        onClick = { onOpenProduct(item.productId) },
                        onMoveToCart = {
                            scope.launch {
                                val res = cartState.addRemote(
                                    repository = repository,
                                    productId = item.productId,
                                    variantId = null,
                                    quantity = 1,
                                )
                                actionNotice = when (res) {
                                    is CustomerResult.Ok -> context.getString(R.string.product_added_to_cart, item.name)
                                    is CustomerResult.Failed -> res.userMessage(context)
                                }
                                delay(3000)
                                actionNotice = null
                            }
                        },
                        onRemove = {
                            scope.launch {
                                when (val res = WishlistState.toggleRemote(repository, item)) {
                                    is CustomerResult.Ok -> {
                                        recentlyRemoved = item
                                        actionNotice = context.getString(R.string.wishlist_removed)
                                        delay(4000)
                                        if (recentlyRemoved == item) {
                                            recentlyRemoved = null
                                            actionNotice = null
                                        }
                                    }

                                    is CustomerResult.Failed -> {
                                        recentlyRemoved = null
                                        actionNotice = res.userMessage(context)
                                        delay(3000)
                                        actionNotice = null
                                    }
                                }
                            }
                        },
                    )
                }
            }
        }

        // Action / Undo Banner
        AnimatedVisibility(
            visible = actionNotice != null,
            enter = fadeIn(),
            exit = fadeOut(),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = PageGutter, vertical = 8.dp)
                    .clip(Squircle)
                    .background(MaterialTheme.colorScheme.secondaryContainer)
                    .padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = actionNotice.orEmpty(),
                    style = Text2xs,
                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (recentlyRemoved != null) {
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = stringResource(R.string.wishlist_undo),
                        style = TextXs.copy(fontWeight = FontWeight.Bold),
                        color = VelnoxBrand,
                        modifier = Modifier
                            .velnoxClickable(role = Role.Button) {
                                val target = recentlyRemoved
                                recentlyRemoved = null
                                actionNotice = null
                                if (target != null) {
                                    scope.launch {
                                        WishlistState.toggleRemote(repository, target)
                                    }
                                }
                            }
                            .padding(4.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun WishlistItemCard(
    item: WishlistItem,
    locale: java.util.Locale,
    onClick: () -> Unit,
    onMoveToCart: () -> Unit,
    onRemove: () -> Unit,
    primary:Boolean=false,
    exactPrice:String?=null,
    enabled:Boolean=true,
) {
    val priceFormatted = exactPrice?.let{"฿"+it} ?: item.price?.let { PriceFormat.format(it, item.currency, locale) } ?: "฿${item.price ?: 0.0}"

    SectionCard(
        modifier = Modifier
            .fillMaxWidth()
            .velnoxClickable(role = Role.Button, onClick = onClick),
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // Product Thumbnail
                Box(
                    modifier = Modifier
                        .size(80.dp)
                        .clip(SquircleSm)
                        .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f))
                        .border(1.dp, MaterialTheme.colorScheme.outlineVariant, SquircleSm),
                    contentAlignment = Alignment.Center,
                ) {
                    if (!item.imageUrl.isNullOrBlank()) {
                        AsyncImage(
                            model = item.imageUrl,
                            contentDescription = item.name,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize(),
                        )
                    } else {
                        Icon(
                            imageVector = VelnoxIcons.ShoppingBag,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                }

                Spacer(Modifier.width(12.dp))

                // Details
                Column(modifier = Modifier.weight(1f)) {
                    if (!item.shopName.isNullOrBlank()) {
                        Text(
                            text = item.shopName,
                            style = Text2xs,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(2.dp))
                    }

                    Text(
                        text = item.name,
                        style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )

                    Spacer(Modifier.height(4.dp))

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = priceFormatted,
                            style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Bold),
                            color = VelnoxBrand,
                        )

                        if (item.inStock) {
                            BrandBadge(text = stringResource(R.string.wishlist_in_stock))
                        } else {
                            Text(
                                text = stringResource(R.string.wishlist_out_of_stock),
                                style = Text2xs,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                }
            }

            Spacer(Modifier.height(10.dp))
            CardDivider()
            Spacer(Modifier.height(8.dp))

            // Actions row: Move to Cart & Remove
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // Remove button
                Row(
                    modifier = Modifier
                        .clip(Squircle)
                        .velnoxClickable(role = Role.Button, enabled=enabled, onClick = onRemove)
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = VelnoxIcons.Trash,
                        contentDescription = stringResource(R.string.common_delete),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(14.dp),
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = stringResource(R.string.common_delete),
                        style = Text2xs,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                Spacer(Modifier.width(8.dp))

                // Move to Cart button
                Row(
                    modifier = Modifier
                        .clip(Squircle)
                        .background(MaterialTheme.colorScheme.primaryContainer)
                        .velnoxClickable(role = Role.Button, enabled=enabled, onClick = onMoveToCart)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = VelnoxIcons.ShoppingCart,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(14.dp),
                    )
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = stringResource(if(primary)R.string.wishlist_view_product else R.string.wishlist_move_to_cart),
                        style = Text2xs.copy(fontWeight = FontWeight.Bold),
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }
        }
    }
}

/** Original layout and icon set, backed exclusively by the canonical primary API. */
@Composable
fun PrimaryWishlistScreen(owner:String,onBack:()->Unit,onOpenProduct:(String)->Unit){
    val session=com.velnox.app.core.session.LocalSession.current
    val repository=rememberCustomerRepository()
    val scope=rememberCoroutineScope()
    val context=LocalContext.current
    val locale=LocalConfiguration.current.locales[0]
    val current={session.state.user?.takeIf{it.accountType=="marketplace"}?.id}
    val items=PrimaryWishlistState.items(owner)
    val phase=PrimaryWishlistState.status(owner)
    val busy=PrimaryWishlistState.busy(owner)
    LaunchedEffect(owner){if(phase==LoadStatus.Idle)PrimaryWishlistState.load(repository,owner,current)}
    StandaloneScreen(title=stringResource(R.string.wishlist_title),onBack=onBack,scrollable=false,horizontalPadding=0.dp,
        modifier=Modifier.fillMaxSize()){
        when{
            phase==LoadStatus.Failed -> EmptyState(icon=VelnoxIcons.Heart,title=stringResource(R.string.wishlist_load_failed),
                body=stringResource(R.string.common_retry),actionLabel=stringResource(R.string.common_retry),
                onAction={scope.launch{PrimaryWishlistState.load(repository,owner,current)}})
            phase!=LoadStatus.Ready -> Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){Text(stringResource(R.string.customer_loading))}
            items.isEmpty()->EmptyState(icon=VelnoxIcons.Heart,title=stringResource(R.string.wishlist_empty_title),
                body=stringResource(R.string.wishlist_empty_body),actionLabel=stringResource(R.string.wishlist_explore),onAction=onBack)
            else->LazyColumn(contentPadding=PaddingValues(horizontal=PageGutter,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                items(items,key={it.productId}){row->
                    val remove:()->Unit={scope.launch{
                        when(val result=PrimaryWishlistState.set(repository,owner,current,row.productId,false)){
                            is CustomerResult.Ok->android.widget.Toast.makeText(context,R.string.wishlist_removed,android.widget.Toast.LENGTH_SHORT).show()
                            is CustomerResult.Failed->android.widget.Toast.makeText(context,result.userMessage(context),android.widget.Toast.LENGTH_SHORT).show()
                        }
                    };Unit}
                    val product=row.product
                    if(product==null){
                        SectionCard(modifier=Modifier.fillMaxWidth()){
                            Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                                Text(stringResource(R.string.wishlist_product_unavailable),Modifier.weight(1f),style=TextXs)
                                TextButton(onClick=remove,enabled=!busy){Text(stringResource(R.string.common_delete))}
                            }
                        }
                    }else{
                        WishlistItemCard(item=WishlistItem(product.id,product.name,currency="THB",imageUrl=product.imageMediaId?.let{"https://velshop.pages.dev/api/product-media/$it"},shopName=product.shopName,inStock=product.inStock),
                            locale=locale,onClick={onOpenProduct(product.id)},onMoveToCart={onOpenProduct(product.id)},onRemove=remove,
                            primary=true,exactPrice=java.math.BigDecimal.valueOf(product.priceSatang,2).stripTrailingZeros().toPlainString(),enabled=!busy)
                    }
                }
            }
        }
    }
}
