package timesupapi.push

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.eq
import org.mockito.kotlin.mock
import org.mockito.kotlin.never
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import timesupapi.editions.EditionEntity
import timesupapi.editions.EditionService
import timesupapi.editions.WeekendEditionService
import timesupapi.settings.UserSettingEntity
import timesupapi.settings.UserSettingRepo
import java.time.Instant
import java.util.UUID

class BriefingDispatcherTest {
    private val subscriptions: PushSubscriptionRepo = mock()
    private val deliveries: BriefingDeliveryRepo = mock()
    private val settings: UserSettingRepo = mock()
    private val editions: EditionService = mock()
    private val weekend: WeekendEditionService = mock()
    private val sender: PushSender = mock()
    private val mapper = ObjectMapper()
    private val dispatcher = BriefingDispatcher(subscriptions, deliveries, settings, mapper, editions, weekend, sender)

    private val uid: UUID = UUID.randomUUID()
    private val sub = PushSubscriptionEntity(userId = uid, endpoint = "https://push.example/x")

    private fun scheduleSetting(enabled: Boolean = true, morning: Int = 420, evening: Int = 1140): UserSettingEntity =
        UserSettingEntity(
            userId = uid,
            settingKey = "briefing-schedule",
            value = mapper.writeValueAsString(
                mapOf(
                    "enabled" to enabled,
                    "morningMinute" to morning,
                    "eveningMinute" to evening,
                    "zone" to "America/Chicago",
                ),
            ),
        )

    private fun editionBody(sections: Int, newOnes: Int): String {
        val sectionJson = (1..sections).joinToString(",") { i ->
            """{"id":"s$i","title":"T$i","articleIds":[],"delta":"${if (i <= newOnes) "new" else "steady"}"}"""
        }
        return """{"sections":[$sectionJson]}"""
    }

