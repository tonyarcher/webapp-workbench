plugins {
    `kotlin-dsl`
}

repositories {
    // The org.jetbrains.kotlin.jvm plugin requires a repository
    // where to download the Kotlin compiler dependencies from.
    mavenCentral()
    // Plugin marker artifacts for the split Kotlin plugins below live only
    // on the portal, not on Maven Central.
    gradlePluginPortal()
}

dependencies {
    // The root script parses package.json with groovy.json.JsonSlurper and that
    // code moved here unchanged; Groovy comes from the Gradle distribution.
    compileOnly(localGroovy())
    testImplementation(kotlin("test-junit"))

    // Global library versions for every API module, applied by the
    // workbench.kotlin-api precompiled script plugin (see
    // src/main/kotlin/workbench.kotlin-api.gradle.kts). This is the single
    // place plugin versions are bumped; API modules declare no versions.
    implementation("org.jetbrains.kotlin:kotlin-gradle-plugin:2.5.0")
    // The spring/all-open, jpa/no-arg, and serialization plugin ids live in
    // split artifacts, not the core kotlin-gradle-plugin jar; reference them
    // by their Plugin Portal marker coordinates.
    implementation("org.jetbrains.kotlin.plugin.spring:org.jetbrains.kotlin.plugin.spring.gradle.plugin:2.5.0")
    implementation("org.jetbrains.kotlin.plugin.jpa:org.jetbrains.kotlin.plugin.jpa.gradle.plugin:2.5.0")
    implementation(
        "org.jetbrains.kotlin.plugin.serialization:org.jetbrains.kotlin.plugin.serialization.gradle.plugin:2.5.0",
    )
    implementation("org.springframework.boot:spring-boot-gradle-plugin:4.2.0")
    implementation("io.spring.gradle:dependency-management-plugin:1.1.7")
    implementation("dev.detekt:detekt-gradle-plugin:2.0.0-alpha.7")

    // Spring Boot's plugin pulls commons-lang3 3.16.0 (GHSA-j288-q9x7-2f5v)
    // onto the buildscript classpath through commons-compress; keeping the
    // patched 3.21.0 line here makes plugin resolution inherit it in every
    // API module, replacing the per-module buildscript workaround.
    implementation("org.apache.commons:commons-lang3:3.21.0")
    // Tar member verification for the SeaweedFS backup tool (same line Spring Boot's plugin pulls).
    implementation("org.apache.commons:commons-compress:1.27.1")
}

tasks.test {
    useJUnit()
    // Suites are independent (temp dirs, read-only repo scans): fork in parallel.
    maxParallelForks = (Runtime.getRuntime().availableProcessors() / 2).coerceAtLeast(1)
}
