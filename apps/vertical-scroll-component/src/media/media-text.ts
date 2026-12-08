import { VscElement } from '../element';
import type { ScrollItem } from '../types';
import styles from './media-text.css?inline';

export class ScrollMediaText extends VscElement {
    static override styles = styles;

    private _item!: ScrollItem;

    get item(): ScrollItem {
        return this._item;
    }
    set item(next: ScrollItem) {
        const old = this._item;
        this._item = next;
        this.invalidate('item', old);
    }

    protected override render(): void {
        const item = this._item;
        if (!item) return;

        const title = document.createElement('h2');
        title.className = 'text-title';
        title.textContent = item.title;

        const body = document.createElement('p');
        body.className = item.body ? 'text-body' : 'text-body empty';
        body.textContent = item.body ?? 'No body text.';

        const stage = document.createElement('div');
        stage.className = 'text-stage';
        stage.append(title, body);
        this.setContent(stage);
    }
}

customElements.define('vsc-media-text', ScrollMediaText);

declare global {
    interface HTMLElementTagNameMap {
        'vsc-media-text': ScrollMediaText;
    }
}
