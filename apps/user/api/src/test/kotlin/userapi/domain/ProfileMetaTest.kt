package userapi.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ProfileMetaTest {
    @Test
    fun filterTrimsAndBoundsLength() {
        assertEquals("ball", validAppsFilter("  ball "))
        assertEquals("", validAppsFilter("   "))
        assertEquals("x".repeat(APPS_FILTER_MAX), validAppsFilter("x".repeat(APPS_FILTER_MAX)))
        assertNull(validAppsFilter("x".repeat(APPS_FILTER_MAX + 1)))
    }

    @Test
    fun pinnedKeepsSlugShapeAndFirstSeenOrder() {
        assertEquals(
            listOf("baseball", "times-up"),
            validAppsPinned(listOf("baseball", "times-up", "baseball")),
        )
        assertEquals(emptyList(), validAppsPinned(emptyList()))
    }

    @Test
    fun pinnedRejectsMalformedAndOversized() {
        assertNull(validAppsPinned(listOf("Bad Id")))
        assertNull(validAppsPinned(listOf("/baseball/")))
        assertNull(validAppsPinned(listOf("")))
        assertNull(validAppsPinned(List(APPS_PINNED_MAX + 1) { "app-$it" }))
    }
}
