package com.velnox.app.core.customer

/**
 * The authenticated customer API. Every call takes the session's bearer token
 * explicitly, so the implementation holds no session state and a fake can stand
 * in for it in tests.
 */
interface CustomerApi {

    suspend fun profileMedia(token: String, path: String): CustomerResult<ByteArray> = CustomerResult.Failed(CustomerError.Server)

    // ---- profile & addresses
    /** `GET /api/customer/profile` */
    suspend fun profile(token: String): CustomerResult<CustomerProfile>

    /** `PUT /api/customer/profile` */
    suspend fun updateProfile(token: String, update: ProfileUpdate): CustomerResult<CustomerProfile>

    /**
     * Uploads and saves a profile image (avatar or cover) to Cloudflare R2 and persists it on the server.
     * Returns the public CDN URL on success.
     */
    suspend fun uploadProfileImage(
        token: String,
        kind: String,
        bytes: ByteArray,
        mimeType: String,
        filename: String = if (kind == "avatar") "avatar.webp" else "cover.webp",
    ): CustomerResult<String>

    /** `GET /api/customer/addresses` */
    suspend fun addresses(token: String): CustomerResult<List<CustomerAddress>>

    /**
     * `POST /api/customer/addresses` — creates the address, or overwrites
     * [addressId] when given. Returns the saved address id.
     */
    suspend fun saveAddress(
        token: String,
        addressId: String?,
        input: AddressInput,
    ): CustomerResult<String>

    /** `DELETE /api/customer/addresses/:id` */
    suspend fun deleteAddress(token: String, id: String): CustomerResult<Unit>

    // ---- cart
    /** `GET /api/customer/cart` */
    suspend fun cart(token: String): CustomerResult<RemoteCart>

    /** `POST /api/customer/cart/add` */
    suspend fun addToCart(
        token: String,
        productId: String,
        variantId: String?,
        quantity: Int,
    ): CustomerResult<RemoteCart>

    /** `PUT /api/customer/cart/item/:id` */
    suspend fun updateCartItem(token: String, itemId: String, quantity: Int): CustomerResult<RemoteCart>

    /** `DELETE /api/customer/cart/item/:id` */
    suspend fun removeCartItem(token: String, itemId: String): CustomerResult<RemoteCart>

    suspend fun primaryOrders(token:String,cursor:String?=null):CustomerResult<PrimaryOrderPage> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryOrder(token:String,id:String):CustomerResult<PrimaryOrderRead> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryOrderSupport(token:String,owner:String,order:String,action:PrimarySupportAction?=null):CustomerResult<PrimarySupportData> = CustomerResult.Failed(CustomerError.Server)

    suspend fun primaryWishlist(token:String,owner:String,cursor:String?):CustomerResult<PrimaryWishlistPage> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryWishlistSet(token:String,owner:String,productId:String,saved:Boolean):CustomerResult<Boolean> = CustomerResult.Failed(CustomerError.Server)

    // ---- wishlist
    /** `GET /api/customer/wishlist` */
    suspend fun wishlist(token: String): CustomerResult<List<WishlistEntry>>

    /** `POST /api/customer/wishlist/toggle` — returns true when the product is now wishlisted. */
    suspend fun toggleWishlist(token: String, productId: String): CustomerResult<Boolean>

    suspend fun deliveryPreview(token:String, request: DeliveryPreviewRequest): CustomerResult<DeliveryPreview> =
        CustomerResult.Failed(CustomerError.Server)

    suspend fun testPurchaseAvailable(token:String,owner:String):CustomerResult<Boolean> = CustomerResult.Failed(CustomerError.Server)
    suspend fun testPurchaseIssue(token:String,owner:String,request:DeliveryPreviewRequest,requestId:String,amount:Long):CustomerResult<PrimaryTestPurchase> = CustomerResult.Failed(CustomerError.Server)
    suspend fun testPurchaseStart(token:String,owner:String,batch:String,amount:Long):CustomerResult<PrimaryTestPurchase> = CustomerResult.Failed(CustomerError.Server)
    suspend fun testPurchaseReceipt(token:String,owner:String,batch:String,amount:Long):CustomerResult<PrimaryTestPurchase> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryCheckoutAvailable(token:String):CustomerResult<Boolean> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryCheckoutQuote(token:String,request:DeliveryPreviewRequest):CustomerResult<PrimaryCheckoutQuote> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryCheckoutStart(token:String,quoteId:String):CustomerResult<PrimaryCheckoutOrder> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryCheckoutOrder(token:String,batchId:String):CustomerResult<PrimaryCheckoutOrder> = CustomerResult.Failed(CustomerError.Server)

