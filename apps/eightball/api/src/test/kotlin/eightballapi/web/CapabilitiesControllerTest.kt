package eightballapi.web

import kotlin.test.Test
import kotlin.test.assertEquals

class CapabilitiesControllerTest {
    @Test
    fun withoutKeyAdvertisesSettingsSyncOnly() {
        val body = CapabilitiesController("").capabilities()
        assertEquals(listOf("settings-sync"), body.features)
        assertEquals(CapabilitiesController.SERVICE_NAME, body.service)
    }

    @Test
    fun withKeyAdvertisesWireRanking() {
        val body = CapabilitiesController("test-key").capabilities()
        assertEquals(listOf("settings-sync", "wire-ranking"), body.features)
    }
}
