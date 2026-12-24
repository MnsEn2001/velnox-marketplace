package com.velnox.app.core.auth

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.CancellationException
import java.io.IOException

/**
 * Explicit Google account chooser. A returned token is not a Velnox login;
 * the existing AuthRepository must exchange it with a verifying backend.
 * Keep this unavailable until the deployment actually supplies a client ID.
 */
class CredentialManagerGoogleSignIn(
    private val context: Context,
    private val clientId: suspend () -> String?,
) : GoogleSignInProvider {
    private suspend fun configuredClientId(): String? =
        clientId()?.trim()?.takeIf { it.endsWith(".apps.googleusercontent.com") }

    override suspend fun isAvailable(): Boolean = try {
        configuredClientId() != null
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        false
    }

    override suspend fun signIn(): GoogleSignInOutcome = try {
        val id = configuredClientId()
        if (id == null) {
            GoogleSignInOutcome.NotConfigured("missing_web_client_id")
        } else {
            val option = GetSignInWithGoogleOption.Builder(id).build()
            val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
            val credential = CredentialManager.create(context)
                .getCredential(context, request).credential
            if (credential is CustomCredential &&
                credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
            ) {
                val token = GoogleIdTokenCredential.createFrom(credential.data).idToken
                if (token.isBlank()) GoogleSignInOutcome.Failed("empty_id_token")
                else GoogleSignInOutcome.Token(token)
            } else {
                GoogleSignInOutcome.Failed("unexpected_credential_type")
            }
        }
    } catch (e: CancellationException) {
        throw e
    } catch (_: GetCredentialCancellationException) {
        GoogleSignInOutcome.Cancelled
    } catch (_: NoCredentialException) {
        GoogleSignInOutcome.NoAccount
    } catch (_: GetCredentialProviderConfigurationException) {
        GoogleSignInOutcome.NotConfigured("provider_configuration")
    } catch (_: GetCredentialUnsupportedException) {
        GoogleSignInOutcome.NotConfigured("provider_unsupported")
    } catch (_: IOException) {
        GoogleSignInOutcome.Network
    } catch (_: GoogleIdTokenParsingException) {
        GoogleSignInOutcome.Failed("invalid_google_credential")
    } catch (_: GetCredentialException) {
        GoogleSignInOutcome.Failed("credential_request_failed")
    } catch (_: Exception) {
        GoogleSignInOutcome.Failed("provider_failed")
    }
}
