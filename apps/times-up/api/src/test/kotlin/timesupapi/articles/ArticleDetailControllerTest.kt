package timesupapi.articles

import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.test.web.servlet.get
import timesupapi.feeds.UserEntity
import timesupapi.interests.SourceEntity
import timesupapi.platform.WebSliceTestBase
import java.util.Optional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ArticleDetailControllerTest : WebSliceTestBase() {

    private fun auth(uid: UUID) {
        val jwt = Jwt.withTokenValue("tok")
            .header("alg", "RS256")
            .claim("sub", "u1")
            .claim("aud", listOf("times-up"))
            .build()
        whenever(decoder.decode(any())).thenReturn(jwt)
        whenever(users.findBySubject("u1")).thenReturn(UserEntity(id = uid, subject = "u1"))
    }

    @Test
    fun returnsOwnedArticleWithoutBody() {
        val uid = UUID.randomUUID()
        val feedId = UUID.randomUUID()
        auth(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(listOf(feedId))
        whenever(articles.findById("a1")).thenReturn(
            Optional.of(ArticleEntity(id = "a1", feedId = feedId, guid = "g1", title = "Deep link")),
        )
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("a1"))).thenReturn(emptyList())
        whenever(scores.findById("a1")).thenReturn(Optional.empty())

        val res = mvc.get("/articles/a1") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
        }.andReturn()

        assertEquals(200, res.response.status)
        assertTrue(res.response.contentAsString.contains(""""title":"Deep link""""))
        assertTrue(!res.response.contentAsString.contains("\"content\""))
    }

    @Test
    fun approvedSourceArticleOpensWithoutSubscription() {
        val uid = UUID.randomUUID()
        val feedId = UUID.randomUUID()
        auth(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(emptyList())
        whenever(sources.findByUserId(uid)).thenReturn(
            listOf(SourceEntity(userId = uid, label = "Reuters", key = "reuters", feedId = feedId)),
        )
        whenever(articles.findById("a1")).thenReturn(
            Optional.of(ArticleEntity(id = "a1", feedId = feedId, guid = "g1", title = "Source story")),
        )
        whenever(states.findByUserIdAndArticleIdIn(uid, listOf("a1"))).thenReturn(emptyList())
        whenever(scores.findById("a1")).thenReturn(Optional.empty())

        val res = mvc.get("/articles/a1") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
        }.andReturn()

        assertEquals(200, res.response.status)
        assertTrue(res.response.contentAsString.contains(""""title":"Source story""""))
    }

    @Test
    fun unownedArticleIsNotFound() {
        val uid = UUID.randomUUID()
        auth(uid)
        whenever(subs.findFeedIdsByUserId(uid)).thenReturn(emptyList())
        whenever(articles.findById("a1")).thenReturn(
            Optional.of(ArticleEntity(id = "a1", feedId = UUID.randomUUID(), guid = "g1", title = "Private")),
        )

        val res = mvc.get("/articles/a1") {
            header("X-Api-Version", "1")
            header("Authorization", "Bearer t")
        }.andReturn()

        assertEquals(404, res.response.status)
    }

    @Test
    fun missingVersionIsNotFound() {
        auth(UUID.randomUUID())
        val res = mvc.get("/articles/a1") {
            header("Authorization", "Bearer t")
        }.andReturn()
        assertEquals(404, res.response.status)
    }

    @Test
    fun missingTokenIsUnauthorized() {
        val res = mvc.get("/articles/a1") {
            header("X-Api-Version", "1")
        }.andReturn()
        assertEquals(401, res.response.status)
    }
}
