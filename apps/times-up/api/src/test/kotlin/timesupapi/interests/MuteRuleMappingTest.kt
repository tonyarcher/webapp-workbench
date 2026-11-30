package timesupapi.interests

import java.time.Instant
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MuteRuleMappingTest {
    private val now = Instant.parse("2026-11-28T12:00:00Z")
    private val userId = UUID.randomUUID()

    @Test
    fun `entity mapping preserves client ids and folder scope`() {
        val all = MuteRuleJson("r1", listOf("sponsor"), "title", true, MuteScopeJson("all"))
        val scoped = MuteRuleJson("r2", listOf("crypto"), "body", false, MuteScopeJson("folders", listOf("f1")))

        val allRow = toEntity(userId, all, now)
        val scopedRow = toEntity(userId, scoped, now)

        assertNull(allRow.scopeFolders)
        assertEquals("r1", allRow.clientId)
        assertEquals("f1", scopedRow.scopeFolders)
        assertEquals(false, scopedRow.enabled)
        assertEquals(now, scopedRow.createdAt)
    }

    @Test
    fun `json mapping supports legacy ids and folder scopes`() {
        val id = UUID.randomUUID()
        val legacy = MuteRuleEntity(
            id = id,
            userId = userId,
            terms = "\n sponsor \n",
            scopeKind = "folders",
            scopeFolders = "f1,,f2",
        )
        val local = MuteRuleEntity(userId = userId, terms = "crypto", clientId = "local")

        val row = toJson(legacy)
        val localRow = toJson(local)

        assertEquals(id.toString(), row.id)
        assertEquals(listOf("sponsor"), row.terms)
        assertEquals(listOf("f1", "f2"), row.scope.folderIds)
        assertEquals("local", localRow.id)
        assertEquals("all", localRow.scope.kind)
    }

    @Test
    fun `matching covers title body either and folder scope`() {
        val title = MuteRuleEntity(terms = "sponsor", matchTarget = "title")
        val body = MuteRuleEntity(terms = "crypto", matchTarget = "body")
        val either = MuteRuleEntity(terms = "energy", matchTarget = "either")
        val folderId = UUID.randomUUID()
        val scoped = MuteRuleEntity(
            terms = "sponsor",
            matchTarget = "title",
            scopeKind = "folders",
            scopeFolders = folderId.toString(),
        )

        assertTrue(ruleMatches(title, "Sponsor news", null, emptySet()))
        assertFalse(ruleMatches(title, "Clean", "sponsor", emptySet()))
        assertTrue(ruleMatches(body, "Clean", "crypto", emptySet()))
        assertTrue(ruleMatches(either, "Energy", null, emptySet()))
        assertTrue(ruleMatches(either, "Clean", "energy", emptySet()))
        assertTrue(ruleMatches(scoped, "Sponsor", null, setOf(folderId)))
        assertFalse(ruleMatches(scoped, "Sponsor", null, setOf(UUID.randomUUID())))
    }

    @Test
    fun `blank terms and malformed folder scopes do not match`() {
        val blank = MuteRuleEntity(terms = "\n \n", matchTarget = "either")
        val malformed = MuteRuleEntity(terms = "sponsor", scopeKind = "folders", scopeFolders = "not-a-uuid")

        assertFalse(ruleMatches(blank, "anything", "anything", emptySet()))
        assertFalse(ruleMatches(malformed, "sponsor", null, setOf(UUID.randomUUID())))
    }
}
