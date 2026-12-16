package sloan.provider

import sloan.domain.Bar
import sloan.domain.Quote
import sloan.domain.SymbolHit

interface PriceProvider {
    val id: String

    fun getQuote(symbol: String): Quote

    fun getBars(symbol: String, interval: String, from: Long, to: Long): List<Bar>

    fun search(query: String): List<SymbolHit>
}
