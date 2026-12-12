package timesupapi.activitypub

import timesupapi.platform.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertTrue

class ActivityPubHandlesTest {
    @Test
    fun atUserAtInstanceParses() {
        val target = parseApInput("@alice@example.social")
        val nick = assertIs<ApTarget.Nick>(target)
        assertEquals(ApHandle("alice", "example.social"), nick.handle)
    }

    @Test
    fun bareUserAtInstanceParses() {
        val target = parseApInput("alice@example.social")
        val nick = assertIs<ApTarget.Nick>(target)
        assertEquals("alice", nick.handle.user)
        assertEquals("example.social", nick.handle.instance)
    }

    @Test
    fun acctPrefixParses() {
        val target = parseApInput("acct:alice@example.social")
        val nick = assertIs<ApTarget.Nick>(target)
        assertEquals(ApHandle("alice", "example.social"), nick.handle)
    }

    @Test
    fun uppercaseInstanceLowercased() {
        val nick = assertIs<ApTarget.Nick>(parseApInput("alice@Example.Social"))
        assertEquals("example.social", nick.handle.instance)
    }

    @Test
    fun dottedUserParses() {
        val nick = assertIs<ApTarget.Nick>(parseApInput("alice.b-c_d@example.social"))
        assertEquals("alice.b-c_d", nick.handle.user)
    }

    @Test
    fun actorUrlParsesDirect() {
        val target = parseApInput("https://example.social/users/alice")
        val actor = assertIs<ApTarget.Actor>(target)
        assertEquals("https://example.social/users/alice", actor.url)
    }

    @Test
    fun canonicalHandleFormats() {
        assertEquals("@alice@example.social", canonicalHandle(ApHandle("alice", "example.social")))
    }

    @Test
    fun webfingerUrlFormats() {
        val url = webfingerUrl(ApHandle("alice", "example.social"))
        assertEquals(
            "https://example.social/.well-known/webfinger?resource=acct:alice@example.social",
            url,
        )
    }

    @Test
    fun blankInputsRejected() {
        assertFailsWith<ApiException> { parseApInput(null) }
        assertFailsWith<ApiException> { parseApInput("   ") }
    }

    @Test
    fun malformedHandlesRejected() {
        for (bad in listOf("alice", "@alice", "alice@", "@", "a@b@c", "al ice@example.social")) {
            assertFailsWith<ApiException>(bad) { parseApInput(bad) }
        }
    }

    @Test
    fun badUsersRejected() {
        for (bad in listOf("a/b@example.social", "a!b@example.social", "@example.social")) {
            assertFailsWith<ApiException>(bad) { parseApInput(bad) }
        }
    }

    @Test
    fun localInstancesRejected() {
        val bad = listOf(
            "alice@localhost",
            "alice@127.0.0.1",
            "alice@[::1]",
            "alice@example",
            "alice@example.local",
            "alice@example.invalid",
            "alice@example.test",
            "alice@foo.localhost",
            "alice@example.social:8080",
        )
        for (input in bad) {
            assertFailsWith<ApiException>(input) { parseApInput(input) }
        }
    }

    @Test
    fun actorUrlsValidated() {
        assertFailsWith<ApiException> { parseApInput("https://localhost/users/alice") }
        assertFailsWith<ApiException> { parseApInput("https://example.social") }
        assertFailsWith<ApiException> { parseApInput("http://example.social:8080/users/alice") }
        assertFailsWith<ApiException> { parseApInput("ftp://example.social/users/alice") }
    }

    @Test
    fun errorMentionsHandle() {
        val err = assertFailsWith<ApiException> { parseApInput("nope") }
        assertTrue(err.message!!.isNotEmpty())
        assertEquals(400, err.status.value())
    }

    @Test
    fun malformedInstanceLabelsRejected() {
        val long = "a".repeat(64)
        val bad = listOf(
            "alice@$long.example.com",
            "alice@-bad.example.com",
            "alice@bad-.example.com",
            "alice@example.123",
            "alice@a_b.example.com",
        )
        for (input in bad) {
            assertFailsWith<ApiException>(input) { parseApInput(input) }
        }
    }

    @Test
    fun moreMalformedInstancesRejected() {
        val bad = listOf(
            "alice@a_b.example.com",
            "alice@example.c-m",
            "alice@" + "a".repeat(250) + ".com",
        )
        for (input in bad) {
            assertFailsWith<ApiException>(input) { parseApInput(input) }
        }
        assertEquals("x.io", parseApInput("a@x.io").let { (it as ApTarget.Nick).handle.instance })
        assertEquals("al1ce", parseApInput("al1ce@w1.example.com").let { (it as ApTarget.Nick).handle.user })
    }
}
