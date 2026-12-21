import type { Folder } from '../../packages/core/types';
import type { MuteRule } from '../../services/filters/mute-rules';
import {
    applyBundleRule,
    applyBundlesPreferences,
    createBundleId,
    removeBundleRule,
    type BundleKeyword,
    type BundleVolume,
    type KeywordBundle,
} from '../../services/filters/keyword-bundles';
import { field, selectField } from './form-fields';

/**
 * The bundle editor is a stateless DOM builder over the mute-filters view's
 * state: every change edits a copied bundle list, then hands it back through
 * the callbacks, which persist locally and re-expand bundles into the
 * server-synced mute rules.
 */
export interface BundleEditorState {
    bundles: KeywordBundle[];
    rules: MuteRule[];
    folders: Folder[];
    busy: boolean;
    saveBundles(next: KeywordBundle[]): void;
    persistRules(next: MuteRule[]): void;
}

const VOLUME_OPTIONS: readonly { value: BundleVolume; label: string }[] = [
    { value: 'mute', label: 'Mute' },
    { value: 'less', label: 'Show less' },
    { value: 'more', label: 'Show more' },
];

const SCOPE_OPTIONS: readonly { value: string; label: string }[] = [
    { value: 'all', label: 'Global (all folders)' },
    { value: 'folders', label: 'Selected folders' },
];

/** Save the bundle list, re-expand every bundle into rules, sync, apply prefs. */
function commit(state: BundleEditorState, next: KeywordBundle[]): void {
    state.saveBundles(next);
    let rules = state.rules;
    for (const bundle of next) rules = applyBundleRule(rules, bundle);
    state.persistRules(rules);
    applyBundlesPreferences(next);
}

function patchBundle(state: BundleEditorState, index: number, patch: Partial<KeywordBundle>): void {
    const next = state.bundles.map((bundle, i) => (i === index ? { ...bundle, ...patch } : bundle));
    commit(state, next);
}

function patchKeyword(
    state: BundleEditorState,
    bundleIndex: number,
    keywordIndex: number,
    patch: Partial<BundleKeyword>,
): void {
    const bundle = state.bundles[bundleIndex];
    if (!bundle) return;
    const keywords = bundle.keywords.map((keyword, i) => (i === keywordIndex ? { ...keyword, ...patch } : keyword));
    patchBundle(state, bundleIndex, { keywords });
}

export function addBundle(state: BundleEditorState): void {
    const bundle: KeywordBundle = {
        id: createBundleId(),
        name: '',
        scope: { kind: 'all' },
        keywords: [{ key: '', volume: 'mute' }],
    };
    commit(state, [...state.bundles, bundle]);
}

export function deleteBundle(state: BundleEditorState, index: number): void {
    const removed = state.bundles[index];
    if (!removed) return;
    const next = state.bundles.filter((_, i) => i !== index);
    state.saveBundles(next);
    // Promotion keywords already written stay: the bundle records no original
    // value to restore, and the reader may have tuned them by hand since.
    state.persistRules(removeBundleRule(state.rules, removed.id));
}

function addKeyword(state: BundleEditorState, bundleIndex: number): void {
    const bundle = state.bundles[bundleIndex];
    if (!bundle) return;
    patchBundle(state, bundleIndex, { keywords: [...bundle.keywords, { key: '', volume: 'mute' }] });
}

function removeKeyword(state: BundleEditorState, bundleIndex: number, keywordIndex: number): void {
    const bundle = state.bundles[bundleIndex];
    if (!bundle) return;
    patchBundle(state, bundleIndex, { keywords: bundle.keywords.filter((_, i) => i !== keywordIndex) });
}

function keywordRow(
    state: BundleEditorState,
    bundleIndex: number,
    keywordIndex: number,
    keyword: BundleKeyword,
): HTMLLIElement {
    const row = document.createElement('li');
    row.className = 'keyword-row';

    const keyField = field('Keyword');
    const input = document.createElement('input');
    input.type = 'text';
    input.value = keyword.key;
    input.placeholder = 'keyword';
    input.disabled = state.busy;
    input.setAttribute('data-bundle-keyword', '');
    input.addEventListener('change', () => patchKeyword(state, bundleIndex, keywordIndex, { key: input.value }));
    keyField.appendChild(input);
    row.appendChild(keyField);

    const volumeField = selectField(
        'Volume',
        VOLUME_OPTIONS,
        keyword.volume,
        (value) => patchKeyword(state, bundleIndex, keywordIndex, { volume: value as BundleVolume }),
        state.busy,
    );
    volumeField.querySelector('select')?.setAttribute('data-bundle-volume', '');
    row.appendChild(volumeField);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn danger';
    remove.textContent = 'Remove';
    remove.disabled = state.busy;
    remove.setAttribute('data-bundle-remove-keyword', '');
    remove.setAttribute('aria-label', `Remove keyword ${keyword.key || '(empty)'}`);
    remove.addEventListener('click', () => removeKeyword(state, bundleIndex, keywordIndex));
    row.appendChild(remove);
    return row;
}

