package com.velnox.app.feature.orders

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.velnox.app.R
import com.velnox.app.core.customer.*
import com.velnox.app.ui.components.TopBar

private fun label(s:String)=when(s){
    "pending_payment"->"รอชำระเงิน";"paid"->"ชำระแล้ว";"processing"->"กำลังดำเนินการ";"shipped"->"จัดส่งแล้ว"
    "delivered"->"ได้รับแล้ว";"cancelled"->"ยกเลิก";"refunded"->"คืนเงิน";"unpaid"->"ยังไม่ได้ชำระ";"failed"->"ไม่สำเร็จ";else->s
}
@Composable
private fun PaymentOnlyBanner(){
    Text("การชำระเงินผ่าน Stripe Sandbox เท่านั้น · ไม่ใช่เงินจริง",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
}
@Composable
fun PrimaryOrdersReadScreen(owner:String,onOpenOrder:(String)->Unit,onBrowseProducts:()->Unit){
    key(owner){
        val api=rememberCustomerRepository()
        var rows by remember{mutableStateOf<List<PrimaryOrderRead>>(emptyList())}
        var cursor by remember{mutableStateOf<String?>(null)}
        var busy by remember{mutableStateOf(true)}
        var failed by remember{mutableStateOf(false)}
        var request by remember{mutableIntStateOf(0)}
        var append by remember{mutableStateOf(false)}
        LaunchedEffect(request){
            busy=true;failed=false
            val c=if(append)cursor else null
            if(!append){rows=emptyList();cursor=null}
            when(val r=api.call{a,t->a.primaryOrders(t,c)}){
                is CustomerResult.Ok->{
                    if((c!=null&&r.value.nextCursor==c)||r.value.items.any{x->rows.any{it.id==x.id}}){failed=true}
                    else{rows=rows+r.value.items;cursor=r.value.nextCursor}
                }
                else->{failed=true;if(!append){rows=emptyList();cursor=null}}
            }
            busy=false
        }
        Column(Modifier.fillMaxSize()){
            TopBar(title=stringResource(R.string.orders_title))
            LazyColumn(Modifier.weight(1f),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                item{PaymentOnlyBanner()}
                if(rows.isEmpty()&&!busy&&!failed){item{Text(stringResource(R.string.orders_empty_title));OutlinedButton(onClick=onBrowseProducts){Text(stringResource(R.string.orders_empty_action))}}}
                items(rows,key={it.id}){row->
                    OutlinedCard(onClick={onOpenOrder(row.id)},modifier=Modifier.fillMaxWidth()){
                        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                            Text(row.shopName,style=MaterialTheme.typography.titleMedium)
                            Text(row.number,style=MaterialTheme.typography.bodySmall)
                            Text(label(row.status)+" · "+label(row.paymentStatus),color=MaterialTheme.colorScheme.primary)
                            Text(row.items.first().productName)
                            Text(row.carrierName+" · "+row.serviceName,style=MaterialTheme.typography.bodySmall)
                            Text(satangText(row.totalSatang),style=MaterialTheme.typography.titleMedium)
                        }
                    }
                }
                if(busy)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                if(failed)item{Text(stringResource(R.string.orders_load_failed));OutlinedButton(onClick={request++}){Text(stringResource(R.string.common_retry))}}
                if(cursor!=null&&!busy&&!failed)item{OutlinedButton(onClick={append=true;request++}){Text("โหลดเพิ่มเติม")}}
                if(!busy&&!failed)item{OutlinedButton(onClick={append=false;request++}){Text("รีเฟรช")}}
            }
        }
    }
}

@Composable
fun PrimaryOrderDetailReadScreen(owner:String,orderId:String,onBack:()->Unit){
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
        Column(Modifier.fillMaxSize()){
            TopBar(title=stringResource(R.string.orders_title),onBack=onBack)
            LazyColumn(Modifier.weight(1f),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                item{PaymentOnlyBanner()}
                if(busy)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                if(failed)item{Text(stringResource(R.string.orders_load_failed));OutlinedButton(onClick={retry++}){Text(stringResource(R.string.common_retry))}}
                row?.let{value->
                    item{OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        Text(value.shopName,style=MaterialTheme.typography.titleMedium)
                        Text(value.number)
                        Text(label(value.status)+" · "+label(value.paymentStatus))
                        Text(value.createdAt)
                        Text("ขนส่งที่ผู้ซื้อเลือก: "+value.carrierName+" · "+value.serviceName)
                    }}}
                    items(value.items,key={it.id}){line->OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        Text(line.productName)
                        line.variantName?.let{Text(it)}
                        Text(satangText(line.unitPriceSatang)+" × "+line.quantity)
                        Text(satangText(line.subtotalSatang))
                    }}}
                    item{Text("ค่าจัดส่ง: "+satangText(value.shippingSatang));Text("ส่วนลด: "+satangText(value.discountSatang));Text("ยอดรวม: "+satangText(value.totalSatang),style=MaterialTheme.typography.titleLarge)}
                    item{PrimaryOrderSupportCard(owner,value.id)}
                }
            }
        }
    }
}
