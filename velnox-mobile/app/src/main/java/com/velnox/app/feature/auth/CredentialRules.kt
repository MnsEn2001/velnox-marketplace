package com.velnox.app.feature.auth

import com.velnox.app.R

/** Client-side hints only; the server remains authoritative for validation. */
data class CredentialError(val messageRes: Int)

object CredentialRules {
    private val emailPattern = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$")

    fun nameError(name: String): CredentialError? = when {
        name.isBlank() -> CredentialError(R.string.register_error_name_required)
        name.trim().length > 100 -> CredentialError(R.string.register_error_name_long)
        else -> null
    }

    fun emailError(email: String): CredentialError? = when {
        email.isBlank() -> CredentialError(R.string.login_error_email_required)
        email.trim().length > 254 || !emailPattern.matches(email.trim()) ->
            CredentialError(R.string.login_error_email_invalid)
        else -> null
    }

    // Do not enforce new-account rules when an existing customer signs in.
    fun loginPasswordError(password: String): CredentialError? =
        when {
            password.isEmpty() -> CredentialError(R.string.login_error_password_required)
            password.length > 128 -> CredentialError(R.string.register_error_password_long)
            else -> null
        }

    fun passwordError(password: String, minimum: Int = 8): CredentialError? = when {
        password.codePointCount(0, password.length) < minimum -> CredentialError(R.string.register_error_password_short)
        password.length > 128 -> CredentialError(R.string.register_error_password_long)
        !password.any { it in 'A'..'Z' || it in 'a'..'z' } -> CredentialError(R.string.register_error_password_needs_letter)
        !password.any { it in '0'..'9' } -> CredentialError(R.string.register_error_password_needs_digit)
        else -> null
    }

    fun registrationError(name: String, email: String, password: String, confirmation: String, consent: Boolean, minimum: Int = 8): CredentialError? =
        nameError(name) ?: emailError(email) ?: passwordError(password, minimum) ?:
        confirmError(password, confirmation) ?: if (!consent) CredentialError(R.string.register_error_consent_required) else null

    fun confirmError(password: String, confirmation: String): CredentialError? = when {
        confirmation.isEmpty() -> CredentialError(R.string.register_error_confirm_required)
        confirmation != password -> CredentialError(R.string.register_error_confirm_mismatch)
        else -> null
    }
}

/** Visual strength indicator, not a cryptographic entropy estimate. */
enum class PasswordStrength(val bars: Int, val labelRes: Int) {
    Empty(0, R.string.register_strength_empty),
    Weak(1, R.string.register_strength_weak),
    Fair(2, R.string.register_strength_fair),
    Good(3, R.string.register_strength_good),
    Strong(4, R.string.register_strength_strong);

    companion object {
        fun of(password: String, minimum: Int = 8): PasswordStrength = when {
            password.isEmpty() -> Empty
            CredentialRules.passwordError(password, minimum) != null -> Weak
            password.length >= 12 && password.any(Char::isUpperCase) &&
                password.any(Char::isLowerCase) && password.any { !it.isLetterOrDigit() && !it.isWhitespace() } -> Strong
            password.length >= 12 -> Good
            else -> Fair
        }
    }
}
