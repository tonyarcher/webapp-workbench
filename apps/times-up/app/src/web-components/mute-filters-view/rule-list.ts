import {
    previewMutedArticles,
    type FeedFolderLookup,
    type MuteMatch,
    type MuteMode,
    type MuteRule,
} from '../../services/filters/mute-rules';
import { bundleRuleId, isBundleRuleId, type KeywordBundle } from '../../services/filters/keyword-bundles';
import type { Article, Folder } from '../../packages/core/types';
import { field, selectField } from './form-fields';

const MATCH_OPTIONS: { value: MuteMatch; label: string }[] = [
    { value: 'title', label: 'Title' },
    { value: 'body', label: 'Body' },
    { value: 'either', label: 'Title or body' },
    { value: 'author', label: 'Author' },
    { value: 'domain', label: 'Domain' },
];

const MODE_OPTIONS: { value: MuteMode; label: string }[] = [
    { value: 'plain', label: 'Plain text' },
    { value: 'pattern', label: 'Pattern (* ?)' },
];

/**
 * Narrow view of the mute-filters element the manual rule list renders from:
 * the list mutates rules only through `persist`, and preview state only
 * through `setPreview`, so the element keeps ownership of both.
 */
export interface RuleListHost {
    readonly rules: MuteRule[];
    readonly folders: Folder[];
    readonly articles: Article[];
    readonly busy: boolean;
    /** Bundle records on this device; a rule is owned only while its bundle exists here. */
    readonly bundles: KeywordBundle[];
    /** True while a sync conflict waits for the reader's choice: no edit may push through it. */
    readonly locked: boolean;
    readonly previewRuleId: string | null;
    persist(next: MuteRule[]): void;
    setPreview(ruleId: string | null): void;
    folderLookup(): FeedFolderLookup;
}

/**
 * A bundle rule is owned only when its bundle is present on this device.
 * An unmatched bundle-rule:* (a second device, or an orphan from a truncated
 * write) must stay editable and deletable, or the reader could never remove it.
 */
function ownedByBundle(host: RuleListHost, rule: MuteRule): boolean {
    if (!isBundleRuleId(rule.id)) return false;
    return host.bundles.some((bundle) => bundleRuleId(bundle.id) === rule.id);
}

function text(value: string): HTMLParagraphElement {
    const element = document.createElement('p');
    element.textContent = value;
    return element;
}

