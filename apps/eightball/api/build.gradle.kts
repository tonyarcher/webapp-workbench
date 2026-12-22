plugins {
    id("workbench.kotlin-api")
}

group = "eightballapi"

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("io.micrometer:micrometer-registry-prometheus")
    implementation("org.springframework.boot:spring-boot-starter-security-oauth2-resource-server")

    testImplementation("org.springframework.boot:spring-boot-starter-security-test")
    testImplementation("org.mockito.kotlin:mockito-kotlin:6.4.0")
}

tasks.named<org.springframework.boot.gradle.tasks.run.BootRun>("bootRun") {
    if (System.getenv("PORT") == null) environment("PORT", "3008")
    environment("SPRING_PROFILES_ACTIVE", "dev")
    // Dev defaults for values SecurityConfig requires. These live here, not
    // in the application source, so no localhost literal reaches a non-test .kt.
    if (System.getenv("OAUTH_JWKS_URI") == null) {
        environment("OAUTH_JWKS_URI", "http://localhost:3004/oauth/jwks")
    }
    if (System.getenv("OAUTH_ISSUER") == null) {
        environment("OAUTH_ISSUER", "http://localhost/user-api")
    }
}

// Branch sits at 79.2%, so only the line floor ratchets.
extra.set("jacocoBranchMinimum", "0.80")
extra.set("jacocoLineMinimum", "0.85")
extra.set(
    "jacocoExcludes",
    listOf(
        "eightballapi/persist/**",
        "eightballapi/db/**",
        "eightballapi/config/DataSourceConfig*",
        "eightballapi/EightballApiApplicationKt*",
    ),
)
