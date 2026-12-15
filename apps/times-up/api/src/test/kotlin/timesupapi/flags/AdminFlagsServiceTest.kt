package timesupapi.flags

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.interests.InterestFlagsService
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import timesupapi.policy.ConnectorAuditRepo
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

@ExtendWith(MockitoExtension::class)
class AdminFlagsServiceTest {
    @Mock lateinit var store: OperatorSettingStore

    @Mock lateinit var auditRows: ConnectorAuditRepo

    @Mock lateinit var audit: AuditService

    private val service by lazy { AdminFlagsService(store, auditRows, audit) }
    private val userId = UUID.randomUUID()

    @Test
    fun listReportsEnvSourceWithoutOverrides() {
        whenever(store.override(any<String>())).thenReturn(null)

        val rows = service.list()

        val imports = rows.single { it.key == "interests.maxImportsPerDay" }
        assertEquals("env", imports.source)
        assertEquals(true, imports.hotReloadable)
        val purge = rows.single { it.key == "storage.purgeAfterDays" }
        assertEquals(false, purge.hotReloadable)
        assertEquals(null, purge.stagedValue)
    }

    @Test
    fun listReportsOverrideAndStagedSources() {
        whenever(store.override(any<String>())).thenReturn(null)
        whenever(store.override("interests.importEnabled")).thenReturn("false")
        whenever(store.override("storage.purgeAfterDays")).thenReturn("90")

        val rows = service.list()

        val imports = rows.single { it.key == "interests.importEnabled" }
        assertEquals("false", imports.currentValue)
        assertEquals("override", imports.source)
        val purge = rows.single { it.key == "storage.purgeAfterDays" }
        assertEquals("staged", purge.source)
        assertEquals("90", purge.stagedValue)
    }

    @Test
    fun previewValidatesBoundsAndDryRunsAuditRetention() {
        whenever(auditRows.countByCreatedAtBefore(any<Instant>())).thenReturn(12L)

        assertFailsWith<ApiException> { service.preview("interests.maxImportsPerDay", "-1") }
        assertFailsWith<ApiException> { service.preview("interests.maxImportsPerDay", "abc") }
        assertFailsWith<ApiException> { service.preview("interests.importEnabled", "yes") }
        assertFailsWith<ApiException> { service.preview("nope.key", "1") }

        val retention = service.preview("audit.retentionDays", "30")

        assertEquals(12L, retention.dryRunCount)
        assertEquals(true, retention.effect.contains("12"))
        val staged = service.preview("storage.purgeAfterDays", "90")

        assertEquals(true, staged.effect.contains("Staged only"))
        assertEquals(null, staged.dryRunCount)
    }

    @Test
    fun applyRequiresTokenThenAuditsBeforeAfter() {
        whenever(store.override("interests.maxImportsPerDay")).thenReturn("missing")
        whenever(store.override("interests.maxImportsPerDay")).thenReturn(null)
        val preview = service.preview("interests.maxImportsPerDay", "5")

        assertFailsWith<ApiException> { service.apply(userId, "interests.maxImportsPerDay", "5", "bad") }
        verify(store, never()).saveOverride(any<String>(), any<String>(), any<UUID>())

        val applied = service.apply(userId, "interests.maxImportsPerDay", "5", preview.confirmToken)

        assertEquals("5", applied.currentValue)
        assertEquals("override", applied.source)
        verify(store).saveOverride(eq("interests.maxImportsPerDay"), eq("5"), eq(userId))
        verify(audit).record(eq(userId), eq("admin.flags.set"), eq("key=interests.maxImportsPerDay 20->5"))
    }

    @Test
    fun revertDeletesOverrideAndAudits() {
        whenever(store.override("interests.importEnabled")).thenReturn("false")

        val reverted = service.revert(userId, "interests.importEnabled")

        assertEquals("env", reverted.source)
        verify(store).deleteOverride(eq("interests.importEnabled"))
        verify(audit).record(eq(userId), eq("admin.flags.revert"), eq("key=interests.importEnabled false->true"))
    }

    @Test
    fun previewValidationBranches() {
        // Blank and null values are required-field failures.
        assertFailsWith<ApiException> { service.preview("interests.importEnabled", "  ") }
        assertFailsWith<ApiException> { service.preview("interests.importEnabled", null) }
        // Bool normalization accepts case-insensitive true/false with padding.
        assertEquals("true", service.preview("interests.importEnabled", " TRUE ").value)
        assertEquals("false", service.preview("interests.importEnabled", "False").value)
        // Int at both bounds and just outside the upper bound.
        assertEquals("0", service.preview("interests.maxImportsPerDay", "0").value)
        assertEquals("1000", service.preview("interests.maxImportsPerDay", "1000").value)
        assertFailsWith<ApiException> { service.preview("interests.maxImportsPerDay", "100000") }
        assertEquals("1", service.preview("audit.retentionDays", "1").value)
        assertEquals("3650", service.preview("audit.retentionDays", "3650").value)
        assertFailsWith<ApiException> { service.preview("audit.retentionDays", "3651") }
        assertFailsWith<ApiException> { service.preview("audit.retentionDays", "0") }
        // Null confirmation token is a mismatch, same as a wrong one.
        assertFailsWith<ApiException> { service.apply(userId, "interests.importEnabled", "true", null) }
    }

    @Test
    fun secretShapedKeysAreRejectedByTheRegistryGuard() {
        assertFailsWith<ApiException> { requireRegistrable("storage.api_key") }
        assertFailsWith<ApiException> { requireRegistrable("auth.password") }
        SETTING_SPECS.forEach { requireRegistrable(it.key) }
    }

    @Test
    fun interestFlagsPreferOverridesOverEnv() {
        whenever(store.override(any<String>())).thenReturn(null)
        whenever(store.override("interests.importEnabled")).thenReturn("false")
        whenever(store.override("interests.maxImportsPerDay")).thenReturn("7")
        val flags = InterestFlagsService(store).flags()

        assertEquals(false, flags.importEnabled)
        assertEquals(7, flags.maxImportsPerDay)
        assertEquals(true, flags.resolutionEnabled)
    }
}
