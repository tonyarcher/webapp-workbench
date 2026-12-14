import { ClipElement } from '../element';
import { append, element as make } from '../dom';
import { parseLinkList } from '../../services/parse-list';
import type { ParseResult, SkippedLink } from '../../types';
import styles from './import-view.css?inline';

export class ImportView extends ClipElement {
    static override styles = styles;

    private _text = '';
    private _result: ParseResult | null = null;
    private rendered = false;
    private renderedResult: ParseResult | null = null;
    private textarea!: HTMLTextAreaElement;
    private summary!: HTMLParagraphElement;
    private skipped!: HTMLDivElement;
    private startButton!: HTMLButtonElement;

    get text(): string {
        return this._text;
    }
    set text(next: string) {
        if (this._text === next) return;
        const old = this._text;
        this._text = next;
        this.invalidate('text', old);
    }

    get result(): ParseResult | null {
        return this._result;
    }
    set result(next: ParseResult | null) {
        if (this._result === next) return;
        const old = this._result;
        this._result = next;
        this.invalidate('result', old);
    }

    private readonly onTextInput = (event: Event): void => {
        this.text = (event.target as HTMLTextAreaElement).value;
        this.result = null;
    };

    private readonly onFileChange = (event: Event): void => {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;
        void file
            .text()
            .then((text) => {
                this.text = text;
                this.result = null;
                this.parse();
            })
            .catch(() => {});
    };

    private readonly onLoad = (): void => {
        this.parse();
    };

    private readonly onStart = (): void => {
        this.emitImportParsed();
    };

    private parse(): void {
        this.result = parseLinkList(this._text);
    }

    private emitImportParsed(): void {
        const result = this._result;
        if (!result || result.items.length === 0) return;
        this.dispatchEvent(new CustomEvent('import-parsed', { detail: result, bubbles: true, composed: true }));
    }

    protected override render(): void {
        if (!this.rendered) {
            this.build();
            this.rendered = true;
        }
        this.sync();
    }

    private build(): void {
        const container = make('div', 'import');
        const title = make('h1', 'title', 'Clipstack');
        const titleLink = make('a', 'title-link');
        titleLink.href = './';
        titleLink.append(title);
        const help = make(
            'p',
            'help',
            'Paste TikTok or Instagram links, or drop a .txt / .csv / .json — including a TikTok Like List or an Instagram data-export JSON.',
        );

        const file = make('input', 'file-input');
        file.type = 'file';
        file.accept = '.txt,.csv,.json,text/plain,text/csv,application/json';
        file.setAttribute('aria-label', 'List file');
        file.addEventListener('change', this.onFileChange);

        const textarea = make('textarea', 'paste');
        textarea.placeholder = 'https://www.tiktok.com/@user/video/1234567890';
        textarea.setAttribute('aria-label', 'Paste links');
        textarea.addEventListener('input', this.onTextInput);

        const actions = make('div', 'actions');
        const load = make('button', 'load-button', 'Load list');
        load.addEventListener('click', this.onLoad);
        const start = make('button', 'start-button');
        start.addEventListener('click', this.onStart);
        actions.append(load, start);

        const summary = make('p', 'summary');
        const skipped = make('div', 'skipped');
        skipped.hidden = true;
        append(container, titleLink, help, file, textarea, actions, summary, skipped);

        this.textarea = textarea;
        this.startButton = start;
        this.summary = summary;
        this.skipped = skipped;
        this.setContent(container);
    }

    private sync(): void {
        // `document.activeElement` is the host when focus is inside a shadow
        // root; compare against the root's active element instead.
        if (this.root.activeElement !== this.textarea && this.textarea.value !== this._text) {
            this.textarea.value = this._text;
        }
        const result = this._result;
        const playable = result?.items.length ?? 0;
        const skipped = result?.skipped.length ?? 0;

        this.startButton.hidden = playable === 0;
        this.startButton.textContent = `Start watching (${playable})`;
        this.summary.hidden = !result;
        this.summary.textContent = result ? `${playable} playable, ${skipped} skipped` : '';

        if (result !== this.renderedResult) {
            this.renderedResult = result;
            this.renderSkipped(result?.skipped ?? []);
        }
    }

    private renderSkipped(skipped: SkippedLink[]): void {
        this.skipped.replaceChildren();
        if (skipped.length === 0) {
            this.skipped.hidden = true;
            return;
        }
        this.skipped.hidden = false;
        const title = make('p', 'skipped-title', `${skipped.length} skipped`);
        const list = make('ul', 'skipped-list');
        for (const entry of skipped) {
            const row = make('li', 'skipped-item');
            append(row, make('span', 'skipped-reason', entry.reason), make('span', 'skipped-url', entry.url));
            list.appendChild(row);
        }
        const hint = make('p', 'skipped-hint', 'Short links need the full /@user/video/{id} URL to play.');
        append(this.skipped, title, list, hint);
    }
}

customElements.define('cs-import-view', ImportView);

declare global {
    interface HTMLElementTagNameMap {
        'cs-import-view': ImportView;
    }
}
