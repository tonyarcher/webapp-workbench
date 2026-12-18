package sloan.trading

import sloan.domain.Order
import sloan.domain.TradingError
import sloan.domain.asapExecuteAt
import sloan.domain.defaultFillPriceSource
import sloan.domain.expiresAtForOrder
import sloan.store.GameStore
import sloan.store.NewOrder
import java.util.UUID

data class OrderRequest(
    val symbol: String,
    val side: String,
    val qty: Int,
    val executeAt: Long?,
    val orderType: String,
    val tif: String,
    val limitPrice: Double?,
    val stopPrice: Double?,
    val fillPriceSource: String?,
)

fun placeScheduled(store: GameStore, defaultProvider: String, userId: UUID, req: OrderRequest, now: Long): Order {
    val config = loadConfig(store, userId, defaultProvider)
    val executeAt = resolveExecuteAt(req.symbol, req.executeAt, config.quoteDelayMinutes, now)
    val source = req.fillPriceSource ?: defaultFillPriceSource(req.side)
    val expires = if (req.tif == "DAY") expiresAtForOrder(req.symbol, executeAt) else null
    return store.insertOrder(
        NewOrder(
            symbol = req.symbol,
            side = req.side,
            qty = req.qty,
            executeAt = executeAt,
            createdAt = now,
            orderType = req.orderType,
            tif = req.tif,
            limitPrice = req.limitPrice,
            stopPrice = req.stopPrice,
            expiresAt = expires,
            fillPriceSource = source,
            userId = userId,
        ),
    )
}

private fun resolveExecuteAt(symbol: String, inputAt: Long?, delayMinutes: Int, now: Long): Long {
    if (inputAt == null) return asapExecuteAt(symbol, now, delayMinutes)
    if (inputAt <= now) throw TradingError("Scheduled execution time must be in the future")
    return inputAt
}
