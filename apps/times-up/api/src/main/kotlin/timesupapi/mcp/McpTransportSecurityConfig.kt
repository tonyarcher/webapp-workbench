package timesupapi.mcp

import io.modelcontextprotocol.server.transport.DefaultServerTransportSecurityValidator
import io.modelcontextprotocol.server.transport.ServerHttpHeaderValidator
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import java.net.URI

/**
 * Origin/Host validation for the Spring AI MODERN transport (#572).
 * The SDK default rejects browser Origin headers that do not match its
 * built-in allowlist, and behind the gateway the public origin
 * (PUBLIC_ORIGIN, e.g. https://thinkpad.lan) is never on it — so every
 * browser MCP call died with 403 "Invalid Origin header" while the
 * hand-rolled /mcp transport worked. Allow the configured public origin
 * plus loopback dev origins; token auth still gates every call.
 */
@Configuration
class McpTransportSecurityConfig {
    @Bean
    fun serverHttpHeaderValidator(): ServerHttpHeaderValidator = buildValidator(publicOrigin())
}

private const val HTTP_DEFAULT_PORT = 80
private const val HTTPS_DEFAULT_PORT = 443

private val LOOPBACK_ORIGINS = listOf(
    "http://localhost:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:3001",
)

private val LOOPBACK_HOSTS = listOf(
    "localhost",
    "127.0.0.1",
    "localhost:3000",
    "localhost:3001",
    "127.0.0.1:3000",
    "127.0.0.1:3001",
)

internal fun buildValidator(origin: String?): ServerHttpHeaderValidator {
    val origins = mutableListOf<String>()
    val hosts = mutableListOf<String>()
    if (origin != null) {
        origins += origin
        originHost(origin)?.let { hosts += it }
    }
    origins += LOOPBACK_ORIGINS
    hosts += LOOPBACK_HOSTS
    return DefaultServerTransportSecurityValidator.builder()
        .allowedOrigins(origins.distinct())
        .allowedHosts(hosts.distinct())
        .build()
}

internal fun publicOrigin(env: (String) -> String? = { System.getenv(it) }): String? {
    val raw = env("PUBLIC_ORIGIN")?.trim()?.trimEnd('/')?.takeIf { it.isNotEmpty() } ?: return null
    val uri = runCatching { URI(raw) }.getOrNull() ?: return null
    val scheme = uri.scheme?.lowercase() ?: return null
    val host = uri.host?.lowercase() ?: return null
    val port = uri.port
    val keepPort = port > 0 && !isDefaultPort(scheme, port)
    return if (keepPort) "$scheme://$host:$port" else "$scheme://$host"
}

internal fun originHost(origin: String): String? {
    val uri = runCatching { URI(origin) }.getOrNull() ?: return null
    val host = uri.host?.lowercase() ?: return null
    val scheme = uri.scheme?.lowercase()
    val port = uri.port
    val keepPort = port > 0 && scheme != null && !isDefaultPort(scheme, port)
    return if (keepPort) "$host:$port" else host
}

private fun isDefaultPort(scheme: String, port: Int): Boolean =
    (scheme == "https" && port == HTTPS_DEFAULT_PORT) || (scheme == "http" && port == HTTP_DEFAULT_PORT)
