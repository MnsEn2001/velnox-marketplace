package com.velnox.app.core.customer

import com.velnox.app.core.network.CanonicalProductImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

/** Primary-account cart/address only. Never route bearer credentials to legacy or other commerce APIs. */
class PrimaryCustomerApi(client: OkHttpClient, private val accountOwnerProvider: (() -> String?)? = null) : CustomerApi {
    private val ownerId: () -> String? = accountOwnerProvider ?: { null }
    private val client = client.newBuilder().cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
    private val chat = PrimaryChatRemote(this.client,ownerId)
    private val support=CustomerSupportRemote(this.client,ownerId)
    private val reorderRemote=PrimaryReorderRemote(this.client,ownerId)
    private val personalization=PrimaryPersonalizationRemote(this.client,ownerId)
    override suspend fun primaryPersonalization(token:String,owner:String,action:String?,product:String?)=personalization.update(token,owner,action,product)
    override suspend fun primaryReorder(token:String,owner:String,order:String,request:String)=reorderRemote.reorder(token,owner,order,request)
    override suspend fun primaryCustomerSupport(token:String,owner:String,action:CustomerSupportAction?)=support.tickets(token,owner,action)
    private val primaryWishlistRemote = PrimaryWishlistRemote(this.client,ownerId)
    override suspend fun primaryWishlist(token:String,owner:String,cursor:String?)=primaryWishlistRemote.page(token,owner,cursor)
    override suspend fun primaryWishlistSet(token:String,owner:String,productId:String,saved:Boolean)=primaryWishlistRemote.set(token,owner,productId,saved)
    override suspend fun primaryChatThreads(token:String,owner:String,cursor:String?)=chat.threads(token,owner,cursor)
    override suspend fun primaryChatMessages(token:String,owner:String,thread:String,cursor:String?)=chat.thread(token,owner,thread,cursor)
    override suspend fun primaryChatStart(token:String,owner:String,shop:String)=chat.start(token,owner,shop)
    override suspend fun primaryChatSend(token:String,owner:String,thread:String,clientId:String,body:String)=chat.send(token,owner,thread,clientId,body)
    private val uuid = Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
    private val tokenFormat = Regex("^[0-9a-f]{64}$")
    private fun unavailable() = CustomerResult.Failed(CustomerError.Server)
    private fun rejected() = CustomerResult.Failed(CustomerError.Rejected)

