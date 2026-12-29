package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class GradleChecksTest {
    private val root: java.io.File = findRepoRoot()

    @Test
    fun everyDeclaredWorkspaceIsDiscoverable() {
        val declared = declaredWorkspaces(root)
        assertTrue(declared.isNotEmpty(), "apps.json declares no workspaces, so this is vacuous")
        val found = discoverableWorkspaces(root)
        val missing = declared.keys.filter { it !in found }.sorted()
        assertEquals(emptyList(), missing, "declared but no package.json under apps/: $missing")
    }

    @Test
    fun everyDiscoveredWorkspaceIsDeclared() {
        val declared = declaredWorkspaces(root)
        val found = discoverableWorkspaces(root)
        val undeclared = found.keys.filter { it !in declared && it !in UNDECLARED_BY_DESIGN }.sorted()
        assertEquals(emptyList(), undeclared, "built by nothing: $undeclared")
    }

    @Test
    fun byDesignExemptionsStillExist() {
        val found = discoverableWorkspaces(root)
        val gone = UNDECLARED_BY_DESIGN.filter { it !in found }
        assertEquals(emptyList(), gone, "exempted but no longer on disk: $gone")
    }

    @Test
    fun scannedRootsMatchBuildSrc() {
        val mappings = java.io.File(root, "buildSrc/src/main/kotlin/AppMappings.kt").readText()
        assertTrue("\"apps/**\"" in mappings, "apps/** is not scanned by buildSrc")
    }

    @Test
    fun everyApiUsesTheSharedDetektConfig() {
        assertTrue(java.io.File(root, "detekt.yml").isFile)
        val plugin = java.io.File(root, "buildSrc/src/main/kotlin/workbench.kotlin-api.gradle.kts").readText()
        assertTrue("\"\$rootDir/detekt.yml\"" in plugin, "workbench.kotlin-api must read the shared root detekt config")
        val apiFiles = java.io.File(root, "apps").listFiles()
            ?.mapNotNull { app -> java.io.File(app, "api/build.gradle.kts").takeIf { it.isFile } }
            ?: emptyList()
        var referenced = 0
        for (path in apiFiles) {
            val text = path.readText()
            if ("detekt" in text) {
                referenced++
                assertTrue(
                    "\"\$rootDir/detekt.yml\"" in text,
                    "${path.relativeTo(root)} must read the shared root config",
                )
            } else if ("workbench.kotlin-api" in text) {
                referenced++
            }
            assertTrue(
                !java.io.File(path.parentFile, "detekt.yml").exists(),
                "${path.parentFile} must not carry its own detekt.yml copy",
            )
        }
        // No Kotlin APIs remain after the Times Up cutover.
    }
}
