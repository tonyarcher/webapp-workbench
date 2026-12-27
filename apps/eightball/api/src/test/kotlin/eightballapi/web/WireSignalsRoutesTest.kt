package eightballapi.web

import eightballapi.persist.UserEntity
import eightballapi.wire.WireSignal
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.post
import java.util.UUID
import kotlin.test.assertEquals

class WireSignalsRoutesTest : WebSliceTestBase() {
    private fun auth() {
        whenever(decoder.decode(any())).thenReturn(
            Jwt.withTokenValue("tok")
                .header("alg", "ES256")
                .claim("sub", "u1")
                .claim("preferred_username", "alice")
                .claim("aud", listOf("eightball"))
                .build(),
        )
    }

    private fun post(body: String, authorized: Boolean = true): ResultActionsDsl = mvc.post("/api/v1/wire/signals") {
        header("X-Api-Version", "1")
        if (authorized) header("Authorization", "Bearer t")
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    @Test
    fun unauthenticatedIs401() {
        val res = post("""{"signals":[{"kind":"hashtag","key":"FoodPrices","action":"more"}]}""", false)
            .andReturn()
        assertEquals(401, res.response.status)
    }

    @Test
    fun forwardsNormalizedSignalsToSilo() {
        auth()
        whenever(users.findBySubject("u1")).thenReturn(null)
        whenever(users.save(any<UserEntity>())).thenAnswer { args ->
            val saved = args.arguments[0] as UserEntity
            saved.id = UUID.fromString("11111111-1111-1111-1111-111111111111")
            saved
        }
        whenever(users.findBySubject(any())).thenAnswer { null }
        whenever(siloSignals.enabled).thenReturn(true)
        val res = post("""{"signals":[{"kind":"Hashtag","key":"#FoodPrices ","action":"MORE"}]}""").andReturn()
        assertEquals(200, res.response.status)
        assertEquals("""{"accepted":1,"forwarded":true}""", res.response.contentAsString)
        verify(
            siloSignals,
        ).send(any<UUID>(), org.mockito.kotlin.eq(listOf(WireSignal("hashtag", "foodprices", "more"))))
    }

    @Test
    fun disabledSiloStillAcceptsSignals() {
        auth()
        whenever(users.findBySubject("u1")).thenReturn(null)
        whenever(users.save(any<UserEntity>())).thenAnswer { it.arguments[0] as UserEntity }
        whenever(users.findBySubject(any())).thenAnswer { null }
        whenever(siloSignals.enabled).thenReturn(false)
        val res = post("""{"signals":[{"kind":"domain","key":"example.com","action":"open"}]}""").andReturn()
        assertEquals(200, res.response.status)
        assertEquals("""{"accepted":1,"forwarded":false}""", res.response.contentAsString)
    }

    @Test
    fun unknownKindIs400() {
        auth()
        val res = post("""{"signals":[{"kind":"password","key":"x","action":"more"}]}""").andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun invalidActionIs400() {
        auth()
        val res = post("""{"signals":[{"kind":"hashtag","key":"x","action":"rewrite"}]}""").andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun emptySignalsAre400() {
        auth()
        val res = post("""{"signals":[]}""").andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun tooManySignalsAre400() {
        auth()
        val body = (1..13).joinToString(",") { """{"kind":"hashtag","key":"k$it","action":"more"}""" }
        val res = post("""{"signals":[$body]}""").andReturn()
        assertEquals(400, res.response.status)
    }

    @Test
    fun siloFailureIsBestEffort() {
        auth()
        whenever(users.findBySubject("u1")).thenReturn(null)
        whenever(users.save(any<UserEntity>())).thenAnswer { args ->
            val saved = args.arguments[0] as UserEntity
            saved.id = UUID.fromString("11111111-1111-1111-1111-111111111111")
            saved
        }
        whenever(siloSignals.enabled).thenReturn(true)
        org.mockito.kotlin.doThrow(IllegalStateException("Silo answered 500"))
            .whenever(siloSignals).send(any<UUID>(), any())
        val res = post("""{"signals":[{"kind":"hashtag","key":"foodprices","action":"more"}]}""").andReturn()
        assertEquals(200, res.response.status)
        assertEquals("""{"accepted":1,"forwarded":false}""", res.response.contentAsString)
    }
}