    private suspend fun <T> request(token: String, method: String, path: String, body: JSONObject? = null, expectedTestOwner:String? = null,
        parse: (JSONObject) -> T): CustomerResult<T> = withContext(Dispatchers.IO) {
        val scopedCommerce=path.startsWith("order-support/")||path=="cart"||path.startsWith("cart/")||path=="addresses"||path.startsWith("addresses/")||path.startsWith("shipping/")||path=="notifications"||path.startsWith("notifications/")
        val commerceOwner=if(scopedCommerce)ownerId()?.takeIf{uuid.matches(it)} else null
        if(scopedCommerce&&accountOwnerProvider!=null&&commerceOwner==null)return@withContext rejected()
        if(path.startsWith("test-purchase/")&&(expectedTestOwner==null||!uuid.matches(expectedTestOwner)||ownerId()!=expectedTestOwner))return@withContext rejected()
        if (!token.matches(tokenFormat)) return@withContext CustomerResult.Failed(CustomerError.Unauthorized)
        try {
            val request = Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/$path")
                .header("Authorization", "Bearer $token").header("Accept", "application/json")
                .header("Cache-Control","no-store")
                .apply{if(expectedTestOwner!=null)header("X-Velnox-Test-Purchase-Owner",expectedTestOwner);if(commerceOwner!=null){if(path.startsWith("order-support/"))header("X-Velnox-Support-Owner",commerceOwner) else header("X-Velnox-Commerce-Owner",commerceOwner)}}
                .method(method, body?.toString()?.toRequestBody("application/json".toMediaType())).build()
            client.newCall(request).execute().use { res ->
                if (!res.isSuccessful) {
                    val code = if(path=="shipping/quote"||path=="shipping/review"||path=="shipping/test-review") runCatching {
                        JSONObject(res.peekBody(4096).string()).optJSONObject("error")?.optString("code")
                    }.getOrNull()?.takeIf { it in setOf("NO_DELIVERY_OFFERS","OFFER_UNAVAILABLE","CART_CHANGED","STOCK_UNAVAILABLE","ADDRESS_NOT_FOUND","DESTINATION_UNSUPPORTED","MARKETPLACE_NOT_READY","NOT_FOUND","UNAVAILABLE") } else null
                    return@withContext CustomerResult.Failed(when (res.code) {
                    401 -> CustomerError.Unauthorized
                    404 -> CustomerError.NotFound
                    400,409,422,429 -> CustomerError.Rejected
                    else -> CustomerError.Server
                    },code)
                }
                val json = JSONObject(res.body?.string() ?: return@withContext unavailable())
                require(json.opt("success") == true)
                val data = json.getJSONObject("data")
                if((path.startsWith("shipping/")&&commerceOwner!=null||path=="notifications"||path.startsWith("notifications/"))&&(commerceOwner==null||data.opt("owner")!=commerceOwner))return@withContext rejected()
                if(!path.startsWith("checkout/")&&!path.startsWith("test-purchase/")) require(data.opt("testOnly") == (path=="shipping/test-review"))
                val parsed=parse(data)
                if(expectedTestOwner!=null&&ownerId()!=expectedTestOwner||commerceOwner!=null&&ownerId()!=commerceOwner)return@withContext rejected()
                CustomerResult.Ok(parsed)
            }
        } catch (_: IOException) { CustomerResult.Failed(CustomerError.Network) }
        catch (_: Exception) { unavailable() }
    }
    private fun JSONObject.stringOrNull(key: String): String? = if (isNull(key)) null else getString(key)
    private fun JSONObject.id(key: String): String = getString(key).also { require(uuid.matches(it)) }
    private fun JSONObject.numberOrNull(key: String): Double? = if (isNull(key)) null else getDouble(key).also { require(it.isFinite()) }
    private fun address(a: JSONObject): CustomerAddress {
        require(a.getString("country") == "TH")
        require(a.opt("isDefault") is Boolean)
        return CustomerAddress(a.id("id"), a.getString("label"), a.getString("recipientName"),
            a.getString("phone"), a.getString("line1"), a.stringOrNull("line2"), a.stringOrNull("subdistrict") ?: "",
            a.stringOrNull("district") ?: "", a.getString("province"), a.getString("postalCode"),
            a.numberOrNull("latitude"), a.numberOrNull("longitude"), a.getBoolean("isDefault"))
    }
    private fun cart(data: JSONObject): RemoteCart {
        val list = data.getJSONArray("items")
        require(list.length() <=100)
        return RemoteCart((0 until list.length()).map { i ->
            val o=list.getJSONObject(i)
            require(o.opt("eligible") is Boolean)
            val eligible=o.getBoolean("eligible")
            val stock=o.getInt("availableStock"); val qty=o.getInt("quantity")
            val price=o.getDouble("priceSnapshot")
            require(stock>=0 && qty in 1..99 && price.isFinite() && price>=0)
            RemoteCartItem(o.id("id"),o.id("productId"),o.stringOrNull("variantId")?.also{require(uuid.matches(it))},
                o.getString("productName"),o.stringOrNull("variantName"),o.stringOrNull("shopName"),
                CanonicalProductImage.approved(o.stringOrNull("productImageUrl")),if(eligible) price else null,"THB",qty,if(eligible)stock else 0,
                o.stringOrNull("shopId"))
        })
    }
    override suspend fun addresses(token: String) = request(token,"GET","addresses") {
        val list=it.getJSONArray("items"); require(list.length()<=100)
        (0 until list.length()).map{i->address(list.getJSONObject(i))}
    }
    override suspend fun saveAddress(token: String,addressId: String?,input: AddressInput): CustomerResult<String> {
        if(addressId!=null&&!uuid.matches(addressId))return rejected()
        val body=JSONObject().put("label",input.label?.takeIf {it.isNotBlank()} ?: "Other")
            .put("recipientName",input.recipientName).put("phone",input.phone).put("line1",input.addressLine)
            .put("line2",input.addressLine2 ?: JSONObject.NULL).put("subdistrict",input.subDistrict)
            .put("district",input.district).put("province",input.province).put("postalCode",input.postalCode)
            .put("country","TH").put("latitude",input.latitude ?: JSONObject.NULL)
            .put("longitude",input.longitude ?: JSONObject.NULL).put("isDefault",input.isDefault)
        addressId?.let {body.put("addressId",it)}
        return request(token,"POST","addresses/create",body){address(it.getJSONObject("item")).id}
    }
    override suspend fun deleteAddress(token: String,id: String): CustomerResult<Unit> =
        if(!uuid.matches(id)) rejected() else request(token,"DELETE","addresses/$id"){require(it.opt("deleted")==true)}
    override suspend fun cart(token: String)=request(token,"GET","cart",parse=::cart)
    override suspend fun addToCart(token: String,productId: String,variantId: String?,quantity:Int): CustomerResult<RemoteCart> =
        if(!uuid.matches(productId)||(variantId!=null&&!uuid.matches(variantId))||quantity !in 1..99) rejected()
        else request(token,"POST","cart/add",JSONObject().put("productId",productId).put("variantId",variantId ?: JSONObject.NULL).put("quantity",quantity)) { data ->
            val confirmed=cart(data)
            val lineId=data.id("id")
            val total=data.getInt("quantity")
            require(total in quantity..99)
            val matching=confirmed.items.filter { it.productId==productId&&it.variantId==variantId }
            require(matching.size==1&&matching.single().id==lineId&&matching.single().quantity==total&&matching.single().price!=null)
            confirmed
        }
    override suspend fun updateCartItem(token:String,itemId:String,quantity:Int): CustomerResult<RemoteCart> =
        if(!uuid.matches(itemId)||quantity !in 1..99) rejected()
        else request(token,"PUT","cart/item/$itemId",JSONObject().put("quantity",quantity),parse=::cart)
    override suspend fun removeCartItem(token:String,itemId:String): CustomerResult<RemoteCart> =
        if(!uuid.matches(itemId)) rejected() else request(token,"DELETE","cart/item/$itemId",parse=::cart)

