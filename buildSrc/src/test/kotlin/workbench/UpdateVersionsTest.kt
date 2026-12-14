package workbench

import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class UpdateVersionsTest {
    @AfterTest
    fun restoreFetchers() {
        VersionFetchers.reset()
    }

    @Test
    fun parsePinnedAndBare() {
        val text = "run: python -m pip install --upgrade pip ruff==0.17.6 ty yamllint sqlfluff==4.3.0\n"
        assertEquals(
            mapOf("ruff" to "0.17.6", "ty" to "", "yamllint" to "", "sqlfluff" to "4.3.0"),
            ciPythonPins(text),
        )
    }

    @Test
    fun latestPypiReadsInfoVersion() {
        VersionFetchers.fetchJson = { mapOf("info" to mapOf("version" to "1.2.3")) }
        assertEquals("1.2.3", latestPypi("ruff"))
    }

    @Test
    fun replacePinsPinnedAndBare() {
        val text = "run: python -m pip install --upgrade pip ruff==0.17.6 ty yamllint\n"
        val updated = replaceCiPins(text, mapOf("ruff" to "0.18.0", "ty" to "1.2.0"))
        assertTrue("ruff==0.18.0" in updated)
        assertTrue("ty==1.2.0" in updated)
        assertFalse("0.17.6" in updated)
    }

    @Test
    fun gradleVersionRoundtrip() {
        val text = "distributionUrl=https\\://services.gradle.org/distributions/gradle-9.9.3-bin.zip\n"
        assertEquals("9.9.3", gradleVersionOf(text))
        assertEquals("9.9.4", gradleVersionOf(replaceGradleVersion(text, "9.9.4")))
    }

    @Test
    fun shaRewriteOnlyWhenPresent() {
        assertEquals(
            "distributionSha256sum=def\n",
            replaceGradleSha("distributionSha256sum=abc\n", "def"),
        )
        assertEquals("other=1\n", replaceGradleSha("other=1\n", "def"))
    }

    @Test
    fun typescriptRewritePreservesPrefix() {
        val (exact, _) = rewriteTypescript("{\"typescript\": \"7.0.2\"}", "7.1.0")
        assertEquals("{\"typescript\": \"7.1.0\"}", exact)
        val (tilde, count) = rewriteTypescript("{\"typescript\": \"~7.0.2\"}", "7.1.0")
        assertEquals("{\"typescript\": \"~7.1.0\"}", tilde)
        assertEquals(1, count)
    }

    @Test
    fun noTypescriptIsUntouched() {
        val (updated, count) = rewriteTypescript("{\"name\": \"x\"}", "7.1.0")
        assertEquals(0, count)
        assertEquals("{\"name\": \"x\"}", updated)
    }

    @Test
    fun actionRefsDedupedFirstSeen() {
        val text = "- uses: actions/checkout@v7\n- uses: actions/cache@v4\n- uses: actions/cache@v4\n"
        assertEquals(listOf("actions/checkout" to 7, "actions/cache" to 4), actionRefs(text))
    }

    @Test
    fun actionRefsIncludeNestedRepoPath() {
        assertEquals(
            listOf("gradle/actions/setup-gradle" to 6),
            actionRefs("- uses: gradle/actions/setup-gradle@v6\n"),
        )
    }

    @Test
    fun latestActionMajorUsesRepoPrefix() {
        val seen = mutableListOf<String>()
        VersionFetchers.fetchJson = { url ->
            seen.add(url)
            mapOf("tag_name" to "v6.4.1")
        }
        assertEquals(6, latestActionMajor("gradle/actions/setup-gradle"))
        assertEquals(listOf("https://api.github.com/repos/gradle/actions/releases/latest"), seen)
    }

    @Test
    fun replaceActionRefsBumpsMajor() {
        val text = "- uses: actions/cache@v4\n- uses: actions/checkout@v7\n"
        val updated = replaceActionRefs(text, mapOf("actions/cache" to 6))
        assertTrue("actions/cache@v6" in updated)
        assertTrue("actions/checkout@v7" in updated)
    }

    @Test
    fun selectedTypesDefaultAll() {
        assertEquals(UV_ALL_TYPES, selectedTypes(null))
    }

    @Test
    fun selectedTypesCommaAndDedupe() {
        assertEquals(listOf("python", "docker"), selectedTypes(listOf("python,docker", "python")))
    }

    @Test
    fun selectedTypesUnknownRaises() {
        assertFailsWith<IllegalStateException> { selectedTypes(listOf("bogus")) }
    }

    @Test
    fun appIdsIncludeRoot() {
        val ids = uvAppIds(findRepoRoot())
        assertTrue("root" in ids)
        assertTrue("times-up" in ids)
        assertTrue("times-up-api" in ids)
    }

    @Test
    fun selectedProjectsDefaultNone() {
        assertEquals(null, selectedProjects(findRepoRoot(), null))
    }

    @Test
    fun selectedProjectsUnknownRaises() {
        assertFailsWith<IllegalStateException> { selectedProjects(findRepoRoot(), listOf("nope")) }
    }

    @Test
    fun selectedProjectsComma() {
        assertEquals(
            setOf("times-up", "times-up-api"),
            selectedProjects(findRepoRoot(), listOf("times-up,times-up-api")),
        )
    }

    @Test
    fun parseTag() {
        assertEquals(Triple("", listOf(1, 30, 5), "-alpine"), parseDockerTag("1.30.5-alpine"))
        assertEquals(Triple("v", listOf(1, 20, 0), ""), parseDockerTag("v1.20.0"))
        assertEquals(Triple("", listOf(18), "-alpine"), parseDockerTag("18-alpine"))
        assertEquals(Triple("", emptyList(), "latest"), parseDockerTag("latest"))
    }

    @Test
    fun imageRefsInText() {
        val text = "FROM nginx:1.30.5-alpine\nCOPY x y\nFROM eclipse-temurin:27-jre AS x\n"
        val refs = imageRefsInText(text)
        assertEquals("nginx" to "1.30.5-alpine", refs[0].second to refs[0].third)
        assertEquals("eclipse-temurin" to "27-jre", refs[1].second to refs[1].third)
    }

    @Test
    fun replaceImageTag() {
        val text = "FROM nginx:1.30.5-alpine\nimage: nginx:1.30.5-alpine\n"
        assertEquals(
            "FROM nginx:1.30.6-alpine\nimage: nginx:1.30.6-alpine\n",
            replaceImageTag(text, "nginx", "1.30.5-alpine", "1.30.6-alpine"),
        )
    }

    private fun dockerPayload(vararg names: String): Map<*, *> = mapOf(
        "results" to names.map { mapOf("name" to it) },
        "next" to null,
    )

    @Test
    fun latestDockerTagPicksHighestMatching() {
        VersionFetchers.fetchJson = {
            dockerPayload("1.30.6-alpine", "1.31.0-alpine", "1.31.0", "2.0.0-alpine", "latest")
        }
        assertEquals("1.30.6-alpine", latestDockerTag("nginx", "1.30.5-alpine"))
    }

    @Test
    fun latestDockerTagKeepsMajorShape() {
        VersionFetchers.fetchJson = { dockerPayload("28-jre", "27.0.1-jre", "latest") }
        assertEquals("27-jre", latestDockerTag("eclipse-temurin", "27-jre"))
    }

    @Test
    fun latestDockerTagBlocksMajorJump() {
        VersionFetchers.fetchJson = { dockerPayload("19-alpine", "18.1-alpine", "latest") }
        assertEquals("18-alpine", latestDockerTag("postgres", "18-alpine"))
    }

    @Test
    fun bumpNpmReportsAndApplies() {
        val root = prePushTempDir()
        java.io.File(root, "apps.json").writeText("{\"apps\":[]}")
        val pkg = java.io.File(root, "package.json")
        pkg.writeText("{\"name\": \"x\", \"devDependencies\": {\"left-pad\": \"~1.0.0\", \"local\": \"workspace:*\"}}")
        VersionFetchers.fetchJson = { mapOf("version" to "1.2.0") }
        val lines = bumpNpm(root, apply = false, files = listOf(pkg))
        assertTrue(lines.any { "left-pad" in it && "1.2.0" in it })
        assertFalse(lines.any { "local" in it })
        bumpNpm(root, apply = true, files = listOf(pkg))
        val data = packageJson(pkg) ?: error("package.json unreadable")
        val devDeps = data["devDependencies"] as Map<*, *>
        assertEquals("~1.2.0", devDeps["left-pad"])
        assertEquals("workspace:*", devDeps["local"])
    }

    @Test
    fun projectDockerfilesFiltersByProject() {
        val root = findRepoRoot()
        val names = projectDockerfiles(root, setOf("times-up-api")).map { it.invariantSeparatorsPath }
        assertTrue(names.any { it.endsWith("deploy/times-up-api/Dockerfile") })
        assertFalse(names.any { it.endsWith("deploy/radio-api/Dockerfile") })
    }

    @Test
    fun projectDockerfilesRootIncludesShared() {
        val root = findRepoRoot()
        val names = projectDockerfiles(root, setOf("root")).map { it.invariantSeparatorsPath }
        assertTrue(names.any { it.endsWith("deploy/gateway/Dockerfile") })
        assertFalse(names.any { it.endsWith("deploy/times-up-api/Dockerfile") })
    }
}
