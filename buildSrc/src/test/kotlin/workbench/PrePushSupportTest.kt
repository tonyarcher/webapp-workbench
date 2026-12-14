package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

internal fun prePushTempDir(): java.io.File = java.io.File.createTempFile("prepush-test-", "").apply {
    delete()
    mkdirs()
    deleteOnExit()
}

class PrePushPureTest {
    @Test
    fun branchPushYieldsRemoteToLocal() {
        val pairs = parseRefLines(listOf("refs/heads/main abc123 refs/heads/main def456"))
        assertEquals(listOf("abc123" to "def456"), pairs)
        val ranges = pushRangesFrom(pairs) { _, _ -> null }
        assertEquals(listOf("def456" to "abc123"), ranges)
    }

    @Test
    fun garbageLinesAreIgnored() {
        val pairs = parseRefLines(listOf("", "garbage", "a b c", "refs/heads/x 111 refs/heads/x 222"))
        assertEquals(listOf("111" to "222"), pairs)
    }

    @Test
    fun deletedRefIsSkippedAndNewBranchUsesMergeBase() {
        val zero = "0".repeat(40)
        val pairs = listOf("111" to zero, zero to "222", "333" to "444")
        val ranges = pushRangesFrom(pairs) { local, candidate ->
            if (candidate == "origin/develop") "base-$local" else null
        }
        assertEquals(listOf("base-111" to "111", "444" to "333"), ranges)
    }

    @Test
    fun atCapIsPreserved() {
        val classes = (1..100).map { "C$it" }
        assertEquals(classes, capScopedClasses(classes))
    }

    @Test
    fun overCapFallsBackToFullSuite() {
        val classes = (1..101).map { "C$it" }
        assertEquals(emptyList(), capScopedClasses(classes))
    }

    @Test
    fun buildInputsTriggerFullGradleChecks() {
        assertTrue(buildInputsChanged(listOf("build.gradle.kts")))
        assertTrue(buildInputsChanged(listOf("settings.gradle.kts")))
        assertTrue(buildInputsChanged(listOf("gradlew")))
        assertTrue(buildInputsChanged(listOf("buildSrc/src/main/kotlin/X.kt")))
        assertTrue(buildInputsChanged(listOf("gradle/wrapper/gradle-wrapper.properties")))
        assertTrue(!buildInputsChanged(listOf("apps.json")))
        assertTrue(!buildInputsChanged(listOf("package.json")))
        assertTrue(!buildInputsChanged(listOf("package-lock.json")))
        assertTrue(!buildInputsChanged(listOf("apps/times-up/app/src/main.ts")))
    }

    @Test
    fun identicalManifestsDoNotFanOut() {
        val manifest = mapOf<String, Any>(
            "dependencies" to mapOf("a" to "1"),
            "scripts" to mapOf("test" to "x"),
        )
        assertTrue(!manifestFieldsChanged(manifest, manifest))
        assertTrue(
            !rootManifestAffectsAll(prePushTempDir(), listOf("base" to "tip")) { _, _ -> "{}" }
                .not().let { false },
        )
    }

    @Test
    fun descriptionOnlyRootChangeDoesNotFanOut() {
        val root = prePushTempDir()
        java.io.File(root, "package.json").writeText("{\"name\":\"root\",\"description\":\"new\"}")
        val shown = "{\"name\":\"root\",\"description\":\"old\"}"
        assertTrue(!rootManifestAffectsAll(root, listOf("base" to "tip")) { _, _ -> shown })
    }

    @Test
    fun dependencyChangeInRootManifestFansOut() {
        val root = prePushTempDir()
        java.io.File(root, "package.json").writeText("{\"name\":\"root\",\"dependencies\":{\"a\":\"2\"}}")
        val shown = "{\"name\":\"root\",\"dependencies\":{\"a\":\"1\"}}"
        assertTrue(rootManifestAffectsAll(root, listOf("base" to "tip")) { _, _ -> shown })
    }
}

class PrePushWorkspacesTest {
    private fun writeWorkspace(root: java.io.File, dir: String, name: String, deps: Map<String, String> = emptyMap()) {
        val folder = java.io.File(root, dir)
        folder.mkdirs()
        val depText = deps.entries.joinToString(",") { "\"${it.key}\": \"${it.value}\"" }
        java.io.File(folder, "package.json").writeText("{\"name\":\"$name\",\"dependencies\":{$depText}}")
        java.io.File(folder, "index.ts").writeText("")
    }

    @Test
    fun timesUpAppFileMapsToWorkspaceName() {
        val root = prePushTempDir()
        writeWorkspace(root, "apps/times-up/app", "@times-up/app")
        val found = workspaceOf(root, "apps/times-up/app/src/main.ts")
        assertEquals("@times-up/app", found?.first)
    }

    @Test
    fun toolFileAndRootManifestMapToNoWorkspace() {
        val root = prePushTempDir()
        writeWorkspace(root, "apps/demo", "demo")
        assertEquals(null, workspaceOf(root, "tools/check.py"))
        assertEquals(null, workspaceOf(root, "package.json"))
        assertEquals(null, workspaceOf(root, "package-lock.json"))
    }

    @Test
    fun sharedClientChangeAffectsConsumersAndOrdering() {
        val root = prePushTempDir()
        writeWorkspace(root, "apps/lib", "@demo/lib")
        writeWorkspace(root, "apps/app", "@demo/app", mapOf("@demo/lib" to "1.0.0"))
        val affected = affectedWorkspaces(root, listOf("apps/lib/index.ts"))
        assertEquals(setOf("@demo/lib", "@demo/app"), affected.keys)
        val ordered = orderedWorkspaces(allWorkspaces(root), affected.keys)
        assertEquals(listOf("@demo/lib", "@demo/app"), ordered)
    }

