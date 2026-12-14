package explorer

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.ComposeViewport
import kotlinx.browser.document
import kotlinx.browser.window
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

// Schema-docs graph explorer: click a table to re-centre the relations graph
// on it, expand/contract layers, drag to pan, ctrl+wheel to zoom. Data arrives
// as JSON in the page (script#graph-data); the shell page is renderer output.

@Serializable
data class GraphColumn(val name: String, val type: String, val pk: Boolean, val fk: Boolean)

@Serializable
data class GraphTable(val columns: List<GraphColumn>)

@Serializable
data class GraphEdge(val child: String, val columns: List<String>, val parent: String, val parentColumns: List<String>)

@Serializable
data class GraphData(val tables: Map<String, GraphTable>, val edges: List<GraphEdge>, val first: String)

private const val BOX_W = 230f
private const val BOX_GAP = 90f
private const val HEAD_H = 26f
private const val LINE_H = 15f
private const val PAD = 10f
private const val ROW_GAP = 16f
private const val MAX_SCALE = 3f
private const val MIN_SCALE = 0.25f
private const val ZOOM_STEP = 1.25f
private const val WHEEL_IN = 1.1f
private const val WHEEL_OUT = 0.9f
private const val MAX_DEPTH = 8

private val EDGE_COLOR = Color(0xFF8AB4F8)
private val LABEL_COLOR = Color(0xFF9AA3B2)
private val BOX_FILL = Color(0xFF23272F)
private val BOX_STROKE = Color(0xFF58A6FF)
private val FOCUS_STROKE_COLOR = Color(0xFFF0883E)
private val TITLE_COLOR = Color(0xFFE8EAED)
private val COLUMN_COLOR = Color(0xFFC9D1D9)

private data class BoxPos(val x: Float, val y: Float, val h: Float)

private data class GraphLayout(val pos: Map<String, BoxPos>, val width: Float, val height: Float)

private fun boxHeight(table: GraphTable): Float = HEAD_H + PAD + LINE_H * table.columns.size

private fun layerOf(
    start: String,
    depthLimit: Int,
    parentsOf: Map<String, List<GraphEdge>>,
    childrenOf: Map<String, List<GraphEdge>>,
): Map<String, Int> {
    val layers = mutableMapOf(start to 0)
    var frontier = listOf(start)
    for (d in 1..depthLimit) {
        val next = mutableListOf<String>()
        for (node in frontier) {
            for (edge in parentsOf[node].orEmpty()) {
                if (edge.parent != node && edge.parent !in layers) {
                    layers[edge.parent] = -d
                    next.add(edge.parent)
                }
            }
            for (edge in childrenOf[node].orEmpty()) {
                if (edge.child != node && edge.child !in layers) {
                    layers[edge.child] = d
                    next.add(edge.child)
                }
            }
        }
        frontier = next
    }
    return layers
}

private fun layoutGraph(
    focus: String,
    depth: Int,
    tables: Map<String, GraphTable>,
    parentsOf: Map<String, List<GraphEdge>>,
    childrenOf: Map<String, List<GraphEdge>>,
): GraphLayout {
    val layers = layerOf(focus, depth, parentsOf, childrenOf)
    val byLayer = mutableMapOf<Int, MutableList<String>>()
    for ((name, layer) in layers) byLayer.getOrPut(layer) { mutableListOf() }.add(name)
    val cols = byLayer.keys.sorted()
    if (cols.isEmpty()) return GraphLayout(emptyMap(), BOX_W + PAD * 2, 1f)
    val totalH = maxOf(
        byLayer.values.maxOf { names ->
            names.fold(PAD * 2 - ROW_GAP) { sum, n -> sum + boxHeight(tables.getValue(n)) + ROW_GAP }
        },
        1f,
    )
    val pos = mutableMapOf<String, BoxPos>()
    val minLayer = cols.first()
    for (layer in cols) {
        val names = byLayer.getValue(layer)
        val used = names.fold(-ROW_GAP) { sum, n -> sum + boxHeight(tables.getValue(n)) + ROW_GAP }
        var y = maxOf(PAD, (totalH - used) / 2f)
        val x = PAD + (layer - minLayer) * (BOX_W + BOX_GAP)
        for (name in names) {
            val h = boxHeight(tables.getValue(name))
            pos[name] = BoxPos(x, y, h)
            y += h + ROW_GAP
        }
    }
    val width = maxOf(PAD * 2 + cols.size * BOX_W + (cols.size - 1) * BOX_GAP, BOX_W + PAD * 2)
    return GraphLayout(pos, width, totalH)
}

