@file:OptIn(ExperimentalMaterial3Api::class)

package com.velnox.app.feature.settings

import android.content.Context
import androidx.compose.animation.AnimatedVisibility
import com.velnox.app.ui.components.velnoxClickable
import com.velnox.app.ui.components.velnoxToggleable

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.velnox.app.feature.personalization.PersonalizationSettingsPage
import com.velnox.app.R
import com.velnox.app.BuildConfig
import com.velnox.app.VelnoxApplication
import com.velnox.app.core.customer.CustomerSupportAction
import com.velnox.app.core.customer.CustomerSupportTicket
import com.velnox.app.core.customer.CustomerError
import com.velnox.app.core.customer.CustomerResult
import com.velnox.app.core.customer.LoadStatus
import com.velnox.app.core.customer.ProfileUpdate
import com.velnox.app.core.customer.rememberCustomerRepository
import com.velnox.app.core.customer.userMessage
import com.velnox.app.core.preferences.AppLanguage
import com.velnox.app.core.preferences.LocalPreferences
import com.velnox.app.core.preferences.ThemeMode
import com.velnox.app.core.session.LocalSession
import com.velnox.app.core.session.SessionState
import com.velnox.app.feature.profile.AddressBookState
import com.velnox.app.feature.profile.AddressFormValidator
import com.velnox.app.feature.profile.AddressTags
import com.velnox.app.feature.profile.AddressValidationResult
import com.velnox.app.feature.profile.UserAddress
import com.velnox.app.ui.components.BrandBadge
import com.velnox.app.ui.components.CardDivider
import com.velnox.app.ui.components.ChoiceRow
import com.velnox.app.ui.components.DetailLine
import com.velnox.app.ui.components.EmptyState
import com.velnox.app.ui.components.PageTitle
import com.velnox.app.ui.components.PrimaryPill
import com.velnox.app.ui.components.SectionCard
import com.velnox.app.ui.components.SettingRow
import com.velnox.app.ui.components.StandaloneScreen
import com.velnox.app.ui.icons.VelnoxIcons
import com.velnox.app.ui.theme.Squircle
import com.velnox.app.ui.theme.SquircleLg
import com.velnox.app.ui.theme.SquircleSm
import com.velnox.app.ui.theme.Text2xs
import com.velnox.app.ui.theme.TextXs
import com.velnox.app.ui.theme.VelnoxBrand
import kotlinx.coroutines.launch

/**
 * Renders the child page for a [SettingsPage]. Every page shares the standalone
 * frame (no bottom bar) and a single Back target.
 */
@Composable
fun SettingsDetailScreen(
    page: SettingsPage,
    onBack: () -> Unit,
    onOpenSupportChat: ((String) -> Unit)? = null,
) {
    val title = when (page) {
        SettingsPage.EditProfile -> stringResource(R.string.settings_edit_profile_title)
        SettingsPage.PersonalInfo -> stringResource(R.string.settings_personal_info_title)
        SettingsPage.Addresses -> stringResource(R.string.settings_addresses_title)
        SettingsPage.Language -> stringResource(R.string.settings_language_title)
        SettingsPage.Appearance -> stringResource(R.string.settings_appearance_title)
        SettingsPage.Notifications -> stringResource(R.string.settings_notifications_title)
        SettingsPage.Personalization -> stringResource(R.string.personalization_title)
        SettingsPage.Password -> stringResource(R.string.settings_password_title)
        SettingsPage.Security -> stringResource(R.string.settings_security_title)
        SettingsPage.HelpCenter -> stringResource(R.string.settings_help_center_title)
        SettingsPage.ContactSupport -> stringResource(R.string.settings_contact_title)
        SettingsPage.Terms -> stringResource(R.string.settings_terms_title)
        SettingsPage.Privacy -> stringResource(R.string.settings_privacy_title)
        SettingsPage.About -> stringResource(R.string.settings_about_title)
    }

    StandaloneScreen(title = title, onBack = onBack) {
        when (page) {
            SettingsPage.EditProfile -> EditProfilePage()
            SettingsPage.PersonalInfo -> PersonalInfoPage()
            SettingsPage.Addresses -> AddressesPage()
            SettingsPage.Language -> LanguagePage()
            SettingsPage.Appearance -> AppearancePage()
            SettingsPage.Notifications -> NotificationsPage()
            SettingsPage.Personalization -> PersonalizationSettingsPage()
            SettingsPage.Password -> PasswordPage()
            SettingsPage.Security -> SecurityPage()
            SettingsPage.HelpCenter -> HelpCenterPage()
            SettingsPage.ContactSupport -> ContactSupportPage()
            SettingsPage.Terms -> TextPage(
                body = stringResource(R.string.settings_terms_body),
                icon = VelnoxIcons.FileText,
            )
            SettingsPage.Privacy -> TextPage(
                body = stringResource(R.string.settings_privacy_body),
                icon = VelnoxIcons.ShieldCheck,
            )
            SettingsPage.About -> AboutPage()
        }
    }
}

// ------------------------------------------------------------------- language

