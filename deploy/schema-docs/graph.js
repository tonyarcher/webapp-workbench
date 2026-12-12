// Schema-docs graph explorer: click a table to re-centre the relations graph
// on it, expand/contract layers, drag to pan, wheel to zoom. Vanilla JS, no
// dependencies; data arrives as JSON in the page (script#graph-data).
// Served as a static file next to the generated pages (runner uploads it).

const BOX_W = 230;
const BOX_GAP = 90;
const HEAD_H = 26;
const LINE_H = 15;
const PAD = 10;
const ROW_GAP = 16;
const FOCUS_STROKE = 3;
const EDGE_STROKE = 2;
const TITLE_DY = 18;
const COL_DROP = 4;
const LABEL_DY = 3;
const MAX_SCALE = 3;
const MIN_SCALE = 0.25;
const ZOOM_STEP = 1.25;
const WHEEL_IN = 1.1;
const WHEEL_OUT = 0.9;
const MAX_DEPTH = 8;

const data = JSON.parse(document.getElementById('graph-data').textContent);
const tables = new Map(Object.entries(data.tables));
const parentsOf = new Map();
const childrenOf = new Map();
for (const edge of data.edges) {
    pushTo(parentsOf, edge.child, edge);
    pushTo(childrenOf, edge.parent, edge);
}

const viewport = document.getElementById('viewport');
const svg = document.getElementById('graph');
const status = document.getElementById('status');
let focus = decodeURIComponent(location.hash.slice(1)) || data.first || '';
let depth = 2;
let scale = 1;

function pushTo(map, key, value) {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
}

function layerOf(start, depthLimit) {
    const layers = new Map([[start, 0]]);
    let frontier = [start];
    for (let d = 1; d <= depthLimit; d++) {
        const next = [];
        for (const node of frontier) {
            for (const edge of parentsOf.get(node) || []) {
                if (edge.parent !== node && !layers.has(edge.parent)) {
                    layers.set(edge.parent, -d);
                    next.push(edge.parent);
                }
            }
            for (const edge of childrenOf.get(node) || []) {
                if (edge.child !== node && !layers.has(edge.child)) {
                    layers.set(edge.child, d);
                    next.push(edge.child);
                }
            }
        }
        frontier = next;
    }
    return layers;
}

function boxHeight(table) {
    return HEAD_H + PAD + LINE_H * table.columns.length;
}

function layout() {
    const layers = layerOf(focus, depth);
    const byLayer = new Map();
    for (const [name, layer] of layers) pushTo(byLayer, layer, name);
    const cols = [...byLayer.keys()].sort((a, b) => a - b);
    const totalH = Math.max(
        ...[...byLayer.values()].map((names) =>
            names.reduce((sum, n) => sum + boxHeight(tables.get(n)) + ROW_GAP, PAD * 2 - ROW_GAP),
        ),
        1,
    );
    const pos = new Map();
    for (const layer of cols) {
        const names = byLayer.get(layer);
        const used = names.reduce((s, n) => s + boxHeight(tables.get(n)) + ROW_GAP, -ROW_GAP);
        let y = Math.max(PAD, (totalH - used) / 2);
        const x = PAD + (layer - cols[0]) * (BOX_W + BOX_GAP);
        for (const name of names) {
            pos.set(name, { x, y, h: boxHeight(tables.get(name)) });
            y += boxHeight(tables.get(name)) + ROW_GAP;
        }
    }
    const width = PAD * 2 + cols.length * BOX_W + (cols.length - 1) * BOX_GAP;
    return { pos, width: Math.max(width, BOX_W + PAD * 2), height: totalH };
}

function svgEl(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    return node;
}

function drawBox(group, name, at, isFocus) {
    const table = tables.get(name);
    const stroke = isFocus ? '#f0883e' : '#58a6ff';
    group.appendChild(
        svgEl('rect', {
            x: at.x,
            y: at.y,
            width: BOX_W,
            height: at.h,
            rx: 6,
            fill: '#23272f',
            stroke,
            'stroke-width': isFocus ? FOCUS_STROKE : EDGE_STROKE,
        }),
    );
    group.appendChild(
        svgEl(
            'text',
            {
                x: at.x + PAD,
                y: at.y + TITLE_DY,
                fill: '#e8eaed',
                'font-size': 13,
                'font-weight': 'bold',
            },
            name,
        ),
    );
    table.columns.forEach((col, i) => {
        const marks = (col.pk ? ' PK' : '') + (col.fk ? ' FK' : '');
        group.appendChild(
            svgEl(
                'text',
                {
                    x: at.x + PAD,
                    y: at.y + HEAD_H + PAD + (i + 1) * LINE_H - COL_DROP,
                    fill: '#c9d1d9',
                    'font-size': 11,
                },
                `${col.name}: ${col.type}${marks}`,
            ),
        );
    });
    group.setAttribute('tabindex', '0');
    group.setAttribute('role', 'button');
    group.setAttribute('aria-label', `Centre graph on ${name}`);
    group.style.cursor = 'pointer';
    group.addEventListener('click', () => setFocus(name));
    group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setFocus(name);
        }
    });
}

