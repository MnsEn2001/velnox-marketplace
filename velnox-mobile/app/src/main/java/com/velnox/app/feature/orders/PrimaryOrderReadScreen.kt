package com.velnox.app.feature.orders

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import kotlinx.coroutines.launch
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.velnox.app.R
import com.velnox.app.core.customer.*
import com.velnox.app.ui.components.TopBar

@Composable
private fun label(s: String) = stringResource(when (s) {
    "pending_payment", "unpaid" -> R.string.orders_status_pending
    "paid" -> R.string.orders_timeline_paid
    "processing" -> R.string.orders_status_processing
    "shipped" -> R.string.orders_timeline_shipped
    "delivered" -> R.string.orders_timeline_delivered
    "cancelled" -> R.string.orders_status_cancelled
    "refunded" -> R.string.primary_order_refunded
    "failed" -> R.string.primary_order_payment_failed
    else -> R.string.common_value_placeholder
})
@Composable
private fun PaymentOnlyBanner() {
    Text(stringResource(R.string.checkout_test_payment), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}
@Composable
fun PrimaryOrdersReadScreen(
    owner: String,
    onOpenOrder: (String) -> Unit,
    onBrowseProducts: () -> Unit,
    initialFilter: OrdersFilter = OrdersFilter.All,
) {
    key(owner) {
        val api = rememberCustomerRepository()
        var rows by remember { mutableStateOf<List<PrimaryOrderRead>>(emptyList()) }
        var cursor by remember { mutableStateOf<String?>(null) }
        var busy by remember { mutableStateOf(true) }
        var failed by remember { mutableStateOf(false) }
        var request by remember { mutableIntStateOf(0) }
        var append by remember { mutableStateOf(false) }
        var filter by remember(initialFilter) { mutableStateOf(initialFilter) }
        var query by remember { mutableStateOf("") }
        val visible = rows.filter { primaryOrderMatches(it, filter, query) }
        LaunchedEffect(request) {
            busy = true
            failed = false
            val c = if (append) cursor else null
            if (!append) {
                rows = emptyList()
                cursor = null
            }
            try {
                when (val r = api.call { a, t -> a.primaryOrders(t, c) }) {
                    is CustomerResult.Ok -> {
                        if ((c != null && r.value.nextCursor == c) || r.value.items.any { x -> rows.any { it.id == x.id } }) {
                            failed = true
                        } else {
                            rows = rows + r.value.items
                            cursor = r.value.nextCursor
                        }
                    }
                    is CustomerResult.Failed -> {
                        failed = true
                        if (!append) { rows = emptyList(); cursor = null }
                    }
                }
            } finally { busy = false }
        }
        Column(Modifier.fillMaxSize()) {
            TopBar(title = stringResource(R.string.orders_title))
            LazyColumn(
                Modifier.weight(1f),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item { PaymentOnlyBanner() }
                item {
                    OutlinedTextField(
                        value = query, onValueChange = { query = it.take(200) },
                        label = { Text(stringResource(R.string.primary_orders_search)) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(8.dp))
                    // Scrollable labels stay legible at 320dp/200% text scale.
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(OrdersFilter.entries) { candidate ->
                            FilterChip(
                                selected = filter == candidate,
                                onClick = { filter = candidate },
                                label = { Text(stringResource(candidate.labelRes)) },
                            )
                        }
                    }
                    if (rows.isNotEmpty()) {
                        Text(
                            stringResource(R.string.primary_orders_loaded_count, visible.size, rows.size),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                if (visible.isEmpty() && !busy && !failed) {
                    item {
                        OutlinedCard(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (rows.isEmpty() && cursor == null) {
                                    Text(stringResource(R.string.orders_empty_title), style = MaterialTheme.typography.titleMedium)
                                    Text(stringResource(R.string.orders_empty_body))
                                    OutlinedButton(onClick = onBrowseProducts) { Text(stringResource(R.string.orders_empty_action)) }
                                } else {
                                    Text(stringResource(R.string.primary_orders_no_match), style = MaterialTheme.typography.titleMedium)
                                    if (cursor != null) Text(stringResource(R.string.primary_orders_more_results), style = MaterialTheme.typography.bodySmall)
                                    OutlinedButton(onClick = { filter = OrdersFilter.All; query = "" }) {
                                        Text(stringResource(R.string.primary_orders_clear))
                                    }
                                }
                            }
                        }
                    }
                }
                items(visible, key = { it.id }) { row ->
                    OutlinedCard(onClick = { onOpenOrder(row.id) }, modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(row.shopName, style = MaterialTheme.typography.titleMedium)
                            Text(row.number, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(label(row.status) + " · " + label(row.paymentStatus), color = MaterialTheme.colorScheme.primary)
                            Text(row.items.first().productName, style = MaterialTheme.typography.bodyLarge)
                            if (row.items.size > 1) Text(
                                stringResource(R.string.primary_orders_more_items, row.items.size - 1),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                style = MaterialTheme.typography.bodySmall,
                            )
                            HorizontalDivider()
                            Text(stringResource(R.string.primary_order_buyer_carrier, row.carrierName, row.serviceName), style = MaterialTheme.typography.bodySmall)
                            Text(stringResource(R.string.checkout_total_payment) + ": " + satangText(row.totalSatang), style = MaterialTheme.typography.titleMedium)
                            Text(stringResource(R.string.orders_detail_open), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
                if (busy) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
                if (failed) item {
                    Text(stringResource(R.string.orders_load_failed), color = MaterialTheme.colorScheme.error)
                    OutlinedButton(onClick = { request++ }) { Text(stringResource(R.string.common_retry)) }
                }
                if (cursor != null && !busy && !failed) item {
                    OutlinedButton(onClick = { append = true; request++ }, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.catalog_load_more))
                    }
                }
                if (!busy && !failed) item {
                    OutlinedButton(onClick = { append = false; request++ }, modifier = Modifier.fillMaxWidth()) {
                        Text(stringResource(R.string.primary_orders_refresh))
                    }
                }
            }
        }
    }
}

@Composable
fun PrimaryOrderDetailReadScreen(owner:String,orderId:String,onBack:()->Unit,onOpenCart:()->Unit,onOpenProduct:(String)->Unit){
    key(owner,orderId){
        val api=rememberCustomerRepository()
        var row by remember{mutableStateOf<PrimaryOrderRead?>(null)}
        var busy by remember{mutableStateOf(true)}
        var failed by remember{mutableStateOf(false)}
        var retry by remember{mutableIntStateOf(0)}
        LaunchedEffect(retry){
            busy=true;failed=false;row=null
            when(val r=api.call{a,t->a.primaryOrder(t,orderId)}){
                is CustomerResult.Ok->row=r.value
                else->failed=true
            }
            busy=false
        }
        Column(Modifier.fillMaxSize().navigationBarsPadding().imePadding()){
            TopBar(title=stringResource(R.string.orders_detail_title),onBack=onBack)
            LazyColumn(Modifier.weight(1f),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                item{PaymentOnlyBanner()}
                if(busy)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                if(failed)item{Text(stringResource(R.string.orders_load_failed));OutlinedButton(onClick={retry++}){Text(stringResource(R.string.common_retry))}}
                row?.let{value->
                    item{OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        Text(value.shopName,style=MaterialTheme.typography.titleMedium)
                        Text(value.number)
                        Text(label(value.status)+" · "+label(value.paymentStatus))
                        val locale = LocalConfiguration.current.locales[0]
                        val createdAt = java.time.format.DateTimeFormatter
                            .ofLocalizedDateTime(java.time.format.FormatStyle.MEDIUM)
                            .withLocale(locale).withZone(java.time.ZoneId.systemDefault())
                            .format(java.time.Instant.parse(value.createdAt))
                        Text(createdAt)
                        Text(stringResource(R.string.primary_order_buyer_carrier, value.carrierName, value.serviceName))
                    }}}
                    item { PrimaryOrderProgress(value.status) }
                    item { Text(stringResource(R.string.orders_detail_items), style = MaterialTheme.typography.titleMedium) }
                    items(value.items,key={it.id}){line->OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        Text(line.productName)
                        line.variantName?.let{Text(it)}
                        Text(satangText(line.unitPriceSatang)+" × "+line.quantity)
                        Text(satangText(line.subtotalSatang))
                        TextButton(onClick = { onOpenProduct(line.productId) }) { Text(stringResource(R.string.primary_order_view_product)) }
                    }}}
                    item {
                        OutlinedCard(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)) {
                                Text(stringResource(R.string.orders_detail_summary), style = MaterialTheme.typography.titleMedium)
                                Text(stringResource(R.string.cart_shipping)+": "+satangText(value.shippingSatang))
                                Text(stringResource(R.string.primary_order_discount)+": "+satangText(value.discountSatang))
                                HorizontalDivider()
                                Text(stringResource(R.string.checkout_total_payment)+": "+satangText(value.totalSatang),style=MaterialTheme.typography.titleLarge)
                            }
                        }
                    }
                    item{PrimaryOrderSupportCard(owner,value.id)}
                    if(value.status in setOf("paid","processing","shipped","delivered","cancelled","refunded"))item{PrimaryReorderCard(owner,value.id,onOpenCart)}
                }
            }
        }
    }
}

