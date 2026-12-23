import { append, el } from './source-list-dom';
import type { SourceListRenderHost } from './source-list-render';
import type { Beat } from '../../../services/beats/beats';
import { attachScrollArrows } from '../../scroll-arrows';

function beatTuningControls(host: SourceListRenderHost, beat: Beat): HTMLElement {
    const bar = el('div', 'beat-tuning');
    const todaySelect = document.createElement('select');
    todaySelect.setAttribute('aria-label', 'Today articles per folder for this beat');
    const todayOptions: Array<[string, string]> = [
        ['', 'Today: inherit'],
        ['3', 'Today: 3/folder'],
        ['5', 'Today: 5/folder'],
        ['10', 'Today: 10/folder'],
    ];
    for (const [value, label] of todayOptions) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        todaySelect.append(option);
    }
    todaySelect.value = beat.todayPerFolder?.toString() ?? '';
    todaySelect.addEventListener('change', () => {
        host.onBeatTodayPerFolder(todaySelect.value ? Number(todaySelect.value) : undefined);
    });
    const strictSelect = document.createElement('select');
    strictSelect.setAttribute('aria-label', 'Interesting strictness for this beat');
    const strictOptions: Array<[string, string]> = [
        ['', 'Interesting: inherit'],
        ['25', 'Loose'],
        ['50', 'Standard'],
        ['75', 'Strict'],
        ['100', 'Very strict'],
    ];
    for (const [value, label] of strictOptions) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        strictSelect.append(option);
    }
    strictSelect.value = beat.interestingStrictness?.toString() ?? '';
    strictSelect.addEventListener('change', () => {
        host.onBeatStrictness(strictSelect.value ? Number(strictSelect.value) : undefined);
    });
    append(bar, todaySelect, strictSelect);
    return bar;
}

export function renderBeatBox(host: SourceListRenderHost): HTMLElement {
    const box = el('div', 'beat-box');
    const open = host.collapsed['__beats__'] === true;
    const active = host.beats.find((beat) => beat.id === host.activeBeatId);
    const toggle = el('button', 'beat-toggle', `${open ? '▾' : '▸'} Beats${active ? `: ${active.name}` : ''}`);
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-controls', 'beat-box-body');
    toggle.title = open ? 'Hide beat workspaces' : 'Show beat workspaces';
    toggle.addEventListener('click', () => host.toggleBeatsSection());
    append(box, toggle);
    if (!open) return box;
    const body = el('div', 'beat-body');
    body.id = 'beat-box-body';
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Beat workspace');
    const allOption = document.createElement('option');
    allOption.value = '';
    allOption.textContent = 'All folders';
    select.append(allOption);
    for (const beat of host.beats) {
        const option = document.createElement('option');
        option.value = beat.id;
        option.textContent = beat.name;
        select.append(option);
    }
    select.value = host.activeBeatId ?? '';
    select.addEventListener('change', () => host.onBeatSelect(select.value || null));
    const createButton = el('button', 'beat-btn', 'New');
    createButton.title = 'New beat workspace';
    createButton.addEventListener('click', () => host.onBeatCreate());
    const renameButton = el('button', 'beat-btn', 'Rename');
    renameButton.title = 'Rename beat';
    renameButton.disabled = host.activeBeatId === null;
    renameButton.addEventListener('click', () => host.onBeatRename());
    const deleteButton = el('button', 'beat-btn', 'Delete');
    deleteButton.title = 'Delete beat';
    deleteButton.disabled = host.activeBeatId === null;
    deleteButton.addEventListener('click', () => host.onBeatDelete());
    const controls = el('div', 'beat-controls scroll-row');
    append(controls, select, createButton, renameButton, deleteButton);
    const scroll = attachScrollArrows(controls);
    append(body, scroll.left, controls, scroll.right);
    if (active) append(body, beatTuningControls(host, active));
    box.appendChild(body);
    return box;
}
