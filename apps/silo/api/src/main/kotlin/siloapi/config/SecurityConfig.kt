package siloapi.config

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment
import org.springframework.http.HttpStatus
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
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
import java.io.PrintWriter

@Configuration
@EnableWebSecurity
class SecurityConfig(private val env: Environment) {
    @Bean
    fun filterChain(http: HttpSecurity): SecurityFilterChain {
        http.csrf { it.disable() }
            .cors { it.disable() }
            .sessionManagement { it.sessionCreationPolicy(SessionCreationPolicy.STATELESS) }
        http.authorizeHttpRequests { auth ->
            auth.requestMatchers("/healthz", "/readyz").permitAll()
            auth.requestMatchers(
                "/users/me/interest-context",
                "/users/me/topic-starter",
                "/users/me/topic-signals",
            ).authenticated()
            auth.anyRequest().permitAll()
        }
        http.oauth2ResourceServer { it.jwt { jwt -> } }
        http.exceptionHandling { ex ->
            ex.authenticationEntryPoint(unauthorizedEntryPoint())
        }
        return http.build()
    }

    @Bean
    fun jwtDecoder(): JwtDecoder {
        val jwksUri = env.getProperty("OAUTH_JWKS_URI") ?: "http://user-api:3000/oauth/jwks"
        val issuer = env.getProperty("OAUTH_ISSUER") ?: "http://localhost/user-api"
        val audience = env.getProperty("SILO_AUDIENCE") ?: "silo"
        val legacyAudience = env.getProperty("SILO_LEGACY_AUDIENCE") ?: "eightball"
        val decoder = NimbusJwtDecoder.withJwkSetUri(jwksUri).jwsAlgorithm(SignatureAlgorithm.ES256).build()
        decoder.setJwtValidator(
            DelegatingOAuth2TokenValidator(
                JwtTimestampValidator(),
                JwtIssuerValidator(issuer),
                audienceValidator(audience, legacyAudience),
            ),
        )
        return decoder
    }

    private fun unauthorizedEntryPoint(): AuthenticationEntryPoint = AuthenticationEntryPoint { _, response, _ ->
        response.status = HttpStatus.UNAUTHORIZED.value()
        response.contentType = "application/json"
        val writer = PrintWriter(response.writer)
        writer.write("""{"error":"unauthorized"}""")
        writer.flush()
    }
}

internal fun audienceValidator(audience: String, legacyAudience: String? = null): OAuth2TokenValidator<Jwt> =
    OAuth2TokenValidator { token: Jwt ->
        val aud = token.audience ?: emptyList()
        if (aud.contains(audience) || (legacyAudience != null && aud.contains(legacyAudience))) {
            OAuth2TokenValidatorResult.success()
        } else {
            OAuth2TokenValidatorResult.failure(OAuth2Error("invalid_token", "bad audience", null))
        }
    }
