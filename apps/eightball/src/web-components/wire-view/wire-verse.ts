// Lazy Sloup Verse: generated on idle from the first loaded feed items by
// the built-in browser LLM (browser-llm). Hidden when no model is available.
import { browserAiStatus, runBrowserPrompt } from 'browser-llm';
import { cleanVerse, VERSE_SYSTEM_PROMPT, versePrompt } from '../../services/wire/wire-verse-prompt';
import type { CanonicalItem } from '../../types';
import { append, element as make, VanillaElement } from '../vanilla-element';
import styles from './wire-verse.css?inline';

const DEFAULT_IDLE_DELAY_MS = 1200;
const MAX_VERSE_LENGTH = 900;

export class WireVerse extends VanillaElement {
    static override styles = { cssText: styles };

    /** Test seam: LLM runner (defaults to runBrowserPrompt). */
    generate: ((prompt: string, system: string) => Promise<string>) | null = null;
    /** Test seam: availability probe. */
    statusProbe: (() => Promise<string>) | null = null;
    /** Test seam: idle delay in ms (0 = immediate). */
    idleDelay = DEFAULT_IDLE_DELAY_MS;

    private items: CanonicalItem[] = [];
    private rendered = false;
    private root!: HTMLDivElement;
    private bodyEl!: HTMLPreElement;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private generation = 0;
    private done = false;

    set sources(next: CanonicalItem[]) {
        if (next.length === 0 || this.done) return;
        this.items = next;
        this.schedule();
    }

    /** Reset for tests or a fresh feed generation. */
    reset(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        this.generation++;
        this.done = false;
        if (this.rendered) this.root.hidden = true;
        this.items = [];
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        this.generation++;
        if (this.rendered) this.root.hidden = true;
        this.done = false;
    }

    private schedule(): void {
        if (this.timer !== null || this.done || this.items.length === 0) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            void this.produce();
        }, this.idleDelay);
    }

    private async produce(): Promise<void> {
        if (this.done) return;
        const generation = ++this.generation;
        try {
            const status = this.statusProbe ? await this.statusProbe() : await browserAiStatus();
            if (generation !== this.generation) return;
            if (status !== 'readily') return;
            this.done = true;
            this.bodyEl.textContent = 'Writing the wire verse…';
            this.root.hidden = false;
            const prompt = versePrompt(this.items);
            const runner = this.generate ?? runBrowserPrompt;
            const raw = await runner(prompt, VERSE_SYSTEM_PROMPT);
            if (generation !== this.generation) return;
            const verse = cleanVerse(raw).slice(0, MAX_VERSE_LENGTH);
            if (verse) this.bodyEl.textContent = verse;
            else this.root.hidden = true;
        } catch {
            if (this.rendered && generation === this.generation) this.root.hidden = true;
        }
    }

    override render(): void {
        if (!this.rendered) {
            this.root = make('div', 'wire-verse');
            this.root.hidden = true;
            const title = make('div', 'wire-verse-title', 'Sloup Verse');
            this.bodyEl = make('pre', 'wire-verse-body');
            append(this.root, title, this.bodyEl);
            this.setContent(this.root);
            this.rendered = true;
        }
    }
}
customElements.define('eb-wire-verse', WireVerse);
declare global {
    interface HTMLElementTagNameMap {
        'eb-wire-verse': WireVerse;
    }
}
