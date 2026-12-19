package workbench

import org.apache.commons.compress.archivers.tar.TarArchiveEntry
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream
import java.io.File
import java.nio.file.Files
import java.time.Instant
import java.util.zip.GZIPOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class BackupSeaweedfsTest {
    private fun tempDir(): File = Files.createTempDirectory("backup-seaweedfs-test-").toFile().apply { deleteOnExit() }

    @Test
    fun parseConfigDefaultsAndUsesEnvDockerHost() {
        val now = Instant.parse("2026-12-19T23:59:00Z")
        val defaults = parseBackupConfig(emptyList(), emptyMap(), now)
        assertEquals(DEFAULT_BACKUP_VOLUME, defaults.volume)
        assertEquals(DEFAULT_BACKUP_IMAGE, defaults.image)
        assertEquals(DEFAULT_BACKUP_DOCKER_HOST, defaults.dockerHost)
        assertEquals(File("seaweedfs-backup-20261219.tar.gz"), defaults.out)

        val fromEnv = parseBackupConfig(emptyList(), mapOf("DOCKER_HOST" to "tcp://10.0.0.1:2375"), now)
        assertEquals("tcp://10.0.0.1:2375", fromEnv.dockerHost)
        val emptyEnv = parseBackupConfig(emptyList(), mapOf("DOCKER_HOST" to ""), now)
        assertEquals("", emptyEnv.dockerHost)
    }

    @Test
    fun parseConfigSupportsFlagsAndEqualsSyntax() {
        val config = parseBackupConfig(
            listOf(
                "--volume",
                "bucket-data",
                "--image=alpine:3.20",
                "--docker-host",
                "tcp://127.0.0.1:2375",
                "--out=out/backup.tar.gz",
            ),
            emptyMap(),
            Instant.parse("2026-01-02T00:00:00Z"),
        )
        assertEquals(
            BackupConfig("bucket-data", "alpine:3.20", "tcp://127.0.0.1:2375", File("out/backup.tar.gz")),
            config,
        )
        assertFailsWith<IllegalStateException> { parseBackupConfig(listOf("--bogus"), emptyMap()) }
        assertFailsWith<IllegalStateException> { parseBackupConfig(listOf("--volume"), emptyMap()) }
    }

    @Test
    fun runBackupCallsStepsInOrderAndPrintsSummary() {
        val out = File(tempDir(), "backup.tar.gz")
        val output = mutableListOf<String>()
        var parsed: BackupConfig? = null
        val deps = BackupSeaweedfsDeps(
            env = mapOf("DOCKER_HOST" to "tcp://tunnel:2375"),
            now = { Instant.parse("2026-12-19T00:00:00Z") },
            volumeSize = { config ->
                parsed = config
                "1.2G\n"
            },
            streamBackup = { config ->
                assertEquals(parsed, config)
                config.out.writeBytes(ByteArray(12) { 1 })
                12L
            },
            verifyArchive = { path ->
                assertEquals(out, path)
                3
            },
            output = { line -> output += line },
        )
        assertEquals(0, runBackupSeaweedfs(listOf("--out", out.path), deps))
        assertEquals(DEFAULT_BACKUP_VOLUME, parsed!!.volume)
        assertEquals("tcp://tunnel:2375", parsed!!.dockerHost)
        assertEquals(
            listOf(
                "backing up volume $DEFAULT_BACKUP_VOLUME via tcp://tunnel:2375",
                "1.2G\n",
                "wrote " + out.path + " (12 bytes, 3 members)",
            ),
            output,
        )
    }

    @Test
    fun verifyArchiveCountsMembersAndRejectsEmptyFile() {
        val dir = tempDir()
        val empty = File(dir, "empty.tar.gz").apply { writeBytes(ByteArray(0)) }
        val emptyError = assertFailsWith<IllegalStateException> { verifyBackupArchive(empty) }
        assertTrue(emptyError.message!!.contains("backup produced no bytes"))

        val archive = File(dir, "ok.tar.gz")
        GZIPOutputStream(archive.outputStream()).use { gzip ->
            TarArchiveOutputStream(gzip).use { tar ->
                for (name in listOf("a.txt", "dir/b.txt")) {
                    val entry = TarArchiveEntry(name).apply { size = 1L }
                    tar.putArchiveEntry(entry)
                    tar.write('x'.code)
                    tar.closeArchiveEntry()
                }
            }
        }
        assertEquals(2, verifyBackupArchive(archive))
    }
}
