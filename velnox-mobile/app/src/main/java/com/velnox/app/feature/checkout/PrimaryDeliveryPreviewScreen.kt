package com.velnox.app.feature.checkout

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.velnox.app.R
import com.velnox.app.core.customer.*
import com.velnox.app.feature.profile.AddressBookState
import com.velnox.app.ui.components.TopBar

@Composable
fun PrimaryDeliveryPreviewScreen(cartIds: List<String>?, buyNow: CheckoutLine?, onBack:()->Unit, onManageAddresses:()->Unit) {
    val repository = rememberCustomerRepository()
    var addressId by remember { mutableStateOf<String?>(null) }
    var choices by remember { mutableStateOf<Map<String,String>>(emptyMap()) }
    var preview by remember { mutableStateOf<DeliveryPreview?>(null) }
    var shops by remember { mutableStateOf<List<DeliveryShop>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    val addresses=AddressBookState.addresses.toList()
    LaunchedEffect(Unit){AddressBookState.load(repository)}
    LaunchedEffect(addresses){
        if(addresses.none{it.id==addressId}){
            addressId=(addresses.firstOrNull{it.isDefault}?:addresses.firstOrNull())?.id
            choices=emptyMap();preview=null;shops=emptyList()
        }
    }
    LaunchedEffect(addressId,cartIds,buyNow,choices,retry) {
        val id=addressId
        preview=null;error=null
        if(id==null||(cartIds.isNullOrEmpty()&&buyNow==null))return@LaunchedEffect
        busy=true
        val query=DeliveryPreviewRequest(id,cartIds,buyNow,choices.map{DeliverySelection(it.key,it.value)})
        try{
            when(val result=repository.call{api,token->api.deliveryPreview(token,query)}){
                is CustomerResult.Ok->{preview=result.value;shops=result.value.shops}
                is CustomerResult.Failed->{preview=null;shops=emptyList();error=result.message?:if(result.error==CustomerError.Unauthorized)"UNAUTHORIZED" else "UNAVAILABLE"}
            }
        }finally{busy=false}
    }
    val current=preview
    Column(Modifier.fillMaxSize()) {
        TopBar(title=stringResource(R.string.delivery_preview_title),onBack=onBack)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            if(cartIds.isNullOrEmpty()&&buyNow==null) Text(stringResource(R.string.delivery_cart_changed),color=MaterialTheme.colorScheme.error)
            Text(stringResource(R.string.delivery_preview_notice),style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            Text(stringResource(R.string.settings_addresses),style=MaterialTheme.typography.titleMedium)
            if(addresses.isEmpty()) Text(stringResource(R.string.delivery_choose_address))
            addresses.forEach { a->
                OutlinedCard(onClick={ if(addressId!=a.id){addressId=a.id;choices=emptyMap();preview=null;shops=emptyList()} },modifier=Modifier.fillMaxWidth()){
                    Row(Modifier.padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                        RadioButton(selected=addressId==a.id,onClick={if(addressId!=a.id){addressId=a.id;choices=emptyMap();preview=null;shops=emptyList()}})
                        Text(a.shortSummary,style=MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            OutlinedButton(onClick=onManageAddresses){Text(stringResource(R.string.settings_addresses))}
            if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
            error?.let { code->
                Text(stringResource(when(code){
                    "NO_DELIVERY_OFFERS","DESTINATION_UNSUPPORTED"->R.string.delivery_no_offers
                    "OFFER_UNAVAILABLE"->R.string.delivery_offer_changed
                    "CART_CHANGED","STOCK_UNAVAILABLE"->R.string.delivery_cart_changed
                    "UNAUTHORIZED"->R.string.customer_error_unauthorized
                    else->R.string.delivery_unavailable
                }),color=MaterialTheme.colorScheme.error)
                OutlinedButton(onClick={choices=emptyMap();preview=null;shops=emptyList();retry++}){Text(stringResource(R.string.common_retry))}
            }
            shops.forEach { shop->
                Text(shop.name,style=MaterialTheme.typography.titleMedium)
                shop.offers.forEach { offer->
                    val select={if(!busy){preview=null;choices=choices+(shop.id to offer.id)}}
                    OutlinedCard(onClick=select,modifier=Modifier.fillMaxWidth(),enabled=!busy){
                        Row(Modifier.padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                            RadioButton(selected=choices[shop.id]==offer.id,onClick=select,enabled=!busy)
                            Column(Modifier.weight(1f)){
                                Text(offer.carrierName+" · "+offer.serviceName)
                                Text(stringResource(R.string.delivery_days,offer.minDays,offer.maxDays),style=MaterialTheme.typography.bodySmall)
                            }
                            Text("฿"+offer.fee)
                        }
                    }
                }
            }
            if(current!=null&&!busy&&error==null){
                HorizontalDivider()
                Text(stringResource(R.string.delivery_subtotal)+" ฿"+current.subtotal)
                if(current.total!=null){
                    Text(stringResource(R.string.delivery_shipping)+" ฿"+current.shippingTotal)
                    Text(stringResource(R.string.delivery_rounding)+" ฿"+current.discount)
                    Text(stringResource(R.string.delivery_total)+" ฿"+current.total,style=MaterialTheme.typography.titleLarge)
                }else Text(stringResource(R.string.delivery_select_each_shop),color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Button(onClick={},enabled=false,modifier=Modifier.fillMaxWidth().navigationBarsPadding().padding(16.dp)){Text(stringResource(R.string.delivery_payment_unavailable))}
    }
}
