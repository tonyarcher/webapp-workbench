package timesupapi.numbers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class NumberParserTest {
    private fun only(sentence: String): ParsedNumber = NumberParser.parse(sentence).single()

    @Test
    fun currencyScalesNormalize() {
        val hit = only("A \$365 billion investment was announced on Tuesday.")
        assertEquals(365_000_000_000.0, hit.value)
        assertEquals("USD", hit.unit)
        assertEquals("\$365 billion", hit.raw)
        assertEquals(1_200_000_000.0, only("1,200 million doses were produced").value)
        assertEquals(2_500_000_000_000.0, only("a €2.5 trillion deal").value)
        assertEquals("EUR", only("a €2.5 trillion deal").unit)
    }

    @Test
    fun percentAndPlainUnits() {
        assertEquals(42.0, only("Rates rose 42% today").value)
        assertEquals("%", only("Rates rose 42% today").unit)
        assertEquals(3.5, only("growth of 3.5 percent was recorded").value)
        assertEquals("year", only("for 5 years the program ran").unit)
    }

    @Test
    fun bareNumbersAreIgnored() {
        assertTrue(NumberParser.parse("In 2026 the council met 12 times").isEmpty())
    }

    @Test
    fun multipleFiguresPerSentenceParseInOrder() {
        val hits = NumberParser.parse("up 42% to \$3 billion this year")
        assertEquals(listOf("%", "USD"), hits.map { it.unit })
        assertEquals(listOf(42.0, 3_000_000_000.0), hits.map { it.value })
    }

    @Test
    fun duplicateFiguresDedupe() {
        val hits = NumberParser.parse("\$5 million here and another \$5 million there")
        assertEquals(1, hits.size)
    }

    @Test
    fun thousandScalingAndOtherUnits() {
        assertEquals(3_000.0, only("3 thousand jobs were created").value)
        assertEquals("point", only("up 5 points this week").unit)
        assertEquals("day", only("for 30 days the program ran").unit)
        assertEquals("USD", only("USD 5 million was pledged").unit)
        assertEquals("GBP", only("a £2 billion deal").unit)
    }
}
