package timesupapi.articles

fun applyHasOperator(value: String, state: OperatorState) {
    when {
        value.equals("video", ignoreCase = true) -> state.hasVideo = true
        value.equals("image", ignoreCase = true) -> state.hasImage = true
    }
}

fun normalizeLengthBucket(value: String): String? =
    value.lowercase().takeIf { it == "short" || it == "medium" || it == "long" }
