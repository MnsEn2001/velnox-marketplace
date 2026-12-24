package com.velnox.app.core.customer

import kotlinx.coroutines.runBlocking
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
class PrimaryCustomerApiTest {
    private val product="11111111-1111-4111-8111-111111111111"
    private val line="22222222-2222-4222-8222-222222222222"
    private val addr="33333333-3333-4333-8333-333333333333"
    private val token="a".repeat(64)
    @Test fun originalCartAndAddressContractUsesOnlyPrimaryBearer()=runBlocking {
        val seen=mutableListOf<String>()
        var currentOwner:String?=product
        val a="""{"id":"$addr","label":"Home","recipientName":"Buyer","phone":"0123456789","line1":"Test","line2":null,"subdistrict":null,"district":null,"province":"Bangkok","postalCode":"10110","country":"TH","latitude":null,"longitude":null,"isDefault":true}"""
        val c="""{"id":"$line","productId":"$product","variantId":null,"quantity":2,"variantName":null,"productName":"Product","priceSnapshot":123.45,"availableStock":8,"shopId":"$product","shopName":"Shop","productImageUrl":null,"eligible":true}"""
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor { chain->
            val r=chain.request(); val path=r.url.encodedPath.removePrefix("/api/mobile-auth/provisional/commerce/")
            assertEquals("velshop.pages.dev",r.url.host); assertEquals("Bearer $token",r.header("Authorization"))
            assertEquals(product,r.header("X-Velnox-Commerce-Owner"));assertNull(r.header("Origin"));assertNull(r.header("Cookie"));seen+="$path:${r.method}"
            val data=when(path){
                "addresses" -> """{"items":[$a],"testOnly":false}"""
                "addresses/create" -> {
                    val b=JSONObject(Buffer().also{r.body!!.writeTo(it)}.readUtf8())
                    assertEquals("TH",b.getString("country"));assertEquals("Test",b.getString("line1"))
                    assertEquals("Home",b.getString("label"))
                    """{"item":$a,"testOnly":false}"""
                }
                "addresses/$addr" -> """{"deleted":true,"testOnly":false}"""
                "cart/add" -> """{"items":[$c],"id":"$line","quantity":2,"testOnly":false}"""
                "cart","cart/item/$line" -> """{"items":[$c],"testOnly":false}"""
                else -> error("unexpected $path")
            }
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
        }.build()){currentOwner}
        val input=AddressInput("Home","Buyer","0123456789","Test",null,"","","Bangkok","10110",null,null,true)
        assertEquals(addr,(api.addresses(token) as CustomerResult.Ok).value.single().id)
        assertEquals(addr,(api.saveAddress(token,null,input) as CustomerResult.Ok).value)
        assertTrue(api.saveAddress(token,addr,input) is CustomerResult.Ok)
        assertTrue(api.deleteAddress(token,addr) is CustomerResult.Ok)
        assertEquals(123.45,(api.cart(token) as CustomerResult.Ok).value.items.single().price)
        assertTrue(api.addToCart(token,product,null,2) is CustomerResult.Ok)
        assertTrue(api.updateCartItem(token,line,3) is CustomerResult.Ok)
        assertTrue(api.removeCartItem(token,line) is CustomerResult.Ok)
        currentOwner=null
        assertTrue(api.profile(token) is CustomerResult.Failed)
        assertTrue(api.addToCart(token,"invalid",null,1) is CustomerResult.Failed)
        assertTrue(api.cart("wrong-token") is CustomerResult.Failed)
        assertEquals(8,seen.size)
    }
    @Test fun onlyConfirmedExactCartAddIsSuccessful()=runBlocking {
        val c="""{"id":"$line","productId":"$product","variantId":"$addr","quantity":2,"variantName":"Blue","productName":"Product","priceSnapshot":123.45,"availableStock":8,"shopId":"$product","shopName":"Shop","productImageUrl":null,"eligible":true}"""
        val valid="""{"items":[$c],"id":"$line","quantity":2,"testOnly":false}"""
        for((data,ok) in listOf(valid to true,
            valid.replace(""" "id":"$line","quantity":2 """.trim(),""" "id":"$addr","quantity":2 """.trim()) to false,
            valid.replace(""" "eligible":true """.trim(),""" "eligible":false """.trim()) to false,
            valid.replace(""" "variantId":"$addr" """.trim(),""" "variantId":null """.trim()) to false,
            """{"items":[],"testOnly":false}""" to false)) {
            val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("ok")
                    .body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
            }.build()){product}
            assertEquals(ok,api.addToCart(token,product,addr,2) is CustomerResult.Ok)
        }
    }
    @Test fun canonicalCartImageOnly()=runBlocking {
        val good="https://velshop.pages.dev/api/product-media/$product"
        val bad="https://example.invalid/private.png"
        for (image in listOf(good,bad)) {
            val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor { chain ->
                val row="""{"id":"$line","productId":"$product","variantId":null,"quantity":1,"variantName":null,"productName":"Product","priceSnapshot":100,"availableStock":8,"shopId":"$product","shopName":"Shop","productImageUrl":"$image","eligible":true}"""
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("ok")
                    .body("""{"success":true,"data":{"items":[$row],"testOnly":false}}""".toResponseBody("application/json".toMediaType())).build()
            }.build())
            val cart=(api.cart(token) as CustomerResult.Ok).value
            assertEquals(if(image==good)good else null,cart.items.single().imageUrl)
        }
    }
    @Test fun rejectsSandboxAndUnavailableResponses()=runBlocking {
        for ((status,data) in listOf(200 to """{"items":[],"testOnly":true}""",503 to "{}")) {
            val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("result")
                    .body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
            }.build())
            assertTrue(api.cart(token) is CustomerResult.Failed)
        }
    }

    @Test fun profileMediaUsesOwnerOnlyBearerAndExactPaths()=runBlocking {
        val path="/api/mobile-auth/provisional/commerce/media/$addr"
        val png=byteArrayOf(137.toByte(),80,78,71,13,10,26,10,0,0,0,0)
        var calls=0
        var owner: String? = product
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor { chain->
            val r=chain.request();calls++
            assertEquals("velshop.pages.dev",r.url.host)
            assertNull(r.url.query);assertNull(r.header("Cookie"));assertNull(r.header("Origin"))
            assertEquals("Bearer $token",r.header("Authorization"))
            assertEquals(owner,r.header("X-Velnox-Profile-Owner"))
            val media=r.url.encodedPath==path
            if(r.url.encodedPath.endsWith("/upload/avatar")){
                assertEquals("POST",r.method);assertEquals("image/png",r.body!!.contentType().toString())
                assertArrayEquals(png,Buffer().also{r.body!!.writeTo(it)}.readByteArray())
            }
            if(r.method=="PUT"){
                val body=JSONObject(Buffer().also{r.body!!.writeTo(it)}.readUtf8())
                assertEquals("Buyer Updated",body.getString("name"));assertEquals("",body.getString("phone"))
            }
            val data="""{"id":"$product","name":"Buyer Updated","email":"buyer@example.invalid","phone":null,"emailVerified":false,"memberSince":1234,"avatarUrl":"$path","coverUrl":null}"""
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(if(media)png.toResponseBody("image/png".toMediaType()) else """{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
        }.build()){owner}
        assertEquals(path,(api.profile(token) as CustomerResult.Ok).value.avatarUrl)
        assertEquals("Buyer Updated",(api.updateProfile(token,ProfileUpdate("Buyer Updated","")) as CustomerResult.Ok).value.name)
        assertEquals(path,(api.uploadProfileImage(token,"avatar",png,"image/png","photo.png") as CustomerResult.Ok).value)
        assertArrayEquals(png,(api.profileMedia(token,path) as CustomerResult.Ok).value)
        assertTrue(api.profileMedia(token,"https://evil.invalid$path") is CustomerResult.Failed)
        assertTrue(api.profileMedia(token,path+"?v=1") is CustomerResult.Failed)
        assertTrue(api.uploadProfileImage(token,"cover",png,"image/svg+xml","x") is CustomerResult.Failed)
        assertTrue(api.uploadProfileImage(token,"cover",ByteArray(5242881),"image/png","x") is CustomerResult.Failed)
        assertEquals(4,calls)
        owner=line
        assertTrue(api.profile(token) is CustomerResult.Failed)
    }
    @Test fun configuredAccountProviderWithoutOwnerDoesNotSendCommerceRequest()=runBlocking {
        var calls=0
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor { chain->
            calls++
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body("""{"success":true,"data":{"items":[],"testOnly":false}}""".toResponseBody("application/json".toMediaType())).build()
        }.build()){null}
        assertTrue(api.cart(token) is CustomerResult.Failed)
        assertTrue(api.addresses(token) is CustomerResult.Failed)
        assertEquals(0,calls)
    }
    @Test fun orderSupportUsesSelectedOwnerAndRequestOnlyResponse()=runBlocking {
        var active:String?=product
        var actualOwner=product
        var calls=0
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val r=chain.request();calls++;assertEquals("Bearer $token",r.header("Authorization"))
            assertEquals(product,r.header("X-Velnox-Support-Owner"))
            assertEquals("/api/mobile-auth/provisional/commerce/order-support/$line",r.url.encodedPath)
            if(r.method=="POST"){val b=JSONObject(Buffer().also{r.body!!.writeTo(it)}.readUtf8());assertEquals("request",b.getString("action"));assertEquals("cancel",b.getString("kind"))}
            val data="""{"owner":"$actualOwner","orderId":"$line","requestOnly":true,"testOnly":false,"paymentEnvironment":"stripe_sandbox","canCancel":false,"canReturn":false,"items":[{"id":"$addr","kind":"cancel","reason":"ordered_by_mistake","status":"requested","createdAt":"2026-12-24T00:00:00Z","updatedAt":"2026-12-24T00:00:00Z"}]}"""
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("ok").body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
        }.build()){active}
        assertTrue(api.primaryOrderSupport(token,product,line,PrimarySupportAction("request","cancel","ordered_by_mistake")) is CustomerResult.Ok)
        actualOwner=addr;assertTrue(api.primaryOrderSupport(token,product,line) is CustomerResult.Failed)
        active=null;assertTrue(api.primaryOrderSupport(token,product,line) is CustomerResult.Failed)
        assertEquals(2,calls)
    }
    @Test fun notificationsRequireExactOwnerAndRealBridgeReply()=runBlocking {
        var currentOwner:String?=product
        var responseOwner=product
        val paths=mutableListOf<String>()
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor{chain->
            val req=chain.request();assertEquals(product,req.header("X-Velnox-Commerce-Owner"));assertEquals("Bearer $token",req.header("Authorization"))
            val path=req.url.encodedPath.removePrefix("/api/mobile-auth/provisional/commerce/");paths+=path
            val data=if(path=="notifications") """{"testOnly":false,"owner":"$responseOwner","items":[{"id":"$line","type":"chat","title":"New","message":"Activity","createdAt":1760000000000,"isRead":false,"link":"messages"}]}"""
            else """{"testOnly":false,"owner":"$responseOwner","updated":true}"""
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("ok").body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
        }.build(),accountOwnerProvider={currentOwner})
        assertEquals("messages",(api.notifications(token) as CustomerResult.Ok).value.single().link)
        assertTrue(api.markNotificationRead(token,line) is CustomerResult.Ok)
        assertTrue(api.dismissNotification(token,line) is CustomerResult.Ok)
        assertTrue(api.markAllNotificationsRead(token) is CustomerResult.Ok)
        assertTrue(api.dismissAllNotifications(token) is CustomerResult.Ok)
        responseOwner=addr
        assertTrue(api.notifications(token) is CustomerResult.Failed)
        currentOwner=null;assertTrue(api.notifications(token) is CustomerResult.Failed)
        assertEquals(listOf("notifications","notifications/read","notifications/dismiss","notifications/read-all","notifications/dismiss-all","notifications"),paths)
    }
}
