package com.velnox.app.feature.auth

import com.velnox.app.R
import org.junit.Assert.*
import org.junit.Test

class CredentialRulesTest {
    @Test fun emailValidation() {
        assertEquals(R.string.login_error_email_required, CredentialRules.emailError(" ")?.messageRes)
        assertNotNull(CredentialRules.emailError("a@"))
        assertNotNull(CredentialRules.emailError("a b@example.com"))
        assertNull(CredentialRules.emailError(" buyer@example.com "))
    }
    @Test fun signupAndLoginUseDifferentPasswordRules() {
        assertNull(CredentialRules.loginPasswordError("old"))
        assertNotNull(CredentialRules.loginPasswordError(""))
        assertEquals(R.string.register_error_password_short, CredentialRules.passwordError("old")?.messageRes)
        assertEquals(R.string.register_error_password_needs_digit, CredentialRules.passwordError("abcdefgh")?.messageRes)
        assertEquals(R.string.register_error_password_needs_letter, CredentialRules.passwordError("12345678")?.messageRes)
        assertNull(CredentialRules.passwordError("Test1234"))
        assertNotNull(CredentialRules.passwordError("Test1" + "x".repeat(128)))
        assertNotNull(CredentialRules.confirmError("Test1234", "Test1234 "))
        assertNull(CredentialRules.confirmError("Test1234", "Test1234"))
    }
    @Test fun strengthMeterNeverCallsInvalidPasswordStrong() {
        assertEquals(PasswordStrength.Empty, PasswordStrength.of(""))
        assertEquals(PasswordStrength.Weak, PasswordStrength.of("123456789123456"))
        assertEquals(PasswordStrength.Fair, PasswordStrength.of("Test1234"))
        assertEquals(PasswordStrength.Good, PasswordStrength.of("longerpassword123"))
        assertEquals(PasswordStrength.Strong, PasswordStrength.of("VeryLongTest123!"))
    }
}
