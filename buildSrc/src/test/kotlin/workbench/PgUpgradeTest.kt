package workbench

import java.io.File
import java.nio.file.Files
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PgUpgradeTest {
    private fun tempRoot(): File = Files.createTempDirectory("pg-upgrade-test-").toFile().apply { deleteOnExit() }

    private fun fakeDeps(
        env: Map<String, String> = mapOf("DOCKER_HOST" to "tunnel"),
        wsl: (List<String>) -> ProcResult = { ProcResult(0, "", "") },
        isWindows: Boolean = false,
        httpStatus: (String) -> Int = { path -> if (path == "/user-api/healthz") 200 else 200 },
        tables: Map<String, List<String>> = mapOf("db_a" to listOf("items"), "db_b" to listOf("items")),
        counts: Map<Pair<String, String>, String> = mapOf(("db_a" to "items") to "5", ("db_b" to "items") to "5"),
        version: String = "18.2",
        databaseList: String = "db_a\ndb_b\n",
        containerState: (String) -> String = { "running" },
        logs: (String) -> String = { "" },
    ): PgUpgradeDeps = PgUpgradeDeps(
        env = env,
        docker = { args, _ ->
            when {
                args.take(2) == listOf("inspect", "deploy-postgres-1") ->
                    ProcResult(0, "POSTGRES_USER=app\n", "")

                args.firstOrNull() == "inspect" -> {
                    val container = args[1]
                    val api = container.removePrefix("deploy-").removeSuffix("-1")
                    ProcResult(0, containerState(api) + "\n", "")
                }

                args.firstOrNull() == "logs" -> {
                    val container = args[1]
                    val api = container.removePrefix("deploy-").removeSuffix("-1")
                    ProcResult(0, logs(api), "")
                }

                args.take(2) == listOf("exec", "deploy-postgres-1") -> {
                    val sql = args.last()
                    val db = args.getOrNull(args.indexOf("-d") + 1).orEmpty()
                    val out = when {
                        sql.startsWith("show server_version") -> version

                        sql.contains("information_schema.tables") ->
                            tables[db].orEmpty().joinToString("\n") { it + "\n" }

                        sql.startsWith("select datname from pg_database") -> databaseList

                        sql.startsWith("select count(*) from") -> {
                            val table = sql.substringAfter("from \"").substringBefore("\"")
                            counts[db to table].orEmpty()
                        }

                        else -> ""
                    }
                    ProcResult(0, out, "")
                }

                else -> ProcResult(1, "", "unexpected docker args: ${args.joinToString(" ")}")
            }
        },
        wsl = wsl,
        httpStatus = httpStatus,
        sleepMillis = { },
        now = { Instant.parse("2026-12-19T12:34:56Z") },
        isWindows = isWindows,
    )

    @Test
    fun writesDeterministicSnapshotWithProvenance() {
        val root = tempRoot()
        val snapshot = pgSnapshotFile(root)
        val counts = linkedMapOf<String, Map<String, Long>>(
            "users" to linkedMapOf("sessions" to 42L, "users" to 3L),
        )
        val lowered = pgWriteSnapshot(snapshot, counts, "18.2", emptyMap(), Instant.parse("2026-12-19T12:34:56Z"))
        assertTrue(lowered.isEmpty())
        val text = snapshot.readText()
        assertTrue(text.endsWith("\n"))
        assertTrue(text.contains("\"captured_at\": \"2026-12-19T12:34:56+00:00\""))
        assertTrue(text.contains("\"server_version\": \"18.2\""))
        assertTrue(text.contains("\"note\": \"row-loss floor; regenerate only from data verified good\""))
        assertEquals(counts, pgLoadSnapshotCounts(snapshot))
        assertEquals(
            mapOf(
                "captured_at" to "2026-12-19T12:34:56+00:00",
                "server_version" to "18.2",
                "note" to "row-loss floor; regenerate only from data verified good",
            ),
            pgSnapshotProvenance(snapshot),
        )
        assertTrue(snapshot.readText().indexOf("\"counts\"") < snapshot.readText().indexOf("\"provenance\""))
    }

    @Test
    fun loadSnapshotHandlesMissingAndMalformedValues() {
        val root = tempRoot()
        val missing = pgSnapshotFile(root)
        assertEquals(emptyMap(), pgLoadSnapshotCounts(missing))
        assertEquals(emptyMap(), pgSnapshotProvenance(missing))
        missing.parentFile.mkdirs()
        missing.writeText(
            "{\"counts\":{\"users\":{\"rows\":4,\"bad\":\"x\"},\"other\":7}," +
                "\"provenance\":{\"captured_at\":\"now\",\"count\":3}}",
        )
        assertEquals(mapOf("users" to mapOf("rows" to 4L)), pgLoadSnapshotCounts(missing))
        assertEquals(mapOf("captured_at" to "now"), pgSnapshotProvenance(missing))
    }

    @Test
    fun writeSnapshotReturnsAndReportsLoweredTables() {
        val root = tempRoot()
        val snapshot = pgSnapshotFile(root)
        val previous = mapOf("users" to mapOf("sessions" to 10L, "auth" to 5L))
        val counts = mapOf("users" to mapOf("sessions" to 7L, "auth" to 8L))
        val lowered = pgWriteSnapshot(snapshot, counts, "18.2", previous)
        assertEquals(listOf("users.sessions 10->7"), lowered)
        assertEquals(counts, pgLoadSnapshotCounts(snapshot))
    }

    @Test
    fun checkOneDbFlagsLossMissingAndNoSnapshot() {
        assertTrue(pgCheckOneDb("users", null, mapOf("t" to 1L))!!.contains("absent from the cluster"))
        assertTrue(pgCheckOneDb("users", mapOf("t" to 1L), null)!!.contains("no snapshot recorded"))
        assertTrue(pgCheckOneDb("users", mapOf("t" to 1L), emptyMap())!!.contains("floor records no tables"))
        assertEquals(
            "users: rows LOST in 1 table(s): sessions 10->7",
            pgCheckOneDb("users", mapOf("sessions" to 7L, "auth" to 8L), mapOf("sessions" to 10L, "auth" to 5L)),
        )
        assertNull(pgCheckOneDb("users", mapOf("sessions" to 12L, "new" to 1L), mapOf("sessions" to 10L)))
    }

    @Test
    fun checkRowsUsesUnionOfLiveAndSnapshotDatabases() {
        val root = tempRoot()
        val snapshot = pgSnapshotFile(root)
        pgWriteSnapshot(
            snapshot,
            mapOf("users" to mapOf("items" to 4L), "gone" to mapOf("items" to 2L)),
            "18.2",
            emptyMap(),
        )
        val deps = fakeDeps(
            databaseList = "users\n",
            tables = mapOf("users" to listOf("items")),
            counts = mapOf(("users" to "items") to "5"),
        )
        val failures = pgCheckRows(deps, root, "app", listOf("users"))
        assertEquals(listOf("gone: recorded in the floor but absent from the cluster"), failures)
    }

    @Test
    fun scalarUsesWslFirstOnWindowsAndFailsOnEmptyOutput() {
        var dockerCalled = false
        val wslDeps = PgUpgradeDeps(
            env = mapOf("DOCKER_HOST" to "tunnel"),
            docker = { _, _ ->
                dockerCalled = true
                ProcResult(0, "docker-late", "")
            },
            wsl = { args ->
                assertEquals(listOf("wsl", "-d", "Ubuntu"), args.take(3))
                ProcResult(0, "42\n", "")
            },
            isWindows = true,
        )
        assertEquals("42", pgScalar(wslDeps, "db", "app", "select 42;"))
        assertTrue(!dockerCalled)

        val fallbackDeps = PgUpgradeDeps(
            env = mapOf("DOCKER_HOST" to "tunnel"),
            docker = { _, _ -> ProcResult(0, "fallback\n", "") },
            wsl = { ProcResult(0, "   ", "wsl error") },
            isWindows = true,
        )
        assertEquals("fallback", pgScalar(fallbackDeps, "db", "app", "select 42;"))

        val emptyDeps = PgUpgradeDeps(
            env = mapOf("DOCKER_HOST" to "tunnel"),
            docker = { _, _ -> ProcResult(0, "", "") },
            isWindows = false,
        )
        val error = assertFailsWith<IllegalStateException> { pgScalar(emptyDeps, "db", "app", "select 42;") }
        assertTrue(error.message!!.contains("psql returned nothing"))
    }

    @Test
    fun waitForApisPollsHealthThenInspectsContainers() {
        var calls = 0
        val deps = fakeDeps(httpStatus = {
            calls++
            200
        }, isWindows = false)
        assertEquals(emptyList(), pgWaitForApis(deps, "app"))
        assertEquals(1, calls)

        val downDeps = fakeDeps(
            containerState = { api -> if (api == "times-up-api") "restarting" else "running" },
        )
        assertEquals(listOf("times-up-api=restarting"), pgWaitForApis(downDeps, "app"))
    }

    @Test
    fun checkRoutesAndBootReportFailures() {
        val routeDeps = fakeDeps(httpStatus = { path -> if (path == "/auth/") 500 else 200 })
        assertEquals(listOf("/auth/ -> 500"), pgCheckRoutes(routeDeps))

        val bootDeps = fakeDeps(
            logs = { api -> if (api == "sloan-api") "boot_failed: db down" else "ready" },
        )
        assertEquals(listOf("sloan-api logged boot_failed"), pgCheckBoot(bootDeps))
    }

    @Test
    fun recordSnapshotRefusesOverwriteUnlessForced() {
        val root = tempRoot()
        val snapshot = pgSnapshotFile(root)
        pgWriteSnapshot(snapshot, mapOf("db_a" to mapOf("items" to 5L)), "18.2", emptyMap())
        val deps = fakeDeps(counts = mapOf(("db_a" to "items") to "4"))
        assertEquals(1, pgRecordSnapshot(deps, root, "app", "18.2", listOf("db_a"), force = false))
        assertEquals(mapOf("db_a" to mapOf("items" to 5L)), pgLoadSnapshotCounts(snapshot))
        assertEquals(0, pgRecordSnapshot(deps, root, "app", "18.2", listOf("db_a"), force = true))
        assertEquals(mapOf("db_a" to mapOf("items" to 4L)), pgLoadSnapshotCounts(snapshot))
    }

    @Test
    fun runPgUpgradeCheckFailsWithoutDockerHost() {
        val deps = fakeDeps(env = emptyMap())
        assertEquals(1, runPgUpgradeCheck(tempRoot(), emptyList(), deps))
    }

    @Test
    fun runPgUpgradeCheckVerifiesVersionRowsRoutesAndBoot() {
        val root = tempRoot()
        val snapshot = pgSnapshotFile(root)
        pgWriteSnapshot(
            snapshot,
            mapOf("db_a" to mapOf("items" to 5L), "db_b" to mapOf("items" to 5L)),
            "18.2",
            emptyMap(),
        )
        assertEquals(0, runPgUpgradeCheck(root, emptyList(), fakeDeps()))
        assertEquals(2, runPgUpgradeCheck(root, emptyList(), fakeDeps(version = "17.9")))
        assertEquals(
            2,
            runPgUpgradeCheck(
                root,
                emptyList(),
                fakeDeps(counts = mapOf(("db_a" to "items") to "4", ("db_b" to "items") to "5")),
            ),
        )
        assertEquals(1, runPgUpgradeCheck(root, emptyList(), fakeDeps(env = emptyMap())))
    }
}
