plugins {
    id("workbench.kotlin-api")
}

group = "radioapi"

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
}

tasks.named<org.springframework.boot.gradle.tasks.run.BootRun>("bootRun") {
    if (System.getenv("PORT") == null) environment("PORT", "3002")
    environment("SPRING_PROFILES_ACTIVE", "dev")
}

extra.set("jacocoBranchMinimum", "0.85")
extra.set("jacocoLineMinimum", "0.85")
extra.set(
    "jacocoExcludes",
    listOf(
        "radioapi/persist/**",
        "radioapi/store/**",
        "radioapi/db/**",
        "radioapi/config/**",
        "radioapi/web/HealthController*",
        "radioapi/RadioApiApplication*",
        "radioapi/RadioApiApplicationKt*",
    ),
)