/** Show the current status as a stage, not made-up carrier scans or dates. */
@Composable
private fun PrimaryOrderProgress(status: String) {
    val stage = primaryOrderCurrentStage(status)
    val stages = listOf(
        R.string.orders_tab_pending, R.string.orders_timeline_processing,
        R.string.orders_timeline_shipped, R.string.orders_timeline_delivered,
    )
    OutlinedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.orders_detail_timeline), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.primary_order_stage_note), style = MaterialTheme.typography.bodySmall)
            if (stage == null) {
                Text(label(status), color = MaterialTheme.colorScheme.onSurface)
            } else {
                stages.forEachIndexed { index, res ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = (index + 1).toString(),
                            color = if (index == stage) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.labelLarge,
                        )
                        Text(
                            stringResource(res), modifier = Modifier.weight(1f),
                            style = if (index == stage) MaterialTheme.typography.titleSmall else MaterialTheme.typography.bodySmall,
                        )
                        if (index == stage) Text(stringResource(R.string.primary_order_current_stage), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun PrimaryReorderCard(owner:String,order:String,onOpenCart:()->Unit){
    key(owner,order){
        val repo=rememberCustomerRepository();val scope=rememberCoroutineScope();val context=LocalContext.current
        val request=remember{java.util.UUID.randomUUID().toString()}
        var busy by remember{mutableStateOf(false)};var error by remember{mutableStateOf<String?>(null)};var receipt by remember{mutableStateOf<ReorderReceipt?>(null)}
        OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(stringResource(R.string.orders_buy_again),style=MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.reorder_note),style=MaterialTheme.typography.bodySmall)
            if(receipt!=null){
                val value=receipt!!
                Text(if(value.alreadyApplied)stringResource(R.string.reorder_already_applied)else stringResource(R.string.reorder_added,value.addedUnits))
                Button(onClick=onOpenCart){Text(stringResource(R.string.reorder_view_cart))}
            }else Button(enabled=!busy,onClick={
                if(!busy){busy=true;error=null;scope.launch{
                    try{when(val r=repo.call{a,t->a.primaryReorder(t,owner,order,request)}){
                        is CustomerResult.Ok->receipt=r.value
                        is CustomerResult.Failed->error=if(r.message in setOf("PRODUCT_UNAVAILABLE","STOCK_UNAVAILABLE","CART_CHANGED","CART_LIMIT"))context.getString(R.string.reorder_unavailable)else r.userMessage(context)
                    }}finally{busy=false}
                }}
            }){Text(stringResource(if(busy)R.string.orders_reordering else R.string.orders_buy_again))}
            error?.let{Text(it,color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)}
        }}
    }
}
