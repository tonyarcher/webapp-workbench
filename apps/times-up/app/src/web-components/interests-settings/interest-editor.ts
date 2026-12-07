import { type InterestJson, type InterestSourceJson } from '../../services/api/system/api-interests';
import styles from './interest-editor.css?inline';
import { interestsApi } from '../../services/api/system/api-interests';

const KINDS = ['TOPIC', 'ENTITY', 'PLACE', 'SOURCE'] as const;

interface Draft {
    id: string;
    label: string;
    weight: string;
    kind: string;
    targetId: string;
    enabled: boolean;
}

function node<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

export class InterestEditor extends HTMLElement {
    private interests: InterestJson[] = [];
    private sources = new Map<string, InterestSourceJson>();
    private draft: Draft | null = null;
    private newLabel = '';
    private newKind = 'TOPIC';
    private busy = false;
    private status = '';
    private root: HTMLDivElement | null = null;

    connectedCallback(): void {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        const root = node('div');
        shadow.append(style, root);
        this.root = root;
        void this.load();
    }

    private async load(): Promise<void> {
        try {
            const [interests, sources] = await Promise.all([
                interestsApi.list(),
                interestsApi.sources().catch(() => []),
            ]);
            if (!this.isConnected) return;
            this.interests = interests;
            this.sources = new Map(sources.map((source) => [source.key, source]));
            this.status = '';
        } catch {
            if (!this.isConnected) return;
            this.status = 'Failed to load interests.';
        }
        this.paint();
    }

    private startEdit(interest: InterestJson): void {
        this.draft = {
            id: interest.id,
            label: interest.label,
            weight: interest.weight.toFixed(2),
            kind: interest.kind,
            targetId: '',
            enabled: interest.enabled,
        };
        this.paint();
    }

    private updateDraft(key: keyof Draft, value: string): void {
        if (this.draft) this.draft = { ...this.draft, [key]: value };
    }

    private async save(): Promise<void> {
        const draft = this.draft;
        if (!draft) return;
        const weight = Number(draft.weight);
        if (!draft.label.trim() || !Number.isFinite(weight)) {
            this.status = 'Label and finite weight are required.';
            this.paint();
            return;
        }
        await this.run(async () => {
            await interestsApi.edit(draft.id, {
                label: draft.label.trim(),
                weight,
                kind: draft.kind,
                enabled: draft.enabled,
            });
            this.draft = null;
            this.status = 'Interest saved.';
            await this.load();
        });
    }

    private async toggle(interest: InterestJson, enabled: boolean): Promise<void> {
        await this.run(async () => {
            await interestsApi.edit(interest.id, { enabled });
            await this.load();
        });
    }

    private async add(): Promise<void> {
        if (!this.newLabel.trim()) return;
        await this.run(async () => {
            await interestsApi.add(this.newKind, this.newLabel.trim());
            this.newLabel = '';
            this.status = 'Interest added.';
            await this.load();
        });
    }

    private async forget(interest: InterestJson): Promise<void> {
        const reason = window.prompt('Why are you forgetting this interest?');
        if (!reason?.trim()) return;
        await this.run(async () => {
            await interestsApi.forget(interest.id, reason.trim());
            this.draft = null;
            this.status = 'Interest forgotten.';
            await this.load();
        });
    }

    private async merge(): Promise<void> {
        const draft = this.draft;
        if (!draft?.targetId) return;
        await this.run(async () => {
            await interestsApi.merge(draft.id, draft.targetId);
            this.draft = null;
            this.status = 'Interests merged.';
            await this.load();
        });
    }

    private async run(work: () => Promise<void>): Promise<void> {
        this.busy = true;
        this.status = '';
        this.paint();
        try {
            await work();
        } catch (err) {
            if (!this.isConnected) return;
            this.status = err instanceof Error ? err.message : 'Interest update failed.';
        } finally {
            this.busy = false;
            if (this.isConnected) this.paint();
        }
    }

    private sourceStatus(interest: InterestJson): string {
        if (interest.kind !== 'SOURCE') return interest.origin;
        const source = this.sources.get(interest.key);
        if (source?.skippedAt) return 'Candidate skipped';
        return source?.feedId ? 'Feed linked' : source?.resolved ? 'Publisher resolved' : 'Source unresolved';
    }

    private paint(): void {
        if (!this.root) return;
        this.root.replaceChildren();
        if (this.status) {
            const status = node('p', 'status', this.status);
            status.setAttribute('role', 'status');
            this.root.appendChild(status);
        }
        this.root.appendChild(node('h4', undefined, `Your interests (${this.interests.length})`));
        this.root.appendChild(this.addForm());
        for (const interest of this.interests) this.root.appendChild(this.row(interest));
    }