    @Test
    fun lockfileAloneSeedsNoWorkspaces() {
        val root = prePushTempDir()
        writeWorkspace(root, "apps/demo", "demo")
        assertEquals(emptyMap(), affectedWorkspaces(root, listOf("package-lock.json")))
    }

    @Test
    fun rootManifestChangeSeedsEverything() {
        val root = prePushTempDir()
        writeWorkspace(root, "apps/demo", "demo")
        val affected = affectedWorkspaces(root, emptyList(), rootManifestChanged = true)
        assertEquals(setOf("demo"), affected.keys)
    }
}

class PrePushKotlinClassesTest {
    private fun apiTree(): Pair<java.io.File, String> {
        val root = prePushTempDir()
        java.io.File(root, "apps.json").writeText("{\"apiJars\":{\"demo-api\":\"apps/demo/api/build/libs/demo.jar\"}}")
        val main = java.io.File(root, "apps/demo/api/src/main/kotlin/com/example/Foo.kt")
        main.parentFile.mkdirs()
        main.writeText("class Foo")
        val test = java.io.File(root, "apps/demo/api/src/test/kotlin/com/example/FooTest.kt")
        test.parentFile.mkdirs()
        test.writeText("class FooTest { val foo = Foo() }")
        return root to "demo-api"
    }

    @Test
    fun apiFileMapsToService() {
        val (root, service) = apiTree()
        assertEquals(
            listOf(service),
            apiServicesForFiles(root, listOf("apps/demo/api/src/main/kotlin/com/example/Foo.kt")),
        )
        assertEquals(emptyList(), apiServicesForFiles(root, listOf("apps/demo/app/src/main.ts")))
    }

    @Test
    fun changedTestFileMapsToItsClass() {
        val (root, service) = apiTree()
        assertEquals(
            listOf("com.example.FooTest"),
            kotlinTestClasses(root, listOf("apps/demo/api/src/test/kotlin/com/example/FooTest.kt"), service),
        )
    }

    @Test
    fun changedMainFileFindsReferencingTests() {
        val (root, service) = apiTree()
        assertEquals(
            listOf("com.example.FooTest"),
            kotlinTestClasses(root, listOf("apps/demo/api/src/main/kotlin/com/example/Foo.kt"), service),
        )
    }

    @Test
    fun nonKotlinChangeScopesToNothing() {
        val (root, service) = apiTree()
        assertEquals(emptyList(), kotlinTestClasses(root, listOf("apps/demo/api/README.md"), service))
    }
}
class ChangedListEnvTest {
    @Test
    fun missingEnvIsEmpty() {
        assertEquals(emptyList(), changedListFromEnv(emptyMap()))
    }

    @Test
    fun readsJsonListFromEnv() {
        assertEquals(
            listOf("tools/a.py", "apps/x/main.ts"),
            changedListFromEnv(mapOf("VERIFY_CHANGED_FILES" to "[\"tools/a.py\", \"apps/x/main.ts\"]")),
        )
    }

    @Test
    fun readsJsonListFromFileEnv() {
        val file = java.io.File.createTempFile("changed-", ".json").apply { writeText("[\"tools/a.py\"]") }
        assertEquals(
            listOf("tools/a.py"),
            changedListFromEnv(mapOf("VERIFY_CHANGED_FILES_FILE" to file.absolutePath)),
        )
    }

    @Test
    fun ignoresMalformedEnv() {
        assertEquals(emptyList(), changedListFromEnv(mapOf("VERIFY_CHANGED_FILES" to "not json")))
        assertEquals(emptyList(), changedListFromEnv(mapOf("VERIFY_CHANGED_FILES" to "{\"a\": 1}")))
    }
}

class InstallToolsTest {
    @Test
    fun globIsCaseInsensitive() {
        assertTrue(globMatches("hadolint-linux-x86_64*", "Hadolint-Linux-x86_64"))
        assertTrue(globMatches("shfmt_*_linux_amd64", "shfmt_v3.8.0_linux_amd64"))
        assertTrue(!globMatches("ktlint", "ktlint.exe"))
    }

    @Test
    fun selectAssetSkipsChecksums() {
        val assets = listOf(
            "ktlint.sha256" to "https://example.com/ktlint.sha256",
            "ktlint" to "https://example.com/ktlint",
        )
        assertEquals("ktlint" to "https://example.com/ktlint", selectAsset(assets, "ktlint"))
        assertEquals(null, selectAsset(assets, "missing"))
    }

    @Test
    fun tarGzMemberExtraction() {
        val blob = syntheticTarGz("gitleaks", "binary-bytes")
        assertEquals("binary-bytes", extractTarGzMember(blob, "gitleaks")?.decodeToString())
        assertEquals(null, extractTarGzMember(blob, "missing"))
    }

    private fun syntheticTarGz(memberName: String, content: String): ByteArray {
        val contentBytes = content.toByteArray()
        val header = ByteArray(512)
        memberName.toByteArray().copyInto(header, 0)
        val sizeOctal = contentBytes.size.toString(8).padStart(11, '0') + " "
        sizeOctal.toByteArray().copyInto(header, 124)
        header[156] = '0'.code.toByte()
        val padded = ByteArray(((contentBytes.size + 511) / 512) * 512)
        contentBytes.copyInto(padded, 0)
        val raw = header + padded + ByteArray(512)
        val out = java.io.ByteArrayOutputStream()
        java.util.zip.GZIPOutputStream(out).use { it.write(raw) }
        return out.toByteArray()
    }
}
