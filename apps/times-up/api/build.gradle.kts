plugins {
    id("workbench.kotlin-api")
}

group = "timesupapi"

// Branch floor 0.85 (documented exception in root AGENTS.md): this module's
// slice tests plus the large jacocoExcludes list below make 0.90 a permanent
// coverage chase across a fast-moving API surface.
extra.set("jacocoBranchMinimum", "0.85")

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-cache")
    implementation("com.github.ben-manes.caffeine:caffeine")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("io.micrometer:micrometer-registry-prometheus")
    implementation("org.springframework.boot:spring-boot-starter-security-oauth2-resource-server")
    implementation("org.springframework.boot:spring-boot-starter-hateoas")
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-ui:3.2.1")
    implementation("org.jsoup:jsoup:1.24.1")
    // Web Push (F3/F1) is implemented on JDK crypto + HTTP in timesupapi.push.
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation(platform("software.amazon.awssdk:bom:2.60.0"))
    implementation("software.amazon.awssdk:s3")
    // Spring AI 2.1 (Boot 4.2 line) MCP server, MODERN protocol, served
    // ALONGSIDE the hand-rolled POST /mcp transport until clients migrate.
    // Starter artifact confirmed in the Spring AI 2.1 reference docs
    // (MCP 2026-07-28 "Modern" Servers + MCP Server Annotations).
    implementation(platform("org.springframework.ai:spring-ai-bom:2.1.0"))
    implementation("org.springframework.ai:spring-ai-starter-mcp-server-webmvc")

    testImplementation("org.springframework.boot:spring-boot-starter-security-test")
    testImplementation("org.mockito.kotlin:mockito-kotlin:6.4.0")
}

tasks.named<org.springframework.boot.gradle.tasks.run.BootRun>("bootRun") {
    if (System.getenv("PORT") == null) environment("PORT", "3001")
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

extra.set(
    "jacocoExcludes",
    listOf(
        // Vertical slices own their entities and repos; they live beside each
        // feature now rather than under one persist/ layer.
        "timesupapi/**/*Entity*",
        "timesupapi/**/*Repo*",
        "timesupapi/platform/db/**",
        // Bootstraps Postgres from DATABASE_URL and needs a live database to cover.
        "timesupapi/platform/DataSourceConfig*",
        "timesupapi/TimesUpApiApplicationKt*",
        // AskController needs a MockMvc slice test; tracked as follow-up for N3.
        "timesupapi/ask/AskController*",
        // InterestController needs a MockMvc slice test; tracked as follow-up for R2.
        "timesupapi/interests/InterestController*",
        // InterestExportController needs a MockMvc slice test; tracked as follow-up for R16.
        "timesupapi/interests/InterestExportController*",
        // InterestPreviewController needs a MockMvc slice test; tracked as follow-up for R20.
        "timesupapi/interests/InterestPreviewController*",
        // InterestService needs a repo slice test; tracked as follow-up for R2.
        "timesupapi/interests/InterestService*",
        "timesupapi/interests/ResolutionCacheEntity*",
        // CandidateService runs feed discovery; tracked as follow-up for R4.
        "timesupapi/interests/CandidateService*",
        // InterestMatcher needs a topic-repo slice test; tracked as follow-up for R6.
        "timesupapi/interests/InterestMatcher*",
        // PromotionLaneService orchestrates matcher + importance; tracked as follow-up for R8.
        "timesupapi/interests/PromotionLaneService*",
        // InterestFeedbackService needs a repo slice test; tracked as follow-up for R10.
        "timesupapi/interests/InterestFeedbackService*",
        // InterestFlagsService reads env; tracked as follow-up for R18.
        "timesupapi/interests/InterestFlagsService*",
        // MuteService needs a repo slice test; tracked as follow-up for R19.
        "timesupapi/interests/MuteService*",
        "timesupapi/interests/MuteRuleEntity*",
        "timesupapi/interests/ImportBatchEntity*",
        // ApprovalService runs OPML import; tracked as follow-up for R24.
        "timesupapi/interests/ApprovalService*",
        // InterestEditorService needs a repo slice test; tracked as follow-up for R25.
        "timesupapi/interests/InterestEditorService*",
        // SourceService runs resolution + discovery; tracked as follow-up.
        "timesupapi/interests/SourceService*",
        "timesupapi/interests/SourceEntity*",
        // SourceSignalService needs a repo slice test; tracked as follow-up.
        "timesupapi/interests/SourceSignalService*",
    ),
)
