package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class DeployWiringTest {
    private fun projectWithArgs(args: String): org.gradle.api.Project {
        val dir = java.io.File.createTempFile("wiring-", "").apply {
            delete()
            mkdirs()
        }
        val project = org.gradle.testfixtures.ProjectBuilder.builder()
            .withProjectDir(dir)
            .withName("wiring-test")
            .build()
        project.extensions.extraProperties.set("args", args)
        return project
    }

    @Test
    fun tokensAndAppTokensSplitFlagsFromApps() {
        val project = projectWithArgs("local times-up")
        assertEquals(listOf("local", "times-up"), project.deployTokens())
        assertEquals(listOf("times-up"), project.deployAppTokens())
    }

    @Test
    fun preflightIsANoOpForLocalDeploys() {
        // Local deploys never probe or heal the tunnel; this must return
        // without touching the network or bash.
        projectWithArgs("local").deployPreflight()
    }

    @Test
    fun verifyGateReadsDeployTokens() {
        assertTrue(shouldVerifyDeploy(projectWithArgs("times-up").deployTokens().toSet()))
    }
}