    private addForm(): HTMLElement {
        const form = node('form', 'fields');
        const label = node('label', 'field', 'New interest');
        const input = node('input');
        input.value = this.newLabel;
        input.addEventListener('input', () => (this.newLabel = input.value));
        label.appendChild(input);
        const kindLabel = node('label', 'field', 'Kind');
        const select = node('select');
        for (const kind of KINDS) {
            const option = node('option', undefined, kind);
            option.value = kind;
            select.appendChild(option);
        }
        select.value = this.newKind;
        select.addEventListener('change', () => (this.newKind = select.value));
        kindLabel.appendChild(select);
        const add = node('button', undefined, 'Add');
        add.type = 'submit';
        add.disabled = this.busy;
        form.append(label, kindLabel, add);
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            void this.add();
        });
        return form;
    }

    private row(interest: InterestJson): HTMLElement {
        const row = node('div', 'row');
        const summary = node('div', 'summary');
        const enabled = node('label');
        const checkbox = node('input');
        checkbox.type = 'checkbox';
        checkbox.checked = interest.enabled;
        checkbox.disabled = this.busy;
        checkbox.addEventListener('change', () => void this.toggle(interest, checkbox.checked));
        enabled.append(checkbox, document.createTextNode(interest.label));
        const meta = node(
            'span',
            'meta',
            `${interest.kind} · ${interest.weight.toFixed(2)} · ${this.sourceStatus(interest)}`,
        );
        const edit = node('button', undefined, 'Edit');
        edit.type = 'button';
        edit.disabled = this.busy;
        edit.addEventListener('click', () => this.startEdit(interest));
        summary.append(enabled, meta, edit);
        row.appendChild(summary);
        const editor = this.editor(interest);
        if (editor) row.appendChild(editor);
        return row;
    }

    private editor(interest: InterestJson): HTMLElement | null {
        const draft = this.draft;
        if (!draft || draft.id !== interest.id) return null;
        const box = node('div', 'editor');
        const fields = node('div', 'fields');
        const label = node('label', 'field', 'Label');
        const labelInput = node('input');
        labelInput.value = draft.label;
        labelInput.addEventListener('input', () => this.updateDraft('label', labelInput.value));
        label.appendChild(labelInput);
        const weight = node('label', 'field', 'Weight');
        const weightInput = node('input');
        weightInput.type = 'number';
        weightInput.min = '0.01';
        weightInput.max = '10';
        weightInput.step = '0.01';
        weightInput.value = draft.weight;
        weightInput.addEventListener('input', () => this.updateDraft('weight', weightInput.value));
        weight.appendChild(weightInput);
        const kind = node('label', 'field', 'Kind');
        const kindSelect = node('select');
        for (const value of KINDS) {
            const option = node('option', undefined, value);
            option.value = value;
            kindSelect.appendChild(option);
        }
        kindSelect.value = draft.kind;
        kindSelect.addEventListener('change', () => {
            this.updateDraft('kind', kindSelect.value);
            this.updateDraft('targetId', '');
            this.paint();
        });
        kind.appendChild(kindSelect);
        const merge = node('label', 'field', 'Merge into');
        const targetSelect = node('select');
        const choose = node('option', undefined, 'Choose duplicate');
        choose.value = '';
        targetSelect.appendChild(choose);
        for (const target of this.interests.filter((item) => item.id !== interest.id && item.kind === draft.kind)) {
            const option = node('option', undefined, target.label);
            option.value = target.id;
            targetSelect.appendChild(option);
        }
        targetSelect.value = draft.targetId;
        targetSelect.addEventListener('change', () => {
            this.updateDraft('targetId', targetSelect.value);
            this.paint();
        });
        merge.appendChild(targetSelect);
        fields.append(label, weight, kind, merge);
        const actions = node('div', 'actions');
        const save = node('button', undefined, 'Save');
        save.type = 'button';
        save.disabled = this.busy;
        save.addEventListener('click', () => void this.save());
        const mergeButton = node('button', undefined, 'Merge');
        mergeButton.type = 'button';
        mergeButton.disabled = this.busy || !draft.targetId;
        mergeButton.addEventListener('click', () => void this.merge());
        const forget = node('button', undefined, 'Forget');
        forget.type = 'button';
        forget.disabled = this.busy;
        forget.addEventListener('click', () => void this.forget(interest));
        actions.append(save, mergeButton, forget);
        box.append(fields, actions);
        return box;
    }
}

customElements.define('interest-editor', InterestEditor);

declare global {
    interface HTMLElementTagNameMap {
        'interest-editor': InterestEditor;
    }
}