    // ---- checkout & orders
    /** `POST /api/customer/shipping/quote` — server-authoritative shipping & total quote. */
    suspend fun shippingQuote(
        token: String,
        addressId: String,
        cartItemIds: List<String>? = null,
    ): CustomerResult<ShippingQuote>

    /** `POST /api/customer/checkout` */
    suspend fun checkout(token: String, request: CheckoutRequest): CustomerResult<CheckoutOutcome>

    /** `GET /api/customer/orders` */
    suspend fun orders(token: String): CustomerResult<List<CustomerOrder>>

    /** `GET /api/customer/orders/:id` */
    suspend fun order(token: String, id: String): CustomerResult<CustomerOrder>

    /** `PATCH /api/customer/orders/:id/cancel` */
    suspend fun cancelOrder(token: String, id: String): CustomerResult<Unit>

    /** `POST /api/customer/reorder` — puts the order's items back in the cart. */
    suspend fun reorder(token: String, orderId: String): CustomerResult<RemoteCart>

    // ---- notifications
    /** `GET /api/customer/notifications` */
    suspend fun notifications(token: String): CustomerResult<List<CustomerNotification>>

    /** `PATCH /api/customer/notifications/:id/read` */
    suspend fun markNotificationRead(token: String, id: String): CustomerResult<Unit>

    /** `PUT /api/customer/notifications/read-all` */
    suspend fun markAllNotificationsRead(token: String): CustomerResult<Unit>
    suspend fun dismissNotification(token:String,id:String):CustomerResult<Unit> = CustomerResult.Failed(CustomerError.Server)
    suspend fun dismissAllNotifications(token:String):CustomerResult<Unit> = CustomerResult.Failed(CustomerError.Server)

    suspend fun primaryChatThreads(token:String,owner:String,cursor:String?=null):CustomerResult<PrimaryChatThreads> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryChatMessages(token:String,owner:String,thread:String,cursor:String?=null):CustomerResult<PrimaryChatMessages> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryChatStart(token:String,owner:String,shop:String):CustomerResult<PrimaryChatThread> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryChatSend(token:String,owner:String,thread:String,clientId:String,body:String):CustomerResult<PrimaryChatText> = CustomerResult.Failed(CustomerError.Server)

    suspend fun primaryPersonalization(token:String,owner:String,action:String?=null,product:String?=null):CustomerResult<PersonalizationData> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryReorder(token:String,owner:String,order:String,request:String):CustomerResult<ReorderReceipt> = CustomerResult.Failed(CustomerError.Server)
    suspend fun primaryCustomerSupport(token:String,owner:String,action:CustomerSupportAction?=null):CustomerResult<List<CustomerSupportTicket>> = CustomerResult.Failed(CustomerError.Server)

    // ---- conversations
    /** `GET /api/customer/conversations` */
    suspend fun conversations(token: String): CustomerResult<List<CustomerConversation>>

    /** `POST /api/customer/conversations` — opens (or reuses) a thread with a shop. */
    suspend fun startConversation(
        token: String,
        shopId: String,
        productId: String? = null,
    ): CustomerResult<CustomerConversation>

    /** `POST /api/customer/support/conversation` — opens (or reuses) the Velnox Support thread. */
    suspend fun startSupportConversation(token: String): CustomerResult<CustomerConversation>

    /** `GET /api/customer/conversations/:id/messages` */
    suspend fun messages(token: String, conversationId: String): CustomerResult<List<CustomerMessage>>

    /** `POST /api/customer/conversations/:id/messages` */
    suspend fun sendMessage(
        token: String,
        conversationId: String,
        text: String,
        clientId: String? = null,
        mediaUrl: String? = null,
        mediaType: String? = null,
        attachmentKey: String? = null,
    ): CustomerResult<CustomerMessage>

    /**
     * Uploads an image attachment for a chat conversation to Cloudflare R2 via `/api/upload/presign`.
     * Returns the server-minted object key and optional public URL.
     */
    suspend fun uploadChatAttachment(
        token: String,
        conversationId: String,
        bytes: ByteArray,
        mimeType: String = "image/webp",
        filename: String = "chat.webp",
    ): CustomerResult<UploadChatAttachmentResult>

    /** `POST /api/customer/conversations/:id/read` */
    suspend fun markConversationRead(
        token: String,
        conversationId: String,
    ): CustomerResult<Unit>
}
