package siloapi.topics

import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import siloapi.interests.CurrentUser
import java.util.UUID

private const val DEFAULT_STARTER_LIMIT = 24
private const val MAX_STARTER_LIMIT = 60

@RestController
class TopicController(
    private val starter: TopicStarterService,
    private val signals: TopicSignalService,
    private val currentUserId: () -> UUID = { CurrentUser.requireId() },
) {
    @GetMapping("/topics/starter", headers = ["X-Api-Version=1"])
    fun publicStarter(@RequestParam(required = false) limit: Int?): List<StarterTopicJson> =
        starter.starter(null, clampLimit(limit))

    @GetMapping("/users/me/topic-starter", headers = ["X-Api-Version=1"])
    fun myStarter(@RequestParam(required = false) limit: Int?): List<StarterTopicJson> =
        starter.starter(currentUserId(), clampLimit(limit))

    @GetMapping("/users/me/topic-signals", headers = ["X-Api-Version=1"])
    fun mySignals(): List<TopicSignalJson> = signals.list(currentUserId())

    @PutMapping("/users/me/topic-signals", headers = ["X-Api-Version=1"])
    fun save(@RequestBody input: TopicSignalInput): TopicSignalJson = signals.save(currentUserId(), input)

    @DeleteMapping("/users/me/topic-signals", headers = ["X-Api-Version=1"])
    fun clear(@RequestParam topicKey: String): ResponseEntity<Void> {
        signals.clear(currentUserId(), topicKey)
        return ResponseEntity.noContent().build()
    }
}

private fun clampLimit(limit: Int?): Int = (limit ?: DEFAULT_STARTER_LIMIT).coerceIn(1, MAX_STARTER_LIMIT)
