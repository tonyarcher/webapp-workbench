package eightballapi.web

import eightballapi.wire.JevRankService
import eightballapi.wire.RankCandidate
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

data class RankCandidateBody(val id: String, val text: String)

data class WireRankBody(val hookText: String, val candidates: List<RankCandidateBody>)

data class WireRankResponse(val scores: Map<String, Double>, val model: String)

private const val MAX_CANDIDATES = 24
private const val MAX_TEXT_LENGTH = 500

/**
 * Jev-backed Wire ranking (S7/P2): the companion asks Jev which candidate
 * dispatches continue the hook's story; the client dealer treats the
 * probabilities as an engagement boost and stays deterministic when this
 * endpoint is unavailable or unconfigured.
 */
@RestController
@RequestMapping("/api/v1", headers = ["X-Api-Version=1"])
class WireRankController(private val ranker: JevRankService) {
    @PostMapping("/wire/rank")
    fun rank(@RequestBody body: WireRankBody): WireRankResponse {
        validate(body)
        if (!ranker.enabled) {
            throw ApiException(HttpStatus.SERVICE_UNAVAILABLE, "wire ranking unavailable")
        }
        val result = ranker.rankContinuations(body.hookText, body.candidates.map { RankCandidate(it.id, it.text) })
        return WireRankResponse(result.scores, result.model)
    }

    private fun validate(body: WireRankBody) {
        if (body.hookText.isBlank() || body.hookText.length > MAX_TEXT_LENGTH) {
            throw ApiException(HttpStatus.BAD_REQUEST, "hookText must be 1-$MAX_TEXT_LENGTH characters")
        }
        if (body.candidates.isEmpty() || body.candidates.size > MAX_CANDIDATES) {
            throw ApiException(HttpStatus.BAD_REQUEST, "candidates must contain 1-$MAX_CANDIDATES items")
        }
        for (candidate in body.candidates) validateCandidate(candidate)
    }

    private fun validateCandidate(candidate: RankCandidateBody) {
        if (candidate.id.isBlank() || candidate.text.isBlank() || candidate.text.length > MAX_TEXT_LENGTH) {
            throw ApiException(HttpStatus.BAD_REQUEST, "candidate id/text invalid")
        }
    }
}
