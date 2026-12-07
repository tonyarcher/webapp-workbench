package timesupapi.platform

import java.util.concurrent.ScheduledThreadPoolExecutor
import kotlin.test.Test
import kotlin.test.assertEquals

class SchedulingConfigTest {
    @Test
    fun staysSingleThreaded() {
        val scheduler = SchedulingConfig().taskScheduler()
        scheduler.afterPropertiesSet()
        try {
            val executor = scheduler.scheduledExecutor as ScheduledThreadPoolExecutor
            assertEquals(1, executor.corePoolSize)
            assertEquals("scheduling-", scheduler.threadNamePrefix)
        } finally {
            scheduler.destroy()
        }
    }
}
