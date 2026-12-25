package com.velnox.app.feature.personalization

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.velnox.app.R
import com.velnox.app.core.customer.*
import com.velnox.app.core.session.LocalSession
import com.velnox.app.ui.components.SectionCard
import com.velnox.app.ui.theme.TextXs
import com.velnox.app.ui.theme.Text2xs
import kotlinx.coroutines.launch

/** Only a foreground loaded product in an explicitly opted-in account. */
@Composable
fun TrackPersonalizedProductView(productId:String?){
    val owner=LocalSession.current.state.user?.takeIf{it.accountType=="marketplace"}?.id
    val repository=rememberCustomerRepository();val lifecycle=LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(owner,productId,lifecycle){
        if(owner!=null&&productId!=null){
            var sent=false
            lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
                if(!sent){
                    val current=repository.call{a,t->a.primaryPersonalization(t,owner)}
                    if(current is CustomerResult.Ok&&current.value.enabled){
                        val r=repository.call{a,t->a.primaryPersonalization(t,owner,"view",productId)}
                        if(r is CustomerResult.Ok&&r.value.enabled)sent=true
                    }
                }
            }
        }
    }
}
@Composable
fun PersonalizationSettingsPage(){
    val owner=LocalSession.current.state.user?.takeIf{it.accountType=="marketplace"}?.id
    if(owner==null){Text(stringResource(R.string.personalization_sign_in),style=TextXs)}else key(owner){
        val repository=rememberCustomerRepository();val scope=rememberCoroutineScope();val lifecycle=LocalLifecycleOwner.current.lifecycle
        var data by remember{mutableStateOf<PersonalizationData?>(null)}
        var busy by remember{mutableStateOf(false)}
        var failed by remember{mutableStateOf(false)}
        suspend fun call(action:String?=null){
            if(busy)return;busy=true;failed=false
            try{when(val r=repository.call{a,t->a.primaryPersonalization(t,owner,action)}){
                is CustomerResult.Ok->data=r.value
                else->{data=null;failed=true}
            }}finally{busy=false}
        }
        LaunchedEffect(owner,lifecycle){lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){call()}}
        Text(stringResource(R.string.personalization_explanation),style=TextXs)
        Spacer(Modifier.height(12.dp))
        SectionCard(title=stringResource(R.string.personalization_title)){
            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                val current=data
                if(failed)Text(stringResource(R.string.personalization_unavailable),color=MaterialTheme.colorScheme.error,style=TextXs)
                else if(current==null)Text(stringResource(R.string.customer_loading),style=TextXs)
                else{
                    Text(stringResource(if(current.enabled)R.string.personalization_enabled else R.string.personalization_disabled),style=TextXs)
                    Button(enabled=!busy,onClick={scope.launch{call(if(current.enabled)"disable" else "enable")}}){
                        Text(stringResource(if(current.enabled)R.string.personalization_disable else R.string.personalization_enable))
                    }
                    if(current.enabled)OutlinedButton(enabled=!busy,onClick={scope.launch{call("clear")}}){Text(stringResource(R.string.personalization_clear))}
                }
                OutlinedButton(enabled=!busy,onClick={scope.launch{call()}}){Text(stringResource(R.string.support_refresh))}
                if(current?.enabled==true){
                    Text(stringResource(R.string.personalization_recent),style=MaterialTheme.typography.titleSmall)
                    if(current.recent.isEmpty())Text(stringResource(R.string.personalization_empty),style=TextXs)
                    current.recent.forEach{p->
                        Text(p.name,style=TextXs)
                        Text(p.shopName,style=Text2xs,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}
@Composable
fun PersonalizedProducts(onOpenProduct:(String)->Unit){
    val owner=LocalSession.current.state.user?.takeIf{it.accountType=="marketplace"}?.id
    if(owner!=null)key(owner){
        val repository=rememberCustomerRepository();val lifecycle=LocalLifecycleOwner.current.lifecycle
        var data by remember{mutableStateOf<PersonalizationData?>(null)}
        LaunchedEffect(owner,lifecycle){lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
            try{when(val r=repository.call{a,t->a.primaryPersonalization(t,owner)}){
                is CustomerResult.Ok->data=r.value
                else->data=null
            }
            kotlinx.coroutines.awaitCancellation()
            }finally{data=null}
        }}
        val current=data
        if(current!=null&&current.enabled&&current.recommendations.isNotEmpty()){
        Column(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(stringResource(R.string.personalization_recommendations),style=MaterialTheme.typography.titleMedium)
            current.recommendations.take(6).forEach{p->
                OutlinedCard(onClick={onOpenProduct(p.productId)},modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(12.dp)){
                        Text(p.name,style=MaterialTheme.typography.bodyMedium)
                        Text(p.shopName,style=Text2xs,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        }
    }
}
