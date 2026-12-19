package workbench

import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import java.io.File
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream

/*
 * Back up the SeaweedFS S3 volume to a local tarball, ported from
 * tools/backup_seaweedfs.py. Read-only against the volume: a throwaway
 * container mounts it read-only and streams a tar.gz at gzip -9 to stdout,
 * which this writes to a local file in binary mode; archive verification
 * counts members so a truncated stream fails loudly.
 */

internal const val DEFAULT_BACKUP_VOLUME: String = "deploy_seaweedfs-data"
internal const val DEFAULT_BACKUP_IMAGE: String = "alpine"
internal const val DEFAULT_BACKUP_DOCKER_HOST: String = "tcp://127.0.0.1:2375"
private val BACKUP_DATE_FORMAT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneOffset.UTC)
private const val BACKUP_SIZE_TIMEOUT_SECONDS: Long = 600
private const val BACKUP_STREAM_TIMEOUT_SECONDS: Long = 7200

internal data class BackupConfig(val volume: String, val image: String, val dockerHost: String, val out: File)

internal fun parseBackupConfig(
    args: List<String>,
    env: Map<String, String> = System.getenv(),
    now: Instant = Instant.now(),
): BackupConfig {
    var volume = DEFAULT_BACKUP_VOLUME
    var image = DEFAULT_BACKUP_IMAGE
    var dockerHost = env["DOCKER_HOST"] ?: DEFAULT_BACKUP_DOCKER_HOST
    var out = File("seaweedfs-backup-${BACKUP_DATE_FORMAT.format(now)}.tar.gz")
    var index = 0
    while (index < args.size) {
        val arg = args[index]
        val name: String
        val inline: String?
        if (arg.startsWith("--") && "=" in arg) {
            name = arg.substringBefore("=")
            inline = arg.substringAfter("=")
        } else {
            name = arg
            inline = null
        }
        fun optionValue(): String {
            if (inline != null) return inline
            index++
            if (index >= args.size) error("argument $name: expected one argument")
            return args[index]
        }
        when (name) {
            "--volume" -> volume = optionValue()
            "--image" -> image = optionValue()
            "--docker-host" -> dockerHost = optionValue()
            "--out" -> out = File(optionValue())
            else -> error("unknown argument: $arg")
        }
        index++
    }
    return BackupConfig(volume, image, dockerHost, out)
}

internal fun realBackupVolumeSize(config: BackupConfig): String {
    val result = runCapture(
        null,
        listOf(
            "docker",
            "run",
            "--rm",
            "-v",
            "${config.volume}:/data:ro",
            config.image,
            "du",
            "-sh",
            "/data",
        ),
        env = mapOf("DOCKER_HOST" to config.dockerHost),
        timeoutSeconds = BACKUP_SIZE_TIMEOUT_SECONDS,
    )
    if (result.code != 0) {
        val detail = result.stderr.trim().ifEmpty { if (result.code == -1) "timed out" else "" }
        error("du failed on ${config.volume}: $detail")
    }
    return result.stdout.trim()
}

internal fun realBackupStream(config: BackupConfig): Long {
    config.out.parentFile?.mkdirs()
    val command = listOf(
        "docker",
        "run",
        "--rm",
        "-v",
        "${config.volume}:/data:ro",
        config.image,
        "sh",
        "-c",
        "set -o pipefail; tar -cf - -C /data . | gzip -9",
    )
    val builder = ProcessBuilder(command)
    builder.environment()["DOCKER_HOST"] = config.dockerHost
    builder.redirectOutput(config.out)
    builder.redirectErrorStream(false)
    val process = try {
        builder.start()
    } catch (error: java.io.IOException) {
        error("tar failed on ${config.volume}: ${error.message.orEmpty()}")
    }
    val stderr = StringBuilder()
    val reader = Thread { stderr.append(process.errorStream.readBytes().decodeToString()) }
    reader.start()
    val finished = process.waitFor(BACKUP_STREAM_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    if (!finished) {
        process.destroyForcibly()
        reader.join(5000)
        error("tar failed on ${config.volume}: timed out")
    }
    reader.join(5000)
    if (process.exitValue() != 0) {
        error("tar failed on ${config.volume}: ${stderr.toString().trim()}")
    }
    return config.out.length()
}

internal fun verifyBackupArchive(path: File): Int {
    if (path.length() == 0L) {
        error("backup produced no bytes at $path; stream truncated")
    }
    GZIPInputStream(path.inputStream()).use { gzip ->
        TarArchiveInputStream(gzip).use { tar ->
            var members = 0
            while (tar.nextEntry != null) members++
            return members
        }
    }
}

internal class BackupSeaweedfsDeps(
    val env: Map<String, String> = System.getenv(),
    val now: () -> Instant = { Instant.now() },
    val volumeSize: (BackupConfig) -> String = ::realBackupVolumeSize,
    val streamBackup: (BackupConfig) -> Long = ::realBackupStream,
    val verifyArchive: (File) -> Int = ::verifyBackupArchive,
    val output: (String) -> Unit = { line -> println(line) },
)

internal fun runBackupSeaweedfs(args: List<String>, deps: BackupSeaweedfsDeps = BackupSeaweedfsDeps()): Int {
    val config = parseBackupConfig(args, deps.env, deps.now())
    deps.output("backing up volume ${config.volume} via ${config.dockerHost}")
    deps.output(deps.volumeSize(config))
    val size = deps.streamBackup(config)
    val members = deps.verifyArchive(config.out)
    deps.output("wrote ${config.out} ($size bytes, $members members)")
    return 0
}
