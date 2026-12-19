package siloapi.stats

import org.junit.jupiter.api.Test
import org.mockito.kotlin.doThrow
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify

class SiloStatsStartupTest {
    @Test
    fun `logs startup summary`() {
        val service: SiloStatsService = mock()
        val startup = SiloStatsStartup(service)

        startup.onReady()

        verify(service).logSummary("startup")
    }

    @Test
    fun `swallows startup failures`() {
        val service: SiloStatsService = mock()
        doThrow(RuntimeException("boom")).`when`(service).logSummary("startup")
        val startup = SiloStatsStartup(service)

        startup.onReady()
    }
}
