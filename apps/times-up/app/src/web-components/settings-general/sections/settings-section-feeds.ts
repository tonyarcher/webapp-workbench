import type { ExportFormat } from '../settings-general-feeds';
import { button, checkboxField, el, hint, setFocusKey, statusLine } from '../settings-general-dom';
import { discoverForm } from '../settings-general-discovery';
import type { SettingsGeneralSectionsHost } from '../settings-general-sections';
import { SettingsSectionBase } from '../settings-general-dom';
import '../../scrape-preview/scrape-preview';

function formatSelect(host: SettingsGeneralSectionsHost): HTMLElement {
    const label = el('label', 'action export-format');
    label.append(document.createTextNode('Export format'));
    const select = el('select');
    select.setAttribute('aria-label', 'Export format');
    select.title = 'Choose JSON archive, line-separated text, or OPML';
    for (const [value, text] of [
        ['json', 'JSON archive'],
        ['text', 'Text (one item per line)'],
        ['opml', 'OPML (standard feeds)'],
    ] as Array<[ExportFormat, string]>) {
        const option = el('option', undefined, text);
        option.value = value;
        select.appendChild(option);
    }
    select.value = host.exportFormat;
    select.addEventListener('change', () => host.onExportFormat(select.value as ExportFormat));
    label.appendChild(select);
    return label;
}

function actionButton(
    label: string,
    desc: string,
    glyph: string,
    disabled: boolean,
    onClick: () => void,
): HTMLButtonElement {
    const node = el('button', 'action');
    node.type = 'button';
    node.disabled = disabled;
    setFocusKey(node, 'action:' + label);
    const text = el('span');
    text.append(document.createTextNode(label), el('br'), el('span', 'desc', desc));
    node.append(text, el('span', undefined, glyph));
    node.addEventListener('click', onClick);
    return node;
}

function addRow(host: SettingsGeneralSectionsHost): HTMLElement | null {
    if (!host.adding) return null;
    const row = el('div', 'add-row');
    const input = el('input');
    input.type = 'url';
    input.placeholder = 'https://example.com/feed.json';
    input.setAttribute('data-add-url', '');
    setFocusKey(input, 'input:add-url');
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') void host.submitAdd();
    });
    const add = button('btn primary', 'Add', () => void host.submitAdd());
    add.disabled = host.busy;
    row.append(
        input,
        add,
        button('btn', 'Cancel', () => host.cancelAdd()),
    );
    return row;
}

function strategyPicker(host: SettingsGeneralSectionsHost): HTMLElement {
    const row = el('div', 'scrape-strategies');
    const label = el('span', 'scrape-strategies-label', 'Article list');
    row.appendChild(label);
    for (const strategy of host.scrapePreview?.strategies ?? []) {
        const buttonEl = el('button', 'scrape-strategy');
        buttonEl.type = 'button';
        buttonEl.textContent = strategy.label + ' (' + strategy.candidates.length + ')';
        buttonEl.setAttribute('aria-pressed', String(strategy.id === host.scrapeStrategyId));
        buttonEl.addEventListener('click', () => host.selectScrapeStrategy(strategy.id));
        row.appendChild(buttonEl);
    }
    return row;
}

function pagePreview(host: SettingsGeneralSectionsHost): HTMLElement {
    const holder = el('div', 'scrape-preview-wrap');
    const preview = document.createElement('scrape-preview');
    preview.config = {
        html: host.scrapePreview?.html ?? '',
        baseUrl: host.scrapePreview?.baseUrl ?? '',
        candidates: host.scrapeCandidates,
        selected: host.scrapeSelected,
        onToggle: (url: string, checked: boolean) => host.toggleScrapeCandidate(url, checked),
    };
    holder.appendChild(preview);
    return holder;
}

