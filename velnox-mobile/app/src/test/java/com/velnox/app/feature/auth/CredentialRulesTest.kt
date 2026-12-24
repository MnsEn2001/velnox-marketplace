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
    @Test fun qaRegistrationValidationExplainsWhyBeforeSending() {
        val email = "buyer@example.com"
        val password = "Test1234"
        fun error(p: String = password, c: String = p, consent: Boolean = true) =
            CredentialRules.registrationError("QA Buyer", email, p, c, consent, 8)?.messageRes
        assertEquals(R.string.register_error_password_short, error("Test123"))
        assertEquals(R.string.register_error_password_needs_letter, error("12345678"))
        assertEquals(R.string.register_error_password_needs_digit, error("abcdefgh"))
        assertEquals(R.string.register_error_confirm_mismatch, error(c = "wrong"))
        assertEquals(R.string.register_error_consent_required, error(consent = false))
        assertNull(error())
        assertEquals(PasswordStrength.Fair, PasswordStrength.of("Test1234", 8))
        assertEquals(R.string.register_error_password_needs_letter, error("กขคง1234"))
        assertEquals(R.string.register_error_password_needs_digit, error("Test๑๒๓๔"))
    }
    @Test fun strengthMeterNeverCallsInvalidPasswordStrong() {
        assertEquals(PasswordStrength.Empty, PasswordStrength.of(""))
        assertEquals(PasswordStrength.Weak, PasswordStrength.of("123456789123456"))
        assertEquals(PasswordStrength.Fair, PasswordStrength.of("Test1234"))
        assertEquals(PasswordStrength.Good, PasswordStrength.of("longerpassword123"))
        assertEquals(PasswordStrength.Strong, PasswordStrength.of("VeryLongTest123!"))
    }
    @Test fun unicodeCodePointMinimumMatchesServer(){
        assertNotNull(CredentialRules.passwordError("A1😀😀😀")) // 5 characters, 8 UTF16 units
        assertNull(CredentialRules.passwordError("A1😀😀😀abc")) // exactly 8 characters
    }
}
