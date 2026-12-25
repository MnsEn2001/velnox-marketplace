package com.velnox.app.feature.auth

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.velnox.app.R
import com.velnox.app.core.preferences.AppLanguage
import com.velnox.app.ui.components.velnoxClickable
import com.velnox.app.ui.theme.SquircleLg
import com.velnox.app.ui.theme.SquircleXs
import com.velnox.app.ui.theme.TextXs
import com.velnox.app.ui.theme.VelnoxBrand
import com.velnox.app.ui.theme.VelnoxTheme

/**
 * Velnox registration.
 *
 * Creates a customer account through `POST /api/auth/mobile/register` and signs in
 * with the session that call returns. Like Login, this screen only validates the
 * shape of the input and renders the caller's state; the API decides whether the
 * account exists, whether the email is taken and whether the password is
 * acceptable.
 *
 * Consent is required before the button activates: the account is created on the
 * server the moment it is pressed, so agreeing to the terms has to come first.
 */
@Composable
fun RegisterScreen(
    onSubmit: (name: String, email: String, password: String) -> Unit,
    isSubmitting: Boolean,
    errorRes: Int?,
    onBackToLogin: () -> Unit,
    onGoogleSignIn: () -> Unit,
    googleAvailable: Boolean,
    googleBusy: Boolean,
    nativeQa: Boolean = false,
    currentLanguage: AppLanguage? = null,
    onLanguageSelected: ((AppLanguage) -> Unit)? = null,
) {
    val focusManager = LocalFocusManager.current

    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }

    var passwordVisible by rememberSaveable { mutableStateOf(false) }
    var consent by rememberSaveable { mutableStateOf(false) }
    var showPolicy by rememberSaveable { mutableStateOf<String?>(null) }
    showPolicy?.let { policy ->
        AlertDialog(onDismissRequest={showPolicy=null},
            title={Text(stringResource(if(policy=="terms") R.string.settings_terms_title else R.string.settings_privacy_title))},
            text={Text(stringResource(if(policy=="terms") R.string.settings_terms_body else R.string.settings_privacy_body),modifier=Modifier.verticalScroll(rememberScrollState()))},
            confirmButton={TextButton(onClick={showPolicy=null}){Text(stringResource(R.string.common_back))}})
    }

    var attempted by rememberSaveable { mutableStateOf(false) }
    var nameTouched by rememberSaveable { mutableStateOf(false) }
    var emailTouched by rememberSaveable { mutableStateOf(false) }
    var passwordTouched by rememberSaveable { mutableStateOf(false) }
    var confirmTouched by rememberSaveable { mutableStateOf(false) }

    val nameError = CredentialRules.nameError(name)
    val emailError = CredentialRules.emailError(email)
    val minimum = 8
    val passwordError = CredentialRules.passwordError(password, minimum)
    val confirmError = CredentialRules.confirmError(password, confirm)
    val strength = PasswordStrength.of(password, minimum)

    val validationError = CredentialRules.registrationError(name, email, password, confirm, consent, minimum)
    val canSubmit = !isSubmitting && validationError == null

    fun submit() {
        if (isSubmitting) return
        attempted = true
        nameTouched = true
        emailTouched = true
        passwordTouched = true
        confirmTouched = true
        if (!canSubmit) return
        focusManager.clearFocus()
        onSubmit(name.trim(), email.trim(), password)
    }

    AuthScreenFrame {
        AuthBrandHeader(
            trailing = {
                LoginLanguageSelector(
                    currentLanguage = currentLanguage,
                    onLanguageSelected = onLanguageSelected,
                )
            },
        )

        Spacer(Modifier.height(24.dp))
        Text(
            text = stringResource(R.string.register_title),
            style = MaterialTheme.typography.headlineLarge,
            color = MaterialTheme.colorScheme.onBackground,
        )

        Spacer(Modifier.height(20.dp))

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(SquircleLg)
                .background(MaterialTheme.colorScheme.surface)
                .border(1.dp, MaterialTheme.colorScheme.outline, SquircleLg)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            FieldGroup(
                label = stringResource(R.string.register_name_label),
                error = if (nameTouched) {
                    nameError?.let { stringResource(it.messageRes) }
                } else {
                    null
                },
            ) {
                VelnoxTextField(
                    value = name,
                    onValueChange = { name = it; nameTouched = true },
                    placeholder = stringResource(R.string.register_name_placeholder),
                    isError = nameTouched && nameError != null,
                    keyboardType = KeyboardType.Text,
                    imeAction = ImeAction.Next,
                    onImeAction = { focusManager.moveFocus(FocusDirection.Down) },
                    enabled = !isSubmitting,
                )
            }

            FieldGroup(
                label = stringResource(R.string.login_email_label),
                error = if (emailTouched) {
                    emailError?.let { stringResource(it.messageRes) }
                } else {
                    null
                },
            ) {
                VelnoxTextField(
                    value = email,
                    onValueChange = { email = it.trim(); emailTouched = true },
                    placeholder = stringResource(R.string.login_email_placeholder),
                    isError = emailTouched && emailError != null,
                    keyboardType = KeyboardType.Email,
                    imeAction = ImeAction.Next,
                    onImeAction = { focusManager.moveFocus(FocusDirection.Down) },
                    enabled = !isSubmitting,
                )
            }

            FieldGroup(
                label = stringResource(R.string.register_password_label),
                error = if (passwordTouched) {
                    passwordError?.let { stringResource(it.messageRes) }
                } else {
                    null
                },
            ) {
                VelnoxTextField(
                    value = password,
                    onValueChange = { password = it; passwordTouched = true },
                    placeholder = stringResource(if (nativeQa) R.string.qa_register_password_placeholder else R.string.register_password_placeholder),
                    isError = passwordTouched && passwordError != null,
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Next,
                    onImeAction = { focusManager.moveFocus(FocusDirection.Down) },
                    enabled = !isSubmitting,
                    masked = !passwordVisible,
                    trailing = {
                        PasswordVisibilityToggle(
                            visible = passwordVisible,
                            enabled = !isSubmitting,
                            onToggle = { passwordVisible = !passwordVisible },
                        )
                    },
                )
            }

            PasswordStrengthMeter(
                strength = strength,
                description = stringResource(
                    if (strength == PasswordStrength.Empty) {
                        if (nativeQa) R.string.qa_register_password_placeholder else R.string.register_strength_hint
                    } else {
                        strength.labelRes
                    },
                ),
            )

            FieldGroup(
                label = stringResource(R.string.register_confirm_label),
                error = if (confirmTouched) {
                    confirmError?.let { stringResource(it.messageRes) }
                } else {
                    null
                },
            ) {
                VelnoxTextField(
                    value = confirm,
                    onValueChange = { confirm = it; confirmTouched = true },
                    placeholder = stringResource(R.string.register_confirm_placeholder),
                    isError = confirmTouched && confirmError != null,
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Done,
                    onImeAction = {
                        focusManager.clearFocus()
                        submit()
                    },
                    enabled = !isSubmitting,
                    masked = !passwordVisible,
                )
            }

            ConsentToggle(
                checked = consent,
                onCheckedChange = { consent = it },
                enabled = !isSubmitting,
                label = stringResource(R.string.register_consent),
            )
            Row(modifier=Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.Center){
                TextButton(modifier=Modifier.weight(1f),enabled=!isSubmitting,onClick={showPolicy="terms"}){Text(stringResource(R.string.settings_terms_title),style=TextXs)}
                TextButton(modifier=Modifier.weight(1f),enabled=!isSubmitting,onClick={showPolicy="privacy"}){Text(stringResource(R.string.settings_privacy_title),style=TextXs)}
            }

            if (attempted && validationError != null) {
                Text(
                    text = stringResource(validationError.messageRes),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }

            PrimaryButton(
                label = stringResource(
                    if (isSubmitting) {
                        R.string.register_submitting
                    } else {
                        R.string.register_submit
                    }
                ),
                loading = isSubmitting,
                enabled = !isSubmitting,
                onClick = { submit() },
            )
        }

        AnimatedVisibility(
            visible = errorRes != null,
            enter = fadeIn() + slideInVertically(initialOffsetY = { it / 3 }),
            exit = fadeOut(),
        ) {
            Column {
                Spacer(Modifier.height(12.dp))
                ErrorBanner(errorRes)
            }
        }

        Spacer(Modifier.height(14.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.register_have_account),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = stringResource(R.string.register_sign_in),
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.SemiBold,
                color = VelnoxBrand,
                modifier = Modifier
                    .clip(SquircleXs)
                    .velnoxClickable(
                        enabled = !isSubmitting,
                        onClick = onBackToLogin,
                    )
                    .padding(horizontal = 6.dp, vertical = 6.dp),
            )
        }

        if (!nativeQa) {
        Spacer(Modifier.height(18.dp))
        OrDivider()
        Spacer(Modifier.height(16.dp))

        SocialButton(
            label = stringResource(R.string.login_continue_google),
            glyph = "G",
            // Same real flow as the sign-in screen: Google either creates the
            // account or returns the existing one, so this is not a separate
            // registration path.
            enabled = googleButtonEnabled(
                isSubmitting = isSubmitting,
                googleBusy = googleBusy,
                googleAvailable = googleAvailable,
            ),
            modifier = Modifier.fillMaxWidth(),
            onClick = onGoogleSignIn,
        )
        }
    }
}

@Preview(name = "Register", showBackground = true, widthDp = 390, heightDp = 900)
@Composable
private fun RegisterScreenPreview() {
    VelnoxTheme(darkTheme = false) {
        RegisterScreen(
            onSubmit = { _, _, _ -> },
            isSubmitting = false,
            errorRes = null,
            onBackToLogin = {},
            onGoogleSignIn = {},
            googleAvailable = true,
            googleBusy = false,
        )
    }
}
