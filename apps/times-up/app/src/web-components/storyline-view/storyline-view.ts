import {
    type Primer,
    type Spectrum,
    type SpectrumPiece,
    type Storyline,
    type StorylineEntry,
} from '../../services/api/discover/api-clusters';
import { type Disagreement } from '../../services/api/discover/api-numbers';
import { formatNumberValue } from '../../services/filters/numbers';
import { navigate } from '../../packages/core/router';
import { formatDate } from '../../packages/util/dates';
import { articleDetailApi } from '../../services/api';
import styles from './storyline-view.css?inline';
import { numbersApi } from '../../services/api/discover/api-numbers';
import { clustersApi } from '../../services/api/discover/api-clusters';

const TREND_WINDOW_HOURS = 168;
const TREND_MAX_POINTS = 200;
const PERCENT = 100;

export interface StorylineDay {
    dayKey: string;
    label: string;
    entries: StorylineEntry[];
}

/** Group ascending timeline entries by UTC day, preserving order. */
export function groupEntriesByDay(entries: StorylineEntry[]): StorylineDay[] {
    const days: StorylineDay[] = [];
    for (const entry of entries) {
        const dayKey = new Date(entry.publishedAt).toISOString().slice(0, 10);
        const last = days[days.length - 1];
        if (last && last.dayKey === dayKey) last.entries.push(entry);
        else days.push({ dayKey, label: formatDate(entry.publishedAt), entries: [entry] });
    }
    return days;
}

