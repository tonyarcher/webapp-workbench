package timesupapi.storage

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.platform.ApiException
import timesupapi.policy.AuditService
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.Optional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class BackupServiceTest {
    @Mock
    lateinit var observations: BackupObservationRepo

    @Mock
    lateinit var drills: DrillRunRepo

    @Mock
    lateinit var audit: AuditService

    private val client: BodyObjectClient = mock()
    private val userId = UUID.randomUUID()
    private val now: Instant = Instant.parse("2026-12-10T12:00:00Z")
    private val service by lazy {
        BackupService(observations, drills, client, audit).also {
            it.clock = Clock.fixed(now, ZoneOffset.UTC)
        }
    }

    @Test
    fun recordObservationStampsAndAuditsBeforeAfter() {
        whenever(observations.findFirstByOrderByRecordedAtDesc()).thenReturn(
            Optional.of(BackupObservationEntity(durationMinutes = 9, ageMinutes = 30, recordedBy = userId)),
        )
        whenever(observations.save(any<BackupObservationEntity>())).thenAnswer {
            it.getArgument<BackupObservationEntity>(0)
        }

        val saved = service.recordObservation(userId, durationMinutes = 12, ageMinutes = 45)

        assertEquals(12, saved.durationMinutes)
        assertEquals(now, saved.recordedAt)
        verify(audit).record(
            eq(userId),
            eq("admin.backup.observe"),
            eq("durationMinutes=9->12 ageMinutes=30->45"),
        )
    }

    @Test
    fun recordObservationRejectsNegatives() {
        assertFailsWith<ApiException> { service.recordObservation(userId, durationMinutes = -1, ageMinutes = 0) }
        assertFailsWith<ApiException> { service.recordObservation(userId, durationMinutes = 1, ageMinutes = -5) }
    }

    @Test
    fun drillRoundTripsScratchObjectAndRecordsSuccess() {
        val store = mutableMapOf<String, ByteArray>()
        whenever(client.put(any<String>(), any<ByteArray>())).thenAnswer { invocation ->
            store[invocation.getArgument<String>(0)] = invocation.getArgument<ByteArray>(1)
            Unit
        }
        whenever(client.get(any<String>())).thenAnswer { store[it.getArgument<String>(0)] }
        whenever(drills.save(any<DrillRunEntity>())).thenAnswer { it.getArgument<DrillRunEntity>(0) }

        val run = service.runDrill(userId)

        assertEquals("success", run.result)
        verify(client).put(any<String>(), any())
        verify(client).delete(any<String>())
        verify(audit).record(eq(userId), eq("admin.backup.drill"), eq("result=success"))
    }

    @Test
    fun drillRecordsFailureWhenObjectMissing() {
        whenever(client.get(any<String>())).thenReturn(null)
        whenever(drills.save(any<DrillRunEntity>())).thenAnswer { it.getArgument<DrillRunEntity>(0) }

        val run = service.runDrill(userId)

        assertEquals("failure", run.result)
        assertTrue(run.detail!!.contains("round-trip"))
    }

    @Test
    fun drillUsesScratchPrefixAndCleansUpWhenReadThrows() {
        val store = mutableMapOf<String, ByteArray>()
        whenever(client.get(any<String>())).thenThrow(IllegalStateException("read exploded"))
        whenever(drills.save(any<DrillRunEntity>())).thenAnswer { it.getArgument<DrillRunEntity>(0) }

        val run = service.runDrill(userId)

        assertEquals("failure", run.result)
        val captor = org.mockito.kotlin.argumentCaptor<String>()
        verify(client).put(captor.capture(), any())
        assertTrue(captor.firstValue.startsWith("drill/"))
        verify(client).delete(eq(captor.firstValue))
    }

    @Test
    fun drillRethrowsErrorsWithoutRecording() {
        whenever(client.put(any<String>(), any())).thenThrow(AssertionError("boom"))

        assertFailsWith<AssertionError> { service.runDrill(userId) }

        verify(audit, never()).record(any(), any(), any())
        verify(drills, never()).save(any<DrillRunEntity>())
    }

    @Test
    fun latestDurationMinutesNullWhenUnrecorded() {
        whenever(observations.findFirstByOrderByRecordedAtDesc()).thenReturn(Optional.empty())
        assertEquals(null, service.latestDurationMinutes())
    }

    @Test
    fun firstObservationAuditsNoneBeforeValues() {
        whenever(observations.findFirstByOrderByRecordedAtDesc()).thenReturn(Optional.empty())
        whenever(observations.save(any<BackupObservationEntity>())).thenAnswer {
            it.getArgument<BackupObservationEntity>(0)
        }

        service.recordObservation(userId, durationMinutes = 12, ageMinutes = 45)

        verify(audit).record(
            eq(userId),
            eq("admin.backup.observe"),
            eq("durationMinutes=none->12 ageMinutes=none->45"),
        )
    }

    @Test
    fun drillRecordsMismatchWhenBytesDiffer() {
        whenever(client.get(any<String>())).thenReturn(byteArrayOf(9, 9, 9))
        whenever(drills.save(any<DrillRunEntity>())).thenAnswer { it.getArgument<DrillRunEntity>(0) }

        val run = service.runDrill(userId)

        assertEquals("failure", run.result)
        assertTrue(run.detail!!.contains("round-trip mismatch"))
    }
}
