package timesupapi.storage

import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import timesupapi.articles.ArticleRepo
import timesupapi.platform.ErrorAdvice
import timesupapi.platform.IdentityUser
import timesupapi.platform.isAdminSubject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AdminGateTest {
    @Test
    fun subjectListParsing() {
        assertFalse(isAdminSubject("u1", null))
        assertFalse(isAdminSubject("u1", ""))
        assertFalse(isAdminSubject("u1", "  "))
        assertTrue(isAdminSubject("u1", "u1"))
        assertTrue(isAdminSubject("u2", "u1, u2 ,u3"))
        assertFalse(isAdminSubject("u9", "u1,u2"))
    }
}

class AdminStorageControllerTest {
    private val user: IdentityUser = mock()
    private val config: BodyObjectStoreConfig = mock()
    private val pressure: StoragePressureService = mock()
    private val articles: ArticleRepo = mock()
    private val bodies: ArticleBodyRepo = mock()
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(
        AdminStorageController(user, config, pressure, articles, bodies),
    ).setControllerAdvice(ErrorAdvice()).build()

    @Test
    fun nonAdminGets404() {
        whenever(user.isAdmin).thenReturn(false)
        mvc.perform(get("/admin/storage/status").header("X-Api-Version", "1"))
            .andExpect(status().isNotFound)
    }

    private fun stubCounts() {
        whenever(articles.count()).thenReturn(1234L)
        whenever(bodies.countByContentHtmlIsNotNull()).thenReturn(100L)
        whenever(articles.countByExcerptKeyIsNotNull()).thenReturn(40L)
    }

    @Test
    fun adminSeesPressureAndTierCounts() {
        whenever(user.isAdmin).thenReturn(true)
        whenever(config.enabled()).thenReturn(true)
        whenever(config.offloadEnabled).thenReturn(true)
        whenever(config.requirePressure).thenReturn(true)
        whenever(config.purgeEnabled).thenReturn(true)
        whenever(config.purgeAfterDays).thenReturn(365)
        whenever(pressure.snapshot()).thenReturn(
            StoragePressure(
                databaseBytes = 5_000_000L,
                backupMinutes = 20L,
                dbTriggerBytes = 2_000_000_000L,
                backupTriggerMinutes = 15L,
            ),
        )
        stubCounts()
        mvc.perform(get("/admin/storage/status").header("X-Api-Version", "1"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.databaseBytes").value(5_000_000))
            .andExpect(jsonPath("$.pressureTriggered").value(true))
            .andExpect(jsonPath("$.articles").value(1234))
            .andExpect(jsonPath("$.bodiesInDb").value(100))
            .andExpect(jsonPath("$.excerptsOffloaded").value(40))
            .andExpect(jsonPath("$.purgeAfterDays").value(365))
    }

    @Test
    fun configDefaultsAreVisible() {
        val defaults = BodyObjectStoreConfig()
        assertEquals(false, defaults.enabled())
        assertEquals(365, defaults.purgeAfterDays)
    }
}
