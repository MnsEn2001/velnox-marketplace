package com.velnox.app.feature.wishlist

import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalContext
import com.velnox.app.BuildConfig
import com.velnox.app.R
import com.velnox.app.VelnoxApplication
import com.velnox.app.core.customer.*
import com.velnox.app.core.session.LocalSession
import kotlinx.coroutines.launch

val LocalWishlistSignIn=staticCompositionLocalOf<(() -> Unit)?>{null}
data class WishlistHeartAction(val saved:Boolean,val enabled:Boolean,val click:()->Unit)

@Composable
fun primaryWishlistHeart(productId:String):WishlistHeartAction?{
    if(!BuildConfig.PRIMARY_MARKETPLACE_MODE)return null
    val session=LocalSession.current
    val owner=session.state.user?.takeIf{it.accountType=="marketplace"}?.id
    val current={session.state.user?.takeIf{it.accountType=="marketplace"}?.id}
    val context=LocalContext.current
    val repository=(context.applicationContext as? VelnoxApplication)?.customer
    val signIn=LocalWishlistSignIn.current
    val scope=rememberCoroutineScope()
    val phase=PrimaryWishlistState.status(owner)
    val saved=PrimaryWishlistState.items(owner).any{it.productId==productId}
    val enabled=!PrimaryWishlistState.busy(owner)&&phase!=LoadStatus.Loading
    return WishlistHeartAction(saved,enabled){
        if(owner==null||repository==null){
            if(!session.state.isAuthenticated&&signIn!=null)signIn()
            else Toast.makeText(context,R.string.auth_reason_account,Toast.LENGTH_SHORT).show()
        }else if(current()==owner){
            scope.launch{
                if(PrimaryWishlistState.status(owner)!=LoadStatus.Ready){
                    val r=PrimaryWishlistState.load(repository,owner,current)
                    if(r is CustomerResult.Failed&&current()==owner)Toast.makeText(context,r.userMessage(context),Toast.LENGTH_SHORT).show()
                }else{
                    val r=PrimaryWishlistState.set(repository,owner,current,productId,!saved)
                    if(r is CustomerResult.Failed&&current()==owner)Toast.makeText(context,r.userMessage(context),Toast.LENGTH_SHORT).show()
                }
            }
        }
    }
}