    @Test
    fun weekdayMorningBuildsEditionAndPushesCountsOnly() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(false)
        val edition = EditionEntity(body = editionBody(4, 1))
        whenever(editions.buildEdition(uid, 24, 12)).thenReturn(edition)
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.SENT)

        // 2026-12-07 is a Monday; 13:05Z is 07:05 in Chicago (inside the 2h slot window).
        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))

        assertEquals(1, summary.sent)
        val payload = argumentCaptor<String>()
        verify(sender).send(any(), payload.capture())
        assertTrue(payload.firstValue.contains("/brief"), "payload routes to the brief")
        assertTrue(payload.firstValue.contains("4 sections"), "payload carries the section count")
        assertTrue(!payload.firstValue.contains("T1"), "payload carries no titles")
        verify(deliveries).saveAndFlush(any<BriefingDeliveryEntity>())
    }

    @Test
    fun weekendMorningBuildsWeekendEdition() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(false)
        whenever(weekend.buildWeekendEdition(eq(uid), any())).thenReturn(EditionEntity(body = editionBody(4, 0)))
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.SENT)

        // 2026-12-05 is a Saturday; 07:10 Chicago time.
        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-05T13:10:00Z"))

        assertEquals(1, summary.sent)
        verify(weekend).buildWeekendEdition(eq(uid), any())
        verify(editions, never()).buildEdition(any(), any(), any())
    }

    @Test
    fun disabledOrAlreadySentSkipsWithoutBuilding() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(
            settings.findByUserIdAndSettingKey(uid, "briefing-schedule"),
        ).thenReturn(scheduleSetting(enabled = false))
        val disabled = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))
        assertEquals(0, disabled.sent)

        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(true)
        val sent = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))
        assertEquals(0, sent.sent)
        verify(editions, never()).buildEdition(any(), any(), any())
        verify(weekend, never()).buildWeekendEdition(any(), any())
    }

    @Test
    fun quietHoursAndMasterSwitchSkipDelivery() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(
            UserSettingEntity(
                userId = uid,
                settingKey = "quiet-hours",
                value = """{"enabled":true,"startMinute":360,"endMinute":480,"timeZone":"America/Chicago"}""",
            ),
        )
        val quiet = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))
        assertEquals(0, quiet.sent)

        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(
            UserSettingEntity(userId = uid, settingKey = "notifications-enabled", value = "false"),
        )
        val muted = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))
        assertEquals(0, muted.sent)
        verify(editions, never()).buildEdition(any(), any(), any())
    }

    @Test
    fun noSubscriptionsSkipsWithoutBuilding() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(emptyList())
        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))
        assertEquals(0, summary.sent)
        verify(editions, never()).buildEdition(any(), any(), any())
    }

    @Test
    fun dueBriefingWindowsAndParsing() {
        val blank = BriefingSchedules.parse(null, mapper)
        assertEquals(false, blank.enabled)
        val schedule = BriefingSchedules.parse(
            """{"enabled":true,"morningMinute":420,"eveningMinute":1140,"zone":"America/Chicago"}""",
            mapper,
        )
        assertEquals(null, BriefingSchedules.dueBriefing(Instant.parse("2026-12-07T16:00:00Z"), schedule))
        val saturdayEvening = BriefingSchedules.dueBriefing(Instant.parse("2026-12-06T01:05:00Z"), schedule)
        assertEquals("evening", saturdayEvening?.kind)
        assertEquals(false, saturdayEvening?.weekend)
        val badZone = BriefingSchedules.parse(
            """{"enabled":true,"zone":"Not/AZone"}""",
            mapper,
        )
        assertEquals(java.time.ZoneOffset.UTC, badZone.zone)
    }

    @Test
    fun quotaExhaustedSkipsWithoutMarkingSent() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(false)
        whenever(editions.buildEdition(uid, 24, 12)).thenThrow(
            timesupapi.platform.ApiException(org.springframework.http.HttpStatus.TOO_MANY_REQUESTS, "quota"),
        )

        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))

        assertEquals(0, summary.sent)
        verify(sender, never()).send(any(), any())
        verify(deliveries, never()).save(any())
    }

    @Test
    fun goneSubscriptionIsDeletedAndNotMarkedSent() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(false)
        whenever(editions.buildEdition(uid, 24, 12)).thenReturn(EditionEntity(body = editionBody(2, 0)))
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.GONE)

        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))

        assertEquals(0, summary.sent)
        verify(subscriptions).delete(sub)
        verify(deliveries, never()).save(any())
    }

    @Test
    fun noScheduleSettingSkips() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(null)
        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))
        assertEquals(0, summary.sent)
        verify(editions, never()).buildEdition(any(), any(), any())
    }

    @Test
    fun nonQuotaBuildFailurePropagates() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(false)
        whenever(editions.buildEdition(uid, 24, 12)).thenThrow(
            timesupapi.platform.ApiException(org.springframework.http.HttpStatus.INTERNAL_SERVER_ERROR, "boom"),
        )
        assertThrows(timesupapi.platform.ApiException::class.java) {
            dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))
        }
    }

    @Test
    fun failedSendIsNotMarkedSent() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(false)
        whenever(editions.buildEdition(uid, 24, 12)).thenReturn(EditionEntity(body = null))
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.FAILED)

        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))

        assertEquals(0, summary.sent)
        verify(deliveries).delete(any<BriefingDeliveryEntity>())
    }

    @Test
    fun malformedEditionBodyStillDeliversZeroCounts() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(false)
        whenever(editions.buildEdition(uid, 24, 12)).thenReturn(EditionEntity(body = "not-json"))
        whenever(sender.send(any(), any())).thenReturn(PushSendResult.SENT)

        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))

        assertEquals(1, summary.sent)
    }

    @Test
    fun parseFallbacksAndSundaySlot() {
        assertEquals(false, BriefingSchedules.parse("", mapper).enabled)
        assertEquals(false, BriefingSchedules.parse("{", mapper).enabled)
        val outOfRange = BriefingSchedules.parse(
            """{"enabled":true,"morningMinute":99999,"zone":""}""",
            mapper,
        )
        assertEquals(420, outOfRange.morningMinute)
        assertEquals(java.time.ZoneOffset.UTC, outOfRange.zone)
        val schedule = BriefingSchedules.parse(
            """{"enabled":true,"morningMinute":420,"eveningMinute":1140,"zone":"America/Chicago"}""",
            mapper,
        )
        val sunday = BriefingSchedules.dueBriefing(Instant.parse("2026-12-06T13:05:00Z"), schedule)
        assertEquals(true, sunday?.weekend)
        assertEquals(
            null,
            BriefingSchedules.dueBriefing(Instant.parse("2026-12-07T13:05:00Z"), BriefingSchedules.parse(null, mapper)),
        )
    }

    @Test
    fun claimConflictSkipsSend() {
        whenever(subscriptions.findByUserId(uid)).thenReturn(listOf(sub))
        whenever(settings.findByUserIdAndSettingKey(uid, "briefing-schedule")).thenReturn(scheduleSetting())
        whenever(settings.findByUserIdAndSettingKey(uid, "quiet-hours")).thenReturn(null)
        whenever(settings.findByUserIdAndSettingKey(uid, "notifications-enabled")).thenReturn(null)
        whenever(deliveries.existsByUserIdAndSlotDateAndSlotKind(any(), any(), any())).thenReturn(false)
        whenever(editions.buildEdition(uid, 24, 12)).thenReturn(EditionEntity(body = editionBody(2, 0)))
        whenever(deliveries.saveAndFlush(any<BriefingDeliveryEntity>())).thenThrow(
            org.springframework.dao.DataIntegrityViolationException("duplicate slot"),
        )

        val summary = dispatcher.dispatch(uid, Instant.parse("2026-12-07T13:05:00Z"))

        assertEquals(0, summary.sent)
        verify(sender, never()).send(any(), any())
    }
}
