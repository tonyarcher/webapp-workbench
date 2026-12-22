package timesupapi.interests

import org.springframework.stereotype.Service
import timesupapi.ai.AiService
import timesupapi.ai.SummaryLength
import timesupapi.ai.untrustedBlock
import java.security.MessageDigest
import java.time.Clock
import java.util.UUID

private const val FRACTION_TOP = 10.0
private const val SCORE_MIN = 0.0
private const val SCORE_MAX = 1.0
private const val SCORE_DEFAULT = 0.5

data class ImportanceInput(val articleId: String, val title: String, val excerpt: String, val interests: List<String>)
data class ImportanceResult(val articleId: String, val score: Double, val matchedInterest: String?)

@Service
class ImportanceService(private val ai: AiService, private val flags: InterestFlagsService) {
    internal var clock: Clock = Clock.systemUTC()

    // Global fingerprint cache (article + interest set, not per-user): a hit
    // shares one model call across users and skips per-user AI accounting.
    // Unbounded by design at this scale; the lane calls it at most `limit`
    // rows per user-day and fingerprints repeat across days.
    private val cache = mutableMapOf<String, ImportanceResult>()

    // R18 model-call budget: actual summarize invocations per UTC day.
    // Cache hits are free; over-budget inputs take the deterministic
    // fallback. Guarded by score()'s synchronization.
    private var callDay: String? = null
    private var callsToday = 0

    /** Fingerprint cache is instance state; lane builds may overlap per user. */
    @Synchronized
    fun score(userId: UUID, inputs: List<ImportanceInput>): List<ImportanceResult> {
        val out = mutableListOf<ImportanceResult>()
        for (inp in inputs) {
            val key = fingerprint(inp)
            val cached = cache[key]
            if (cached != null) {
                out.add(cached)
                continue
            }
            val result = scoreOne(userId, inp)
            cache[key] = result
            out.add(result)
        }
        return out
    }

    private fun scoreOne(userId: UUID, inp: ImportanceInput): ImportanceResult {
        if (!tryConsumeCall()) return fallback(inp)
        val joined = inp.interests.joinToString(", ")
        val prompt = buildPrompt(joined, inp)
        return try {
            // The scoring instruction is ours; only the article material is
            // untrusted, and buildPrompt frames it.
            val raw = ai.summarize(userId, null, prompt, SummaryLength.BRIEF, frameAsUntrusted = false)
            val score = parseScore(raw)
            val matched = inp.interests.firstOrNull {
                inp.title.lowercase().contains(it.lowercase()) ||
                    inp.excerpt.lowercase().contains(it.lowercase())
            }
            ImportanceResult(inp.articleId, score, matched)
        } catch (_: Exception) {
            fallback(inp)
        }
    }

    /** Deterministic interest-hit scoring used on model failure or budget exhaustion. */
    private fun fallback(inp: ImportanceInput): ImportanceResult {
        val hay = (inp.title + " " + inp.excerpt).lowercase()
        val hits = inp.interests.count { hay.contains(it.lowercase()) }
        val score = if (inp.interests.isEmpty()) 0.0 else hits.toDouble() / inp.interests.size
        val matched = inp.interests.firstOrNull { hay.contains(it.lowercase()) }
        return ImportanceResult(inp.articleId, score, matched)
    }

    /** Consume one model call from today's budget; 0 budget means unlimited. */
    private fun tryConsumeCall(): Boolean {
        val today = clock.instant().toString().take(10)
        if (today != callDay) {
            callDay = today
            callsToday = 0
        }
        val budget = flags.flags().maxImportanceCallsPerDay
        if (budget > 0 && callsToday >= budget) return false
        callsToday++
        return true
    }

    private fun buildPrompt(joined: String, inp: ImportanceInput): String {
        val head = "Rate 0.0-1.0 how much this article matters to these interests: $joined."
        val body = untrustedBlock("Title: ${inp.title}\nExcerpt: ${inp.excerpt.take(400)}")
        return "$head\n$body"
    }

    private fun parseScore(raw: String): Double {
        // Replies may restate the scale ("0.0-1.0: 0.8") or answer as a
        // fraction ("8/10"). Prefer an explicit x/10, else the last
        // number already inside 0.0-1.0, else the neutral default.
        val fraction = Regex("""(\d+(?:\.\d+)?)\s*/\s*(10(?:\.0)?\b)""").find(raw)
        if (fraction != null) {
            val top = fraction.groupValues[2].toDoubleOrNull() ?: FRACTION_TOP
            val part = fraction.groupValues[1].toDoubleOrNull() ?: return SCORE_DEFAULT
            return (part / top).coerceIn(SCORE_MIN, SCORE_MAX)
        }
        val numbers = Regex("""(\d+(?:\.\d+)?)""").findAll(raw)
            .mapNotNull { it.groupValues[1].toDoubleOrNull() }
            .toList()
        val inRange = numbers.lastOrNull { it in SCORE_MIN..SCORE_MAX }
        if (inRange != null) return inRange
        // A lone out-of-range answer ("1.7") keeps the old clamp behavior.
        return numbers.firstOrNull()?.coerceIn(SCORE_MIN, SCORE_MAX) ?: SCORE_DEFAULT
    }

    private fun fingerprint(inp: ImportanceInput): String {
        val md = MessageDigest.getInstance("SHA-256")
        val s = inp.articleId + "|" + inp.interests.sorted().joinToString(",")
        return md.digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
}