export class StorylineView extends HTMLElement {
    private clusterId = '';
    private storyline: Storyline | null = null;
    private primer: Primer | null = null;
    private spectrum: Spectrum | null = null;
    private disagreements: Disagreement[] = [];
    private loading = true;
    private root: HTMLDivElement | null = null;

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.clusterId = this.getAttribute('cluster-id') ?? '';
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.load();
    }

    private async load() {
        try {
            const [storyline, primer, spectrum, numbers] = await Promise.all([
                clustersApi.storyline(this.clusterId),
                clustersApi.primer(this.clusterId).catch(() => null),
                clustersApi.spectrum(this.clusterId).catch(() => null),
                numbersApi.recent(TREND_WINDOW_HOURS, TREND_MAX_POINTS).catch(() => null),
            ]);
            this.storyline = storyline;
            this.primer = primer;
            this.spectrum = spectrum;
            this.disagreements = (numbers?.disagreements ?? []).filter((d) => d.clusterId === storyline?.cluster.id);
        } catch {
            this.storyline = null;
        }
        this.loading = false;
        this.paint();
    }

    private async open(articleId: string) {
        try {
            const article = await articleDetailApi.byId(articleId);
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('open-article', {
                    detail: { article, index: 0, items: [article] },
                    bubbles: true,
                    composed: true,
                }),
            );
        } catch {
            // A storyline source may have been removed since clustering.
        }
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const back = document.createElement('button');
        back.className = 'btn';
        back.textContent = '← All articles';
        back.addEventListener('click', () => navigate({ kind: 'all' }));
        toolbar.appendChild(back);
        const heading = document.createElement('h2');
        heading.textContent = this.storyline?.cluster.label ?? 'Storyline';
        toolbar.appendChild(heading);
        this.root.appendChild(toolbar);
        if (this.loading) {
            this.root.appendChild(this.message('Loading storyline…'));
            return;
        }
        if (!this.storyline) {
            this.root.appendChild(this.message('This storyline is no longer available.'));
            return;
        }
        this.root.appendChild(this.metaLine());
        const primerCard = this.primer ? buildPrimerCard(this.primer, (id) => void this.open(id)) : null;
        if (primerCard) this.root.appendChild(primerCard);
        const spectrumCard = this.spectrum ? buildSpectrumCard(this.spectrum, (id) => void this.open(id)) : null;
        if (spectrumCard) this.root.appendChild(spectrumCard);
        const disagreementsCard = buildDisagreementsCard(this.disagreements, (id) => void this.open(id));
        if (disagreementsCard) this.root.appendChild(disagreementsCard);
        const stands = this.standsNowCard();
        if (stands) this.root.appendChild(stands);
        this.root.appendChild(this.timeline());
    }

    private message(text: string): HTMLDivElement {
        const node = document.createElement('div');
        node.className = 'empty';
        node.textContent = text;
        return node;
    }

    private metaLine(): HTMLDivElement {
        const data = this.storyline;
        const node = document.createElement('div');
        node.className = 'meta-line';
        if (!data) return node;
        node.textContent = `${data.totalMembers} articles · ${data.timeline.length} key updates · first seen ${formatDate(data.cluster.firstSeen)}`;
        return node;
    }

    private standsNowCard(): HTMLElement | null {
        const stands = this.storyline?.standsNow;
        if (!stands) return null;
        const card = document.createElement('section');
        card.className = 'stands-now';
        const heading = document.createElement('h3');
        heading.textContent = 'Where this stands now';
        card.appendChild(heading);
        const summary = document.createElement('p');
        summary.className = 'stands-summary';
        summary.textContent = `Latest activity ${formatDate(stands.latestAt)} · ${stands.sourceCount} source${stands.sourceCount === 1 ? '' : 's'} in view`;
        card.appendChild(summary);
        if (stands.recent.length) {
            const list = document.createElement('ul');
            list.className = 'stands-recent';
            for (const recent of stands.recent) {
                const item = document.createElement('li');
                const button = document.createElement('button');
                button.className = 'stands-recent-title';
                button.type = 'button';
                button.textContent = recent.title;
                button.addEventListener('click', () => void this.open(recent.articleId));
                item.appendChild(button);
                list.appendChild(item);
            }
            card.appendChild(list);
        }
        return card;
    }

    private timeline(): HTMLElement {
        const data = this.storyline;
        const section = document.createElement('section');
        section.className = 'timeline';
        if (!data || data.timeline.length === 0) {
            section.appendChild(this.message('No key updates in your library for this story yet.'));
            return section;
        }
        for (const day of groupEntriesByDay(data.timeline)) {
            const heading = document.createElement('h3');
            heading.className = 'timeline-day';
            heading.textContent = day.label;
            section.appendChild(heading);
            const list = document.createElement('ol');
            list.className = 'timeline-list';
            for (const entry of day.entries) list.appendChild(this.entryRow(entry));
            section.appendChild(list);
        }
        return section;
    }

    private entryRow(entry: StorylineEntry): HTMLLIElement {
        const li = document.createElement('li');
        li.className = 'timeline-entry';
        const head = document.createElement('div');
        head.className = 'entry-head';
        for (const label of entryBadges(entry)) {
            const badge = document.createElement('span');
            badge.className = 'entry-badge';
            badge.textContent = label;
            head.appendChild(badge);
        }
        const source = document.createElement('span');
        source.className = 'entry-source';
        source.textContent = entry.feedTitle ?? '';
        head.appendChild(source);
        li.appendChild(head);
        const open = document.createElement('button');
        open.className = 'entry-title';
        open.type = 'button';
        open.textContent = entry.title;
        open.addEventListener('click', () => void this.open(entry.articleId));
        li.appendChild(open);
        if (entry.summary) {
            const summary = document.createElement('p');
            summary.className = 'entry-summary';
            summary.textContent = entry.summary;
            li.appendChild(summary);
        }
        return li;
    }
}

function entryBadges(entry: StorylineEntry): string[] {
    const badges: string[] = [];
    if (entry.origin) badges.push('Origin');
    if (entry.newSource) badges.push('New source');
    if (entry.key && !entry.origin) badges.push('Key update');
    return badges;
}

/** Catch-me-up primer card: five essential cited rows, oldest first. */
export function buildPrimerCard(primer: Primer, onOpen: (articleId: string) => void): HTMLElement {
    const card = document.createElement('section');
    card.className = 'primer-card';
    const heading = document.createElement('h3');
    heading.textContent = 'Catch-me-up primer';
    card.appendChild(heading);
    const meta = document.createElement('p');
    meta.className = 'primer-meta';
    meta.textContent = `${primer.cached ? 'Cached' : 'Generated'} ${formatDate(primer.generatedAt)} · ${primer.sourceCount} source${primer.sourceCount === 1 ? '' : 's'}`;
    card.appendChild(meta);
    if (primer.essential.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'primer-empty';
        empty.textContent = 'No essential rows in your library for this story yet.';
        card.appendChild(empty);
        return card;
    }
    const list = document.createElement('ol');
    list.className = 'primer-list';
    for (const row of primer.essential) list.appendChild(buildPrimerRow(row, onOpen));
    card.appendChild(list);
    return card;
}

