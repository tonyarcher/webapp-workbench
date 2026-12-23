package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class S3PublishSupportTest {
    fun s3CopyCommandUploadsTheDocumentOverIndexHtml() {
        assertEquals(
            listOf("aws", "s3", "cp", "rendered.html", "s3://bucket/apps/times-up/index.html"),
            s3CopyCommand("bucket", "apps/times-up", "rendered.html"),
        )
        assertEquals(
            listOf(
                "aws",
                "s3",
                "cp",
                "rendered.html",
                "s3://bucket/apps/times-up/index.html",
                "--endpoint-url",
                "http://seaweedfs:8333",
            ),
            s3CopyCommand("bucket", "apps/times-up", "rendered.html", "http://seaweedfs:8333"),
        )
    }

    @Test
    fun mcCopyCommandUploadsTheDocumentOverIndexHtml() {
        assertEquals(
            listOf("mc", "cp", "rendered.html", "workbench/bucket/apps/times-up/index.html"),
            mcCopyCommand("workbench", "bucket", "apps/times-up", "rendered.html"),
        )
    }

    @Test
    fun publishToolPrefersMcWhenCredsAvailableElseAws() {
        val dir = java.nio.file.Files.createTempDirectory("path").toFile()
        try {
            assertEquals(PublishTool.NONE, publishTool(dir.absolutePath, "Linux"))
            java.io.File(dir, "mc").createNewFile()
            assertEquals(PublishTool.MC, publishTool(dir.absolutePath, "Linux"))
            java.io.File(dir, "aws").createNewFile()
            assertEquals(PublishTool.AWS, publishTool(dir.absolutePath, "Linux"))
            assertEquals(PublishTool.MC, publishTool(dir.absolutePath, "Linux", mcCredsAvailable = true))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun publishToolLooksForExeOnWindows() {
        val dir = java.nio.file.Files.createTempDirectory("path").toFile()
        try {
            java.io.File(dir, "mc").createNewFile()
            assertEquals(PublishTool.NONE, publishTool(dir.absolutePath, "Windows 10"))
            java.io.File(dir, "mc.exe").createNewFile()
            assertEquals(PublishTool.MC, publishTool(dir.absolutePath, "Windows 10"))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun publishToolIgnoresAnEmptyPath() {
        assertEquals(PublishTool.NONE, publishTool(null, "Linux"))
        assertEquals(PublishTool.NONE, publishTool("", "Linux"))
    }

    @Test
    fun mcMirrorCommandMirrorsWithDelete() {
        assertEquals(
            listOf("mc", "mirror", "--overwrite", "--remove", "dist", "workbench/bucket/apps/times-up"),
            mcMirrorCommand("workbench", "bucket", "apps/times-up", "dist"),
        )
    }

    @Test
    fun mcHostEnvCarriesEndpointAndCredentials() {
        assertEquals(
            mapOf("MC_HOST_workbench" to "http://key:secret@localhost:9000"),
            mcHostEnv("workbench", "http://localhost:9000", "key", "secret"),
        )
        assertEquals(
            mapOf("MC_HOST_workbench" to "https://k:s@seaweedfs:8333"),
            mcHostEnv("workbench", "https://seaweedfs:8333/", "k", "s"),
        )
    }

    @Test
    fun s3MakeBucketCommandAddsEndpointUrlWhenSet() {
        assertEquals(
            listOf("aws", "s3", "mb", "s3://bucket"),
            s3MakeBucketCommand("bucket"),
        )
        assertEquals(
            listOf("aws", "s3", "mb", "s3://bucket", "--endpoint-url", "http://seaweedfs:8333"),
            s3MakeBucketCommand("bucket", "http://seaweedfs:8333"),
        )
    }

    @Test
    fun mcMakeBucketCommandIgnoresExisting() {
        assertEquals(
            listOf("mc", "mb", "--ignore-existing", "workbench/bucket"),
            mcMakeBucketCommand("workbench", "bucket"),
        )
        assertEquals(
            listOf("mc", "mb", "--ignore-existing", "workbench/bucket"),
            mcMakeBucketCommand("workbench", "bucket/"),
        )
    }

    @Test
    fun alreadyOwnsBucketRecognizesExistingBucket() {
        assertFalse(alreadyOwnsBucket(""))
        assertFalse(alreadyOwnsBucket("some other error"))
        assertTrue(alreadyOwnsBucket("An error occurred (BucketAlreadyOwnedByYou)"))
        assertTrue(alreadyOwnsBucket("An error occurred (BucketAlreadyExists)"))
    }

    @Test
    fun assetsFitBaseAcceptsTheAppBasePath() {
        val html = """<script src="/baseball/assets/index-a.js"></script>""" +
            """<link rel="stylesheet" href="/baseball/assets/index.css">"""
        assertTrue(assetsFitBase(html, "/baseball/"))
    }

    @Test
    fun assetsFitBaseAcceptsRelativeReferences() {
        val html = """<script src="./assets/index-a.js"></script>""" +
            """<link rel="stylesheet" href="./assets/index.css">"""
        assertTrue(assetsFitBase(html, "/fitness/"))
    }

    @Test
    fun assetsFitBaseRejectsTheOriginRoot() {
        val html = """<script src="/assets/index-a.js"></script>""" +
            """<link rel="stylesheet" href="/assets/index.css">"""
        assertFalse(assetsFitBase(html, "/baseball/"))
    }

    @Test
    fun assetsFitBaseIgnoresNonAssetAndAbsoluteReferences() {
        val html = """<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Outfit">""" +
            """<link rel="icon" href="/favicon.svg">""" +
            """<script src="https://cdn.example.com/assets/vendor.js"></script>"""
        assertTrue(assetsFitBase(html, "/baseball/"))
    }

    @Test
    fun storeUpstreamPointsAtTheSeaweedFsS3Port() {
        assertEquals("http://seaweedfs:8333", STORE_UPSTREAM)
    }

    @Test
    fun s3StepErrorNamesATimeoutInsteadOfAnEmptyFailure() {
        assertEquals(
            "S3 bucket create timed out after ${S3_COMMAND_TIMEOUT_SECONDS}s (object store unresponsive)",
            s3StepError("S3 bucket create", -1, ""),
        )
        assertEquals(
            "S3 publish failed: mc: access denied",
            s3StepError("S3 publish", 1, "mc: access denied\n"),
        )
    }
}
