package timesupapi.platform
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.beans.factory.ObjectProvider
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment
import org.springframework.http.HttpMethod
import org.springframework.security.authorization.AuthorizationManager
import org.springframework.security.config.annotation.web.AuthorizeHttpRequestsDsl
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
import org.springframework.security.config.annotation.web.invoke
import org.springframework.security.config.http.SessionCreationPolicy
import org.springframework.security.core.AuthenticationException
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator
import org.springframework.security.oauth2.core.OAuth2Error
import org.springframework.security.oauth2.core.OAuth2TokenValidator
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.security.oauth2.jwt.JwtIssuerValidator
import org.springframework.security.oauth2.jwt.JwtTimestampValidator
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder
import org.springframework.security.web.AuthenticationEntryPoint
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.access.intercept.RequestAuthorizationContext
import org.springframework.security.web.firewall.HttpFirewall
import org.springframework.security.web.firewall.StrictHttpFirewall
import org.springframework.web.cors.CorsConfigurationSource
import timesupapi.usage.FeatureUsageRepo
import java.time.LocalDate
import java.time.ZoneOffset

/** Coarse token-rejection reasons for the Q10 access panel. Fixed buckets only. */
internal fun rejectionReason(ex: Throwable?): String {
    var current = ex
    while (current != null) {
        val haystack = (current.javaClass.simpleName + " " + (current.message ?: "")).lowercase()
        val reason = reasonOrNull(haystack)
        if (reason != null) return reason
        current = current.cause
    }
    return "other"
}

private fun reasonOrNull(haystack: String): String? = when {
    haystack.contains("expired") -> "expired"
    haystack.contains("signature") || haystack.contains("signing") -> "signature"
    haystack.contains("malformed") || haystack.contains("parse") -> "malformed"
    haystack.contains("audience") || haystack.contains("issuer") || haystack.contains("validation") -> "validation"
    else -> null
}

private fun recordAuthRejection(usage: FeatureUsageRepo?, ex: AuthenticationException?) {
    if (usage == null) return
    try {
        val day = LocalDate.now(ZoneOffset.UTC)
        usage.increment("auth.reject." + rejectionReason(ex), day, 1)
    } catch (@Suppress("TooGenericExceptionCaught") err: Exception) {
        timesupapi.platform.log.log(
            "times-up-api",
            "warn",
            "auth rejection record failed",
            mapOf("error" to err.javaClass.simpleName),
        )
    }
}

/** Unauthenticated request handling for the resource server. */
private const val HTTP_UNAUTHORIZED = 401

/**
 * GET routes that need no authentication. Shared board links are bearer
 * capabilities: anyone holding the token may read that one board.
 * WebSub callbacks are the other public surface: the per-feed token plus
 * HMAC signature is the capability there (see timesupapi.websub).
 */
private val PUBLIC_GET_ROUTES = listOf(
    "/healthz",
    "/readyz",
    "/",
    "/boards/shared/**",
    "/reading/**",
    "/websub/callback/**",
)

/**
 * Whether springdoc publishes the API schema and UI. The truthy set matches
 * Spring's relaxed Boolean binding, so the gate and springdoc cannot disagree
 * about a value like `on`.
 */
internal fun swaggerEnabledFromEnv(env: Environment): Boolean =
    env.getProperty("SWAGGER_ENABLED")?.trim()?.lowercase() in setOf("1", "true", "yes", "on")

@Configuration
@EnableWebSecurity
class SecurityConfig(private val env: Environment) {
    @Bean
    fun filterChain(http: HttpSecurity, entryPoint: AuthenticationEntryPoint): SecurityFilterChain {
        http {
            csrf { disable() }
            cors { }
            sessionManagement { sessionCreationPolicy = SessionCreationPolicy.STATELESS }
            authorizeHttpRequests {
                PUBLIC_GET_ROUTES.forEach { authorize(HttpMethod.GET, it, permitAll) }
                authorize(HttpMethod.POST, "/websub/callback/**", permitAll)
                // Newsletter inbound: tokenized per-user capability (timesupapi.newsletter).
                authorize(HttpMethod.POST, "/newsletter/inbound/**", permitAll)
                permitUsage(usageRequiresAuth())
                if (swaggerEnabledFromEnv(env)) {
                    swaggerDocPaths().forEach { authorize(HttpMethod.GET, it, permitAll) }
                }
                // Actuator stays internal: the gateway does not route /actuator/**,
                // and only health, info, metrics, and prometheus are exposed.
                authorize(HttpMethod.GET, "/actuator/**", permitAll)
                authorize(anyRequest, authenticated)
            }
            oauth2ResourceServer {
                jwt { }
            }
            exceptionHandling {
                authenticationEntryPoint = entryPoint
            }
        }
        return http.build()
    }

