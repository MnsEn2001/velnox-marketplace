package com.velnox.app.feature.profile

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.velnox.app.core.customer.AddressInput
import com.velnox.app.core.customer.CustomerAddress
import com.velnox.app.core.customer.CustomerRepository
import com.velnox.app.core.customer.CustomerResult
import com.velnox.app.core.customer.LoadStatus

/**
 * A user's shipping/delivery address, as stored on the server.
 *
 * Carries full standardized e-commerce fields including [label] (Home/Office/Other),
 * [addressLine2] (building/floor/unit), and map pin coordinates ([latitude], [longitude]).
 */
data class UserAddress(
    val id: String,
    val recipientName: String,
    val phone: String,
    val addressLine: String,
    val subDistrict: String,
    val district: String,
    val province: String,
    val postalCode: String,
    val isDefault: Boolean = false,
    val label: String? = null,
    val addressLine2: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
) {
    /** Non-empty parts only: the server does not require sub-district or district. */
    val fullAddressText: String
        get() = listOf(
            addressLine,
            addressLine2.orEmpty(),
            if (subDistrict.isBlank()) "" else "แขวง$subDistrict",
            if (district.isBlank()) "" else "เขต$district",
            province,
            postalCode,
        ).filter { it.isNotBlank() }.joinToString(" ")

    val shortSummary: String
        get() = "$recipientName · $phone\n$fullAddressText"
}

fun CustomerAddress.toUserAddress(): UserAddress = UserAddress(
    id = id,
    recipientName = recipientName,
    phone = phone,
    addressLine = addressLine,
    subDistrict = subDistrict,
    district = district,
    province = province,
    postalCode = postalCode,
    isDefault = isDefault,
    label = label,
    addressLine2 = addressLine2,
    latitude = latitude,
    longitude = longitude,
)

fun UserAddress.toInput(): AddressInput = AddressInput(
    label = label,
    recipientName = recipientName,
    phone = phone,
    addressLine = addressLine,
    addressLine2 = addressLine2,
    subDistrict = subDistrict,
    district = district,
    province = province,
    postalCode = postalCode,
    latitude = latitude,
    longitude = longitude,
    isDefault = isDefault,
)

/**
 * The signed-in user's address book, shared by Settings, Profile and Checkout.
 *
 * It is a mirror of `GET /api/customer/addresses` and nothing else: it starts
 * empty, every change goes to the server first, and the list shown afterwards is
 * the server's. [clear] drops it when the session ends so one account's
 * addresses are never visible to the next.
 */
object AddressBookState {
    private val rows = mutableStateListOf<UserAddress>()
    private var storedStatus by mutableStateOf(LoadStatus.Idle)
    private var boundOwner by mutableStateOf<String?>(null)
    private var ownerScope: (() -> String?)? = null
    private var generation = 0L

    // Hide old data synchronously when the session changes, even before the
    // root LaunchedEffect has cleared and loaded the replacement account.
    private fun visible(): Boolean = ownerScope?.let { boundOwner != null && it() == boundOwner } ?: true
    val addresses: List<UserAddress> get() = if (visible()) rows else emptyList()
    val status: LoadStatus get() = if (visible()) storedStatus else LoadStatus.Idle
    val defaultAddress: UserAddress?
        get() = addresses.firstOrNull { it.isDefault } ?: addresses.firstOrNull()

    internal fun configureOwnerScope(current: (() -> String?)?) {
        ownerScope = current
        clear()
    }

    private suspend fun begin(repository: CustomerRepository, expectedOwner: String?): Pair<CustomerRepository.AccountFence,Long>? {
        val lifetime = generation
        val fence = repository.captureFence(expectedOwner, ownerScope != null) ?: return null
        if (!repository.isCurrent(fence) || lifetime != generation) return null
        if (ownerScope != null && boundOwner != expectedOwner) {
            rows.clear()
            storedStatus = LoadStatus.Idle
            boundOwner = expectedOwner
        }
        return fence to lifetime
    }

    private suspend fun stillCurrent(repository: CustomerRepository, fence: CustomerRepository.AccountFence, lifetime: Long): Boolean =
        repository.isCurrent(fence) && lifetime == generation && visible()

    private fun stale() = CustomerResult.Failed(com.velnox.app.core.customer.CustomerError.Unauthorized)

    /** Replace the list with the server's, only for the same account and lifetime. */
    suspend fun load(repository: CustomerRepository, expectedOwner: String? = ownerScope?.invoke()): CustomerResult<Unit> {
        val (fence, lifetime) = begin(repository, expectedOwner) ?: return stale()
        return loadScoped(repository, fence, lifetime)
    }

