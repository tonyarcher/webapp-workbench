package timesupapi.push
import com.fasterxml.jackson.databind.ObjectMapper

/** Collapsed notification payloads. Counts and the /alerts route only. */
object PushPayloads {
    private const val ALERTS_ROUTE = "/alerts"

    fun alerts(count: Int, mapper: ObjectMapper): String {
        val body = if (count == 1) "1 new story matches your alerts." else "$count new stories match your alerts."
        return build("Times Up alerts", body, "times-up-alerts", mapper)
    }

    fun clusters(count: Int, mapper: ObjectMapper): String {
        val body = if (count == 1) "1 breaking story is developing." else "$count breaking-story updates."
        return build("Times Up breaking", body, "times-up-cluster-alerts", mapper)
    }

    fun test(mapper: ObjectMapper): String = build("Times Up", "Test push received.", "times-up-test", mapper)

    fun briefing(sections: Int, newSections: Int, mapper: ObjectMapper): String {
        val body = "$sections sections · $newSections new. Tap to read your briefing."
        return build("Times Up briefing", body, "times-up-briefing", mapper, "/brief")
    }

    private fun build(
        title: String,
        body: String,
        tag: String,
        mapper: ObjectMapper,
        route: String = ALERTS_ROUTE,
    ): String = mapper.writeValueAsString(
        mapOf("title" to title, "body" to body, "tag" to tag, "data" to mapOf("route" to route)),
    )
}

/** New members/hits since the baseline. A shrink never offsets growth. */
internal fun growth(current: Map<String, Int>, previous: Map<String, Int>): Int =
    current.entries.sumOf { (id, count) -> maxOf(0, count - (previous[id] ?: 0)) }