private fun decodeHashComponent(value: String): String {
    val bytes = mutableListOf<Byte>()
    var i = 0
    while (i < value.length) {
        val ch = value[i]
        if (ch == '%' && i + 2 < value.length) {
            val hex = value.substring(i + 1, i + 3).toIntOrNull(16)
            if (hex != null) {
                bytes.add(hex.toByte())
                i += 3
                continue
            }
        }
        value.substring(i, i + 1).encodeToByteArray().forEach { bytes.add(it) }
        i++
    }
    return bytes.toByteArray().decodeToString()
}

private fun encodeHashComponent(value: String): String {
    val out = StringBuilder()
    for (byte in value.encodeToByteArray()) {
        val b = byte.toInt() and 0xFF
        val ch = b.toChar()
        val unreserved = ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9' ||
            ch == '-' || ch == '_' || ch == '.' || ch == '!' || ch == '~' ||
            ch == '*' || ch == '\'' || ch == '(' || ch == ')'
        if (unreserved) out.append(ch) else out.append('%').append(b.toString(16).uppercase().padStart(2, '0'))
    }
    return out.toString()
}

@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
fun main() {
    val element = document.getElementById("root") ?: return
    val payload = document.getElementById("graph-data")?.textContent ?: "{}"
    val data = Json { ignoreUnknownKeys = true }.decodeFromString(GraphData.serializer(), payload)
    ComposeViewport(element) {
        graphExplorer(data)
    }
}

