package userapi.web

import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
import org.springframework.security.config.annotation.web.configurers.AuthorizeHttpRequestsConfigurer
import org.springframework.security.config.http.SessionCreationPolicy
import org.springframework.security.web.AuthenticationEntryPoint
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.access.intercept.AuthorizationFilter
import org.springframework.web.cors.CorsConfigurationSource
import userapi.Settings
import userapi.accounts.AccountServices

/** Unauthenticated request handling for the resource server. */
private const val HTTP_UNAUTHORIZED = 401

@Configuration
@EnableWebSecurity
class SecurityConfig(
    private val mapper: ObjectMapper,
    private val accounts: AccountServices,
    private val settings: Settings,
    private val env: Environment,
) {
    @Bean
    fun filterChain(http: HttpSecurity): SecurityFilterChain {
        http.csrf { it.disable() }
        http.cors { }
        http.logout { it.disable() }
        http.sessionManagement { it.sessionCreationPolicy(SessionCreationPolicy.STATELESS) }
        http.addFilterBefore(CsrfFilter(mapper), AuthorizationFilter::class.java)
        http.addFilterBefore(SessionAuthFilter(accounts), AuthorizationFilter::class.java)
        http.authorizeHttpRequests { permitPublic(it) }
        http.exceptionHandling { it.authenticationEntryPoint(sessionEntryPoint()) }
        return http.build()
    }

    private fun permitPublic(
        reg: AuthorizeHttpRequestsConfigurer<HttpSecurity>.AuthorizationManagerRequestMatcherRegistry,
    ) {
        reg.requestMatchers(HttpMethod.GET, "/healthz").permitAll()
        reg.requestMatchers(HttpMethod.GET, "/readyz").permitAll()
        reg.requestMatchers(HttpMethod.GET, "/").permitAll()
        reg.requestMatchers(HttpMethod.GET, "/csrf").permitAll()
        // The API schema and UI are published only when SWAGGER_ENABLED is set,
        // and this is the same switch springdoc reads. Permitting them
        // unconditionally meant the security surface disagreed with the feature
        // flag: nothing but a default in application.yml kept the schema from
        // being public, and flipping that default in production published the
        // whole API surface without anyone touching this file.
        if (settings.swaggerEnabled) {
            reg.requestMatchers(HttpMethod.GET, "/v3/api-docs/**").permitAll()
            reg.requestMatchers(HttpMethod.GET, "/swagger-ui.html").permitAll()
            reg.requestMatchers(HttpMethod.GET, "/swagger-ui/**").permitAll()
            reg.requestMatchers(HttpMethod.GET, "/webjars/**").permitAll()
        }
        // Actuator stays internal: the gateway does not route /actuator/**, and
        // only health, info, metrics, and prometheus are exposed. The exposure
        // list is the real control over what is reachable.
        reg.requestMatchers(HttpMethod.GET, "/actuator/**").permitAll()
        reg.requestMatchers(HttpMethod.POST, "/register").permitAll()
        reg.requestMatchers(HttpMethod.POST, "/login").permitAll()
        permitFediverse(reg)
        reg.requestMatchers(HttpMethod.POST, "/login/totp").permitAll()
        reg.requestMatchers(HttpMethod.POST, "/logout").permitAll()
        reg.requestMatchers(HttpMethod.POST, "/totp/**").permitAll()
        reg.requestMatchers(HttpMethod.POST, "/passkey/**").permitAll()
        permitOAuth(reg)
        reg.anyRequest().authenticated()
    }

    // Fediverse login: public, rate-limited `start`; `callback` is a top-level
    // cross-site GET from the instance, which SameSite=Lax session cookies allow.
    private fun permitOAuth(
        reg: AuthorizeHttpRequestsConfigurer<HttpSecurity>.AuthorizationManagerRequestMatcherRegistry,
    ) {
        reg.requestMatchers(HttpMethod.GET, "/oauth/authorize").permitAll()
        reg.requestMatchers(HttpMethod.POST, "/oauth/token").permitAll()
        reg.requestMatchers(HttpMethod.GET, "/oauth/jwks").permitAll()
        // OIDC discovery is public by design: a client fetches it before it has
        // any credential. userinfo authenticates itself per request with the
        // bearer access token, so permitting the route does not publish it --
        // an absent or invalid token still answers 401 from the handler.
        reg.requestMatchers(HttpMethod.GET, "/.well-known/openid-configuration").permitAll()
        reg.requestMatchers(HttpMethod.GET, "/oauth/userinfo").permitAll()
    }

    private fun permitFediverse(
        reg: AuthorizeHttpRequestsConfigurer<HttpSecurity>.AuthorizationManagerRequestMatcherRegistry,
    ) {
        reg.requestMatchers(HttpMethod.GET, "/external/fediverse/config").permitAll()
        reg.requestMatchers(HttpMethod.POST, "/external/fediverse/start").permitAll()
        reg.requestMatchers(HttpMethod.GET, "/external/fediverse/callback").permitAll()
    }

    private fun sessionEntryPoint(): AuthenticationEntryPoint =
        AuthenticationEntryPoint { _: HttpServletRequest, response: HttpServletResponse, _ ->
            response.status = HTTP_UNAUTHORIZED
            response.contentType = MediaType.APPLICATION_JSON_VALUE
            response.writer.write(
                mapper.writeValueAsString(ErrBody(ErrDetail("unauthorized", "not signed in"))),
            )
        }

    /**
     * CORS for the asset-origin client. Empty CORS_ALLOWED_ORIGINS (the
     * default) keeps identity same-origin behind the gateway, exactly as
     * before. The browser sign-in flow carries no cookies, so credentials
     * stay off like the other Bearer-JWT APIs.
     */
    @Bean
    fun corsConfigurationSource(): CorsConfigurationSource =
        corsSourceFor(parseAllowedOrigins(env.getProperty("CORS_ALLOWED_ORIGINS")))
}