    private val mediaPath = Regex("^/api/mobile-auth/provisional/commerce/media/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
    private fun profileObject(data: JSONObject, expected: String): CustomerProfile {
        require(data.id("id") == expected && ownerId() == expected && data.opt("emailVerified") is Boolean)
        val avatar = data.stringOrNull("avatarUrl")
        val cover = data.stringOrNull("coverUrl")
        require((avatar == null || mediaPath.matches(avatar)) && (cover == null || mediaPath.matches(cover)))
        require(data.getString("name").isNotBlank() && data.getString("email").isNotBlank())
        return CustomerProfile(data.getString("name"), data.getString("email"), data.stringOrNull("phone"), avatar, cover,
            data.getLong("memberSince"))
    }

    private fun validImage(bytes: ByteArray, mime: String): Boolean {
        if (bytes.size !in 12..5242880) return false
        fun at(i:Int)=bytes[i].toInt() and 255
        return when(mime){
            "image/png" -> listOf(137,80,78,71,13,10,26,10).indices.all { at(it)==listOf(137,80,78,71,13,10,26,10)[it] }
            "image/jpeg" -> at(0)==255 && at(1)==216 && at(2)==255
            "image/webp" -> bytes.copyOfRange(0,4).decodeToString()=="RIFF" && bytes.copyOfRange(8,12).decodeToString()=="WEBP"
            else -> false
        }
    }

    private suspend fun <T> privateProfileRequest(token: String, method: String, path: String,
        body: RequestBody? = null, parse: (JSONObject, String) -> T): CustomerResult<T> = withContext(Dispatchers.IO) {
        val owner = ownerId()?.takeIf { uuid.matches(it) } ?: return@withContext rejected()
        if (!token.matches(tokenFormat)) return@withContext CustomerResult.Failed(CustomerError.Unauthorized)
        try {
            val request = Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/$path")
                .header("Authorization","Bearer $token").header("Accept","application/json")
                .header("X-Velnox-Profile-Owner",owner).header("Cache-Control","no-store").method(method,body).build()
            client.newCall(request).execute().use { res ->
                if (!res.isSuccessful) return@withContext CustomerResult.Failed(when(res.code) {
                    401 -> CustomerError.Unauthorized
                    404 -> CustomerError.NotFound
                    400,409,413,415,422,429 -> CustomerError.Rejected
                    else -> CustomerError.Server
                })
                val json = JSONObject(res.body?.string() ?: return@withContext unavailable())
                require(json.opt("success")==true && ownerId()==owner)
                CustomerResult.Ok(parse(json.getJSONObject("data"),owner))
            }
        } catch (_: IOException) { CustomerResult.Failed(CustomerError.Network) }
        catch (_: Exception) { unavailable() }
    }
    override suspend fun profile(token:String) = privateProfileRequest(token,"GET","profile",parse=::profileObject)
    override suspend fun updateProfile(token:String,update:ProfileUpdate):CustomerResult<CustomerProfile> {
        val name=update.name.trim(); val phone=update.phone?.trim().orEmpty()
        if(name.length !in 2..80 || name.any{it.isISOControl()} ||
            (phone.isNotEmpty() && !Regex("^[0-9+() -]{6,20}$").matches(phone))) return rejected()
        val body=JSONObject().put("name",name).put("phone",phone).toString().toRequestBody("application/json".toMediaType())
        return privateProfileRequest(token,"PUT","profile",body,::profileObject)
    }
    override suspend fun uploadProfileImage(token:String,kind:String,bytes:ByteArray,mimeType:String,filename:String):CustomerResult<String> {
        if(kind !in setOf("avatar","cover") || !validImage(bytes,mimeType))return rejected()
        return privateProfileRequest(token,"POST","upload/$kind",bytes.toRequestBody(mimeType.toMediaType())) { data, owner ->
            val p=profileObject(data,owner)
            requireNotNull(if(kind=="avatar")p.avatarUrl else p.coverUrl)
        }
    }
    override suspend fun profileMedia(token:String,path:String):CustomerResult<ByteArray> = withContext(Dispatchers.IO) {
        val owner=ownerId()?.takeIf{uuid.matches(it)} ?: return@withContext rejected()
        if(!mediaPath.matches(path) || !token.matches(tokenFormat))return@withContext rejected()
        try{
            val req=Request.Builder().url("https://velshop.pages.dev$path").header("Authorization","Bearer $token")
                .header("X-Velnox-Profile-Owner",owner).header("Cache-Control","no-store").header("Accept","image/png,image/jpeg,image/webp").build()
            client.newCall(req).execute().use { res ->
                if(!res.isSuccessful)return@withContext CustomerResult.Failed(when(res.code){401->CustomerError.Unauthorized;404->CustomerError.NotFound;else->CustomerError.Server})
                val body=res.body ?: return@withContext unavailable()
                if(body.contentLength()>5242880)return@withContext rejected()
                val source=body.source()
                source.request(5242881)
                if(source.buffer.size>5242880)return@withContext rejected()
                val bytes=source.readByteArray()
                val mime=body.contentType()?.let{"${it.type}/${it.subtype}"}.orEmpty()
                require(validImage(bytes,mime) && ownerId()==owner)
                CustomerResult.Ok(bytes)
            }
        }catch(_:IOException){CustomerResult.Failed(CustomerError.Network)}
        catch(_:Exception){unavailable()}
    }

    override suspend fun testPurchaseAvailable(token:String,owner:String)=request(token,"GET","test-purchase/status",expectedTestOwner=owner,parse=PrimaryTestPurchaseCodec::available)
    override suspend fun testPurchaseIssue(token:String,owner:String,request:DeliveryPreviewRequest,requestId:String,amount:Long):CustomerResult<PrimaryTestPurchase>{
        val body=runCatching{PrimaryTestPurchaseCodec.issueBody(request,requestId,amount)}.getOrElse{return rejected()}
        return this.request(token,"POST","test-purchase/issue",body,owner){PrimaryTestPurchaseCodec.batch(it,null,amount)}
    }
    override suspend fun testPurchaseStart(token:String,owner:String,batch:String,amount:Long):CustomerResult<PrimaryTestPurchase>{
        if(amount !in 100..99999900||amount%100!=0L)return rejected()
        val id=runCatching{PrimaryCheckoutCodec.id(batch)}.getOrElse{return rejected()}
        return request(token,"POST","test-purchase/start",JSONObject().put("batchId",id).put("confirmSimulation",true),owner){PrimaryTestPurchaseCodec.batch(it,id,amount,true)}
    }
    override suspend fun testPurchaseReceipt(token:String,owner:String,batch:String,amount:Long):CustomerResult<PrimaryTestPurchase>{
        if(amount !in 100..99999900||amount%100!=0L)return rejected()
        val id=runCatching{PrimaryCheckoutCodec.id(batch)}.getOrElse{return rejected()}
        return request(token,"POST","test-purchase/receipt",JSONObject().put("batchId",id),owner){PrimaryTestPurchaseCodec.batch(it,id,amount)}
    }
    override suspend fun primaryCheckoutAvailable(token:String)=request(token,"GET","checkout/status",parse=PrimaryCheckoutCodec::available)
    override suspend fun primaryCheckoutQuote(token:String,request:DeliveryPreviewRequest):CustomerResult<PrimaryCheckoutQuote>{
        if(request.testOnly)return rejected()
        val body=runCatching{DeliveryPreviewCodec.encode(request).put("acceptPaymentTestOnly",true)}.getOrElse{return rejected()}
        return this.request(token,"POST","checkout/quote",body){PrimaryCheckoutCodec.quote(it,request)}
    }
    override suspend fun primaryCheckoutStart(token:String,quoteId:String):CustomerResult<PrimaryCheckoutOrder>{
        val id=runCatching{PrimaryCheckoutCodec.id(quoteId)}.getOrElse{return rejected()}
        return request(token,"POST","checkout/start",JSONObject().put("quoteId",id).put("acceptPaymentTestOnly",true),parse=PrimaryCheckoutCodec::order)
    }
    override suspend fun primaryCheckoutOrder(token:String,batchId:String):CustomerResult<PrimaryCheckoutOrder>{
        val id=runCatching{PrimaryCheckoutCodec.id(batchId)}.getOrElse{return rejected()}
        return request(token,"POST","checkout/order",JSONObject().put("batchId",id),parse=PrimaryCheckoutCodec::order)
    }
    override suspend fun deliveryPreview(token:String, request:DeliveryPreviewRequest):CustomerResult<DeliveryPreview> {
        val body = runCatching { DeliveryPreviewCodec.encode(request) }.getOrElse { return rejected() }
        if(request.testOnly)return this.request(token,"POST","shipping/test-review",body){data->DeliveryPreviewCodec.decode(data,request)}
        val review=this.request(token,"POST","shipping/review",body){data->DeliveryPreviewCodec.decode(data,request)}
        return if(review is CustomerResult.Failed&&review.message in setOf("MARKETPLACE_NOT_READY","NOT_FOUND","UNAVAILABLE"))
            this.request(token,"POST","shipping/quote",body){data->DeliveryPreviewCodec.decode(data,request)}
        else review
    }

    private suspend fun <T> readOrders(token:String,suffix:String,parse:(JSONObject)->T):CustomerResult<T> = withContext(Dispatchers.IO){
        val owner=ownerId()?.takeIf{uuid.matches(it)}?:return@withContext rejected()
        if(!token.matches(tokenFormat))return@withContext CustomerResult.Failed(CustomerError.Unauthorized)
        try{
            val req=Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/orders"+suffix)
                .header("Authorization","Bearer "+token).header("Accept","application/json").header("Cache-Control","no-store").get().build()
            client.newCall(req).execute().use { res->
                if(!res.isSuccessful)return@withContext CustomerResult.Failed(when(res.code){401->CustomerError.Unauthorized;404->CustomerError.NotFound;400->CustomerError.Rejected;else->CustomerError.Server})
                val body=res.body?:return@withContext unavailable()
                if(body.contentLength()>4_194_304)return@withContext rejected()
                val source=body.source();source.request(4_194_305)
                if(source.buffer.size>4_194_304)return@withContext rejected()
                val json=JSONObject(source.readUtf8());require(json.opt("success")==true)
                val data=parse(json.getJSONObject("data"))
                require(ownerId()==owner)
                CustomerResult.Ok(data)
            }
        }catch(_:IOException){CustomerResult.Failed(CustomerError.Network)}
        catch(_:Exception){unavailable()}
    }
    override suspend fun primaryOrderSupport(token:String,owner:String,order:String,action:PrimarySupportAction?):CustomerResult<PrimarySupportData>{
        if(!PrimarySupportCodec.validId(owner)||!PrimarySupportCodec.validId(order)||ownerId()!=owner)return rejected()
        val body=try{action?.let(PrimarySupportCodec::body)}catch(_:Exception){return rejected()}
        return request(token,if(body==null)"GET" else "POST","order-support/$order",body){PrimarySupportCodec.decode(it,owner,order)}
    }
    override suspend fun primaryOrders(token:String,cursor:String?):CustomerResult<PrimaryOrderPage>{
        if(cursor!=null&&!uuid.matches(cursor))return rejected()
        return readOrders(token,cursor?.let{"?cursor="+it}?: "",PrimaryOrderReadCodec::page)
    }
    override suspend fun primaryOrder(token:String,id:String):CustomerResult<PrimaryOrderRead>{
        if(!uuid.matches(id))return rejected()
        return readOrders(token,"/"+id){PrimaryOrderReadCodec.detail(it,id)}
    }

    // Other private surfaces are deliberately unavailable until their primary APIs are ready.
    override suspend fun wishlist(token: String): CustomerResult<List<WishlistEntry>> = unavailable()
    override suspend fun toggleWishlist(token: String, productId: String): CustomerResult<Boolean> = unavailable()
    override suspend fun shippingQuote(
        token: String,
        addressId: String,
        cartItemIds: List<String>?,
    ): CustomerResult<ShippingQuote> = unavailable()
    override suspend fun checkout(token: String, request: CheckoutRequest): CustomerResult<CheckoutOutcome> = unavailable()
    override suspend fun orders(token: String): CustomerResult<List<CustomerOrder>> = unavailable()
    override suspend fun order(token: String, id: String): CustomerResult<CustomerOrder> = unavailable()
    override suspend fun cancelOrder(token: String, id: String): CustomerResult<Unit> = unavailable()
    override suspend fun reorder(token: String, orderId: String): CustomerResult<RemoteCart> = unavailable()
    override suspend fun notifications(token: String): CustomerResult<List<CustomerNotification>> =
        request(token,"GET","notifications") { data ->
            val rows=data.getJSONArray("items");require(rows.length()<=100)
            val result=(0 until rows.length()).map { i ->
                val row=rows.getJSONObject(i);val type=row.getString("type");require(type in setOf("chat","order"))
                val link=row.getString("link");require(link=="messages"&&type=="chat"||type=="order"&&link.startsWith("order:")&&uuid.matches(link.removePrefix("order:")))
                require(row.opt("isRead") is Boolean)
                CustomerNotification(row.id("id"),type,row.getString("title").take(120),row.getString("message").take(250),row.getLong("createdAt").also{require(it>0)},row.getBoolean("isRead"),link)
            }
            require(result.map{it.id}.distinct().size==result.size);result
        }
    private suspend fun notificationAction(token:String,action:String,id:String?=null):CustomerResult<Unit>{
        if(id!=null&&!uuid.matches(id))return rejected()
        return request(token,"POST","notifications/"+action,JSONObject().apply{if(id!=null)put("id",id)}){require(it.opt("updated")==true)}
    }
    override suspend fun markNotificationRead(token: String, id: String)=notificationAction(token,"read",id)
    override suspend fun markAllNotificationsRead(token: String)=notificationAction(token,"read-all")
    override suspend fun dismissNotification(token:String,id:String)=notificationAction(token,"dismiss",id)
    override suspend fun dismissAllNotifications(token:String)=notificationAction(token,"dismiss-all")
    override suspend fun conversations(token: String): CustomerResult<List<CustomerConversation>> = unavailable()
    override suspend fun startConversation(
        token: String,
        shopId: String,
        productId: String?,
    ): CustomerResult<CustomerConversation> = unavailable()
    override suspend fun startSupportConversation(token: String): CustomerResult<CustomerConversation> = unavailable()
    override suspend fun messages(token: String, conversationId: String): CustomerResult<List<CustomerMessage>> = unavailable()
    override suspend fun sendMessage(
        token: String,
        conversationId: String,
        text: String,
        clientId: String?,
        mediaUrl: String?,
        mediaType: String?,
        attachmentKey: String?,
    ): CustomerResult<CustomerMessage> = unavailable()
    override suspend fun uploadChatAttachment(
        token: String,
        conversationId: String,
        bytes: ByteArray,
        mimeType: String,
        filename: String,
    ): CustomerResult<UploadChatAttachmentResult> = unavailable()
    override suspend fun markConversationRead(
        token: String,
        conversationId: String,
    ): CustomerResult<Unit> = unavailable()
}
