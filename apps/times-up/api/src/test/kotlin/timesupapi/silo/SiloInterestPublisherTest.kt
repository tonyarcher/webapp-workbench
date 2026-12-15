package timesupapi.silo

import com.fasterxml.jackson.databind.ObjectMapper
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import timesupapi.interests.InterestEntity
import timesupapi.interests.InterestRepo
import timesupapi.interests.LaneResult
import timesupapi.interests.LaneRow
import timesupapi.interests.MuteRuleEntity
import timesupapi.interests.MuteService
import timesupapi.interests.PromotionLaneService
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SiloInterestPublisherTest {
    private class Capture {
        var body: String = ""
        var token: String? = null
        var uri: String = ""
        var calls: Int = 0
    }

    private class FakeClient(private val capture: Capture, private val status: Int = 200) : HttpClient() {
        override fun <T> send(request: HttpRequest, handler: HttpResponse.BodyHandler<T>): HttpResponse<T> {
            capture.calls++
            capture.uri = request.uri().toString()
            capture.token = request.headers().firstValue("X-Silo-Token").orElse(null)
            capture.body = String(collect(request), Charsets.UTF_8)
            @Suppress("UNCHECKED_CAST")
            return FakeResponse(status, request) as HttpResponse<T>
        }

        override fun <T> sendAsync(
            request: HttpRequest,
            handler: HttpResponse.BodyHandler<T>,
        ): CompletableFuture<HttpResponse<T>> = CompletableFuture.failedFuture(UnsupportedOperationException())

        override fun <T> sendAsync(
            request: HttpRequest,
            handler: HttpResponse.BodyHandler<T>,
            pushPromiseHandler: HttpResponse.PushPromiseHandler<T>?,
        ): CompletableFuture<HttpResponse<T>> = CompletableFuture.failedFuture(UnsupportedOperationException())

        override fun cookieHandler(): java.util.Optional<java.net.CookieHandler> = java.util.Optional.empty()
        override fun executor(): java.util.Optional<java.util.concurrent.Executor> = java.util.Optional.empty()
        override fun connectTimeout(): java.util.Optional<java.time.Duration> = java.util.Optional.empty()
        override fun followRedirects(): Redirect = Redirect.NEVER
        override fun proxy(): java.util.Optional<java.net.ProxySelector> = java.util.Optional.empty()
        override fun sslContext(): javax.net.ssl.SSLContext = javax.net.ssl.SSLContext.getDefault()
        override fun sslParameters(): javax.net.ssl.SSLParameters = javax.net.ssl.SSLParameters()
        override fun authenticator(): java.util.Optional<java.net.Authenticator> = java.util.Optional.empty()
        override fun version(): Version = Version.HTTP_1_1

        private fun collect(request: HttpRequest): ByteArray {
            val publisher = request.bodyPublisher().orElseGet { HttpRequest.BodyPublishers.noBody() }
            val collector = Collector()
            publisher.subscribe(collector)
            collector.latch.await()
            return collector.chunks.fold(ByteArray(0)) { acc, chunk -> acc + chunk }
        }

        private class Collector : java.util.concurrent.Flow.Subscriber<java.nio.ByteBuffer> {
            val latch = CountDownLatch(1)
            val chunks = CopyOnWriteArrayList<ByteArray>()

            override fun onSubscribe(subscription: java.util.concurrent.Flow.Subscription) {
                subscription.request(Long.MAX_VALUE)
            }

            override fun onNext(item: java.nio.ByteBuffer) {
                val copy = ByteArray(item.remaining())
                item.get(copy)
                chunks.add(copy)
            }

            override fun onError(throwable: Throwable?) {
                latch.countDown()
            }
            override fun onComplete() {
                latch.countDown()
            }
        }
    }

    private class FakeResponse(private val code: Int, private val req: HttpRequest) : HttpResponse<Void> {
        override fun statusCode(): Int = code
        override fun body(): Void? = null
        override fun headers(): java.net.http.HttpHeaders = java.net.http.HttpHeaders.of(emptyMap()) { _, _ -> true }
        override fun version(): HttpClient.Version = HttpClient.Version.HTTP_1_1
        override fun request(): HttpRequest = req
        override fun uri(): java.net.URI = req.uri()
        override fun previousResponse(): java.util.Optional<HttpResponse<Void>> = java.util.Optional.empty()
        override fun sslSession(): java.util.Optional<javax.net.ssl.SSLSession> = java.util.Optional.empty()
    }

    private val userId = UUID.fromString("11111111-1111-1111-1111-111111111111")
    private val lane: PromotionLaneService = mock()
    private val mutes: MuteService = mock()
    private val interests: InterestRepo = mock()
    private val mapper = ObjectMapper()

    private fun publisher(client: HttpClient): SiloInterestPublisher =
        HttpSiloInterestPublisher(lane, mutes, interests, "http://silo:3000/", "tok123", client, mapper)

    private fun interest(key: String, weight: Double, enabled: Boolean = true): InterestEntity =
        InterestEntity(userId = userId, kind = "TOPIC", key = key, label = key, weight = weight, enabled = enabled)

    private fun muteRule(terms: String): MuteRuleEntity = MuteRuleEntity(
        userId = userId,
        terms = terms,
        matchTarget = "title",
        matchMode = "plain",
        enabled = true,
        scopeKind = "all",
    )

    @Test
    fun `snapshot bounds interests refs and muted keys without body fields`() {
        val snap = snapshotFixture()

        assertEquals(2, snap.interests.size)
        assertEquals(listOf("energy", "climate"), snap.interests.map { it.key })
        assertEquals(listOf("sports", "weather"), snap.mutedKeys)
        assertEquals(listOf("article-1", "article-2"), snap.sourceRefs.map { it.sourceId })
        assertEquals(listOf("energy", "climate"), snap.sourceRefs.map { it.interestKey })
    }

    @Test
    fun `snapshot truncates oversized inputs`() {
        val manyInterests = (1..600).map { interest("k$it", 1.0) }
        val manyRows = (1..600).map {
            LaneRow(articleId = "a$it", title = "T$it", score = 1.0, reason = "r", interestKey = "k$it")
        }

        val snap = interestSnapshot(userId, manyInterests, manyRows, emptyList(), Instant.parse("2026-12-13T12:00:00Z"))

        assertEquals(500, snap.interests.size)
        assertEquals(100, snap.sourceRefs.size)
    }

    @Test
    fun `http publisher sends token to the user context endpoint`() {
        val capture = Capture()
        stubPublisherInputs()

        publisher(FakeClient(capture)).publish(userId)

        assertEquals(1, capture.calls)
        assertEquals("http://silo:3000/internal/users/$userId/interest-context", capture.uri)
        assertEquals("tok123", capture.token)
        assertTrue(capture.body.contains(""""sourceKind":"timesup_article""""))
        assertTrue(capture.body.contains(""""sourceId":"article-1""""))
        assertFalse(capture.body.contains("excerpt"))
        assertFalse(capture.body.contains("summary"))
    }

    @Test
    fun `disabled silo url is a no op`() {
        val capture = Capture()
        val disabled = HttpSiloInterestPublisher(lane, mutes, interests, null, "tok", FakeClient(capture), mapper)

        disabled.publish(userId)

        assertEquals(0, capture.calls)
    }

    @Test
    fun `http failures surface from publish and are swallowed by publishQuietly`() {
        val capture = Capture()
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(lane.build(userId)).thenReturn(LaneResult(0, emptyList()))
        whenever(mutes.list(userId)).thenReturn(emptyList())
        val failing = publisher(FakeClient(capture, status = 503))

        assertFailsWith<IllegalStateException> { failing.publish(userId) }
        publishInterestQuietly(failing, userId)
    }

    private fun laneRow(articleId: String, title: String, score: Double, interestKey: String): LaneRow = LaneRow(
        articleId = articleId,
        title = title,
        score = score,
        reason =
        "matched interest: " + interestKey.replaceFirstChar { it.titlecase() },
        interestKey = interestKey,
    )

    private fun snapshotFixture(): InterestContextSnapshot {
        val interests =
            listOf(interest("energy", 2.5), interest("climate", 1.5), interest("disabled", 9.0, enabled = false))
        val rows =
            listOf(
                laneRow("article-1", "Energy story", 1.25, "energy"),
                laneRow("article-2", "Climate story", 0.75, "climate"),
            )
        return interestSnapshot(
            userId,
            interests,
            rows,
            listOf(muteRule("Sports, Weather")),
            Instant.parse("2026-12-13T12:00:00Z"),
        )
    }

    private fun stubPublisherInputs() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(listOf(interest("energy", 2.5)))
        whenever(lane.build(userId)).thenReturn(
            LaneResult(
                Instant.parse("2026-12-13T12:00:00Z").toEpochMilli(),
                listOf(
                    LaneRow(
                        articleId = "article-1",
                        title = "Energy story",
                        score = 1.25,
                        reason = "matched interest: Energy",
                        interestKey = "energy",
                    ),
                ),
            ),
        )
        whenever(mutes.list(userId)).thenReturn(emptyList())
    }

    @Test
    fun `snapshot filters blanks duplicates disabled rules and blank lane refs`() {
        val interests = listOf(
            interest("energy", 2.0),
            interest("energy", 1.0),
            interest("", 1.0),
            InterestEntity(userId = userId, kind = "", key = "blank-kind", label = "Blank", weight = 1.0),
            interest("climate", 1.0),
        )
        val rows = listOf(
            LaneRow(articleId = " ", title = "Blank", score = 1.0, reason = "r"),
            LaneRow(articleId = "article-1", title = "Energy", score = 1.0, reason = "r", interestKey = "energy"),
            LaneRow(articleId = "article-1", title = "Duplicate", score = 0.5, reason = "dup", interestKey = "energy"),
        )
        val rules = listOf(
            muteRule(" Sports, ,Weather ").apply { enabled = false },
            muteRule("Breaking"),
            muteRule("a".repeat(600)),
        )

        val snap = interestSnapshot(userId, interests, rows, rules, Instant.parse("2026-12-13T12:00:00Z"))

        assertEquals(listOf("energy", "climate"), snap.interests.map { it.key })
        assertEquals(listOf("article-1"), snap.sourceRefs.map { it.sourceId })
        assertEquals(listOf("a".repeat(600), "breaking"), snap.mutedKeys)
    }

    @Test
    fun `payload includes optional source ref fields`() {
        val payload = interestContextPayload(payloadSnapshot())
        val refs = payload["sourceRefs"] as List<*>
        val first = refs.first() as Map<*, *>

        assertEquals("https://example.test/a", first["url"])
        assertEquals("2026-12-13T11:00:00Z", first["publishedAt"])
        assertEquals(1.5, first["score"] as Double)
    }

    private fun payloadSnapshot(): InterestContextSnapshot {
        val ref = SourceRefSnapshotItem(
            sourceKind = "timesup_article",
            sourceId = "article-9",
            url = "https://example.test/a",
            title = "Title",
            publishedAt = Instant.parse("2026-12-13T11:00:00Z"),
            score = 1.5,
            reason = "reason",
            interestKey = "energy",
        )
        return InterestContextSnapshot(
            userId,
            Instant.parse("2026-12-13T12:00:00Z"),
            emptyList(),
            emptyList(),
            listOf(ref),
        )
    }

    @Test
    fun `quiet publisher swallows a missing silo token failure`() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(lane.build(userId)).thenReturn(LaneResult(0, emptyList()))
        whenever(mutes.list(userId)).thenReturn(emptyList())
        val failing =
            HttpSiloInterestPublisher(
                lane,
                mutes,
                interests,
                "http://silo:3000",
                " ",
                FakeClient(Capture(), status = 503),
                mapper,
            )

        publishInterestQuietly(failing, userId)
    }

    @Test
    fun `pre-send failure is recorded as failed publish status`() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(lane.build(userId)).thenThrow(IllegalStateException("lane boom"))
        val capture = Capture()
        val publisher = publisher(FakeClient(capture))

        assertFailsWith<IllegalStateException> { publisher.publish(userId) }

        val status = publisher.lastPublish(userId)
        assertEquals(false, status?.ok)
        assertEquals("IllegalStateException", status?.error)
        assertEquals(0, capture.calls)
    }

    @Test
    fun `missing silo base url records not-configured status without throwing`() {
        val publisher = HttpSiloInterestPublisher(lane, mutes, interests, null, "tok123", FakeClient(Capture()), mapper)

        publisher.publish(userId)

        val status = publisher.lastPublish(userId)
        assertEquals(false, status?.ok)
        assertEquals("silo not configured", status?.error)
    }

    @Test
    fun `null token publishes without token header`() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(lane.build(userId)).thenReturn(LaneResult(0, emptyList()))
        whenever(mutes.list(userId)).thenReturn(emptyList())
        val capture = Capture()
        val publisher =
            HttpSiloInterestPublisher(lane, mutes, interests, "http://silo:3000", null, FakeClient(capture), mapper)

        publisher.publish(userId)

        assertEquals(1, capture.calls)
        assertEquals(null, capture.token)
        assertEquals(true, publisher.lastPublish(userId)?.ok)
    }

    @Test
    fun `failure with null message records exception simple name`() {
        whenever(interests.findByUserIdAndEnabled(userId, true)).thenReturn(emptyList())
        whenever(lane.build(userId)).thenThrow(RuntimeException())
        val publisher = publisher(FakeClient(Capture()))

        assertFailsWith<RuntimeException> { publisher.publish(userId) }

        assertEquals("RuntimeException", publisher.lastPublish(userId)?.error)
    }
}