function buildPrimerRow(row: Primer['essential'][number], onOpen: (articleId: string) => void): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'primer-row';
    const head = document.createElement('div');
    head.className = 'primer-row-head';
    const badge = document.createElement('span');
    badge.className = 'primer-role';
    badge.textContent = row.role;
    const source = document.createElement('span');
    source.className = 'primer-source';
    source.textContent = row.feedTitle ?? '';
    head.append(badge, source);
    li.appendChild(head);
    const open = document.createElement('button');
    open.className = 'primer-title';
    open.type = 'button';
    open.textContent = row.title;
    open.addEventListener('click', () => onOpen(row.articleId));
    li.appendChild(open);
    if (row.excerpt) {
        const excerpt = document.createElement('p');
        excerpt.className = 'primer-excerpt';
        excerpt.textContent = row.excerpt;
        li.appendChild(excerpt);
    }
    return li;
}

/** Perspective spectrum card: outlet spread + pieces by label. */
export function buildSpectrumCard(spectrum: Spectrum, onOpen: (articleId: string) => void): HTMLElement | null {
    if (spectrum.pieces.length === 0) return null;
    const card = document.createElement('section');
    card.className = 'spectrum-card';
    const heading = document.createElement('h3');
    heading.textContent = 'Perspective spectrum';
    card.appendChild(heading);
    card.appendChild(buildOutlets(spectrum));
    card.appendChild(buildPieceGroups(spectrum, onOpen));
    return card;
}

function buildOutlets(spectrum: Spectrum): HTMLUListElement {
    const list = document.createElement('ul');
    list.className = 'spectrum-outlets';
    for (const outlet of spectrum.outlets) list.appendChild(buildOutletRow(outlet));
    return list;
}

function buildOutletRow(outlet: Spectrum['outlets'][number]): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'spectrum-outlet';
    const name = document.createElement('span');
    name.className = 'outlet-name';
    name.textContent = outlet.feedTitle ?? outlet.domain ?? outlet.feedId;
    const bar = document.createElement('span');
    bar.className = 'outlet-bar';
    const fill = document.createElement('span');
    fill.className = 'outlet-fill';
    fill.style.width = `${Math.round(outlet.share * PERCENT)}%`;
    bar.appendChild(fill);
    const count = document.createElement('span');
    count.className = 'outlet-count';
    count.textContent = `${outlet.count} · ${Math.round(outlet.share * PERCENT)}%`;
    li.append(name, bar, count);
    return li;
}

const SPECTRUM_SECTIONS: ReadonlyArray<readonly [string, string]> = [
    ['primary', 'Primary sources'],
    ['reporting', 'Reporting'],
    ['opinion', 'Opinion'],
];

function buildPieceGroups(spectrum: Spectrum, onOpen: (articleId: string) => void): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'spectrum-pieces';
    const wiresByCanonical = new Map<string, SpectrumPiece[]>();
    for (const piece of spectrum.pieces) {
        if (piece.label !== 'wire' || !piece.canonicalId) continue;
        const list = wiresByCanonical.get(piece.canonicalId) ?? [];
        list.push(piece);
        wiresByCanonical.set(piece.canonicalId, list);
    }
    for (const [label, headingText] of SPECTRUM_SECTIONS) {
        const pieces = spectrum.pieces.filter((p) => p.label === label);
        if (pieces.length === 0) continue;
        wrap.appendChild(pieceSection(headingText, pieces, wiresByCanonical, onOpen));
    }
    const orphanWires = spectrum.pieces.filter((p) => p.label === 'wire' && !p.canonicalId);
    if (orphanWires.length > 0) wrap.appendChild(pieceSection('Wire copies', orphanWires, wiresByCanonical, onOpen));
    return wrap;
}

