package userapi.accounts

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import userapi.domain.FEDIVERSE_ERR_HOST
import userapi.domain.FEDIVERSE_ERR_REMOTE
import userapi.domain.FEDIVERSE_OAUTH_SCOPE
import java.io.InputStream
import java.net.InetAddress
import java.net.URI
import java.net.URLEncoder
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration

/**
 * JDK `HttpClient` Mastodon-compatible client. No new dependency.
 *
 * Hardened against a hostile or curious instance:
 *  - redirects are never followed (a 3xx is a failure, not a jump to another host);
 *  - connect and request timeouts are short;
 *  - response bodies are read to a hard cap before parsing;
 *  - the host is a validated DNS name (never an IP literal, never private), and
 *    its resolved addresses are checked against loopback/link-local/site-local/
 *    multicast/any-local.
 *
 * Residual: DNS rebinding can change the address between this check and the
 * connection the JDK makes. The instance is still always https and no redirects
 * are followed; a stricter fix would connect to the validated address with an
 * explicit `Host` header, which is out of scope here.
 *
 * `fetch` and `resolveAddresses` are constructor parameters (no defaults) so
 * request shaping, the body cap, status checks, and address filtering are tested
 * without a network. The production wiring lives in `config.FediverseConfig`.
 */
class JdkFediverseClient(
    private val mapper: ObjectMapper,
    private val readTimeout: Duration,
    private val fetch: (HttpRequest) -> HttpResponse<InputStream>,
    private val resolveAddresses: (String) -> Array<InetAddress>,
) : FediverseClient {

    override fun registerApp(host: String, redirectUri: String, clientName: String, website: String?): FediverseApp {
        assertPublicHost(host)
        val fields = mutableListOf(
            "client_name" to clientName,
            "redirect_uris" to redirectUri,
            "scopes" to FEDIVERSE_OAUTH_SCOPE,
        )
        if (website != null) fields += "website" to website
        val body = send(postForm(url(host, "/api/v1/apps"), form(*fields.toTypedArray())))
        val node = parse(mapper, body)
        val clientId = node.text("client_id")
        val clientSecret = node.text("client_secret")
        if (clientId.isBlank() || clientSecret.isBlank()) failRemote()
        return FediverseApp(clientId = clientId, clientSecret = clientSecret)
    }

    override fun exchangeCode(host: String, app: FediverseApp, redirectUri: String, code: String): String {
        assertPublicHost(host)
        val body = form(
            "client_id" to app.clientId,
            "client_secret" to app.clientSecret,
            "redirect_uri" to redirectUri,
            "grant_type" to "authorization_code",
            "code" to code,
            "scope" to FEDIVERSE_OAUTH_SCOPE,
        )
        val token = parse(mapper, send(postForm(url(host, "/oauth/token"), body))).text("access_token")
        if (token.isBlank()) failRemote()
        return token
    }

    override fun verifyCredentials(host: String, accessToken: String): FediverseAccount {
        assertPublicHost(host)
        val request = HttpRequest.newBuilder(URI.create(url(host, "/api/v1/accounts/verify_credentials")))
            .timeout(readTimeout)
            .header("Accept", "application/json")
            .header("Authorization", "Bearer $accessToken")
            .GET()
            .build()
        val node = parse(mapper, send(request))
        val id = node.text("id")
        val username = node.text("username")
        if (id.isBlank() || username.isBlank()) failRemote()
        return FediverseAccount(id = id, username = username, acct = node.text("acct").ifBlank { username })
    }

    private fun postForm(url: String, body: String): HttpRequest = HttpRequest.newBuilder(URI.create(url))
        .timeout(readTimeout)
        .header("Accept", "application/json")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .POST(HttpRequest.BodyPublishers.ofString(body))
        .build()

    /** Send, require 2xx, read to a bounded string. Never logs request or response. */
    private fun send(request: HttpRequest): String {
        val response: HttpResponse<InputStream> = runCatching { fetch(request) }.getOrNull() ?: failRemote()
        return response.body().use { input ->
            val bytes = runCatching { input.readNBytes(MAX_BODY_BYTES + 1) }.getOrNull() ?: failRemote()
            if (response.statusCode() !in HTTP_OK_RANGE || bytes.size > MAX_BODY_BYTES) failRemote()
            bytes.toString(Charsets.UTF_8)
        }
    }

    /** Reject a host that resolves to a non-public address. See class note on rebinding. */
    private fun assertPublicHost(host: String) {
        val addresses = runCatching { resolveAddresses(host) }.getOrNull()
        if (addresses == null || addresses.isEmpty()) failHost()
        if (addresses.any { it.isUnsafeAddress() }) failHost()
    }

    private companion object {
        /** Mastodon account/app bodies are a few KB; anything larger is a hostile or broken instance. */
        const val MAX_BODY_BYTES: Int = 64 * 1024

        val HTTP_OK_RANGE: IntRange = 200..299
    }
}

// ---- pure helpers, file-private ----

private fun failRemote(): Nothing = throw FediverseException(FEDIVERSE_ERR_REMOTE)
private fun failHost(): Nothing = throw FediverseException(FEDIVERSE_ERR_HOST)

private fun url(host: String, path: String): String = "https://$host$path"

private fun form(vararg pairs: Pair<String, String>): String =
    pairs.joinToString("&") { (k, v) -> enc(k) + "=" + enc(v) }

private fun enc(value: String): String = URLEncoder.encode(value, Charsets.UTF_8)

private fun parse(mapper: ObjectMapper, body: String): JsonNode = try {
    mapper.readTree(body)
} catch (_: Exception) {
    failRemote()
}

private fun InetAddress.isUnsafeAddress(): Boolean =
    isAnyLocalAddress || isLoopbackAddress || isLinkLocalAddress || isSiteLocalAddress || isMulticastAddress

private fun JsonNode.text(field: String): String {
    val node = get(field) ?: return ""
    return if (node.isTextual) node.asText() else ""
}
