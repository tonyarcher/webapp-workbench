package siloapi.topics

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import siloapi.web.ApiException
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class TopicSignalServiceTest {
    private val repo: UserTopicSignalRepo = mock()
    private val service = TopicSignalService(repo)
    private val userId: UUID = UUID.fromString("11111111-1111-1111-1111-111111111111")
    private val now: Instant = Instant.parse("2026-12-18T12:00:00Z")

    init {
        service.clock = Clock.fixed(now, ZoneOffset.UTC)
    }

    private fun input(volume: String = "more", framing: String = "supportive"): TopicSignalInput =
        TopicSignalInput(topicKey = "word:ocean", label = "Ocean", volume = volume, framing = framing)

    @Test
    fun savesNewSignalAndPrunesWhenAtCap() {
        whenever(repo.findByUserIdAndTopicKey(userId, "word:ocean")).thenReturn(null)
        whenever(repo.countByUserId(userId)).thenReturn(MAX_TOPIC_SIGNALS_PER_USER.toLong())
        val old = UserTopicSignalEntity(userId = userId, topicKey = "word:old")
        whenever(repo.findFirstByUserIdOrderByUpdatedAtAsc(userId)).thenReturn(old)
        whenever(repo.save(any<UserTopicSignalEntity>())).thenAnswer { it.arguments[0] as UserTopicSignalEntity }

        val saved = service.save(userId, input())

        verify(repo).lockUserTopicSignals(userId)
        verify(repo).delete(old)
        assertEquals(now, saved.handledAt)
        assertEquals("more", saved.volume)
        assertEquals("supportive", saved.framing)
    }

    @Test
    fun updatesExistingSignalWithoutPruning() {
        val existing = UserTopicSignalEntity(userId = userId, topicKey = "word:ocean", label = "Old")
        whenever(repo.findByUserIdAndTopicKey(userId, "word:ocean")).thenReturn(existing)
        whenever(repo.save(any<UserTopicSignalEntity>())).thenAnswer { it.arguments[0] as UserTopicSignalEntity }

        val saved = service.save(userId, input("less", "opposing"))

        verify(repo, never()).delete(any())
        assertEquals("Ocean", saved.label)
        assertEquals("less", saved.volume)
        assertEquals("opposing", saved.framing)
    }

    @Test
    fun listsSignalsNewestHandledFirst() {
        val row = UserTopicSignalEntity(userId = userId, topicKey = "word:ocean", label = "Ocean", volume = "more")
        whenever(repo.findByUserIdOrderByHandledAtDesc(userId)).thenReturn(listOf(row))

        val result = service.list(userId)

        assertEquals(1, result.size)
        assertEquals("word:ocean", result.single().topicKey)
    }

    @Test
    fun rejectsInvalidSignalFieldsBeforeSaving() {
        val badKey = input().copy(topicKey = "")
        val longKey = input().copy(topicKey = "k".repeat(256))
        val badLabel = input().copy(label = "")
        val longLabel = input().copy(label = "l".repeat(256))
        val badVolume = input("loud")
        val badFraming = input("more", "sideways")

        for (body in listOf(badKey, longKey, badLabel, longLabel, badVolume, badFraming)) {
            assertFailsWith<ApiException> { service.save(userId, body) }
        }
        verify(repo, never()).save(any<UserTopicSignalEntity>())
    }

    @Test
    fun trimsTopicKeyOnSaveAndClear() {
        whenever(repo.findByUserIdAndTopicKey(userId, "word:ocean")).thenReturn(null)
        whenever(repo.countByUserId(userId)).thenReturn(0)
        whenever(repo.save(any<UserTopicSignalEntity>())).thenAnswer { it.arguments[0] as UserTopicSignalEntity }

        val saved = service.save(userId, input().copy(topicKey = "  word:ocean  "))

        assertEquals("word:ocean", saved.topicKey)
        service.clear(userId, "  word:ocean  ")
        verify(repo).deleteByUserIdAndTopicKey(userId, "word:ocean")
    }

    @Test
    fun clearValidatesTopicKeyAndDeletes() {
        assertFailsWith<ApiException> { service.clear(userId, " ") }
        assertFailsWith<ApiException> { service.clear(userId, "k".repeat(256)) }
        service.clear(userId, "word:ocean")
        verify(repo).deleteByUserIdAndTopicKey(userId, "word:ocean")
    }
}
