package com.velnox.app.feature.auth
import org.junit.Assert.*
import org.junit.Test
class OneTimeTurnstileTokenTest {
    @Test fun retainsExactProviderTokenAndAcceptsOnlyOnce(){
        val gate=OneTimeTurnstileToken()
        assertNull(gate.accept("null"))
        assertNull(gate.accept("true"))
        assertNull(gate.accept("\"  \""))
        assertNull(gate.accept("\""+"a".repeat(2049)+"\""))
        assertEquals("token-A_B.123",gate.accept("\"token-A_B.123\""))
        assertNull(gate.accept("\"other-token\""))
    }
}