    private suspend fun loadScoped(repository: CustomerRepository, fence: CustomerRepository.AccountFence, lifetime: Long): CustomerResult<Unit> {
        if (!stillCurrent(repository, fence, lifetime)) return stale()
        storedStatus = LoadStatus.Loading
        val result = repository.callScoped(fence) { api, token -> api.addresses(token) }
        if (!stillCurrent(repository, fence, lifetime)) return stale()
        return when (result) {
            is CustomerResult.Ok -> {
                replaceAll(result.value.map { it.toUserAddress() })
                storedStatus = LoadStatus.Ready
                CustomerResult.Ok(Unit)
            }
            is CustomerResult.Failed -> {
                storedStatus = LoadStatus.Failed
                result
            }
        }
    }

    /** Create/edit then reload using exactly the same bearer and owner. */
    suspend fun save(
        repository: CustomerRepository,
        address: UserAddress,
        existing: Boolean,
        expectedOwner: String? = ownerScope?.invoke(),
    ): CustomerResult<Unit> {
        val (fence, lifetime) = begin(repository, expectedOwner) ?: return stale()
        val saved = repository.callScoped(fence) { api, token ->
            api.saveAddress(token, address.id.takeIf { existing }, address.toInput())
        }
        if (!stillCurrent(repository, fence, lifetime)) return stale()
        if (saved is CustomerResult.Failed) return saved
        return loadScoped(repository, fence, lifetime)
    }

    suspend fun setDefault(repository: CustomerRepository, address: UserAddress, expectedOwner: String? = ownerScope?.invoke()): CustomerResult<Unit> =
        save(repository, address.copy(isDefault = true), existing = true, expectedOwner = expectedOwner)

    suspend fun delete(repository: CustomerRepository, id: String, expectedOwner: String? = ownerScope?.invoke()): CustomerResult<Unit> {
        val (fence, lifetime) = begin(repository, expectedOwner) ?: return stale()
        val deleted = repository.callScoped(fence) { api, token -> api.deleteAddress(token, id) }
        if (!stillCurrent(repository, fence, lifetime)) return stale()
        if (deleted is CustomerResult.Failed) return deleted
        return loadScoped(repository, fence, lifetime)
    }

    fun clear() {
        generation++
        rows.clear()
        storedStatus = LoadStatus.Idle
        boundOwner = null
    }

    /** Test seam: put the book into a known state without the network. */
    fun reset(initial: List<UserAddress> = emptyList()) {
        clear()
        boundOwner = ownerScope?.invoke()
        replaceAll(initial)
        storedStatus = if (initial.isEmpty()) LoadStatus.Idle else LoadStatus.Ready
    }

    private fun replaceAll(items: List<UserAddress>) {
        rows.clear()
        rows.addAll(items)
    }
}

/** Standard address tag values stored in [UserAddress.label]. */
object AddressTags {
    const val HOME = "Home"
    const val OFFICE = "Office"
    const val OTHER = "Other"
}

/** Validation outcome for the standardized e-commerce address form. */
sealed interface AddressValidationResult {
    data object Valid : AddressValidationResult
    data object MissingRequired : AddressValidationResult
    data object InvalidPhone : AddressValidationResult
    data object InvalidPostalCode : AddressValidationResult
}

/** Pure validator for standardized Thai/international address fields. */
object AddressFormValidator {
    private val POSTAL_REGEX = Regex("^\\d{5}$")

    /** Extracts only numeric digits from a user-entered phone string. */
    fun normalizePhone(raw: String): String = raw.filter { it.isDigit() }

    /** True when the phone number has exactly 10 numeric digits starting with 0. */
    fun isValidPhone(raw: String): Boolean {
        val digits = normalizePhone(raw)
        return digits.length == 10 && digits.startsWith("0")
    }

    /** True when the postal code is exactly 5 digits. */
    fun isValidPostalCode(raw: String): Boolean = POSTAL_REGEX.matches(raw.trim())

    fun validate(
        recipientName: String,
        phone: String,
        addressLine: String,
        province: String,
        postalCode: String,
    ): AddressValidationResult = when {
        recipientName.isBlank() || addressLine.isBlank() || province.isBlank() ->
            AddressValidationResult.MissingRequired
        !isValidPhone(phone) ->
            AddressValidationResult.InvalidPhone
        !isValidPostalCode(postalCode) ->
            AddressValidationResult.InvalidPostalCode
        else -> AddressValidationResult.Valid
    }
}