function drawEdges(pos) {
    const edges = [];
    for (const edge of data.edges) {
        const child = pos.get(edge.child);
        const parent = pos.get(edge.parent);
        if (!child || !parent || edge.child === edge.parent) continue;
        const left = parent.x < child.x ? parent : child;
        const right = parent.x < child.x ? child : parent;
        const y1 = left.y + left.h / 2;
        const y2 = right.y + right.h / 2;
        const mid = (left.x + BOX_W + right.x) / 2;
        edges.push(
            svgEl('path', {
                d: `M${left.x + BOX_W},${y1} H${mid} V${y2} H${right.x}`,
                fill: 'none',
                stroke: '#8ab4f8',
                'stroke-width': 1.5,
            }),
        );
        const label = `${edge.columns.join(', ')} → ${edge.parentColumns.join(', ')}`;
        edges.push(
            svgEl(
                'text',
                {
                    x: mid,
                    y: Math.min(y1, y2) - LABEL_DY,
                    fill: '#9aa3b2',
                    'font-size': 10,
                    'text-anchor': 'middle',
                },
                label,
            ),
        );
    }
    return edges;
}

let lastLayout = null;

function render() {
    const { pos, width, height } = layout();
    lastLayout = { pos, width, height };
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', String(Math.round(width * scale)));
    svg.setAttribute('height', String(Math.round(height * scale)));
    svg.replaceChildren();
    for (const edge of drawEdges(pos)) svg.appendChild(edge);
    for (const [name, at] of pos) {
        const group = svgEl('g', {});
        drawBox(group, name, at, name === focus);
        svg.appendChild(group);
    }
    const shown = pos.size;
    status.textContent = `${shown} table${shown === 1 ? '' : 's'} within ${depth} step${depth === 1 ? '' : 's'} of ${focus}`;
}

function setFocus(name) {
    if (!tables.has(name)) return;
    focus = name;
    history.replaceState(null, '', `#${encodeURIComponent(name)}`);
    render();
    centreFocus();
}

/** Scroll so the focus box sits in the middle of the viewport. */
function centreFocus() {
    const at = lastLayout?.pos.get(focus);
    if (!at) return;
    viewport.scrollLeft = Math.max(0, (at.x + BOX_W / 2) * scale - viewport.clientWidth / 2);
    viewport.scrollTop = Math.max(0, (at.y + at.h / 2) * scale - viewport.clientHeight / 2);
}

document.getElementById('zoom-in').addEventListener('click', () => {
    scale = Math.min(MAX_SCALE, scale * ZOOM_STEP);
    render();
});
document.getElementById('zoom-out').addEventListener('click', () => {
    scale = Math.max(MIN_SCALE, scale / ZOOM_STEP);
    render();
});
document.getElementById('zoom-reset').addEventListener('click', () => {
    scale = 1;
    render();
    centreFocus();
});
document.getElementById('depth-in').addEventListener('click', () => {
    depth = Math.min(MAX_DEPTH, depth + 1);
    render();
});
document.getElementById('depth-out').addEventListener('click', () => {
    depth = Math.max(1, depth - 1);
    render();
});
viewport.addEventListener(
    'wheel',
    (event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        const factor = event.deltaY < 0 ? WHEEL_IN : WHEEL_OUT;
        scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
        render();
    },
    { passive: false },
);

let pan = null;
viewport.addEventListener('pointerdown', (event) => {
    pan = { x: event.clientX + viewport.scrollLeft, y: event.clientY + viewport.scrollTop };
    viewport.setPointerCapture(event.pointerId);
});
viewport.addEventListener('pointermove', (event) => {
    if (!pan) return;
    viewport.scrollLeft = pan.x - event.clientX;
    viewport.scrollTop = pan.y - event.clientY;
});
viewport.addEventListener('pointerup', () => {
    pan = null;
});

if (!tables.has(focus)) focus = data.first || '';
render();
centreFocus();
