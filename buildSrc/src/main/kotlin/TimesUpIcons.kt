package workbench

import java.awt.BasicStroke
import java.awt.Color
import java.awt.Graphics2D
import java.awt.RenderingHints
import java.awt.geom.Arc2D
import java.awt.geom.Ellipse2D
import java.awt.geom.RoundRectangle2D
import java.awt.image.BufferedImage
import java.io.File
import javax.imageio.ImageIO

/*
 * Regenerates the Times Up PWA icons public/icon-192.png and public/icon-512.png.
 * Ported from the deleted scripts/make-icons.ps1: the glyph geometry and colors
 * mirror public/favicon.svg (RSS arcs + dot on an accent-blue rounded square).
 * Edit the hardcoded values here if the favicon design changes.
 */

internal val DEFAULT_ICON_SIZES: List<Int> = listOf(192, 512)
private const val VIEWBOX = 24.0
private const val MARGIN_FRACTION = 0.04
private const val CORNER_FRACTION = 0.22
private const val STROKE_WIDTH = 2.0
private const val DOT_CENTER_X = 6.0
private const val DOT_CENTER_Y = 18.0
private const val DOT_RADIUS = 2.0
private const val OUTER_X = -12.0
private const val OUTER_Y = 4.0
private const val OUTER_SIZE = 32.0
private const val INNER_X = -5.0
private const val INNER_Y = 2.0
private const val INNER_SIZE = 18.0
private const val ARC_START_DEGREES = 0.0
private const val ARC_SWEEP_DEGREES = 90.0
private const val ACCENT_RED = 37
private const val ACCENT_GREEN = 99
private const val ACCENT_BLUE = 235
private const val CENTER_DIVISOR = 2.0
private const val MIN_PEN_WIDTH = 1.0
private const val PNG_FORMAT = "png"

internal fun parseIconSizes(raw: String?): List<Int> {
    if (raw.isNullOrBlank()) return DEFAULT_ICON_SIZES
    val parsed = raw.split(',').map { part ->
        val size = part.trim().toIntOrNull()
        require(size != null && size > 0) { "invalid icon size: '$part'" }
        size
    }
    return parsed
}

internal fun renderTimesUpIcon(size: Int): BufferedImage {
    require(size > 0) { "icon size must be positive: $size" }
    val image = BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB)
    val graphics = image.createGraphics()
    try {
        graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON)
        val width = size.toDouble()
        val unit = width / VIEWBOX
        drawBackground(graphics, width)
        drawGlyph(graphics, unit)
    } finally {
        graphics.dispose()
    }
    return image
}

private fun drawBackground(graphics: Graphics2D, width: Double) {
    val margin = width * MARGIN_FRACTION
    val arcDiameter = width * CORNER_FRACTION * CENTER_DIVISOR
    val shape = RoundRectangle2D.Double(
        margin,
        margin,
        width - CENTER_DIVISOR * margin,
        width - CENTER_DIVISOR * margin,
        arcDiameter,
        arcDiameter,
    )
    graphics.color = Color(ACCENT_RED, ACCENT_GREEN, ACCENT_BLUE)
    graphics.fill(shape)
}

private fun drawGlyph(graphics: Graphics2D, unit: Double) {
    val penWidth = maxOf(MIN_PEN_WIDTH, STROKE_WIDTH * unit)
    graphics.color = Color.WHITE
    graphics.stroke = BasicStroke(penWidth.toFloat(), BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND)

    val dotRadius = DOT_RADIUS * unit
    graphics.fill(
        Ellipse2D.Double(
            DOT_CENTER_X * unit - dotRadius,
            DOT_CENTER_Y * unit - dotRadius,
            CENTER_DIVISOR * dotRadius,
            CENTER_DIVISOR * dotRadius,
        ),
    )
    graphics.draw(arc(OUTER_X, OUTER_Y, OUTER_SIZE, unit))
    graphics.draw(arc(INNER_X, INNER_Y, INNER_SIZE, unit))
}

private fun arc(x: Double, y: Double, size: Double, unit: Double): Arc2D.Double = Arc2D.Double(
    x * unit,
    y * unit,
    size * unit,
    size * unit,
    ARC_START_DEGREES,
    ARC_SWEEP_DEGREES,
    Arc2D.OPEN,
)

internal fun makeTimesUpIcons(root: File, sizes: List<Int> = DEFAULT_ICON_SIZES): List<File> {
    val outDir = File(root, "apps/times-up/app/public")
    outDir.mkdirs()
    val written = mutableListOf<File>()
    for (size in sizes) {
        val out = File(outDir, "icon-$size.png")
        ImageIO.write(renderTimesUpIcon(size), PNG_FORMAT, out)
        println("wrote $out")
        written.add(out)
    }
    return written
}
