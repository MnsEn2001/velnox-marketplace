package com.velnox.app.feature.orders

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.velnox.app.core.customer.*
import kotlinx.coroutines.launch

private val supportReasons=linkedMapOf("ordered_by_mistake" to "สั่งซื้อผิด","changed_mind" to "เปลี่ยนใจ","delivery_issue" to "ปัญหาการจัดส่ง","damaged" to "สินค้าเสียหาย","wrong_item" to "ได้รับสินค้าไม่ตรง","other" to "เหตุผลอื่น")
@Composable
fun PrimaryOrderSupportCard(owner:String,order:String){
    key(owner,order){
        val api=rememberCustomerRepository()
        val scope=rememberCoroutineScope()
        var data by remember{mutableStateOf<PrimarySupportData?>(null)}
        var busy by remember{mutableStateOf(false)}
        var error by remember{mutableStateOf(false)}
        var notice by remember{mutableStateOf(false)}
        var kind by remember{mutableStateOf<String?>(null)}
        var reason by remember{mutableStateOf<String?>(null)}
        suspend fun load(action:PrimarySupportAction?=null){
            if(busy)return
            busy=true;error=false;notice=false
            when(val result=api.call{a,t->a.primaryOrderSupport(t,owner,order,action)}){
                is CustomerResult.Ok->{data=result.value;kind=null;reason=null;notice=action!=null}
                is CustomerResult.Failed->{data=null;error=true}
            }
            busy=false
        }
        LaunchedEffect(owner,order){load()}
        OutlinedCard(Modifier.fillMaxWidth()){
            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(9.dp)){
                Text("คำขอเกี่ยวกับคำสั่งซื้อ",style=MaterialTheme.typography.titleMedium)
                Text("บันทึกคำขอเท่านั้น ไม่ยกเลิกคำสั่งซื้อ ไม่คืนเงิน และไม่จัดส่งกลับอัตโนมัติ",style=MaterialTheme.typography.bodySmall)
                if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
                if(error)Text("ไม่สามารถยืนยันคำขอได้ กรุณารีเฟรชก่อนลองใหม่",color=MaterialTheme.colorScheme.error)
                if(notice)Text("บันทึกคำขอแล้ว",color=MaterialTheme.colorScheme.primary)
                val current=data
                if(current!=null){
                    if(current.items.isEmpty())Text("ยังไม่มีคำขอ")
                    current.items.forEach{item->
                        HorizontalDivider()
                        Text(if(item.kind=="cancel")"คำขอยกเลิก" else "คำขอคืนสินค้า",style=MaterialTheme.typography.titleSmall)
                        Text(supportReasons[item.reason].orEmpty())
                        Text(when(item.status){"requested"->"รอรับทราบ";"acknowledged"->"ร้านค้ารับทราบแล้ว";else->"ถอนคำขอแล้ว"},style=MaterialTheme.typography.bodySmall)
                        if(item.status!="withdrawn")OutlinedButton(enabled=!busy,onClick={scope.launch{load(PrimarySupportAction("withdraw",requestId=item.id))}}){Text("ถอนคำขอ")}
                    }
                    if(current.canCancel)OutlinedButton(enabled=!busy,onClick={kind="cancel";reason=null}){Text("ขอยกเลิกคำสั่งซื้อ")}
                    if(current.canReturn)OutlinedButton(enabled=!busy,onClick={kind="return";reason=null}){Text("ขอคืนสินค้า")}
                    val selected=kind
                    if(selected!=null){
                        Text("เลือกเหตุผล")
                        supportReasons.forEach{(code,label)->FilterChip(selected=reason==code,enabled=!busy,onClick={reason=code},label={Text(label)})}
                        Button(enabled=!busy&&reason!=null,onClick={val chosen=reason?:return@Button;scope.launch{load(PrimarySupportAction("request",selected,chosen))}}){Text("ส่งคำขอ")}
                        TextButton(enabled=!busy,onClick={kind=null;reason=null}){Text("ปิด")}
                    }
                }
                OutlinedButton(enabled=!busy,onClick={scope.launch{load()}}){Text("รีเฟรช")}
            }
        }
    }
}
