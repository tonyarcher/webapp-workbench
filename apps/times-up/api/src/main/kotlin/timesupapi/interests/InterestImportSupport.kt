package timesupapi.interests

private const val REPEAT_WEIGHT = 0.1
private const val MAX_INITIAL_WEIGHT = 5.0

internal fun initialImportWeight(position: Int, repeat: Int): Double {
    val positionWeight = 1.0 / (position + 1).toDouble()
    return (positionWeight + repeat * REPEAT_WEIGHT).coerceAtMost(MAX_INITIAL_WEIGHT)
}
