import styles from './totp-form.css?inline';

export class TotpForm extends HTMLElement {
    private _error = '';
    private _busy = false;
    private _submitLabel = 'Verify';
    private readonly root: ShadowRoot;

    constructor() {
        super();
        this.root = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        this.root.appendChild(style);
    }

    get error(): string {
        return this._error;
    }
    set error(value: string) {
        if (this._error === value) return;
        this._error = value;
        this.render();
    }

    get busy(): boolean {
        return this._busy;
    }
    set busy(value: boolean) {
        if (this._busy === value) return;
        this._busy = value;
        this.render();
    }

    get submitLabel(): string {
        return this._submitLabel;
    }
    set submitLabel(value: string) {
        if (this._submitLabel === value) return;
        this._submitLabel = value;
        this.render();
    }

    connectedCallback(): void {
        this.render();
    }

    private render(): void {
        const existingCode = (this.root.querySelector('input[name="code"]') as HTMLInputElement | null)?.value ?? '';
        while (this.root.childNodes.length > 1) this.root.removeChild(this.root.lastChild!);
        const form = document.createElement('form');
        form.className = 'form';
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const target = event.target;
            if (!(target instanceof HTMLFormElement)) return;
            const data = new FormData(target);
            const code = String(data.get('code') ?? '');
            this.dispatchEvent(
                new CustomEvent('totp-submit', {
                    detail: { code },
                    bubbles: true,
                    composed: true,
                }),
            );
        });

        const label = document.createElement('label');
        label.className = 'field';
        label.textContent = 'Authenticator or backup code';
        const input = document.createElement('input');
        input.name = 'code';
        input.inputMode = 'numeric';
        input.autocomplete = 'one-time-code';
        input.required = true;
        label.appendChild(input);

        const submit = document.createElement('button');
        submit.className = 'submit';
        submit.type = 'submit';
        submit.disabled = this._busy;
        submit.textContent = this._submitLabel;

        form.append(label);
        if (this._error) {
            const err = document.createElement('p');
            err.className = 'error';
            err.textContent = this._error;
            form.appendChild(err);
        }
        form.appendChild(submit);
        input.value = existingCode;
        this.root.appendChild(form);
    }
}

customElements.define('uw-totp-form', TotpForm);

declare global {
    interface HTMLElementTagNameMap {
        'uw-totp-form': TotpForm;
    }
}
