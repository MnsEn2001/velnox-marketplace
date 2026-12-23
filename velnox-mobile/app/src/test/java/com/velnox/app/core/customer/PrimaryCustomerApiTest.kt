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
        val a="""{"id":"$addr","label":"Home","recipientName":"Buyer","phone":"0123456789","line1":"Test","line2":null,"subdistrict":null,"district":null,"province":"Bangkok","postalCode":"10110","country":"TH","latitude":null,"longitude":null,"isDefault":true}"""
        val c="""{"id":"$line","productId":"$product","variantId":null,"quantity":2,"variantName":null,"productName":"Product","priceSnapshot":123.45,"availableStock":8,"shopId":"$product","shopName":"Shop","productImageUrl":null,"eligible":true}"""
        val api=PrimaryCustomerApi(OkHttpClient.Builder().addInterceptor { chain->
            val r=chain.request(); val path=r.url.encodedPath.removePrefix("/api/mobile-auth/provisional/commerce/")
            assertEquals("velshop.pages.dev",r.url.host); assertEquals("Bearer $token",r.header("Authorization"))
            assertNull(r.header("Origin"));assertNull(r.header("Cookie"));seen+="$path:${r.method}"
            val data=when(path){
                "addresses" -> """{"items":[$a],"testOnly":false}"""
                "addresses/create" -> {
                    val b=JSONObject(Buffer().also{r.body!!.writeTo(it)}.readUtf8())
                    assertEquals("TH",b.getString("country"));assertEquals("Test",b.getString("line1"))
                    assertEquals("Home",b.getString("label"))
                    """{"item":$a,"testOnly":false}"""
                }
                "addresses/$addr" -> """{"deleted":true,"testOnly":false}"""
                "cart","cart/add","cart/item/$line" -> """{"items":[$c],"testOnly":false}"""
                else -> error("unexpected $path")
            }
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
        }.build())
        val input=AddressInput("Home","Buyer","0123456789","Test",null,"","","Bangkok","10110",null,null,true)
        assertEquals(addr,(api.addresses(token) as CustomerResult.Ok).value.single().id)
        assertEquals(addr,(api.saveAddress(token,null,input) as CustomerResult.Ok).value)
        assertTrue(api.saveAddress(token,addr,input) is CustomerResult.Ok)
        assertTrue(api.deleteAddress(token,addr) is CustomerResult.Ok)
        assertEquals(123.45,(api.cart(token) as CustomerResult.Ok).value.items.single().price)
        assertTrue(api.addToCart(token,product,null,2) is CustomerResult.Ok)
        assertTrue(api.updateCartItem(token,line,3) is CustomerResult.Ok)
        assertTrue(api.removeCartItem(token,line) is CustomerResult.Ok)
        assertTrue(api.profile(token) is CustomerResult.Failed)
        assertTrue(api.addToCart(token,"invalid",null,1) is CustomerResult.Failed)
        assertTrue(api.cart("wrong-token") is CustomerResult.Failed)
        assertEquals(8,seen.size)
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
}
