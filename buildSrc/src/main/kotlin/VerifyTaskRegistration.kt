package workbench

import org.gradle.api.Project
import org.gradle.api.tasks.Exec
import org.gradle.kotlin.dsl.register

/*
 * Verification and schema-docs task registration, moved out of the root
 * script so build.gradle.kts stays a thin registration shell. Each task is
 * a thin doLast over its buildSrc driver (VerifySupport, PrePushTask,
 * InstallToolsSupport, UpdateVersions, SchemaDocsRun).
 */

fun Project.registerVerifyTasks() {
    tasks.register("verify") {
        group = "verification"
        description = "Run every formatter and linter in check mode (-Pfix, -Pstrict, -Pchanged, -Pmodule=<path,...>)"
        notCompatibleWithConfigurationCache("verify reads env/files and shells out to tools at execution time")
        doLast {
            val code = runVerify()
            if (code != 0) error("verify failed with code $code")
        }
    }

    tasks.register("testBudget") {
        group = "verification"
        description =
            "Fail when a test class exceeds its duration budget (reads apps/*/api/build/test-results; run the API tests first)"
        notCompatibleWithConfigurationCache("testBudget reads JUnit XML at execution time")
        doLast {
            val since = (project.findProperty("testBudgetSince") as? String)?.toLongOrNull()
            val services = (project.findProperty("testBudgetServices") as? String)
                ?.split(",")?.filter { it.isNotEmpty() } ?: emptyList()
            if (runTestBudget(services, since) != 0) error("slow-test budget failed")
        }
    }

    // Ordering only: a standalone `gradle buildAll` must not need a tunnel, but
    // inside a deploy graph preflight always completes before any build task.
    tasks.named("buildAll").configure { mustRunAfter("deployPreflight") }

    // prePush is wired at configuration time in PrePushTask.kt (its plan
    // depends on the pushed range); registered last so verify/toolTests
    // configurations it tunes already exist.
    registerPrePushTasks()

    tasks.register("toolTests") {
        group = "verification"
        description = "Run the buildSrc JUnit suites (-Pchanged scopes by changed files)"
        notCompatibleWithConfigurationCache(
            "toolTests reads env/files and shells out to the nested wrapper at execution time",
        )
        doLast {
            val code = runToolTests()
            if (code != 0) error("tool tests failed with code $code")
        }
    }

    tasks.register("installLinters") {
        group = "verification"
        description = "Download CI linter binaries into TOOL_DIR (used by .github/workflows/ci.yml)"
        notCompatibleWithConfigurationCache("installLinters hits the network at execution time")
        doLast { installLinters() }
    }

    tasks.register("updateVersions") {
        group = "verification"
        description = "Report (and with -Papply* write) latest version pins (-Ptype=csv, -Pproject=csv)"
        notCompatibleWithConfigurationCache("updateVersions hits the network at execution time")
        doLast { runUpdateVersions() }
    }

    tasks.register<Exec>("buildSchemaExplorer") {
        group = "build"
        description = "Build the Compose schema-docs graph explorer bundle"
        val wrapper = if (System.getProperty("os.name").lowercase().contains("windows")) "gradlew.bat" else "gradlew"
        workingDir = rootDir
        commandLine(
            java.io.File(rootDir, wrapper).absolutePath,
            "--no-daemon",
            "-p",
            "apps/schema-docs/explorer",
            "jsBrowserProductionWebpack",
            "--console=plain",
        )
        outputs.dir("apps/schema-docs/explorer/build/kotlin-webpack/js/productionExecutable")
    }

    tasks.register("schemaDocs") {
        group = "deployment"
        description = "Generate and publish schema docs (tbls on PATH; POSTGRES_HOST reachable)"
        notCompatibleWithConfigurationCache("schemaDocs reads env/files and shells out to tbls/S3 at execution time")
        dependsOn("buildSchemaExplorer")
        doLast {
            val code = runSchemaDocs()
            if (code != 0) error("schemaDocs failed with code $code")
        }
    }
}
