package sloan.config

import org.springframework.beans.factory.ObjectProvider
import org.springframework.boot.autoconfigure.condition.ConditionalOnBean
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import sloan.domain.ProviderError
import sloan.provider.CachedProvider
import sloan.provider.PriceProvider
import sloan.provider.YahooProvider
import sloan.settingsFromEnv
import sloan.store.BarCache
import sloan.store.GameStore
import sloan.trading.AccountService
import sloan.trading.TradingService
import java.time.Clock

@Configuration
class ProviderConfig {
    @Bean
    fun priceProvider(cache: ObjectProvider<BarCache>): PriceProvider {
        val settings = settingsFromEnv(System.getenv())
        val raw =
            when (settings.provider) {
                "yahoo" -> YahooProvider()
                else -> throw ProviderError("Unknown PRICE_PROVIDER: ${settings.provider}")
            }
        val bars = cache.ifAvailable ?: return raw
        return CachedProvider(raw, bars, settings.quoteTtlMs)
    }

    @Bean
    @ConditionalOnBean(GameStore::class)
    fun tradingService(store: GameStore, provider: PriceProvider, clock: Clock): TradingService {
        val settings = settingsFromEnv(System.getenv())
        return TradingService(store, provider, clock, settings.provider)
    }

    @Bean
    @ConditionalOnBean(GameStore::class)
    fun accountService(store: GameStore, provider: PriceProvider, clock: Clock): AccountService {
        val settings = settingsFromEnv(System.getenv())
        return AccountService(store, provider, clock, settings.provider)
    }
}
