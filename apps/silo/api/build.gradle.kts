plugins {
    id("workbench.kotlin-api")
}

group = "siloapi"

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-security-oauth2-resource-server")

    testImplementation("org.mockito.kotlin:mockito-kotlin:6.4.0")
    testImplementation("org.springframework.boot:spring-boot-starter-security-test")
}

tasks.named<org.springframework.boot.gradle.tasks.run.BootRun>("bootRun") {
    if (System.getenv("PORT") == null) environment("PORT", "3007")
    environment("SPRING_PROFILES_ACTIVE", "dev")
}

// Branch sits at 81.7%, so only the line floor ratchets.
extra.set("jacocoBranchMinimum", "0.80")
extra.set("jacocoLineMinimum", "0.85")
extra.set(
    "jacocoExcludes",
    listOf(
        "siloapi/config/**",
        "siloapi/db/**",
        "siloapi/SiloApiApplicationKt*",
        "siloapi/feeds/FeedEntity*",
        "siloapi/feeds/FeedRepo*",
        "siloapi/articles/ArticleEntity*",
        "siloapi/articles/ArticleRepo*",
        "siloapi/imports/ImportDtos*",
        "siloapi/interests/*Entity*",
        "siloapi/interests/*Repo*",
        "siloapi/interests/InterestContextDtos*",
    ),
)
