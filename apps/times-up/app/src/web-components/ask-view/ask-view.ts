import type { AskResult, Board, Feed, Folder } from '../../packages/core/types';
import { articleDetailApi, boardsApi, libraryApi } from '../../services/api';
import { type AskScopeKind, buildAskRequest, syncedScopeId } from '../../services/ask';
import { type AskAnswer, runAsk } from '../../services/local-ask/ask-answer';
import styles from './ask-view.css?inline';
import { renderAskAnswer } from './ask-view-answer';

const PERCENT = 100;

const SCOPE_KINDS: Array<{ kind: AskScopeKind; label: string }> = [
    { kind: 'all', label: 'Everything' },
    { kind: 'folder', label: 'Folder' },
    { kind: 'feed', label: 'Feed' },
    { kind: 'board', label: 'Board' },
];

/**
 * Ask-your-feeds (N3): scoped question over the reader's own library.
 * With Chrome's on-device model the answer is generated locally from numbered
 * sources and cites them; the server path returns cited verbatim excerpts.
 * Opening a cited row loads the exact article in the article panel.
 */
export class AskView extends HTMLElement {
    private root: HTMLDivElement | null = null;
    private folders: Folder[] = [];
    private feeds: Feed[] = [];
    private boards: Board[] = [];
    private results: AskResult[] | null = null;
    private answer: AskAnswer | null = null;
    private guidance: string | null = null;
    private loading = false;
    private error: string | null = null;
    private question = '';
    private scopeKind: AskScopeKind = 'all';
    private scopeId = '';
    private fromDate = '';
    private toDate = '';
    private optionsGeneration = 0;
    private searchGeneration = 0;
    private openGeneration = 0;

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.loadOptions();
    }

    private node<K extends keyof HTMLElementTagNameMap>(
        tag: K,
        className?: string,
        text?: string,
    ): HTMLElementTagNameMap[K] {
        const created = document.createElement(tag);
        if (className) created.className = className;
        if (text !== undefined) created.textContent = text;
        return created;
    }

    private async loadOptions() {
        const generation = ++this.optionsGeneration;
        this.paint();
        try {
            const [library, feedData, boards] = await Promise.all([
                libraryApi.folders().catch(() => ({ folders: [] as Folder[] })),
                libraryApi.feeds().catch(() => ({ feeds: [] as Feed[] })),
                boardsApi.list().catch(() => [] as Board[]),
            ]);
            if (!this.isConnected || generation !== this.optionsGeneration) return;
            this.folders = library.folders ?? [];
            this.feeds = feedData.feeds ?? [];
            this.boards = boards ?? [];
        } catch {
            this.folders = [];
            this.feeds = [];
            this.boards = [];
        }
        if (this.isConnected && generation === this.optionsGeneration) this.paint();
    }

    ask(question: string): void {
        this.question = question;
        void this.submit();
    }

    private async submit() {
        const build = buildAskRequest(this.question, this.scopeKind, this.scopeId, this.fromDate, this.toDate);
        if ('error' in build) {
            this.error = build.error;
            this.results = null;
            this.answer = null;
            this.guidance = null;
            this.paint();
            return;
        }
        const generation = ++this.searchGeneration;
        this.loading = true;
        this.error = null;
        this.answer = null;
        this.guidance = null;
        this.results = null;
        this.paint();
        try {
            const outcome = await runAsk(build.request);
            if (!this.isConnected || generation !== this.searchGeneration) return;
            if (outcome.kind === 'answer') this.answer = outcome.answer;
            else if (outcome.kind === 'results') this.results = outcome.results;
            else this.guidance = outcome.message;
        } catch {
            if (!this.isConnected || generation !== this.searchGeneration) return;
            this.error = 'Ask failed. Try again.';
            this.results = null;
        }
        this.loading = false;
        this.paint();
    }

    private async openResult(result: AskResult) {
        const generation = ++this.openGeneration;
        try {
            const article = await articleDetailApi.byId(result.articleId);
            if (!this.isConnected || generation !== this.openGeneration) return;
            this.dispatchEvent(
                new CustomEvent('open-article', {
                    detail: { article, index: 0, items: [article] },
                    bubbles: true,
                    composed: true,
                }),
            );
        } catch {
            if (!this.isConnected || generation !== this.openGeneration) return;
            this.error = 'Could not open that article.';
            this.paint();
        }
    }

    private scopeOptions(): Array<{ id: string; title: string }> {
        if (this.scopeKind === 'folder') return this.folders.map((folder) => ({ id: folder.id, title: folder.title }));
        if (this.scopeKind === 'feed') return this.feeds.map((feed) => ({ id: feed.id, title: feed.title }));
        if (this.scopeKind === 'board') return this.boards.map((board) => ({ id: board.id, title: board.title }));
        return [];
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = this.node('div', 'toolbar');
        toolbar.appendChild(this.node('h2', undefined, 'Ask your feeds'));
        this.root.appendChild(toolbar);
        this.scopeId = syncedScopeId(
            this.scopeKind,
            this.scopeId,
            this.scopeOptions().map((option) => option.id),
        );
        this.root.appendChild(this.buildForm());
        if (this.error) this.root.appendChild(this.node('p', 'error', this.error));
        const body = this.node('div', 'body');
        body.tabIndex = 0;
        body.setAttribute('aria-live', 'polite');
        body.appendChild(this.buildResults());
        this.root.appendChild(body);
    }

    private buildForm(): HTMLElement {
        const form = this.node('form', 'form');
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            void this.submit();
        });
        const questionField = this.node('label', 'field');
        questionField.htmlFor = 'ask-question';
        questionField.appendChild(this.node('span', undefined, 'Question'));
        const questionInput = this.node('input');
        questionInput.id = 'ask-question';
        questionInput.type = 'text';
        questionInput.value = this.question;
        questionInput.placeholder = 'What did my feeds say about grid storage?';
        questionInput.addEventListener('input', () => {
            this.question = questionInput.value;
        });
        questionField.appendChild(questionInput);
        form.appendChild(questionField);
        const controls = this.node('div', 'controls');
        controls.appendChild(this.scopeKindField());
        if (this.scopeKind !== 'all') controls.appendChild(this.scopeIdField());
        controls.appendChild(
            this.dateField('From date', 'ask-from', this.fromDate, (value) => {
                this.fromDate = value;
            }),
        );
        controls.appendChild(
            this.dateField('To date', 'ask-to', this.toDate, (value) => {
                this.toDate = value;
            }),
        );
        const askButton = this.node('button', undefined, this.loading ? 'Asking…' : 'Ask');
        askButton.type = 'submit';
        askButton.disabled = this.loading;
        controls.appendChild(askButton);
        form.appendChild(controls);
        return form;
    }

    private scopeKindField(): HTMLElement {
        const field = this.node('label', 'field');
        field.htmlFor = 'ask-scope-kind';
        field.appendChild(this.node('span', undefined, 'Search in'));
        const select = this.node('select');
        select.id = 'ask-scope-kind';
        for (const option of SCOPE_KINDS) {
            const item = this.node('option', undefined, option.label);
            item.value = option.kind;
            item.selected = option.kind === this.scopeKind;
            select.appendChild(item);
        }
        select.addEventListener('change', () => {
            this.scopeKind = select.value as AskScopeKind;
            this.scopeId = '';
            this.paint();
        });
        field.appendChild(select);
        return field;
    }

    private scopeIdField(): HTMLElement {
        const field = this.node('label', 'field');
        field.htmlFor = 'ask-scope-id';
        field.appendChild(
            this.node(
                'span',
                undefined,
                this.scopeKind === 'folder' ? 'Folder' : this.scopeKind === 'feed' ? 'Feed' : 'Board',
            ),
        );
        const select = this.node('select');
        select.id = 'ask-scope-id';
        select.value = this.scopeId;
        select.addEventListener('change', () => {
            this.scopeId = select.value;
        });
        for (const option of this.scopeOptions()) {
            const item = this.node('option', undefined, option.title);
            item.value = option.id;
            item.selected = option.id === this.scopeId;
            select.appendChild(item);
        }
        field.appendChild(select);
        return field;
    }

    private dateField(label: string, id: string, value: string, onChange: (value: string) => void): HTMLElement {
        const field = this.node('label', 'field');
        field.htmlFor = id;
        field.appendChild(this.node('span', undefined, label));
        const input = this.node('input');
        input.id = id;
        input.type = 'date';
        input.value = value;
        input.addEventListener('input', () => onChange(input.value));
        field.appendChild(input);
        return field;
    }

    private buildResults(): HTMLElement {
        if (this.loading) return this.node('div', 'empty', 'Searching your feeds…');
        if (this.answer) return renderAskAnswer(this.answer);
        if (this.guidance) return this.node('div', 'empty', this.guidance);
        if (!this.results)
            return this.node(
                'div',
                'empty',
                'Ask a question to search your own feeds. Answers cite the exact rows they came from.',
            );
        if (this.results.length === 0)
            return this.node('div', 'empty', 'No cited rows found for that question in this scope.');
        const list = this.node('ul', 'list');
        for (const result of this.results) list.appendChild(this.resultRow(result));
        return list;
    }

    private resultRow(result: AskResult): HTMLElement {
        const item = this.node('li', 'result');
        const open = this.node('button', 'result-title', result.title);
        open.type = 'button';
        open.setAttribute('aria-label', `Open: ${result.title}`);
        open.addEventListener('click', () => void this.openResult(result));
        item.appendChild(open);
        const metaParts: string[] = [];
        if (result.feedTitle) metaParts.push(result.feedTitle);
        if (result.publishedAt) metaParts.push(new Date(result.publishedAt).toLocaleDateString());
        metaParts.push(`${Math.round(result.score * PERCENT)}% match`);
        item.appendChild(this.node('p', 'meta', metaParts.join(' · ')));
        item.appendChild(this.node('p', 'text', result.text));
        return item;
    }
}

customElements.define('ask-view', AskView);
