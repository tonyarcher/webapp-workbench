package timesupapi.editions

/*
 * K1 three-tier briefing, server side. Pure and deterministic: the same
 * cited sections always produce the same three tiers. Mirrors the client
 * `buildBriefTiers` fallback so a payload rendered with or without server
 * tiers shows identical sources. No model code lives here; Jev-selected
 * minute key excerpts and Jev excerpt scores arrive from the caller.
 *
 *  - minute: up to [MINUTE_EXCERPTS] key excerpts (Jev-selected when given,
 *    otherwise round-robin by depth across ranked sections).
 *  - five: every section with up to [FIVE_EXCERPTS] excerpts each, ordered
 *    by Jev key-line score when available.
 *  - deep: every section with every cited excerpt and member row.
 *
 * Every tier draws from the same section set, so a shallower tier's source
 * links are a subset of every deeper tier ([linkParity]).
 */
object EditionTiering {
    const val MINUTE_EXCERPTS: Int = 5
    const val FIVE_EXCERPTS: Int = 3
    const val MINUTE_TIER_ID: String = "minute"
    const val MINUTE_TIER_TITLE: String = "The minute"

    fun tiersFor(
        sections: List<EditionSectionJson>,
        minuteKeyExcerpts: List<EditionExcerptJson>? = null,
        excerptScores: Map<EditionExcerptJson, Double> = emptyMap(),
    ): EditionTiersJson {
        val ranked = rankedSections(withFallbackExcerpts(sections))
        val five = ranked.map { tierSection(it, FIVE_EXCERPTS, excerptScores, reorder = true) }
        val deep = ranked.map { tierSection(it, Int.MAX_VALUE, excerptScores, reorder = false) }
        // Minute links are drawn from the `five` tier so parity holds for any caller-supplied picks.
        val fiveIds = five.flatMapTo(mutableSetOf()) { section -> section.items.map { it.articleId } }
        val minuteItems = (minuteKeyExcerpts?.takeIf { it.isNotEmpty() } ?: roundRobinMinute(ranked))
            .filter { it.articleId in fiveIds }
            .map { it.copy(score = excerptScores[it]) }
        val minute = if (minuteItems.isEmpty()) {
            emptyList()
        } else {
            listOf(
                EditionTierSectionJson(
                    id = MINUTE_TIER_ID,
                    title = MINUTE_TIER_TITLE,
                    items = minuteItems.take(MINUTE_EXCERPTS),
                ),
            )
        }
        return EditionTiersJson(minute = minute, five = five, deep = deep)
    }

    /** Shallower tier links are a subset of every deeper tier. */
    fun linkParity(tiers: EditionTiersJson): Boolean {
        val minute = idsOf(tiers.minute)
        val five = idsOf(tiers.five)
        val deep = idsOf(tiers.deep)
        return minute.all { it in five && it in deep } && five.all { it in deep }
    }

    private fun idsOf(sections: List<EditionTierSectionJson>): Set<String> =
        sections.flatMapTo(mutableSetOf()) { section -> section.items.map { it.articleId } }

    /** Top-ranked excerpt first, then one more per section per round. */
    private fun roundRobinMinute(ranked: List<EditionSectionJson>): List<EditionExcerptJson> {
        val out = mutableListOf<EditionExcerptJson>()
        for (depth in 0 until FIVE_EXCERPTS) {
            for (section in ranked) {
                val item = section.excerpts.getOrNull(depth) ?: continue
                out.add(item)
                if (out.size == MINUTE_EXCERPTS) return out
            }
        }
        return out
    }

    /** Sections with no cited excerpt still link their own row via the cited row title. */
    private fun withFallbackExcerpts(sections: List<EditionSectionJson>): List<EditionSectionJson> =
        sections.map { section ->
            if (section.excerpts.isNotEmpty()) return@map section
            val text = section.title
            if (text.isEmpty()) return@map section
            section.copy(
                excerpts = listOf(
                    EditionExcerptJson(
                        articleId = section.articleIds.firstOrNull() ?: section.id,
                        title = section.topic ?: section.title,
                        text = text,
                    ),
                ),
            )
        }

    private fun sectionScore(section: EditionSectionJson): Double {
        val scores = section.scores ?: return 0.0
        return scores.worthy + scores.interest + (scores.newness ?: 0.0) + (scores.popularity ?: 0.0)
    }

    /** Score descending, id ascending. */
    private fun rankedSections(sections: List<EditionSectionJson>): List<EditionSectionJson> =
        sections.sortedWith(compareByDescending<EditionSectionJson> { sectionScore(it) }.thenBy { it.id })

    private fun tierSection(
        section: EditionSectionJson,
        take: Int,
        scores: Map<EditionExcerptJson, Double>,
        reorder: Boolean,
    ): EditionTierSectionJson {
        val selected = section.excerpts.take(take)
        val items = if (reorder && scores.isNotEmpty()) {
            selected.mapIndexed { index, item -> Triple(item, scores[item], index) }
                .sortedWith(
                    compareByDescending<Triple<EditionExcerptJson, Double?, Int>> {
                        it.second
                            ?: Double.NEGATIVE_INFINITY
                    }
                        .thenBy { it.third },
                )
                .map { it.first.copy(score = it.second) }
        } else {
            selected.map { it.copy(score = scores[it]) }
        }
        return EditionTierSectionJson(
            id = section.id,
            title = section.title,
            topic = section.topic,
            delta = section.delta,
            items = items,
        )
    }
}
