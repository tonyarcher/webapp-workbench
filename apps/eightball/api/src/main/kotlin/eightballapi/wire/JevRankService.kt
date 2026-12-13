package eightballapi.wire

import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Component
import org.springframework.stereotype.Service
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.JsonNodeType
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration

/** HTTP seam for the TypeSafe API, injected so tests never touch the network. */
fun interface JevTransport {
    fun post(url: String, apiKey: String, jsonBody: String): String
}

@Component
class HttpJevTransport : JevTransport {
    private val client = HttpClient.newHttpClient()

    override fun post(url: String, apiKey: String, jsonBody: String): String {
        val request = HttpRequest.newBuilder(URI.create(url))
            .timeout(Duration.ofSeconds(HTTP_TIMEOUT_SEC))
            .header("Authorization", "Bearer $apiKey")
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
            .build()
        val response = client.send(request, HttpResponse.BodyHandlers.ofString())
        if (response.statusCode() !in 200..299) {
            throw IllegalStateException("TypeSafe answered ${response.statusCode()}")
        }
        return response.body()
    }

    private companion object {
        const val HTTP_TIMEOUT_SEC = 20L
    }
}

data class RankCandidate(val id: String, val text: String)

data class RankResult(val scores: Map<String, Double>, val model: String)

/**
 * Jev-backed Wire ranking (S7/P2 shape): one Noul per candidate asking
 * whether it continues, counters, or reacts to the hook dispatch. Jev
 * supplies probabilities; the client dealer still owns the decision and
 * falls back to deterministic scoring when this is unavailable. The API
 * key never leaves the server.
 */
@Service
class JevRankService(
    private val transport: JevTransport,
    @Value("\${typesafe.api-key:}") private val apiKey: String,
    @Value("\${typesafe.model:jev-1.14.0}") private val model: String,
    @Value("\${typesafe.base-url:https://api.typesafe.ai}") private val baseUrl: String,
) {
    private val mapper = JsonMapper.builder().findAndAddModules().build()

    val enabled: Boolean
        get() = apiKey.isNotBlank()

    fun rankContinuations(hookText: String, candidates: List<RankCandidate>): RankResult {
        if (!enabled) throw IllegalStateException("TypeSafe API key is not configured")
        val payload = buildRequest(hookText, candidates)
        val responseBody = transport.post("$baseUrl/v1/systemone", apiKey, payload)
        return parseResponse(responseBody, candidates)
    }

    private fun buildRequest(hookText: String, candidates: List<RankCandidate>): String {
        val root = mapper.createObjectNode()
        root.put("model", model)
        root.set("state", stateNode(hookText, candidates))
        root.set("questions", questionsNode(candidates))
        return mapper.writeValueAsString(root)
    }

    private fun questionsNode(candidates: List<RankCandidate>): tools.jackson.databind.node.ObjectNode {
        val questions = mapper.createObjectNode()
        candidates.forEachIndexed { index, _ ->
            questions.set("c$index", questionNode(index))
        }
        return questions
    }

    private fun questionNode(index: Int): tools.jackson.databind.node.ObjectNode {
        val question = mapper.createObjectNode()
        question.put("type", "noul")
        question.put(
            "instructions",
            "Is `candidates[$index]` a direct continuation, counterpoint, or reaction to `hook`, about the same story?",
        )
        val criteria = mapper.createObjectNode()
        criteria.put(
            "true",
            "Same story: continues, counters, or reacts to the hook with related people, places, or consequences",
        )
        criteria.put("false", "Different story: unrelated topic, people, or place despite any shared generic theme")
        question.set("criteria", criteria)
        return question
    }

    private fun stateNode(hookText: String, candidates: List<RankCandidate>): tools.jackson.databind.node.ObjectNode {
        val state = mapper.createObjectNode()
        val hook = mapper.createObjectNode()
        hook.put("text", hookText)
        state.set("hook", hook)
        val candidateArray = mapper.createArrayNode()
        for (candidate in candidates) {
            val node = mapper.createObjectNode()
            node.put("id", candidate.id)
            node.put("text", candidate.text)
            candidateArray.add(node)
        }
        state.set("candidates", candidateArray)
        return state
    }

    private fun parseResponse(body: String, candidates: List<RankCandidate>): RankResult {
        val root: JsonNode = mapper.readTree(body)
        val answers = root.path("answers")
        val scores = mutableMapOf<String, Double>()
        candidates.forEachIndexed { index, candidate ->
            val noul = answers.path("c$index").path("noul")
            if (noul.isNumber) scores[candidate.id] = noul.doubleValue()
        }
        val modelNode = root.path("model")
        val responseModel = if (modelNode.nodeType == JsonNodeType.STRING) modelNode.stringValue() else model
        return RankResult(scores, responseModel)
    }
}
