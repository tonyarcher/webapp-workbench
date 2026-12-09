package timesupapi.atprotocol

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

private class FakeFetcher(private val docs: Map<String, String>) : AtprotocolFetcher {
    override fun getJson(url: String): String = docs[url] ?: throw IllegalStateException("HTTP 404")
}

private const val DID = "did:plc:alice123"
private val PROFILE_JSON = """
    {"did":"did:plc:alice123","handle":"alice.bsky.social","displayName":"Alice A",
    "avatar":"https://cdn.bsky.app/avatar.jpg"}
""".trimIndent()
private const val RESOLVE_URL =
    "https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=alice.bsky.social"
private const val PROFILE_URL = "https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=did%3Aplc%3Aalice123"

class AtprotocolResolverTest {
    private fun resolverWith(vararg docs: Pair<String, String>) = AtprotocolResolver(FakeFetcher(mapOf(*docs)))

    @Test
    fun resolveNullIsBadRequest() {
        val resolver = resolverWith(PROFILE_URL to PROFILE_JSON)
        val err = assertFailsWith<ApiException> { resolver.resolve(null) }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun handleResolvesDidThenProfile() {
        val resolver = resolverWith(
            RESOLVE_URL to """{"did":"did:plc:alice123"}""",
            "https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=did%3Aplc%3Aalice123" to PROFILE_JSON,
        )
        val actor = resolver.resolve("@alice.bsky.social")
        assertEquals(DID, actor.did)
        assertEquals("alice.bsky.social", actor.handle)
        assertEquals("Alice A (@alice.bsky.social)", actor.displayName)
        assertEquals("https://bsky.app/profile/alice.bsky.social", actor.profileUrl)
        assertEquals("https://cdn.bsky.app/avatar.jpg", actor.avatarUrl)
    }

    @Test
    fun didSkipsResolveHandle() {
        val resolver = resolverWith(PROFILE_URL to PROFILE_JSON)
        assertEquals(DID, resolver.resolve(DID).did)
    }

    @Test
    fun unknownHandleIsNotFound() {
        val resolver = resolverWith()
        val err = assertFailsWith<ApiException> { resolver.resolve("@ghost.bsky.social") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun missingDidInResolveResponseIsNotFound() {
        val resolver = resolverWith(RESOLVE_URL to "{}")
        val err = assertFailsWith<ApiException> { resolver.resolve("@alice.bsky.social") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun profileDidMismatchIsBadRequest() {
        val other = PROFILE_JSON.replace(DID, "did:plc:mallory")
        val resolver = resolverWith(PROFILE_URL to other)
        val err = assertFailsWith<ApiException> { resolver.resolve(DID) }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun profileMissingDisplayNameFallsBackToHandle() {
        val doc = PROFILE_JSON.replace(""""displayName":"Alice A",""", "")
        val actor = parseProfile(DID, doc)
        assertEquals("alice.bsky.social", actor.displayName)
    }

    @Test
    fun profileNonJsonIsBadGateway() {
        val err = assertFailsWith<ApiException> { parseProfile(DID, "nope") }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun profileWithoutDidIsBadGateway() {
        val err = assertFailsWith<ApiException> { parseProfile(DID, "{}") }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun profileArrayRootIsBadGateway() {
        val err = assertFailsWith<ApiException> { parseProfile(DID, "[]") }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun profileWithoutHandleUsesDid() {
        val doc = """{"did":"$DID","displayName":"Alice A"}"""
        assertEquals(DID, parseProfile(DID, doc).handle)
    }

    @Test
    fun blankDisplayNameFallsBackToHandle() {
        val doc = PROFILE_JSON.replace("Alice A", "  ")
        assertEquals("alice.bsky.social", parseProfile(DID, doc).displayName)
    }

    @Test
    fun illegalArgumentFromFetcherMapsBadRequest() {
        val fetcher = object : AtprotocolFetcher {
            override fun getJson(url: String): String = throw IllegalArgumentException("bad url")
        }
        val err = assertFailsWith<ApiException> { AtprotocolResolver(fetcher).resolve(DID) }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun nullMessageFetchFailureUsesFallbackText() {
        val fetcher = object : AtprotocolFetcher {
            override fun getJson(url: String): String = throw IllegalStateException(null as String?)
        }
        val err = assertFailsWith<ApiException> { AtprotocolResolver(fetcher).resolve(DID) }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
        assertEquals("fetch failed", err.message)
    }
}
