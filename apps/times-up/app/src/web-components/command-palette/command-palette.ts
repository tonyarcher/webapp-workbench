import styles from './command-palette.css?inline';
import { fuzzyScore } from '../../services/reading/palette-match';
import { loadRecentCommandIds, recordRecentCommand } from '../../services/reading/palette-recents';

const RECENT_BONUS = 15;

interface Command {
    id: string;
    title: string;
    group: string;
    hint: string;
    run: () => void;
}

export class CommandPalette extends HTMLElement {
    private _open = false;
    private _commands: Command[] = [];
    private _query = '';
    private _activeIndex = 0;
    private pointerDownInside = false;
    private updateResolvers: Array<(value: boolean) => void> = [];
    private root: HTMLDivElement | null = null;
    private dialogEl: HTMLDialogElement | null = null;

    get open() {
        return this._open;
    }
    set open(v: boolean) {
        this._open = v;
        this.paint();
        this.resolveUpdate();
    }

    get commands() {
        return this._commands;
    }
    set commands(v: Command[]) {
        this._commands = v;
        this.paint();
        this.resolveUpdate();
    }

    get updateComplete(): Promise<boolean> {
        return new Promise((resolve) => {
            this.updateResolvers.push(resolve);
            setTimeout(() => {
                const idx = this.updateResolvers.indexOf(resolve);
                if (idx >= 0) {
                    this.updateResolvers.splice(idx, 1);
                    resolve(true);
                }
            }, 0);
        });
    }

    private resolveUpdate() {
        const resolvers = this.updateResolvers.splice(0);
        for (const r of resolvers) r(true);
    }

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        shadow.appendChild(this.root);
        this.paint();
    }

    private filtered(): Command[] {
        const query = this._query.trim();
        const recents = loadRecentCommandIds();
        if (!query) {
            const byId = new Map(this._commands.map((c) => [c.id, c]));
            const recentCommands = recents.map((id) => byId.get(id)).filter((c): c is Command => c !== undefined);
            const recentIds = new Set(recentCommands.map((c) => c.id));
            const rest = this._commands.filter((c) => !recentIds.has(c.id));
            const matches: Command[] = [...recentCommands, ...rest];
            return matches;
        }
        const scored: Array<{ command: Command; score: number; index: number }> = [];
        this._commands.forEach((c, index) => {
            const match = fuzzyScore(query, c.title);
            if (match) {
                const boost = recents.includes(c.id) ? RECENT_BONUS : 0;
                scored.push({ command: c, score: match.score + boost, index });
            }
        });
        scored.sort((a, b) => b.score - a.score || a.index - b.index);
        const askCommand: Command = {
            id: 'ask',
            title: `Ask: ${query}`,
            group: 'ask',
            hint: 'Ask',
            run: () => {
                this.dispatchEvent(
                    new CustomEvent('ask', { bubbles: true, composed: true, detail: { question: query } }),
                );
            },
        };
        const matches: Command[] = [askCommand, ...scored.map((s) => s.command)];
        return matches;
    }

    private paint() {
        if (!this.root) return;
        this.dialogEl = null;
        this.root.replaceChildren();
        if (!this._open) {
            this.root.style.display = 'none';
            this.resolveUpdate();
            return;
        }
        this.root.style.display = '';
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-label', 'Command palette');
        this.dialogEl = dialog;
        dialog.addEventListener('close', () => {
            if (this.dialogEl !== dialog) return;
            this.dialogEl = null;
            this._open = false;
            this.paint();
            this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
            this.resolveUpdate();
        });
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Search commands';
        input.setAttribute('aria-label', 'Search command query');
        input.addEventListener('input', (e) => {
            this._query = (e.target as HTMLInputElement).value;
            this._activeIndex = 0;
            this.paint();
        });
        input.addEventListener('keydown', (e) => this.onKey(e as KeyboardEvent));
        dialog.appendChild(input);
        const ul = document.createElement('ul');
        ul.setAttribute('role', 'listbox');
        ul.setAttribute('aria-label', 'Commands');
        ul.tabIndex = 0;
        const matches = this.filtered();
        matches.forEach((c, i) => {
            const li = document.createElement('li');
            li.setAttribute('role', 'option');
            const query = this._query.trim();
            const match = query ? fuzzyScore(query, c.title) : null;
            if (match && match.indices.length > 0) {
                let pos = 0;
                for (const idx of match.indices) {
                    if (idx > pos) li.append(document.createTextNode(c.title.slice(pos, idx)));
                    const mark = document.createElement('mark');
                    mark.textContent = c.title[idx] ?? '';
                    li.append(mark);
                    pos = idx + 1;
                }
                if (pos < c.title.length) li.append(document.createTextNode(c.title.slice(pos)));
            } else {
                li.textContent = c.title;
            }
            if (i === this._activeIndex) li.setAttribute('aria-selected', 'true');
            li.addEventListener('click', () => {
                if (c.id !== 'ask') recordRecentCommand(c.id);
                this.dispatchEvent(new CustomEvent('run', { bubbles: true, composed: true, detail: c }));
            });
            ul.appendChild(li);
        });
        dialog.appendChild(ul);
        dialog.addEventListener('pointerdown', (e) => {
            this.pointerDownInside = e.target !== dialog;
        });
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog && !this.pointerDownInside) {
                this._open = false;
                this.paint();
                this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
                this.resolveUpdate();
            }
            this.pointerDownInside = false;
        });
        this.root.appendChild(dialog);
        try {
            dialog.showModal();
        } catch {
            dialog.open = true;
        }
        input.focus();
        this.resolveUpdate();
    }

    private onKey(e: KeyboardEvent) {
        const matches = this.filtered();
        if (e.key === 'Escape') {
            this._open = false;
            this.paint();
            this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
            this.resolveUpdate();
            e.preventDefault();
            return;
        }
        if (e.key === 'ArrowDown') {
            this._activeIndex = Math.min(this._activeIndex + 1, matches.length - 1);
            this.paint();
            this.resolveUpdate();
            e.preventDefault();
            return;
        }
        if (e.key === 'ArrowUp') {
            this._activeIndex = Math.max(this._activeIndex - 1, 0);
            this.paint();
            this.resolveUpdate();
            e.preventDefault();
            return;
        }
        if (e.key === 'Enter') {
            const c = matches[this._activeIndex];
            if (c) {
                if (c.id !== 'ask') recordRecentCommand(c.id);
                this.dispatchEvent(new CustomEvent('run', { bubbles: true, composed: true, detail: c }));
            }
            e.preventDefault();
        }
    }
}

customElements.define('command-palette', CommandPalette);
