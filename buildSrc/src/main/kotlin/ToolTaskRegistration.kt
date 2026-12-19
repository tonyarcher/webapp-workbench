package workbench

import org.gradle.api.Project

/*
 * Maintenance and operator tool tasks. Each task is a thin shell over its
 * buildSrc driver; options use Gradle properties because the tools are invoked
 * through the wrapper rather than a standalone script.
 */

private fun Project.toolFlag(name: String): Boolean {
    val value = findProperty(name)?.toString() ?: return false
    return value.trim().lowercase() !in setOf("0", "false", "no", "off")
}

private fun Project.appendOption(args: MutableList<String>, property: String, flag: String) {
    val value = findProperty(property)?.toString() ?: return
    args += flag
    args += value
}

fun Project.registerToolTasks() {
    tasks.register("buildGrafanaDashboards") {
        group = "deployment"
        description = "Write generated Grafana dashboards (-Pcheck verifies committed copies)"
        notCompatibleWithConfigurationCache("dashboards read/write deploy files at execution time")
        doLast {
            val code = runBuildGrafanaDashboards(rootDir, toolFlag("check"))
            if (code != 0) error("buildGrafanaDashboards failed with code $code")
        }
    }

    tasks.register("checkDashboardQueries") {
        group = "verification"
        description = "Run every generated Grafana dashboard LogsQL query against live VictoriaLogs"
        notCompatibleWithConfigurationCache("reads dashboards and shells out to WSL/docker at execution time")
        doLast {
            val code = runCheckDashboardQueries(rootDir)
            if (code != 0) error("checkDashboardQueries failed with code $code")
        }
    }

    tasks.register("checkPgUpgrade") {
        group = "deployment"
        description =
            "Verify the Postgres upgrade (row floor, routes, boot; -PwriteSnapshot records, -Pforce overwrites)"
        notCompatibleWithConfigurationCache("reads env/files and shells out to docker/psql/HTTP at execution time")
        doLast {
            val args = mutableListOf<String>()
            if (toolFlag("writeSnapshot")) args += "--write-snapshot"
            if (toolFlag("force")) args += "--force"
            val code = runPgUpgradeCheck(rootDir, args)
            if (code != 0) error("checkPgUpgrade failed with code $code")
        }
    }

    tasks.register("backupSeaweedfs") {
        group = "deployment"
        description = "Back up the SeaweedFS volume to a local tar.gz (-Pvolume, -Pimage, -PdockerHost, -Pout)"
        notCompatibleWithConfigurationCache("streams docker output to a local backup file at execution time")
        doLast {
            val args = mutableListOf<String>()
            appendOption(args, "volume", "--volume")
            appendOption(args, "image", "--image")
            appendOption(args, "dockerHost", "--docker-host")
            appendOption(args, "out", "--out")
            val code = runBackupSeaweedfs(args)
            if (code != 0) error("backupSeaweedfs failed with code $code")
        }
    }

    tasks.register("makeTimesUpIcons") {
        group = "build"
        description = "Regenerate the Times Up PWA icons (-Psizes=192,512)"
        notCompatibleWithConfigurationCache("writes generated PNGs into the app public directory at execution time")
        doLast {
            val sizes = parseIconSizes(findProperty("sizes")?.toString())
            makeTimesUpIcons(rootDir, sizes)
        }
    }

    tasks.register("tunnel") {
        group = "deployment"
        description = "Open, close, or inspect the SSH tunnel to the remote Docker engine (-Paction=up|down|status)"
        notCompatibleWithConfigurationCache("reads the VPN env file and starts ssh processes at execution time")
        doLast {
            val action = findProperty("action")?.toString() ?: "up"
            val code = runTunnel(rootDir, action)
            if (code != 0) error("tunnel $action failed with code $code")
        }
    }
}
