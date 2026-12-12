package timesupapi.interests

import kotlin.test.Test
import kotlin.test.assertEquals

class CorroborationBoostTest {
    private val boost = CorroborationBoost()

    private fun input(cluster: Int, cross: Int, growth: Double) = CorroborationInput("a1", cluster, cross, growth)

    @Test
    fun crossPostReasonAndWeight() {
        val result = boost.boost(listOf(input(cluster = 3, cross = 2, growth = 0.0))).single()
        assertEquals(0.24, result.boost, 1e-9)
        assertEquals("corroborated by 2 sources", result.reason)
    }

    @Test
    fun developingStoryReason() {
        val result = boost.boost(listOf(input(cluster = 1, cross = 1, growth = 0.8))).single()
        assertEquals("developing story", result.reason)
    }

    @Test
    fun clusterReasonAndSingleSource() {
        val clustered = boost.boost(listOf(input(cluster = 4, cross = 1, growth = 0.0))).single()
        assertEquals("cluster of 4", clustered.reason)
        val single = boost.boost(listOf(input(cluster = 1, cross = 1, growth = 0.0))).single()
        assertEquals("single source", single.reason)
        assertEquals(0.1, single.boost, 1e-9)
    }

    @Test
    fun boostIsCappedAndNeverNegative() {
        val huge = boost.boost(listOf(input(cluster = 100, cross = 50, growth = 5.0))).single()
        assertEquals(0.3, huge.boost, 1e-9)
        val degenerate = boost.boost(listOf(input(cluster = 0, cross = 0, growth = -1.0))).single()
        assertEquals(0.0, degenerate.boost, 1e-9)
    }
}