export function ruleRow(host: RuleListHost, rule: MuteRule): HTMLLIElement {
    const owned = ownedByBundle(host, rule);
    const row = document.createElement('li');
    row.className = `rule${rule.enabled ? '' : ' disabled'}`;

    const main = document.createElement('div');
    main.className = 'rule-main';

    const enabledLabel = document.createElement('label');
    enabledLabel.className = 'rule-toggle';
    const enabled = document.createElement('input');
    enabled.type = 'checkbox';
    enabled.checked = rule.enabled;
    // The toggle stays live on a bundle rule (re-expansion preserves it), but
    // never during a conflict: it persists, and a push would resolve the
    // conflict without the reader's choice.
    enabled.disabled = host.locked;
    enabled.addEventListener('change', () => {
        rule.enabled = enabled.checked;
        host.persist([...host.rules]);
    });
    const enabledText = document.createElement('span');
    enabledText.textContent = rule.enabled ? 'Enabled' : 'Disabled';
    enabledLabel.append(enabled, enabledText);
    main.appendChild(enabledLabel);

    const termsField = field('Terms (comma-separated)');
    const input = document.createElement('input');
    input.type = 'text';
    input.value = rule.terms.join(', ');
    input.placeholder = 'Terms (comma-separated)';
    // Bundle-owned rows are read-only: re-expansion resets terms, match,
    // mode, and scope from the bundle, so an edit here would silently
    // revert on the next mount. Everything locks during a conflict too.
    input.disabled = owned || host.locked;
    input.addEventListener('change', () => {
        rule.terms = input.value
            .split(',')
            .map((term) => term.trim())
            .filter(Boolean);
        host.persist([...host.rules]);
    });
    termsField.appendChild(input);
    main.appendChild(termsField);

    const controls = document.createElement('div');
    controls.className = 'row';
    controls.appendChild(
        selectField(
            'Match',
            MATCH_OPTIONS,
            rule.match,
            (value) => {
                rule.match = value as MuteMatch;
                host.persist([...host.rules]);
            },
            owned || host.locked,
        ),
    );
    controls.appendChild(
        selectField(
            'Mode',
            MODE_OPTIONS,
            rule.mode,
            (value) => {
                rule.mode = value as MuteMode;
                host.persist([...host.rules]);
            },
            owned || host.locked,
        ),
    );
    controls.appendChild(
        selectField(
            'Scope',
            [
                { value: 'all', label: 'All folders' },
                { value: 'folders', label: 'Selected folders' },
            ],
            rule.scope.kind,
            (value) => {
                rule.scope =
                    value === 'folders'
                        ? {
                              kind: 'folders',
                              folderIds: rule.scope.kind === 'folders' ? [...rule.scope.folderIds] : [],
                          }
                        : { kind: 'all' };
                host.persist([...host.rules]);
            },
            owned || host.locked,
        ),
    );
    main.appendChild(controls);

    if (rule.scope.kind === 'folders') {
        main.appendChild(folderPicker(host, rule as MuteRule & { scope: { kind: 'folders'; folderIds: string[] } }));
    }

    if (owned) {
        const note = document.createElement('span');
        note.className = 'rule-source';
        note.textContent = 'From a keyword bundle — edit it in the bundle panel below.';
        main.appendChild(note);
    }

    const previewBtn = document.createElement('button');
    previewBtn.className = 'btn';
    previewBtn.type = 'button';
    previewBtn.textContent = host.previewRuleId === rule.id ? 'Hide preview' : 'Test drive';
    previewBtn.addEventListener('click', () => {
        host.setPreview(host.previewRuleId === rule.id ? null : rule.id);
    });
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.appendChild(previewBtn);
    const remove = document.createElement('button');
    remove.className = 'btn danger';
    remove.textContent = 'Delete';
    // Deleting a bundle rule alone would resurrect on the next mount; the
    // bundle itself is the delete path.
    remove.disabled = host.busy || owned || host.locked;
    remove.addEventListener('click', () => {
        if (host.previewRuleId === rule.id) host.setPreview(null);
        host.persist(host.rules.filter((item) => item.id !== rule.id));
    });
    actions.appendChild(remove);
    main.appendChild(actions);

    if (host.previewRuleId === rule.id) main.appendChild(previewBox(host, rule));

    row.appendChild(main);
    return row;
}

function folderPicker(
    host: RuleListHost,
    rule: MuteRule & { scope: { kind: 'folders'; folderIds: string[] } },
): HTMLElement {
    const owned = ownedByBundle(host, rule);
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'folder-picker';
    const legend = document.createElement('legend');
    legend.textContent = 'Folders';
    fieldset.appendChild(legend);
    const grid = document.createElement('div');
    grid.className = 'folder-grid';
    if (!host.folders.length) {
        const empty = document.createElement('p');
        empty.className = 'hint';
        empty.textContent = 'No folders available.';
        fieldset.appendChild(empty);
    } else {
        for (const folder of host.folders) {
            const label = document.createElement('label');
            label.className = 'folder-opt';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = rule.scope.folderIds.includes(folder.id);
            cb.disabled = owned || host.locked;
            cb.addEventListener('change', () => {
                if (rule.scope.kind !== 'folders') return;
                const ids = new Set(rule.scope.folderIds);
                if (cb.checked) ids.add(folder.id);
                else ids.delete(folder.id);
                rule.scope = { kind: 'folders', folderIds: [...ids] };
                host.persist([...host.rules]);
            });
            label.append(cb, document.createTextNode(folder.title || folder.id));
            grid.appendChild(label);
        }
        fieldset.appendChild(grid);
    }
    return fieldset;
}

function previewBox(host: RuleListHost, rule: MuteRule): HTMLElement {
    const box = document.createElement('div');
    box.className = 'preview';
    if (!rule.terms.some((term) => term.trim())) {
        box.appendChild(text('Add a term to preview matches.'));
        return box;
    }
    if (!host.articles.length) {
        box.appendChild(text('No recent articles loaded for preview.'));
        return box;
    }
    const preview = previewMutedArticles(host.articles, rule, host.folderLookup());
    box.appendChild(text(`Would hide ${preview.hidden} of ${preview.total} recent articles.`));
    if (preview.samples.length) {
        const list = document.createElement('ul');
        list.className = 'preview-list';
        for (const sample of preview.samples) {
            const item = document.createElement('li');
            item.textContent = sample;
            list.appendChild(item);
        }
        box.appendChild(list);
    }
    return box;
}
