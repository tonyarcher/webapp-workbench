// biome-ignore-all lint/style/noMagicNumbers: SVG layout geometry and zoom factors
// Interactive ER graph explorer for /schemas/<db>/ pages.
// Reads the compact graph from <script id="graph-data" type="application/json">.
(() => {
    const dataEl = document.getElementById('graph-data');
    const viewport = document.getElementById('graph-viewport');
    const canvas = document.getElementById('graph-canvas');
    if (!dataEl || !viewport || !canvas) return;
    const data = JSON.parse(dataEl.textContent || '{}');
    const tables = (data.tables || []).map((table) => ({
        name: table.name,
        short: table.short,
        columns: (table.columns || []).slice(0, 12),
        columnCount: table.columnCount || 0,
        pk: table.pk || [],
    }));
    const relations = data.relations || [];
    const byName = new Map(tables.map((table) => [table.name, table]));
    const neighbors = new Map(tables.map((table) => [table.name, new Set()]));
    for (const edge of relations) {
        if (neighbors.has(edge.from) && neighbors.has(edge.to)) {
            neighbors.get(edge.from).add(edge.to);
            neighbors.get(edge.to).add(edge.from);
        }
    }

    const BOX_W = 224;
    const HEAD_H = 30;
    const ROW_H = 16;
    const COL_GAP = 76;
    const ROW_GAP = 34;
    const focusInput = document.getElementById('graph-focus');
    const depthInput = document.getElementById('graph-depth');
    const fitBtn = document.getElementById('graph-fit');
    const zoomInBtn = document.getElementById('graph-zoom-in');
    const zoomOutBtn = document.getElementById('graph-zoom-out');
    const statusEl = document.getElementById('graph-status');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    let focus = tables[0]?.name || '';
    let depth = Number(depthInput?.value || 2);
    let nodes = new Map();
    let edges = [];
    let tx = 0;
    let ty = 0;
    let scale = 1;
    let drag = null;
    let anim = null;

    function boxHeight(table) {
        return HEAD_H + Math.max(1, table.columns.length) * ROW_H + 10;
    }

    /** BFS layers around the focused table, with leaf tables placed outward. */
    function layout() {
        const dist = new Map([[focus, 0]]);
        const queue = [focus];
        while (queue.length) {
            const current = queue.shift();
            const nextDist = (dist.get(current) ?? 0) + 1;
            if (nextDist > depth) continue;
            for (const neighbor of neighbors.get(current) || []) {
                if (!dist.has(neighbor)) {
                    dist.set(neighbor, nextDist);
                    queue.push(neighbor);
                }
            }
        }
        // Place unvisited tables at depth+1 so the full schema stays browsable.
        for (const table of tables) {
            if (!dist.has(table.name)) dist.set(table.name, depth + 1);
        }
        const layers = new Map();
        for (const table of tables) {
            const layer = dist.get(table.name) ?? 0;
            if (!layers.has(layer)) layers.set(layer, []);
            layers.get(layer).push(table);
        }
        nodes = new Map();
        const sortedLayers = [...layers.keys()].sort((a, b) => a - b);
        let x = 0;
        for (const layer of sortedLayers) {
            const group = layers.get(layer).sort((a, b) => a.short.localeCompare(b.short));
            let y = 0;
            for (const table of group) {
                nodes.set(table.name, { table, x, y, w: BOX_W, h: boxHeight(table), layer });
                y += boxHeight(table) + ROW_GAP;
            }
            x += BOX_W + COL_GAP;
        }
        edges = relations
            .filter((edge) => nodes.has(edge.from) && nodes.has(edge.to))
            .map((edge) => ({ ...edge, from: nodes.get(edge.from), to: nodes.get(edge.to) }));
    }

    function bounds() {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const node of nodes.values()) {
            minX = Math.min(minX, node.x);
            minY = Math.min(minY, node.y);
            maxX = Math.max(maxX, node.x + node.w);
            maxY = Math.max(maxY, node.y + node.h);
        }
        return { minX, minY, maxX, maxY };
    }

    function applyTransform(animate = false) {
        if (anim) cancelAnimationFrame(anim);
        const target = `translate(${tx}px, ${ty}px) scale(${scale})`;
        if (animate && !reducedMotion.matches) canvas.style.transition = 'transform 260ms cubic-bezier(.2,.8,.2,1)';
        else canvas.style.transition = 'none';
        canvas.style.transform = target;
        if (statusEl)
            statusEl.textContent = `${tables.length} tables · ${relations.length} relations · ${Math.round(scale * 100)}%`;
    }

    /** Fit all visible nodes with padding, accounting for current viewport size. */
    function fit(animate = false) {
        if (!nodes.size) return;
        const b = bounds();
        const w = Math.max(1, b.maxX - b.minX);
        const h = Math.max(1, b.maxY - b.minY);
        const rect = viewport.getBoundingClientRect();
        scale = Math.min(1.15, Math.max(0.18, Math.min((rect.width - 48) / w, (rect.height - 48) / h)));
        tx = (rect.width - w * scale) / 2 - b.minX * scale;
        ty = (rect.height - h * scale) / 2 - b.minY * scale;
        applyTransform(animate);
    }

    /** Smart zoom anchored at a viewport point so the graph under the cursor stays put. */
    function zoomAt(factor, clientX, clientY) {
        const rect = viewport.getBoundingClientRect();
        const px = (clientX ?? rect.left + rect.width / 2) - rect.left;
        const py = (clientY ?? rect.top + rect.height / 2) - rect.top;
        const next = Math.min(2.5, Math.max(0.12, scale * factor));
        const ratio = next / scale;
        tx = px - (px - tx) * ratio;
        ty = py - (py - ty) * ratio;
        scale = next;
        applyTransform(false);
    }

    function render() {
        const ns = 'http://www.w3.org/2000/svg';
        const parts = [];
        const nearby = neighbors.get(focus) || new Set();
        for (const edge of edges) {
            const a = edge.from;
            const b = edge.to;
            const x1 = a.x + a.w;
            const y1 = a.y + a.h / 2;
            const x2 = b.x;
            const y2 = b.y + b.h / 2;
            const dx = Math.max(28, Math.abs(x2 - x1) * 0.45);
            const active = edge.from.table.name === focus || edge.to.table.name === focus;
            const cls = active ? 'er-edge active' : 'er-edge';
            parts.push(`<path class="${cls}" d="M${x1} ${y1} C${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}"/>`);
            if (active) {
                parts.push(
                    `<text class="er-card" x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 5}">${escape(edge.cardinality || '')}</text>`,
                );
            }
        }
        for (const node of nodes.values()) {
            const table = node.table;
            const active = table.name === focus;
            const dim = !active && !nearby.has(table.name);
            const cls = `er-node${active ? ' active' : ''}${dim ? ' dim' : ''}`;
            parts.push(
                `<g class="${cls}" data-table="${escape(table.name)}" transform="translate(${node.x} ${node.y})">`,
            );
            parts.push(`<rect width="${node.w}" height="${node.h}" rx="8"/>`);
            parts.push(
                `<path class="er-head" d="M0 8A8 8 0 0 1 8 0H${node.w - 8}A8 8 0 0 1 ${node.w} 8V${HEAD_H}H0Z"/>`,
            );
            parts.push(`<text class="er-name" x="10" y="20">${escape(table.short)}</text>`);
            parts.push(
                `<text class="er-count" x="${node.w - 10}" y="20" text-anchor="end">${table.columnCount}</text>`,
            );
            for (let i = 0; i < table.columns.length; i++) {
                const col = table.columns[i];
                const pk = table.pk.includes(col.name);
                const y = HEAD_H + 14 + i * ROW_H;
                parts.push(
                    `<text class="er-col${pk ? ' pk' : ''}" x="10" y="${y}">${pk ? '◆ ' : ''}${escape(col.name)}</text>`,
                );
                parts.push(
                    `<text class="er-type" x="${node.w - 10}" y="${y}" text-anchor="end">${escape(col.type)}</text>`,
                );
            }
            parts.push('</g>');
        }
        canvas.innerHTML = `<svg xmlns="${ns}" width="${Math.max(...[...nodes.values()].map((n) => n.x + n.w), 100)}" height="${Math.max(...[...nodes.values()].map((n) => n.y + n.h), 100)}" viewBox="0 0 ${Math.max(...[...nodes.values()].map((n) => n.x + n.w), 100)} ${Math.max(...[...nodes.values()].map((n) => n.y + n.h), 100)}">${parts.join('')}</svg>`;
    }

    function escape(value) {
        return String(value ?? '').replace(
            /[&<>"']/g,
            (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
        );
    }

    function setFocus(name, shouldFit = true) {
        if (!byName.has(name)) return;
        focus = name;
        layout();
        render();
        if (shouldFit) fit(true);
    }

    canvas.addEventListener('click', (event) => {
        const node = event.target.closest?.('[data-table]');
        if (node) setFocus(node.getAttribute('data-table'), true);
    });
    const pointers = new Map();

    function pinchState() {
        const points = [...pointers.values()];
        if (points.length < 2) return null;
        const first = points[0];
        const second = points[1];
        return {
            dist: Math.hypot(second.x - first.x, second.y - first.y),
            cx: (first.x + second.x) / 2,
            cy: (first.y + second.y) / 2,
        };
    }

    viewport.addEventListener('pointerdown', (event) => {
        pointers.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
            onNode: Boolean(event.target.closest?.('[data-table]')),
        });
        viewport.setPointerCapture(event.pointerId);
        drag =
            pointers.size === 1 && !pointers.get(event.pointerId).onNode
                ? { x: event.clientX, y: event.clientY, tx, ty }
                : null;
    });
    viewport.addEventListener('pointermove', (event) => {
        if (!pointers.has(event.pointerId)) return;
        const before = pinchState();
        pointers.set(event.pointerId, { ...pointers.get(event.pointerId), x: event.clientX, y: event.clientY });
        const after = pinchState();
        if (after && before && before.dist > 0) {
            tx += after.cx - before.cx;
            ty += after.cy - before.cy;
            zoomAt(after.dist / before.dist, after.cx, after.cy);
            return;
        }
        if (!drag || pointers.size !== 1) return;
        tx = drag.tx + event.clientX - drag.x;
        ty = drag.ty + event.clientY - drag.y;
        applyTransform(false);
    });
    const releasePointer = (event) => {
        pointers.delete(event.pointerId);
        drag = null;
    };
    viewport.addEventListener('pointerup', releasePointer);
    viewport.addEventListener('pointercancel', releasePointer);
    viewport.addEventListener(
        'wheel',
        (event) => {
            if (!event.ctrlKey && !event.metaKey && !event.shiftKey && Math.abs(event.deltaY) < 2) return;
            event.preventDefault();
            zoomAt(event.deltaY < 0 ? 1.12 : 0.89, event.clientX, event.clientY);
        },
        { passive: false },
    );
    viewport.addEventListener('dblclick', () => fit(true));

    focusInput?.addEventListener('input', () => {
        const query = focusInput.value.trim().toLowerCase();
        const match = tables.find(
            (table) => table.short.toLowerCase().includes(query) || table.name.toLowerCase().includes(query),
        );
        if (match) setFocus(match.name, true);
    });
    depthInput?.addEventListener('change', () => {
        depth = Number(depthInput.value) || 2;
        layout();
        render();
        fit(true);
    });
    fitBtn?.addEventListener('click', () => fit(true));
    zoomInBtn?.addEventListener('click', () => zoomAt(1.2));
    zoomOutBtn?.addEventListener('click', () => zoomAt(0.83));
    document.addEventListener('keydown', (event) => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
        if (event.key === '+' || event.key === '=') zoomAt(1.2);
        else if (event.key === '-') zoomAt(0.83);
        else if (event.key === '0') fit(true);
        else if (event.key === 'f') focusInput?.focus();
        else if (event.key.startsWith('Arrow')) {
            const step = 32;
            tx += event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0;
            ty += event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0;
            applyTransform(false);
        }
    });
    window.addEventListener('resize', () => fit(false));

    if (focusInput) {
        focusInput.setAttribute('list', 'graph-table-list');
        const list = document.getElementById('graph-table-list');
        if (list)
            for (const table of tables) {
                const option = document.createElement('option');
                option.value = table.short;
                list.appendChild(option);
            }
    }
    layout();
    render();
    fit(false);
})();
