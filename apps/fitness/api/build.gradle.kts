plugins {
    id("workbench.kotlin-api")
}

group = "fitnessapi"

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-hateoas")
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-ui:3.2.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")

    testImplementation("org.mockito.kotlin:mockito-kotlin:6.4.0")
}

tasks.named<org.springframework.boot.gradle.tasks.run.BootRun>("bootRun") {
    if (System.getenv("PORT") == null) environment("PORT", "3003")
    // OpenAPI docs are off by default (they are reachable through the gateway
    // otherwise), so opt back in for local work.
    environment("SWAGGER_ENABLED", "true")
    environment("SPRING_PROFILES_ACTIVE", "dev")
}

extra.set("jacocoBranchMinimum", "0.85")
extra.set("jacocoLineMinimum", "0.85")
extra.set(
    "jacocoExcludes",
    listOf(
        "fitnessapi/persist/**",
        "fitnessapi/store/Jpa*",
        "fitnessapi/store/SampleWrites*",
        "fitnessapi/db/**",
        "fitnessapi/config/DataSourceConfig*",
        "fitnessapi/FitnessApiApplicationKt*",
    ),
)
