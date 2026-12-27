package com.velnox.app.navigation

import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.interaction.MutableInteractionSource

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.velnox.app.R
import com.velnox.app.ui.icons.VelnoxIcons
import com.velnox.app.ui.theme.Circle
import com.velnox.app.ui.theme.SquircleSm
import com.velnox.app.ui.theme.Text2xs
import com.velnox.app.ui.theme.VelnoxBrand

/** The five main destinations. Order is the bottom-bar order. */
enum class AppTab(
    val key: String,
    @StringRes val labelRes: Int,
    val icon: ImageVector,
) {
    Home("home", R.string.nav_home, VelnoxIcons.Home),
    Market("market", R.string.nav_market, VelnoxIcons.ShoppingBag),
    Orders("orders", R.string.nav_orders, VelnoxIcons.Package),
    Cart("cart", R.string.nav_cart, VelnoxIcons.ShoppingCart),
    Account("account", R.string.nav_account, VelnoxIcons.User);

    companion object {
        fun fromKey(key: String?): AppTab = when (key) {
            "home" -> Home
            "market" -> Market
            "orders" -> Orders
            "cart" -> Cart
            "account", "profile" -> Account
            else -> Home
        }
    }
}

/**
 * Bottom navigation bar shared by every main screen.
 *
 * Material 3 navigation-bar geometry is used (icon above a 12sp label, one
 * fifth of the width each) but the indicator is a Velnox squircle with the
 * emerald accent, per the design system rather than the default M3 pill.
 */
@Composable
fun VelnoxBottomBar(
    selected: AppTab,
    onSelect: (AppTab) -> Unit,
    modifier: Modifier = Modifier,
    cartCount: Int = 0,
    ordersBadge: Int = 0,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface),
    ) {
        HorizontalDivider(color = MaterialTheme.colorScheme.outline)
        BoxWithConstraints(
            modifier = Modifier.fillMaxWidth().navigationBarsPadding(),
        ) {
            val compact = useCompactBottomNavigation(maxWidth.value, LocalDensity.current.fontScale)
            Column(Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 6.dp, vertical = 6.dp)
                        .selectableGroup(),
                ) {
                    AppTab.entries.forEach { tab ->
                        val badge = when (tab) {
                            AppTab.Cart -> cartCount
                            AppTab.Orders -> ordersBadge
                            else -> 0
                        }
                        BottomBarItem(
                            tab = tab,
                            selected = tab == selected,
                            badge = badge,
                            showLabel = !compact,
                            onClick = { onSelect(tab) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                // Five full labels cannot fit at accessibility font sizes. Keep
                // every icon actionable, name each for TalkBack and render the
                // active destination's name at full scale across the whole row.
                if (compact) {
                    Text(
                        text = stringResource(selected.labelRes),
                        style = Text2xs.copy(fontWeight = FontWeight.SemiBold),
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 8.dp, end = 8.dp, bottom = 6.dp)
                            .clearAndSetSemantics { },
                    )
                }
            }
        }
    }
}

@Composable
private fun BottomBarItem(
    tab: AppTab,
    selected: Boolean,
    badge: Int = 0,
    showLabel: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val label = stringResource(tab.labelRes)
    val interactionSource = remember { MutableInteractionSource() }
    Column(
        modifier = modifier
            .heightIn(min = 48.dp)
            .clip(SquircleSm)
            .selectable(
                selected = selected,
                interactionSource = interactionSource,
                indication = null,
                role = Role.Tab,
                onClick = onClick,
            )
            .semantics {
                contentDescription = if (badge > 0) "$label, $badge" else label
            }
            .padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(contentAlignment = Alignment.TopEnd) {
            Box(
                modifier = Modifier
                    .size(width = 44.dp, height = 26.dp)
                    .clip(SquircleSm)
                    .background(
                        if (selected) {
                            VelnoxBrand.copy(alpha = 0.16f)
                        } else {
                            androidx.compose.ui.graphics.Color.Transparent
                        }
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = tab.icon,
                    contentDescription = null,
                    tint = if (selected) VelnoxBrand else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(19.dp),
                )
            }
            if (badge > 0) {
                Box(
                    modifier = Modifier
                        .heightIn(min = 15.dp)
                        .widthIn(min = 15.dp)
                        .clip(Circle)
                        .background(MaterialTheme.colorScheme.error),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = if (badge > 9) "9+" else badge.toString(),
                        style = Text2xs.copy(
                            fontWeight = FontWeight.Bold,
                        ),
                        color = MaterialTheme.colorScheme.onError,
                        modifier = Modifier.padding(horizontal = 2.dp).clearAndSetSemantics { },
                    )
                }
            }
        }
        if (showLabel) {
            Spacer(Modifier.height(3.dp))
            Text(
                text = label,
                style = Text2xs,
                color = if (selected) {
                    MaterialTheme.colorScheme.onSurface
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                },
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 2.dp).clearAndSetSemantics { },
            )
        }
    }
}

/** Frame for a tab: content plus the shared bottom bar. */
@Composable
fun TabScaffold(
    selected: AppTab,
    onSelectTab: (AppTab) -> Unit,
    cartCount: Int = 0,
    ordersBadge: Int = 0,
    content: @Composable () -> Unit,
) {
    Column(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.weight(1f)) {
            content()
        }
        VelnoxBottomBar(
            selected = selected,
            onSelect = onSelectTab,
            cartCount = cartCount,
            ordersBadge = ordersBadge,
        )
    }
}