@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
@Composable
private fun graphExplorer(data: GraphData) {
    val parentsOf = remember(data) {
        val map = mutableMapOf<String, MutableList<GraphEdge>>()
        for (edge in data.edges) map.getOrPut(edge.child) { mutableListOf() }.add(edge)
        map
    }
    val childrenOf = remember(data) {
        val map = mutableMapOf<String, MutableList<GraphEdge>>()
        for (edge in data.edges) map.getOrPut(edge.parent) { mutableListOf() }.add(edge)
        map
    }
    val hashFocus = remember(data) {
        val hash = window.location.hash.removePrefix("#")
        if (hash.isNotEmpty()) decodeHashComponent(hash) else ""
    }
    var focus by remember(data) {
        mutableStateOf(
            when {
                hashFocus in data.tables -> hashFocus
                data.first in data.tables -> data.first
                else -> ""
            },
        )
    }
    var depth by remember { mutableStateOf(2) }
    var scale by remember { mutableStateOf(1f) }
    var keyboardIndex by remember { mutableStateOf(0) }
    var pendingCentre by remember { mutableStateOf(true) }
    var ctrlHeld by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        // A missed key-up (focus loss mid-chord) must not leave wheel zoom stuck on.
        window.addEventListener("blur", { _: org.w3c.dom.events.Event -> ctrlHeld = false })
    }
    val panScope = rememberCoroutineScope()
    val scrollX = rememberScrollState()
    val scrollY = rememberScrollState()
    var viewportWidth by remember { mutableStateOf(800f) }
    var viewportHeight by remember { mutableStateOf(600f) }
    val density = LocalDensity.current
    val measurer = rememberTextMeasurer()

    val layout = remember(focus, depth, data) {
        if (focus.isEmpty()) {
            GraphLayout(emptyMap(), BOX_W + PAD * 2, 1f)
        } else {
            layoutGraph(focus, depth, data.tables, parentsOf, childrenOf)
        }
    }

    fun setFocus(name: String) {
        if (name !in data.tables) return
        focus = name
        window.history.replaceState(null, "", "#" + encodeHashComponent(name))
        pendingCentre = true
    }

    LaunchedEffect(layout, pendingCentre) {
        if (!pendingCentre) return@LaunchedEffect
        val at = layout.pos[focus] ?: return@LaunchedEffect
        scrollX.scrollTo((((at.x + BOX_W / 2f) * scale) - viewportWidth / 2f).toInt().coerceAtLeast(0))
        scrollY.scrollTo((((at.y + at.h / 2f) * scale) - viewportHeight / 2f).toInt().coerceAtLeast(0))
        pendingCentre = false
    }

    val orderedNames = remember(layout) { layout.pos.keys.toList() }
    val keyboardFocus = orderedNames.getOrNull(keyboardIndex.coerceIn(0, maxOf(0, orderedNames.size - 1)))

    Column(Modifier.fillMaxSize()) {
        Row {
            controlButton("Fewer steps") {
                depth = maxOf(1, depth - 1)
            }
            controlButton("More steps") {
                depth = minOf(MAX_DEPTH, depth + 1)
            }
            controlButton("Zoom out") {
                scale = maxOf(MIN_SCALE, scale / ZOOM_STEP)
            }
            controlButton("Zoom in") {
                scale = minOf(MAX_SCALE, scale * ZOOM_STEP)
            }
            controlButton("Reset view") {
                scale = 1f
                pendingCentre = true
            }
        }
        val shown = layout.pos.size
        val stepsWord = if (depth == 1) "step" else "steps"
        val tablesWord = if (shown == 1) "table" else "tables"
        BasicText(
            "$shown $tablesWord within $depth $stepsWord of $focus",
            style = TextStyle(color = LABEL_COLOR, fontSize = 13.sp),
            modifier = Modifier.padding(vertical = 4.dp),
        )
        Box(
            Modifier
                .fillMaxWidth()
                .weight(1f)
                .background(Color(0xFF14161B))
                .border(1.dp, Color(0xFF3A3F4A))
                .onSizeChanged { size ->
                    viewportWidth = size.width.toFloat()
                    viewportHeight = size.height.toFloat()
                }
                .focusable()
                .onKeyEvent { event ->
                    if (event.key in listOf(Key.CtrlLeft, Key.CtrlRight, Key.MetaLeft, Key.MetaRight)) {
                        ctrlHeld = event.type == KeyEventType.KeyDown
                        return@onKeyEvent true
                    }
                    if (event.type != KeyEventType.KeyDown) return@onKeyEvent false
                    when (event.key) {
                        Key.Tab -> {
                            if (orderedNames.isNotEmpty()) {
                                val backwards = event.isShiftPressed
                                keyboardIndex = if (backwards) {
                                    (keyboardIndex - 1 + orderedNames.size) % orderedNames.size
                                } else {
                                    (keyboardIndex + 1) % orderedNames.size
                                }
                            }
                            true
                        }

                        Key.Enter, Key.Spacebar -> {
                            val target = keyboardFocus
                            if (target != null) setFocus(target)
                            target != null
                        }

                        else -> false
                    }
                }
                .verticalScroll(scrollY)
                .horizontalScroll(scrollX)
                .pointerInput(scrollX, scrollY) {
                    detectDragGestures { change, drag ->
                        change.consume()
                        panScope.launch {
                            scrollX.scrollBy(-drag.x)
                            scrollY.scrollBy(-drag.y)
                        }
                    }
                }
                .pointerInput(Unit) {
                    detectTapGestures { offset ->
                        val lx = offset.x / scale
                        val ly = offset.y / scale
                        val hit = layout.pos.entries.firstOrNull { (_, at) ->
                            lx in at.x..(at.x + BOX_W) && ly in at.y..(at.y + at.h)
                        }
                        if (hit != null) {
                            keyboardIndex = orderedNames.indexOf(hit.key)
                            setFocus(hit.key)
                        }
                    }
                }
                .pointerInput(Unit) {
                    awaitPointerEventScope {
                        while (true) {
                            val event = awaitPointerEvent()
                            if (event.type != PointerEventType.Scroll) continue
                            val change = event.changes.firstOrNull() ?: continue
                            // Plain wheel scrolls the viewport; only ctrl/cmd+wheel zooms (as graph.js did).
                            if (!ctrlHeld) {
                                continue
                            }
                            val factor = if (change.scrollDelta.y < 0) WHEEL_IN else WHEEL_OUT
                            scale = (scale * factor).coerceIn(MIN_SCALE, MAX_SCALE)
                            change.consume()
                        }
                    }
                },
        ) {
            val canvasWidthDp = with(density) { (layout.width * scale).toDp() }
            val canvasHeightDp = with(density) { (layout.height * scale).toDp() }
            Canvas(
                Modifier
                    .width(canvasWidthDp)
                    .height(canvasHeightDp),
            ) {
                withTransform({ scale(scale, scale) }) {
                    // Edges first, under the boxes.
                    for (edge in data.edges) {
                        val child = layout.pos[edge.child] ?: continue
                        val parent = layout.pos[edge.parent] ?: continue
                        if (edge.child == edge.parent) continue
                        val left = if (parent.x < child.x) parent else child
                        val right = if (parent.x < child.x) child else parent
                        val y1 = left.y + left.h / 2f
                        val y2 = right.y + right.h / 2f
                        val mid = (left.x + BOX_W + right.x) / 2f
                        val path = Path().apply {
                            moveTo(left.x + BOX_W, y1)
                            lineTo(mid, y1)
                            lineTo(mid, y2)
                            lineTo(right.x, y2)
                        }
                        drawPath(path, EDGE_COLOR, style = Stroke(1.5f))
                        val label = edge.columns.joinToString(", ") + " → " + edge.parentColumns.joinToString(", ")
                        val textLayout = measurer.measure(
                            AnnotatedString(label),
                            style = TextStyle(fontSize = 10.sp, color = LABEL_COLOR),
                        )
                        drawText(
                            textLayout,
                            topLeft = Offset(
                                mid - textLayout.size.width / 2f,
                                minOf(y1, y2) - 3f - textLayout.size.height,
                            ),
                        )
                    }
                    for ((name, at) in layout.pos) {
                        val table = data.tables.getValue(name)
                        val isFocus = name == focus
                        drawRect(
                            BOX_FILL,
                            topLeft = Offset(at.x, at.y),
                            size = Size(BOX_W, at.h),
                        )
                        drawRect(
                            if (isFocus) FOCUS_STROKE_COLOR else BOX_STROKE,
                            topLeft = Offset(at.x, at.y),
                            size = Size(BOX_W, at.h),
                            style = Stroke(if (isFocus) 3f else 2f),
                        )
                        if (name == keyboardFocus && name != focus) {
                            drawRect(
                                Color.Yellow,
                                topLeft = Offset(at.x - 3f, at.y - 3f),
                                size = Size(BOX_W + 6f, at.h + 6f),
                                style = Stroke(1.5f),
                            )
                        }
                        val titleLayout = measurer.measure(
                            AnnotatedString(name),
                            style = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.Bold, color = TITLE_COLOR),
                        )
                        drawText(titleLayout, topLeft = Offset(at.x + PAD, at.y + 4f))
                        table.columns.forEachIndexed { index, column ->
                            val marks = (if (column.pk) " PK" else "") + (if (column.fk) " FK" else "")
                            val text = "${column.name}: ${column.type}$marks"
                            val textLayout = measurer.measure(
                                AnnotatedString(text),
                                style = TextStyle(fontSize = 11.sp, color = COLUMN_COLOR),
                            )
                            val cy = at.y + HEAD_H + PAD + (index + 1) * LINE_H - 4f
                            drawText(textLayout, topLeft = Offset(at.x + PAD, cy - textLayout.size.height))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun controlButton(label: String, onClick: () -> Unit) {
    Box(
        Modifier
            .padding(end = 4.dp, bottom = 4.dp)
            .border(1.dp, Color(0xFF3A3F4A))
            .clickable { onClick() }
            .padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        BasicText(label, style = TextStyle(color = TITLE_COLOR, fontSize = 13.sp))
    }
}
