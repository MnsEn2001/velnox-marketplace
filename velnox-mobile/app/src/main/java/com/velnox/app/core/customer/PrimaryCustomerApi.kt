package com.velnox.app.core.customer

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

/** Primary-account cart/address only. Never route bearer credentials to legacy or other commerce APIs. */
class PrimaryCustomerApi(client: OkHttpClient) : CustomerApi {
    private val client = client.newBuilder().cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
    private val uuid = Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
    private val tokenFormat = Regex("^[0-9a-f]{64}$")
    private fun unavailable() = CustomerResult.Failed(CustomerError.Server)
    private fun rejected() = CustomerResult.Failed(CustomerError.Rejected)

    private suspend fun <T> request(token: String, method: String, path: String, body: JSONObject? = null,
        parse: (JSONObject) -> T): CustomerResult<T> = withContext(Dispatchers.IO) {
        if (!token.matches(tokenFormat)) return@withContext CustomerResult.Failed(CustomerError.Unauthorized)
        try {
            val request = Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/provisional/commerce/$path")
                .header("Authorization", "Bearer $token").header("Accept", "application/json")
                .header("Cache-Control","no-store")
                .method(method, body?.toString()?.toRequestBody("application/json".toMediaType())).build()
            client.newCall(request).execute().use { res ->
                if (!res.isSuccessful) return@withContext CustomerResult.Failed(when (res.code) {
                    401 -> CustomerError.Unauthorized
                    404 -> CustomerError.NotFound
                    400,409,422,429 -> CustomerError.Rejected
                    else -> CustomerError.Server
                })
                val json = JSONObject(res.body?.string() ?: return@withContext unavailable())
                require(json.opt("success") == true)
                val data = json.getJSONObject("data")
                require(data.opt("testOnly") == false)
                CustomerResult.Ok(parse(data))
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
                o.stringOrNull("productImageUrl"),if(eligible) price else null,"THB",qty,if(eligible)stock else 0,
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
        else request(token,"POST","cart/add",JSONObject().put("productId",productId).put("variantId",variantId ?: JSONObject.NULL).put("quantity",quantity),::cart)
    override suspend fun updateCartItem(token:String,itemId:String,quantity:Int): CustomerResult<RemoteCart> =
        if(!uuid.matches(itemId)||quantity !in 1..99) rejected()
        else request(token,"PUT","cart/item/$itemId",JSONObject().put("quantity",quantity),::cart)
    override suspend fun removeCartItem(token:String,itemId:String): CustomerResult<RemoteCart> =
        if(!uuid.matches(itemId)) rejected() else request(token,"DELETE","cart/item/$itemId",parse=::cart)

    // Other private surfaces are deliberately unavailable until their primary APIs are ready.
    override suspend fun profile(token: String): CustomerResult<CustomerProfile> = unavailable()
    override suspend fun updateProfile(token: String, update: ProfileUpdate): CustomerResult<CustomerProfile> = unavailable()
    override suspend fun uploadProfileImage(
        token: String,
        kind: String,
        bytes: ByteArray,
        mimeType: String,
        filename: String,
    ): CustomerResult<String> = unavailable()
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
    override suspend fun notifications(token: String): CustomerResult<List<CustomerNotification>> = unavailable()
    override suspend fun markNotificationRead(token: String, id: String): CustomerResult<Unit> = unavailable()
    override suspend fun markAllNotificationsRead(token: String): CustomerResult<Unit> = unavailable()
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
