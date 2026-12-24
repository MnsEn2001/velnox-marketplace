package com.velnox.app.feature.messages

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.velnox.app.R
import com.velnox.app.core.customer.*
import com.velnox.app.ui.components.EmptyState
import com.velnox.app.ui.components.TopBar
import com.velnox.app.ui.icons.VelnoxIcons
import com.velnox.app.ui.theme.Squircle
import com.velnox.app.ui.theme.VelnoxBrand
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.UUID

private const val POLL=15_000L
private fun PrimaryChatThread.row()=CustomerConversation(id,shopId,shopName,null,lastMessageAt,0,participantName=counterpartyName)
private fun <T> merge(a:List<T>,b:List<T>,id:(T)->String)= (a+b).distinctBy(id)
@Composable private fun ChatRefresh(busy:Boolean,onClick:()->Unit){
    IconButton(onClick=onClick,enabled=!busy){Icon(VelnoxIcons.RotateCcw,contentDescription=stringResource(R.string.common_retry))}
}
@Composable private fun ChatError(onRetry:()->Unit){
    EmptyState(icon=VelnoxIcons.MessageCircle,title=stringResource(R.string.messages_load_failed),body=stringResource(R.string.customer_error_network),actionLabel=stringResource(R.string.common_retry),onAction=onRetry)
}

