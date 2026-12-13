package siloapi.interests

import org.springframework.http.HttpStatus
import siloapi.web.ApiException
import java.util.UUID

private const val MAX_KIND_CHARS = 32
private const val MAX_KEY_CHARS = 255
private const val MAX_LABEL_CHARS = 255
private const val MAX_ORIGIN_CHARS = 64
private const val MAX_SOURCE_KIND_CHARS = 64
private const val MAX_SOURCE_ID_CHARS = 512
private const val MAX_REASON_CHARS = 512

internal fun validateContext(userId: UUID, input: InterestContextInput) {
    validateContextUser(input, userId)
    validateContextInterests(input.interests)
    validateContextMutedKeys(input.mutedKeys)
    validateContextSourceRefs(input.sourceRefs)
}

private fun validateContextUser(input: InterestContextInput, userId: UUID) {
    if (input.userId.isNotBlank()) {
        val parsed = parseUserId(input.userId)
        if (parsed != userId) throw ApiException(HttpStatus.BAD_REQUEST, "userId must match path")
    }
}

private fun validateContextInterests(interests: List<InterestInput>) {
    val seen = mutableSetOf<Pair<String, String>>()
    interests.forEach { interest ->
        requireField(interest.kind.isNotBlank() && interest.kind.length <= MAX_KIND_CHARS, "interest kind required")
        requireField(interest.key.isNotBlank() && interest.key.length <= MAX_KEY_CHARS, "interest key required")
        requireField(interest.label.length <= MAX_LABEL_CHARS, "interest label too long")
        requireField(interest.origin.length <= MAX_ORIGIN_CHARS, "interest origin too long")
        requireField(interest.weight.isFinite(), "interest weight must be finite")
        requireField(seen.add(interest.kind to interest.key), "duplicate interest")
    }
}

private fun validateContextMutedKeys(mutedKeys: List<String>) {
    mutedKeys.forEach { key ->
        requireField(key.isNotBlank() && key.length <= MAX_KEY_CHARS, "muted key required")
    }
}

private fun validateContextSourceRefs(sourceRefs: List<SourceRefInput>) {
    val seenRefs = mutableSetOf<List<String?>>()
    sourceRefs.forEach { ref ->
        requireField(
            ref.sourceKind.isNotBlank() && ref.sourceKind.length <= MAX_SOURCE_KIND_CHARS,
            "source kind required",
        )
        requireField(ref.sourceId.isNotBlank() && ref.sourceId.length <= MAX_SOURCE_ID_CHARS, "source id required")
        requireField((ref.reason?.length ?: 0) <= MAX_REASON_CHARS, "source reason too long")
        requireField((ref.interestKey?.length ?: 0) <= MAX_KEY_CHARS, "source interest key too long")
        requireField(seenRefs.add(listOf(ref.sourceKind, ref.sourceId, ref.interestKey)), "duplicate source ref")
        if (ref.score != null) requireField(ref.score.isFinite(), "source score must be finite")
    }
}

private fun parseUserId(raw: String): UUID = try {
    UUID.fromString(raw)
} catch (_: IllegalArgumentException) {
    throw ApiException(HttpStatus.BAD_REQUEST, "invalid user id")
}

private fun requireField(ok: Boolean, message: String) {
    if (!ok) throw ApiException(HttpStatus.BAD_REQUEST, message)
}
