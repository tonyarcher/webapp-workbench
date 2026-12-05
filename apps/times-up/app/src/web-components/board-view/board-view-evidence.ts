import type { BoardEvidencePin } from '../../types';

/** Board-view callbacks for the evidence tray (L2). The view owns state. */
export interface EvidenceTrayHost {
    pins: BoardEvidencePin[];
    onPinDragStart(index: number): void;
    onPinDrop(index: number): void;
    onRemovePin(pin: BoardEvidencePin): void;
    onSavePinNote(pin: BoardEvidencePin, note: string): void;
}

function kindLabel(kind: string): string {
    return kind === 'figure' ? 'Figure' : 'Quote';
}

/** Ordered evidence tray for one board: pinned verbatim quotes/figures. */
export function buildEvidenceSection(host: EvidenceTrayHost): HTMLElement {
    const section = document.createElement('section');
    section.className = 'evidence-tray';
    const heading = document.createElement('h3');
    heading.textContent = `Evidence tray (${host.pins.length})`;
    section.appendChild(heading);
    if (host.pins.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'evidence-empty';
        empty.textContent = "Pin quotes and figures from an article's Evidence section to build the case file here.";
        section.appendChild(empty);
        return section;
    }
    const list = document.createElement('ul');
    list.className = 'evidence-list';
    host.pins.forEach((pin, index) => list.appendChild(buildPinRow(host, pin, index)));
    section.appendChild(list);
    return section;
}

function buildPinRow(host: EvidenceTrayHost, pin: BoardEvidencePin, index: number): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'evidence-pin';
    li.draggable = true;
    li.addEventListener('dragstart', () => host.onPinDragStart(index));
    li.addEventListener('dragover', (ev) => ev.preventDefault());
    li.addEventListener('drop', () => host.onPinDrop(index));

    const head = document.createElement('div');
    head.className = 'evidence-pin-head';
    const kind = document.createElement('span');
    kind.className = 'evidence-kind';
    kind.textContent = kindLabel(pin.kind);
    const source = document.createElement('span');
    source.className = 'evidence-source';
    source.textContent = pin.feedTitle ? `${pin.articleTitle} · ${pin.feedTitle}` : pin.articleTitle;
    head.append(kind, source);
    li.appendChild(head);

    const quote = document.createElement('blockquote');
    quote.className = 'evidence-text';
    quote.textContent = pin.text;
    li.appendChild(quote);

    const note = document.createElement('textarea');
    note.className = 'note evidence-note';
    note.placeholder = 'Note';
    note.value = pin.note;
    note.setAttribute('aria-label', `Note for pinned ${kindLabel(pin.kind).toLowerCase()}`);
    note.addEventListener('blur', () => host.onSavePinNote(pin, note.value));
    li.appendChild(note);

    const remove = document.createElement('button');
    remove.className = 'btn danger';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove pinned ${kindLabel(pin.kind).toLowerCase()}`);
    remove.addEventListener('click', () => host.onRemovePin(pin));
    li.appendChild(remove);
    return li;
}

/** Markdown lines for the case-file export, in tray order. */
export function evidenceExportLines(pins: BoardEvidencePin[]): string[] {
    if (pins.length === 0) return [];
    const lines: string[] = ['## Evidence tray', ''];
    for (const pin of pins) {
        for (const part of pin.text.split('\n')) lines.push(`> ${part}`);
        lines.push('');
        const from = pin.feedTitle ? `${pin.articleTitle} (${pin.feedTitle})` : pin.articleTitle;
        lines.push(`*${kindLabel(pin.kind)} from ${from}${pin.link ? ` — ${pin.link}` : ''}*`);
        if (pin.note) lines.push('', '**Note:**', pin.note);
        lines.push('', '---', '');
    }
    return lines;
}
