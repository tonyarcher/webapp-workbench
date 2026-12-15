package timesupapi.push

import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import timesupapi.editions.EditionService
import timesupapi.editions.WeekendEditionService
import timesupapi.platform.ApiException
import timesupapi.platform.log.log
import timesupapi.settings.UserSettingRepo
import timesupapi.usage.FeatureUsageRepo
import java.time.Instant
import java.util.UUID

data class BriefingDispatchSummary(val sent: Int)

private const val EDITION_WINDOW_HOURS: Long = 24
private const val EDITION_SECTION_COUNT: Int = 12

/**
 * K4 scheduled briefings. At each opt-in slot (morning/evening, reader zone)
 * the server builds the edition (weekend mornings build the K5 weekend
 * edition instead) and pushes a count-only notification deep-linking to
 * /brief. Quiet hours, the master notifications switch, and per-slot dedupe
 * all gate delivery; a missed slot (quota, quiet) retries on the next tick
 * inside the slot window and is forgotten after it.
 */
@Service
class BriefingDispatcher(
    private val subscriptions: PushSubscriptionRepo,
    private val deliveries: BriefingDeliveryRepo,
    private val settings: UserSettingRepo,
    private val mapper: ObjectMapper,
    private val editions: EditionService,
    private val weekend: WeekendEditionService,
    private val sender: PushSender,
    private val usage: FeatureUsageRepo? = null,
) {
    fun dispatch(userId: UUID, now: Instant): BriefingDispatchSummary {
        val subs = subscriptions.findByUserId(userId)
        if (subs.isEmpty()) return BriefingDispatchSummary(0)
        val due = dueOrNull(userId, now) ?: return BriefingDispatchSummary(0)
        val edition = buildEdition(userId, now, due) ?: return BriefingDispatchSummary(0)
        // Claim the slot before sending: concurrent ticks race on the unique
        // constraint, and only the claim holder may deliver this slot.
        val delivery = BriefingDeliveryEntity(
            userId = userId,
            slotDate = due.date,
            slotKind = due.kind,
            editionId = edition.id,
        )
        if (!claimSlot(delivery)) return BriefingDispatchSummary(0)
        val (sections, newSections) = editionCounts(edition.body)
        if (!deliver(subs, PushPayloads.briefing(sections, newSections, mapper))) {
            deliveries.delete(delivery)
            return BriefingDispatchSummary(0)
        }
        return BriefingDispatchSummary(1)
    }

    private fun dueOrNull(userId: UUID, now: Instant): DueBriefing? {
        val schedule = BriefingSchedules.parse(
            settings.findByUserIdAndSettingKey(userId, "briefing-schedule")?.value,
            mapper,
        )
        val due = BriefingSchedules.dueBriefing(now, schedule) ?: return null
        if (!notificationsEnabled(settings, mapper, userId)) return null
        if (QuietHoursPolicy.isQuiet(now, quietWindow(userId))) return null
        if (deliveries.existsByUserIdAndSlotDateAndSlotKind(userId, due.date, due.kind)) return null
        return due
    }

    private fun claimSlot(delivery: BriefingDeliveryEntity): Boolean = try {
        deliveries.saveAndFlush(delivery)
        true
    } catch (e: DataIntegrityViolationException) {
        log(
            "times-up-api",
            "warn",
            "briefing slot already claimed",
            mapOf("err" to e.javaClass.simpleName),
        )
        false
    }

    private fun buildEdition(userId: UUID, now: Instant, due: DueBriefing) = try {
        if (due.weekend) {
            weekend.buildWeekendEdition(
                userId,
                now,
            )
        } else {
            editions.buildEdition(userId, EDITION_WINDOW_HOURS, EDITION_SECTION_COUNT)
        }
    } catch (e: ApiException) {
        if (e.status == HttpStatus.TOO_MANY_REQUESTS) null else throw e
    }

    private fun editionCounts(body: String?): Pair<Int, Int> {
        if (body.isNullOrBlank()) return 0 to 0
        val sections = runCatching { mapper.readTree(body).path("sections") }.getOrNull()
        if (sections == null || !sections.isArray) return 0 to 0
        val fresh = sections.count { it.path("delta").asText("") == "new" }
        return sections.size() to fresh
    }

    private fun deliver(subs: List<PushSubscriptionEntity>, payloadJson: String): Boolean {
        var sent = 0
        var gone = 0
        var failed = 0
        for (sub in subs) {
            when (sender.send(sub, payloadJson)) {
                PushSendResult.SENT -> sent++

                PushSendResult.GONE -> {
                    gone++
                    subscriptions.delete(sub)
                }

                PushSendResult.FAILED -> failed++
            }
        }
        recordPushOutcomes(usage, sent, gone, failed)
        return sent > 0
    }

    private fun quietWindow(userId: UUID): QuietWindow =
        QuietHoursPolicy.parse(settings.findByUserIdAndSettingKey(userId, "quiet-hours")?.value, mapper)
}
