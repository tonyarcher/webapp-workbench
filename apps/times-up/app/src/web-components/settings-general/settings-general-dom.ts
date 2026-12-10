/**
 * Small document-building helpers shared by the settings panel sections.
 * The panel is a vanilla custom element, so every section builds nodes here
 * instead of a template literal.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

import { applyTheme, type Theme } from '../../packages/core/theme';

/** Theme surface a click handler needs. */
export interface ThemeHost {
    theme: Theme;
}

/** Apply the theme named by the clicked control's data-theme, if any. */
export function applyThemeClick(host: ThemeHost, event: Event): void {
    const theme = (event.currentTarget as HTMLElement).dataset['theme'] as Theme | undefined;
    if (!theme) return;
    host.theme = theme;
    applyTheme(theme);
}

import { VERSION_HISTORY } from '../../generated/version-history';

/** Release history list for the About section. */
export function historyList(): HTMLElement {
    if (VERSION_HISTORY.length === 0) return hint('No version history available.');
    const list = el('ul', 'history-list');
    for (const entry of VERSION_HISTORY) {
        const item = el('li', 'history-item');
        const date = el('div', 'history-date', entry.date);
        date.append(document.createTextNode(' '), el('span', 'history-id', entry.id));
        item.append(date, el('div', 'history-summary', entry.summary));
        list.append(item);
    }
    return list;
}

/**
 * Stable identity for a control, so a repaint can put keyboard focus back on
 * the same field. Labels are unique within the panel.
 */
export function setFocusKey(node: HTMLElement, key: string): void {
    node.setAttribute('data-focus-key', key);
}

/** A plain `<button>`: no form lives in the panel, so no submit default. */
export function button(className: string, label: string, onClick: (event: MouseEvent) => void): HTMLButtonElement {
    const node = el('button', className, label);
    node.type = 'button';
    setFocusKey(node, `button:${label}`);
    node.addEventListener('click', onClick);
    return node;
}

export interface SelectOption {
    value: string;
    label: string;
}

/**
 * A labelled `<select>` in the Reading grid. The value is assigned after the
 * options exist, or the select would keep the first option instead of the
 * saved one.
 */
export function selectField(
    label: string,
    options: SelectOption[],
    value: string,
    onChange: (value: string) => void,
): HTMLLabelElement {
    const field = el('label', 'view-field');
    field.append(el('span', undefined, label));
    const select = el('select');
    setFocusKey(select, `select:${label}`);
    for (const option of options) {
        const node = el('option', undefined, option.label);
        node.value = option.value;
        select.append(node);
    }
    select.value = value;
    select.addEventListener('change', () => onChange(select.value));
    field.append(select);
    return field;
}

/** A checkbox row, used for share targets and for the Reading toggles. */
export function checkboxField(label: string, checked: boolean, onChange: (checked: boolean) => void): HTMLLabelElement {
    const field = el('label', 'share-target');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = checked;
    setFocusKey(input, `check:${label}`);
    input.addEventListener('change', () => onChange(input.checked));
    field.append(input, document.createTextNode(label));
    return field;
}

/** A labelled `<input type="time">`; the browser owns the 24-hour parsing. */
export function timeField(label: string, value: string, onChange: (value: string) => void): HTMLLabelElement {
    const field = el('label', 'view-field');
    field.append(el('span', undefined, label));
    const input = el('input');
    input.type = 'time';
    input.value = value;
    setFocusKey(input, `time:${label}`);
    input.addEventListener('change', () => onChange(input.value));
    field.append(input);
    return field;
}

/** A `.section` with its heading. Callers append that section's own rows. */
export function section(title: string): HTMLElement {
    const root = el('div', 'section');
    root.append(el('h3', undefined, title));
    return root;
}

export function hint(text: string, extraClass?: string): HTMLParagraphElement {
    return el('p', extraClass ? `hint ${extraClass}` : 'hint', text);
}

/** The one-line result under a section; `error` colours it like a failure. */
export function statusLine(text: string, isError: boolean): HTMLElement {
    return el('div', isError ? 'status error' : 'status', text);
}

/**
 * One settings section. Subclasses supply the title and body; the base owns
 * the <section> shell so every panel section composes identically.
 */
export abstract class SettingsSectionBase<Host> {
    protected abstract readonly title: string;

    protected abstract buildBody(host: Host): Node[];

    /** Whether this section renders for the current host (default: always). */
    isVisible(_host: Host): boolean {
        return true;
    }

    /** Optional root decoration (e.g. a data-setting marker). Default: none. */
    protected decorateRoot(_root: HTMLElement): void {}

    build(host: Host): HTMLElement {
        const root = section(this.title);
        this.decorateRoot(root);
        root.append(...this.buildBody(host));
        return root;
    }
}