function pieceSection(
    headingText: string,
    pieces: SpectrumPiece[],
    wiresByCanonical: Map<string, SpectrumPiece[]>,
    onOpen: (articleId: string) => void,
): HTMLElement {
    const section = document.createElement('section');
    section.className = 'spectrum-section';
    const heading = document.createElement('h4');
    heading.textContent = headingText;
    section.appendChild(heading);
    const list = document.createElement('ul');
    list.className = 'spectrum-piece-list';
    for (const piece of pieces) {
        list.appendChild(pieceRow(piece, onOpen));
        for (const wire of wiresByCanonical.get(piece.articleId) ?? []) list.appendChild(wireRow(wire, onOpen));
    }
    section.appendChild(list);
    return section;
}

function pieceRow(piece: SpectrumPiece, onOpen: (articleId: string) => void): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'spectrum-piece';
    li.appendChild(pieceTitle(piece, onOpen));
    const meta = document.createElement('span');
    meta.className = 'piece-meta';
    meta.textContent = `${piece.feedTitle ?? piece.domain ?? ''} · ${formatDate(piece.publishedAt)}`;
    li.appendChild(meta);
    return li;
}

function wireRow(piece: SpectrumPiece, onOpen: (articleId: string) => void): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'spectrum-wire';
    const marker = document.createElement('span');
    marker.className = 'wire-marker';
    marker.textContent = 'Wire copy:';
    li.appendChild(marker);
    li.appendChild(pieceTitle(piece, onOpen));
    return li;
}

function pieceTitle(piece: SpectrumPiece, onOpen: (articleId: string) => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'piece-title';
    button.type = 'button';
    button.textContent = piece.title;
    button.addEventListener('click', () => onOpen(piece.articleId));
    return button;
}

/** Per-cluster figure disagreements: same unit, different cited values. */
export function buildDisagreementsCard(
    disagreements: Disagreement[],
    onOpen: (articleId: string) => void,
): HTMLElement | null {
    if (disagreements.length === 0) return null;
    const card = document.createElement('section');
    card.className = 'disagreements-card';
    const heading = document.createElement('h3');
    heading.textContent = 'Feeds disagree on the numbers';
    card.appendChild(heading);
    for (const disagreement of disagreements) card.appendChild(disagreementBlock(disagreement, onOpen));
    return card;
}

function disagreementBlock(disagreement: Disagreement, onOpen: (articleId: string) => void): HTMLElement {
    const block = document.createElement('div');
    block.className = 'disagreement';
    const unitLine = document.createElement('p');
    unitLine.className = 'disagreement-unit';
    unitLine.textContent = disagreement.unit ? disagreement.unit : 'Values';
    block.appendChild(unitLine);
    const list = document.createElement('ul');
    list.className = 'disagreement-values';
    for (const value of disagreement.values) list.appendChild(disagreementValueRow(value, disagreement.unit, onOpen));
    block.appendChild(list);
    return block;
}

function disagreementValueRow(
    value: Disagreement['values'][number],
    unit: string,
    onOpen: (articleId: string) => void,
): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'disagreement-value';
    const amount = document.createElement('strong');
    amount.textContent = formatNumberValue({ raw: '', value: value.value, unit, normalized: String(value.value) });
    li.appendChild(amount);
    const feeds = document.createElement('span');
    feeds.className = 'disagreement-feeds';
    feeds.textContent = value.feedTitles.join(' · ');
    li.appendChild(feeds);
    value.articleIds.forEach((articleId, index) => {
        const button = document.createElement('button');
        button.className = 'disagreement-open';
        button.type = 'button';
        button.textContent = 'Open source';
        button.setAttribute(
            'aria-label',
            `Open source ${index + 1} for ${formatNumberValue({ raw: '', value: value.value, unit, normalized: String(value.value) })}`,
        );
        button.addEventListener('click', () => onOpen(articleId));
        li.appendChild(button);
    });
    return li;
}

customElements.define('storyline-view', StorylineView);
