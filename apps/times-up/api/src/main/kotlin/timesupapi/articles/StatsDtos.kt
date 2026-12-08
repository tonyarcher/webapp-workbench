package timesupapi.articles

data class TopicCountJson(val topic: String, val count: Long)

data class MonthlyRecapJson(val month: String, val articlesRead: Long, val minutesRead: Long, val topTopic: String?)

data class StatsJson(
    val articlesRead: Long,
    val articlesTotal: Long,
    val minutesRead: Long,
    val topicMix: List<TopicCountJson>,
    val monthlyRecap: List<MonthlyRecapJson>,
)