@Composable
private fun LanguagePage() {
    val preferences = LocalPreferences.current
    val current = preferences.current.language

    Text(
        text = stringResource(R.string.settings_language_body),
        style = TextXs,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(12.dp))
    SectionCard {
        AppLanguage.entries.forEachIndexed { index, language ->
            ChoiceRow(
                label = stringResource(language.nativeLabelRes),
                supporting = stringResource(language.labelRes),
                selected = language == current,
                onClick = { preferences.setLanguage(language) },
            )
            if (index != AppLanguage.entries.lastIndex) CardDivider()
        }
    }
    Spacer(Modifier.height(12.dp))
    Text(
        text = stringResource(R.string.settings_language_current, stringResource(current.labelRes)),
        style = Text2xs,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

// ----------------------------------------------------------------- appearance

@Composable
private fun AppearancePage() {
    val preferences = LocalPreferences.current
    val current = preferences.current.themeMode

    Text(
        text = stringResource(R.string.settings_appearance_body),
        style = TextXs,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(12.dp))
    SectionCard {
        ThemeMode.entries.forEachIndexed { index, mode ->
            ChoiceRow(
                label = stringResource(mode.labelRes),
                selected = mode == current,
                onClick = { preferences.setThemeMode(mode) },
            )
            if (index != ThemeMode.entries.lastIndex) CardDivider()
        }
    }
    Spacer(Modifier.height(12.dp))
    Text(
        text = stringResource(R.string.settings_appearance_current, stringResource(current.labelRes)),
        style = Text2xs,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

// -------------------------------------------------------------- notifications

@Composable
private fun NotificationsPage() {
    val preferences = LocalPreferences.current
    val current = preferences.current

    SectionCard {
        ToggleRow(
            title = stringResource(R.string.settings_notify_orders),
            body = stringResource(R.string.settings_notify_orders_body),
            checked = current.notifyOrderUpdates,
            onCheckedChange = preferences.setNotifyOrderUpdates,
        )
        CardDivider()
        ToggleRow(
            title = stringResource(R.string.settings_notify_promotions),
            body = stringResource(R.string.settings_notify_promotions_body),
            checked = current.notifyPromotions,
            onCheckedChange = preferences.setNotifyPromotions,
        )
        CardDivider()
        // System and security notices must remain visible even when marketing
        // or order badges are muted. This is an informational, non-clickable row.
        SettingRow(
            icon = VelnoxIcons.ShieldCheck,
            title = stringResource(R.string.settings_notify_security),
            subtitle = stringResource(R.string.settings_notify_security_body),
            showChevron = false,
        )
    }
    Spacer(Modifier.height(10.dp))
    Text(
        text = stringResource(R.string.settings_notifications_local_note),
        style = Text2xs,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun ToggleRow(
    title: String,
    body: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .velnoxToggleable(value = checked, role = Role.Switch, onValueChange = onCheckedChange)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = body,
                style = Text2xs,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.width(10.dp))
        Switch(
            checked = checked,
            onCheckedChange = null, // The parent is the single TalkBack/touch toggle.
            colors = SwitchDefaults.colors(
                checkedThumbColor = MaterialTheme.colorScheme.onSecondary,
                checkedTrackColor = MaterialTheme.colorScheme.secondary,
                uncheckedThumbColor = MaterialTheme.colorScheme.surface,
                uncheckedTrackColor = MaterialTheme.colorScheme.outlineVariant,
                uncheckedBorderColor = MaterialTheme.colorScheme.outline,
            ),
        )
    }
}

// --------------------------------------------------------------- edit profile

@Composable
private fun EditProfilePage() {
    val session = LocalSession.current
    val repository = rememberCustomerRepository()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val currentAuthUser = (session.state as? SessionState.Authenticated)?.user

    var name by rememberSaveable(currentAuthUser?.name) {
        mutableStateOf(currentAuthUser?.name ?: "")
    }
    var phone by rememberSaveable { mutableStateOf("") }
    var saved by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var loaded by remember { mutableStateOf(false) }
    var loadRevision by remember { mutableStateOf(0) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    // The phone number lives only on the server; the session does not carry it.
    LaunchedEffect(loadRevision) {
        loaded = false
        errorMessage = null
        when (val result = repository.call { api, token -> api.profile(token) }) {
            is CustomerResult.Ok -> {
                phone = result.value.phone.orEmpty()
                name = result.value.name ?: name
                loaded = true
            }
            is CustomerResult.Failed -> errorMessage = result.userMessage(context)
        }
    }

    Text(
        text = stringResource(R.string.settings_edit_profile_body),
        style = TextXs,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(12.dp))
    SectionCard {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            LabeledField(
                label = stringResource(R.string.settings_field_name),
                value = name,
                enabled = loaded && !saving,
                placeholder = stringResource(R.string.settings_field_name),
                onValueChange = { name = it; saved = false; errorMessage = null },
            )
            LabeledField(
                label = stringResource(R.string.settings_field_email),
                value = currentAuthUser?.email.orEmpty(),
                placeholder = stringResource(R.string.settings_field_email),
                keyboardType = KeyboardType.Email,
                enabled = false,
                onValueChange = {},
            )
            LabeledField(
                label = stringResource(R.string.settings_field_phone),
                value = phone,
                enabled = loaded && !saving,
                placeholder = stringResource(R.string.settings_field_phone_placeholder),
                keyboardType = KeyboardType.Phone,
                onValueChange = { phone = it; saved = false; errorMessage = null },
            )
        }
    }
    if (errorMessage != null) {
        Spacer(Modifier.height(8.dp))
        Text(
            text = errorMessage ?: "",
            style = Text2xs,
            color = MaterialTheme.colorScheme.error,
        )
    }
    if (!loaded && errorMessage != null) {
        TextButton(onClick = { loadRevision++ }) { Text(stringResource(R.string.common_retry)) }
    }
    Spacer(Modifier.height(14.dp))
    PrimaryPill(
        label = stringResource(if (saving) R.string.settings_saving else R.string.settings_save),
        enabled = loaded && name.isNotBlank() && !saving,
        onClick = {
            if (saving) {
                // A save is already in flight.
            } else if (!loaded && com.velnox.app.BuildConfig.PRIMARY_MARKETPLACE_MODE) {
                errorMessage = context.getString(R.string.customer_error_server)
            } else if (name.isBlank()) {
                errorMessage = context.getString(R.string.address_validation_error)
            } else {
                saving = true
                errorMessage = null
                scope.launch {
                    val update = ProfileUpdate(name = name.trim(), phone = phone.trim())
                    when (val result = repository.call { api, token -> api.updateProfile(token, update) }) {
                        is CustomerResult.Ok -> {
                            // The email is not editable here, so the session keeps its own.
                            session.updateProfile(
                                name = result.value.name ?: update.name,
                                email = currentAuthUser?.email.orEmpty(),
                            )
                            saved = true
                        }

                        is CustomerResult.Failed -> errorMessage = result.userMessage(context)
                    }
                    saving = false
                }
            }
        },
    )
    if (saved) {
        Spacer(Modifier.height(10.dp))
        Row(
            modifier = Modifier
                .clip(Squircle)
                .background(MaterialTheme.colorScheme.secondaryContainer)
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = VelnoxIcons.Check,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.secondary,
                modifier = Modifier.size(14.dp),
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = stringResource(R.string.settings_saved),
                style = Text2xs,
                color = MaterialTheme.colorScheme.onSecondaryContainer,
            )
        }
    }
}

// ------------------------------------------------------------ personal info

@Composable
private fun PersonalInfoPage() {
    val session = LocalSession.current
    val repository = rememberCustomerRepository()
    val context = LocalContext.current
    val authUser = (session.state as? SessionState.Authenticated)?.user
    var phone by remember { mutableStateOf<String?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        when (val result = repository.call { api, token -> api.profile(token) }) {
            is CustomerResult.Ok -> phone = result.value.phone
            is CustomerResult.Failed -> errorMessage = result.userMessage(context)
        }
    }

    SectionCard {
        Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
            DetailLine(
                stringResource(R.string.settings_field_name),
                authUser?.name ?: stringResource(R.string.common_value_placeholder),
            )
            CardDivider()
            DetailLine(
                stringResource(R.string.settings_field_email),
                authUser?.email ?: stringResource(R.string.common_value_placeholder),
            )
            CardDivider()
            DetailLine(
                stringResource(R.string.settings_field_phone),
                phone ?: stringResource(R.string.common_value_placeholder),
            )
        }
    }
    if (errorMessage != null) {
        Spacer(Modifier.height(10.dp))
        Text(
            text = errorMessage ?: "",
            style = Text2xs,
            color = MaterialTheme.colorScheme.error,
        )
    }
}

// ----------------------------------------------------------------- addresses

@Composable
private fun AddressesPage() {
    val app=LocalContext.current.applicationContext as VelnoxApplication
    val owner=if(BuildConfig.PRIMARY_MARKETPLACE_MODE)app.session.state.user?.takeIf{it.accountType=="marketplace"}?.id else null
    key(owner){AddressesPageContent(owner)}
}

@Composable
private fun AddressesPageContent(owner:String?) {
    val repository = rememberCustomerRepository()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var showAddDialog by remember { mutableStateOf(false) }
    var editingAddress by remember { mutableStateOf<UserAddress?>(null) }
    var deletingAddressId by remember { mutableStateOf<String?>(null) }
    var actionError by remember { mutableStateOf<String?>(null) }
    val addresses = AddressBookState.addresses
    val status = AddressBookState.status

    // Always re-read on open: the website may have changed the book since the app did.
    LaunchedEffect(Unit) { AddressBookState.load(repository,owner) }

    Text(
        text = stringResource(R.string.settings_addresses_title),
        style = TextXs,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(12.dp))

    if (addresses.isEmpty()) {
        SectionCard {
            when (status) {
                LoadStatus.Idle, LoadStatus.Loading -> Text(
                    text = stringResource(R.string.customer_loading),
                    style = TextXs,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(16.dp),
                )

                LoadStatus.Failed -> Text(
                    text = stringResource(R.string.address_load_failed) + " · " +
                        stringResource(R.string.common_retry),
                    style = TextXs,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier
                        .velnoxClickable(role = Role.Button) {
                            scope.launch { AddressBookState.load(repository,owner) }
                        }
                        .padding(16.dp),
                )

                LoadStatus.Ready -> Text(
                    text = stringResource(R.string.address_empty),
                    style = TextXs,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(16.dp),
                )
            }
        }
        Spacer(Modifier.height(12.dp))
    } else {
        addresses.forEach { addr ->
            SectionCard {
                Column(modifier = Modifier.padding(14.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (!addr.label.isNullOrBlank()) {
                            Box(
                                modifier = Modifier
                                    .clip(SquircleSm)
                                    .background(MaterialTheme.colorScheme.surfaceVariant)
                                    .padding(horizontal = 7.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = localizedAddressTag(addr.label),
                                    style = Text2xs.copy(fontWeight = FontWeight.SemiBold),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Spacer(Modifier.width(6.dp))
                        }
                        Text(
                            text = addr.recipientName,
                            style = TextXs.copy(fontWeight = FontWeight.Bold),
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = addr.phone,
                            style = Text2xs,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f),
                        )
                        if (addr.isDefault) {
                            BrandBadge(text = stringResource(R.string.settings_address_default))
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = addr.fullAddressText,
                        style = TextXs,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        lineHeight = MaterialTheme.typography.bodySmall.lineHeight,
                    )
                    if (addr.latitude != null && addr.longitude != null) {
                        Spacer(Modifier.height(6.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = VelnoxIcons.MapPin,
                                contentDescription = null,
                                tint = VelnoxBrand,
                                modifier = Modifier.size(13.dp),
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(
                                text = "${stringResource(R.string.address_map_pinned_badge)} · ${formatCoordinates(addr.latitude, addr.longitude)}",
                                style = Text2xs,
                                color = VelnoxBrand,
                            )
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    CardDivider()
                    Spacer(Modifier.height(6.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (!addr.isDefault) {
                            Text(
                                text = stringResource(R.string.address_set_default),
                                style = Text2xs.copy(fontWeight = FontWeight.Medium),
                                color = VelnoxBrand,
                                modifier = Modifier
                                    .velnoxClickable(role = Role.Button) {
                                        scope.launch {
                                            actionError = AddressBookState
                                                .setDefault(repository, addr)
                                                .failureText(context)
                                        }
                                    }
                                    .padding(horizontal = 8.dp, vertical = 6.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                        }
                        Text(
                            text = stringResource(R.string.address_edit),
                            style = Text2xs.copy(fontWeight = FontWeight.Medium),
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier
                                .velnoxClickable(role = Role.Button) {
                                    editingAddress = addr
                                }
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = stringResource(R.string.address_delete),
                            style = Text2xs.copy(fontWeight = FontWeight.Medium),
                            color = MaterialTheme.colorScheme.error,
                            modifier = Modifier
                                .velnoxClickable(role = Role.Button) {
                                    deletingAddressId = addr.id
                                }
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                        )
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
        }
    }

    if (actionError != null) {
        Text(
            text = actionError ?: "",
            style = Text2xs,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.padding(bottom = 10.dp),
        )
    }

    SectionCard {
        SettingRow(
            icon = VelnoxIcons.Plus,
            title = stringResource(R.string.settings_address_add),
            showChevron = false,
            onClick = { showAddDialog = true },
        )
    }

    if (showAddDialog) {
        AddressFormDialog(
            initialAddress = null,
            onDismiss = { showAddDialog = false },
            onSave = { newAddr ->
                AddressBookState.save(repository, newAddr, existing = false, expectedOwner = owner)
                    .failureText(context)
                    .also { if (it == null) showAddDialog = false }
            },
        )
    }

    if (editingAddress != null) {
        AddressFormDialog(
            initialAddress = editingAddress,
            onDismiss = { editingAddress = null },
            onSave = { updated ->
                AddressBookState.save(repository, updated, existing = true, expectedOwner = owner)
                    .failureText(context)
                    .also { if (it == null) editingAddress = null }
            },
        )
    }

    if (deletingAddressId != null) {
        val targetId = deletingAddressId
        AlertDialog(
            onDismissRequest = { deletingAddressId = null },
            shape = SquircleLg,
            containerColor = MaterialTheme.colorScheme.surface,
            title = {
                Text(
                    text = stringResource(R.string.address_delete),
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                )
            },
            text = {
                Text(
                    text = stringResource(R.string.address_delete_confirm),
                    style = TextXs,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (targetId != null) {
                            scope.launch {
                                actionError = AddressBookState.delete(repository, targetId, owner)
                                    .failureText(context)
                            }
                        }
                        deletingAddressId = null
                    },
                ) {
                    Text(
                        text = stringResource(R.string.address_delete),
                        color = MaterialTheme.colorScheme.error,
                        fontWeight = FontWeight.Bold,
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { deletingAddressId = null }) {
                    Text(
                        text = stringResource(R.string.common_close),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
    }
}

private fun CustomerResult<Unit>.failureText(context: Context): String? =
    (this as? CustomerResult.Failed)?.userMessage(context)

@Composable
private fun localizedAddressTag(tag: String): String = when (tag.trim().lowercase()) {
    "home", "บ้าน" -> stringResource(R.string.address_tag_home)
    "office", "work", "ที่ทำงาน" -> stringResource(R.string.address_tag_office)
    "other", "อื่นๆ" -> stringResource(R.string.address_tag_other)
    else -> tag
}

/**
 * Enterprise-grade e-commerce address form with tag selection, 10-digit phone
 * validation, Line 1 & 2, subdistrict/district/province/postal code, default
 * toggle, and an interactive Map Pin Picker storing real lat/lng coordinates.
 *
 * [onSave] talks to the server and returns the text to show when it failed, or
 * null when the address was saved (the caller then closes the dialog).
 */
@Composable
private fun AddressFormDialog(
    initialAddress: UserAddress?,
    onDismiss: () -> Unit,
    onSave: suspend (UserAddress) -> String?,
) {
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    var tag by rememberSaveable {
        mutableStateOf(
            when (initialAddress?.label?.trim()?.lowercase()) {
                "office", "work" -> AddressTags.OFFICE
                "other" -> AddressTags.OTHER
                else -> AddressTags.HOME
            },
        )
    }
    var recipientName by rememberSaveable { mutableStateOf(initialAddress?.recipientName ?: "") }
    var phone by rememberSaveable { mutableStateOf(initialAddress?.phone ?: "") }
    var addressLine by rememberSaveable { mutableStateOf(initialAddress?.addressLine ?: "") }
    var addressLine2 by rememberSaveable { mutableStateOf(initialAddress?.addressLine2 ?: "") }
    var subDistrict by rememberSaveable { mutableStateOf(initialAddress?.subDistrict ?: "") }
    var district by rememberSaveable { mutableStateOf(initialAddress?.district ?: "") }
    var province by rememberSaveable { mutableStateOf(initialAddress?.province ?: "") }
    var postalCode by rememberSaveable { mutableStateOf(initialAddress?.postalCode ?: "") }
    var latitude by rememberSaveable { mutableStateOf(initialAddress?.latitude) }
    var longitude by rememberSaveable { mutableStateOf(initialAddress?.longitude) }
    var isDefault by rememberSaveable { mutableStateOf(initialAddress?.isDefault ?: false) }
    var showMapPicker by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    val context = LocalContext.current

    AlertDialog(
        onDismissRequest = onDismiss,
        shape = SquircleLg,
        containerColor = MaterialTheme.colorScheme.surface,
        title = {
            Text(
                text = if (initialAddress != null) stringResource(R.string.address_edit) else stringResource(R.string.settings_address_add),
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                // Address Tag Selector (Home / Office / Other)
                Column {
                    Text(
                        text = stringResource(R.string.address_tag_label),
                        style = Text2xs,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(6.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        val tags = listOf(
                            Triple(AddressTags.HOME, R.string.address_tag_home, VelnoxIcons.Home),
                            Triple(AddressTags.OFFICE, R.string.address_tag_office, VelnoxIcons.Briefcase),
                            Triple(AddressTags.OTHER, R.string.address_tag_other, VelnoxIcons.Tag),
                        )
                        tags.forEach { (value, labelRes, icon) ->
                            val selected = tag == value
                            Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(38.dp)
                                    .clip(SquircleSm)
                                    .background(
                                        if (selected) MaterialTheme.colorScheme.secondaryContainer
                                        else MaterialTheme.colorScheme.surfaceVariant,
                                    )
                                    .border(
                                        width = 1.dp,
                                        color = if (selected) VelnoxBrand else MaterialTheme.colorScheme.outline,
                                        shape = SquircleSm,
                                    )
                                    .velnoxClickable(role = Role.RadioButton) { tag = value },
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.Center,
                            ) {
                                Icon(
                                    imageVector = icon,
                                    contentDescription = null,
                                    tint = if (selected) VelnoxBrand else MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(14.dp),
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = stringResource(labelRes),
                                    style = Text2xs.copy(
                                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                    ),
                                    color = if (selected) {
                                        MaterialTheme.colorScheme.onSecondaryContainer
                                    } else {
                                        MaterialTheme.colorScheme.onSurfaceVariant
                                    },
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }

                LabeledField(
                    label = stringResource(R.string.address_recipient_name),
                    value = recipientName,
                    placeholder = stringResource(R.string.address_recipient_name),
                    onValueChange = { recipientName = it; errorMessage = null },
                )
                LabeledField(
                    label = stringResource(R.string.address_phone),
                    value = phone,
                    placeholder = "0812345678",
                    keyboardType = KeyboardType.Phone,
                    isError = phone.isNotEmpty() && !AddressFormValidator.isValidPhone(phone),
                    onValueChange = { raw ->
                        val digits = raw.filter { it.isDigit() || it == '-' || it == ' ' }.take(12)
                        phone = digits
                        errorMessage = null
                    },
                )
                LabeledField(
                    label = stringResource(R.string.address_line),
                    value = addressLine,
                    placeholder = "123/45 ซอย 8 ถนนสุขุมวิท",
                    onValueChange = { addressLine = it; errorMessage = null },
                )
                LabeledField(
                    label = stringResource(R.string.address_line2),
                    value = addressLine2,
                    placeholder = stringResource(R.string.address_line2_placeholder),
                    onValueChange = { addressLine2 = it; errorMessage = null },
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(modifier = Modifier.weight(1f)) {
                        LabeledField(
                            label = stringResource(R.string.address_subdistrict),
                            value = subDistrict,
                            placeholder = "คลองเตย",
                            onValueChange = { subDistrict = it; errorMessage = null },
                        )
                    }
                    Box(modifier = Modifier.weight(1f)) {
                        LabeledField(
                            label = stringResource(R.string.address_district),
                            value = district,
                            placeholder = "คลองเตย",
                            onValueChange = { district = it; errorMessage = null },
                        )
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(modifier = Modifier.weight(1f)) {
                        LabeledField(
                            label = stringResource(R.string.address_province),
                            value = province,
                            placeholder = "กรุงเทพฯ",
                            onValueChange = { province = it; errorMessage = null },
                        )
                    }
                    Box(modifier = Modifier.weight(1f)) {
                        LabeledField(
                            label = stringResource(R.string.address_postal_code),
                            value = postalCode,
                            placeholder = "10110",
                            keyboardType = KeyboardType.Number,
                            imeAction = ImeAction.Done,
                            isError = postalCode.isNotEmpty() && !AddressFormValidator.isValidPostalCode(postalCode),
                            onValueChange = { raw ->
                                postalCode = raw.filter { it.isDigit() }.take(5)
                                errorMessage = null
                            },
                        )
                    }
                }

                // Interactive Map Pin Picker Launcher Card
                Column {
                    Text(
                        text = stringResource(R.string.address_map_section_title),
                        style = Text2xs,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(6.dp))
                    val hasPin = latitude != null && longitude != null
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(Squircle)
                            .background(
                                if (hasPin) MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.6f)
                                else MaterialTheme.colorScheme.surfaceVariant,
                            )
                            .border(
                                width = 1.dp,
                                color = if (hasPin) VelnoxBrand else MaterialTheme.colorScheme.outline,
                                shape = Squircle,
                            )
                            .velnoxClickable(role = Role.Button) { showMapPicker = true }
                            .padding(horizontal = 12.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(SquircleSm)
                                .background(
                                    if (hasPin) VelnoxBrand else MaterialTheme.colorScheme.surface,
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = VelnoxIcons.MapPin,
                                contentDescription = null,
                                tint = if (hasPin) Color.White else VelnoxBrand,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                        Spacer(Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (hasPin) {
                                    stringResource(R.string.address_map_change_pin)
                                } else {
                                    stringResource(R.string.address_map_pick_button)
                                },
                                style = TextXs.copy(fontWeight = FontWeight.SemiBold),
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                            Text(
                                text = if (hasPin) {
                                    formatCoordinates(latitude!!, longitude!!)
                                } else {
                                    stringResource(R.string.address_map_instruction)
                                },
                                style = Text2xs,
                                color = if (hasPin) VelnoxBrand else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Icon(
                            imageVector = VelnoxIcons.ChevronRight,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Switch(
                        checked = isDefault,
                        onCheckedChange = { isDefault = it },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = MaterialTheme.colorScheme.onSecondary,
                            checkedTrackColor = MaterialTheme.colorScheme.secondary,
                        ),
                    )
                    Spacer(Modifier.width(10.dp))
                    Text(
                        text = stringResource(R.string.address_set_default),
                        style = TextXs,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                }
                if (errorMessage != null) {
                    Text(
                        text = errorMessage ?: "",
                        style = Text2xs,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    if (saving) return@TextButton
                    when (
                        AddressFormValidator.validate(
                            recipientName = recipientName,
                            phone = phone,
                            addressLine = addressLine,
                            province = province,
                            postalCode = postalCode,
                        )
                    ) {
                        AddressValidationResult.MissingRequired -> {
                            errorMessage = context.getString(R.string.address_validation_error)
                        }

                        AddressValidationResult.InvalidPhone -> {
                            errorMessage = context.getString(R.string.address_phone_invalid)
                        }

                        AddressValidationResult.InvalidPostalCode -> {
                            errorMessage = context.getString(R.string.address_postal_invalid)
                        }

                        AddressValidationResult.Valid -> {
                            val newOrUpdated = (initialAddress ?: UserAddress(
                                id = "",
                                recipientName = "",
                                phone = "",
                                addressLine = "",
                                subDistrict = "",
                                district = "",
                                province = "",
                                postalCode = "",
                            )).copy(
                                label = tag,
                                recipientName = recipientName.trim(),
                                phone = AddressFormValidator.normalizePhone(phone),
                                addressLine = addressLine.trim(),
                                addressLine2 = addressLine2.trim().takeIf { it.isNotEmpty() },
                                subDistrict = subDistrict.trim(),
                                district = district.trim(),
                                province = province.trim(),
                                postalCode = postalCode.trim(),
                                latitude = latitude,
                                longitude = longitude,
                                isDefault = isDefault,
                            )
                            saving = true
                            scope.launch {
                                errorMessage = onSave(newOrUpdated)
                                saving = false
                            }
                        }
                    }
                },
            ) {
                Text(
                    text = if (saving) stringResource(R.string.settings_saving) else stringResource(R.string.address_save),
                    color = VelnoxBrand,
                    fontWeight = FontWeight.Bold,
                )
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(
                    text = stringResource(R.string.common_close),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
    )

    if (showMapPicker) {
        MapPinPickerDialog(
            initialLatitude = latitude,
            initialLongitude = longitude,
            onDismiss = { showMapPicker = false },
            onConfirmWithDetails = { lat, lng, geocoded, autoFill ->
                latitude = lat
                longitude = lng
                if (autoFill && geocoded != null) {
                    if (subDistrict.isBlank() && !geocoded.subDistrict.isNullOrBlank()) {
                        subDistrict = geocoded.subDistrict
                    }
                    if (district.isBlank() && !geocoded.district.isNullOrBlank()) {
                        district = geocoded.district
                    }
                    if (province.isBlank() && !geocoded.province.isNullOrBlank()) {
                        province = geocoded.province
                    }
                    if (postalCode.isBlank() && !geocoded.postalCode.isNullOrBlank()) {
                        postalCode = geocoded.postalCode.filter { it.isDigit() }.take(5)
                    }
                    if (addressLine.isBlank() && !geocoded.addressLine.isNullOrBlank()) {
                        addressLine = geocoded.addressLine
                    }
                }
                showMapPicker = false
            },
        )
    }
}

// ------------------------------------------------------------------ password

enum class PasswordStrength(val labelRes: Int) {
    None(R.string.settings_password_strength_weak),
    Weak(R.string.settings_password_strength_weak),
    Medium(R.string.settings_password_strength_medium),
    Strong(R.string.settings_password_strength_strong),
}

fun calculatePasswordStrength(password: String): PasswordStrength {
    if (password.isEmpty()) return PasswordStrength.None
    var score = 0
    if (password.length >= 8) score++
    if (password.any { it.isDigit() }) score++
    if (password.any { it.isLetter() }) score++
    if (password.any { !it.isLetterOrDigit() } || password.length >= 12) score++
    return when {
        score <= 1 -> PasswordStrength.Weak
        score <= 3 -> PasswordStrength.Medium
        else -> PasswordStrength.Strong
    }
}

@Composable
private fun PasswordPage() {
    val session = LocalSession.current
    val owner = session.state.user?.takeIf { it.accountType == "marketplace" }?.id
    var current by remember(owner) { mutableStateOf("") }
    var next by remember(owner) { mutableStateOf("") }
    var confirm by remember(owner) { mutableStateOf("") }
    var errorMessage by remember(owner) { mutableStateOf<String?>(null) }
    var usable by remember(owner) { mutableStateOf(false) }
    var busy by remember(owner) { mutableStateOf(false) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    LaunchedEffect(owner) { usable = owner != null && session.passwordChangeAvailable() }
    Text(
        text = stringResource(if (usable) R.string.settings_password_reauth else R.string.settings_password_body),
        style = TextXs, color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    if (!usable || owner == null) return
    val valid = current.isNotEmpty() && current.length <= 128 && next.length in 8..128 &&
        next.any { it in 'A'..'Z' || it in 'a'..'z' } && next.any { it in '0'..'9' } && current != next && next == confirm
    Spacer(Modifier.height(12.dp))
    SectionCard {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            LabeledField(label = stringResource(R.string.settings_password_current), value = current,
                placeholder = stringResource(R.string.settings_field_password_placeholder), masked = true,
                onValueChange = { if (!busy) { current = it.take(128); errorMessage = null } })
            LabeledField(label = stringResource(R.string.settings_password_new), value = next,
                placeholder = stringResource(R.string.settings_field_password_placeholder), masked = true,
                onValueChange = { if (!busy) { next = it.take(128); errorMessage = null } })
            LabeledField(label = stringResource(R.string.settings_password_confirm), value = confirm,
                placeholder = stringResource(R.string.settings_field_password_placeholder), masked = true,
                onValueChange = { if (!busy) { confirm = it.take(128); errorMessage = null } })
        }
    }
    if (errorMessage != null) {
        Spacer(Modifier.height(8.dp))
        Text(errorMessage ?: "", style = Text2xs, color = MaterialTheme.colorScheme.error)
    }
    Spacer(Modifier.height(14.dp))
    PrimaryPill(label = stringResource(R.string.settings_save),enabled=valid&&!busy,onClick = {
        if (busy||!valid) return@PrimaryPill
        val old=current;val updated=next;busy=true;errorMessage=null
        scope.launch {
            val result=session.changeMarketplacePassword(owner,old,updated)
            current="";next="";confirm="";busy=false
            if(result is com.velnox.app.core.auth.ApiResult.Error) {
                errorMessage=context.getString(when(result.error){
                    com.velnox.app.core.auth.AuthError.InvalidCredentials -> R.string.settings_password_wrong_current
                    com.velnox.app.core.auth.AuthError.RateLimited -> R.string.login_error_rate_limited
                    else -> R.string.settings_password_unconfirmed
                })
            }
        }
    })
}

// ------------------------------------------------------------------ security

@Composable
private fun SecurityPage() {
    val session=LocalSession.current
    val owner=session.state.user?.takeIf{it.accountType=="marketplace"}?.id
    var summary by remember(owner){mutableStateOf<com.velnox.app.core.auth.MarketplaceSessionSummary?>(null)}
    var current by remember(owner){mutableStateOf("")}
    var busy by remember(owner){mutableStateOf(false)}
    var message by remember(owner){mutableStateOf<String?>(null)}
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    LaunchedEffect(owner){
        if(owner!=null&&session.sessionManagementAvailable()){
            when(val result=session.manageMarketplaceSessions(owner)){
                is com.velnox.app.core.auth.ApiResult.Ok->summary=result.value
                is com.velnox.app.core.auth.ApiResult.Error->message=context.getString(R.string.settings_security_unavailable)
            }
        }
    }
    SectionCard(title=stringResource(R.string.settings_security_two_factor)){
        Text(stringResource(R.string.settings_security_mfa_unavailable),modifier=Modifier.padding(14.dp),style=TextXs,color=MaterialTheme.colorScheme.onSurfaceVariant)
    }
    Spacer(Modifier.height(12.dp))
    SectionCard(title=stringResource(R.string.settings_security_sessions_active_title)){
        val data=summary
        if(data==null){Text(stringResource(R.string.settings_security_unavailable),modifier=Modifier.padding(14.dp),style=TextXs)}
        else {
            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Text(stringResource(R.string.settings_security_current_mobile),style=TextXs)
                Text(stringResource(R.string.settings_security_current_expiry,java.text.DateFormat.getDateTimeInstance().format(java.util.Date.from(java.time.Instant.parse(data.currentExpiresAt)))),style=Text2xs)
                Text(stringResource(R.string.settings_security_web_count,data.webCount),style=TextXs)
                Text(stringResource(R.string.settings_security_mobile_count,data.mobileCount),style=TextXs)
                Text(stringResource(R.string.settings_security_seller_count,data.sellerCount),style=TextXs)
                Text(stringResource(R.string.settings_security_other_count,data.otherCount),style=TextXs)
                if(data.otherCount>0&&owner!=null){
                    LabeledField(label=stringResource(R.string.settings_password_current),value=current,placeholder=stringResource(R.string.settings_field_password_placeholder),masked=true,onValueChange={if(!busy)current=it.take(128)})
                    PrimaryPill(label=stringResource(R.string.settings_security_logout_others),enabled=current.isNotEmpty()&&!busy,onClick={
                        if(busy)return@PrimaryPill
                        val password=current;busy=true;message=null
                        scope.launch{
                            when(val result=session.manageMarketplaceSessions(owner,password)){
                                is com.velnox.app.core.auth.ApiResult.Ok->{summary=result.value;message=context.getString(R.string.settings_security_revoked_count,result.value.revokedCount?:0)}
                                is com.velnox.app.core.auth.ApiResult.Error->{if(result.error!=com.velnox.app.core.auth.AuthError.InvalidCredentials&&result.error!=com.velnox.app.core.auth.AuthError.RateLimited)summary=null;message=context.getString(when(result.error){
                                    com.velnox.app.core.auth.AuthError.InvalidCredentials->R.string.settings_password_wrong_current
                                    com.velnox.app.core.auth.AuthError.RateLimited->R.string.login_error_rate_limited
                                    else->R.string.settings_password_unconfirmed
                                })}
                            }
                            current="";busy=false
                        }
                    })
                }
                Text(stringResource(R.string.settings_security_actual_note),style=Text2xs,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
    message?.let{Spacer(Modifier.height(8.dp));Text(it,style=TextXs)}
}

// --------------------------------------------------------------- help center

private data class FaqItem(
    val id: String,
    val category: String,
    val question: String,
    val answer: String,
)

private val faqArticles = listOf(
    FaqItem(
        id = "faq-1",
        category = "คำสั่งซื้อและการชำระเงิน",
        question = "ชำระเงินผ่าน PromptPay อย่างไร?",
        answer = "สามารถสแกน QR Code PromptPay ที่สร้างขึ้นในหน้าชำระเงินผ่านโมบายแบงก์กิ้งของทุกธนาคาร ยอดเงินจะตัดและระบบจะยืนยันคำสั่งซื้อโดยอัตโนมัติภายใน 1-2 นาที",
    ),
    FaqItem(
        id = "faq-2",
        category = "คำสั่งซื้อและการชำระเงิน",
        question = "สามารถยกเลิกคำสั่งซื้อได้เมื่อไหร่?",
        answer = "คุณสามารถยกเลิกคำสั่งซื้อได้ทันทีเมื่ออยู่ในสถานะ 'รอดำเนินการ' (Pending) หรือ 'กำลังจัดเตรียม' (Processing) ก่อนที่ทางร้านค้าจะเริ่มจัดส่งพัสดุ",
    ),
    FaqItem(
        id = "faq-3",
        category = "การจัดส่งสินค้า",
        question = "ระยะเวลาในการจัดส่งสินค้าใช้เวลากี่วัน?",
        answer = "Standard Delivery ใช้เวลาประมาณ 2-3 วันทำการ, Express Delivery ใช้เวลา 1-2 วันทำการ และ Economy Delivery ใช้เวลา 4-5 วันทำการ",
    ),
    FaqItem(
        id = "faq-4",
        category = "การจัดส่งสินค้า",
        question = "ตรวจสอบสถานะพัสดุได้อย่างไร?",
        answer = "ไปที่แท็บ 'คำสั่งซื้อ' เลือกดูรายละเอียดคำสั่งซื้อที่ต้องการ แล้วแตะปุ่ม 'คัดลอก' หมายเลขพัสดุเพื่อนำไปตรวจสอบบนระบบขนส่ง",
    ),
    FaqItem(
        id = "faq-5",
        category = "การคืนสินค้าและคืนเงิน",
        question = "นโยบายการคืนสินค้าเป็นอย่างไร?",
        answer = "สามารถส่งคำขอคืนสินค้าได้ภายใน 7 วันหลังจากได้รับพัสดุ ในกรณีสินค้าชำรุด เสียหาย หรือไม่ตรงตามรายละเอียดที่ระบุไว้บนแพลตฟอร์ม",
    ),
    FaqItem(
        id = "faq-6",
        category = "การคืนสินค้าและคืนเงิน",
        question = "ระยะเวลาในการคืนเงินใช้เวลากี่วัน?",
        answer = "สำหรับ PromptPay ยอดเงินจะคืนเข้าบัญชีเดิมภายใน 24 ชั่วโมงหลังร้านค้าอนุมัติ สำหรับบัตรเครดิตจะคืนวงเงินภายใน 7-14 วันทำการ",
    ),
)

@Composable
private fun HelpCenterPage() {
    var searchQuery by rememberSaveable { mutableStateOf("") }
    var expandedFaqIds by remember { mutableStateOf(setOf<String>()) }

    Text(
        text = stringResource(R.string.settings_help_center_body),
        style = TextXs,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(10.dp))

    // Search bar (overlay placeholder inside decorationBox so cursor stays at index 0)
    val searchInteraction = remember { MutableInteractionSource() }
    val searchFocused by searchInteraction.collectIsFocusedAsState()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 44.dp)
            .clip(Squircle)
            .background(MaterialTheme.colorScheme.surface)
            .border(
                width = 1.dp,
                color = if (searchFocused) VelnoxBrand else MaterialTheme.colorScheme.outline,
                shape = Squircle,
            )
            .padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = VelnoxIcons.Search,
            contentDescription = null,
            tint = if (searchFocused) VelnoxBrand else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(16.dp),
        )
        Spacer(Modifier.width(8.dp))
        BasicTextField(
            value = searchQuery,
            onValueChange = { searchQuery = it },
            singleLine = true,
            textStyle = MaterialTheme.typography.bodySmall.copy(
                color = MaterialTheme.colorScheme.onSurface,
            ),
            cursorBrush = SolidColor(VelnoxBrand),
            interactionSource = searchInteraction,
            modifier = Modifier.weight(1f),
            decorationBox = { innerTextField ->
                Box(
                    modifier = Modifier.fillMaxWidth(),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    if (searchQuery.isEmpty()) {
                        Text(
                            text = stringResource(R.string.settings_help_search_hint),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    innerTextField()
                }
            },
        )
    }

    Spacer(Modifier.height(12.dp))

    val filteredFaqs = remember(searchQuery) {
        val q = searchQuery.trim().lowercase()
        if (q.isEmpty()) faqArticles
        else faqArticles.filter { it.question.lowercase().contains(q) || it.answer.lowercase().contains(q) || it.category.lowercase().contains(q) }
    }

    if (filteredFaqs.isEmpty()) {
        SectionCard {
            Text(
                text = "ไม่พบหัวข้อคำถามที่ค้นหา",
                style = TextXs,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(16.dp),
            )
        }
    } else {
        SectionCard {
            filteredFaqs.forEachIndexed { index, faq ->
                val isExpanded = expandedFaqIds.contains(faq.id)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .velnoxClickable(role = Role.Button) {
                            expandedFaqIds = if (isExpanded) expandedFaqIds - faq.id else expandedFaqIds + faq.id
                        }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = faq.category,
                                style = Text2xs,
                                color = VelnoxBrand,
                                fontWeight = FontWeight.Medium,
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = faq.question,
                                style = TextXs.copy(fontWeight = FontWeight.SemiBold),
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Icon(
                            imageVector = if (isExpanded) VelnoxIcons.ChevronUp else VelnoxIcons.ChevronDown,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                    AnimatedVisibility(visible = isExpanded) {
                        Column {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                text = faq.answer,
                                style = TextXs,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                lineHeight = MaterialTheme.typography.bodySmall.lineHeight,
                            )
                        }
                    }
                }
                if (index < filteredFaqs.lastIndex) {
                    CardDivider()
                }
            }
        }
    }
}

// ------------------------------------------------------------ contact support

@Composable
private fun ContactSupportPage() {
    val owner=LocalSession.current.state.user?.takeIf{it.accountType=="marketplace"}?.id
    if(owner==null){Text(stringResource(R.string.support_sign_in),style=TextXs);return}
    key(owner){
        val context=LocalContext.current
        val repository=rememberCustomerRepository()
        val scope=rememberCoroutineScope()
        var tickets by remember{mutableStateOf<List<CustomerSupportTicket>?>(null)}
        var category by remember{mutableStateOf("account")}
        var description by remember{mutableStateOf("")}
        var retry by remember{mutableStateOf<Pair<String,String>?>(null)}
        var busy by remember{mutableStateOf(false)}
        var error by remember{mutableStateOf<String?>(null)}
        val categories=linkedMapOf("account" to R.string.support_category_account,"shopping" to R.string.support_category_shopping,"payment" to R.string.support_category_payment,"delivery" to R.string.support_category_delivery,"other" to R.string.support_category_other)
        val states=mapOf("open" to R.string.support_state_open,"acknowledged" to R.string.support_state_acknowledged,"withdrawn" to R.string.support_state_withdrawn,"closed" to R.string.support_state_closed)
        suspend fun load(action:CustomerSupportAction?=null){
            if(busy)return
            busy=true;error=null
            try{when(val r=repository.call{api,token->api.primaryCustomerSupport(token,owner,action)}){
                is CustomerResult.Ok->{tickets=r.value;if(action?.action=="submit"){description="";retry=null}}
                is CustomerResult.Failed->{if(r.error==CustomerError.Unauthorized)tickets=null
                    error=if(r.message=="RATE_LIMITED")context.getString(R.string.support_limit) else r.userMessage(context)}
            }}finally{busy=false}
        }
        LaunchedEffect(owner){load()}
        Text(stringResource(R.string.support_explanation),style=TextXs,color=MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(12.dp))
        SectionCard(title=stringResource(R.string.support_category)){
            categories.forEach{(id,label)->ChoiceRow(label=stringResource(label),selected=category==id,onClick={if(!busy)category=id})}
        }
        Spacer(Modifier.height(12.dp))
        LabeledField(label=stringResource(R.string.support_description),value=description,placeholder=stringResource(R.string.support_description),enabled=!busy,onValueChange={if(it.length<=500)description=it})
        Text(stringResource(R.string.support_privacy_note),style=Text2xs,color=MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(10.dp))
        val text=description.trim()
        val valid=text.codePointCount(0,text.length) in 10..500&&text.none{it.code<32||it.code in 127..159}
        PrimaryPill(label=stringResource(R.string.support_submit),enabled=tickets!=null&&!busy&&valid,modifier=Modifier.fillMaxWidth(),onClick={
            val fingerprint=category+"\n"+text
            val request=retry?.takeIf{it.first==fingerprint}?: (fingerprint to java.util.UUID.randomUUID().toString()).also{retry=it}
            scope.launch{load(CustomerSupportAction("submit",clientId=request.second,category=category,description=text))}
        })
        Spacer(Modifier.height(12.dp))
        SectionCard(title=stringResource(R.string.support_my_tickets)){
            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                TextButton(enabled=!busy,onClick={scope.launch{load()}}){Text(stringResource(R.string.support_refresh))}
                if(busy&&tickets==null)Text(stringResource(R.string.customer_loading),style=TextXs)
                else if(tickets?.isEmpty()==true)Text(stringResource(R.string.support_empty),style=TextXs)
                error?.let{Text(it,style=TextXs,color=MaterialTheme.colorScheme.error)}
                tickets.orEmpty().forEach{ticket->
                    CardDivider()
                    Text(stringResource(categories.getValue(ticket.category))+" · "+stringResource(states.getValue(ticket.state)),fontWeight=FontWeight.Medium,style=TextXs)
                    Text(ticket.description,style=TextXs)
                    Text(ticket.id.take(8)+" · "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date.from(java.time.Instant.parse(ticket.updatedAt))),style=Text2xs,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    ticket.response?.let{Text(stringResource(R.string.support_reply),fontWeight=FontWeight.Medium,style=Text2xs);Text(it,style=TextXs)}
                    if(ticket.state in setOf("open","acknowledged"))TextButton(enabled=!busy,onClick={scope.launch{load(CustomerSupportAction("withdraw",ticketId=ticket.id))}}){Text(stringResource(R.string.support_withdraw))}
                }
            }
        }
    }
}

// --------------------------------------------------------------------- misc

@Composable
private fun TextPage(body: String, icon: androidx.compose.ui.graphics.vector.ImageVector) {
    SectionCard {
        Column(modifier = Modifier.padding(16.dp)) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(20.dp),
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = body,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
        }
    }
}

@Composable
private fun AboutPage() {
    val version = rememberAppVersion()
    Column {
        PageTitle(text = stringResource(R.string.settings_about_title))
        Spacer(Modifier.height(6.dp))
        Text(
            text = stringResource(R.string.settings_about_build, version),
            style = Text2xs,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(14.dp))
        SectionCard {
            Text(
                text = stringResource(R.string.settings_about_body),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(16.dp),
            )
        }
    }
}

/**
 * Velnox-styled single-line text field used inside settings & address forms.
 * Uses [BasicTextField]'s `decorationBox` with a `Box(contentAlignment = Alignment.CenterStart)`
 * overlay so the blinking cursor is always anchored at index 0 over the placeholder.
 */
@Composable
private fun LabeledField(
    label: String,
    value: String,
    placeholder: String,
    onValueChange: (String) -> Unit,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Next,
    masked: Boolean = false,
    enabled: Boolean = true,
    isError: Boolean = false,
) {
    val interactionSource = remember { MutableInteractionSource() }
    val focused by interactionSource.collectIsFocusedAsState()
    val borderColor = when {
        isError -> MaterialTheme.colorScheme.error
        focused -> VelnoxBrand
        else -> MaterialTheme.colorScheme.outline
    }

    Column {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Medium,
            color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(6.dp))
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            enabled = enabled,
            singleLine = true,
            textStyle = MaterialTheme.typography.bodyMedium.copy(
                color = MaterialTheme.colorScheme.onSurface,
            ),
            cursorBrush = SolidColor(VelnoxBrand),
            visualTransformation = if (masked) {
                androidx.compose.ui.text.input.PasswordVisualTransformation()
            } else {
                androidx.compose.ui.text.input.VisualTransformation.None
            },
            keyboardOptions = KeyboardOptions(
                keyboardType = keyboardType,
                imeAction = imeAction,
            ),
            interactionSource = interactionSource,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .graphicsLayer { alpha = if (enabled) 1f else 0.65f }
                .clip(Squircle)
                .background(MaterialTheme.colorScheme.surface)
                .border(1.dp, borderColor, Squircle)
                .padding(horizontal = 12.dp),
            decorationBox = { innerTextField ->
                Box(
                    modifier = Modifier.fillMaxWidth(),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    if (value.isEmpty()) {
                        Text(
                            text = placeholder,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
                            maxLines = 1,
                        )
                    }
                    innerTextField()
                }
            },
        )
    }
}
