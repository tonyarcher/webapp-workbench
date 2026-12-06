package timesupapi.entities
import org.junit.jupiter.api.Assertions.assertEquals
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.platform.IdentityUser
import java.util.UUID
import kotlin.test.Test

class EntityControllerTest {
    private val user: IdentityUser = mock()
    private val entities: EntityService = mock()
    private val controller = EntityController(user, entities)
    private val userId = UUID.randomUUID()

    @Test
    fun indexDefaultsToFifty() {
        whenever(user.id).thenReturn(userId)
        whenever(entities.index(any(), any())).thenReturn(EntitiesIndexJson(emptyList()))

        val result = controller.index(null)

        assertEquals(0, result.entities.size)
        verify(entities).index(eq(userId), eq(50))
    }

    @Test
    fun muteForgetUnmuteDelegate() {
        whenever(user.id).thenReturn(userId)
        whenever(entities.mute(any(), any())).thenReturn(EntityMuteJson("author:Ada", true, false))
        whenever(entities.forget(any(), any())).thenReturn(EntityMuteJson("author:Ada", true, true))
        whenever(entities.unmute(any(), any())).thenReturn(EntityMuteJson("author:Ada", false, false))

        assertEquals(true, controller.mute("author:Ada").muted)
        assertEquals(true, controller.forget("author:Ada").forgotten)
        controller.unmute("author:Ada")
        verify(entities).unmute(eq(userId), eq("author:Ada"))
    }
}
