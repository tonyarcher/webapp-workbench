package eightballapi.web

import kotlin.test.Test
import kotlin.test.assertEquals

class CapabilitiesControllerTest {
    @Test
    fun withoutKeyAdvertisesSettingsSyncOnly() {
        val body = CapabilitiesController("", "", "").capabilities()
        assertEquals(listOf("settings-sync", "wire-signals"), body.features)
        assertEquals(CapabilitiesController.SERVICE_NAME, body.service)
    }

    @Test
    fun withKeyAdvertisesWireRanking() {
        val body = CapabilitiesController("test-key", "", "").capabilities()
        assertEquals(listOf("settings-sync", "wire-signals", "wire-ranking"), body.features)
    }

    @Test
    fun withSiloConfigAdvertisesSiloFeedback() {
        val body = CapabilitiesController("", "http://silo-api:3000", "tok").capabilities()
        assertEquals(listOf("settings-sync", "wire-signals", "silo-feedback"), body.features)
    }
}
