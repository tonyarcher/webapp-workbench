package timesupapi.interests

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.feeds.FolderRepo
import timesupapi.platform.ApiException
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@ExtendWith(MockitoExtension::class)
class MuteServiceTest {
    @Mock
    lateinit var repo: MuteRuleRepo

    @Mock
    lateinit var states: MuteRuleStateRepo

    @Mock
    lateinit var folders: FolderRepo

    private val userId = UUID.randomUUID()
    private val now = Instant.parse("2026-11-28T12:00:00Z")

    private fun service(): MuteService = MuteService(repo, states, folders).also {
        it.clock = Clock.fixed(now, ZoneOffset.UTC)
    }

    @Test
    fun `snapshot preserves client ids and reports the version`() {
        val state = MuteRuleStateEntity(userId = userId, version = 3)
        whenever(states.findByUserId(userId)).thenReturn(state)
        whenever(repo.findByUserId(userId)).thenReturn(
            listOf(MuteRuleEntity(userId = userId, terms = "sponsor", clientId = "local-1")),
        )

        val snapshot = service().snapshot(userId)

        assertEquals(3, snapshot.version)
        assertEquals("local-1", snapshot.rules.single().id)
        assertEquals(listOf("sponsor"), snapshot.rules.single().terms)
    }

    @Test
    fun `sync replaces rules and advances the version`() {
        val state = MuteRuleStateEntity(userId = userId, version = 2)
        whenever(states.findByUserId(userId)).thenReturn(state)
        whenever(states.save(any<MuteRuleStateEntity>())).thenAnswer { it.getArgument(0) }
        whenever(repo.save(any<MuteRuleEntity>())).thenAnswer { it.getArgument(0) }
        val rule = MuteRuleJson("local-1", listOf("sponsor"), "title", "plain", true, MuteScopeJson("all"))

        val result = service().sync(userId, 2, listOf(rule))

        assertEquals(3, result.version)
        verify(repo).deleteByUserId(userId)
        val saved = argumentCaptor<MuteRuleEntity>()
        verify(repo).save(saved.capture())
        assertEquals("local-1", saved.firstValue.clientId)
        assertEquals(now, saved.firstValue.updatedAt)
    }

    @Test
    fun `stale sync returns a conflict without writes`() {
        whenever(states.findByUserId(userId)).thenReturn(MuteRuleStateEntity(userId = userId, version = 2))
        whenever(repo.findByUserId(userId)).thenReturn(emptyList())

        val error = assertThrows<MuteSyncConflictException> { service().sync(userId, 1, emptyList()) }

        assertEquals(2, error.response.version)
        verify(repo, never()).deleteByUserId(any())
        verify(states, never()).save(any())
    }

    @Test
    fun `folder scopes cannot cross users`() {
        val folderId = UUID.randomUUID()
        whenever(folders.findByUserIdAndIdIn(userId, listOf(folderId))).thenReturn(emptyList())
        val rule =
            MuteRuleJson(
                "r1",
                listOf("sponsor"),
                "title",
                "plain",
                true,
                MuteScopeJson("folders", listOf(folderId.toString())),
            )

        assertThrows<ApiException> { service().sync(userId, 0, listOf(rule)) }

        verify(repo, never()).deleteByUserId(any())
        verify(repo, never()).save(any<MuteRuleEntity>())
        verify(states, never()).save(any<MuteRuleStateEntity>())
    }

    @Test
    fun `veto honors match target folder scope and enabled state`() {
        val folderId = UUID.randomUUID()
        whenever(repo.findByUserId(userId)).thenReturn(
            listOf(
                MuteRuleEntity(
                    userId = userId,
                    terms = "sponsor",
                    matchTarget = "title",
                    scopeKind = "folders",
                    scopeFolders = folderId.toString(),
                ),
                MuteRuleEntity(userId = userId, terms = "crypto", matchTarget = "body", enabled = false),
            ),
        )

        assertTrue(service().veto(userId, "Sponsor update", null, null, null, setOf(folderId)))
        assertFalse(service().veto(userId, "Sponsor update", null, null, null, setOf(UUID.randomUUID())))
        assertFalse(service().veto(userId, "Clean", "crypto", null, null, setOf(folderId)))
    }
}
