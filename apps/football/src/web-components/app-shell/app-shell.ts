import { LitElement, html, unsafeCSS } from 'lit';
import type { TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { GameStore } from '../../local-game/game-store';
import type { LiveLocalGameState } from '../../local-game/game-state';
import type { LocalGameSetup } from '../../local-game/game-types';
import '../setup-screen/setup-screen';
import '../game-shell/game-shell';
import 'gateway-umbrella';
import styles from './app-shell.css?inline';

@customElement('fb-app-shell')
export class AppShell extends LitElement {
    static override styles = unsafeCSS(styles);

    private readonly store = new GameStore();

    @state() private game: LiveLocalGameState | null = null;
    @state() private ready = false;

    private unsubscribe: (() => void) | null = null;

    override connectedCallback(): void {
        super.connectedCallback();
        this.unsubscribe = this.store.subscribe((game) => {
            this.game = game;
        });
        void this.store
            .hydrate()
            .then(() => {
                this.ready = true;
            })
            .catch(() => {
                this.ready = true;
            });
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.unsubscribe?.();
        this.unsubscribe = null;
    }

    private onStart = (event: Event): void => {
        const custom = event as CustomEvent<LocalGameSetup>;
        this.store.startGame(custom.detail);
    };

    override render(): TemplateResult {
        if (!this.ready) {
            const loading = html`<main><p class="loading">Loading…</p></main>`;
            return loading;
        }
        // One main landmark, and a level-one heading on the game screen. The
        // setup screen brings its own visible h1; the game screen gets a
        // visually hidden one so the scorebug is not duplicated. The audit in
        // e2e/accessibility.spec.ts fails without both.
        const launcher = html`<div class="launcher-row"><wb-apps-button current-app="football"></wb-apps-button></div>`;
        if (!this.game) {
            const setup = html`${launcher}<main>
        <fb-setup-screen @start-game=${this.onStart}></fb-setup-screen>
      </main>`;
            return setup;
        }
        const game = html`${launcher}<main>
        <h1 class="visually-hidden">Football scorekeeping</h1>
        <fb-game-shell .store=${this.store} .game=${this.game}></fb-game-shell>
      </main>`;
        return game;
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'fb-app-shell': AppShell;
    }
}
