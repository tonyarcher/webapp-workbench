package timesupapi.policy

import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import java.util.Optional
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class SourcePolicyServiceTest {
    private val repo: SourcePolicyRepo = mock()
    private val service = SourcePolicyService(repo)
    private val userId: UUID = UUID.randomUUID()

    private fun row(denied: String = "", allowed: String = "", paused: String = "") =
        SourcePolicyEntity(userId = userId, deniedHosts = denied, allowedHosts = allowed, pausedKinds = paused)

    @Test
    fun noPolicyAllowsEverythingAndReadsEmpty() {
        whenever(repo.findById(userId)).thenReturn(Optional.empty())
        service.checkFollow(userId, "rss", "example.com")
        val json = service.policyFor(userId)
        assertEquals(emptyList<String>(), json.deniedHosts)
        assertEquals(emptyList<String>(), json.pausedKinds)
    }

    @Test
    fun pausedKindRejected() {
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(paused = "reddit,youtube")))
        val err = assertFailsWith<ApiException> { service.checkFollow(userId, "reddit", "www.reddit.com") }
        assertEquals(HttpStatus.FORBIDDEN, err.status)
        assertTrue(err.message!!.contains("reddit"))
        service.checkFollow(userId, "rss", "example.com")
    }

    @Test
    fun deniedHostMatchesSubdomainsButNotLookalikes() {
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(denied = "example.com")))
        assertFailsWith<ApiException> { service.checkFollow(userId, "rss", "example.com") }
        assertFailsWith<ApiException> { service.checkFollow(userId, "rss", "sub.example.com") }
        service.checkFollow(userId, "rss", "notexample.com")
        service.checkFollow(userId, "rss", "example.com.evil.io")
    }

    @Test
    fun allowlistRestrictsWhenNonEmpty() {
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(allowed = "good.example")))
        service.checkFollow(userId, "rss", "good.example")
        service.checkFollow(userId, "rss", "www.good.example")
        assertFailsWith<ApiException> { service.checkFollow(userId, "rss", "other.example") }
    }

    @Test
    fun kindOnlyCheckSkipsHostRules() {
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(denied = "example.com", allowed = "only.example")))
        service.checkFollow(userId, "atprotocol", null)
    }

    @Test
    fun updateNormalizesAndPersists() {
        whenever(repo.findById(userId)).thenReturn(Optional.empty())
        whenever(repo.save(any<SourcePolicyEntity>())).thenAnswer { inv -> inv.arguments[0] }
        val json = service.update(
            userId,
            denied = listOf(" HTTPS://Bad.Example/path ", ".Ads.example.com."),
            allowed = listOf("good.example, other.example"),
            paused = listOf(" Reddit ", "YOUTUBE", "reddit"),
        )
        val captor = argumentCaptor<SourcePolicyEntity>()
        verify(repo).save(captor.capture())
        assertEquals("bad.example,ads.example.com", captor.firstValue.deniedHosts)
        assertEquals("good.example,other.example", captor.firstValue.allowedHosts)
        assertEquals("reddit,youtube", captor.firstValue.pausedKinds)
        assertEquals("reddit,youtube", captor.firstValue.pausedKinds)
        assertTrue(json.pausedKinds.isEmpty())
    }

    @Test
    fun portBearingEntriesNormalizeToBareHosts() {
        whenever(repo.findById(userId)).thenReturn(Optional.empty())
        whenever(repo.save(any<SourcePolicyEntity>())).thenAnswer { inv -> inv.arguments[0] }
        service.update(userId, listOf("https://bad.example:8443/path"), emptyList(), emptyList())
        val captor = argumentCaptor<SourcePolicyEntity>()
        verify(repo).save(captor.capture())
        assertEquals("bad.example", captor.firstValue.deniedHosts)
    }

    @Test
    fun policyForReadsStoredLists() {
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(denied = "a.example,b.example", paused = "reddit")))
        val json = service.policyFor(userId)
        assertEquals(listOf("a.example", "b.example"), json.deniedHosts)
        assertEquals(listOf("reddit"), json.pausedKinds)
        assertEquals(emptyList<String>(), json.allowedHosts)
    }

    @Test
    fun isPausedReflectsRow() {
        whenever(repo.findById(userId)).thenReturn(Optional.empty())
        assertEquals(false, service.isPaused(userId, "reddit"))
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(paused = "reddit")))
        assertEquals(true, service.isPaused(userId, "reddit"))
        assertEquals(false, service.isPaused(userId, "rss"))
    }

    @Test
    fun updateRejectsOverlongHostEntry() {
        whenever(repo.findById(userId)).thenReturn(Optional.empty())
        val err = assertFailsWith<ApiException> {
            service.update(userId, listOf("x".repeat(300)), emptyList(), emptyList())
        }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
        verify(repo, never()).save(any<SourcePolicyEntity>())
    }

    @Test
    fun updateWithEmptyListsClearsPolicy() {
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(denied = "a.example", paused = "reddit")))
        whenever(repo.save(any<SourcePolicyEntity>())).thenAnswer { inv -> inv.arguments[0] }
        val json = service.update(userId, emptyList(), emptyList(), emptyList())
        assertEquals(emptyList<String>(), json.pausedKinds)
    }

    @Test
    fun bracketedHostKeepsPortAndBlankHostSkipsDomainRules() {
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(denied = "[::1]:8080")))
        assertFailsWith<ApiException> { service.checkFollow(userId, "rss", "[::1]:8080") }
        service.checkFollow(userId, "rss", "")
        service.checkFollow(userId, "rss", "  ")
    }

    @Test
    fun trailingDotHostStillMatchesDeny() {
        whenever(repo.findById(userId)).thenReturn(Optional.of(row(denied = "example.com")))
        assertFailsWith<ApiException> { service.checkFollow(userId, "rss", "example.com.") }
    }

    @Test
    fun updateRejectsUnknownKindsAndOverflow() {
        whenever(repo.findById(userId)).thenReturn(Optional.empty())
        val bad = assertFailsWith<ApiException> {
            service.update(userId, emptyList(), emptyList(), listOf("carrier-pigeon"))
        }
        assertEquals(HttpStatus.BAD_REQUEST, bad.status)
        val many = assertFailsWith<ApiException> {
            service.update(userId, (1..51).map { "h$it.example" }, emptyList(), emptyList())
        }
        assertEquals(HttpStatus.BAD_REQUEST, many.status)
        verify(repo, never()).save(any<SourcePolicyEntity>())
    }
}