    private fun usageRequiresAuth(): Boolean = env.getProperty("USAGE_ENABLED") == "1"

    /** Disabled usage stays indistinguishable from an unknown route. */
    private fun AuthorizeHttpRequestsDsl.permitUsage(requiresAuth: Boolean) {
        val usageAuth: AuthorizationManager<in RequestAuthorizationContext> =
            if (requiresAuth) authenticated else permitAll
        authorize(HttpMethod.POST, "/usage", usageAuth)
    }

    /** Doc paths, permitted only when springdoc is switched on. */
    private fun swaggerDocPaths(): List<String> =
        listOf("/v3/api-docs/**", "/swagger-ui.html", "/swagger-ui/**", "/webjars/**")

    /** 401s also feed the Q10 access panel: aggregate rejection counts by reason class. */
    @Bean
    fun authenticationEntryPoint(usageProvider: ObjectProvider<FeatureUsageRepo>): AuthenticationEntryPoint =
        AuthenticationEntryPoint { _: HttpServletRequest, response: HttpServletResponse, ex: AuthenticationException? ->
            recordAuthRejection(usageProvider.ifAvailable, ex)
            response.status = HTTP_UNAUTHORIZED
            response.contentType = "application/json"
            response.writer.write("""{"error":"unauthorized"}""")
        }

    /** StrictHttpFirewall rejects methods outside its allowlist with an empty 400; QUERY is a safe method we now use for body-carrying queries. */
    @Bean
    fun httpFirewall(): HttpFirewall {
        val firewall = StrictHttpFirewall()
        firewall.setAllowedHttpMethods(
            setOf("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE", "QUERY"),
        )
        return firewall
    }

    @Bean
    fun jwtDecoder(): JwtDecoder {
        val jwksUri = env.getRequiredProperty("OAUTH_JWKS_URI")
        val issuer = env.getRequiredProperty("OAUTH_ISSUER")
        val audience = audienceFromEnv(env)
        val decoder = NimbusJwtDecoder.withJwkSetUri(jwksUri).jwsAlgorithm(SignatureAlgorithm.ES256).build()
        decoder.setJwtValidator(
            DelegatingOAuth2TokenValidator(
                JwtTimestampValidator(),
                JwtIssuerValidator(issuer),
                audienceValidator(audience, "rss-reader"),
            ),
        )
        return decoder
    }

    /** Health contributor: probe the JWKS endpoint so a down user-api is visible. */
    @Bean
    @ConditionalOnProperty("OAUTH_JWKS_URI")
    fun jwksHealthIndicator(): JwksHealthIndicator = JwksHealthIndicator(env.getRequiredProperty("OAUTH_JWKS_URI"))

    /**
     * CORS for the CDN-hosted client. Empty `CORS_ALLOWED_ORIGINS` (the default)
     * keeps the reader same-origin behind the gateway, exactly as before.
     */
    @Bean
    fun corsConfigurationSource(): CorsConfigurationSource =
        corsSourceFor(parseAllowedOrigins(env.getProperty("CORS_ALLOWED_ORIGINS")))
}

internal fun audienceFromEnv(env: Environment): String =
    env.getProperty("TIMES_UP_CLIENT_ID") ?: env.getProperty("RSS_CLIENT_ID") ?: "times-up"

internal fun audienceValidator(audience: String, legacyAudience: String? = null): OAuth2TokenValidator<Jwt> =
    OAuth2TokenValidator { token: Jwt ->
        val aud = token.audience ?: emptyList()
        if (aud.contains(audience) || (legacyAudience != null && aud.contains(legacyAudience))) {
            OAuth2TokenValidatorResult.success()
        } else {
            OAuth2TokenValidatorResult.failure(OAuth2Error("invalid_token", "bad audience", null))
        }
    }
