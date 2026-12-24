package com.velnox.app.feature.checkout

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.runtime.saveable.rememberSaveable
import kotlinx.coroutines.launch
import androidx.compose.ui.unit.dp
import com.velnox.app.R
import com.velnox.app.core.customer.*
import com.velnox.app.feature.profile.AddressBookState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.ui.platform.LocalContext
import com.velnox.app.VelnoxApplication
import java.util.UUID
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import com.velnox.app.core.catalog.PriceFormat
import com.velnox.app.feature.cart.CartItem
import com.velnox.app.ui.components.StandaloneScreen
import com.velnox.app.ui.components.PageGutter
import com.velnox.app.ui.components.PrimaryPill
import com.velnox.app.ui.components.SectionCard
import com.velnox.app.ui.theme.VelnoxBrand
import com.velnox.app.ui.theme.Text2xs
import com.velnox.app.ui.theme.TextXs

@Composable
fun PrimaryDeliveryPreviewScreen(cartIds: List<String>?, buyNow: CheckoutLine?, onBack:()->Unit, onManageAddresses:()->Unit, displayItems:List<CartItem> = emptyList()) {
    val app=LocalContext.current.applicationContext as VelnoxApplication
    val owner=app.session.state.user?.id
    key(owner) { PrimaryDeliveryPreviewContent(cartIds,buyNow,onBack,onManageAddresses,displayItems,owner) }
}
@Composable
private fun PrimaryDeliveryPreviewContent(cartIds:List<String>?,buyNow:CheckoutLine?,onBack:()->Unit,onManageAddresses:()->Unit,displayItems:List<CartItem>,owner:String?){
    val repository = rememberCustomerRepository()
    val app=LocalContext.current.applicationContext as VelnoxApplication
    val retryStorage=remember(app){app.getSharedPreferences("primary_test_purchase_retry",android.content.Context.MODE_PRIVATE)}

    val locale=LocalConfiguration.current.locales[0]
    val defaultShop=stringResource(R.string.cart_default_shop)
    val groups=displayItems.groupBy{it.storeName?.takeIf(String::isNotBlank)?:defaultShop}.map{ShopOrderGroup(it.key,it.value)}
    var showAddressPicker by remember{mutableStateOf(false)}
    var addressId by remember { mutableStateOf<String?>(null) }
    var choices by remember { mutableStateOf<Map<String,String>>(emptyMap()) }
    var preview by remember { mutableStateOf<DeliveryPreview?>(null) }
    var shops by remember { mutableStateOf<List<DeliveryShop>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    val scope=rememberCoroutineScope()
    val uri=LocalUriHandler.current
    var testDelivery by remember { mutableStateOf(false) }
    var checkoutReady by remember { mutableStateOf(false) }
    var consent by remember { mutableStateOf(false) }
    var finalQuote by remember { mutableStateOf<PrimaryCheckoutQuote?>(null) }
    var pending by rememberSaveable { mutableStateOf<String?>(null) }
    var order by remember { mutableStateOf<PrimaryCheckoutOrder?>(null) }
    var paymentBusy by remember { mutableStateOf(false) }
    var paymentError by remember { mutableStateOf(false) }
    var testReady by remember{mutableStateOf(false)}
    var testConsent by remember{mutableStateOf<String?>(null)}
    var testBatch by remember{mutableStateOf<PrimaryTestPurchase?>(null)}
    val locked=pending!=null||order!=null||paymentBusy||testBatch!=null
    LaunchedEffect(testDelivery,retry,owner){
        testReady=false
        if(testDelivery&&owner!=null)testReady=when(val r=repository.call{api,t->api.testPurchaseAvailable(t,owner)}){is CustomerResult.Ok->r.value;else->false}
    }
    LaunchedEffect(retry,owner){
        checkoutReady=false
        val fence=repository.captureFence(owner,true)?:return@LaunchedEffect
        checkoutReady=when(val result=repository.callScoped(fence){api,t->api.primaryCheckoutAvailable(t)}){
            is CustomerResult.Ok->result.value&&app.session.state.user?.id==owner
            else->false
        }
    }
    val addresses=AddressBookState.addresses.toList()
    LaunchedEffect(owner){AddressBookState.load(repository,owner)}
    LaunchedEffect(addresses){
        if(addresses.none{it.id==addressId}){
            addressId=(addresses.firstOrNull{it.isDefault}?:addresses.firstOrNull())?.id
            choices=emptyMap();preview=null;shops=emptyList()
        }
    }
    LaunchedEffect(addressId,cartIds,buyNow,choices,retry,testDelivery,owner) {
        val id=addressId
        preview=null;error=null;finalQuote=null
        if(id==null||(cartIds.isNullOrEmpty()&&buyNow==null)){busy=false;return@LaunchedEffect}
        val fence=repository.captureFence(owner,true)?:run{busy=false;return@LaunchedEffect}
        busy=true
        val query=DeliveryPreviewRequest(id,cartIds,buyNow,choices.map{DeliverySelection(it.key,it.value)},testDelivery)
        try{
            when(val result=repository.callScoped(fence){api,token->api.deliveryPreview(token,query)}){
                is CustomerResult.Ok->{preview=result.value;shops=result.value.shops}
                is CustomerResult.Failed->{preview=null;shops=emptyList();error=result.message?:if(result.error==CustomerError.Unauthorized)"UNAUTHORIZED" else "UNAVAILABLE"}
            }
        }finally{busy=false}
    }
    val current=finalQuote?.preview?:preview
    val review=primaryCheckoutReview(displayItems,current,busy,error)
    val validTotal=review.total
    val testAmount=if(testDelivery&&!busy&&error==null)PrimaryTestPurchaseCodec.amount(preview?.total) else null
    val testRequest=addressId?.let{DeliveryPreviewRequest(it,cartIds,buyNow,choices.map{e->DeliverySelection(e.key,e.value)},true)}
    val testFingerprint=if(owner!=null&&testRequest!=null&&testAmount!=null)runCatching{PrimaryTestPurchaseCodec.fingerprint(owner,testRequest,testAmount)}.getOrNull() else null

    val selectedAddress=addresses.firstOrNull{it.id==addressId}
    val errorText=error?.let { code->stringResource(when(code){
        "NO_DELIVERY_OFFERS","DESTINATION_UNSUPPORTED"->R.string.delivery_no_offers
        "OFFER_UNAVAILABLE"->R.string.delivery_offer_changed
        "CART_CHANGED","STOCK_UNAVAILABLE"->R.string.delivery_cart_changed
        "UNAUTHORIZED"->R.string.customer_error_unauthorized
        else->R.string.delivery_unavailable
    }) }
    StandaloneScreen(title=stringResource(R.string.checkout_title),onBack=onBack,scrollable=false,horizontalPadding=0.dp,modifier=Modifier.fillMaxSize(),bottomBar={
        Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).border(1.dp,MaterialTheme.colorScheme.outlineVariant).navigationBarsPadding().padding(horizontal=PageGutter,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                Column(Modifier.weight(1f)){
                    Text(stringResource(R.string.checkout_total_payment),style=Text2xs,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(validTotal?.let{PriceFormat.format(it,"THB",locale)}?:stringResource(R.string.common_value_placeholder),style=MaterialTheme.typography.titleLarge.copy(fontWeight=FontWeight.Bold),color=VelnoxBrand)
                }
            }
            if(testDelivery&&(testReady||testBatch!=null)&&pending==null&&order==null){
                Text("ขนส่งจำลอง · Stripe Sandbox · ไม่ตัดเงินจริง ไม่จัดส่งสินค้า",style=TextXs)
                if(testBatch==null)Row(verticalAlignment=Alignment.CenterVertically){
                    Checkbox(checked=testConsent!=null&&testConsent==testFingerprint,onCheckedChange={testConsent=if(it)testFingerprint else null},enabled=!paymentBusy&&testFingerprint!=null)
                    Text("ยืนยันยอดชำระเงินทดสอบ",style=TextXs)
                }
                testBatch?.let{b->
                    Text("รายการทดสอบ: "+when(b.status){"paid"->"ชำระเงินทดสอบสำเร็จ";"open"->"รอชำระเงิน";"processing"->"กำลังตรวจสอบ";"expired"->"หมดอายุ";"failed"->"ไม่สำเร็จ";else->"สร้างรายการแล้ว"}+" · ฿"+b.amountSatang/100,style=TextXs)
                }
                if(paymentError)Text("ยังไม่สามารถตรวจสอบรายการทดสอบได้ กรุณาลองรายการเดิมอีกครั้ง",style=TextXs,color=MaterialTheme.colorScheme.error)
                if(testBatch?.status=="open"&&testReady)OutlinedButton(onClick={
                    val prior=testBatch
                    if(paymentBusy||prior==null||owner==null||app.session.state.user?.id!=owner)return@OutlinedButton
                    paymentBusy=true;paymentError=false
                    scope.launch{
                        try{
                            val next=repository.call{api,t->api.testPurchaseStart(t,owner,prior.id,prior.amountSatang)}
                            if(next is CustomerResult.Ok&&app.session.state.user?.id==owner){
                                testBatch=next.value
                                next.value.url?.let{runCatching{uri.openUri(it)}.onFailure{paymentError=true}}
                            }else paymentError=true
                        }finally{paymentBusy=false}
                    }
                },enabled=!paymentBusy,modifier=Modifier.fillMaxWidth()){Text("เปิดหน้าชำระเงินทดสอบเดิม")}
                if(testReady&&testBatch?.status in setOf("paid","expired","failed"))OutlinedButton(onClick={
                    val prior=testBatch
                    val fingerprint=testFingerprint
                    if(paymentBusy||prior==null||owner==null||fingerprint==null||testAmount!=prior.amountSatang||app.session.state.user?.id!=owner)return@OutlinedButton
                    paymentBusy=true;paymentError=false
                    scope.launch{
                        try{
                            val receipt=repository.call{api,t->api.testPurchaseReceipt(t,owner,prior.id,prior.amountSatang)}
                            if(receipt !is CustomerResult.Ok||receipt.value.status !in setOf("paid","expired","failed")||app.session.state.user?.id!=owner){paymentError=true;return@launch}
                            check(retryStorage.edit().putString("request."+fingerprint,prior.id).commit())
                            testBatch=null;testConsent=null
                        }catch(_:Exception){paymentError=true}finally{paymentBusy=false}
                    }
                },enabled=!paymentBusy,modifier=Modifier.fillMaxWidth()){Text("เริ่มรายการทดสอบใหม่")}
                Button(onClick={
                    if(paymentBusy||owner==null||app.session.state.user?.id!=owner)return@Button
                    val prior=testBatch
                    if(prior==null&&(!testReady||testConsent==null||testConsent!=testFingerprint||testAmount==null||testRequest==null))return@Button
                    paymentBusy=true;paymentError=false
                    scope.launch{
                        try{
                            if(prior!=null){
                                val r=repository.call{api,t->api.testPurchaseReceipt(t,owner,prior.id,prior.amountSatang)}
                                if(app.session.state.user?.id==owner&&r is CustomerResult.Ok)testBatch=r.value else paymentError=true
                            }else{
                                val fingerprint=requireNotNull(testFingerprint)
                                val amount=requireNotNull(testAmount)
                                val request=requireNotNull(testRequest)
                                val key="request."+fingerprint
                                val requestId=retryStorage.getString(key,null)?:UUID.randomUUID().toString().also{
                                    check(retryStorage.edit().putString(key,it).commit())
                                }
                                val outcome=repository.call{api,t->api.testPurchaseIssue(t,owner,request,requestId,amount)}
                                if(outcome !is CustomerResult.Ok||app.session.state.user?.id!=owner){paymentError=true;return@launch}
                                val batch=outcome.value
                                if(batch.status in setOf("reserved","open")){
                                    val started=repository.call{api,t->api.testPurchaseStart(t,owner,batch.id,amount)}
                                    if(started !is CustomerResult.Ok||app.session.state.user?.id!=owner){paymentError=true;return@launch}
                                    testBatch=started.value
                                    started.value.url?.let{runCatching{uri.openUri(it)}.onFailure{paymentError=true}}
                                }else testBatch=batch
                            }
                        }catch(_:Exception){paymentError=true}finally{paymentBusy=false}
                    }
                },enabled=!busy&&!paymentBusy&&(testBatch!=null||(testReady&&testFingerprint!=null&&testConsent==testFingerprint)),modifier=Modifier.fillMaxWidth()){
                    Text(if(testBatch!=null)"ตรวจสอบสถานะรายการทดสอบ" else "ชำระเงินทดสอบ (ไม่จัดส่งจริง)")
                }
            }else if(checkoutReady&&!testDelivery){
                Row(verticalAlignment=Alignment.CenterVertically){Checkbox(checked=consent,onCheckedChange={consent=it},enabled=!paymentBusy);Text("Stripe Sandbox เท่านั้น ไม่ตัดเงินจริง")}
                order?.let{Text("สถานะคำสั่งซื้อ: "+it.status+" · ฿"+it.amountSatang/100)}
                if(paymentError)Text("ยังไม่สามารถตรวจสอบรายการนี้ได้ กรุณาลองรายการเดิมอีกครั้ง",color=MaterialTheme.colorScheme.error)
                Button(onClick={
                    if(paymentBusy||testDelivery||owner==null||app.session.state.user?.id!=owner)return@Button
                    paymentBusy=true;paymentError=false
                    scope.launch{
                        try{
                            val fence=repository.captureFence(owner,true)?:run{paymentError=true;return@launch}
                            val batch=order
                            val issue=pending?:finalQuote?.id
                            if(batch!=null&&batch.status!="open"){
                                when(val r=repository.callScoped(fence){api,t->api.primaryCheckoutOrder(t,batch.id)}){
                                    is CustomerResult.Ok->if(app.session.state.user?.id==owner)order=r.value else paymentError=true
                                    else->paymentError=true
                                }
                            }else if(issue!=null){
                                pending=issue
                                when(val r=repository.callScoped(fence){api,t->api.primaryCheckoutStart(t,issue)}){
                                    is CustomerResult.Ok->{if(app.session.state.user?.id==owner&&repository.isCurrent(fence)){order=r.value; r.value.url?.let{runCatching{uri.openUri(it)}.onFailure{paymentError=true}}}else paymentError=true}
                                    else->paymentError=true
                                }
                            }else{
                                val id=addressId
                                if(id!=null){
                                    val query=DeliveryPreviewRequest(id,cartIds,buyNow,choices.map{DeliverySelection(it.key,it.value)})
                                    when(val r=repository.callScoped(fence){api,t->api.primaryCheckoutQuote(t,query)}){
                                        is CustomerResult.Ok->if(app.session.state.user?.id==owner)finalQuote=r.value else paymentError=true
                                        else->paymentError=true
                                    }
                                }
                            }
                        }finally{paymentBusy=false}
                    }
                },enabled=!busy&&!paymentBusy&&consent&&(order!=null||pending!=null||validTotal!=null),modifier=Modifier.fillMaxWidth()){
                    Text(if(order?.status=="open")"เปิดการชำระเงินเดิมอีกครั้ง" else if(order!=null)"ตรวจสอบสถานะ" else if(pending!=null)"ดำเนินการรายการเดิม" else if(finalQuote!=null)"ยืนยันและชำระเงินทดสอบ" else "ตรวจสอบยอดก่อนสั่งซื้อ")
                }
            }else PrimaryPill(label=stringResource(R.string.checkout_place_order),onClick={},enabled=false,modifier=Modifier.fillMaxWidth())
        }
    }){
        LazyColumn(Modifier.fillMaxWidth().weight(1f),contentPadding=PaddingValues(horizontal=PageGutter,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            item{
                if(selectedAddress==null)MissingAddressCard(onAddAddress=onManageAddresses)
                else AddressCard(address=selectedAddress,onChange={if(!locked)showAddressPicker=true})
            }
            items(groups,key={it.shopName}){group->ShopItemsSection(group=group,shopShippingFee=null,currency="THB",locale=locale)}
            item{
                SectionCard(modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        Text(stringResource(R.string.checkout_choose_carrier),style=TextXs.copy(fontWeight=FontWeight.SemiBold))
                        Row(verticalAlignment=Alignment.CenterVertically){Checkbox(checked=testDelivery,onCheckedChange={testDelivery=it;choices=emptyMap();shops=emptyList();preview=null;finalQuote=null;consent=false;testConsent=null;paymentError=false},enabled=!locked&&!busy);Text("ใช้ค่าขนส่งจำลองเพื่อทดสอบเท่านั้น",style=TextXs)}
                        if(testDelivery)Text(if(testReady)"ไม่มีการส่งสินค้าจริง ชำระเงินทดสอบเท่านั้น" else "ไม่มีการส่งสินค้าจริง และยังไม่เปิดชำระเงินด้วยเรตจำลอง",style=TextXs,color=MaterialTheme.colorScheme.error)
                        Text(stringResource(R.string.delivery_preview_notice),style=Text2xs,color=MaterialTheme.colorScheme.onSurfaceVariant)
                        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
                        if(errorText!=null)Text(errorText,style=TextXs,color=MaterialTheme.colorScheme.error)
                        if(selectedAddress==null)Text(stringResource(R.string.delivery_choose_address),style=TextXs)
                        if(cartIds.isNullOrEmpty()&&buyNow==null)Text(stringResource(R.string.delivery_cart_changed),color=MaterialTheme.colorScheme.error)
                        if(!busy&&shops.any{it.offers.isEmpty()})OutlinedButton(onClick={if(!locked){choices=emptyMap();preview=null;shops=emptyList();retry++}},enabled=!locked){Text(stringResource(R.string.common_retry))}
                        shops.forEach { shop->
                            Text(shop.name,style=TextXs.copy(fontWeight=FontWeight.SemiBold))
                            if(shop.offers.isEmpty())Text(stringResource(R.string.delivery_no_offers),style=TextXs,color=MaterialTheme.colorScheme.onSurfaceVariant)
                            shop.offers.forEach{offer->
                                val select={if(!busy&&!locked){preview=null;choices=choices+(shop.id to offer.id)}}
                                OutlinedCard(onClick=select,modifier=Modifier.fillMaxWidth(),enabled=!busy&&!locked){
                                    Row(Modifier.padding(10.dp),verticalAlignment=Alignment.CenterVertically){
                                        RadioButton(selected=choices[shop.id]==offer.id,onClick=select,enabled=!busy&&!locked)
                                        Column(Modifier.weight(1f)){Text(offer.carrierName+" · "+offer.serviceName,style=TextXs);Text(stringResource(R.string.delivery_days,offer.minDays,offer.maxDays),style=Text2xs)}
                                        Text("฿"+offer.fee,style=TextXs)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            item{
                SectionCard(modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        Text(stringResource(R.string.checkout_payment_method),style=TextXs.copy(fontWeight=FontWeight.SemiBold))
                        Text(stringResource(if((checkoutReady&&!testDelivery)||(testReady&&testDelivery))R.string.checkout_test_payment else R.string.delivery_payment_unavailable),style=TextXs,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            item{
                OrderSummarySection(itemCount=displayItems.sumOf{it.quantity},itemsSubtotal=review.subtotal,shippingTotal=review.shipping,
                    shippingLoading=busy,discount=review.discount,grandTotal=validTotal,currency="THB",quoteError=errorText,
                    onRetryQuote={if(!locked){choices=emptyMap();preview=null;shops=emptyList();retry++}},locale=locale,estimatedSubtotal=review.estimated)
            }
        }
    }
    if(showAddressPicker){
        AlertDialog(onDismissRequest={showAddressPicker=false},title={Text(stringResource(R.string.address_select_title))},text={
            LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){
                items(addresses,key={it.id}){a->
                    OutlinedCard(onClick={if(!locked){addressId=a.id;choices=emptyMap();preview=null;shops=emptyList();showAddressPicker=false}},modifier=Modifier.fillMaxWidth()){
                        Row(Modifier.padding(10.dp),verticalAlignment=Alignment.CenterVertically){RadioButton(selected=addressId==a.id,onClick=null);Text(a.shortSummary)}
                    }
                }
            }
        },confirmButton={TextButton(onClick={showAddressPicker=false;onManageAddresses()},enabled=!locked){Text(stringResource(R.string.checkout_change_address))}},dismissButton={TextButton(onClick={showAddressPicker=false}){Text(stringResource(R.string.common_cancel))}})
    }
}
