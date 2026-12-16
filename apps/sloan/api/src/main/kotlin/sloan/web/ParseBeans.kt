package sloan.web

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import sloan.ai.AiConfig
import sloan.ai.DecisionBackend
import sloan.ai.aiConfigFromEnv
import sloan.parse.OrderParseProvider

/**
 * Decision-model wiring for the natural-language order parser. The TypeSafe
 * key arrives only via TYPESAFE_API_KEY in the untracked deploy/.env; nothing
 * here ever logs or exposes it.
 */
@Configuration
class ParseBeans {
    @Bean
    fun parseAiConfig(): AiConfig = aiConfigFromEnv()

    @Bean
    fun orderParseProvider(config: AiConfig): OrderParseProvider = OrderParseProvider(DecisionBackend(config))
}
