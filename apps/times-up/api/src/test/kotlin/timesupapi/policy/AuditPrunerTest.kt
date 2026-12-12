package timesupapi.policy

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.assertEquals

@ExtendWith(MockitoExtension::class)
class AuditPrunerTest {
    @Mock
    lateinit var repo: ConnectorAuditRepo

    private val now: Instant = Instant.parse("2026-12-10T12:00:00Z")
    private val pruner by lazy {
        AuditPruner(repo).also { it.clock = Clock.fixed(now, ZoneOffset.UTC) }
    }

    @Test
    fun pruneDeletesRowsOlderThanRetention() {
        whenever(repo.deleteOlderThan(any())).thenReturn(7)

        val removed = pruner.prune()

        assertEquals(7, removed)
        verify(repo).deleteOlderThan(now.minusSeconds(180L * 86_400L))
    }
}
