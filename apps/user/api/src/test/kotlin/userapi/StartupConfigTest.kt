package userapi

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.springframework.boot.context.metrics.buffering.BufferingApplicationStartup

class StartupConfigTest {
    @Test
    fun `buffering startup records timeline events`() {
        val startup = BufferingApplicationStartup(16)
        startup.startRecording()
        val step = startup.start("test.step")
        step.end()
        assertTrue(startup.bufferedTimeline.events.isNotEmpty())
    }

    @Test
    fun `base config exposes startup actuator as read only`() {
        val yml = resourceText("application.yml")
        assertTrue(yml.contains("include: health,info,metrics,prometheus,startup"))
        assertTrue(yml.contains("startup:"))
        assertTrue(yml.contains("access: read_only"))
    }

    @Test
    fun `dev config allows unrestricted startup actuator`() {
        val yml = resourceText("application-dev.yml")
        assertTrue(yml.contains("access: unrestricted"))
    }

    private fun resourceText(name: String): String = checkNotNull(javaClass.classLoader.getResource(name)).readText()
}
