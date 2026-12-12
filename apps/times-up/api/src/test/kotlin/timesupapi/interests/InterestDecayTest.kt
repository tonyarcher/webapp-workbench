package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class InterestDecayTest {
    @Mock
    lateinit var repo: InterestRepo

    private val userId = UUID.randomUUID()
    private val service: InterestService by lazy {
        InterestService(repo, mock(), mock(), mock(), mock(), mock())
    }

    private fun row(weight: Double, daysAgo: Long): InterestEntity = InterestEntity(
        userId = userId,
        kind = InterestKind.TOPIC.name,
        label = "Energy",
        key = "energy",
        weight = weight,
        createdAt = NOW.minusSeconds(daysAgo * SECONDS_PER_DAY),
    )

    @Test
    fun `sixty days at a thirty day half life quarters the weight`() {
        val interest = row(weight = 4.0, daysAgo = 60)
        whenever(repo.findByUserIdAndEnabled(userId, true)).thenReturn(listOf(interest))
        service.clock = Clock.fixed(NOW, ZoneOffset.UTC)

        val updated = service.decay(userId)

        assertEquals(1, updated)
        assertEquals(1.0, interest.weight, 1e-9)
        assertEquals(NOW, interest.lastDecayedAt)
    }

    @Test
    fun `decay is idempotent within the same instant`() {
        val interest = row(weight = 4.0, daysAgo = 60)
        whenever(repo.findByUserIdAndEnabled(userId, true)).thenReturn(listOf(interest))
        service.clock = Clock.fixed(NOW, ZoneOffset.UTC)
        service.decay(userId)

        val again = service.decay(userId)

        assertEquals(0, again)
        assertEquals(1.0, interest.weight, 1e-9)
    }

    @Test
    fun `a later run only decays the newly elapsed slice`() {
        val interest = row(weight = 4.0, daysAgo = 30)
        whenever(repo.findByUserIdAndEnabled(userId, true)).thenReturn(listOf(interest))
        service.clock = Clock.fixed(NOW, ZoneOffset.UTC)
        service.decay(userId)
        assertEquals(2.0, interest.weight, 1e-9)

        service.clock = Clock.fixed(NOW.plusSeconds(30 * SECONDS_PER_DAY), ZoneOffset.UTC)
        service.decay(userId)

        assertEquals(1.0, interest.weight, 1e-9)
    }

    @Test
    fun `long elapsed decay respects the minimum weight floor`() {
        val interest = row(weight = 0.02, daysAgo = 365)
        whenever(repo.findByUserIdAndEnabled(userId, true)).thenReturn(listOf(interest))
        service.clock = Clock.fixed(NOW, ZoneOffset.UTC)

        service.decay(userId)

        assertTrue(interest.weight >= 0.01, "weight ${interest.weight} below floor")
    }

    @Test
    fun `a recent hit re-anchors decay to the hit`() {
        val interest = row(weight = 4.0, daysAgo = 90)
        interest.lastHitAt = NOW.minusSeconds(30 * SECONDS_PER_DAY)
        interest.lastDecayedAt = NOW.minusSeconds(90 * SECONDS_PER_DAY)
        whenever(repo.findByUserIdAndEnabled(userId, true)).thenReturn(listOf(interest))
        service.clock = Clock.fixed(NOW, ZoneOffset.UTC)

        service.decay(userId)

        assertEquals(2.0, interest.weight, 1e-9)
    }

    @Test
    fun `per-row half life overrides the default`() {
        val interest = row(weight = 4.0, daysAgo = 20)
        interest.decayHalfLifeDays = 10
        whenever(repo.findByUserIdAndEnabled(userId, true)).thenReturn(listOf(interest))
        service.clock = Clock.fixed(NOW, ZoneOffset.UTC)

        service.decay(userId)

        assertEquals(1.0, interest.weight, 1e-9)
    }

    private companion object {
        val NOW: Instant = Instant.parse("2026-12-10T12:00:00Z")
        const val SECONDS_PER_DAY = 86_400L
    }
}
