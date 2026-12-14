package workbench

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class A11yHandlersTest {
    private fun flagged(root: java.io.File, sample: String): Boolean =
        a11yFindings(root, listOf(java.io.File(root, "sample.ts") to sample)).isNotEmpty()

    @Test
    fun pointerHandlersAreReportedAsWarning() {
        val root = findRepoRoot()
        val files = a11ySourceFiles(root)
        val hits = a11yFindings(root, files)
        if (hits.isNotEmpty()) {
            println("WARNING: ${hits.size} pointer handlers on keyboard-unreachable elements:")
            hits.forEach { println("  $it") }
        }
        // Warn-only by convention: the list is the deliverable, not a gate.
        assertTrue(true)
    }

    @Test
    fun scanIsNotVacuous() {
        val root = findRepoRoot()
        val files = a11ySourceFiles(root)
        assertTrue(files.size >= A11Y_MIN_FILES, "only ${files.size} component files scanned")

        val zone = "<div class=\"zone\" @click=\${() => this.pick()}>x</div>"
        assertTrue(flagged(root, zone))
        assertFalse(a11yIsReachable(zone))

        for (ok in listOf(
            "<button @click=\${x}>go</button>",
            "<a href=\${u} @click=\${x}>go</a>",
            "<div role=\"button\" tabindex=\"0\" @click=\${x}>go</div>",
            "<div @click=\${x} tabindex=\"0\">go</div>",
        )) {
            assertFalse(flagged(root, ok), "should not be reported: $ok")
        }

        assertEquals(emptyList(), a11yElementStartFinds("el.addEventListener('click')"))

        assertFalse(flagged(root, "<div class=\"slide-meta\" @pointerdown=\${(e: Event) => e.stopPropagation()}>"))
        assertFalse(flagged(root, "<div @click=\${(e) => e.stopPropagation()}></div>"))
        assertTrue(flagged(root, "<div @pointerdown=\${(e) => e.stopPropagation()} @click=\${this.onPick}></div>"))
        assertTrue(flagged(root, "<div @click=\${this.pickAndStop}></div>"))
        assertTrue(flagged(root, "<div @click=\${() => { e.stopPropagation(); go(); }}></div>"))
        assertFalse(a11yIsOnlyGuards("<div class=\"plain\"></div>"))

        val compareBefore =
            "<div class=\${feed.unread > 0 ? 'has-unread' : ''} data-id=\${feed.id} @click=\${() => onSelect(feed)}>"
        assertTrue(flagged(root, compareBefore))
        assertFalse(
            flagged(
                root,
                "<div class=\${feed.unread > 0 ? 'has-unread' : ''} role=\"button\" tabindex=\"0\" @click=\${() => onSelect(feed)}>",
            ),
        )

        assertTrue(flagged(root, "<li @dragstart=\${(e: DragEvent) => go(e)} @click=\${() => pick()}>"))
        assertFalse(
            flagged(
                root,
                "<li @dragstart=\${(e: DragEvent) => go(e)} @click=\${() => pick()} role=\"button\" tabindex=\"0\">",
            ),
        )
        assertTrue(flagged(root, "<li @click=\${items.map((x) => ({ id: x.id }))}>go</li>"))
        assertFalse(flagged(root, "<li @click=\${() => pick()} role=\"button\">"))
        assertFalse(flagged(root, "<li @click=\${() => pick()} tabindex=\"0\">"))

        assertEquals(13, a11yTagEnd("<a href=\${u}>x</a>", 0))
        assertEquals(27, a11yTagEnd("<li @click=\${() => pick()}>z</li>", 0))
        assertEquals(26, a11yTagEnd("<li @click=\${() => a > b}>z</li>", 0))
        assertEquals(
            emptyList(),
            a11yFindings(
                root,
                listOf(java.io.File(root, "s.ts") to "<div class=\"a\">t</div><button @click=\${x}>go</button>"),
            ),
        )
        assertTrue(flagged(root, "<div title=\"a > b\" @click=\${x}>go</div>"))
        assertFalse(flagged(root, "<div title=\"a > b\" role=\"button\" @click=\${x}>"))

        assertTrue(flagged(root, "<div class=\"a\" @click=\${x}\n"))
        assertTrue(flagged(root, "<div class=\"a\" @click=\${x} role=\"button\""))
        assertTrue(flagged(root, "<div @pointerdown=\${(e) => e.stopPropagation()}\n"))
        assertFalse(flagged(root, "<div @pointerdown=\${(e) => e.stopPropagation()}>"))

        val at = "<div class=\"backdrop\" @click=\${x}>"
        assertTrue(flagged(root, "    $at\n"))
        assertFalse(flagged(root, "    $at // pointer-only: why\n"))
        assertFalse(flagged(root, "    // pointer-only: why\n    $at\n"))
        assertFalse(flagged(root, "    // pointer-only: why this is fine,\n    // and more.\n    $at\n"))
        assertFalse(flagged(root, "    <!-- pointer-only: why -->\n    $at\n"))
        assertFalse(flagged(root, "    <!-- pointer-only: why\n         and more -->\n    $at\n"))
        assertTrue(flagged(root, "    // pointer-only:\n    $at\n"))
        assertTrue(flagged(root, "    <!-- pointer-only: -->\n    $at\n"))
        assertTrue(flagged(root, "    // pointer-only: about an earlier handler\n    const x = compute();\n    $at\n"))
        assertTrue(flagged(root, "    /**\n     * pointer-only: about something else\n     */\n    $at\n"))
    }
}
