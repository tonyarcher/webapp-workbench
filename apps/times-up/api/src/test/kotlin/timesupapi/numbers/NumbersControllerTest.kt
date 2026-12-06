package timesupapi.numbers
import org.junit.jupiter.api.Assertions.assertEquals
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.platform.IdentityUser
import java.util.UUID
import kotlin.test.Test

class NumbersControllerTest {
    private val user: IdentityUser = mock()
    private val numbers: NumbersService = mock()
    private val controller = NumbersController(user, numbers)
    private val userId = UUID.randomUUID()

    @Test
    fun defaultsPassThrough() {
        whenever(user.id).thenReturn(userId)
        whenever(numbers.recent(any(), any(), any(), any())).thenReturn(NumbersResponseJson(emptyList(), emptyList()))

        val result = controller.list(null, null)

        assertEquals(0, result.numbers.size)
        verify(numbers).recent(eq(userId), eq(72L), eq(50), any())
    }

    @Test
    fun paramsPassThrough() {
        whenever(user.id).thenReturn(userId)
        whenever(numbers.recent(any(), any(), any(), any())).thenReturn(NumbersResponseJson(emptyList(), emptyList()))

        controller.list(24, 5)

        verify(numbers).recent(eq(userId), eq(24L), eq(5), any())
    }
}