function folderPicker(state: BundleEditorState, bundleIndex: number, bundle: KeywordBundle): HTMLElement {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'folder-picker';
    const legend = document.createElement('legend');
    legend.textContent = 'Folders';
    fieldset.appendChild(legend);
    if (!state.folders.length) {
        const empty = document.createElement('p');
        empty.className = 'hint';
        empty.textContent = 'No folders available.';
        fieldset.appendChild(empty);
        return fieldset;
    }
    const grid = document.createElement('div');
    grid.className = 'folder-grid';
    const selected = bundle.scope.kind === 'folders' ? bundle.scope.folderIds : [];
    for (const folder of state.folders) {
        const label = document.createElement('label');
        label.className = 'folder-opt';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = selected.includes(folder.id);
        cb.disabled = state.busy;
        cb.setAttribute('data-bundle-folder', '');
        cb.addEventListener('change', () => {
            const ids = new Set(selected);
            if (cb.checked) ids.add(folder.id);
            else ids.delete(folder.id);
            patchBundle(state, bundleIndex, { scope: { kind: 'folders', folderIds: [...ids] } });
        });
        label.append(cb, document.createTextNode(folder.title || folder.id));
        grid.appendChild(label);
    }
    fieldset.appendChild(grid);
    return fieldset;
}

function bundleRow(state: BundleEditorState, bundle: KeywordBundle, index: number): HTMLLIElement {
    const item = document.createElement('li');
    item.className = 'bundle';

    const nameField = field('Bundle name');
    const name = document.createElement('input');
    name.type = 'text';
    name.value = bundle.name;
    name.placeholder = 'e.g. Tech noise';
    name.disabled = state.busy;
    name.setAttribute('data-bundle-name', '');
    name.addEventListener('change', () => patchBundle(state, index, { name: name.value }));
    nameField.appendChild(name);
    item.appendChild(nameField);

    const scopeRow = document.createElement('div');
    scopeRow.className = 'row';
    scopeRow.appendChild(
        selectField(
            'Applies to',
            SCOPE_OPTIONS,
            bundle.scope.kind,
            (value) =>
                patchBundle(state, index, {
                    scope:
                        value === 'folders'
                            ? {
                                  kind: 'folders',
                                  folderIds: bundle.scope.kind === 'folders' ? [...bundle.scope.folderIds] : [],
                              }
                            : { kind: 'all' },
                }),
            state.busy,
        ),
    );
    item.appendChild(scopeRow);

    if (bundle.scope.kind === 'folders') item.appendChild(folderPicker(state, index, bundle));

    if (bundle.scope.kind === 'folders' && bundle.scope.folderIds.length === 0) {
        const pending = document.createElement('p');
        pending.className = 'hint';
        pending.textContent = 'Not applied yet — pick at least one folder.';
        item.appendChild(pending);
    }

    const keywords = document.createElement('ul');
    keywords.className = 'keyword-list';
    keywords.setAttribute('data-bundle-keywords', '');
    bundle.keywords.forEach((keyword, keywordIndex) => {
        keywords.appendChild(keywordRow(state, index, keywordIndex, keyword));
    });
    item.appendChild(keywords);

    const actions = document.createElement('div');
    actions.className = 'bundle-actions';
    const addKeywordBtn = document.createElement('button');
    addKeywordBtn.type = 'button';
    addKeywordBtn.className = 'btn';
    addKeywordBtn.textContent = 'Add keyword';
    addKeywordBtn.disabled = state.busy;
    addKeywordBtn.setAttribute('data-bundle-add-keyword', '');
    addKeywordBtn.addEventListener('click', () => addKeyword(state, index));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn danger';
    del.textContent = 'Delete bundle';
    del.disabled = state.busy;
    del.setAttribute('data-bundle-delete', '');
    del.addEventListener('click', () => deleteBundle(state, index));
    actions.append(addKeywordBtn, del);
    item.appendChild(actions);
    return item;
}

export function buildBundleEditor(state: BundleEditorState): HTMLElement {
    const section = document.createElement('section');
    section.className = 'panel bundles';
    section.setAttribute('data-setting', 'bundles');

    const heading = document.createElement('h3');
    heading.textContent = 'Keyword bundles';
    section.appendChild(heading);

    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent =
        'A bundle groups keywords you mute or promote, applied globally or to folders you pick. ' +
        'Saving writes mute keywords to your mute rules and promotion keywords to your keyword preferences. ' +
        'Deleting a bundle removes its mute rule; keyword preferences it already saved stay.';
    section.appendChild(hint);

    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn';
    add.textContent = 'Add bundle';
    add.disabled = state.busy;
    add.setAttribute('data-setting', 'add-bundle');
    add.addEventListener('click', () => addBundle(state));
    section.appendChild(add);

    if (!state.bundles.length) {
        const empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = 'No bundles yet.';
        section.appendChild(empty);
        return section;
    }

    const list = document.createElement('ul');
    list.className = 'bundle-list';
    state.bundles.forEach((bundle, index) => list.appendChild(bundleRow(state, bundle, index)));
    section.appendChild(list);
    return section;
}
