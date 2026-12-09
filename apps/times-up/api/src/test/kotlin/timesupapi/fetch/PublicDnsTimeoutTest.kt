package timesupapi.fetch

import java.net.InetAddress
import java.util.concurrent.CountDownLatch
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class PublicDnsTimeoutTest {
    @Test
    fun stalledLookupFailsFastInsteadOfPinningTheThread() {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val resolver = PublicDnsResolver(allowLocal = true, resolve = { _ ->
            entered.countDown()
            release.await()
            arrayOf(InetAddress.getByName("127.0.0.1"))
        })
        val startMs = System.currentTimeMillis()
        val err = assertFailsWith<java.io.IOException> {
            resolver.lookup("stalled.invalid")
        }
        val elapsedMs = System.currentTimeMillis() - startMs
        assertTrue(entered.await(10, java.util.concurrent.TimeUnit.SECONDS), "resolve ran")
        assertTrue(err.message?.contains("timed out", ignoreCase = true) == true, "timeout, not hang")
        assertTrue(elapsedMs < 30_000, "bounded wait, took $elapsedMs ms")
        release.countDown()
    }

    @Test
    fun dnsFailurePassesThroughUnwrapped() {
        val resolver = PublicDnsResolver(allowLocal = true, resolve = { _ ->
            throw java.net.UnknownHostException("missing.invalid")
        })
        val err = assertFailsWith<java.net.UnknownHostException> {
            resolver.lookup("missing.invalid")
        }
        assertEquals("missing.invalid", err.message)
    }

    @Test
    fun concurrentLookupsForOneHostShareASingleResolution() {
        val calls = java.util.concurrent.atomic.AtomicInteger(0)
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val resolver = PublicDnsResolver(allowLocal = true, resolve = { _ ->
            calls.incrementAndGet()
            entered.countDown()
            release.await()
            arrayOf(InetAddress.getByName("127.0.0.1"))
        })
        val results = runConcurrentLookups(resolver, entered, release)
        assertEquals(1, calls.get())
        assertEquals(5, results)
    }

    private fun runConcurrentLookups(
        resolver: PublicDnsResolver,
        entered: CountDownLatch,
        release: CountDownLatch,
    ): Int {
        val results = java.util.concurrent.ConcurrentLinkedQueue<List<InetAddress>>()
        val barrier = java.util.concurrent.CyclicBarrier(6)
        val calling = CountDownLatch(5)
        val threads = List(5) {
            Thread {
                barrier.await()
                calling.countDown()
                results.add(resolver.lookup("shared.invalid"))
            }
        }
        threads.forEach { it.start() }
        barrier.await()
        entered.await()
        calling.await()
        release.countDown()
        threads.forEach { it.join() }
        return results.size
    }

    @Test
    fun fastLookupStillResolvesAndPins() {
        var calls = 0
        val resolver = PublicDnsResolver(allowLocal = true, resolve = { _ ->
            calls++
            arrayOf(InetAddress.getByName("127.0.0.1"))
        })
        val first = resolver.lookup("fast.invalid")
        val second = resolver.lookup("fast.invalid")
        assertEquals(first, second)
        assertEquals(1, calls)
    }
}
