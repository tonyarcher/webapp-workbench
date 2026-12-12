package timesupapi.jobs

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.interests.InterestDecayJob
import timesupapi.interests.ResolutionJob
import timesupapi.interests.TopicSensorJob
import timesupapi.platform.ApiException
import timesupapi.policy.AuditPruner
import timesupapi.policy.AuditService
import timesupapi.storage.BodyOffloadService
import timesupapi.storage.BodyPurgeService
import timesupapi.storage.ExcerptOffloadService
import timesupapi.usage.UsagePruner
import java.util.Optional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

@ExtendWith(MockitoExtension::class)
class AdminJobsServiceTest {
    @Mock
    lateinit var repo: JobStatusRepo

    @Mock
    lateinit var recorder: JobRunRecorder

    @Mock
    lateinit var audit: AuditService

    private val sensors: TopicSensorJob = mock()
    private val decay: InterestDecayJob = mock()
    private val auditPruner: AuditPruner = mock()
    private val usagePruner: UsagePruner = mock()
    private val purge: BodyPurgeService = mock()
    private val bodyOffload: BodyOffloadService = mock()
    private val excerptOffload: ExcerptOffloadService = mock()
    private val resolution: ResolutionJob = mock()
    private val service by lazy {
        AdminJobsService(
            repo, recorder, audit, sensors, decay, auditPruner, usagePruner, purge, bodyOffload,
            excerptOffload, resolution,
        )
    }
    private val userId = UUID.randomUUID()

    private fun stubStateRows() {
        val paused = JobStatusEntity(jobId = "feed-poller", paused = true)
        val failing = JobStatusEntity(jobId = "resolution", lastResult = "failure", consecutiveFailures = 2)
        val ok = JobStatusEntity(
            jobId = "usage-prune",
            lastResult = "success",
            lastFinishedAt = java.time.Instant.parse("2026-12-10T00:00:00Z"),
            lastDurationMs = 42,
        )
        whenever(repo.findById(any<String>())).thenAnswer { invocation ->
            Optional.ofNullable(
                when (invocation.getArgument<String>(0)) {
                    "feed-poller" -> paused
                    "resolution" -> failing
                    "usage-prune" -> ok
                    else -> null
                },
            )
        }
    }

    @Test
    fun listProjectsPersistedStates() {
        stubStateRows()

        val byId = service.list().associateBy { it.jobId }

        assertEquals("paused", byId.getValue("feed-poller").state)
        assertEquals("failing", byId.getValue("resolution").state)
        assertEquals(2, byId.getValue("resolution").consecutiveFailures)
        assertEquals("ok", byId.getValue("usage-prune").state)
        assertEquals("never-run", byId.getValue("weekly-picks").state)
    }

    @Test
    fun unknownJobPauseIs404() {
        assertFailsWith<ApiException> { service.setPaused(userId, "nope", true) }
    }

    @Test
    fun runNowUnavailableJobIs404() {
        assertFailsWith<ApiException> { service.runNow(userId, "feed-poller") }
    }

    @Test
    fun runNowDelegatesRecordsAndAudits() {
        whenever(sensors.tick()).thenReturn(3)
        whenever(recorder.run(any<String>(), any<Boolean>(), any())).thenAnswer { invocation ->
            invocation.getArgument<() -> Unit>(2).invoke()
        }

        val affected = service.runNow(userId, "topic-sensors")

        assertEquals(3, affected)
        verify(audit).record(eq(userId), eq("admin.jobs.runNow"), eq("job=topic-sensors count=3"))
    }

    @Test
    fun runNowDispatchesEveryAvailableJob() {
        whenever(recorder.run(any<String>(), any<Boolean>(), any())).thenAnswer { invocation ->
            invocation.getArgument<() -> Unit>(2).invoke()
        }
        whenever(sensors.tick()).thenReturn(1)
        whenever(decay.tick()).thenReturn(2)
        whenever(auditPruner.prune()).thenReturn(3)
        whenever(usagePruner.prune()).thenReturn(4)
        whenever(purge.purgeOld()).thenReturn(5)
        whenever(bodyOffload.runBatch()).thenReturn(6)
        whenever(excerptOffload.runBatchNow()).thenReturn(7)
        whenever(resolution.tick()).thenReturn(8)

        assertEquals(1, service.runNow(userId, "topic-sensors"))
        assertEquals(2, service.runNow(userId, "interest-decay"))
        assertEquals(3, service.runNow(userId, "audit-prune"))
        assertEquals(4, service.runNow(userId, "usage-prune"))
        assertEquals(5, service.runNow(userId, "body-purge"))
        assertEquals(6, service.runNow(userId, "body-offload"))
        assertEquals(7, service.runNow(userId, "excerpt-offload"))
        assertEquals(8, service.runNow(userId, "resolution"))
    }

    @Test
    fun setPausedAuditsPauseAndResume() {
        service.setPaused(userId, "feed-poller", true)
        service.setPaused(userId, "feed-poller", false)

        verify(recorder).setPaused("feed-poller", true)
        verify(recorder).setPaused("feed-poller", false)
        verify(audit).record(eq(userId), eq("admin.jobs.pause"), eq("job=feed-poller"))
        verify(audit).record(eq(userId), eq("admin.jobs.resume"), eq("job=feed-poller"))
    }
}
