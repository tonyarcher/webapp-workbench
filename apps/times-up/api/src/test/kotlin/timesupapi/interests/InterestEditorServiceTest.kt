package timesupapi.interests

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.Optional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class InterestEditorServiceTest {
    @Mock
    lateinit var repo: InterestRepo

    private val userId = UUID.randomUUID()
    private val now = Instant.parse("2026-11-28T12:00:00Z")
    private lateinit var service: InterestEditorService

    @BeforeEach
    fun setUp() {
        service = InterestEditorService(repo).also { it.clock = Clock.fixed(now, ZoneOffset.UTC) }
    }

    @Test
    fun `rename rejects blank labels and preserves ownership`() {
        val id = UUID.randomUUID()
        assertFalse(service.rename(userId, id, "  "))
        verify(repo, never()).save(any<InterestEntity>())
    }

    @Test
    fun `weight rejects non-finite values and clamps finite values`() {
        val id = UUID.randomUUID()
        assertFalse(service.setWeight(userId, id, Double.NaN))
        val row = InterestEntity(id = id, userId = userId, label = "Energy", key = "energy")
        whenever(repo.findById(id)).thenReturn(Optional.of(row))
        assertTrue(service.setWeight(userId, id, 99.0))
        assertEquals(10.0, row.weight)
        assertEquals(now, row.editedAt)
    }

    @Test
    fun `rename enable and kind edits record a manual timestamp`() {
        val id = UUID.randomUUID()
        val row = InterestEntity(id = id, userId = userId, label = "Energy", key = "energy")
        whenever(repo.findById(id)).thenReturn(Optional.of(row))

        assertTrue(service.rename(userId, id, "Grid energy"))
        assertTrue(service.setEnabled(userId, id, false))
        assertTrue(service.changeKind(userId, id, "ENTITY"))

        assertEquals("Grid energy", row.label)
        assertEquals(false, row.enabled)
        assertEquals("ENTITY", row.kind)
        assertEquals(now, row.editedAt)
        verify(repo, times(3)).save(row)
    }

    @Test
    fun `manual interests normalize casefold and reject junk`() {
        assertNull(service.addManual(userId, "TOPIC", "  "))
        assertNull(service.addManual(userId, "NOPE", "Energy"))
        whenever(repo.findByUserIdAndKindAndKey(userId, "TOPIC", "strasse")).thenReturn(null)
        whenever(repo.save(any<InterestEntity>())).thenAnswer { it.getArgument(0) }
        val row = service.addManual(userId, "TOPIC", "  Straße  ")
        assertEquals("Straße", row?.label)
        assertEquals("strasse", row?.key)
        assertEquals("manual", row?.origin)
        assertEquals(now, row?.editedAt)
    }

    @Test
    fun `forget requires a reason`() {
        val id = UUID.randomUUID()
        assertFalse(service.forget(userId, id, " "))
        verify(repo, never()).delete(any<InterestEntity>())
    }

    @Test
    fun `merge preserves target identity and sums bounded weight`() {
        val sourceId = UUID.randomUUID()
        val targetId = UUID.randomUUID()
        val feedId = UUID.randomUUID()
        val source = interest(sourceId, "Source", "source", 8.0, feedId)
        val target = interest(targetId, "Target", "target", 6.0)
        whenever(repo.findById(sourceId)).thenReturn(Optional.of(source))
        whenever(repo.findById(targetId)).thenReturn(Optional.of(target))

        assertTrue(service.merge(userId, sourceId, targetId))

        assertEquals("Target", target.label)
        assertEquals(10.0, target.weight)
        assertEquals(feedId, target.feedId)
        assertEquals(now, target.editedAt)
        verify(repo).save(target)
        verify(repo).delete(source)
    }

    private fun interest(id: UUID, label: String, key: String, weight: Double, feedId: UUID? = null) = InterestEntity(
        id = id,
        userId = userId,
        kind = "TOPIC",
        label = label,
        key = key,
        weight = weight,
        feedId = feedId,
    )
}
