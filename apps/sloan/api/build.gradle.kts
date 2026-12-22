plugins {
    id("workbench.kotlin-api")
}

group = "sloan"

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("io.micrometer:micrometer-registry-prometheus")
    implementation("org.springframework.boot:spring-boot-starter-security-oauth2-resource-server")
    implementation("org.springframework.boot:spring-boot-starter-hateoas")
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-ui:3.2.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")

    testImplementation("org.springframework.boot:spring-boot-starter-security-test")
    testImplementation("org.mockito.kotlin:mockito-kotlin:6.4.0")
}

tasks.named<org.springframework.boot.gradle.tasks.run.BootRun>("bootRun") {
    if (System.getenv("PORT") == null) environment("PORT", "3005")
    // OpenAPI docs are off by default (they are reachable through the gateway
    // otherwise), so opt back in for local work.
    environment("SWAGGER_ENABLED", "true")
    environment("SPRING_PROFILES_ACTIVE", "dev")
    // Dev defaults for values SecurityConfig now requires. These live here, not
    // in the application source, so no localhost literal reaches a non-test .kt.
    if (System.getenv("OAUTH_JWKS_URI") == null) {
        environment("OAUTH_JWKS_URI", "http://localhost:3004/oauth/jwks")
    }
    if (System.getenv("OAUTH_ISSUER") == null) {
        environment("OAUTH_ISSUER", "http://localhost/user-api")
    }
}

extra.set("jacocoBranchMinimum", "0.85")
extra.set("jacocoLineMinimum", "0.85")
extra.set(
    "jacocoExcludes",
    listOf(
        "sloan/persist/**",
        "sloan/store/Jpa*",
        "sloan/store/EntityMapKt*",
        "sloan/db/**",
        "sloan/config/DataSourceConfig*",
        "sloan/SloanApplicationKt*",
    ),
)