function scrapeForm(host: SettingsGeneralSectionsHost): HTMLElement {
    const form = el('div', 'scrape-form');
    const url = el('input');
    url.type = 'url';
    url.placeholder = 'https://example.com/blog';
    url.setAttribute('data-scrape-url', '');
    url.setAttribute('aria-label', 'Page URL');
    const selector = el('input');
    selector.type = 'text';
    selector.placeholder = 'Article list CSS selector (optional)';
    selector.setAttribute('data-scrape-selector', '');
    selector.setAttribute('aria-label', 'Article list selector');
    const preview = button('btn', 'Preview', () => void host.previewScrapePage());
    const follow = button('btn primary', 'Follow page', () => void host.followScrapePage());
    const cancel = button('btn', 'Cancel', host.cancelScrape);
    preview.disabled = host.scrapeBusy;
    follow.disabled = host.scrapeBusy;
    const browser = checkboxField('Heavier page: render it in my browser (slower)', host.scrapeBrowser, (checked) =>
        host.toggleScrapeBrowser(checked),
    );
    form.append(url, selector, browser, preview, follow, cancel);
    if (host.scrapeStatus) form.append(statusLine(host.scrapeStatus, host.scrapeStatusError));
    if (host.scrapePreview) {
        form.append(strategyPicker(host), pagePreview(host));
        form.appendChild(hint('Click a highlighted box or use the checkboxes to choose which stories to import.'));
    }
    if (host.scrapeCandidates.length) {
        const list = el('ul', 'scrape-list');
        for (const candidate of host.scrapeCandidates) {
            const label = el('label', 'scrape-choice');
            const input = el('input');
            input.type = 'checkbox';
            input.checked = host.scrapeSelected.includes(candidate.url);
            input.setAttribute('data-candidate-url', candidate.url);
            input.addEventListener('change', () => host.toggleScrapeCandidate(candidate.url, input.checked));
            label.append(input, document.createTextNode(candidate.title));
            const item = el('li');
            item.title = candidate.url;
            item.appendChild(label);
            list.appendChild(item);
        }
        form.appendChild(list);
    }
    return form;
}

function feedActions(host: SettingsGeneralSectionsHost): HTMLElement {
    const actions = el('div', 'actions');
    actions.append(actionButton('Add feed', 'Subscribe by RSS, Atom or JSON Feed URL', '+', host.busy, host.openAdd));
    actions.append(actionButton('Add from a page', 'Follow a site with no feed', '?', host.busy, host.openScrape));
    actions.append(
        actionButton('Find feeds on a site', 'Detect feeds from a site address', '?', host.busy, host.openDiscover),
    );
    const row = addRow(host);
    if (row) actions.append(row);
    actions.append(
        actionButton(
            'Mute filters',
            'Hide articles by words in title or body, per folder or all',
            '🔇',
            host.busy,
            host.openMuteFilters,
        ),
        actionButton('Import OPML', 'Restore feeds and folders', '↑', host.busy, host.onImportClick),
        formatSelect(host),
        actionButton('Export archive', 'Back up your library in the chosen format', '↓', host.busy, host.onExport),
        actionButton(
            'Upload local library',
            'Migrate IndexedDB data to the server',
            host.migrating ? '…' : '⇪',
            host.busy || host.migrating,
            host.onMigrate,
        ),
    );
    return actions;
}

function opmlFileInput(host: SettingsGeneralSectionsHost): HTMLInputElement {
    const input = el('input');
    input.type = 'file';
    input.accept = '.opml,.xml,text/xml,application/xml';
    input.style.display = 'none';
    input.setAttribute('data-import', '');
    input.addEventListener('change', (event) => host.onImportFile(event));
    return input;
}

/** Feeds section: add/import/export controls plus scrape and discovery forms.
 *  Not currently registered in SETTINGS_SECTIONS (feed controls moved to the
 *  Organize view); kept as the composed class for when it returns. */
export class FeedsSection extends SettingsSectionBase<SettingsGeneralSectionsHost> {
    protected readonly title = 'Feeds';

    protected buildBody(host: SettingsGeneralSectionsHost): Node[] {
        const nodes: Node[] = [feedActions(host), opmlFileInput(host)];
        if (host.scrapeOpen) nodes.push(scrapeForm(host));
        if (host.discoverOpen) nodes.push(discoverForm(host));
        if (host.status) nodes.push(statusLine(host.status, host.statusError));
        if (host.importReportText) {
            const report = el('pre', 'import-report', host.importReportText);
            report.setAttribute('aria-label', 'Import report');
            nodes.push(report);
        }
        return nodes;
    }
}
