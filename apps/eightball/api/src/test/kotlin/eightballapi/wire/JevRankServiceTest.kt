package eightballapi.wire

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class JevRankServiceTest {
    private class CapturingTransport(val body: String) : JevTransport {
        var lastUrl: String? = null
        var lastKey: String? = null
        var lastBody: String? = null

        override fun post(url: String, apiKey: String, jsonBody: String): String {
            lastUrl = url
            lastKey = apiKey
            lastBody = jsonBody
            return body
        }
    }

    @Test
    fun ranksCandidatesByNoulProbabilities() {
        val transport = CapturingTransport(
            """{"model":"jev-1.14.0","answers":{"c0":{"type":"noul","noul":0.91},"c1":{"type":"noul","noul":0.12}}}""",
        )
        val service = JevRankService(transport, "test-key", "jev-1.14.0", "https://api.typesafe.ai")
        val result = service.rankContinuations(
            "Senate leaders near a deal",
            listOf(RankCandidate("a", "House counters the deal"), RankCandidate("b", "Weather turns cold")),
        )
        assertEquals(mapOf("a" to 0.91, "b" to 0.12), result.scores)
        assertEquals("jev-1.14.0", result.model)
        assertEquals("https://api.typesafe.ai/v1/systemone", transport.lastUrl)
        assertEquals("test-key", transport.lastKey)
        val sent = transport.lastBody ?: error("no body captured")
        assertTrue(sent.contains("Senate leaders near a deal"), sent)
        assertTrue(sent.contains("House counters the deal"), sent)
        assertTrue(sent.contains("\"noul\""), sent)
    }

    @Test
    fun missingAnswersAreOmittedNotZero() {
        val transport = CapturingTransport("""{"model":"jev-1.14.0","answers":{"c0":{"type":"noul","noul":0.5}}}""")
        val service = JevRankService(transport, "test-key", "jev-1.14.0", "https://api.typesafe.ai")
        val result = service.rankContinuations(
            "hook",
            listOf(RankCandidate("a", "one"), RankCandidate("b", "two")),
        )
        assertEquals(mapOf("a" to 0.5), result.scores)
    }

    @Test
    fun disabledServiceRejectsRanking() {
        val service = JevRankService(CapturingTransport("{}"), "", "jev-1.14.0", "https://api.typesafe.ai")
        assertEquals(false, service.enabled)
        assertFailsWith<IllegalStateException> {
            service.rankContinuations("hook", listOf(RankCandidate("a", "one")))
        }
    }

    @Test
    fun missingModelFallsBackAndNonNumberScoresAreOmitted() {
        val transport = CapturingTransport("""{"answers":{"c0":{"noul":"high"},"c1":{"noul":0.25}}}""")
        val service = JevRankService(transport, "test-key", "fallback-model", "https://api.typesafe.ai")
        val result = service.rankContinuations(
            "hook",
            listOf(RankCandidate("a", "one"), RankCandidate("b", "two")),
        )
        assertEquals(mapOf("b" to 0.25), result.scores)
        assertEquals("fallback-model", result.model)
    }
}
