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

extra["tomcat.version"] = "11.0.29"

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

// Baseline dependencies every API declares. Modules add only their extras
// (actuator, security, hateoas, springdoc, vendor SDKs, mockito, ...).
// The Jackson 2 trio stays because Boot 4 serializes HTTP with Jackson 3
// while call sites still construct the Jackson 2 ObjectMapper.
dependencies {
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.springframework.boot:spring-boot-jackson2")
    implementation("tools.jackson.module:jackson-module-kotlin")
    implementation("org.flywaydb:flyway-database-postgresql")
    implementation("org.postgresql:postgresql")
    implementation("com.fasterxml.jackson.module:jackson-module-kotlin")

    testImplementation("org.springframework.boot:spring-boot-starter-webmvc-test")
    testImplementation("org.jetbrains.kotlin:kotlin-test-junit5")
}

detekt {
    config.setFrom(files("$rootDir/detekt.yml"))
    buildUponDefaultConfig = true
}

// Detekt 2.0.0-alpha.7 embeds a Kotlin 2.4 compiler, which rejects the
// project's JVM 27 target and Kotlin 2.5 language/API versions. Pin the
// analysis compiler options to the newest values it accepts; analysis
// only, built artifacts still target JVM 27.
tasks.withType<dev.detekt.gradle.Detekt> {
    jvmTarget.set("26")
    languageVersion.set("2.4")
    apiVersion.set("2.4")
}

configurations.matching { it.name == "detekt" }.configureEach {
    resolutionStrategy.eachDependency {
        if (requested.group == "org.jetbrains.kotlin") {
            useVersion("2.4.10")
        }
    }
}

tasks.withType<Test> { useJUnitPlatform() }
tasks.named("check") {
    dependsOn("detekt", "jacocoTestCoverageVerification", "jacocoBranchCoverageVerification")
}

tasks.named<JacocoReport>("jacocoTestReport") {
    dependsOn("test")
    reports {
        xml.required.set(true)
        html.required.set(true)
    }
}

tasks.named<JacocoCoverageVerification>("jacocoTestCoverageVerification") {
    dependsOn("test")
    violationRules {
        rule {
            limit {
                counter = "LINE"
                value = "COVEREDRATIO"
                minimum = "0.80".toBigDecimal()
            }
        }
    }
}

val jacocoBranchCoverageVerification =
    tasks.register<JacocoCoverageVerification>("jacocoBranchCoverageVerification") {
        group = "verification"
        description = "Verifies branch coverage at the module floor (jacocoBranchMinimum extra property, default 0.80)."
        dependsOn("test")
        executionData.setFrom(files(layout.buildDirectory.file("jacoco/test.exec")))
    }

afterEvaluate {
    // Per-module JaCoCo specifics travel as extra properties so the task
    // wiring above stays identical everywhere:
    //   extra.set("jacocoExcludes", listOf(".../**", ...))
    //   extra.set("jacocoBranchMinimum", "0.80")   // small CRUD APIs only
    //   extra.set("jacocoLineMinimum", "0.85")     // when the module measures above it
    val excludes =
        (extra.properties["jacocoExcludes"] as? List<*>)?.map { it.toString() } ?: emptyList()
    val branchMinimum = extra.properties["jacocoBranchMinimum"]?.toString() ?: "0.80"
    val lineMinimum = extra.properties["jacocoLineMinimum"]?.toString()

    fun filteredClassDirectories(dirs: org.gradle.api.file.FileCollection) =
        files(dirs.files.map { dir -> fileTree(dir) { exclude(excludes) } })

    tasks.named<JacocoReport>("jacocoTestReport") {
        classDirectories.setFrom(filteredClassDirectories(classDirectories))
    }
    val lineTask = tasks.named<JacocoCoverageVerification>("jacocoTestCoverageVerification").get()
    lineTask.classDirectories.setFrom(filteredClassDirectories(lineTask.classDirectories))
    if (lineMinimum != null) {
        lineTask.violationRules.rules.single().limits.single().minimum = lineMinimum.toBigDecimal()
    }
    jacocoBranchCoverageVerification.configure {
        classDirectories.setFrom(lineTask.classDirectories)
        violationRules {
            rule {
                limit {
                    counter = "BRANCH"
                    value = "COVEREDRATIO"
                    minimum = branchMinimum.toBigDecimal()
                }
            }
        }
    }
}
