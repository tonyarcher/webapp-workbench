/*
 * Shared Kotlin API conventions for every module under apps/<app>/api.
 *
 * Applied as `id("workbench.kotlin-api")` in each
 * module's build.gradle.kts. Plugin versions live in buildSrc/build.gradle.kts
 * (the single global bump point); this script owns everything every API had
 * been copying verbatim: the plugin set, the JVM 27 toolchain with warnings
 * as errors, repository, project version, and dependency locking for the
 * four dependency-bearing configurations. Per-module files keep only what
 * genuinely differs: group name, dependencies, and detekt/JaCoCo specifics.
 */
plugins {
    kotlin("jvm")
    kotlin("plugin.spring")
    kotlin("plugin.serialization")
    kotlin("plugin.jpa")
    id("org.springframework.boot")
    id("io.spring.dependency-management")
    id("dev.detekt")
    jacoco
}

version = "0.1.0"

repositories { mavenCentral() }

kotlin {
    jvmToolchain(27)
    compilerOptions {
        allWarningsAsErrors.set(true)
        freeCompilerArgs.add("-Xjsr305=strict")
        progressiveMode.set(true)
    }
}

// Dependency locking, so the resolved tree is recorded rather than re-resolved
// on every build. Only the four dependency-bearing configurations are locked;
// lockAllConfigurations would also pin the buildscript, Detekt and JaCoCo
// trees, so an unrelated plugin bump would fail the build for no security
// reason. Each module's lockfile lives beside its build file so it travels
// with the module when an API is cloned out. Regenerate after an intentional
// dependency change: ./gradlew dependencies --write-locks
configurations.matching {
    it.name in setOf(
        "compileClasspath",
        "runtimeClasspath",
        "testCompileClasspath",
        "testRuntimeClasspath",
    )
}.configureEach {
    resolutionStrategy.activateDependencyLocking()
}
