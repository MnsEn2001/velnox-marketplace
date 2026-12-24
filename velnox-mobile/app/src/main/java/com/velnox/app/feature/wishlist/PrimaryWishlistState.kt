package com.velnox.app.feature.wishlist

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.velnox.app.core.customer.*

/** All state is bound to an exact authenticated owner and generation. A stale
 * screen or account never reads another owner's data, including while loading. */
object PrimaryWishlistState {
    private var owner by mutableStateOf<String?>(null)
    private var generation=0L
    private var rows by mutableStateOf<List<PrimaryWishlistItem>>(emptyList())
    private var phase by mutableStateOf(LoadStatus.Idle)
    private var pending by mutableStateOf(false)
    fun items(id:String?)=if(id!=null&&id==owner&&phase==LoadStatus.Ready)rows else emptyList()
    fun status(id:String?)=if(id!=null&&id==owner)phase else LoadStatus.Idle
    fun busy(id:String?)=id==owner&&pending
    fun bind(id:String?){if(owner!=id){generation++;owner=id;rows=emptyList();phase=LoadStatus.Idle;pending=false}}
    private fun failed()=CustomerResult.Failed(CustomerError.Rejected)
    private suspend fun fetch(repository:CustomerRepository,id:String,current:()->String?):CustomerResult<List<PrimaryWishlistItem>>{
        val result=mutableListOf<PrimaryWishlistItem>();val seen=mutableSetOf<String>();var cursor:String?=null
        repeat(10){
            if(owner!=id||current()!=id)return failed()
            when(val page=repository.call{api,token->api.primaryWishlist(token,id,cursor)}){
                is CustomerResult.Failed->return page
                is CustomerResult.Ok->{
                    if(owner!=id||current()!=id)return failed()
                    for(row in page.value.items){if(!seen.add(row.productId))return failed();result.add(row)}
                    cursor=page.value.nextCursor
                    if(cursor==null)return CustomerResult.Ok(result.toList())
                }
            }
        }
        return failed()
    }
    suspend fun load(repository:CustomerRepository,id:String,current:()->String?):CustomerResult<Unit>{
        if(id!=current()||owner!=id||pending)return failed()
        val gen=generation;pending=true;phase=LoadStatus.Loading;rows=emptyList()
        try{
            return when(val result=fetch(repository,id,current)){
                is CustomerResult.Ok->if(generation==gen&&owner==id&&current()==id){rows=result.value;phase=LoadStatus.Ready;CustomerResult.Ok(Unit)}else failed()
                is CustomerResult.Failed->{if(generation==gen)phase=LoadStatus.Failed;result}
            }
        }finally{if(generation==gen){pending=false;if(phase==LoadStatus.Loading)phase=LoadStatus.Idle}}
    }
    suspend fun set(repository:CustomerRepository,id:String,current:()->String?,product:String,saved:Boolean):CustomerResult<Boolean>{
        if(id!=current()||owner!=id||pending||phase!=LoadStatus.Ready)return failed()
        val gen=generation;pending=true;phase=LoadStatus.Loading;rows=emptyList()
        try{
            val result=repository.call{api,token->api.primaryWishlistSet(token,id,product,saved)}
            if(generation!=gen||current()!=id||owner!=id)return failed()
            // Even an ambiguous write must discard unconfirmed state before retry.
            if(result !is CustomerResult.Ok||result.value!=saved){rows=emptyList();phase=LoadStatus.Failed;return if(result is CustomerResult.Failed)result else failed()}
            return when(val refresh=fetch(repository,id,current)){
                is CustomerResult.Ok->if(generation==gen&&owner==id&&current()==id){rows=refresh.value;phase=LoadStatus.Ready;result}else failed()
                is CustomerResult.Failed->{if(generation==gen){rows=emptyList();phase=LoadStatus.Failed};refresh}
            }
        }finally{if(generation==gen){pending=false;/* Cancellation after unknown mutation is fail-closed. */if(phase==LoadStatus.Loading){rows=emptyList();phase=LoadStatus.Idle}}}
    }
}
