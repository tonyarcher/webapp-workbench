package timesupapi.activitypub

import org.springframework.http.HttpStatus
import timesupapi.platform.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

private class FakeFetcher(private val docs: Map<String, String>) : ActivityPubFetcher {
    override fun getJson(url: String, etag: String?, lastModified: String?): FetchedJson {
        val body = docs[url] ?: throw IllegalStateException("HTTP 404")
        return FetchedJson(200, body, null, null, url)
    }
}

private const val ACTOR_ID = "https://example.social/users/alice"
private const val ACTOR_JSON = """{
  "id": "https://example.social/users/alice",
  "preferredUsername": "alice",
  "name": "Alice A",
  "url": "https://example.social/@alice",
  "outbox": "https://example.social/users/alice/outbox",
  "icon": {"type":"Image","mediaType":"image/jpeg","url":"https://example.social/avatar.png"}
}"""
private const val WEBFINGER_JSON = """{
  "subject": "acct:alice@example.social",
  "links": [
    {"rel":"profile","type":"text/html","href":"https://example.social/@alice"},
    {"rel":"self","type":"application/activity+json","href":"https://example.social/users/alice"}
  ]
}"""

class ActivityPubResolverTest {
    private fun resolverWith(vararg docs: Pair<String, String>) = ActivityPubResolver(FakeFetcher(mapOf(*docs)))

    @Test
    fun webfingerPicksActivityJsonSelfLink() {
        val resolver = resolverWith(
            "https://example.social/.well-known/webfinger?resource=acct:alice@example.social" to WEBFINGER_JSON,
            ACTOR_ID to ACTOR_JSON,
        )
        val actor = resolver.resolve("@alice@example.social")
        assertEquals(ACTOR_ID, actor.actorId)
        assertEquals("@alice@example.social", actor.handle)
        assertEquals("Alice A (@alice@example.social)", actor.displayName)
        assertEquals("https://example.social/users/alice/outbox", actor.outboxUrl)
        assertEquals("https://example.social/avatar.png", actor.iconUrl)
    }

    @Test
    fun directActorUrlSkipsWebfinger() {
        val resolver = resolverWith(ACTOR_ID to ACTOR_JSON)
        assertEquals(ACTOR_ID, resolver.resolve(ACTOR_ID).actorId)
    }

