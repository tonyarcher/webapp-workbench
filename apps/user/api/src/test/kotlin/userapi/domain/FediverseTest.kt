package userapi.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FediverseTest {
    @Test
    fun acceptsPlainAndPastedHosts() {
        assertEquals("mastodon.social", normalizeInstanceHost("mastodon.social"))
        assertEquals("mastodon.social", normalizeInstanceHost(" mastodon.social "))
        assertEquals("mastodon.social", normalizeInstanceHost("MASTODON.social"))
        assertEquals("mastodon.social", normalizeInstanceHost("mastodon.social/"))
        assertEquals("mastodon.social", normalizeInstanceHost("https://mastodon.social"))
        assertEquals("mastodon.social", normalizeInstanceHost("https://mastodon.social/"))
        assertEquals("mastodon.social", normalizeInstanceHost("http://mastodon.social"))
        assertEquals("mastodon.social", normalizeInstanceHost("@mastodon.social"))
    }

    @Test
    fun acceptsHandleFormAndStripsInstance() {
        assertEquals("mastodon.social", normalizeInstanceHost("@alice@mastodon.social"))
        assertEquals("mastodon.social", normalizeInstanceHost("alice@mastodon.social"))
        assertEquals("mastodon.social", normalizeInstanceHost("@alice@mastodon.social/"))
    }

    @Test
    fun rejectsBadShape() {
        assertNull(normalizeInstanceHost(null))
        assertNull(normalizeInstanceHost(""))
        assertNull(normalizeInstanceHost("   "))
        assertNull(normalizeInstanceHost("@"))
        assertNull(normalizeInstanceHost("https://"))
        assertNull(normalizeInstanceHost("localhost"))
        assertNull(normalizeInstanceHost("mastodon"))
        assertNull(normalizeInstanceHost("mastodon.social:8443"))
        assertNull(normalizeInstanceHost("https://mastodon.social/@alice"))
        assertNull(normalizeInstanceHost("mastodon.social/users/alice"))
        assertNull(normalizeInstanceHost("mastodon.social/a"))
        assertNull(normalizeInstanceHost("user@mastodon.social@evil.example"))
        assertNull(normalizeInstanceHost("mastodon.social?x=1"))
        assertNull(normalizeInstanceHost("mastodon.social#frag"))
        assertNull(normalizeInstanceHost("mastodon.social\\evil"))
        assertNull(normalizeInstanceHost("mastodon social.example"))
        assertNull(normalizeInstanceHost("localhost.social"))
        assertNull(normalizeInstanceHost("mastodon.123"))
        assertNull(normalizeInstanceHost("x".repeat(64) + ".social"))
        assertNull(normalizeInstanceHost("mastodon..social"))
        assertNull(normalizeInstanceHost("-mastodon.social"))
    }

    @Test
    fun rejectsIpLiteralsAndPrivateHosts() {
        assertNull(normalizeInstanceHost("127.0.0.1"))
        assertNull(normalizeInstanceHost("169.254.169.254"))
        assertNull(normalizeInstanceHost("10.0.0.1"))
        assertNull(normalizeInstanceHost("192.168.1.1"))
        assertNull(normalizeInstanceHost("[::1]"))
        assertNull(normalizeInstanceHost("[::ffff:127.0.0.1]"))
        assertNull(normalizeInstanceHost("::1"))
        assertNull(normalizeInstanceHost("mastodon.local"))
        assertNull(normalizeInstanceHost("mastodon.internal"))
        assertNull(normalizeInstanceHost("mastodon.lan"))
        assertNull(normalizeInstanceHost("mastodon.arpa"))
        assertNull(normalizeInstanceHost("mastodon.onion"))
        assertNull(normalizeInstanceHost("a.localhost"))
        assertNull(normalizeInstanceHost("example.example"))
    }

    @Test
    fun rejectsNonAsciiAndOverlong() {
        assertNull(normalizeInstanceHost("mästodon.social"))
        assertNull(normalizeInstanceHost("x".repeat(300) + ".social"))
    }

    @Test
    fun derivesValidUsername() {
        val none = { _: String -> false }
        assertEquals("alice", deriveLocalUsername("alice", none))
        assertEquals("alice", deriveLocalUsername("alice@mastodon.social", none))
        assertEquals("alice", deriveLocalUsername("Alice", none))
        assertEquals("alice", deriveLocalUsername(" alice ", none))
    }

    @Test
    fun derivedUsernameIsAlwaysValid() {
        val none = { _: String -> false }
        for (acct in listOf("a", "1alice", "_x", "alice!", "", "x".repeat(100), "9", "alice.name", "ALICE_BOB")) {
            val name = deriveLocalUsername(acct, none)
            assertTrue(name != null, "no name for '$acct'")
            assertTrue(validUsername(name) != null, "invalid derived '$name' from '$acct'")
        }
    }

    @Test
    fun collisionGetsNumericSuffix() {
        val taken = setOf("alice", "alice2", "alice3")
        assertEquals("alice4", deriveLocalUsername("alice", { it in taken }))
    }

    @Test
    fun longNameCollidesWithinLengthCap() {
        val base = "a".repeat(32)
        val name = deriveLocalUsername(base, { it == base })
        assertTrue(name != null && name.length <= 32 && validUsername(name) != null)
    }

    @Test
    fun fediverseNameDoesNotClaimLocal() {
        // A fediverse `alice` must not take over an existing local `alice`.
        val name = deriveLocalUsername("alice", { it == "alice" })
        assertEquals("alice2", name)
    }

    @Test
    fun exhaustedUsernamesReturnNull() {
        assertNull(deriveLocalUsername("alice", { true }))
    }

    @Test
    fun emptyAndSymbolAcctsStillDerive() {
        val none = { _: String -> false }
        assertEquals("u__", deriveLocalUsername("", none))
        assertEquals("u__", deriveLocalUsername("!!!", none))
        assertEquals("u1alice", deriveLocalUsername("1alice", none))
    }
}
