import styles from './login-form.css?inline';

export class LoginForm extends HTMLElement {
    private _mode: 'login' | 'register' = 'login';
    private _error = '';
    private _busy = false;
    private readonly root: ShadowRoot;

    constructor() {
        super();
        this.root = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        this.root.appendChild(style);
    }

    get mode(): 'login' | 'register' {
        return this._mode;
    }
    set mode(value: 'login' | 'register') {
        if (this._mode === value) return;
        this._mode = value;
        this.render();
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

    connectedCallback(): void {
        this.render();
    }

    private render(): void {
        const existingUsername =
            (this.root.querySelector('input[name="username"]') as HTMLInputElement | null)?.value ?? '';
        const existingPassword =
            (this.root.querySelector('input[name="password"]') as HTMLInputElement | null)?.value ?? '';
        while (this.root.childNodes.length > 1) this.root.removeChild(this.root.lastChild!);
        const register = this._mode === 'register';
        const form = document.createElement('form');
        form.className = 'form';
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const target = event.target;
            if (!(target instanceof HTMLFormElement)) return;
            const data = new FormData(target);
            const username = String(data.get('username') ?? '');
            const password = String(data.get('password') ?? '');
            this.dispatchEvent(
                new CustomEvent('account-submit', {
                    detail: { mode: this._mode, username, password },
                    bubbles: true,
                    composed: true,
                }),
            );
        });

        const usernameLabel = document.createElement('label');
        usernameLabel.className = 'field';
        usernameLabel.textContent = 'Username';
        const usernameInput = document.createElement('input');
        usernameInput.name = 'username';
        usernameInput.autocomplete = 'username';
        usernameInput.required = true;
        usernameInput.minLength = 3;
        usernameInput.maxLength = 32;
        usernameLabel.appendChild(usernameInput);

        const passwordLabel = document.createElement('label');
        passwordLabel.className = 'field';
        passwordLabel.textContent = 'Password';
        const passwordInput = document.createElement('input');
        passwordInput.name = 'password';
        passwordInput.type = 'password';
        passwordInput.autocomplete = register ? 'new-password' : 'current-password';
        passwordInput.required = true;
        passwordInput.minLength = 12;
        passwordInput.maxLength = 128;
        passwordLabel.appendChild(passwordInput);

        const submit = document.createElement('button');
        submit.className = 'submit';
        submit.type = 'submit';
        submit.disabled = this._busy;
        submit.textContent = register ? 'Create account' : 'Sign in';

        form.append(usernameLabel, passwordLabel);
        if (this._error) {
            const err = document.createElement('p');
            err.className = 'error';
            err.textContent = this._error;
            form.appendChild(err);
        }
        form.appendChild(submit);
        usernameInput.value = existingUsername;
        passwordInput.value = existingPassword;

        const switchP = document.createElement('p');
        switchP.className = 'switch';
        const switchBtn = document.createElement('button');
        switchBtn.type = 'button';
        switchBtn.className = 'link';
        switchBtn.textContent = register ? 'Have an account? Sign in' : 'Need an account? Register';
        switchBtn.addEventListener('click', () => {
            this.dispatchEvent(
                new CustomEvent('account-mode', {
                    detail: { mode: register ? 'login' : 'register' },
                    bubbles: true,
                    composed: true,
                }),
            );
        });
        switchP.appendChild(switchBtn);

        this.root.append(form, switchP);
    }
}

customElements.define('uw-login-form', LoginForm);

declare global {
    interface HTMLElementTagNameMap {
        'uw-login-form': LoginForm;
    }
}
