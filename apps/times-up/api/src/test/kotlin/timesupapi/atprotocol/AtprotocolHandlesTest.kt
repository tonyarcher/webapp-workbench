package timesupapi.atprotocol

import timesupapi.platform.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs

class AtprotocolHandlesTest {
    @Test
    fun atHandleParses() {
        val target = parseAtprotocolInput("@alice.bsky.social")
        assertEquals("alice.bsky.social", assertIs<AtprotocolTarget.Handle>(target).name)
    }

    @Test
    fun bareHandleParsesAndLowercases() {
        val target = parseAtprotocolInput("Alice.Bsky.Social")
        assertEquals("alice.bsky.social", assertIs<AtprotocolTarget.Handle>(target).name)
    }

    @Test
    fun didParsesDirectly() {
        val target = parseAtprotocolInput("did:plc:z72i7hdynmk6r22z27h6tvur")
        assertEquals("did:plc:z72i7hdynmk6r22z27h6tvur", assertIs<AtprotocolTarget.Did>(target).did)
    }

    @Test
    fun atUriParsesToDid() {
        val target = parseAtprotocolInput("at://did:web:example.com")
        assertEquals("did:web:example.com", assertIs<AtprotocolTarget.Did>(target).did)
    }

    @Test
    fun profileUrlParsesHandle() {
        val target = parseAtprotocolInput("https://bsky.app/profile/alice.bsky.social")
        assertEquals("alice.bsky.social", assertIs<AtprotocolTarget.Handle>(target).name)
    }

    @Test
    fun badInputsRejected() {
        val bad = listOf(
            "",
            "alice",
            "alice@localhost",
            "alice@127.0.0.1",
            "alice@exam_ple.com",
            "alice@example",
            "alice@example.c",
            "did:plc:",
            "did:example:abc",
            "https://example.com/notaprofile",
        )
        for (input in bad) {
            assertFailsWith<ApiException>(input) { parseAtprotocolInput(input) }
        }
    }

    @Test
    fun didUriRoundTrips() {
        assertEquals("at://did:plc:abc", didUri("did:plc:abc"))
        assertEquals("did:plc:abc", didOf("at://did:plc:abc"))
    }

    @Test
    fun labelLength63ParsesAnd64Rejected() {
        val ok = parseAtprotocolInput("a".repeat(63) + ".com")
        assertIs<AtprotocolTarget.Handle>(ok)
        assertFailsWith<ApiException> { parseAtprotocolInput("a".repeat(64) + ".com") }
    }

    @Test
    fun numericLabelsAndDigitTld() {
        val target = parseAtprotocolInput("123.456.com")
        assertEquals("123.456.com", assertIs<AtprotocolTarget.Handle>(target).name)
        assertFailsWith<ApiException> { parseAtprotocolInput("example.c0m") }
    }
}
