package timesupapi.fetch

import timesupapi.platform.isPrivateIp
import java.io.IOException
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Validates URL shape without performing a separate, unpinned DNS lookup. */
fun assertPublicUrl(raw: String, allowLocal: Boolean) {
    val url = URI(raw).toURL()
    require(url.protocol == "http" || url.protocol == "https") { "Only http/https URLs are allowed" }
    require(url.userInfo == null) { "URLs with credentials are not allowed" }
    require(url.host.isNotBlank()) { "URL host is required" }
    if (allowLocal) return
}

/**
 * Resolves once, validates every address, and pins the result for the transport
 * that uses this resolver. The connection therefore cannot observe a different
 * DNS answer between validation and connect (DNS rebinding).
 */
class PublicDnsResolver(
    val allowLocal: Boolean,
    private val resolve: (String) -> Array<InetAddress> = InetAddress::getAllByName,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private data class Pinned(val addresses: List<InetAddress>, val expiresAt: Long)

    private val pinned = ConcurrentHashMap<String, Pinned>()
    private val inFlight = ConcurrentHashMap<String, CompletableFuture<List<InetAddress>>>()

    fun lookup(host: String): List<InetAddress> {
        val key = host.lowercase().removePrefix("[").removeSuffix("]")
        val nowMs = now()
        pinned[key]?.takeIf { it.expiresAt > nowMs }?.let { return it.addresses }
        val future = inFlight.computeIfAbsent(key) {
            CompletableFuture.supplyAsync({ resolve(key).toList() }, dnsPool)
        }
        try {
            val addresses = joinFuture(future)
            require(
                addresses.isNotEmpty() &&
                    (allowLocal || addresses.none { unsafeAddress(it) }),
            ) {
                "Refusing to fetch a private address"
            }
            // Pin BEFORE removing the in-flight entry (in finally): a latecomer
            // then always sees either the shared future or the pin, never a
            // window where a second resolution starts. Removal via async
            // whenComplete lagged behind join() and defeated the pin TTL.
            val entry = Pinned(addresses, nowMs + PIN_MS)
            pinned[key] = entry
            return entry.addresses
        } finally {
            inFlight.remove(key, future)
        }
    }

    /**
     * Plain DNS has no timeout: a stalled resolver pins the calling request
     * thread indefinitely. Cap the wait and fail the fetch instead. Lookups
     * run on an isolated daemon pool so a stall can never exhaust the shared
     * pool, and concurrent lookups for one host share a single resolution.
     */
    private fun joinFuture(future: CompletableFuture<List<InetAddress>>): List<InetAddress> = try {
        future.orTimeout(LOOKUP_TIMEOUT_MS, TimeUnit.MILLISECONDS).join()
    } catch (err: CompletionException) {
        // IO failures (like UnknownHostException) keep their shape so callers
        // report them precisely; anything else is a stuck lookup.
        throw when (val cause = err.cause) {
            is IOException -> cause
            else -> java.net.SocketTimeoutException("DNS lookup timed out").also { it.initCause(err) }
        }
    }

    private fun unsafeAddress(address: InetAddress): Boolean {
        val firstOctet = address.hostAddress.substringBefore('.').toIntOrNull()
        return address.isAnyLocalAddress ||
            address.isLoopbackAddress ||
            address.isLinkLocalAddress ||
            address.isSiteLocalAddress ||
            address.isMulticastAddress ||
            (firstOctet != null && firstOctet >= FIRST_MULTICAST_OCTET) ||
            (address is Inet6Address && !address.isGlobalUnicastV6()) ||
            isPrivateIp(address.hostAddress)
    }

    private fun Inet6Address.isGlobalUnicastV6(): Boolean = (address[0].toInt() and GLOBAL_PREFIX_MASK) == GLOBAL_PREFIX

    private companion object {
        const val LOOKUP_TIMEOUT_MS = 5_000L
        const val PIN_MS = 5 * 60_000L
        const val FIRST_MULTICAST_OCTET = 224
        const val GLOBAL_PREFIX_MASK = 0xe0
        const val GLOBAL_PREFIX = 0x20

        /** Isolated pool: stalled lookups park daemon threads here, never in the shared pool. */
        val dnsPool = Executors.newCachedThreadPool { task ->
            Thread(task, "timesup-dns").apply { isDaemon = true }
        }
    }
}
