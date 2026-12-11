package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.dao.DataAccessResourceFailureException
import java.util.UUID
import kotlin.test.assertEquals

@ExtendWith(MockitoExtension::class)
class InterestDecayJobTest {
    @Mock
    lateinit var interests: InterestService

    @Mock
    lateinit var repo: InterestRepo

    @Mock
    lateinit var flags: InterestFlagsService

    private val job by lazy { InterestDecayJob(interests, repo, flags) }
    private val userA = UUID.randomUUID()
    private val userB = UUID.randomUUID()

    @Test
    fun `tick decays every user with enabled interests`() {
        whenever(flags.flags()).thenReturn(flags(decay = true))
        whenever(repo.findUserIdsWithEnabled()).thenReturn(listOf(userA, userB))
        whenever(interests.decay(userA)).thenReturn(3)
        whenever(interests.decay(userB)).thenReturn(0)

        val updated = job.tick()

        assertEquals(3, updated)
        verify(interests).decay(userA)
        verify(interests).decay(userB)
    }

    @Test
    fun `tick does nothing when decay is disabled`() {
        whenever(flags.flags()).thenReturn(flags(decay = false))

        val updated = job.tick()

        assertEquals(0, updated)
        verifyNoInteractions(repo, interests)
    }

    @Test
    fun `tick does nothing after stop`() {
        job.stop()

        val updated = job.tick()

        assertEquals(0, updated)
        verifyNoInteractions(repo, interests)
    }

    @Test
    fun `one failing user does not abort the pass`() {
        whenever(flags.flags()).thenReturn(flags(decay = true))
        whenever(repo.findUserIdsWithEnabled()).thenReturn(listOf(userA, userB))
        whenever(interests.decay(userA)).thenThrow(DataAccessResourceFailureException("db gone"))
        whenever(interests.decay(userB)).thenReturn(2)

        val updated = job.tick()

        assertEquals(2, updated)
        verify(interests).decay(userB)
    }

    @Test
    fun `stop mid-pass skips the remaining users`() {
        whenever(flags.flags()).thenReturn(flags(decay = true))
        whenever(repo.findUserIdsWithEnabled()).thenReturn(listOf(userA, userB))
        whenever(interests.decay(userA)).thenAnswer {
            job.stop()
            1
        }

        val updated = job.tick()

        assertEquals(1, updated)
        verify(interests, never()).decay(userB)
    }

    @Test
    fun `tick with nothing to decay updates zero`() {
        whenever(flags.flags()).thenReturn(flags(decay = true))
        whenever(repo.findUserIdsWithEnabled()).thenReturn(listOf(userA))
        whenever(interests.decay(userA)).thenReturn(0)

        assertEquals(0, job.tick())
    }

    private fun flags(decay: Boolean) = InterestFlags(
        importEnabled = false,
        resolutionEnabled = false,
        sensorsEnabled = false,
        promotionEnabled = false,
        decayEnabled = decay,
    )
}
