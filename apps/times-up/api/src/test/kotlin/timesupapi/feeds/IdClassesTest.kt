package timesupapi.feeds

import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals

class IdClassesTest {
    @Test
    fun subscriptionIdValueSemantics() {
        val user = UUID.randomUUID()
        val feed = UUID.randomUUID()
        val left = SubscriptionId(user, feed)
        assertEquals(left, left.copy())
        assertEquals(left.hashCode(), left.copy().hashCode())
        assertEquals(user, left.component1())
        assertEquals(feed, left.component2())
        assertNotEquals(left, SubscriptionId(user, UUID.randomUUID()))
        assertNotEquals(left, SubscriptionId(UUID.randomUUID(), feed))
        assertNotEquals<Any>(left, "other")
        assertEquals(SubscriptionId(), SubscriptionId(UUID(0, 0), UUID(0, 0)))
    }

    @Test
    fun folderFeedIdValueSemantics() {
        val folder = UUID.randomUUID()
        val feed = UUID.randomUUID()
        val left = FolderFeedId(folder, feed)
        assertEquals(left, left.copy())
        assertEquals(left.hashCode(), left.copy().hashCode())
        assertEquals(folder, left.component1())
        assertEquals(feed, left.component2())
        assertNotEquals(left, FolderFeedId(folder, UUID.randomUUID()))
        assertNotEquals(left, FolderFeedId(UUID.randomUUID(), feed))
        assertNotEquals<Any>(left, "other")
        assertEquals(FolderFeedId(), FolderFeedId(UUID(0, 0), UUID(0, 0)))
    }
}
