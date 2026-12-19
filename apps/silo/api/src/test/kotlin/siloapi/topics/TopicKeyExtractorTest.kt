package siloapi.topics

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class TopicKeyExtractorTest {
    @Test
    fun derivesWordAndPhraseKeysFromTitle() {
        val keys = TopicKeyExtractor.keys("Senate leaders near a funding deal")
        assertTrue("word:senate" in keys)
        assertTrue("phrase:funding deal" in keys)
        assertEquals(keys.distinct(), keys)
    }

    @Test
    fun skipsStopwordsAndShortTokens() {
        val keys = TopicKeyExtractor.keys("The news said a new deal")
        assertTrue(keys.none { it.contains("news") || it.contains("said") || it.contains("new") })
    }

    @Test
    fun boundsKeysPerArticleAndLeadsWithPhrases() {
        val title = (1..20).joinToString(" ") { "topic$it" }
        val keys = TopicKeyExtractor.keys(title)
        assertEquals(12, keys.size)
        assertTrue(keys.first().startsWith("phrase:"))
    }

    @Test
    fun handlesBlankTitle() {
        assertEquals(emptyList(), TopicKeyExtractor.keys(null))
        assertEquals(emptyList(), TopicKeyExtractor.keys("   "))
    }

    @Test
    fun labelsKeysReadably() {
        assertEquals("Funding deal", TopicKeyExtractor.labelOf("phrase:funding deal"))
        assertEquals("Inflation", TopicKeyExtractor.labelOf("word:inflation"))
        assertEquals(120, TopicKeyExtractor.labelOf("word:" + "x".repeat(200)).length)
    }
}
