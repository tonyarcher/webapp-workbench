package timesupapi.push

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Test
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class QuietHoursPolicyTest {
    private val mapper = ObjectMapper()

    @Test
    fun disabledWindowIsNeverQuiet() {
        val window = QuietWindow(enabled = false, startMinute = 0, endMinute = 1439, zoneId = "UTC")
        assertFalse(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T12:00:00Z"), window))
    }

    @Test
    fun wrappingWindowCoversNightMinutes() {
        val window = QuietWindow(enabled = true, startMinute = 22 * 60, endMinute = 7 * 60, zoneId = "UTC")
        assertTrue(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T23:30:00Z"), window))
        assertTrue(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T06:59:00Z"), window))
        assertFalse(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T07:00:00Z"), window))
        assertFalse(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T12:00:00Z"), window))
    }

    @Test
    fun emptyWindowIsNeverQuiet() {
        val window = QuietWindow(enabled = true, startMinute = 600, endMinute = 600, zoneId = "UTC")
        assertFalse(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T10:00:00Z"), window))
    }

    @Test
    fun zoneShiftsTheWindow() {
        val window = QuietWindow(enabled = true, startMinute = 22 * 60, endMinute = 7 * 60, zoneId = "America/Denver")
        // 06:30Z is 23:30 previous day in Denver: inside the window.
        assertTrue(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T06:30:00Z"), window))
    }

    @Test
    fun missingOrInvalidZoneNeverSuppresses() {
        val atNight = Instant.parse("2026-01-01T23:30:00Z")
        assertFalse(QuietHoursPolicy.isQuiet(atNight, QuietWindow(enabled = true, zoneId = null)))
        assertFalse(QuietHoursPolicy.isQuiet(atNight, QuietWindow(enabled = true, zoneId = "Nowhere/Special")))
    }

    @Test
    fun sameDayWindowCoversWorkHours() {
        val window = QuietWindow(enabled = true, startMinute = 9 * 60, endMinute = 17 * 60, zoneId = "UTC")
        assertTrue(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T12:00:00Z"), window))
        assertFalse(QuietHoursPolicy.isQuiet(Instant.parse("2026-01-01T18:00:00Z"), window))
    }

    @Test
    fun parseReadsSyncedShapeAndDefaultsGarbage() {
        val parsed = QuietHoursPolicy.parse(
            """{"enabled":true,"startMinute":1380,"endMinute":420,"timeZone":"UTC"}""",
            mapper,
        )
        assertEquals(QuietWindow(enabled = true, startMinute = 1380, endMinute = 420, zoneId = "UTC"), parsed)
        assertEquals(QuietWindow(), QuietHoursPolicy.parse("not json", mapper))
        assertEquals(QuietWindow(), QuietHoursPolicy.parse(null, mapper))
        assertEquals(QuietWindow(), QuietHoursPolicy.parse("{}", mapper))
        assertEquals(null, QuietHoursPolicy.parse("""{"timeZone":""}""", mapper).zoneId)
        val fallback = QuietHoursPolicy.parse("""{"enabled":true,"startMinute":9999}""", mapper)
        assertEquals(22 * 60, fallback.startMinute)
    }
}

class VapidSettingsTest {
    @Test
    fun emptyEnvDisablesPush() {
        val settings = vapidSettingsFromEnv(emptyMap())
        assertFalse(settings.enabled)
        assertEquals("mailto:times-up@localhost", settings.subject)
    }

    @Test
    fun explicitSubjectAndPartialKeys() {
        val settings = vapidSettingsFromEnv(
            mapOf("VAPID_PUBLIC_KEY" to "pub", "VAPID_SUBJECT" to "mailto:ops@example.com"),
        )
        assertFalse(settings.enabled)
        assertEquals("mailto:ops@example.com", settings.subject)
    }

    @Test
    fun keypairEnablesPushAndBlanksBecomeDefaults() {
        val settings = vapidSettingsFromEnv(
            mapOf("VAPID_PUBLIC_KEY" to " pub ", "VAPID_PRIVATE_KEY" to "priv", "VAPID_SUBJECT" to " "),
        )
        assertTrue(settings.enabled)
        assertEquals("pub", settings.publicKey)
        assertEquals("mailto:times-up@localhost", settings.subject)
    }
}
