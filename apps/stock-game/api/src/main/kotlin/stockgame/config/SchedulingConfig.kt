package stockgame.config

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler

/** Single-thread scheduler with virtual threads enabled. Boot swaps in an
 * unbounded virtual-thread scheduler otherwise. */
@Configuration
class SchedulingConfig {
    @Bean
    fun taskScheduler(): ThreadPoolTaskScheduler = ThreadPoolTaskScheduler().apply {
        poolSize = 1
        setThreadNamePrefix("scheduling-")
        setRemoveOnCancelPolicy(true)
    }
}