    @Test
    fun unknownAccountIsNotFound() {
        val resolver = resolverWith()
        val err = assertFailsWith<ApiException> { resolver.resolve("@ghost@example.social") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun actorIdMismatchIsRejected() {
        val other = ACTOR_JSON.replace(ACTOR_ID, "https://example.social/users/mallory")
        val resolver = resolverWith(ACTOR_ID to other)
        val err = assertFailsWith<ApiException> { resolver.resolve(ACTOR_ID) }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun webfingerWithoutSelfLinkIsNotFound() {
        val noSelf = """{"links":[{"rel":"profile","type":"text/html","href":"https://example.social/@alice"}]}"""
        val resolver = resolverWith(
            "https://example.social/.well-known/webfinger?resource=acct:alice@example.social" to noSelf,
        )
        val err = assertFailsWith<ApiException> { resolver.resolve("alice@example.social") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun actorWithoutOutboxIsBadGateway() {
        val err = assertFailsWith<ApiException> {
            parseActor(ACTOR_ID, ACTOR_ID, """{"id":"$ACTOR_ID"}""")
        }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun actorWithoutIdIsBadGateway() {
        val err = assertFailsWith<ApiException> { parseActor(ACTOR_ID, ACTOR_ID, "{}") }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun actorNonJsonIsBadGateway() {
        val err = assertFailsWith<ApiException> { parseActor(ACTOR_ID, ACTOR_ID, "nope") }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun imageFallbackBecomesIcon() {
        val doc = """{"id":"$ACTOR_ID","preferredUsername":"alice",""" +
            """"outbox":"https://example.social/users/alice/outbox","image":{"url":"https://example.social/img.png"}}"""
        assertEquals("https://example.social/img.png", parseActor(ACTOR_ID, ACTOR_ID, doc).iconUrl)
    }

    @Test
    fun profileUrlObjectHrefForm() {
        val doc = """{"id":"$ACTOR_ID","preferredUsername":"alice",""" +
            """"outbox":"https://example.social/users/alice/outbox","url":{"href":"https://example.social/@alice"}}"""
        assertEquals("https://example.social/@alice", parseActor(ACTOR_ID, ACTOR_ID, doc).profileUrl)
    }

    @Test
    fun profileUrlArrayForm() {
        val doc = """{"id":"$ACTOR_ID","preferredUsername":"alice",""" +
            """"outbox":"https://example.social/users/alice/outbox","url":["https://example.social/@alice"]}"""
        assertEquals("https://example.social/@alice", parseActor(ACTOR_ID, ACTOR_ID, doc).profileUrl)
    }

    @Test
    fun missingNameFallsBackToHandle() {
        val doc = """{"id":"$ACTOR_ID","preferredUsername":"alice",""" +
            """"outbox":"https://example.social/users/alice/outbox"}"""
        assertEquals("@alice@example.social", parseActor(ACTOR_ID, ACTOR_ID, doc).displayName)
    }

    @Test
    fun fetchActorNotModifiedIsBadGateway() {
        val fetcher = object : ActivityPubFetcher {
            override fun getJson(url: String, etag: String?, lastModified: String?) =
                FetchedJson(304, null, null, null, url)
        }
        val err = assertFailsWith<ApiException> { ActivityPubResolver(fetcher).fetchActor(ACTOR_ID) }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun fetchFailureMapsToNotFound() {
        val fetcher = object : ActivityPubFetcher {
            override fun getJson(url: String, etag: String?, lastModified: String?) =
                throw IllegalStateException("HTTP 404")
        }
        val err = assertFailsWith<ApiException> { ActivityPubResolver(fetcher).resolve(ACTOR_ID) }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun badUrlMapsToBadRequest() {
        val fetcher = object : ActivityPubFetcher {
            override fun getJson(url: String, etag: String?, lastModified: String?) =
                throw IllegalArgumentException("bad url")
        }
        val err = assertFailsWith<ApiException> { ActivityPubResolver(fetcher).resolve(ACTOR_ID) }
        assertEquals(HttpStatus.BAD_REQUEST, err.status)
    }

    @Test
    fun profileUrlNumericFallsBackToId() {
        val doc = """{"id":"$ACTOR_ID","preferredUsername":"alice",""" +
            """"outbox":"https://example.social/users/alice/outbox","url":123}"""
        assertEquals(ACTOR_ID, parseActor(ACTOR_ID, ACTOR_ID, doc).profileUrl)
    }

    @Test
    fun iconStringFormIgnored() {
        val doc = """{"id":"$ACTOR_ID","preferredUsername":"alice",""" +
            """"outbox":"https://example.social/users/alice/outbox","icon":"https://example.social/i.png"}"""
        assertEquals(null, parseActor(ACTOR_ID, ACTOR_ID, doc).iconUrl)
    }

    @Test
    fun fetchActorNullBodyIsBadGateway() {
        val fetcher = object : ActivityPubFetcher {
            override fun getJson(url: String, etag: String?, lastModified: String?) =
                FetchedJson(200, null, null, null, url)
        }
        val err = assertFailsWith<ApiException> { ActivityPubResolver(fetcher).fetchActor(ACTOR_ID) }
        assertEquals(HttpStatus.BAD_GATEWAY, err.status)
    }

    @Test
    fun fetchActorNullFinalUrlMatchesRequested() {
        val fetcher = object : ActivityPubFetcher {
            override fun getJson(url: String, etag: String?, lastModified: String?) =
                FetchedJson(200, ACTOR_JSON, null, null, null)
        }
        assertEquals(ACTOR_ID, ActivityPubResolver(fetcher).fetchActor(ACTOR_ID).actorId)
    }

    @Test
    fun webfingerNotModifiedIsNotFound() {
        val fetcher = object : ActivityPubFetcher {
            override fun getJson(url: String, etag: String?, lastModified: String?) =
                FetchedJson(304, null, null, null, url)
        }
        val err = assertFailsWith<ApiException> { ActivityPubResolver(fetcher).resolve("@alice@example.social") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun nullMessageFetchFailureUsesFallbackText() {
        val fetcher = object : ActivityPubFetcher {
            override fun getJson(url: String, etag: String?, lastModified: String?) =
                throw IllegalStateException(null as String?)
        }
        val err = assertFailsWith<ApiException> { ActivityPubResolver(fetcher).resolve(ACTOR_ID) }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun webfingerLinksNotArrayIsNotFound() {
        val body = """{"links":"nope"}"""
        val resolver = resolverWith(
            "https://example.social/.well-known/webfinger?resource=acct:alice@example.social" to body,
        )
        val err = assertFailsWith<ApiException> { resolver.resolve("@alice@example.social") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }

    @Test
    fun webfingerStringLinkEntryIsSkipped() {
        val body = """{"links":["junk",{"rel":"self",""" +
            """"type":"application/activity+json","href":"https://example.social/users/alice"}]}"""
        val resolver = resolverWith(
            "https://example.social/.well-known/webfinger?resource=acct:alice@example.social" to body,
            ACTOR_ID to ACTOR_JSON,
        )
        assertEquals(ACTOR_ID, resolver.resolve("@alice@example.social").actorId)
    }

    @Test
    fun webfingerSelfWithWrongTypeIsSkipped() {
        val body = """{"links":[{"rel":"self","type":"text/html","href":"https://example.social/@alice"}]}"""
        val resolver = resolverWith(
            "https://example.social/.well-known/webfinger?resource=acct:alice@example.social" to body,
        )
        val err = assertFailsWith<ApiException> { resolver.resolve("@alice@example.social") }
        assertEquals(HttpStatus.NOT_FOUND, err.status)
    }
}
