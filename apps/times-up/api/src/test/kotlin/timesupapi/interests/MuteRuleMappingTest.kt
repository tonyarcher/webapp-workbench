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
        val all = MuteRuleJson("r1", listOf("sponsor"), "title", "plain", true, MuteScopeJson("all"))
        val scoped =
            MuteRuleJson("r2", listOf("crypto"), "body", "plain", false, MuteScopeJson("folders", listOf("f1")))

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

        assertTrue(ruleMatches(title, "Sponsor news", null, null, null, emptySet()))
        assertFalse(ruleMatches(title, "Clean", "sponsor", null, null, emptySet()))
        assertTrue(ruleMatches(body, "Clean", "crypto", null, null, emptySet()))
        assertTrue(ruleMatches(either, "Energy", null, null, null, emptySet()))
        assertTrue(ruleMatches(either, "Clean", "energy", null, null, emptySet()))
        assertTrue(ruleMatches(scoped, "Sponsor", null, null, null, setOf(folderId)))
        assertFalse(ruleMatches(scoped, "Sponsor", null, null, null, setOf(UUID.randomUUID())))
    }

    @Test
    fun `blank terms and malformed folder scopes do not match`() {
        val blank = MuteRuleEntity(terms = "\n \n", matchTarget = "either")
        val malformed = MuteRuleEntity(terms = "sponsor", scopeKind = "folders", scopeFolders = "not-a-uuid")

        assertFalse(ruleMatches(blank, "anything", "anything", null, null, emptySet()))
        assertFalse(ruleMatches(malformed, "sponsor", null, null, null, setOf(UUID.randomUUID())))
    }

    @Test
    fun `matches author and domain targets`() {
        val author = MuteRuleEntity(terms = "Jane Doe", matchTarget = "author")
        val domain = MuteRuleEntity(terms = "example.com", matchTarget = "domain")

        assertTrue(ruleMatches(author, "Title", null, "Jane Doe", null, emptySet()))
        assertFalse(ruleMatches(author, "Title", null, "John Smith", null, emptySet()))
        assertTrue(ruleMatches(domain, "Title", null, null, "news.example.com", emptySet()))
        assertFalse(ruleMatches(domain, "Title", null, null, "other.com", emptySet()))
    }

    @Test
    fun `pattern mode supports glob wildcards`() {
        val pattern = MuteRuleEntity(terms = "sp*n", matchTarget = "title", matchMode = "pattern")
        val domainPattern = MuteRuleEntity(terms = "*.example.com", matchTarget = "domain", matchMode = "pattern")

        assertTrue(ruleMatches(pattern, "sponsored post", null, null, null, emptySet()))
        assertFalse(ruleMatches(pattern, "soup", null, null, null, emptySet()))
        assertTrue(ruleMatches(domainPattern, "t", null, null, "news.example.com", emptySet()))
        assertFalse(ruleMatches(domainPattern, "t", null, null, "example.org", emptySet()))
    }

    @Test
    fun `mapping edge branches`() {
        // folders scope with null folder list on the wire.
        val noFolders = MuteRuleEntity(terms = "x", scopeKind = "folders", scopeFolders = null)
        assertEquals("folders", toJson(noFolders).scope.kind)
        assertEquals(emptyList(), toJson(noFolders).scope.folderIds)
        // Non-pattern mode matches literally, including glob characters.
        val literal = MuteRuleEntity(terms = "sp*n", matchTarget = "title", matchMode = "plain")
        assertTrue(ruleMatches(literal, "sp*n deal", null, null, null, emptySet()))
        assertFalse(ruleMatches(literal, "sponsored", null, null, null, emptySet()))
        // Glob '?' wildcard and literal escaping of regex metacharacters.
        val question = MuteRuleEntity(terms = "sp?n", matchTarget = "title", matchMode = "pattern")
        assertTrue(ruleMatches(question, "span", null, null, null, emptySet()))
        assertFalse(ruleMatches(question, "snn", null, null, null, emptySet()))
        val dotted = MuteRuleEntity(terms = "a.c", matchTarget = "title", matchMode = "pattern")
        assertTrue(ruleMatches(dotted, "xa.cx", null, null, null, emptySet()))
        assertFalse(ruleMatches(dotted, "xabcx", null, null, null, emptySet()))
        // folders scope with null stored folders never intersects.
        val nullScope = MuteRuleEntity(terms = "x", scopeKind = "folders", scopeFolders = null)
        assertFalse(ruleMatches(nullScope, "x", null, null, null, setOf(UUID.randomUUID())))
    }

    @Test
    fun `json and entity mapping preserve mode`() {
        val json = MuteRuleJson("r1", listOf("x"), "author", "pattern", true, MuteScopeJson("all"))
        val entity = toEntity(userId, json, now)
        assertEquals("author", entity.matchTarget)
        assertEquals("pattern", entity.matchMode)
        val back = toJson(entity)
        assertEquals("pattern", back.mode)
        assertEquals("author", back.match)
    }
}