@Composable
fun PrimaryMessagesScreen(owner:String,onOpenThread:(String)->Unit,onBrowseProducts:()->Unit,onBack:()->Unit){
 key(owner){
    val repo=rememberCustomerRepository();val scope=rememberCoroutineScope();val lifecycle=LocalLifecycleOwner.current.lifecycle
    var rows by remember{mutableStateOf<List<PrimaryChatThread>>(emptyList())}
    var cursor by remember{mutableStateOf<String?>(null)};var search by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)};var loaded by remember{mutableStateOf(false)};var failed by remember{mutableStateOf(false)}
    var foreground by remember{mutableStateOf(false)};var manual by remember{mutableStateOf<Job?>(null)}
    suspend fun load(more:Boolean=false){
        if(busy||!foreground)return
        val anchor=if(more)cursor?:return else null;busy=true
        try{when(val r=repo.call{a,t->a.primaryChatThreads(t,owner,anchor)}){
            is CustomerResult.Ok->{if(anchor!=null&&r.value.nextCursor==anchor){rows=emptyList();cursor=null;loaded=false;failed=true}
                else{rows=if(more)merge(rows,r.value.items){it.id}.take(300) else r.value.items;cursor=r.value.nextCursor;loaded=true;failed=false}}
            else->{rows=emptyList();cursor=null;loaded=false;failed=true}
        }}finally{busy=false}
    }
    LaunchedEffect(lifecycle){lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
        foreground=true
        try{while(true){load();delay(POLL)}}finally{foreground=false;manual?.cancel();manual=null;rows=emptyList();cursor=null;loaded=false;busy=false}
    }}
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)){
        TopBar(title=stringResource(R.string.messages_title),onBack=onBack,actions={ChatRefresh(busy){manual=scope.launch{load()}}})
        MessagesSearchField(query=search,onQueryChange={search=it},onClear={search=""},modifier=Modifier.padding(horizontal=16.dp,vertical=8.dp))
        if(foreground&&failed)ChatError{manual=scope.launch{load()}}
        else if(foreground&&!loaded)Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){CircularProgressIndicator()}
        else if(foreground&&loaded&&rows.isEmpty())EmptyState(icon=VelnoxIcons.MessageCircle,title=stringResource(R.string.messages_empty_title),body=stringResource(R.string.messages_empty_body),actionLabel=stringResource(R.string.messages_empty_action),onAction=onBrowseProducts)
        else if(foreground)LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(rows.filter{it.shopName.contains(search,true)||it.counterpartyName.contains(search,true)},key={it.id}){r->ThreadRow(r.row(),stringResource(R.string.messages_support_title)){onOpenThread(r.id)}}
            if(cursor!=null&&rows.size<300)item{OutlinedButton(onClick={manual=scope.launch{load(true)}},enabled=!busy){Text(stringResource(R.string.primary_chat_older))}}
        }
    }
 }
}
@Composable
fun PrimaryChatStartScreen(owner:String,shop:String,onThread:(String)->Unit,onBack:()->Unit){
 key(owner,shop){
    val repo=rememberCustomerRepository();val lifecycle=LocalLifecycleOwner.current.lifecycle
    var retry by remember{mutableIntStateOf(0)};var failed by remember{mutableStateOf(false)}
    var completed by remember{mutableStateOf(false)}
    LaunchedEffect(lifecycle,retry){lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
        if(completed)return@repeatOnLifecycle
        failed=false;when(val r=repo.call{a,t->a.primaryChatStart(t,owner,shop)}){
            is CustomerResult.Ok->{completed=true;onThread(r.value.id)}
            else->failed=true
        }
    }}
    Column(Modifier.fillMaxSize()){TopBar(title=stringResource(R.string.messages_title),onBack=onBack)
        if(failed)ChatError{retry++}else Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){CircularProgressIndicator()}
    }
 }
}
@Composable
fun PrimaryConversationScreen(owner:String,threadId:String,onBack:()->Unit){
 key(owner,threadId){
    val repo=rememberCustomerRepository();val scope=rememberCoroutineScope();val lifecycle=LocalLifecycleOwner.current.lifecycle
    val locale=LocalConfiguration.current.locales[0]
    var thread by remember{mutableStateOf<PrimaryChatThread?>(null)}
    var rows by remember{mutableStateOf<List<PrimaryChatText>>(emptyList())};var cursor by remember{mutableStateOf<String?>(null)}
    var draft by remember{mutableStateOf("")};var retry by remember{mutableStateOf<Pair<String,String>?>(null)}
    var loaded by remember{mutableStateOf(false)};var failed by remember{mutableStateOf(false)};var busy by remember{mutableStateOf(false)};var sending by remember{mutableStateOf(false)}
    var sendFailed by remember{mutableStateOf(false)};var foreground by remember{mutableStateOf(false)};var older by remember{mutableStateOf(false)}
    var manual by remember{mutableStateOf<Job?>(null)};var sendJob by remember{mutableStateOf<Job?>(null)}
    fun clear(){thread=null;rows=emptyList();cursor=null;loaded=false;older=false}
    suspend fun load(more:Boolean=false){
        if(!foreground||busy||sending)return
        val anchor=if(more)cursor?:return else null;busy=true
        try{when(val r=repo.call{a,t->a.primaryChatMessages(t,owner,threadId,anchor)}){
            is CustomerResult.Ok->{if(anchor!=null&&r.value.nextCursor==anchor){clear();failed=true}
                else{thread=r.value.thread;rows=if(more)merge(rows,r.value.items){it.id}.take(500) else if(older)merge(r.value.items,rows){it.id}.take(500) else r.value.items
                    if(more){older=true;cursor=r.value.nextCursor}else if(!older)cursor=r.value.nextCursor
                    loaded=true;failed=false}}
            else->{clear();failed=true}
        }}finally{busy=false}
    }
    fun send(){
        val text=draft.trim();if(!foreground||!loaded||failed||sending||busy||text.isBlank()||text.length>4000)return
        val client=retry?.takeIf{it.first==text}?.second?:UUID.randomUUID().toString()
        retry=text to client;sending=true;sendFailed=false
        sendJob=scope.launch{
            try{when(val r=repo.call{a,t->a.primaryChatSend(t,owner,threadId,client,text)}){
                is CustomerResult.Ok->{rows=merge(listOf(r.value),rows){it.id}.take(500);retry=null;draft=""}
                is CustomerResult.Failed->{sendFailed=true;if(r.error==CustomerError.Unauthorized||r.error==CustomerError.NotFound){clear();failed=true}}
            }}finally{sending=false}
        }
    }
    LaunchedEffect(lifecycle){lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
        foreground=true
        try{while(true){load();delay(POLL)}}finally{
            foreground=false;manual?.cancel();manual=null;sendJob?.cancel();sendJob=null;clear();busy=false;sending=false;sendFailed=false
        }
    }}
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding()){
        TopBar(title=thread?.counterpartyName?:stringResource(R.string.messages_thread_title),onBack=onBack,actions={ChatRefresh(busy||sending){manual=scope.launch{load()}}})
        Box(Modifier.weight(1f).fillMaxWidth()){
            if(foreground&&failed)ChatError{manual=scope.launch{load()}}
            else if(foreground&&!loaded)CircularProgressIndicator(Modifier.align(Alignment.Center))
            else if(foreground&&loaded)LazyColumn(Modifier.fillMaxSize(),reverseLayout=true,contentPadding=PaddingValues(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                items(rows.sortedWith(compareByDescending<PrimaryChatText>{it.createdAt}.thenByDescending{it.id}),key={it.id}){m->
                    InstagramBubble(text=m.body,incoming=!m.own,isSolo=true,isFirstInGroup=false,isMiddleInGroup=false,isLastInGroup=false,timestamp=formatChatTimestamp(m.createdAt,locale),sellerInitials=initialsOf(thread?.counterpartyName.orEmpty()),primaryText=true)
                }
                if(rows.isEmpty())item{Text(stringResource(R.string.messages_empty_chat),color=MaterialTheme.colorScheme.onSurfaceVariant)}
                if(cursor!=null&&rows.size<500)item{OutlinedButton(onClick={manual=scope.launch{load(true)}},enabled=!busy&&!sending){Text(stringResource(R.string.primary_chat_older))}}
            }
        }
        if(foreground){
            if(sendFailed)TextButton(onClick={send()},enabled=!busy&&!sending&&loaded){Text(stringResource(R.string.messages_send_failed),color=MaterialTheme.colorScheme.error)}
            Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).navigationBarsPadding().padding(10.dp),verticalAlignment=Alignment.CenterVertically){
                BasicTextField(value=draft,onValueChange={if(it.length<=4000){draft=it;sendFailed=false}},enabled=loaded&&!failed&&!sending,
                    modifier=Modifier.weight(1f).background(MaterialTheme.colorScheme.surfaceVariant,Squircle).padding(12.dp),textStyle=MaterialTheme.typography.bodyMedium.copy(color=MaterialTheme.colorScheme.onSurface),cursorBrush=SolidColor(VelnoxBrand),
                    decorationBox={inner->Box{if(draft.isBlank())Text(stringResource(R.string.messages_input_placeholder),color=MaterialTheme.colorScheme.onSurfaceVariant);inner()}})
                IconButton(onClick={send()},enabled=loaded&&!failed&&!busy&&!sending&&draft.isNotBlank()){Icon(VelnoxIcons.Send,contentDescription=stringResource(R.string.messages_send),tint=VelnoxBrand)}
            }
        }
    }
 }
}
