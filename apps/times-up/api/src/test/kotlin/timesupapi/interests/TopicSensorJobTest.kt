package timesupapi.interests

import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.verifyNoInteractions
import org.mockito.kotlin.whenever
import org.springframework.dao.DataAccessResourceFailureException
import java.util.UUID
import kotlin.test.Test

class TopicSensorJobTest {
    private val interests: InterestRepo = mock()
    private val sensors: TopicSensorService = mock()
    private val flags: InterestFlagsService = mock()
    private val job = TopicSensorJob(interests, sensors, flags)
    private val userId: UUID = UUID.randomUUID()

    private fun topic(label: String, enabled: Boolean = true): InterestEntity =
        InterestEntity(userId = userId, kind = InterestKind.TOPIC.name, label = label, enabled = enabled)

    @Test
    fun tickRotatesSensorsFromTopEnabledTopics() {
        whenever(flags.flags()).thenReturn(flagsOn())
        whenever(interests.findUserIdsWithEnabledKind(InterestKind.TOPIC.name)).thenReturn(listOf(userId))
        whenever(interests.findByUserIdOrderByWeightDesc(userId)).thenReturn(
            listOf(topic("climate"), topic("local news"), topic("old", enabled = false)),
        )
        whenever(sensors.rotate(userId, listOf("climate", "local news"))).thenReturn(
            listOf(mock(), mock()),
        )
        val created = job.tick()
        assert(created == 2) { "expected 2 sensors, got $created" }
        verify(sensors).rotate(userId, listOf("climate", "local news"))
    }

    @Test
    fun tickDoesNothingWhenSensorsDisabled() {
        whenever(flags.flags()).thenReturn(flagsOff())
        val created = job.tick()
        assert(created == 0) { "expected 0 sensors, got $created" }
        verify(interests, never()).findUserIdsWithEnabledKind(InterestKind.TOPIC.name)
        verifyNoInteractions(sensors)
    }

    @Test
    fun tickSkipsUsersWithoutEnabledTopics() {
        whenever(flags.flags()).thenReturn(flagsOn())
        whenever(interests.findUserIdsWithEnabledKind(InterestKind.TOPIC.name)).thenReturn(listOf(userId))
        whenever(interests.findByUserIdOrderByWeightDesc(userId)).thenReturn(emptyList())
        val created = job.tick()
        assert(created == 0) { "expected 0 sensors, got $created" }
        verifyNoInteractions(sensors)
    }

    @Test
    fun tickDoesNothingAfterStop() {
        job.stop()
        val created = job.tick()
        assert(created == 0) { "expected 0 sensors, got $created" }
        verifyNoInteractions(interests, sensors)
    }

    @Test
    fun oneFailingUserDoesNotAbortThePass() {
        val other: UUID = UUID.randomUUID()
        whenever(flags.flags()).thenReturn(flagsOn())
        whenever(interests.findUserIdsWithEnabledKind(InterestKind.TOPIC.name)).thenReturn(listOf(userId, other))
        whenever(interests.findByUserIdOrderByWeightDesc(userId)).thenReturn(listOf(topic("climate")))
        whenever(interests.findByUserIdOrderByWeightDesc(other)).thenReturn(
            listOf(InterestEntity(userId = other, kind = InterestKind.TOPIC.name, label = "energy")),
        )
        whenever(sensors.rotate(userId, listOf("climate"))).thenThrow(DataAccessResourceFailureException("db gone"))
        whenever(sensors.rotate(other, listOf("energy"))).thenReturn(listOf(mock(), mock()))
        val created = job.tick()
        assert(created == 2) { "expected 2 sensors from the healthy user, got $created" }
        verify(sensors).rotate(other, listOf("energy"))
    }

    private fun flagsOn(): InterestFlags = InterestFlags(
        importEnabled = false,
        resolutionEnabled = false,
        sensorsEnabled = true,
        promotionEnabled = false,
    )

    private fun flagsOff(): InterestFlags = InterestFlags(
        importEnabled = false,
        resolutionEnabled = false,
        sensorsEnabled = false,
        promotionEnabled = false,
    )
}
