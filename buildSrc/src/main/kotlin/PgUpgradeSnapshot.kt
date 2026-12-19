package workbench

import java.io.File
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/*
 * Row-count floor persistence for the Postgres upgrade check, ported from
 * tools/check_pg_upgrade.py. The snapshot is the floor that stops row loss
 * being silently normalised: overwriting it lowers what future runs treat
 * as acceptable, so writes are explicit and warn about lowered tables.
 */

internal const val PG_SNAPSHOT_RELATIVE: String = "tools/pg_row_snapshot.json"
private const val PG_SNAPSHOT_NOTE: String = "row-loss floor; regenerate only from data verified good"
private val PG_SNAPSHOT_TIME_FORMAT: DateTimeFormatter =
    DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssxxx").withZone(ZoneOffset.UTC)

internal fun pgSnapshotFile(root: File): File = File(root, PG_SNAPSHOT_RELATIVE)

internal fun pgLoadSnapshotRoot(path: File): Map<*, *> {
    if (!path.exists()) return emptyMap<String, Any>()
    val parsed = parseJson(path.readText())
    return parsed as? Map<*, *> ?: emptyMap<String, Any>()
}

internal fun pgLoadSnapshotCounts(path: File): Map<String, Map<String, Long>> {
    val rawCounts = pgLoadSnapshotRoot(path)["counts"] as? Map<*, *> ?: return emptyMap()
    val result = LinkedHashMap<String, Map<String, Long>>()
    for ((db, tables) in rawCounts) {
        val tableMap = tables as? Map<*, *> ?: continue
        val parsedTables = LinkedHashMap<String, Long>()
        for ((table, count) in tableMap) {
            val value = (count as? Number)?.toLong() ?: continue
            parsedTables[table.toString()] = value
        }
        result[db.toString()] = parsedTables
    }
    return result
}

internal fun pgSnapshotProvenance(path: File): Map<String, String> {
    val raw = pgLoadSnapshotRoot(path)["provenance"] as? Map<*, *> ?: return emptyMap()
    val result = LinkedHashMap<String, String>()
    for ((key, value) in raw) {
        if (value is String) result[key.toString()] = value
    }
    return result
}

internal fun pgFormatSnapshotTime(now: Instant): String = PG_SNAPSHOT_TIME_FORMAT.format(now)

internal fun pgWriteSnapshot(
    path: File,
    counts: Map<String, Map<String, Long>>,
    version: String,
    previous: Map<String, Map<String, Long>>,
    now: Instant = Instant.now(),
): List<String> {
    val lowered = mutableListOf<String>()
    for ((db, tables) in previous) {
        for ((table, count) in tables) {
            val next = counts[db]?.get(table) ?: 0L
            if (next < count) lowered += "$db.$table $count->$next"
        }
    }
    if (lowered.isNotEmpty()) {
        println("  WARNING: ${lowered.size} table(s) LOWERED vs the previous floor:")
        lowered.take(10).forEach { println("    $it") }
        if (lowered.size > 10) println("    ... and ${lowered.size - 10} more")
    }
    val provenance = linkedMapOf<String, Any?>(
        "captured_at" to pgFormatSnapshotTime(now),
        "server_version" to version,
        "note" to PG_SNAPSHOT_NOTE,
    )
    val payload = linkedMapOf<String, Any?>(
        "provenance" to provenance,
        "counts" to counts,
    )
    path.parentFile?.mkdirs()
    path.writeBytes((jsonDumps(payload) + "\n").toByteArray(Charsets.UTF_8))
    return lowered
}
