package timesupapi.fetch
import org.mockito.kotlin.mock
import kotlin.test.Test
import kotlin.test.assertTrue

class FetchBeansTest {
    @Test
    fun createsPageFetcherBean() {
        val bean = FetchBeans().pageFetcher(mock())
        assertTrue(bean is HttpPageFetcher)
    }
}
